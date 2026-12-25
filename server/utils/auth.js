const crypto = require('node:crypto');
const { getDb, getAllSettings, verifyPassword } = require('../db');

const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const DOCS_TOKEN_TTL_MS = 1000 * 60 * 30; // 30 minutes

function createToken(admin, secret, extra = {}, ttlMs = TOKEN_TTL_MS) {
  const payload = {
    sub: typeof admin === 'string' ? admin : admin.username,
    adminId: typeof admin === 'object' ? admin.id : undefined,
    role: typeof admin === 'object' && admin.role ? admin.role : 'ADMIN',
    ...extra,
    iat: Date.now(),
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token, secret) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

function extractToken(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (req.query && typeof req.query.token === 'string') {
    return req.query.token;
  }
  return null;
}

function requireAuth(req, res, next) {
  const settings = getAllSettings();
  if (settings.auth_enabled !== 'true') {
    req.user = { username: settings.admin_username || 'admin', role: 'SUPER_ADMIN', adminId: 1 };
    return next();
  }
  const token = extractToken(req);
  const payload = verifyToken(token, settings.auth_secret);
  if (!payload) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  const db = getDb();
  const admin = payload.adminId
    ? db.prepare('SELECT id, username, role, is_active FROM administrators WHERE id = ?').get(payload.adminId)
    : db.prepare('SELECT id, username, role, is_active FROM administrators WHERE LOWER(username) = LOWER(?)').get(payload.sub);

  if (!admin || !admin.is_active) {
    return res.status(401).json({ error: 'Administrator account is inactive or removed' });
  }

  req.user = { adminId: admin.id, username: admin.username, role: admin.role };
  return next();
}

function requireAdmin(req, res, next) {
  if (!req.user || (req.user.role !== 'ADMIN' && req.user.role !== 'SUPER_ADMIN')) {
    return res.status(403).json({ error: 'Administrator privileges required' });
  }
  return next();
}

function authenticateCredentials(username, password) {
  const db = getDb();
  const settings = getAllSettings(db);
  const cleanUser = String(username || '').trim();
  if (!cleanUser) return null;

  const admin = db
    .prepare('SELECT id, username, full_name, email, role, password_hash, is_active FROM administrators WHERE LOWER(username) = LOWER(?)')
    .get(cleanUser);

  if (!admin || !admin.is_active) {
    return null;
  }
  if (!verifyPassword(String(password || ''), admin.password_hash)) {
    return null;
  }

  const token = createToken(admin, settings.auth_secret);
  return {
    token,
    username: admin.username,
    admin: {
      id: admin.id,
      username: admin.username,
      full_name: admin.full_name,
      email: admin.email,
      role: admin.role,
    },
  };
}

function verifyDocsAccessCredentials(username, password) {
  const db = getDb();
  const settings = getAllSettings(db);
  const cleanUser = String(username || '').trim();
  if (!cleanUser) return null;

  const admin = db
    .prepare('SELECT id, username, role, password_hash, is_active FROM administrators WHERE LOWER(username) = LOWER(?)')
    .get(cleanUser);

  if (!admin || !admin.is_active) return null;
  if (!verifyPassword(String(password || ''), admin.password_hash)) return null;

  const docsToken = createToken(admin, settings.auth_secret, { purpose: 'builder_documents' }, DOCS_TOKEN_TTL_MS);
  return { docsToken, username: admin.username, expiresInMinutes: 30 };
}

function requireDocsUnlock(req, res, next) {
  const settings = getAllSettings();
  const rawToken =
    (typeof req.headers['x-docs-token'] === 'string' && req.headers['x-docs-token'].trim()) ||
    (req.query && typeof req.query.docsToken === 'string' ? req.query.docsToken.trim() : '');

  const payload = verifyToken(rawToken, settings.auth_secret);
  if (!payload || payload.purpose !== 'builder_documents') {
    return res.status(403).json({
      error: 'Admin verification required to access Builder Documents',
      code: 'DOCS_LOCKED',
    });
  }

  const db = getDb();
  const admin = payload.adminId
    ? db.prepare('SELECT id, username, is_active FROM administrators WHERE id = ?').get(payload.adminId)
    : db.prepare('SELECT id, username, is_active FROM administrators WHERE LOWER(username) = LOWER(?)').get(payload.sub);

  if (!admin || !admin.is_active) {
    return res.status(403).json({
      error: 'Admin verification expired or account inactive',
      code: 'DOCS_LOCKED',
    });
  }

  req.docsAdmin = admin.username;
  return next();
}

module.exports = {
  createToken,
  verifyToken,
  requireAuth,
  requireAdmin,
  authenticateCredentials,
  verifyDocsAccessCredentials,
  requireDocsUnlock,
};
