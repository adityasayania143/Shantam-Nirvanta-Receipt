const express = require('express');
const multer = require('multer');
const { getDb, getPublicSettings } = require('../db');
const {
  parseExcelBuffer,
  validateMappedRows,
  buildSampleTemplateBuffer,
} = require('../services/excelService');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

router.get('/template', async (req, res) => {
  try {
    const buffer = await buildSampleTemplateBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="Shantam_Nirvanta_Sample_Import.xlsx"');
    res.send(buffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/parse', upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Please upload an Excel file (.xlsx or .xls)' });
  }
  const ext = (req.file.originalname || '').toLowerCase();
  if (!ext.endsWith('.xlsx') && !ext.endsWith('.xls')) {
    return res.status(400).json({ error: 'Only .xlsx and .xls files are supported' });
  }

  try {
    const db = getDb();
    const settings = getPublicSettings(db);
    const now = new Date();
    const periodMonth = Number(req.body.periodMonth) || now.getMonth() + 1;
    const periodYear = Number(req.body.periodYear) || now.getFullYear();
    const paymentPurpose = String(req.body.paymentPurpose || settings.default_payment_purpose || 'Maintenance').trim();
    const defaultPaymentMode = String(req.body.defaultPaymentMode || settings.default_payment_mode || 'Online').trim();

    const parsed = parseExcelBuffer(req.file.buffer);
    let customMap = parsed.detectedMap;
    if (req.body.columnMap) {
      try {
        customMap = { ...parsed.detectedMap, ...JSON.parse(req.body.columnMap) };
      } catch {
        // ignore invalid JSON columnMap
      }
    }

    const validation = validateMappedRows({
      rows: parsed.rows,
      columnMap: customMap,
      defaultPaymentMode,
      periodMonth,
      periodYear,
      paymentPurpose,
      db,
    });

    res.json({
      filename: req.file.originalname,
      sheetName: parsed.sheetName,
      headers: parsed.headers,
      columnMap: customMap,
      rawRows: parsed.rows,
      rows: validation.rows,
      summary: validation.summary,
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/revalidate', (req, res) => {
  try {
    const db = getDb();
    const {
      rawRows = [],
      editedRows = null,
      columnMap,
      periodMonth,
      periodYear,
      paymentPurpose = 'Maintenance',
      defaultPaymentMode = 'Online',
    } = req.body || {};

    let rowsToValidate = rawRows;
    let mapToUse = columnMap;

    // Support re-validating directly from edited preview rows
    if (Array.isArray(editedRows) && editedRows.length > 0) {
      mapToUse = {
        flatNumber: 'flatNumber',
        ownerName: 'ownerName',
        amount: 'amount',
        paymentMode: 'paymentMode',
        transactionRef: 'transactionRef',
        email: 'email',
      };
      rowsToValidate = editedRows.map((r, idx) => ({
        __rowNumber: r.rowNumber || idx + 2,
        flatNumber: r.flatNumber ?? '',
        ownerName: r.ownerName ?? '',
        amount: r.amountRaw !== undefined && r.amountRaw !== '' ? r.amountRaw : (r.amount ?? ''),
        paymentMode: r.paymentMode ?? '',
        transactionRef: r.transactionRef ?? '',
        email: r.email ?? '',
        __excluded: Boolean(r.excluded),
      }));
    }

    const validation = validateMappedRows({
      rows: rowsToValidate,
      columnMap: mapToUse,
      defaultPaymentMode,
      periodMonth: Number(periodMonth),
      periodYear: Number(periodYear),
      paymentPurpose: String(paymentPurpose || 'Maintenance').trim(),
      db,
    });

    if (Array.isArray(editedRows)) {
      validation.rows = validation.rows.map((r, idx) => ({
        ...r,
        excluded: Boolean(editedRows[idx]?.excluded),
      }));
      const activeValid = validation.rows.filter((r) => !r.excluded && r.valid);
      validation.summary = {
        totalRows: validation.rows.length,
        validCount: activeValid.length,
        invalidCount: validation.rows.filter((r) => !r.excluded && !r.valid).length,
        excludedCount: validation.rows.filter((r) => r.excluded).length,
        warningCount: validation.rows.filter((r) => !r.excluded && r.warnings.length > 0).length,
        totalAmount: Math.round(activeValid.reduce((s, r) => s + r.amount, 0) * 100) / 100,
      };
    }

    res.json(validation);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
