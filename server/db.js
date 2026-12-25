const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = process.env.SHANTAM_DATA_DIR ? path.resolve(process.env.SHANTAM_DATA_DIR) : path.join(ROOT_DIR, 'data');
const DB_PATH = path.join(DATA_DIR, 'shantam_nirvanta.db');

let dbInstance = null;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  const derived = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

const DEFAULT_SETTINGS = {
  society_name: 'Shantam Nirvanta CO OP Housing Service Society Limited',
  tower_name: 'Tower-C',
  society_address: 'Near Aditya Edifice, Chaani Side Canal Road, Chhani, Vadodara 391740',
  registration_number: 'CSVADSAHAA202604968',
  society_logo: '',
  receipt_background: '',
  signatory_name: '',
  signatory_designation: 'Treasurer',
  default_payment_purpose: 'Maintenance',
  default_payment_mode: 'Online',
  starting_receipt_number: '1',
  date_format: 'DD/MM/YYYY',
  currency_format: 'INR',
  admin_username: 'admin',
  auth_enabled: 'true',
  auth_secret: '',
  smtp_host: 'smtp.gmail.com',
  smtp_port: '587',
  smtp_secure: 'false',
  smtp_user: '',
  smtp_pass: '',
  smtp_from_name: 'Shantam Nirvanta Tower-C',
  email_subject_template: 'Management of the month',
};

function ensureSchema(db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS flats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      flat_number TEXT NOT NULL UNIQUE,
      owner_name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      share_certificate_number TEXT NOT NULL DEFAULT '',
      floor TEXT NOT NULL DEFAULT '',
      area_sqft REAL NOT NULL DEFAULT 0,
      monthly_maintenance REAL NOT NULL DEFAULT 1000,
      is_active INTEGER NOT NULL DEFAULT 1,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_periods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      period_month INTEGER NOT NULL,
      period_year INTEGER NOT NULL,
      period_label TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(period_month, period_year)
    );

    CREATE TABLE IF NOT EXISTS payment_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      flat_id INTEGER REFERENCES flats(id) ON DELETE SET NULL,
      flat_number TEXT NOT NULL,
      owner_name TEXT NOT NULL,
      period_id INTEGER NOT NULL REFERENCES payment_periods(id),
      period_month INTEGER NOT NULL,
      period_year INTEGER NOT NULL,
      period_label TEXT NOT NULL,
      payment_date TEXT NOT NULL,
      payment_purpose TEXT NOT NULL DEFAULT 'Maintenance',
      amount REAL NOT NULL,
      amount_in_words TEXT NOT NULL,
      payment_mode TEXT NOT NULL CHECK(payment_mode IN ('Cash', 'Cheque', 'Online')),
      transaction_ref TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'SUPERSEDED', 'VOID')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_active_flat_period_purpose
      ON payment_transactions(flat_number, period_month, period_year, payment_purpose)
      WHERE status = 'ACTIVE';

    CREATE TABLE IF NOT EXISTS receipts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_number_int INTEGER NOT NULL UNIQUE,
      receipt_number TEXT NOT NULL UNIQUE,
      transaction_id INTEGER NOT NULL UNIQUE REFERENCES payment_transactions(id),
      flat_number TEXT NOT NULL,
      owner_name TEXT NOT NULL,
      period_month INTEGER NOT NULL,
      period_year INTEGER NOT NULL,
      period_label TEXT NOT NULL,
      payment_date TEXT NOT NULL,
      payment_purpose TEXT NOT NULL,
      amount REAL NOT NULL,
      amount_in_words TEXT NOT NULL,
      payment_mode TEXT NOT NULL,
      transaction_ref TEXT NOT NULL DEFAULT '',
      pdf_filename TEXT NOT NULL,
      pdf_path TEXT NOT NULL,
      is_revision INTEGER NOT NULL DEFAULT 0,
      revised_from_receipt_id INTEGER REFERENCES receipts(id),
      revision_reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ISSUED' CHECK(status IN ('ISSUED', 'REVISED')),
      print_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS receipt_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      period_month INTEGER NOT NULL,
      period_year INTEGER NOT NULL,
      period_label TEXT NOT NULL,
      payment_date TEXT NOT NULL,
      total_receipts INTEGER NOT NULL,
      total_amount REAL NOT NULL,
      zip_filename TEXT NOT NULL DEFAULT '',
      report_filename TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS receipt_counter (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      last_number INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      action TEXT NOT NULL,
      summary TEXT NOT NULL,
      before_json TEXT,
      after_json TEXT,
      actor TEXT NOT NULL DEFAULT 'admin',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS administrators (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'ADMIN' CHECK(role IN ('SUPER_ADMIN', 'ADMIN')),
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS builder_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      original_filename TEXT NOT NULL,
      stored_filename TEXT NOT NULL UNIQUE,
      file_path TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
      file_size INTEGER NOT NULL DEFAULT 0,
      category TEXT NOT NULL DEFAULT 'General',
      uploaded_by TEXT NOT NULL DEFAULT 'admin',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_receipts_flat ON receipts(flat_number);
    CREATE INDEX IF NOT EXISTS idx_receipts_period ON receipts(period_year, period_month);
    CREATE INDEX IF NOT EXISTS idx_receipts_status ON receipts(status);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
  `);

  const now = new Date().toISOString();
  const insertSetting = db.prepare(
    'INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)'
  );
  for (const [key, val] of Object.entries(DEFAULT_SETTINGS)) {
    const value = key === 'auth_secret' ? crypto.randomBytes(32).toString('hex') : val;
    insertSetting.run(key, value, now);
  }

  insertSetting.run('admin_password_hash', hashPassword('admin123'), now);
  db.prepare('INSERT OR IGNORE INTO receipt_counter (id, last_number) VALUES (1, 0)').run();

  // Safe migrations for email delivery tracking on existing databases
  const receiptCols = new Set(db.prepare('PRAGMA table_info(receipts)').all().map((c) => c.name));
  if (!receiptCols.has('email_to')) {
    db.exec("ALTER TABLE receipts ADD COLUMN email_to TEXT NOT NULL DEFAULT '';");
  }
  if (!receiptCols.has('email_status')) {
    db.exec("ALTER TABLE receipts ADD COLUMN email_status TEXT NOT NULL DEFAULT 'PENDING';");
  }
  if (!receiptCols.has('email_sent_at')) {
    db.exec("ALTER TABLE receipts ADD COLUMN email_sent_at TEXT NOT NULL DEFAULT '';");
  }
  if (!receiptCols.has('email_error')) {
    db.exec("ALTER TABLE receipts ADD COLUMN email_error TEXT NOT NULL DEFAULT '';");
  }

  const flatCols = new Set(db.prepare('PRAGMA table_info(flats)').all().map((c) => c.name));
  if (!flatCols.has('share_certificate_number')) {
    db.exec("ALTER TABLE flats ADD COLUMN share_certificate_number TEXT NOT NULL DEFAULT '';");
  }

  // Seed default administrator from settings if administrators table is empty
  const adminCount = db.prepare('SELECT COUNT(*) AS cnt FROM administrators').get().cnt;
  if (adminCount === 0) {
    const userRow = db.prepare("SELECT value FROM settings WHERE key = 'admin_username'").get();
    const passRow = db.prepare("SELECT value FROM settings WHERE key = 'admin_password_hash'").get();
    const username = (userRow && userRow.value) || 'admin';
    const passHash = (passRow && passRow.value) || hashPassword('admin123');
    db.prepare(
      `INSERT INTO administrators (username, full_name, email, role, password_hash, is_active, created_at, updated_at)
       VALUES (?, 'Primary Administrator', '', 'SUPER_ADMIN', ?, 1, ?, ?)`
    ).run(username, passHash, now, now);
  }
}

function getDb() {
  if (!dbInstance) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    dbInstance = new DatabaseSync(DB_PATH);
    ensureSchema(dbInstance);
  }
  return dbInstance;
}

function closeDb() {
  if (dbInstance) {
    try {
      dbInstance.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // ignore if closing read-only or already closed
    }
    dbInstance.close();
    dbInstance = null;
  }
}

function reopenDb() {
  closeDb();
  return getDb();
}

function runInTransaction(fn) {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn(db);
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback failure
    }
    throw err;
  }
}

function getAllSettings(db = getDb()) {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const map = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    map[row.key] = row.value;
  }
  return map;
}

function getPublicSettings(db = getDb()) {
  const all = getAllSettings(db);
  const { admin_password_hash, auth_secret, smtp_pass, ...safe } = all;
  return {
    ...safe,
    smtp_pass: '',
    smtp_pass_configured: Boolean(smtp_pass),
  };
}

function logAudit(db, { entityType, entityId, action, summary, before = null, after = null, actor = 'admin' }) {
  db.prepare(
    `INSERT INTO audit_logs (entity_type, entity_id, action, summary, before_json, after_json, actor, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    entityType,
    String(entityId),
    action,
    summary,
    before ? JSON.stringify(before) : null,
    after ? JSON.stringify(after) : null,
    actor,
    new Date().toISOString()
  );
}

function allocateNextReceiptNumber(db) {
  const settings = getAllSettings(db);
  const startFrom = Math.max(1, parseInt(settings.starting_receipt_number || '1', 10) || 1);
  const counterRow = db.prepare('SELECT last_number FROM receipt_counter WHERE id = 1').get();
  const maxIssuedRow = db.prepare('SELECT COALESCE(MAX(receipt_number_int), 0) AS max_num FROM receipts').get();
  const currentFloor = Math.max(counterRow ? counterRow.last_number : 0, maxIssuedRow ? maxIssuedRow.max_num : 0, startFrom - 1);
  const nextInt = currentFloor + 1;
  db.prepare('UPDATE receipt_counter SET last_number = ? WHERE id = 1').run(nextInt);
  return {
    receiptNumberInt: nextInt,
    receiptNumber: String(nextInt).padStart(4, '0'),
  };
}

module.exports = {
  DB_PATH,
  DATA_DIR,
  DEFAULT_SETTINGS,
  getDb,
  closeDb,
  reopenDb,
  runInTransaction,
  getAllSettings,
  getPublicSettings,
  logAudit,
  allocateNextReceiptNumber,
  hashPassword,
  verifyPassword,
};
