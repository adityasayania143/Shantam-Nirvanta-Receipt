const express = require('express');
const multer = require('multer');
const { getDb, runInTransaction, logAudit } = require('../db');
const { parseFlatsExcelBuffer } = require('../services/excelService');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

router.get('/', (req, res) => {
  const db = getDb();
  const q = String(req.query.q || '').trim();
  const activeOnly = req.query.activeOnly === 'true';

  const params = [];
  let where = 'WHERE 1=1';
  if (activeOnly) {
    where += ' AND f.is_active = 1';
  }
  if (q) {
    where += ' AND (LOWER(f.flat_number) LIKE LOWER(?) OR LOWER(f.owner_name) LIKE LOWER(?) OR LOWER(f.phone) LIKE LOWER(?) OR LOWER(f.share_certificate_number) LIKE LOWER(?))';
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }

  const flats = db.prepare(
    `SELECT f.*,
       (SELECT COUNT(*) FROM receipts r WHERE LOWER(r.flat_number) = LOWER(f.flat_number) AND r.status = 'ISSUED') AS receipt_count,
       (SELECT COALESCE(SUM(r.amount), 0) FROM receipts r WHERE LOWER(r.flat_number) = LOWER(f.flat_number) AND r.status = 'ISSUED') AS total_paid
     FROM flats f
     ${where}
     ORDER BY f.flat_number ASC`
  ).all(...params);

  res.json({ flats });
});

router.get('/:id/history', (req, res) => {
  const db = getDb();
  const flat = db.prepare('SELECT * FROM flats WHERE id = ?').get(Number(req.params.id));
  if (!flat) return res.status(404).json({ error: 'Flat not found' });

  const receipts = db.prepare(
    `SELECT * FROM receipts WHERE LOWER(flat_number) = LOWER(?) ORDER BY period_year DESC, period_month DESC, receipt_number_int DESC`
  ).all(flat.flat_number);

  res.json({ flat, receipts });
});

router.post('/', (req, res) => {
  const {
    flat_number,
    owner_name,
    phone = '',
    email = '',
    share_certificate_number = '',
    floor = '',
    area_sqft = 0,
    monthly_maintenance = 1000,
    notes = '',
  } = req.body || {};
  const cleanFlat = String(flat_number || '').trim();
  const cleanOwner = String(owner_name || '').trim();
  if (!cleanFlat || !cleanOwner) {
    return res.status(400).json({ error: 'Flat number and owner name are required' });
  }

  try {
    const created = runInTransaction((db) => {
      const existing = db.prepare('SELECT id FROM flats WHERE LOWER(flat_number) = LOWER(?)').get(cleanFlat);
      if (existing) {
        const err = new Error(`Flat ${cleanFlat} already exists`);
        err.statusCode = 409;
        throw err;
      }
      const now = new Date().toISOString();
      const info = db.prepare(
        `INSERT INTO flats (flat_number, owner_name, phone, email, share_certificate_number, floor, area_sqft, monthly_maintenance, is_active, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
      ).run(
        cleanFlat,
        cleanOwner,
        String(phone).trim(),
        String(email).trim(),
        String(share_certificate_number).trim(),
        String(floor).trim(),
        Number(area_sqft) || 0,
        Number(monthly_maintenance) || 1000,
        String(notes).trim(),
        now,
        now
      );
      const flat = db.prepare('SELECT * FROM flats WHERE id = ?').get(info.lastInsertRowid);
      logAudit(db, {
        entityType: 'flat',
        entityId: flat.id,
        action: 'CREATE',
        summary: `Added flat ${flat.flat_number} (${flat.owner_name})`,
        after: flat,
        actor: req.user.username,
      });
      return flat;
    });
    res.status(201).json({ flat: created });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.put('/:id', (req, res) => {
  const id = Number(req.params.id);
  const { flat_number, owner_name, phone, email, share_certificate_number, floor, area_sqft, monthly_maintenance, is_active, notes } = req.body || {};

  try {
    const updated = runInTransaction((db) => {
      const before = db.prepare('SELECT * FROM flats WHERE id = ?').get(id);
      if (!before) {
        const err = new Error('Flat not found');
        err.statusCode = 404;
        throw err;
      }
      const cleanFlat = String(flat_number ?? before.flat_number).trim();
      const cleanOwner = String(owner_name ?? before.owner_name).trim();
      if (!cleanFlat || !cleanOwner) {
        const err = new Error('Flat number and owner name cannot be empty');
        err.statusCode = 400;
        throw err;
      }
      const dup = db.prepare('SELECT id FROM flats WHERE LOWER(flat_number) = LOWER(?) AND id != ?').get(cleanFlat, id);
      if (dup) {
        const err = new Error(`Another flat with number ${cleanFlat} already exists`);
        err.statusCode = 409;
        throw err;
      }
      const now = new Date().toISOString();
      db.prepare(
        `UPDATE flats
         SET flat_number = ?, owner_name = ?, phone = ?, email = ?, share_certificate_number = ?, floor = ?, area_sqft = ?, monthly_maintenance = ?, is_active = ?, notes = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        cleanFlat,
        cleanOwner,
        String(phone ?? before.phone).trim(),
        String(email ?? before.email).trim(),
        String(share_certificate_number ?? before.share_certificate_number ?? '').trim(),
        String(floor ?? before.floor).trim(),
        Number(area_sqft ?? before.area_sqft) || 0,
        Number(monthly_maintenance ?? before.monthly_maintenance) || 0,
        is_active === undefined ? before.is_active : (is_active ? 1 : 0),
        String(notes ?? before.notes).trim(),
        now,
        id
      );
      const after = db.prepare('SELECT * FROM flats WHERE id = ?').get(id);
      logAudit(db, {
        entityType: 'flat',
        entityId: id,
        action: 'UPDATE',
        summary: `Updated flat ${after.flat_number}`,
        before,
        after,
        actor: req.user.username,
      });
      return after;
    });
    res.json({ flat: updated });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const hard = req.query.hard === 'true';

  try {
    const result = runInTransaction((db) => {
      const before = db.prepare('SELECT * FROM flats WHERE id = ?').get(id);
      if (!before) {
        const err = new Error('Flat not found');
        err.statusCode = 404;
        throw err;
      }
      const linked = db.prepare('SELECT COUNT(*) AS cnt FROM receipts WHERE LOWER(flat_number) = LOWER(?)').get(before.flat_number);
      if (hard && linked.cnt === 0) {
        db.prepare('DELETE FROM flats WHERE id = ?').run(id);
        logAudit(db, {
          entityType: 'flat',
          entityId: id,
          action: 'DELETE',
          summary: `Deleted flat ${before.flat_number}`,
          before,
          actor: req.user.username,
        });
        return { action: 'deleted' };
      }
      db.prepare('UPDATE flats SET is_active = 0, updated_at = ? WHERE id = ?').run(new Date().toISOString(), id);
      logAudit(db, {
        entityType: 'flat',
        entityId: id,
        action: 'DEACTIVATE',
        summary: `Deactivated flat ${before.flat_number}`,
        before,
        actor: req.user.username,
      });
      return { action: 'deactivated', reason: linked.cnt > 0 ? 'Deactivated because historical receipts exist' : undefined };
    });
    res.json(result);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.post('/import', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Excel file is required' });
  try {
    const parsed = parseFlatsExcelBuffer(req.file.buffer);
    const summary = runInTransaction((db) => {
      let inserted = 0;
      let updated = 0;
      let skipped = 0;
      const now = new Date().toISOString();

      for (const row of parsed) {
        if (!row.flatNumber || !row.ownerName) {
          skipped++;
          continue;
        }
        const existing = db.prepare('SELECT * FROM flats WHERE LOWER(flat_number) = LOWER(?)').get(row.flatNumber);
        if (existing) {
          db.prepare(
            `UPDATE flats SET owner_name = ?, phone = ?, email = ?, share_certificate_number = ?, floor = ?, monthly_maintenance = ?, is_active = 1, updated_at = ? WHERE id = ?`
          ).run(
            row.ownerName,
            row.phone || existing.phone,
            row.email || existing.email,
            row.shareCertificateNumber || existing.share_certificate_number || '',
            row.floor || existing.floor,
            row.monthlyMaintenance || existing.monthly_maintenance,
            now,
            existing.id
          );
          updated++;
        } else {
          db.prepare(
            `INSERT INTO flats (flat_number, owner_name, phone, email, share_certificate_number, floor, area_sqft, monthly_maintenance, is_active, notes, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?, 1, '', ?, ?)`
          ).run(
            row.flatNumber,
            row.ownerName,
            row.phone,
            row.email,
            row.shareCertificateNumber || '',
            row.floor,
            row.monthlyMaintenance,
            now,
            now
          );
          inserted++;
        }
      }

      logAudit(db, {
        entityType: 'flat',
        entityId: 'bulk',
        action: 'IMPORT',
        summary: `Imported flats from Excel: ${inserted} added, ${updated} updated, ${skipped} skipped`,
        actor: req.user.username,
      });
      return { inserted, updated, skipped };
    });

    res.json(summary);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
