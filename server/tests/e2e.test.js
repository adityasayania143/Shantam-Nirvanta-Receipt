const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const ExcelJS = require('exceljs');
const JSZip = require('jszip');

// Isolate test storage so live user data/receipts are never touched
const TEST_TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'shantam-e2e-'));
process.env.SHANTAM_DATA_DIR = path.join(TEST_TMP_ROOT, 'data');
process.env.SHANTAM_RECEIPTS_DIR = path.join(TEST_TMP_ROOT, 'receipts');
process.env.SHANTAM_BACKUPS_DIR = path.join(TEST_TMP_ROOT, 'backups');
process.env.SHANTAM_DESKTOP_DIR = path.join(TEST_TMP_ROOT, 'desktop');
process.env.SHANTAM_DOCS_DIR = path.join(TEST_TMP_ROOT, 'documents');

const { DB_PATH, closeDb, reopenDb } = require('../db');
const { createApp } = require('../index');
const { closeBrowser, RECEIPTS_DIR } = require('../services/pdfService');
const { numberToIndianWords } = require('../utils/indianFormat');

async function build10FlatExcelBuffer() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Dec 2026');
  ws.addRow(['Flat Number', 'Owner Name', 'Amount Received', 'Payment Mode', 'Transaction Reference']);
  const rows = [
    ['101', 'Rameshbhai Patel', 1000, 'Online', 'UPI1001'],
    ['102', 'Suresh Mehta', 1500, 'Cash', ''],
    ['103', 'Mahesh Shah', 1000, 'Cheque', 'CHQ8841'],
    ['201', 'Kiran Desai', 1250, 'Online', 'UPI2001'],
    ['202', 'Neha Joshi', 1000, 'Online', 'UPI2002'],
    ['301', 'Prakash Trivedi', 2000, 'Cash', ''],
    ['302', 'Yatin bhai', 1000, 'Online', 'TXN123'],
    ['303', 'Rahul Patel', 1500, 'Cash', ''],
    ['304', 'Amit Shah', 1000, 'Online', 'TXN456'],
    ['401', 'Bhavesh Modi', 125000, 'Online', 'NEFT9988'],
  ];
  rows.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function buildInvalidAndDuplicateExcelBuffer() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('InvalidTest');
  ws.addRow(['Flat Number', 'Owner Name', 'Amount Received', 'Payment Mode', 'Transaction Reference']);
  ws.addRow(['501', 'Valid Person', 1000, 'Online', 'TXN501']);
  ws.addRow(['501', 'Duplicate Flat', 1000, 'Cash', '']);
  ws.addRow(['502', '', 1000, 'Cash', '']); // missing owner
  ws.addRow(['503', 'Negative Amt', -500, 'Online', '']); // invalid amount
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function runTests() {
  console.log('--- Shantam Nirvanta E2E Verification Suite ---');

  // Test Indian words helper directly (thousands, lakhs, crores, paise)
  assert.equal(numberToIndianWords(1000), 'Rupees One Thousand Only');
  assert.equal(numberToIndianWords(125000), 'Rupees One Lakh Twenty Five Thousand Only');
  assert.equal(numberToIndianWords(10000000), 'Rupees One Crore Only');
  assert.equal(numberToIndianWords(1500.5), 'Rupees One Thousand Five Hundred and Fifty Paise Only');
  console.log('[PASS] Indian currency amount-in-words (Thousands, Lakhs, Crores, Paise)');

  // Clean slate DB for deterministic E2E testing
  closeDb();
  for (const suffix of ['', '-wal', '-shm']) {
    const f = `${DB_PATH}${suffix}`;
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
  if (fs.existsSync(RECEIPTS_DIR)) {
    for (const file of fs.readdirSync(RECEIPTS_DIR)) {
      fs.unlinkSync(path.join(RECEIPTS_DIR, file));
    }
  }

  let app = createApp();
  let server = app.listen(0);
  let port = server.address().port;
  let baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Login
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'admin123' }),
    });
    assert.equal(loginRes.status, 200);
    const { token } = await loginRes.json();
    assert.ok(token);
    const authHeaders = { Authorization: `Bearer ${token}` };
    console.log('[PASS] Admin login & bearer token authentication');

    // 2. Upload 10-flat Excel & validate
    const excel10Buf = await build10FlatExcelBuffer();
    const form = new FormData();
    form.append('file', new Blob([excel10Buf]), 'december_2026_10_flats.xlsx');
    form.append('periodMonth', '12');
    form.append('periodYear', '2026');
    form.append('paymentPurpose', 'Maintenance');
    form.append('defaultPaymentMode', 'Online');

    const parseRes = await fetch(`${baseUrl}/api/excel/parse`, {
      method: 'POST',
      headers: authHeaders,
      body: form,
    });
    if (parseRes.status !== 200) {
      console.error('Parse error body:', await parseRes.text());
    }
    assert.equal(parseRes.status, 200);
    const parsed = await parseRes.json();
    assert.equal(parsed.rows.length, 10);
    assert.equal(parsed.summary.validCount, 10);
    assert.equal(parsed.summary.invalidCount, 0);
    assert.equal(parsed.summary.totalAmount, 136250);
    console.log('[PASS] 10-flat Excel import & validation');

    // 3. Generate 10 individual PDF receipts + ZIP + Excel report
    const genRes = await fetch(`${baseUrl}/api/receipts/generate-bulk`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        periodMonth: 12,
        periodYear: 2026,
        paymentDate: '2026-12-21',
        paymentPurpose: 'Maintenance',
        defaultPaymentMode: 'Online',
        rows: parsed.rows,
      }),
    });
    assert.equal(genRes.status, 201);
    const generated = await genRes.json();
    assert.equal(generated.receipts.length, 10);
    assert.equal(generated.receipts[0].receipt_number, '0001');
    assert.equal(generated.receipts[9].receipt_number, '0010');
    assert.equal(generated.zipFilename, 'December_2026_All_Receipts.zip');
    assert.equal(generated.reportFilename, 'December_2026_Receipt_Report.xlsx');

    // Verify each PDF exists & starts with %PDF-
    for (const r of generated.receipts) {
      assert.ok(fs.existsSync(r.pdf_path), `Missing PDF ${r.pdf_filename}`);
      const head = fs.readFileSync(r.pdf_path).subarray(0, 5).toString('utf8');
      assert.equal(head, '%PDF-');
    }
    console.log('[PASS] Generated 10 individual A4 PDFs with sequential 4-digit receipt numbers (0001..0010)');

    // 4. Download ZIP & verify 10 PDFs inside
    const zipRes = await fetch(`${baseUrl}/api/receipts/download-zip?batchId=${generated.batch.id}`, {
      headers: authHeaders,
    });
    assert.equal(zipRes.status, 200);
    const zipBuf = Buffer.from(await zipRes.arrayBuffer());
    const zip = await JSZip.loadAsync(zipBuf);
    assert.equal(Object.keys(zip.files).length, 10);
    console.log('[PASS] Bulk ZIP archive contains all 10 individual PDFs');

    // 5. Simulate application restart & verify persistence + re-download preserves receipt number
    server.close();
    closeDb();
    reopenDb();
    app = createApp();
    server = app.listen(0);
    port = server.address().port;
    baseUrl = `http://127.0.0.1:${port}`;

    const listRes = await fetch(`${baseUrl}/api/receipts`, { headers: authHeaders });
    assert.equal(listRes.status, 200);
    const listed = await listRes.json();
    assert.equal(listed.receipts.length, 10);

    const targetReceipt = listed.receipts.find((r) => r.flat_number === '302');
    assert.equal(targetReceipt.receipt_number, '0007');
    const dlRes = await fetch(`${baseUrl}/api/receipts/${targetReceipt.id}/download`, { headers: authHeaders });
    assert.equal(dlRes.status, 200);
    const dlBuf = Buffer.from(await dlRes.arrayBuffer());
    assert.equal(dlBuf.subarray(0, 5).toString('utf8'), '%PDF-');

    // Confirm receipt count did NOT increase after re-download
    const listAfterRes = await fetch(`${baseUrl}/api/receipts`, { headers: authHeaders });
    const listedAfter = await listAfterRes.json();
    assert.equal(listedAfter.receipts.length, 10);
    console.log('[PASS] Restart persistence & re-download preserves original receipt number');

    // 6. Test duplicate & invalid Excel rows detection
    const invalidBuf = await buildInvalidAndDuplicateExcelBuffer();
    const badForm = new FormData();
    badForm.append('file', new Blob([invalidBuf]), 'invalid.xlsx');
    badForm.append('periodMonth', '12');
    badForm.append('periodYear', '2026');
    const badParseRes = await fetch(`${baseUrl}/api/excel/parse`, {
      method: 'POST',
      headers: authHeaders,
      body: badForm,
    });
    const badParsed = await badParseRes.json();
    assert.equal(badParsed.summary.validCount, 1);
    assert.equal(badParsed.summary.invalidCount, 3);

    // Ensure generating with invalid rows is rejected (never silently skipped)
    const rejectGen = await fetch(`${baseUrl}/api/receipts/generate-bulk`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        periodMonth: 12,
        periodYear: 2026,
        paymentDate: '2026-12-21',
        rows: badParsed.rows,
      }),
    });
    assert.equal(rejectGen.status, 400);
    console.log('[PASS] Duplicate & invalid Excel records detected and never silently skipped');

    // 7. Test audited revision (never overwrites original receipt)
    const revRes = await fetch(`${baseUrl}/api/receipts/${targetReceipt.id}/revise`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        flatNumber: '302',
        ownerName: 'Yatin bhai',
        amount: 1200,
        paymentDate: '2026-12-21',
        paymentMode: 'Online',
        transactionRef: 'TXN123-REV',
        revisionReason: 'Updated maintenance rate',
      }),
    });
    assert.equal(revRes.status, 201);
    const revData = await revRes.json();
    assert.equal(revData.newReceipt.receipt_number, '0011');
    assert.equal(revData.newReceipt.is_revision, 1);
    assert.equal(revData.newReceipt.revised_from_receipt_id, targetReceipt.id);
    console.log('[PASS] Audited receipt revision preserves original & issues #0011');

    // 8. Test Database Backup & Restore
    const backupRes = await fetch(`${baseUrl}/api/backup/download`, { headers: authHeaders });
    assert.equal(backupRes.status, 200);
    const backupBuf = Buffer.from(await backupRes.arrayBuffer());
    assert.ok(backupBuf.length > 10000);

    // Mutate DB (add a flat 999), then restore backup and confirm 999 is gone and 11 receipts remain
    await fetch(`${baseUrl}/api/flats`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ flat_number: '999', owner_name: 'Temp Owner' }),
    });

    const restoreForm = new FormData();
    restoreForm.append('file', new Blob([backupBuf]), 'backup.db');
    const restoreRes = await fetch(`${baseUrl}/api/backup/restore`, {
      method: 'POST',
      headers: authHeaders,
      body: restoreForm,
    });
    assert.equal(restoreRes.status, 200);
    const restored = await restoreRes.json();
    assert.equal(restored.restored.receipts, 11);

    const flatsAfterRestore = await (await fetch(`${baseUrl}/api/flats`, { headers: authHeaders })).json();
    assert.equal(flatsAfterRestore.flats.some((f) => f.flat_number === '999'), false);
    console.log('[PASS] Database backup & restore verified');

    // 8b. Test Direct Data Customisation (edit receipt, set next counter, delete single receipt)
    const tablesRes = await fetch(`${baseUrl}/api/backup/tables`, { headers: authHeaders });
    assert.equal(tablesRes.status, 200);
    const tablesData = await tablesRes.json();
    assert.equal(tablesData.receipts.length, 11);

    const editRes = await fetch(`${baseUrl}/api/backup/receipts/${revData.newReceipt.id}`, {
      method: 'PUT',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        receiptNumber: '0011',
        flatNumber: '302',
        ownerName: 'Yatin bhai Patel',
        amount: 2500,
        paymentDate: '2026-12-22',
        periodMonth: 12,
        periodYear: 2026,
        paymentPurpose: 'Maintenance',
        paymentMode: 'Cash',
        transactionRef: 'CUSTOM-1',
      }),
    });
    assert.equal(editRes.status, 200);
    const edited = await editRes.json();
    assert.equal(edited.receipt.owner_name, 'Yatin bhai Patel');
    assert.equal(edited.receipt.amount, 2500);
    assert.equal(edited.receipt.amount_in_words, 'Rupees Two Thousand Five Hundred Only');

    const counterRes = await fetch(`${baseUrl}/api/backup/counter`, {
      method: 'PUT',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ nextReceiptNumber: 50 }),
    });
    assert.equal(counterRes.status, 200);
    const counterData = await counterRes.json();
    assert.equal(counterData.numberingInfo.nextReceiptNumber, '0050');

    const delSingleRes = await fetch(`${baseUrl}/api/backup/receipts/${revData.newReceipt.id}`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    assert.equal(delSingleRes.status, 200);
    const delLastData = await delSingleRes.json();
    assert.equal(delLastData.nextReceiptNumber, '0011');

    // Now delete a receipt IN BETWEEN (#0005 out of 0001..0010) and verify 0006..0010 shift to 0005..0009
    const midTables = await (await fetch(`${baseUrl}/api/backup/tables`, { headers: authHeaders })).json();
    const receipt5 = midTables.receipts.find((r) => r.receipt_number === '0005');
    assert.ok(receipt5);
    const delMidRes = await fetch(`${baseUrl}/api/backup/receipts/${receipt5.id}`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    assert.equal(delMidRes.status, 200);
    const delMidData = await delMidRes.json();
    assert.equal(delMidData.renumberedCount, 5);
    assert.equal(delMidData.nextReceiptNumber, '0010');

    const afterMidTables = await (await fetch(`${baseUrl}/api/backup/tables`, { headers: authHeaders })).json();
    assert.equal(afterMidTables.receipts.length, 9);
    const numsAscending = afterMidTables.receipts.map((r) => r.receipt_number).reverse();
    assert.deepEqual(numsAscending, ['0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009']);
    for (const r of afterMidTables.receipts) {
      assert.ok(fs.existsSync(r.pdf_path), `Expected renumbered PDF on disk: ${r.pdf_filename}`);
    }
    assert.equal(afterMidTables.numberingInfo.nextReceiptNumber, '0010');
    console.log('[PASS] Direct database customisation (edit receipt, set counter, middle-receipt delete & auto-renumbering) verified');

    // 9. Test Delete Data from Database (with confirmation guard & safety snapshot)
    const badResetRes = await fetch(`${baseUrl}/api/backup/reset`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'receipts_only', confirmText: 'NO' }),
    });
    assert.equal(badResetRes.status, 400);

    const resetReceiptsRes = await fetch(`${baseUrl}/api/backup/reset`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'receipts_only', confirmText: 'DELETE', deleteGeneratedFiles: true }),
    });
    assert.equal(resetReceiptsRes.status, 200);
    const resetInfo = await resetReceiptsRes.json();
    assert.equal(resetInfo.deleted.receipts, 9);
    assert.ok(resetInfo.safetySnapshot);

    const afterResetCounts = await (await fetch(`${baseUrl}/api/backup/info`, { headers: authHeaders })).json();
    assert.equal(afterResetCounts.counts.receipts, 0);
    assert.ok(afterResetCounts.counts.flats >= 10); // flats kept in receipts_only mode

    const resetAllRes = await fetch(`${baseUrl}/api/backup/reset`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'all', confirmText: 'DELETE', deleteGeneratedFiles: true }),
    });
    assert.equal(resetAllRes.status, 200);
    const afterResetAllCounts = await (await fetch(`${baseUrl}/api/backup/info`, { headers: authHeaders })).json();
    assert.equal(afterResetAllCounts.counts.flats, 0);
    assert.equal(afterResetAllCounts.counts.receipts, 0);
    console.log('[PASS] Delete database data (receipts_only & all) with safety snapshot verified');

    // 10. Test one-click Desktop Shortcut creation
    const shortcutRes = await fetch(`${baseUrl}/api/settings/create-desktop-shortcut`, {
      method: 'POST',
      headers: authHeaders,
    });
    assert.equal(shortcutRes.status, 200);
    const shortcutData = await shortcutRes.json();
    assert.ok(fs.existsSync(shortcutData.shortcutPath), 'Shortcut .lnk file should exist');
    assert.ok(fs.existsSync(shortcutData.launcherPath), 'Launcher .bat file should exist');
    console.log('[PASS] Desktop shortcut & auto-launcher creation verified');

    // 11. Test Send All Receipts by Email (with real local SMTP server & sent/failed status tracking)
    const receivedEmails = [];
    const smtpServer = net.createServer((socket) => {
      let buffer = '';
      let inData = false;
      let dataLines = [];
      let currentRcpt = '';
      socket.write('220 localhost ESMTP Mock\r\n');
      socket.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        let idx;
        while ((idx = buffer.indexOf('\r\n')) !== -1) {
          const line = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          if (inData) {
            if (line === '.') {
              inData = false;
              receivedEmails.push({ rcpt: currentRcpt, raw: dataLines.join('\r\n') });
              dataLines = [];
              socket.write('250 2.0.0 OK queued\r\n');
            } else {
              dataLines.push(line);
            }
          } else if (/^(EHLO|HELO)/i.test(line)) {
            socket.write('250-localhost\r\n250 OK\r\n');
          } else if (/^MAIL FROM:/i.test(line)) {
            socket.write('250 2.1.0 OK\r\n');
          } else if (/^RCPT TO:/i.test(line)) {
            currentRcpt = line;
            if (line.toLowerCase().includes('bounce@')) {
              socket.write('550 5.1.1 User unknown\r\n');
            } else {
              socket.write('250 2.1.5 OK\r\n');
            }
          } else if (/^DATA$/i.test(line)) {
            inData = true;
            socket.write('354 Start mail input\r\n');
          } else if (/^QUIT$/i.test(line)) {
            socket.write('221 Bye\r\n');
            socket.end();
          } else {
            socket.write('250 OK\r\n');
          }
        }
      });
    });

    await new Promise((resolve) => smtpServer.listen(0, '127.0.0.1', resolve));
    const smtpPort = smtpServer.address().port;

    try {
      const saveSmtpRes = await fetch(`${baseUrl}/api/settings`, {
        method: 'PUT',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          smtp_host: '127.0.0.1',
          smtp_port: String(smtpPort),
          smtp_secure: 'false',
          smtp_user: 'society@shantam.local',
          smtp_from_name: 'Shantam Nirvanta Tower-C',
          email_subject_template: 'Management of the month',
        }),
      });
      assert.equal(saveSmtpRes.status, 200);

      const testSmtpRes = await fetch(`${baseUrl}/api/settings/test-smtp`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(testSmtpRes.status, 200);

      // Generate 3 receipts (1 valid email, 1 bounced email, 1 blank email)
      const genMailRes = await fetch(`${baseUrl}/api/receipts/generate-bulk`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          periodMonth: 1,
          periodYear: 2027,
          paymentDate: '2027-01-05',
          paymentPurpose: 'Maintenance',
          defaultPaymentMode: 'Online',
          rows: [
            { flatNumber: '302', ownerName: 'Yatin bhai', amount: 1000, paymentMode: 'Online', email: 'yatin@example.com' },
            { flatNumber: '303', ownerName: 'Rahul Patel', amount: 1500, paymentMode: 'Cash', email: 'bounce@example.com' },
            { flatNumber: '304', ownerName: 'Amit Shah', amount: 1000, paymentMode: 'Online', email: '' },
          ],
        }),
      });
      assert.equal(genMailRes.status, 201);
      const genMailData = await genMailRes.json();
      assert.equal(genMailData.receipts.length, 3);

      const sendAllRes = await fetch(`${baseUrl}/api/receipts/send-emails`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject: 'Management of the month',
          items: genMailData.receipts.map((r) => ({ receiptId: r.id, email: r.email_to })),
        }),
      });
      assert.equal(sendAllRes.status, 200);
      const sendAllData = await sendAllRes.json();
      assert.equal(sendAllData.summary.total, 3);
      assert.equal(sendAllData.summary.sent, 1);
      assert.equal(sendAllData.summary.failed, 2);

      const r302 = sendAllData.results.find((r) => r.flatNumber === '302');
      const r303 = sendAllData.results.find((r) => r.flatNumber === '303');
      const r304 = sendAllData.results.find((r) => r.flatNumber === '304');
      assert.equal(r302.status, 'SENT');
      assert.equal(r303.status, 'FAILED');
      assert.equal(r304.status, 'FAILED');
      assert.equal(receivedEmails.length, 1);
      assert.ok(receivedEmails[0].raw.includes('Subject: Management of the month'));
      assert.ok(receivedEmails[0].raw.includes('.pdf'));

      // Verify persisted email_status in DB
      const checkHist = await (await fetch(`${baseUrl}/api/receipts`, { headers: authHeaders })).json();
      assert.equal(checkHist.receipts.find((r) => r.flat_number === '302').email_status, 'SENT');
      assert.equal(checkHist.receipts.find((r) => r.flat_number === '303').email_status, 'FAILED');
      assert.equal(checkHist.receipts.find((r) => r.flat_number === '304').email_status, 'FAILED');
      console.log('[PASS] Send All emails with subject "Management of the month" & per-receipt Sent/Not-Sent tracking verified');
    } finally {
      smtpServer.close();
    }

    // 12. Test Builder Documents Vault (Admin only + Re-authentication Gate)
    const unauthDocsRes = await fetch(`${baseUrl}/api/documents`);
    assert.equal(unauthDocsRes.status, 401);

    // Logged-in admin still blocked with 403 DOCS_LOCKED until unlocking with User ID & Password
    const lockedDocsRes = await fetch(`${baseUrl}/api/documents`, { headers: authHeaders });
    assert.equal(lockedDocsRes.status, 403);
    const lockedBody = await lockedDocsRes.json();
    assert.equal(lockedBody.code, 'DOCS_LOCKED');

    const badUnlockRes = await fetch(`${baseUrl}/api/documents/unlock`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'wrong' }),
    });
    assert.equal(badUnlockRes.status, 401);

    const unlockRes = await fetch(`${baseUrl}/api/documents/unlock`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'admin123' }),
    });
    assert.equal(unlockRes.status, 200);
    const { docsToken } = await unlockRes.json();
    assert.ok(docsToken);
    const docsAuthHeaders = { ...authHeaders, 'X-Docs-Token': docsToken };

    const docForm = new FormData();
    docForm.append('category', 'RERA & Registration');
    docForm.append('files', new Blob(['%PDF-1.4 Builder RERA Certificate'], { type: 'application/pdf' }), 'rera_cert.pdf');
    docForm.append('files', new Blob(['Building Plan Notes'], { type: 'text/plain' }), 'tower_c_plan.txt');

    const uploadDocsRes = await fetch(`${baseUrl}/api/documents/upload`, {
      method: 'POST',
      headers: docsAuthHeaders,
      body: docForm,
    });
    assert.equal(uploadDocsRes.status, 201);
    const uploadedDocs = await uploadDocsRes.json();
    assert.equal(uploadedDocs.documents.length, 2);

    const doc1 = uploadedDocs.documents[0];
    const viewDocRes = await fetch(`${baseUrl}/api/documents/${doc1.id}/view`, { headers: docsAuthHeaders });
    assert.equal(viewDocRes.status, 200);
    assert.ok((await viewDocRes.text()).includes('Builder RERA Certificate'));

    const dlDocRes = await fetch(`${baseUrl}/api/documents/${doc1.id}/download`, { headers: docsAuthHeaders });
    assert.equal(dlDocRes.status, 200);
    assert.ok((dlDocRes.headers.get('content-disposition') || '').includes('attachment'));

    const renameDocRes = await fetch(`${baseUrl}/api/documents/${doc1.id}/rename`, {
      method: 'PUT',
      headers: { ...docsAuthHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Official RERA Certificate 2026', category: 'RERA & Registration' }),
    });
    assert.equal(renameDocRes.status, 200);
    const renamedDoc = await renameDocRes.json();
    assert.equal(renamedDoc.document.title, 'Official RERA Certificate 2026');

    const delDocRes = await fetch(`${baseUrl}/api/documents/${doc1.id}`, {
      method: 'DELETE',
      headers: docsAuthHeaders,
    });
    assert.equal(delDocRes.status, 200);
    assert.equal(fs.existsSync(doc1.file_path), false);
    const remainingDocs = await (await fetch(`${baseUrl}/api/documents`, { headers: docsAuthHeaders })).json();
    assert.equal(remainingDocs.documents.length, 1);
    console.log('[PASS] Builder Documents vault (re-auth password gate + upload, view, download, rename, delete) verified');

    // 13. Test Multi-Administrator Management & Protected "aditya" account
    const createAdityaRes = await fetch(`${baseUrl}/api/auth/admins`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'aditya',
        password: 'adityapass',
        full_name: 'Aditya Founder',
        role: 'SUPER_ADMIN',
      }),
    });
    assert.equal(createAdityaRes.status, 201);
    const { admin: adityaAdmin } = await createAdityaRes.json();

    // Another admin ("admin") cannot delete or modify "aditya"
    const delAdityaByOther = await fetch(`${baseUrl}/api/auth/admins/${adityaAdmin.id}`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    assert.equal(delAdityaByOther.status, 403);

    const editAdityaByOther = await fetch(`${baseUrl}/api/auth/admins/${adityaAdmin.id}`, {
      method: 'PUT',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'hacked' }),
    });
    assert.equal(editAdityaByOther.status, 403);

    const createAdminRes = await fetch(`${baseUrl}/api/auth/admins`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'treasurer2',
        password: 'pass1234',
        full_name: 'Second Treasurer',
        email: 'treasurer2@example.com',
        role: 'ADMIN',
      }),
    });
    assert.equal(createAdminRes.status, 201);
    const { admin: admin2 } = await createAdminRes.json();

    const login2Res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'treasurer2', password: 'pass1234' }),
    });
    assert.equal(login2Res.status, 200);
    const { token: token2 } = await login2Res.json();
    assert.ok(token2);

    const updateAdminRes = await fetch(`${baseUrl}/api/auth/admins/${admin2.id}`, {
      method: 'PUT',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'treasurer2',
        full_name: 'Updated Treasurer',
        role: 'SUPER_ADMIN',
        password: 'newpass5678',
      }),
    });
    assert.equal(updateAdminRes.status, 200);
    const updatedAdminData = await updateAdminRes.json();
    assert.equal(updatedAdminData.admin.full_name, 'Updated Treasurer');
    assert.equal(updatedAdminData.admin.role, 'SUPER_ADMIN');

    const login2NewRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'treasurer2', password: 'newpass5678' }),
    });
    assert.equal(login2NewRes.status, 200);

    // Prevent deleting self (admin id 1)
    const selfDelRes = await fetch(`${baseUrl}/api/auth/admins/1`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    assert.equal(selfDelRes.status, 400);

    const delAdminRes = await fetch(`${baseUrl}/api/auth/admins/${admin2.id}`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    assert.equal(delAdminRes.status, 200);

    const login2AfterDel = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'treasurer2', password: 'newpass5678' }),
    });
    assert.equal(login2AfterDel.status, 401);
    console.log('[PASS] Multi-Administrator management & protected "aditya" account verified');

    // 14. Test Flat Management Share Certificate Number field (create, search, update)
    const createFlatScRes = await fetch(`${baseUrl}/api/flats`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        flat_number: '601',
        owner_name: 'Ketanbhai Shah',
        share_certificate_number: 'SC-2026-601',
        monthly_maintenance: 1200,
      }),
    });
    assert.equal(createFlatScRes.status, 201);
    const { flat: createdFlatSc } = await createFlatScRes.json();
    assert.equal(createdFlatSc.share_certificate_number, 'SC-2026-601');

    const searchScRes = await fetch(`${baseUrl}/api/flats?q=SC-2026-601`, { headers: authHeaders });
    const searchScData = await searchScRes.json();
    assert.equal(searchScData.flats.length, 1);
    assert.equal(searchScData.flats[0].flat_number, '601');

    const updateFlatScRes = await fetch(`${baseUrl}/api/flats/${createdFlatSc.id}`, {
      method: 'PUT',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ share_certificate_number: 'SC-2026-601-REV' }),
    });
    assert.equal(updateFlatScRes.status, 200);
    const { flat: updatedFlatSc } = await updateFlatScRes.json();
    assert.equal(updatedFlatSc.share_certificate_number, 'SC-2026-601-REV');
    console.log('[PASS] Flat Management Share Certificate Number field verified');

    console.log('\nALL E2E TESTS PASSED!');
  } finally {
    server.close();
    await closeBrowser();
    closeDb();
    fs.rmSync(TEST_TMP_ROOT, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('E2E TEST FAILED:', err);
  process.exit(1);
});
