const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { renderReceiptHtml } = require('../utils/receiptTemplate');
const { getMonthName } = require('../utils/indianFormat');

const RECEIPTS_DIR = process.env.SHANTAM_RECEIPTS_DIR
  ? path.resolve(process.env.SHANTAM_RECEIPTS_DIR)
  : path.resolve(__dirname, '..', '..', 'storage', 'receipts');
fs.mkdirSync(RECEIPTS_DIR, { recursive: true });

let browserPromise = null;

function findBrowserExecutable() {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

async function getBrowser() {
  if (browserPromise) {
    try {
      const existing = await browserPromise;
      if (existing.isConnected()) return existing;
    } catch {
      browserPromise = null;
    }
  }

  const executablePath = findBrowserExecutable();
  browserPromise = chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
  return browserPromise;
}

async function closeBrowser() {
  if (browserPromise) {
    try {
      const b = await browserPromise;
      await b.close();
    } catch {
      // ignore
    }
    browserPromise = null;
  }
}

function sanitizeSegment(str) {
  return String(str || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'NA';
}

function buildReceiptFilename(receipt) {
  const monthName = getMonthName(receipt.period_month) || String(receipt.period_month);
  const safeFlat = sanitizeSegment(receipt.flat_number);
  const safeMonth = sanitizeSegment(monthName);
  const safeYear = sanitizeSegment(receipt.period_year);
  return `Receipt_${receipt.receipt_number}_Flat_${safeFlat}_${safeMonth}_${safeYear}.pdf`;
}

async function generateReceiptPdfBuffer(receipt, settings) {
  const html = renderReceiptHtml(receipt, settings, { forPdf: true });
  const browser = await getBrowser();
  const context = await browser.newContext({ viewport: { width: 900, height: 1200 }, deviceScaleFactor: 2 });
  try {
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    const pdfBuffer = await page.pdf({
      format: 'A4',
      landscape: false,
      printBackground: true,
      margin: { top: '0mm', right: '0mm', bottom: '0mm', left: '0mm' },
      preferCSSPageSize: true,
    });
    return Buffer.from(pdfBuffer);
  } finally {
    await context.close();
  }
}

async function generateReceiptPngBuffer(receipt, settings) {
  const html = renderReceiptHtml(receipt, settings, { forPdf: true });
  const browser = await getBrowser();
  const context = await browser.newContext({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: 2 });
  try {
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    const card = page.locator('.receipt-card');
    const pngBuffer = await card.screenshot({ type: 'png' });
    return Buffer.from(pngBuffer);
  } finally {
    await context.close();
  }
}

async function writeReceiptPdfToDisk(receipt, settings) {
  fs.mkdirSync(RECEIPTS_DIR, { recursive: true });
  const filename = receipt.pdf_filename || buildReceiptFilename(receipt);
  const fullPath = path.join(RECEIPTS_DIR, filename);
  const buffer = await generateReceiptPdfBuffer(receipt, settings);
  fs.writeFileSync(fullPath, buffer);
  return { filename, fullPath, buffer };
}

async function ensureReceiptPdfOnDisk(receipt, settings, forceRegenerate = false) {
  const filename = receipt.pdf_filename || buildReceiptFilename(receipt);
  const fullPath = receipt.pdf_path && fs.existsSync(receipt.pdf_path) && !forceRegenerate
    ? receipt.pdf_path
    : path.join(RECEIPTS_DIR, filename);

  if (!forceRegenerate && fs.existsSync(fullPath)) {
    return { filename, fullPath, buffer: fs.readFileSync(fullPath) };
  }
  return writeReceiptPdfToDisk({ ...receipt, pdf_filename: filename }, settings);
}

module.exports = {
  RECEIPTS_DIR,
  buildReceiptFilename,
  generateReceiptPdfBuffer,
  generateReceiptPngBuffer,
  writeReceiptPdfToDisk,
  ensureReceiptPdfOnDisk,
  closeBrowser,
};
