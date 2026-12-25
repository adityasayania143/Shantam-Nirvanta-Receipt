const fs = require('node:fs');
const path = require('node:path');
const { getDb, getAllSettings, runInTransaction, logAudit } = require('../db');
const { getPeriodLabel, numberToIndianWords } = require('../utils/indianFormat');
const { RECEIPTS_DIR, buildReceiptFilename, writeReceiptPdfToDisk } = require('./pdfService');

async function updateReceiptDirectly(receiptId, body, actor = 'admin') {
  const id = Number(receiptId);
  const {
    receiptNumber,
    flatNumber,
    ownerName,
    amount,
    paymentDate,
    paymentPurpose,
    paymentMode,
    transactionRef = '',
    periodMonth,
    periodYear,
  } = body || {};

  const cleanFlat = String(flatNumber || '').trim();
  const cleanOwner = String(ownerName || '').trim();
  const cleanAmount = Math.round(Number(amount) * 100) / 100;
  const cleanMode = String(paymentMode || 'Online').trim();

  if (!cleanFlat || !cleanOwner || !Number.isFinite(cleanAmount) || cleanAmount <= 0) {
    const err = new Error('Flat number, owner name, and positive amount are required');
    err.statusCode = 400;
    throw err;
  }
  if (!['Cash', 'Cheque', 'Online'].includes(cleanMode)) {
    const err = new Error('Payment mode must be Cash, Cheque, or Online');
    err.statusCode = 400;
    throw err;
  }

  const { oldPdfPath, updatedReceipt } = runInTransaction((db) => {
    const before = db.prepare('SELECT * FROM receipts WHERE id = ?').get(id);
    if (!before) {
      const err = new Error('Receipt not found');
      err.statusCode = 404;
      throw err;
    }

    const m = Number(periodMonth) || before.period_month;
    const y = Number(periodYear) || before.period_year;
    if (m < 1 || m > 12 || y < 2000) {
      const err = new Error('Valid month and year are required');
      err.statusCode = 400;
      throw err;
    }

    const pLabel = getPeriodLabel(m, y);
    const pDate = paymentDate && /^\d{4}-\d{2}-\d{2}$/.test(String(paymentDate))
      ? String(paymentDate)
      : before.payment_date;
    const pPurpose = String(paymentPurpose ?? before.payment_purpose).trim() || 'Maintenance';
    const words = numberToIndianWords(cleanAmount);

    let nextNumInt = before.receipt_number_int;
    let nextNumStr = before.receipt_number;
    if (receiptNumber !== undefined && String(receiptNumber).trim() !== '') {
      const parsedInt = parseInt(String(receiptNumber).trim(), 10);
      if (!Number.isFinite(parsedInt) || parsedInt < 1) {
        const err = new Error('Receipt number must be a positive integer');
        err.statusCode = 400;
        throw err;
      }
      const conflict = db.prepare('SELECT id FROM receipts WHERE receipt_number_int = ? AND id != ?').get(parsedInt, id);
      if (conflict) {
        const err = new Error(`Receipt number ${String(parsedInt).padStart(4, '0')} is already in use`);
        err.statusCode = 409;
        throw err;
      }
      nextNumInt = parsedInt;
      nextNumStr = String(parsedInt).padStart(4, '0');
    }

    const now = new Date().toISOString();
    db.prepare('INSERT OR IGNORE INTO payment_periods (period_month, period_year, period_label, created_at) VALUES (?, ?, ?, ?)').run(m, y, pLabel, now);
    const periodRow = db.prepare('SELECT id FROM payment_periods WHERE period_month = ? AND period_year = ?').get(m, y);
    const flatRow = db.prepare('SELECT id FROM flats WHERE LOWER(flat_number) = LOWER(?)').get(cleanFlat);

    db.prepare(
      `UPDATE payment_transactions
       SET flat_id = ?, flat_number = ?, owner_name = ?, period_id = ?, period_month = ?, period_year = ?, period_label = ?,
           payment_date = ?, payment_purpose = ?, amount = ?, amount_in_words = ?, payment_mode = ?, transaction_ref = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      flatRow ? flatRow.id : null,
      cleanFlat,
      cleanOwner,
      periodRow.id,
      m,
      y,
      pLabel,
      pDate,
      pPurpose,
      cleanAmount,
      words,
      cleanMode,
      String(transactionRef).trim(),
      now,
      before.transaction_id
    );

    const newFilename = buildReceiptFilename({
      receipt_number: nextNumStr,
      flat_number: cleanFlat,
      period_month: m,
      period_year: y,
    });
    const newPdfPath = path.join(RECEIPTS_DIR, newFilename);

    db.prepare(
      `UPDATE receipts
       SET receipt_number_int = ?, receipt_number = ?, flat_number = ?, owner_name = ?,
           period_month = ?, period_year = ?, period_label = ?, payment_date = ?, payment_purpose = ?,
           amount = ?, amount_in_words = ?, payment_mode = ?, transaction_ref = ?,
           pdf_filename = ?, pdf_path = ?
       WHERE id = ?`
    ).run(
      nextNumInt,
      nextNumStr,
      cleanFlat,
      cleanOwner,
      m,
      y,
      pLabel,
      pDate,
      pPurpose,
      cleanAmount,
      words,
      cleanMode,
      String(transactionRef).trim(),
      newFilename,
      newPdfPath,
      id
    );

    const maxRow = db.prepare('SELECT COALESCE(MAX(receipt_number_int), 0) AS max_num FROM receipts').get();
    const curCounter = db.prepare('SELECT last_number FROM receipt_counter WHERE id = 1').get();
    if ((maxRow?.max_num || 0) > (curCounter?.last_number || 0)) {
      db.prepare('UPDATE receipt_counter SET last_number = ? WHERE id = 1').run(maxRow.max_num);
    }

    const after = db.prepare('SELECT * FROM receipts WHERE id = ?').get(id);
    logAudit(db, {
      entityType: 'receipt',
      entityId: id,
      action: 'CUSTOMISE',
      summary: `Customised Receipt #${after.receipt_number} for Flat ${after.flat_number} (${after.owner_name}) - ₹${after.amount}`,
      before,
      after,
      actor,
    });

    return { oldPdfPath: before.pdf_path, updatedReceipt: after };
  });

  if (oldPdfPath && oldPdfPath !== updatedReceipt.pdf_path && fs.existsSync(oldPdfPath)) {
    try {
      fs.unlinkSync(oldPdfPath);
    } catch {
      // ignore cleanup errors
    }
  }

  const settings = getAllSettings();
  await writeReceiptPdfToDisk(updatedReceipt, settings);
  return updatedReceipt;
}

async function deleteReceiptDirectly(receiptId, actor = 'admin') {
  const id = Number(receiptId);
  const { deletedReceipt, shiftedReceipts, nextReceiptNumber } = runInTransaction((db) => {
    const before = db.prepare('SELECT * FROM receipts WHERE id = ?').get(id);
    if (!before) {
      const err = new Error('Receipt not found');
      err.statusCode = 404;
      throw err;
    }

    // Detach any revision links pointing to this receipt so FK won't block deletion
    db.prepare('UPDATE receipts SET revised_from_receipt_id = NULL WHERE revised_from_receipt_id = ?').run(id);
    db.prepare('DELETE FROM receipts WHERE id = ?').run(id);
    db.prepare('DELETE FROM payment_transactions WHERE id = ?').run(before.transaction_id);

    // Renumber all subsequent receipts down by 1 in ascending order to prevent gaps and avoid UNIQUE conflicts
    const subsequent = db
      .prepare('SELECT * FROM receipts WHERE receipt_number_int > ? ORDER BY receipt_number_int ASC')
      .all(before.receipt_number_int);

    const updateStmt = db.prepare(
      `UPDATE receipts
       SET receipt_number_int = ?, receipt_number = ?, pdf_filename = ?, pdf_path = ?
       WHERE id = ?`
    );

    const shifted = [];
    for (const row of subsequent) {
      const newInt = row.receipt_number_int - 1;
      const newStr = String(newInt).padStart(4, '0');
      const newFilename = buildReceiptFilename({
        receipt_number: newStr,
        flat_number: row.flat_number,
        period_month: row.period_month,
        period_year: row.period_year,
      });
      const newPdfPath = path.join(RECEIPTS_DIR, newFilename);
      updateStmt.run(newInt, newStr, newFilename, newPdfPath, row.id);
      const updatedRow = db.prepare('SELECT * FROM receipts WHERE id = ?').get(row.id);
      shifted.push({ oldPdfPath: row.pdf_path, updatedReceipt: updatedRow });
    }

    const maxRow = db.prepare('SELECT COALESCE(MAX(receipt_number_int), 0) AS max_num FROM receipts').get();
    const maxIssued = maxRow?.max_num || 0;
    db.prepare('UPDATE receipt_counter SET last_number = ? WHERE id = 1').run(maxIssued);

    const settings = getAllSettings(db);
    const startFrom = Math.max(1, parseInt(settings.starting_receipt_number || '1', 10) || 1);
    const nextInt = Math.max(maxIssued, startFrom - 1) + 1;
    const nextStr = String(nextInt).padStart(4, '0');

    logAudit(db, {
      entityType: 'receipt',
      entityId: id,
      action: 'DELETE',
      summary: `Deleted Receipt #${before.receipt_number} (Flat ${before.flat_number} - ${before.owner_name}); renumbered ${shifted.length} subsequent receipt(s); next is #${nextStr}`,
      before,
      after: { renumberedCount: shifted.length, nextReceiptNumber: nextStr },
      actor,
    });

    return { deletedReceipt: before, shiftedReceipts: shifted, nextReceiptNumber: nextStr };
  });

  if (deletedReceipt.pdf_path && fs.existsSync(deletedReceipt.pdf_path)) {
    try {
      fs.unlinkSync(deletedReceipt.pdf_path);
    } catch {
      // ignore
    }
  }

  const settings = getAllSettings();
  for (const item of shiftedReceipts) {
    if (item.oldPdfPath && item.oldPdfPath !== item.updatedReceipt.pdf_path && fs.existsSync(item.oldPdfPath)) {
      try {
        fs.unlinkSync(item.oldPdfPath);
      } catch {
        // ignore
      }
    }
    await writeReceiptPdfToDisk(item.updatedReceipt, settings);
  }

  return {
    deleted: deletedReceipt,
    renumberedCount: shiftedReceipts.length,
    nextReceiptNumber,
  };
}

function updateNextReceiptNumber(nextNumberInt, actor = 'admin') {
  const nextInt = parseInt(String(nextNumberInt), 10);
  if (!Number.isFinite(nextInt) || nextInt < 1) {
    const err = new Error('Next receipt number must be 1 or greater');
    err.statusCode = 400;
    throw err;
  }

  return runInTransaction((db) => {
    const maxRow = db.prepare('SELECT COALESCE(MAX(receipt_number_int), 0) AS max_num FROM receipts').get();
    const maxIssued = maxRow?.max_num || 0;
    if (nextInt <= maxIssued) {
      const err = new Error(
        `Next receipt number must be greater than highest issued receipt (${String(maxIssued).padStart(4, '0')})`
      );
      err.statusCode = 409;
      throw err;
    }

    const newLast = nextInt - 1;
    db.prepare('UPDATE receipt_counter SET last_number = ? WHERE id = 1').run(newLast);
    if (maxIssued === 0) {
      db.prepare(
        'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
      ).run('starting_receipt_number', String(nextInt), new Date().toISOString());
    }

    logAudit(db, {
      entityType: 'receipt_counter',
      entityId: '1',
      action: 'CUSTOMISE',
      summary: `Set next receipt number to ${String(nextInt).padStart(4, '0')}`,
      after: { nextReceiptInt: nextInt, lastNumber: newLast },
      actor,
    });

    return {
      lastIssuedNumber: maxIssued,
      nextReceiptInt: nextInt,
      nextReceiptNumber: String(nextInt).padStart(4, '0'),
    };
  });
}

function getDatabaseSnapshotData() {
  const db = getDb();
  const receipts = db.prepare('SELECT * FROM receipts ORDER BY receipt_number_int DESC').all();
  const flats = db.prepare(
    `SELECT f.*,
       (SELECT COUNT(*) FROM receipts r WHERE LOWER(r.flat_number) = LOWER(f.flat_number) AND r.status = 'ISSUED') AS receipt_count,
       (SELECT COALESCE(SUM(r.amount), 0) FROM receipts r WHERE LOWER(r.flat_number) = LOWER(f.flat_number) AND r.status = 'ISSUED') AS total_paid
     FROM flats f
     ORDER BY f.flat_number ASC`
  ).all();
  const batches = db.prepare('SELECT * FROM receipt_batches ORDER BY id DESC LIMIT 100').all();
  const audits = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100').all();

  const settings = getAllSettings(db);
  const counterRow = db.prepare('SELECT last_number FROM receipt_counter WHERE id = 1').get();
  const maxRow = db.prepare('SELECT COALESCE(MAX(receipt_number_int), 0) AS max_num FROM receipts').get();
  const startFrom = Math.max(1, parseInt(settings.starting_receipt_number || '1', 10) || 1);
  const nextInt = Math.max(counterRow?.last_number || 0, maxRow?.max_num || 0, startFrom - 1) + 1;

  return {
    receipts,
    flats,
    batches,
    audits,
    numberingInfo: {
      lastIssuedNumber: maxRow?.max_num || 0,
      counterLastNumber: counterRow?.last_number || 0,
      nextReceiptInt: nextInt,
      nextReceiptNumber: String(nextInt).padStart(4, '0'),
    },
  };
}

module.exports = {
  updateReceiptDirectly,
  deleteReceiptDirectly,
  updateNextReceiptNumber,
  getDatabaseSnapshotData,
};
