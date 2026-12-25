const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const JSZip = require('jszip');
const {
  getDb,
  runInTransaction,
  getAllSettings,
  logAudit,
  allocateNextReceiptNumber,
} = require('../db');
const {
  getMonthName,
  getPeriodLabel,
  numberToIndianWords,
} = require('../utils/indianFormat');
const { renderReceiptHtml } = require('../utils/receiptTemplate');
const {
  RECEIPTS_DIR,
  buildReceiptFilename,
  writeReceiptPdfToDisk,
  ensureReceiptPdfOnDisk,
} = require('../services/pdfService');
const { buildReceiptReportBuffer } = require('../services/excelService');
const { updateReceiptDirectly, deleteReceiptDirectly } = require('../services/dataEditorService');
const { sendBulkReceiptEmails } = require('../services/emailService');

const router = express.Router();

function buildReceiptQuery(filters) {
  const params = [];
  let where = 'WHERE 1=1';

  if (filters.q) {
    where += ' AND (LOWER(flat_number) LIKE LOWER(?) OR LOWER(owner_name) LIKE LOWER(?) OR LOWER(receipt_number) LIKE LOWER(?))';
    const like = `%${filters.q}%`;
    params.push(like, like, like);
  }
  if (filters.flat) {
    where += ' AND LOWER(flat_number) = LOWER(?)';
    params.push(filters.flat.trim());
  }
  if (filters.month) {
    where += ' AND period_month = ?';
    params.push(Number(filters.month));
  }
  if (filters.year) {
    where += ' AND period_year = ?';
    params.push(Number(filters.year));
  }
  if (filters.paymentMode) {
    where += ' AND payment_mode = ?';
    params.push(filters.paymentMode);
  }
  if (filters.status) {
    where += ' AND status = ?';
    params.push(filters.status);
  }

  return { where, params };
}

router.post('/preview-html', (req, res) => {
  const db = getDb();
  const settings = getAllSettings(db);
  const counterRow = db.prepare('SELECT last_number FROM receipt_counter WHERE id = 1').get();
  const maxRow = db.prepare('SELECT COALESCE(MAX(receipt_number_int), 0) AS max_num FROM receipts').get();
  const startFrom = Math.max(1, parseInt(settings.starting_receipt_number || '1', 10) || 1);
  const nextInt = Math.max(counterRow?.last_number || 0, maxRow?.max_num || 0, startFrom - 1) + 1;

  const body = req.body || {};
  const amount = Number(body.amount) || 1000;
  const periodMonth = Number(body.periodMonth) || new Date().getMonth() + 1;
  const periodYear = Number(body.periodYear) || new Date().getFullYear();

  const sampleReceipt = {
    receipt_number: body.receiptNumber || String(nextInt).padStart(4, '0'),
    payment_date: body.paymentDate || new Date().toISOString().slice(0, 10),
    owner_name: body.ownerName || 'Yatin bhai',
    flat_number: body.flatNumber || '302',
    payment_purpose: body.paymentPurpose || settings.default_payment_purpose || 'Maintenance',
    amount,
    period_month: periodMonth,
    period_year: periodYear,
    period_label: body.periodLabel || getPeriodLabel(periodMonth, periodYear),
    amount_in_words: numberToIndianWords(amount),
    payment_mode: body.paymentMode || settings.default_payment_mode || 'Online',
    transaction_ref: body.transactionRef || '',
    is_revision: Boolean(body.isRevision),
    revision_reason: body.revisionReason || '',
  };

  const html = renderReceiptHtml(sampleReceipt, settings, { forPdf: false });
  res.json({ html, previewReceipt: sampleReceipt });
});

router.get('/', (req, res) => {
  const db = getDb();
  const { where, params } = buildReceiptQuery({
    q: String(req.query.q || '').trim(),
    flat: String(req.query.flat || '').trim(),
    month: req.query.month,
    year: req.query.year,
    paymentMode: String(req.query.paymentMode || '').trim(),
    status: String(req.query.status || '').trim(),
  });

  const receipts = db.prepare(
    `SELECT * FROM receipts ${where} ORDER BY receipt_number_int DESC`
  ).all(...params);

  res.json({ receipts });
});

router.get('/batches', (req, res) => {
  const db = getDb();
  const batches = db.prepare('SELECT * FROM receipt_batches ORDER BY id DESC LIMIT 50').all();
  res.json({ batches });
});

router.get('/export-excel', async (req, res) => {
  try {
    const db = getDb();
    const settings = getAllSettings(db);
    const { where, params } = buildReceiptQuery({
      q: String(req.query.q || '').trim(),
      flat: String(req.query.flat || '').trim(),
      month: req.query.month,
      year: req.query.year,
      paymentMode: String(req.query.paymentMode || '').trim(),
      status: String(req.query.status || 'ISSUED').trim(),
    });

    const receipts = db.prepare(`SELECT * FROM receipts ${where} ORDER BY receipt_number_int ASC`).all(...params);
    const title = req.query.month && req.query.year
      ? `${getPeriodLabel(req.query.month, req.query.year)} Receipt Report`
      : 'Payment Receipt History';
    const buffer = await buildReceiptReportBuffer(receipts, settings, title);

    const filename = req.query.month && req.query.year
      ? `${getMonthName(req.query.month)}_${req.query.year}_Receipt_Report.xlsx`
      : `Shantam_Nirvanta_Receipt_History_${new Date().toISOString().slice(0, 10)}.xlsx`;

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/download-zip', async (req, res) => {
  try {
    const db = getDb();
    const settings = getAllSettings(db);
    const month = Number(req.query.month);
    const year = Number(req.query.year);
    const batchId = Number(req.query.batchId);

    let receipts = [];
    let zipFilename = 'All_Receipts.zip';

    if (batchId) {
      const batch = db.prepare('SELECT * FROM receipt_batches WHERE id = ?').get(batchId);
      if (!batch) return res.status(404).json({ error: 'Batch not found' });
      const filePath = path.join(RECEIPTS_DIR, batch.zip_filename);
      if (batch.zip_filename && fs.existsSync(filePath)) {
        return res.download(filePath, batch.zip_filename);
      }
      receipts = db.prepare(
        `SELECT * FROM receipts WHERE period_month = ? AND period_year = ? AND status = 'ISSUED' ORDER BY receipt_number_int ASC`
      ).all(batch.period_month, batch.period_year);
      zipFilename = `${getMonthName(batch.period_month)}_${batch.period_year}_All_Receipts.zip`;
    } else if (month && year) {
      receipts = db.prepare(
        `SELECT * FROM receipts WHERE period_month = ? AND period_year = ? AND status = 'ISSUED' ORDER BY receipt_number_int ASC`
      ).all(month, year);
      zipFilename = `${getMonthName(month)}_${year}_All_Receipts.zip`;
    } else {
      return res.status(400).json({ error: 'Provide month and year or batchId' });
    }

    if (receipts.length === 0) {
      return res.status(404).json({ error: 'No receipts found for this period' });
    }

    const zip = new JSZip();
    for (const r of receipts) {
      const ensured = await ensureReceiptPdfOnDisk(r, settings);
      zip.file(ensured.filename, ensured.buffer);
    }

    const zipBuffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${zipFilename}"`);
    res.send(zipBuffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/download-monthly-report', async (req, res) => {
  try {
    const db = getDb();
    const settings = getAllSettings(db);
    const month = Number(req.query.month);
    const year = Number(req.query.year);
    if (!month || !year) {
      return res.status(400).json({ error: 'Month and year are required' });
    }
    const receipts = db.prepare(
      `SELECT * FROM receipts WHERE period_month = ? AND period_year = ? AND status = 'ISSUED' ORDER BY receipt_number_int ASC`
    ).all(month, year);
    const periodLabel = getPeriodLabel(month, year);
    const reportFilename = `${getMonthName(month)}_${year}_Receipt_Report.xlsx`;
    const buffer = await buildReceiptReportBuffer(receipts, settings, `${periodLabel} Receipt Report`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${reportFilename}"`);
    res.send(buffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/generate-bulk', async (req, res) => {
  try {
    const {
      periodMonth,
      periodYear,
      paymentDate,
      paymentPurpose = 'Maintenance',
      defaultPaymentMode = 'Online',
      rows = [],
    } = req.body || {};

    const m = Number(periodMonth);
    const y = Number(periodYear);
    if (!m || m < 1 || m > 12 || !y || y < 2000) {
      return res.status(400).json({ error: 'Valid payment month and year are required' });
    }
    if (!paymentDate || !/^\d{4}-\d{2}-\d{2}$/.test(String(paymentDate))) {
      return res.status(400).json({ error: 'Valid payment date (YYYY-MM-DD) is required' });
    }

    const activeRows = (Array.isArray(rows) ? rows : []).filter((r) => !r.excluded);
    if (activeRows.length === 0) {
      return res.status(400).json({ error: 'No valid rows selected to generate receipts' });
    }

    // Validate strictly before assigning any receipt numbers
    const seenFlats = new Set();
    for (const r of activeRows) {
      const flat = String(r.flatNumber || '').trim();
      const owner = String(r.ownerName || '').trim();
      const amt = Number(r.amount);
      const mode = String(r.paymentMode || defaultPaymentMode || 'Online').trim();
      if (!flat || !owner || !Number.isFinite(amt) || amt <= 0) {
        return res.status(400).json({ error: `Invalid row data for flat "${flat || '(blank)'}". Correct or exclude invalid rows first.` });
      }
      if (!['Cash', 'Cheque', 'Online'].includes(mode)) {
        return res.status(400).json({ error: `Invalid payment mode "${mode}" for flat ${flat}` });
      }
      const key = flat.toUpperCase();
      if (seenFlats.has(key)) {
        return res.status(400).json({ error: `Duplicate flat number "${flat}" found in upload. Resolve duplicates before generating.` });
      }
      seenFlats.add(key);
    }

    const periodLabel = getPeriodLabel(m, y);
    const purpose = String(paymentPurpose || 'Maintenance').trim();

    const createdReceipts = runInTransaction((db) => {
      const now = new Date().toISOString();
      db.prepare(
        `INSERT OR IGNORE INTO payment_periods (period_month, period_year, period_label, created_at) VALUES (?, ?, ?, ?)`
      ).run(m, y, periodLabel, now);
      const periodRow = db.prepare('SELECT id FROM payment_periods WHERE period_month = ? AND period_year = ?').get(m, y);

      const inserted = [];
      for (const r of activeRows) {
        const flatNumber = String(r.flatNumber).trim();
        const ownerName = String(r.ownerName).trim();
        const amount = Math.round(Number(r.amount) * 100) / 100;
        const amountInWords = numberToIndianWords(amount);
        const paymentMode = String(r.paymentMode || defaultPaymentMode || 'Online').trim();
        const transactionRef = String(r.transactionRef || '').trim();

        const dupExisting = db.prepare(
          `SELECT r.receipt_number FROM receipts r
           JOIN payment_transactions t ON t.id = r.transaction_id
           WHERE LOWER(t.flat_number) = LOWER(?) AND t.period_month = ? AND t.period_year = ? AND t.payment_purpose = ? AND t.status = 'ACTIVE'`
        ).get(flatNumber, m, y, purpose);

        if (dupExisting) {
          const err = new Error(`Receipt #${dupExisting.receipt_number} already exists for Flat ${flatNumber} (${periodLabel} - ${purpose})`);
          err.statusCode = 409;
          throw err;
        }

        let flatRow = db.prepare('SELECT id, email FROM flats WHERE LOWER(flat_number) = LOWER(?)').get(flatNumber);
        const rowEmail = String(r.email || '').trim();
        if (!flatRow) {
          const flatInfo = db.prepare(
            `INSERT INTO flats (flat_number, owner_name, phone, email, floor, area_sqft, monthly_maintenance, is_active, notes, created_at, updated_at)
             VALUES (?, ?, '', ?, '', 0, ?, 1, 'Auto-added during receipt generation', ?, ?)`
          ).run(flatNumber, ownerName, rowEmail, amount, now, now);
          flatRow = { id: flatInfo.lastInsertRowid, email: rowEmail };
        } else if (rowEmail && !flatRow.email) {
          db.prepare('UPDATE flats SET email = ?, updated_at = ? WHERE id = ?').run(rowEmail, now, flatRow.id);
          flatRow.email = rowEmail;
        }
        const emailTo = rowEmail || flatRow.email || '';

        const txInfo = db.prepare(
          `INSERT INTO payment_transactions
           (flat_id, flat_number, owner_name, period_id, period_month, period_year, period_label, payment_date, payment_purpose, amount, amount_in_words, payment_mode, transaction_ref, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`
        ).run(
          flatRow.id,
          flatNumber,
          ownerName,
          periodRow.id,
          m,
          y,
          periodLabel,
          paymentDate,
          purpose,
          amount,
          amountInWords,
          paymentMode,
          transactionRef,
          now,
          now
        );

        const { receiptNumberInt, receiptNumber } = allocateNextReceiptNumber(db);
        const pdfFilename = buildReceiptFilename({
          receipt_number: receiptNumber,
          flat_number: flatNumber,
          period_month: m,
          period_year: y,
        });
        const pdfPath = path.join(RECEIPTS_DIR, pdfFilename);

        const recInfo = db.prepare(
          `INSERT INTO receipts
           (receipt_number_int, receipt_number, transaction_id, flat_number, owner_name, period_month, period_year, period_label, payment_date, payment_purpose, amount, amount_in_words, payment_mode, transaction_ref, pdf_filename, pdf_path, is_revision, status, print_count, email_to, email_status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'ISSUED', 0, ?, 'PENDING', ?)`
        ).run(
          receiptNumberInt,
          receiptNumber,
          txInfo.lastInsertRowid,
          flatNumber,
          ownerName,
          m,
          y,
          periodLabel,
          paymentDate,
          purpose,
          amount,
          amountInWords,
          paymentMode,
          transactionRef,
          pdfFilename,
          pdfPath,
          emailTo,
          now
        );

        const created = db.prepare('SELECT * FROM receipts WHERE id = ?').get(recInfo.lastInsertRowid);
        logAudit(db, {
          entityType: 'receipt',
          entityId: created.id,
          action: 'GENERATE',
          summary: `Generated Receipt #${receiptNumber} for Flat ${flatNumber} (${ownerName}) - ₹${amount}`,
          after: created,
          actor: req.user.username,
        });
        inserted.push(created);
      }

      return inserted;
    });

    // Render all individual PDFs + ZIP + Excel report
    const db = getDb();
    const settings = getAllSettings(db);
    const zip = new JSZip();

    for (const receipt of createdReceipts) {
      const pdfResult = await writeReceiptPdfToDisk(receipt, settings);
      zip.file(pdfResult.filename, pdfResult.buffer);
    }

    const monthName = getMonthName(m);
    const zipFilename = `${monthName}_${y}_All_Receipts.zip`;
    const reportFilename = `${monthName}_${y}_Receipt_Report.xlsx`;

    const zipBuffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    fs.writeFileSync(path.join(RECEIPTS_DIR, zipFilename), zipBuffer);

    const reportBuffer = await buildReceiptReportBuffer(createdReceipts, settings, `${periodLabel} Receipt Report`);
    fs.writeFileSync(path.join(RECEIPTS_DIR, reportFilename), reportBuffer);

    const totalAmount = Math.round(createdReceipts.reduce((s, r) => s + Number(r.amount), 0) * 100) / 100;
    const batchInfo = db.prepare(
      `INSERT INTO receipt_batches (period_month, period_year, period_label, payment_date, total_receipts, total_amount, zip_filename, report_filename, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(m, y, periodLabel, paymentDate, createdReceipts.length, totalAmount, zipFilename, reportFilename, new Date().toISOString());

    const batch = db.prepare('SELECT * FROM receipt_batches WHERE id = ?').get(batchInfo.lastInsertRowid);

    res.status(201).json({
      batch,
      receipts: createdReceipts,
      zipFilename,
      reportFilename,
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.get('/:id', (req, res) => {
  const db = getDb();
  const receipt = db.prepare('SELECT * FROM receipts WHERE id = ?').get(Number(req.params.id));
  if (!receipt) return res.status(404).json({ error: 'Receipt not found' });

  const audits = db.prepare(
    `SELECT * FROM audit_logs WHERE entity_type = 'receipt' AND (entity_id = ? OR entity_id = ?) ORDER BY id DESC`
  ).all(String(receipt.id), String(receipt.revised_from_receipt_id || ''));

  const revisedTo = db.prepare('SELECT id, receipt_number, created_at FROM receipts WHERE revised_from_receipt_id = ?').get(receipt.id);
  const revisedFrom = receipt.revised_from_receipt_id
    ? db.prepare('SELECT id, receipt_number, created_at FROM receipts WHERE id = ?').get(receipt.revised_from_receipt_id)
    : null;

  res.json({ receipt, audits, revisedTo, revisedFrom });
});

router.get('/:id/preview', (req, res) => {
  const db = getDb();
  const receipt = db.prepare('SELECT * FROM receipts WHERE id = ?').get(Number(req.params.id));
  if (!receipt) return res.status(404).json({ error: 'Receipt not found' });
  const settings = getAllSettings(db);
  const html = renderReceiptHtml(receipt, settings, { forPdf: false });
  res.json({ html, receipt });
});

router.get('/:id/download', async (req, res) => {
  try {
    const db = getDb();
    const receipt = db.prepare('SELECT * FROM receipts WHERE id = ?').get(Number(req.params.id));
    if (!receipt) return res.status(404).json({ error: 'Receipt not found' });
    const settings = getAllSettings(db);
    const force = req.query.regenerate === 'true';
    const ensured = await ensureReceiptPdfOnDisk(receipt, settings, force);

    res.setHeader('Content-Type', 'application/pdf');
    const disposition = req.query.inline === 'true' ? 'inline' : 'attachment';
    res.setHeader('Content-Disposition', `${disposition}; filename="${ensured.filename}"`);
    res.send(ensured.buffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/reprint', async (req, res) => {
  try {
    const db = getDb();
    const id = Number(req.params.id);
    const receipt = db.prepare('SELECT * FROM receipts WHERE id = ?').get(id);
    if (!receipt) return res.status(404).json({ error: 'Receipt not found' });

    const settings = getAllSettings(db);
    await ensureReceiptPdfOnDisk(receipt, settings, false);
    db.prepare('UPDATE receipts SET print_count = print_count + 1 WHERE id = ?').run(id);
    logAudit(db, {
      entityType: 'receipt',
      entityId: id,
      action: 'REPRINT',
      summary: `Reprinted Receipt #${receipt.receipt_number} for Flat ${receipt.flat_number}`,
      actor: req.user.username,
    });
    const updated = db.prepare('SELECT * FROM receipts WHERE id = ?').get(id);
    res.json({ receipt: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/revise', async (req, res) => {
  try {
    const oldId = Number(req.params.id);
    const {
      ownerName,
      flatNumber,
      amount,
      paymentDate,
      paymentPurpose,
      paymentMode,
      transactionRef = '',
      periodMonth,
      periodYear,
      revisionReason = 'Payment correction',
    } = req.body || {};

    const cleanOwner = String(ownerName || '').trim();
    const cleanFlat = String(flatNumber || '').trim();
    const cleanAmount = Math.round(Number(amount) * 100) / 100;
    const cleanMode = String(paymentMode || 'Online').trim();

    if (!cleanOwner || !cleanFlat || !Number.isFinite(cleanAmount) || cleanAmount <= 0) {
      return res.status(400).json({ error: 'Valid flat number, owner name, and positive amount are required' });
    }
    if (!['Cash', 'Cheque', 'Online'].includes(cleanMode)) {
      return res.status(400).json({ error: 'Payment mode must be Cash, Cheque, or Online' });
    }

    const result = runInTransaction((db) => {
      const oldReceipt = db.prepare('SELECT * FROM receipts WHERE id = ?').get(oldId);
      if (!oldReceipt) {
        const err = new Error('Original receipt not found');
        err.statusCode = 404;
        throw err;
      }
      if (oldReceipt.status === 'REVISED') {
        const err = new Error(`Receipt #${oldReceipt.receipt_number} has already been revised. Revise the latest active receipt instead.`);
        err.statusCode = 409;
        throw err;
      }
      const oldTx = db.prepare('SELECT * FROM payment_transactions WHERE id = ?').get(oldReceipt.transaction_id);

      const m = Number(periodMonth) || oldReceipt.period_month;
      const y = Number(periodYear) || oldReceipt.period_year;
      const pLabel = getPeriodLabel(m, y);
      const pDate = paymentDate || oldReceipt.payment_date;
      const pPurpose = String(paymentPurpose || oldReceipt.payment_purpose).trim();
      const now = new Date().toISOString();

      // Mark previous transaction & receipt as superseded/revised without deleting or overwriting
      db.prepare("UPDATE payment_transactions SET status = 'SUPERSEDED', updated_at = ? WHERE id = ?").run(now, oldTx.id);
      db.prepare("UPDATE receipts SET status = 'REVISED' WHERE id = ?").run(oldReceipt.id);

      db.prepare('INSERT OR IGNORE INTO payment_periods (period_month, period_year, period_label, created_at) VALUES (?, ?, ?, ?)').run(m, y, pLabel, now);
      const periodRow = db.prepare('SELECT id FROM payment_periods WHERE period_month = ? AND period_year = ?').get(m, y);
      const flatRow = db.prepare('SELECT id FROM flats WHERE LOWER(flat_number) = LOWER(?)').get(cleanFlat);
      const words = numberToIndianWords(cleanAmount);

      const txInfo = db.prepare(
        `INSERT INTO payment_transactions
         (flat_id, flat_number, owner_name, period_id, period_month, period_year, period_label, payment_date, payment_purpose, amount, amount_in_words, payment_mode, transaction_ref, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`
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
        now
      );

      const { receiptNumberInt, receiptNumber } = allocateNextReceiptNumber(db);
      const pdfFilename = buildReceiptFilename({
        receipt_number: receiptNumber,
        flat_number: cleanFlat,
        period_month: m,
        period_year: y,
      });
      const pdfPath = path.join(RECEIPTS_DIR, pdfFilename);

      const recInfo = db.prepare(
        `INSERT INTO receipts
         (receipt_number_int, receipt_number, transaction_id, flat_number, owner_name, period_month, period_year, period_label, payment_date, payment_purpose, amount, amount_in_words, payment_mode, transaction_ref, pdf_filename, pdf_path, is_revision, revised_from_receipt_id, revision_reason, status, print_count, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 'ISSUED', 0, ?)`
      ).run(
        receiptNumberInt,
        receiptNumber,
        txInfo.lastInsertRowid,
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
        pdfFilename,
        pdfPath,
        oldReceipt.id,
        String(revisionReason || 'Correction').trim(),
        now
      );

      const newReceipt = db.prepare('SELECT * FROM receipts WHERE id = ?').get(recInfo.lastInsertRowid);
      logAudit(db, {
        entityType: 'receipt',
        entityId: newReceipt.id,
        action: 'REVISE',
        summary: `Issued Revised Receipt #${receiptNumber} superseding #${oldReceipt.receipt_number} (${revisionReason})`,
        before: oldReceipt,
        after: newReceipt,
        actor: req.user.username,
      });
      return { oldReceipt, newReceipt };
    });

    const settings = getAllSettings();
    await writeReceiptPdfToDisk(result.newReceipt, settings);
    res.status(201).json(result);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const receipt = await updateReceiptDirectly(req.params.id, req.body, req.user.username);
    res.json({ receipt });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const result = await deleteReceiptDirectly(req.params.id, req.user.username);
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.put('/:id/email', (req, res) => {
  const id = Number(req.params.id);
  const email = String(req.body?.email || '').trim();
  const db = getDb();
  const receipt = db.prepare('SELECT * FROM receipts WHERE id = ?').get(id);
  if (!receipt) return res.status(404).json({ error: 'Receipt not found' });

  db.prepare('UPDATE receipts SET email_to = ? WHERE id = ?').run(email, id);
  if (email) {
    const flatRow = db.prepare('SELECT id, email FROM flats WHERE LOWER(flat_number) = LOWER(?)').get(receipt.flat_number);
    if (flatRow && !flatRow.email) {
      db.prepare('UPDATE flats SET email = ?, updated_at = ? WHERE id = ?').run(email, new Date().toISOString(), flatRow.id);
    }
  }
  const updated = db.prepare('SELECT * FROM receipts WHERE id = ?').get(id);
  res.json({ receipt: updated });
});

router.post('/send-emails', async (req, res) => {
  try {
    const { items = [], receiptIds = [], subject } = req.body || {};
    const normalizedItems = Array.isArray(items) && items.length > 0
      ? items
      : (Array.isArray(receiptIds) ? receiptIds.map((id) => ({ receiptId: id })) : []);
    const result = await sendBulkReceiptEmails({
      items: normalizedItems,
      subject,
      actor: req.user.username,
    });
    res.json(result);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.post('/:id/send-email', async (req, res) => {
  try {
    const result = await sendBulkReceiptEmails({
      items: [{ receiptId: Number(req.params.id), email: req.body?.email }],
      subject: req.body?.subject,
      actor: req.user.username,
    });
    res.json(result.results[0] || result);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

module.exports = router;
