const express = require('express');
const { getDb, getAllSettings, hashPassword, verifyPassword, runInTransaction, logAudit } = require('../db');
const { authenticateCredentials, requireAuth, requireAdmin, verifyToken } = require('../utils/auth');

const router = express.Router();

router.get('/status', (req, res) => {
  const db = getDb();
  const settings = getAllSettings(db);
  const authEnabled = settings.auth_enabled === 'true';
  if (!authEnabled) {
    return res.json({
      authEnabled: false,
      authenticated: true,
      username: settings.admin_username || 'admin',
      role: 'SUPER_ADMIN',
    });
  }
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const payload = verifyToken(token, settings.auth_secret);
  if (!payload) {
    return res.json({ authEnabled: true, authenticated: false, username: null, role: null });
  }
  const admin = payload.adminId
    ? db.prepare('SELECT id, username, full_name, role, is_active FROM administrators WHERE id = ?').get(payload.adminId)
    : db.prepare('SELECT id, username, full_name, role, is_active FROM administrators WHERE LOWER(username) = LOWER(?)').get(payload.sub);

  if (!admin || !admin.is_active) {
    return res.json({ authEnabled: true, authenticated: false, username: null, role: null });
  }
  return res.json({
    authEnabled: true,
    authenticated: true,
    username: admin.username,
    adminId: admin.id,
    role: admin.role,
    fullName: admin.full_name,
  });
});

router.post('/login', (req, res) => {
  const { username, password } = req.body || {};
  const result = authenticateCredentials(username, password);
  if (!result) {
    return res.status(401).json({ error: 'Invalid username or password' });
  }
  const db = getDb();
  logAudit(db, {
    entityType: 'auth',
    entityId: result.username,
    action: 'LOGIN',
    summary: `Administrator "${result.username}" signed in`,
    actor: result.username,
  });
  return res.json(result);
});

router.post('/change-password', requireAuth, requireAdmin, (req, res) => {
  const { currentPassword, newPassword, newUsername } = req.body || {};
  const db = getDb();
  const admin = db.prepare('SELECT * FROM administrators WHERE id = ?').get(req.user.adminId)
    || db.prepare('SELECT * FROM administrators WHERE LOWER(username) = LOWER(?)').get(req.user.username);

  if (!admin || !verifyPassword(String(currentPassword || ''), admin.password_hash)) {
    return res.status(400).json({ error: 'Current password is incorrect' });
  }
  if (!newPassword || String(newPassword).length < 4) {
    return res.status(400).json({ error: 'New password must be at least 4 characters' });
  }

  const nextUsername = newUsername && String(newUsername).trim() ? String(newUsername).trim() : admin.username;
  if (nextUsername.toLowerCase() !== admin.username.toLowerCase()) {
    const dup = db.prepare('SELECT id FROM administrators WHERE LOWER(username) = LOWER(?) AND id != ?').get(nextUsername, admin.id);
    if (dup) {
      return res.status(409).json({ error: `Username "${nextUsername}" is already taken` });
    }
  }

  const newHash = hashPassword(String(newPassword));
  const now = new Date().toISOString();
  db.prepare('UPDATE administrators SET username = ?, password_hash = ?, updated_at = ? WHERE id = ?').run(
    nextUsername,
    newHash,
    now,
    admin.id
  );

  // Keep legacy settings keys synced if updating the primary admin
  if (admin.id === 1) {
    const upsert = db.prepare(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    );
    upsert.run('admin_password_hash', newHash, now);
    upsert.run('admin_username', nextUsername, now);
  }

  logAudit(db, {
    entityType: 'auth',
    entityId: nextUsername,
    action: 'CHANGE_PASSWORD',
    summary: `Administrator "${nextUsername}" updated credentials`,
    actor: req.user.username,
  });
  return res.json({ ok: true, username: nextUsername });
});

router.get('/admins', requireAuth, requireAdmin, (req, res) => {
  const db = getDb();
  const admins = db
    .prepare('SELECT id, username, full_name, email, role, is_active, created_at, updated_at FROM administrators ORDER BY id ASC')
    .all();
  res.json({ admins, currentAdminId: req.user.adminId });
});

router.post('/admins', requireAuth, requireAdmin, (req, res) => {
  const { username, password, full_name = '', email = '', role = 'ADMIN', is_active = true } = req.body || {};
  const cleanUser = String(username || '').trim();
  if (!cleanUser || cleanUser.length < 3) {
    return res.status(400).json({ error: 'Username must be at least 3 characters' });
  }
  if (!password || String(password).length < 4) {
    return res.status(400).json({ error: 'Password must be at least 4 characters' });
  }
  const cleanRole = role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'ADMIN';

  try {
    const created = runInTransaction((db) => {
      const existing = db.prepare('SELECT id FROM administrators WHERE LOWER(username) = LOWER(?)').get(cleanUser);
      if (existing) {
        const err = new Error(`Administrator "${cleanUser}" already exists`);
        err.statusCode = 409;
        throw err;
      }
      const now = new Date().toISOString();
      const info = db.prepare(
        `INSERT INTO administrators (username, full_name, email, role, password_hash, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        cleanUser,
        String(full_name).trim(),
        String(email).trim(),
        cleanRole,
        hashPassword(String(password)),
        is_active ? 1 : 0,
        now,
        now
      );
      const admin = db
        .prepare('SELECT id, username, full_name, email, role, is_active, created_at, updated_at FROM administrators WHERE id = ?')
        .get(info.lastInsertRowid);
      logAudit(db, {
        entityType: 'admin',
        entityId: admin.id,
        action: 'CREATE',
        summary: `Created administrator "${admin.username}" (${admin.role})`,
        after: admin,
        actor: req.user.username,
      });
      return admin;
    });
    res.status(201).json({ admin: created });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.put('/admins/:id', requireAuth, requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const { username, password, full_name, email, role, is_active } = req.body || {};

  try {
    const updated = runInTransaction((db) => {
      const before = db.prepare('SELECT * FROM administrators WHERE id = ?').get(id);
      if (!before) {
        const err = new Error('Administrator not found');
        err.statusCode = 404;
        throw err;
      }

      if (before.username.toLowerCase() === 'aditya' && req.user.username.toLowerCase() !== 'aditya') {
        const err = new Error('Only "aditya" can modify the protected primary administrator account');
        err.statusCode = 403;
        throw err;
      }

      const cleanUser = String(username ?? before.username).trim();
      if (!cleanUser || cleanUser.length < 3) {
        const err = new Error('Username must be at least 3 characters');
        err.statusCode = 400;
        throw err;
      }
      const dup = db.prepare('SELECT id FROM administrators WHERE LOWER(username) = LOWER(?) AND id != ?').get(cleanUser, id);
      if (dup) {
        const err = new Error(`Username "${cleanUser}" is already taken`);
        err.statusCode = 409;
        throw err;
      }

      const nextActive = is_active === undefined ? before.is_active : (is_active ? 1 : 0);
      if (nextActive === 0) {
        const activeOthers = db.prepare('SELECT COUNT(*) AS cnt FROM administrators WHERE is_active = 1 AND id != ?').get(id).cnt;
        if (activeOthers === 0) {
          const err = new Error('Cannot deactivate the only active administrator');
          err.statusCode = 400;
          throw err;
        }
      }

      if (password !== undefined && String(password).length > 0 && String(password).length < 4) {
        const err = new Error('New password must be at least 4 characters');
        err.statusCode = 400;
        throw err;
      }

      const nextHash = password && String(password).length >= 4 ? hashPassword(String(password)) : before.password_hash;
      const nextRole = role === 'SUPER_ADMIN' || role === 'ADMIN' ? role : before.role;
      const now = new Date().toISOString();

      db.prepare(
        `UPDATE administrators
         SET username = ?, full_name = ?, email = ?, role = ?, password_hash = ?, is_active = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        cleanUser,
        String(full_name ?? before.full_name).trim(),
        String(email ?? before.email).trim(),
        nextRole,
        nextHash,
        nextActive,
        now,
        id
      );

      const after = db
        .prepare('SELECT id, username, full_name, email, role, is_active, created_at, updated_at FROM administrators WHERE id = ?')
        .get(id);
      logAudit(db, {
        entityType: 'admin',
        entityId: id,
        action: 'UPDATE',
        summary: `Updated administrator "${after.username}"`,
        after,
        actor: req.user.username,
      });
      return after;
    });
    res.json({ admin: updated });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.delete('/admins/:id', requireAuth, requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  try {
    runInTransaction((db) => {
      const target = db.prepare('SELECT id, username, is_active FROM administrators WHERE id = ?').get(id);
      if (!target) {
        const err = new Error('Administrator not found');
        err.statusCode = 404;
        throw err;
      }
      if (target.username.toLowerCase() === 'aditya') {
        const err = new Error('Protected administrator "aditya" cannot be deleted');
        err.statusCode = 403;
        throw err;
      }
      if (req.user.adminId && Number(req.user.adminId) === id) {
        const err = new Error('You cannot delete your own currently signed-in administrator account');
        err.statusCode = 400;
        throw err;
      }
      const remainingActive = db.prepare('SELECT COUNT(*) AS cnt FROM administrators WHERE is_active = 1 AND id != ?').get(id).cnt;
      if (remainingActive === 0) {
        const err = new Error('Cannot delete the last remaining active administrator');
        err.statusCode = 400;
        throw err;
      }
      db.prepare('DELETE FROM administrators WHERE id = ?').run(id);
      logAudit(db, {
        entityType: 'admin',
        entityId: id,
        action: 'DELETE',
        summary: `Deleted administrator "${target.username}"`,
        before: target,
        actor: req.user.username,
      });
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

module.exports = router;
