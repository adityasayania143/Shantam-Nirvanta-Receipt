const crypto = require('node:crypto');
const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const multer = require('multer');
const { getDb, runInTransaction, logAudit } = require('../db');
const { verifyDocsAccessCredentials, requireDocsUnlock } = require('../utils/auth');

const router = express.Router();

const DOCS_DIR = process.env.SHANTAM_DOCS_DIR
  ? path.resolve(process.env.SHANTAM_DOCS_DIR)
  : path.resolve(__dirname, '..', '..', 'storage', 'documents');
fs.mkdirSync(DOCS_DIR, { recursive: true });

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

function sanitizeFilename(name) {
  return String(name || 'document')
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_')
    .trim() || 'document';
}

router.post('/unlock', (req, res) => {
  const { username, password } = req.body || {};
  const result = verifyDocsAccessCredentials(username, password);
  if (!result) {
    return res.status(401).json({ error: 'Invalid administrator User ID or password' });
  }
  const db = getDb();
  logAudit(db, {
    entityType: 'document',
    entityId: 'vault',
    action: 'UNLOCK',
    summary: `Administrator "${result.username}" unlocked Builder Documents vault`,
    actor: result.username,
  });
  return res.json(result);
});

router.use(requireDocsUnlock);

router.get('/', (req, res) => {
  const db = getDb();
  const q = String(req.query.q || '').trim();
  const category = String(req.query.category || '').trim();
  const params = [];
  let where = 'WHERE 1=1';

  if (q) {
    where += ' AND (LOWER(title) LIKE LOWER(?) OR LOWER(original_filename) LIKE LOWER(?) OR LOWER(category) LIKE LOWER(?))';
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (category) {
    where += ' AND category = ?';
    params.push(category);
  }

  const documents = db.prepare(`SELECT * FROM builder_documents ${where} ORDER BY id DESC`).all(...params);
  res.json({ documents });
});

router.post('/upload', upload.array('files', 25), (req, res) => {
  const files = Array.isArray(req.files) ? req.files : [];
  if (files.length === 0) {
    return res.status(400).json({ error: 'Please select at least one document to upload' });
  }

  const category = String(req.body?.category || 'General').trim() || 'General';
  const customTitle = String(req.body?.title || '').trim();

  try {
    fs.mkdirSync(DOCS_DIR, { recursive: true });
    const created = runInTransaction((db) => {
      const now = new Date().toISOString();
      const inserted = [];

      files.forEach((f, idx) => {
        const origName = f.originalname || `document_${idx + 1}`;
        const ext = path.extname(origName);
        const baseNoExt = path.basename(origName, ext) || 'document';
        const title = files.length === 1 && customTitle ? customTitle : baseNoExt;
        const storedName = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}_${sanitizeFilename(origName)}`;
        const fullPath = path.join(DOCS_DIR, storedName);

        fs.writeFileSync(fullPath, f.buffer);

        const info = db.prepare(
          `INSERT INTO builder_documents
           (title, original_filename, stored_filename, file_path, mime_type, file_size, category, uploaded_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          title,
          origName,
          storedName,
          fullPath,
          f.mimetype || 'application/octet-stream',
          f.size || f.buffer.length,
          category,
          req.user.username,
          now,
          now
        );

        const doc = db.prepare('SELECT * FROM builder_documents WHERE id = ?').get(info.lastInsertRowid);
        logAudit(db, {
          entityType: 'document',
          entityId: doc.id,
          action: 'UPLOAD',
          summary: `Uploaded builder document "${doc.title}" (${doc.original_filename})`,
          after: doc,
          actor: req.user.username,
        });
        inserted.push(doc);
      });

      return inserted;
    });

    res.status(201).json({ documents: created });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/:id/view', (req, res) => {
  const db = getDb();
  const doc = db.prepare('SELECT * FROM builder_documents WHERE id = ?').get(Number(req.params.id));
  if (!doc) return res.status(404).json({ error: 'Document not found' });
  if (!fs.existsSync(doc.file_path)) {
    return res.status(404).json({ error: 'Document file missing on disk' });
  }

  const ext = path.extname(doc.original_filename || '');
  const downloadName = sanitizeFilename(doc.title.endsWith(ext) ? doc.title : `${doc.title}${ext}`);
  res.setHeader('Content-Type', doc.mime_type || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${downloadName}"`);
  fs.createReadStream(doc.file_path).pipe(res);
});

router.get('/:id/download', (req, res) => {
  const db = getDb();
  const doc = db.prepare('SELECT * FROM builder_documents WHERE id = ?').get(Number(req.params.id));
  if (!doc) return res.status(404).json({ error: 'Document not found' });
  if (!fs.existsSync(doc.file_path)) {
    return res.status(404).json({ error: 'Document file missing on disk' });
  }

  const ext = path.extname(doc.original_filename || '');
  const downloadName = sanitizeFilename(doc.title.endsWith(ext) ? doc.title : `${doc.title}${ext}`);
  res.download(doc.file_path, downloadName);
});

router.put('/:id/rename', (req, res) => {
  const id = Number(req.params.id);
  const newTitle = String(req.body?.title || '').trim();
  const newCategory = req.body?.category !== undefined ? String(req.body.category).trim() : undefined;

  if (!newTitle) {
    return res.status(400).json({ error: 'Document name cannot be empty' });
  }

  try {
    const updated = runInTransaction((db) => {
      const before = db.prepare('SELECT * FROM builder_documents WHERE id = ?').get(id);
      if (!before) {
        const err = new Error('Document not found');
        err.statusCode = 404;
        throw err;
      }

      const now = new Date().toISOString();
      db.prepare('UPDATE builder_documents SET title = ?, category = ?, updated_at = ? WHERE id = ?').run(
        newTitle,
        newCategory || before.category,
        now,
        id
      );

      const after = db.prepare('SELECT * FROM builder_documents WHERE id = ?').get(id);
      logAudit(db, {
        entityType: 'document',
        entityId: id,
        action: 'RENAME',
        summary: `Renamed builder document "${before.title}" to "${after.title}"`,
        before,
        after,
        actor: req.user.username,
      });
      return after;
    });
    res.json({ document: updated });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  try {
    const deleted = runInTransaction((db) => {
      const before = db.prepare('SELECT * FROM builder_documents WHERE id = ?').get(id);
      if (!before) {
        const err = new Error('Document not found');
        err.statusCode = 404;
        throw err;
      }
      db.prepare('DELETE FROM builder_documents WHERE id = ?').run(id);
      logAudit(db, {
        entityType: 'document',
        entityId: id,
        action: 'DELETE',
        summary: `Deleted builder document "${before.title}" (${before.original_filename})`,
        before,
        actor: req.user.username,
      });
      return before;
    });

    if (deleted.file_path && fs.existsSync(deleted.file_path)) {
      try {
        fs.unlinkSync(deleted.file_path);
      } catch {
        // ignore disk cleanup failure
      }
    }

    res.json({ ok: true, deleted });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

module.exports = router;
