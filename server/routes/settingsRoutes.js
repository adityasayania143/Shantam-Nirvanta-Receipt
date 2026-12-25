const express = require('express');
const multer = require('multer');
const { getDb, runInTransaction, getPublicSettings, getAllSettings, logAudit } = require('../db');
const { createDesktopShortcut } = require('../services/shortcutService');
const { verifySmtpConnection } = require('../services/emailService');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

const ALLOWED_KEYS = [
  'society_name',
  'tower_name',
  'society_address',
  'registration_number',
  'society_logo',
  'receipt_background',
  'signatory_name',
  'signatory_designation',
  'default_payment_purpose',
  'default_payment_mode',
  'starting_receipt_number',
  'date_format',
  'currency_format',
  'auth_enabled',
  'smtp_host',
  'smtp_port',
  'smtp_secure',
  'smtp_user',
  'smtp_pass',
  'smtp_from_name',
  'email_subject_template',
];

router.get('/', (req, res) => {
  const db = getDb();
  const settings = getPublicSettings(db);
  const counterRow = db.prepare('SELECT last_number FROM receipt_counter WHERE id = 1').get();
  const maxRow = db.prepare('SELECT COALESCE(MAX(receipt_number_int), 0) AS max_num FROM receipts').get();
  const startFrom = Math.max(1, parseInt(settings.starting_receipt_number || '1', 10) || 1);
  const nextInt = Math.max(counterRow?.last_number || 0, maxRow?.max_num || 0, startFrom - 1) + 1;

  res.json({
    settings,
    numberingInfo: {
      lastIssuedNumber: maxRow?.max_num || 0,
      nextReceiptNumber: String(nextInt).padStart(4, '0'),
      nextReceiptInt: nextInt,
    },
  });
});

router.put('/', (req, res) => {
  const body = req.body || {};
  try {
    const updated = runInTransaction((db) => {
      const before = getPublicSettings(db);
      const now = new Date().toISOString();
      const upsert = db.prepare(
        'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
      );

      for (const key of ALLOWED_KEYS) {
        if (Object.prototype.hasOwnProperty.call(body, key)) {
          let val = String(body[key] ?? '').trim();
          if (key === 'smtp_pass' && !val) {
            continue; // keep existing SMTP password if blank
          }
          if (key === 'starting_receipt_number') {
            const parsed = Math.max(1, parseInt(val, 10) || 1);
            val = String(parsed);
          }
          if (key === 'auth_enabled' || key === 'smtp_secure') {
            val = body[key] === true || val === 'true' ? 'true' : 'false';
          }
          upsert.run(key, val, now);
        }
      }

      const after = getPublicSettings(db);
      logAudit(db, {
        entityType: 'settings',
        entityId: 'global',
        action: 'UPDATE',
        summary: 'Updated application & receipt settings',
        before: { ...before, society_logo: before.society_logo ? '[image]' : '', receipt_background: before.receipt_background ? '[image]' : '' },
        after: { ...after, society_logo: after.society_logo ? '[image]' : '', receipt_background: after.receipt_background ? '[image]' : '' },
        actor: req.user.username,
      });
      return after;
    });

    const db = getDb();
    const counterRow = db.prepare('SELECT last_number FROM receipt_counter WHERE id = 1').get();
    const maxRow = db.prepare('SELECT COALESCE(MAX(receipt_number_int), 0) AS max_num FROM receipts').get();
    const startFrom = Math.max(1, parseInt(updated.starting_receipt_number || '1', 10) || 1);
    const nextInt = Math.max(counterRow?.last_number || 0, maxRow?.max_num || 0, startFrom - 1) + 1;

    res.json({
      settings: updated,
      numberingInfo: {
        lastIssuedNumber: maxRow?.max_num || 0,
        nextReceiptNumber: String(nextInt).padStart(4, '0'),
        nextReceiptInt: nextInt,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/upload-asset', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Image file is required' });
  const target = req.body.target === 'receipt_background' ? 'receipt_background' : 'society_logo';
  const mime = req.file.mimetype || 'image/png';
  if (!mime.startsWith('image/')) {
    return res.status(400).json({ error: 'Only image files (PNG, JPG, WebP, SVG) are allowed' });
  }
  const dataUrl = `data:${mime};base64,${req.file.buffer.toString('base64')}`;
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
  ).run(target, dataUrl, now);

  logAudit(db, {
    entityType: 'settings',
    entityId: target,
    action: 'UPLOAD_ASSET',
    summary: `Uploaded custom ${target.replace('_', ' ')}`,
    actor: req.user.username,
  });

  res.json({ key: target, dataUrl });
});

router.get('/audit-logs', (req, res) => {
  const db = getDb();
  const limit = Math.min(200, Number(req.query.limit) || 50);
  const logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?').all(limit);
  res.json({ logs });
});

router.post('/create-desktop-shortcut', async (req, res) => {
  try {
    const port = Number(process.env.PORT) || req.socket?.localPort || 3001;
    const result = await createDesktopShortcut({ port });
    const db = getDb();
    logAudit(db, {
      entityType: 'settings',
      entityId: 'desktop_shortcut',
      action: 'CREATE_SHORTCUT',
      summary: `Created Desktop shortcut at ${result.shortcutPath}`,
      actor: req.user.username,
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/test-smtp', async (req, res) => {
  try {
    const result = await verifySmtpConnection(req.body || null);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
