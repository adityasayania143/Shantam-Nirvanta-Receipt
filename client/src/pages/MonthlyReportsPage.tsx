import { useEffect, useState } from 'react';
import { Archive, CalendarRange, FileSpreadsheet } from 'lucide-react';
import { apiFetch, downloadFileWithAuth, formatDisplayDate, formatINR, MONTHS } from '../lib/api';
import type { Receipt, ReceiptBatch } from '../types';

interface MonthlyReportsPageProps {
  notify: (type: 'success' | 'error', msg: string) => void;
}

export function MonthlyReportsPage({ notify }: MonthlyReportsPageProps) {
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [batches, setBatches] = useState<ReceiptBatch[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const [recRes, batchRes] = await Promise.all([
        apiFetch<{ receipts: Receipt[] }>(`/api/receipts?month=${month}&year=${year}&status=ISSUED`),
        apiFetch<{ batches: ReceiptBatch[] }>('/api/receipts/batches'),
      ]);
      setReceipts(recRes.receipts);
      setBatches(batchRes.batches);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load reports');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [month, year]);

  const totalAmount = receipts.reduce((s, r) => s + Number(r.amount || 0), 0);
  const byMode = ['Online', 'Cash', 'Cheque'].map((m) => {
    const matching = receipts.filter((r) => r.payment_mode === m);
    return {
      mode: m,
      count: matching.length,
      amount: matching.reduce((s, r) => s + Number(r.amount || 0), 0),
    };
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Monthly Collection Reports</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Download monthly Excel statements, ZIP archives, and review batch generation runs
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
          >
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>{m}</option>
            ))}
          </select>
          <select
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
          >
            {[2024, 2025, 2026, 2027, 2028].map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
          <button
            onClick={() =>
              downloadFileWithAuth(
                `/api/receipts/download-zip?month=${month}&year=${year}`,
                `${MONTHS[month - 1]}_${year}_All_Receipts.zip`
              ).catch((e) => notify('error', e.message))
            }
            disabled={receipts.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-pink-600 px-4 py-2 text-sm font-semibold text-white hover:bg-pink-700 disabled:opacity-50"
          >
            <Archive className="h-4 w-4" /> Download Month ZIP
          </button>
          <button
            onClick={() =>
              downloadFileWithAuth(
                `/api/receipts/download-monthly-report?month=${month}&year=${year}`,
                `${MONTHS[month - 1]}_${year}_Receipt_Report.xlsx`
              ).catch((e) => notify('error', e.message))
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
          >
            <FileSpreadsheet className="h-4 w-4" /> Excel Report
          </button>
        </div>
      </div>

      {/* Period Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-pink-200 bg-pink-50/70 p-5 dark:border-pink-900/40 dark:bg-pink-950/20">
          <div className="text-xs font-semibold text-pink-700 uppercase dark:text-pink-300">
            {MONTHS[month - 1]} {year} Total
          </div>
          <div className="mt-2 text-2xl font-bold text-pink-700 dark:text-pink-300">{formatINR(totalAmount)}</div>
          <div className="mt-1 text-xs text-slate-500">{receipts.length} valid receipts</div>
        </div>
        {byMode.map((m) => (
          <div key={m.mode} className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs font-semibold text-slate-500 uppercase">{m.mode} Payments</div>
            <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">{formatINR(m.amount)}</div>
            <div className="mt-1 text-xs text-slate-500">{m.count} receipts</div>
          </div>
        ))}
      </div>

      {/* Receipts for Period */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-3 flex items-center gap-2 text-base font-semibold">
          <CalendarRange className="h-4 w-4 text-pink-600" />
          {MONTHS[month - 1]} {year} Collection Register
        </h2>
        {loading ? (
          <div className="py-8 text-center text-sm text-slate-500">Loading...</div>
        ) : receipts.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-500">No issued receipts for {MONTHS[month - 1]} {year}.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 uppercase dark:border-slate-800">
                  <th className="py-2 pr-3">Receipt #</th>
                  <th className="py-2 pr-3">Flat</th>
                  <th className="py-2 pr-3">Owner</th>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Mode</th>
                  <th className="py-2 pr-3">Ref</th>
                  <th className="py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {receipts.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2 pr-3 font-semibold text-pink-600">#{r.receipt_number}</td>
                    <td className="py-2 pr-3 font-medium">{r.flat_number}</td>
                    <td className="py-2 pr-3">{r.owner_name}</td>
                    <td className="py-2 pr-3 text-xs">{formatDisplayDate(r.payment_date)}</td>
                    <td className="py-2 pr-3 text-xs">{r.payment_mode}</td>
                    <td className="py-2 pr-3 text-xs text-slate-500">{r.transaction_ref || '—'}</td>
                    <td className="py-2 text-right font-semibold">{formatINR(r.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Generation Batches */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-3 text-base font-semibold">Recent Bulk Generation Batches</h2>
        {batches.length === 0 ? (
          <p className="text-sm text-slate-500">No bulk batches generated yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase dark:border-slate-800">
                  <th className="py-2 pr-3">Period</th>
                  <th className="py-2 pr-3">Receipts</th>
                  <th className="py-2 pr-3">Total Amount</th>
                  <th className="py-2 pr-3">Generated At</th>
                  <th className="py-2 text-right">Downloads</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {batches.map((b) => (
                  <tr key={b.id}>
                    <td className="py-2 pr-3 font-semibold">{b.period_label}</td>
                    <td className="py-2 pr-3">{b.total_receipts}</td>
                    <td className="py-2 pr-3 font-semibold">{formatINR(b.total_amount)}</td>
                    <td className="py-2 pr-3 text-slate-500">{new Date(b.created_at).toLocaleString()}</td>
                    <td className="py-2 text-right">
                      <button
                        onClick={() =>
                          downloadFileWithAuth(`/api/receipts/download-zip?batchId=${b.id}`, b.zip_filename).catch((e) =>
                            notify('error', e.message)
                          )
                        }
                        className="mr-2 font-semibold text-pink-600 hover:underline"
                      >
                        ZIP
                      </button>
                      <button
                        onClick={() =>
                          downloadFileWithAuth(
                            `/api/receipts/download-monthly-report?month=${b.period_month}&year=${b.period_year}`,
                            b.report_filename
                          ).catch((e) => notify('error', e.message))
                        }
                        className="font-semibold text-slate-700 hover:underline dark:text-slate-300"
                      >
                        Excel
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
