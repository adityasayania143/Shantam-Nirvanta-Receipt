const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const multer = require('multer');
const { DatabaseSync } = require('node:sqlite');
const { DB_PATH, getDb, closeDb, reopenDb, runInTransaction, logAudit } = require('../db');
const { RECEIPTS_DIR } = require('../services/pdfService');
const {
  updateReceiptDirectly,
  deleteReceiptDirectly,
  updateNextReceiptNumber,
  getDatabaseSnapshotData,
} = require('../services/dataEditorService');

const router = express.Router();
const BACKUPS_DIR = process.env.SHANTAM_BACKUPS_DIR
  ? path.resolve(process.env.SHANTAM_BACKUPS_DIR)
  : path.resolve(__dirname, '..', '..', 'storage', 'backups');
fs.mkdirSync(BACKUPS_DIR, { recursive: true });

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });

function createVacuumSnapshot(filenamePrefix = 'backup') {
  const db = getDb();
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `shantam_nirvanta_${filenamePrefix}_${stamp}.db`;
  const targetPath = path.join(BACKUPS_DIR, filename);
  const escaped = targetPath.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}'`);
  const stat = fs.statSync(targetPath);
  return { filename, targetPath, size: stat.size, createdAt: stat.mtime.toISOString() };
}

router.get('/info', (req, res) => {
  const db = getDb();
  const flats = db.prepare('SELECT COUNT(*) AS cnt FROM flats').get().cnt;
  const transactions = db.prepare('SELECT COUNT(*) AS cnt FROM payment_transactions').get().cnt;
  const receipts = db.prepare('SELECT COUNT(*) AS cnt FROM receipts').get().cnt;
  const batches = db.prepare('SELECT COUNT(*) AS cnt FROM receipt_batches').get().cnt;
  const audits = db.prepare('SELECT COUNT(*) AS cnt FROM audit_logs').get().cnt;

  const dbSize = fs.existsSync(DB_PATH) ? fs.statSync(DB_PATH).size : 0;
  const snapshots = fs
    .readdirSync(BACKUPS_DIR)
    .filter((f) => f.endsWith('.db'))
    .map((f) => {
      const st = fs.statSync(path.join(BACKUPS_DIR, f));
      return { filename: f, size: st.size, createdAt: st.mtime.toISOString() };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  res.json({
    dbSize,
    counts: { flats, transactions, receipts, batches, audits },
    snapshots,
  });
});

router.post('/snapshot', (req, res) => {
  try {
    const snap = createVacuumSnapshot('manual');
    const db = getDb();
    logAudit(db, {
      entityType: 'backup',
      entityId: snap.filename,
      action: 'CREATE_SNAPSHOT',
      summary: `Created database backup snapshot ${snap.filename}`,
      actor: req.user.username,
    });
    res.status(201).json({ snapshot: snap });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/download', (req, res) => {
  try {
    const requested = req.query.filename ? path.basename(String(req.query.filename)) : '';
    if (requested) {
      const target = path.join(BACKUPS_DIR, requested);
      if (!fs.existsSync(target)) {
        return res.status(404).json({ error: 'Snapshot not found' });
      }
      return res.download(target, requested);
    }
    const snap = createVacuumSnapshot('download');
    return res.download(snap.targetPath, snap.filename);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/restore', upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Please upload a .db backup file' });
  }
  const tempPath = path.join(BACKUPS_DIR, `_restore_validate_${Date.now()}.db`);
  try {
    fs.writeFileSync(tempPath, req.file.buffer);
    // Validate SQLite integrity and required tables before touching live DB
    const testDb = new DatabaseSync(tempPath);
    try {
      const integrity = testDb.prepare('PRAGMA integrity_check').get();
      if (!integrity || integrity.integrity_check !== 'ok') {
        throw new Error('Uploaded file failed SQLite integrity check');
      }
      const tables = testDb
        .prepare("SELECT name FROM sqlite_master WHERE type='table'")
        .all()
        .map((r) => r.name);
      for (const reqTable of ['flats', 'payment_transactions', 'receipts', 'settings']) {
        if (!tables.includes(reqTable)) {
          throw new Error(`Invalid backup file: missing required table "${reqTable}"`);
        }
      }
    } finally {
      testDb.close();
    }

    // Create a safety snapshot before overwriting
    if (fs.existsSync(DB_PATH)) {
      createVacuumSnapshot('pre_restore_safety');
    }

    closeDb();
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${DB_PATH}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
    fs.copyFileSync(tempPath, DB_PATH);
    fs.unlinkSync(tempPath);

    const restoredDb = reopenDb();
    logAudit(restoredDb, {
      entityType: 'backup',
      entityId: 'restore',
      action: 'RESTORE',
      summary: `Restored database from backup "${req.file.originalname}"`,
      actor: req.user.username,
    });

    const flats = restoredDb.prepare('SELECT COUNT(*) AS cnt FROM flats').get().cnt;
    const receipts = restoredDb.prepare('SELECT COUNT(*) AS cnt FROM receipts').get().cnt;

    res.json({
      ok: true,
      restored: { flats, receipts },
    });
  } catch (err) {
    if (fs.existsSync(tempPath)) {
      try { fs.unlinkSync(tempPath); } catch { /* ignore */ }
    }
    reopenDb();
    res.status(400).json({ error: err.message });
  }
});

router.post('/reset', (req, res) => {
  const { scope = 'receipts_only', confirmText = '', deleteGeneratedFiles = true } = req.body || {};
  if (String(confirmText).trim().toUpperCase() !== 'DELETE') {
    return res.status(400).json({ error: 'Please type DELETE to confirm removing database records' });
  }
  if (scope !== 'receipts_only' && scope !== 'all') {
    return res.status(400).json({ error: 'Invalid deletion scope' });
  }

  try {
    // Always save a pre-delete safety snapshot so data can be recovered from Backup & Restore
    const safetySnapshot = fs.existsSync(DB_PATH) ? createVacuumSnapshot('pre_delete_safety') : null;

    const deletedSummary = runInTransaction((db) => {
      const counts = {
        receipts: db.prepare('SELECT COUNT(*) AS cnt FROM receipts').get().cnt,
        transactions: db.prepare('SELECT COUNT(*) AS cnt FROM payment_transactions').get().cnt,
        batches: db.prepare('SELECT COUNT(*) AS cnt FROM receipt_batches').get().cnt,
        flats: db.prepare('SELECT COUNT(*) AS cnt FROM flats').get().cnt,
      };

      db.prepare('DELETE FROM receipts').run();
      db.prepare('DELETE FROM payment_transactions').run();
      db.prepare('DELETE FROM payment_periods').run();
      db.prepare('DELETE FROM receipt_batches').run();
      db.prepare('UPDATE receipt_counter SET last_number = 0 WHERE id = 1').run();

      if (scope === 'all') {
        db.prepare('DELETE FROM flats').run();
        db.prepare('DELETE FROM audit_logs').run();
      }

      logAudit(db, {
        entityType: 'backup',
        entityId: scope,
        action: 'DELETE_DATA',
        summary:
          scope === 'all'
            ? `Deleted all receipts (${counts.receipts}), transactions (${counts.transactions}), and flats (${counts.flats}); kept settings & credentials`
            : `Deleted receipts (${counts.receipts}), transactions (${counts.transactions}), and batches (${counts.batches}); kept flats & settings`,
        before: counts,
        actor: req.user.username,
      });

      return counts;
    });

    let deletedFilesCount = 0;
    if (deleteGeneratedFiles && fs.existsSync(RECEIPTS_DIR)) {
      for (const file of fs.readdirSync(RECEIPTS_DIR)) {
        const full = path.join(RECEIPTS_DIR, file);
        if (fs.statSync(full).isFile()) {
          fs.unlinkSync(full);
          deletedFilesCount++;
        }
      }
    }

    res.json({
      ok: true,
      scope,
      deleted: deletedSummary,
      deletedFilesCount,
      safetySnapshot: safetySnapshot ? safetySnapshot.filename : null,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/tables', (req, res) => {
  try {
    res.json(getDatabaseSnapshotData());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/receipts/:id', async (req, res) => {
  try {
    const receipt = await updateReceiptDirectly(req.params.id, req.body, req.user.username);
    res.json({ receipt });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.delete('/receipts/:id', async (req, res) => {
  try {
    const result = await deleteReceiptDirectly(req.params.id, req.user.username);
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.put('/counter', (req, res) => {
  try {
    const numberingInfo = updateNextReceiptNumber(req.body?.nextReceiptNumber, req.user.username);
    res.json({ ok: true, numberingInfo });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

module.exports = router;
