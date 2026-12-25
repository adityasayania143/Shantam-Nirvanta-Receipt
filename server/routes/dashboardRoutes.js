const express = require('express');
const { getDb } = require('../db');
const { MONTHS } = require('../utils/indianFormat');

const router = express.Router();

router.get('/', (req, res) => {
  const db = getDb();
  const now = new Date();
  const month = Number(req.query.month) || now.getMonth() + 1;
  const year = Number(req.query.year) || now.getFullYear();
  const flatFilter = String(req.query.flat || '').trim();

  const totalFlatsRow = db.prepare('SELECT COUNT(*) AS cnt FROM flats').get();
  const activeFlatsRow = db.prepare('SELECT COUNT(*) AS cnt FROM flats WHERE is_active = 1').get();

  const totalReceiptsRow = db.prepare("SELECT COUNT(*) AS cnt, COALESCE(SUM(amount), 0) AS total FROM receipts WHERE status = 'ISSUED'").get();

  const monthParams = [month, year];
  let flatClause = '';
  if (flatFilter) {
    flatClause = ' AND LOWER(flat_number) LIKE LOWER(?)';
    monthParams.push(`%${flatFilter}%`);
  }

  const monthStats = db.prepare(
    `SELECT COUNT(*) AS cnt, COALESCE(SUM(amount), 0) AS total
     FROM receipts
     WHERE period_month = ? AND period_year = ? AND status = 'ISSUED'${flatClause}`
  ).get(...monthParams);

  const pendingRow = db.prepare(
    `SELECT COUNT(*) AS cnt
     FROM flats f
     WHERE f.is_active = 1
       AND NOT EXISTS (
         SELECT 1 FROM receipts r
         JOIN payment_transactions t ON t.id = r.transaction_id
         WHERE LOWER(r.flat_number) = LOWER(f.flat_number)
           AND r.period_month = ?
           AND r.period_year = ?
           AND t.status = 'ACTIVE'
       )`
  ).get(month, year);

  const pendingFlats = db.prepare(
    `SELECT f.id, f.flat_number, f.owner_name, f.monthly_maintenance
     FROM flats f
     WHERE f.is_active = 1
       AND NOT EXISTS (
         SELECT 1 FROM receipts r
         JOIN payment_transactions t ON t.id = r.transaction_id
         WHERE LOWER(r.flat_number) = LOWER(f.flat_number)
           AND r.period_month = ?
           AND r.period_year = ?
           AND t.status = 'ACTIVE'
       )
     ORDER BY f.flat_number ASC
     LIMIT 25`
  ).all(month, year);

  const latestParams = [];
  let latestWhere = 'WHERE 1=1';
  if (flatFilter) {
    latestWhere += ' AND LOWER(flat_number) LIKE LOWER(?)';
    latestParams.push(`%${flatFilter}%`);
  }
  const latestReceipts = db.prepare(
    `SELECT id, receipt_number, flat_number, owner_name, amount, payment_mode, payment_date, period_label, period_month, period_year, status, is_revision
     FROM receipts
     ${latestWhere}
     ORDER BY receipt_number_int DESC
     LIMIT 10`
  ).all(...latestParams);

  const monthlyRaw = db.prepare(
    `SELECT period_month AS m, COUNT(*) AS cnt, COALESCE(SUM(amount), 0) AS total
     FROM receipts
     WHERE period_year = ? AND status = 'ISSUED'
     GROUP BY period_month`
  ).all(year);
  const byMonth = new Map(monthlyRaw.map((r) => [r.m, r]));
  const monthlyOverview = MONTHS.map((name, idx) => {
    const mNum = idx + 1;
    const hit = byMonth.get(mNum);
    return {
      month: mNum,
      name,
      shortName: name.slice(0, 3),
      count: hit ? hit.cnt : 0,
      amount: hit ? hit.total : 0,
    };
  });

  const yearlyOverview = db.prepare(
    `SELECT period_year AS year, COUNT(*) AS count, COALESCE(SUM(amount), 0) AS amount
     FROM receipts
     WHERE status = 'ISSUED'
     GROUP BY period_year
     ORDER BY period_year ASC`
  ).all();

  const modeBreakdown = db.prepare(
    `SELECT payment_mode AS mode, COUNT(*) AS count, COALESCE(SUM(amount), 0) AS amount
     FROM receipts
     WHERE period_month = ? AND period_year = ? AND status = 'ISSUED'
     GROUP BY payment_mode`
  ).all(month, year);

  res.json({
    filters: { month, year, flat: flatFilter },
    stats: {
      totalFlats: totalFlatsRow.cnt,
      activeFlats: activeFlatsRow.cnt,
      paymentsThisMonth: monthStats.cnt,
      amountThisMonth: monthStats.total,
      totalReceiptsGenerated: totalReceiptsRow.cnt,
      totalAllTimeAmount: totalReceiptsRow.total,
      pendingReceiptGeneration: pendingRow.cnt,
    },
    pendingFlats,
    latestReceipts,
    monthlyOverview,
    yearlyOverview,
    modeBreakdown,
  });
});

module.exports = router;
