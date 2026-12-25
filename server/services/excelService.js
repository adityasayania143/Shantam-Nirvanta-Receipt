const XLSX = require('xlsx');
const ExcelJS = require('exceljs');
const { formatDate, getPeriodLabel, numberToIndianWords } = require('../utils/indianFormat');

function normalizeHeader(h) {
  return String(h || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function autoDetectColumnMap(headers) {
  const map = {
    flatNumber: '',
    ownerName: '',
    amount: '',
    paymentMode: '',
    transactionRef: '',
    email: '',
  };

  for (const raw of headers) {
    const h = normalizeHeader(raw);
    if (!map.flatNumber && (h === 'flat' || h === 'flat no' || h === 'flat number' || h === 'flatno' || h === 'unit' || h === 'unit no')) {
      map.flatNumber = raw;
      continue;
    }
    if (!map.ownerName && (h === 'owner' || h === 'owner name' || h === 'flat owner' || h === 'flat owner name' || h === 'name' || h === 'received from' || h === 'member name' || h === 'resident name')) {
      map.ownerName = raw;
      continue;
    }
    if (!map.amount && (h === 'amount' || h === 'amount received' || h === 'received amount' || h === 'maintenance' || h === 'maintenance amount' || h === 'total' || h === 'paid')) {
      map.amount = raw;
      continue;
    }
    if (!map.paymentMode && (h === 'payment mode' || h === 'mode' || h === 'pay mode' || h === 'payment method' || h === 'method')) {
      map.paymentMode = raw;
      continue;
    }
    if (!map.transactionRef && (h.includes('ref') || h.includes('txn') || h.includes('transaction') || h.includes('utr') || h.includes('cheque'))) {
      map.transactionRef = raw;
      continue;
    }
    if (!map.email && (h === 'email' || h === 'email id' || h === 'owner email' || h === 'mail' || h.includes('email'))) {
      map.email = raw;
    }
  }

  // Fallback partial matching if exact didn't hit
  for (const raw of headers) {
    const h = normalizeHeader(raw);
    if (!map.flatNumber && h.includes('flat')) map.flatNumber = raw;
    else if (!map.ownerName && (h.includes('owner') || h.includes('name'))) map.ownerName = raw;
    else if (!map.amount && (h.includes('amount') || h.includes('rs') || h.includes('fee'))) map.amount = raw;
    else if (!map.paymentMode && h.includes('mode')) map.paymentMode = raw;
  }

  return map;
}

function parseExcelBuffer(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error('The uploaded Excel file contains no worksheets.');
  }
  const sheet = workbook.Sheets[sheetName];
  const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true });
  // Trim trailing empty rows
  const nonEmptyRows = matrix.filter((row) => Array.isArray(row) && row.some((cell) => String(cell ?? '').trim() !== ''));
  if (nonEmptyRows.length < 2) {
    throw new Error('Excel sheet must contain a header row and at least one data row.');
  }

  const rawHeaders = nonEmptyRows[0].map((h, idx) => {
    const clean = String(h ?? '').trim();
    return clean || `Column_${idx + 1}`;
  });

  const rows = nonEmptyRows.slice(1).map((rowArr, idx) => {
    const obj = { __rowNumber: idx + 2 };
    rawHeaders.forEach((header, colIdx) => {
      obj[header] = rowArr[colIdx] !== undefined && rowArr[colIdx] !== null ? String(rowArr[colIdx]).trim() : '';
    });
    return obj;
  });

  return {
    sheetName,
    headers: rawHeaders,
    detectedMap: autoDetectColumnMap(rawHeaders),
    rows,
  };
}

function normalizePaymentMode(rawValue, defaultMode = 'Online') {
  const v = String(rawValue || '').trim().toLowerCase();
  if (!v) return { mode: defaultMode, invalid: false };
  if (v === 'cash') return { mode: 'Cash', invalid: false };
  if (v === 'cheque' || v === 'check') return { mode: 'Cheque', invalid: false };
  if (v === 'online' || v === 'upi' || v === 'neft' || v === 'imps' || v === 'rtgs' || v === 'bank transfer') {
    return { mode: 'Online', invalid: false };
  }
  return { mode: rawValue, invalid: true };
}

function parseNumericAmount(raw) {
  if (typeof raw === 'number') return raw;
  const cleaned = String(raw || '').replace(/[₹,\s]/g, '').trim();
  if (!cleaned) return NaN;
  return Number(cleaned);
}

function validateMappedRows({
  rows,
  columnMap,
  defaultPaymentMode = 'Online',
  periodMonth,
  periodYear,
  paymentPurpose = 'Maintenance',
  db,
}) {
  const registeredFlats = db.prepare('SELECT id, flat_number, owner_name, email, is_active FROM flats').all();
  const flatByNumber = new Map();
  for (const f of registeredFlats) {
    flatByNumber.set(String(f.flat_number).trim().toUpperCase(), f);
  }

  const existingActive = db.prepare(
    `SELECT r.flat_number, r.receipt_number
     FROM receipts r
     JOIN payment_transactions t ON t.id = r.transaction_id
     WHERE t.period_month = ? AND t.period_year = ? AND t.payment_purpose = ? AND t.status = 'ACTIVE'`
  ).all(periodMonth, periodYear, paymentPurpose);

  const alreadyPaidMap = new Map();
  for (const row of existingActive) {
    alreadyPaidMap.set(String(row.flat_number).trim().toUpperCase(), row.receipt_number);
  }

  const seenFlats = new Map();
  const validated = [];

  for (let i = 0; i < rows.length; i++) {
    const rawRow = rows[i];
    const rowNumber = rawRow.__rowNumber || i + 2;
    const flatNumber = String(columnMap.flatNumber ? (rawRow[columnMap.flatNumber] ?? '') : '').trim();
    const ownerName = String(columnMap.ownerName ? (rawRow[columnMap.ownerName] ?? '') : '').trim();
    const amountRaw = columnMap.amount ? (rawRow[columnMap.amount] ?? '') : '';
    const rawMode = columnMap.paymentMode ? (rawRow[columnMap.paymentMode] ?? '') : '';
    const transactionRef = String(columnMap.transactionRef ? (rawRow[columnMap.transactionRef] ?? '') : '').trim();
    const rawEmail = String(columnMap.email ? (rawRow[columnMap.email] ?? '') : '').trim();

    const errors = [];
    const warnings = [];

    if (!flatNumber) {
      errors.push('Flat Number is required');
    }
    if (!ownerName) {
      errors.push('Owner Name is required');
    }

    const amount = parseNumericAmount(amountRaw);
    if (!Number.isFinite(amount) || amount <= 0) {
      errors.push('Amount must be a positive number');
    }

    const modeCheck = normalizePaymentMode(rawMode, defaultPaymentMode);
    if (modeCheck.invalid) {
      errors.push(`Unsupported payment mode "${rawMode}" (use Cash, Cheque, or Online)`);
    }

    const flatKey = flatNumber.toUpperCase();
    let resolvedEmail = rawEmail;
    if (flatKey) {
      if (seenFlats.has(flatKey)) {
        errors.push(`Duplicate Flat Number in Excel (first seen on row ${seenFlats.get(flatKey)})`);
      } else {
        seenFlats.set(flatKey, rowNumber);
      }

      if (alreadyPaidMap.has(flatKey)) {
        errors.push(`Receipt #${alreadyPaidMap.get(flatKey)} already exists for ${getPeriodLabel(periodMonth, periodYear)}`);
      }

      const registered = flatByNumber.get(flatKey);
      if (!registered) {
        warnings.push('Flat not yet registered in Flat Management (will auto-register or link if generated)');
      } else {
        if (!resolvedEmail && registered.email) {
          resolvedEmail = registered.email.trim();
        }
        if (!registered.is_active) {
          warnings.push('Flat is marked inactive in Flat Management');
        }
        if (ownerName && registered.owner_name.trim().toLowerCase() !== ownerName.toLowerCase()) {
          warnings.push(`Excel owner "${ownerName}" differs from registered owner "${registered.owner_name}"`);
        }
      }
    }

    if (resolvedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resolvedEmail)) {
      warnings.push(`Email "${resolvedEmail}" does not look valid`);
    }

    validated.push({
      rowNumber,
      flatNumber,
      ownerName,
      amount: Number.isFinite(amount) ? Math.round(amount * 100) / 100 : 0,
      amountRaw: String(amountRaw ?? ''),
      amountInWords: Number.isFinite(amount) && amount > 0 ? numberToIndianWords(amount) : '',
      paymentMode: modeCheck.invalid ? String(rawMode) : modeCheck.mode,
      transactionRef,
      email: resolvedEmail,
      valid: errors.length === 0,
      excluded: false,
      errors,
      warnings,
    });
  }

  const validRows = validated.filter((r) => r.valid);
  const totalAmount = validRows.reduce((acc, r) => acc + r.amount, 0);

  return {
    rows: validated,
    summary: {
      totalRows: validated.length,
      validCount: validRows.length,
      invalidCount: validated.length - validRows.length,
      warningCount: validated.filter((r) => r.warnings.length > 0).length,
      totalAmount: Math.round(totalAmount * 100) / 100,
    },
  };
}

async function buildSampleTemplateBuffer() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Monthly Maintenance');

  ws.columns = [
    { header: 'Flat Number', key: 'flatNumber', width: 16 },
    { header: 'Owner Name', key: 'ownerName', width: 28 },
    { header: 'Amount Received', key: 'amount', width: 18 },
    { header: 'Payment Mode', key: 'paymentMode', width: 18 },
    { header: 'Transaction Reference', key: 'transactionRef', width: 24 },
  ];

  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD81B73' } };
  headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
  headerRow.height = 24;

  const sampleRows = [
    { flatNumber: '302', ownerName: 'Yatin bhai', amount: 1000, paymentMode: 'Online', transactionRef: 'TXN123' },
    { flatNumber: '303', ownerName: 'Rahul Patel', amount: 1500, paymentMode: 'Cash', transactionRef: '' },
    { flatNumber: '304', ownerName: 'Amit Shah', amount: 1000, paymentMode: 'Online', transactionRef: 'TXN456' },
  ];

  sampleRows.forEach((r) => ws.addRow(r));
  ws.getColumn('amount').numFmt = '#,##0.00';

  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

async function buildReceiptReportBuffer(receipts, settings, title = 'Receipt Report') {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Receipts');

  ws.mergeCells('A1:I1');
  const titleCell = ws.getCell('A1');
  titleCell.value = `${settings.society_name || 'Shantam Nirvanta'} (${settings.tower_name || 'Tower-C'}) - ${title}`;
  titleCell.font = { bold: true, size: 13, color: { argb: 'FF4A1244' } };
  titleCell.alignment = { horizontal: 'left', vertical: 'middle' };
  ws.getRow(1).height = 24;

  ws.addRow([]);
  const headers = [
    'Receipt No.',
    'Date',
    'Flat No.',
    'Received From',
    'Payment Period',
    'Purpose',
    'Amount (₹)',
    'Payment Mode',
    'Transaction Ref',
  ];
  const headerRow = ws.addRow(headers);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD81B73' } };
  headerRow.height = 22;

  let totalAmount = 0;
  for (const r of receipts) {
    totalAmount += Number(r.amount || 0);
    ws.addRow([
      r.receipt_number,
      formatDate(r.payment_date, settings.date_format || 'DD/MM/YYYY'),
      r.flat_number,
      r.owner_name,
      r.period_label,
      r.payment_purpose,
      Number(r.amount || 0),
      r.payment_mode,
      r.transaction_ref || '',
    ]);
  }

  const totalRow = ws.addRow(['', '', '', 'TOTAL', `${receipts.length} Receipts`, '', totalAmount, '', '']);
  totalRow.font = { bold: true, color: { argb: 'FF4A1244' } };
  totalRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDE8F2' } };

  ws.columns = [
    { width: 14 },
    { width: 14 },
    { width: 12 },
    { width: 28 },
    { width: 18 },
    { width: 16 },
    { width: 15 },
    { width: 15 },
    { width: 24 },
  ];
  ws.getColumn(7).numFmt = '#,##0.00';

  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

function parseFlatsExcelBuffer(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new Error('Empty workbook');
  const sheet = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
  return rows.map((row, idx) => {
    const entries = Object.entries(row);
    const findVal = (preds) => {
      for (const [k, v] of entries) {
        const nk = normalizeHeader(k);
        if (preds.some((p) => nk.includes(p))) return String(v ?? '').trim();
      }
      return '';
    };
    const flatNumber = findVal(['flat']);
    const ownerName = findVal(['owner', 'name']);
    const phone = findVal(['phone', 'mobile', 'contact']);
    const email = findVal(['email']);
    const shareCertificateNumber = findVal(['share', 'certificate']);
    const floor = findVal(['floor']);
    const maintRaw = findVal(['maintenance', 'amount', 'fee']);
    const monthlyMaintenance = parseNumericAmount(maintRaw);
    return {
      rowNumber: idx + 2,
      flatNumber,
      ownerName,
      phone,
      email,
      shareCertificateNumber,
      floor,
      monthlyMaintenance: Number.isFinite(monthlyMaintenance) && monthlyMaintenance > 0 ? monthlyMaintenance : 1000,
    };
  });
}

module.exports = {
  autoDetectColumnMap,
  parseExcelBuffer,
  validateMappedRows,
  buildSampleTemplateBuffer,
  buildReceiptReportBuffer,
  parseFlatsExcelBuffer,
};
