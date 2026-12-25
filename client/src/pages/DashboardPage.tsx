import { useEffect, useState } from 'react';
import {
  Building,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  IndianRupee,
  Receipt as ReceiptIcon,
  Search,
} from 'lucide-react';
import { apiFetch, downloadFileWithAuth, formatDisplayDate, formatINR, MONTHS } from '../lib/api';
import type { Receipt } from '../types';

interface DashboardData {
  filters: { month: number; year: number; flat: string };
  stats: {
    totalFlats: number;
    activeFlats: number;
    paymentsThisMonth: number;
    amountThisMonth: number;
    totalReceiptsGenerated: number;
    totalAllTimeAmount: number;
    pendingReceiptGeneration: number;
  };
  pendingFlats: Array<{ id: number; flat_number: string; owner_name: string; monthly_maintenance: number }>;
  latestReceipts: Receipt[];
  monthlyOverview: Array<{ month: number; name: string; shortName: string; count: number; amount: number }>;
  yearlyOverview: Array<{ year: number; count: number; amount: number }>;
  modeBreakdown: Array<{ mode: string; count: number; amount: number }>;
}

interface DashboardPageProps {
  onNavigate: (page: string) => void;
  onPreviewReceipt: (receiptId: number, title: string) => void;
  notify: (type: 'success' | 'error', msg: string) => void;
}

export function DashboardPage({ onNavigate, onPreviewReceipt, notify }: DashboardPageProps) {
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [flatFilter, setFlatFilter] = useState('');
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        month: String(month),
        year: String(year),
        flat: flatFilter.trim(),
      });
      const res = await apiFetch<DashboardData>(`/api/dashboard?${qs}`);
      setData(res);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [month, year]);

  const maxMonthlyAmount = Math.max(1, ...(data?.monthlyOverview.map((m) => m.amount) || [1]));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Society Dashboard</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Shantam Nirvanta – Tower C monthly collection &amp; receipt overview
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
          >
            {MONTHS.map((m, idx) => (
              <option key={m} value={idx + 1}>{m}</option>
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
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={flatFilter}
              onChange={(e) => setFlatFilter(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && load()}
              placeholder="Filter flat no..."
              className="w-36 rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm outline-none focus:border-pink-500 dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <button
            onClick={load}
            className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
          >
            Apply
          </button>
          <button
            onClick={() => onNavigate('generate')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-pink-600 to-fuchsia-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:from-pink-700 hover:to-fuchsia-800"
          >
            <FileSpreadsheet className="h-4 w-4" /> Generate Receipts
          </button>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Registered Flats</span>
            <span className="rounded-xl bg-purple-100 p-2 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300">
              <Building className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-2xl font-bold text-slate-900 dark:text-white">
            {loading ? '—' : data?.stats.activeFlats ?? 0}
          </div>
          <p className="mt-1 text-xs text-slate-500">Total in DB: {data?.stats.totalFlats ?? 0}</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Paid ({MONTHS[month - 1].slice(0, 3)})</span>
            <span className="rounded-xl bg-emerald-100 p-2 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-2xl font-bold text-slate-900 dark:text-white">
            {loading ? '—' : data?.stats.paymentsThisMonth ?? 0}
          </div>
          <p className="mt-1 text-xs text-slate-500">Payments received for {MONTHS[month - 1]} {year}</p>
        </div>

        <div className="rounded-2xl border border-pink-200 bg-gradient-to-br from-pink-50 to-white p-5 shadow-xs dark:border-pink-900/40 dark:from-pink-950/30 dark:to-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-pink-700 uppercase dark:text-pink-300">Month Collection</span>
            <span className="rounded-xl bg-pink-600 p-2 text-white">
              <IndianRupee className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-2xl font-bold text-pink-700 dark:text-pink-300">
            {loading ? '—' : formatINR(data?.stats.amountThisMonth ?? 0)}
          </div>
          <p className="mt-1 text-xs text-slate-500">{MONTHS[month - 1]} {year}</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Total Receipts</span>
            <span className="rounded-xl bg-blue-100 p-2 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
              <ReceiptIcon className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-2xl font-bold text-slate-900 dark:text-white">
            {loading ? '—' : data?.stats.totalReceiptsGenerated ?? 0}
          </div>
          <p className="mt-1 text-xs text-slate-500">All-time: {formatINR(data?.stats.totalAllTimeAmount ?? 0)}</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Pending Flats</span>
            <span className="rounded-xl bg-amber-100 p-2 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
              <Clock className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-2xl font-bold text-slate-900 dark:text-white">
            {loading ? '—' : data?.stats.pendingReceiptGeneration ?? 0}
          </div>
          <p className="mt-1 text-xs text-slate-500">Unpaid active flats this month</p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Monthly Collection Overview ({year})
              </h2>
              <p className="text-xs text-slate-500">Issued maintenance receipts across all 12 months</p>
            </div>
            <span className="rounded-full bg-pink-50 px-3 py-1 text-xs font-semibold text-pink-700 dark:bg-pink-950/50 dark:text-pink-300">
              {formatINR(data?.monthlyOverview.reduce((s, m) => s + m.amount, 0) ?? 0)}
            </span>
          </div>

          <div className="flex h-56 items-end gap-2 pt-4">
            {(data?.monthlyOverview || []).map((m) => {
              const pct = Math.max(4, Math.round((m.amount / maxMonthlyAmount) * 100));
              const isSelected = m.month === month;
              return (
                <div key={m.month} className="group flex flex-1 flex-col items-center gap-1.5">
                  <div className="text-[10px] font-medium text-slate-500 opacity-0 transition-opacity group-hover:opacity-100">
                    {m.amount > 0 ? formatINR(m.amount) : ''}
                  </div>
                  <div className="flex h-40 w-full items-end justify-center">
                    <div
                      title={`${m.name} ${year}: ${formatINR(m.amount)} (${m.count} receipts)`}
                      onClick={() => setMonth(m.month)}
                      style={{ height: `${m.amount > 0 ? pct : 3}%` }}
                      className={`w-full max-w-[34px] cursor-pointer rounded-t-lg transition-colors ${
                        isSelected
                          ? 'bg-gradient-to-t from-pink-600 to-fuchsia-500'
                          : m.amount > 0
                          ? 'bg-pink-300 hover:bg-pink-500 dark:bg-pink-800 dark:hover:bg-pink-600'
                          : 'bg-slate-100 dark:bg-slate-800'
                      }`}
                    />
                  </div>
                  <span className={`text-xs ${isSelected ? 'font-bold text-pink-600 dark:text-pink-400' : 'text-slate-500'}`}>
                    {m.shortName}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-3 text-base font-semibold text-slate-900 dark:text-white">
              Yearly Collection Overview
            </h2>
            {(data?.yearlyOverview || []).length === 0 ? (
              <p className="text-sm text-slate-500">No receipts generated yet.</p>
            ) : (
              <div className="space-y-2.5">
                {data?.yearlyOverview.map((y) => (
                  <div
                    key={y.year}
                    className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-800/50"
                  >
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">{y.year}</div>
                      <div className="text-xs text-slate-500">{y.count} receipts</div>
                    </div>
                    <div className="text-sm font-bold text-pink-600 dark:text-pink-400">
                      {formatINR(y.amount)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-3 text-base font-semibold text-slate-900 dark:text-white">
              Mode Breakdown ({MONTHS[month - 1].slice(0, 3)} {year})
            </h2>
            {(data?.modeBreakdown || []).length === 0 ? (
              <p className="text-sm text-slate-500">No payments for this period.</p>
            ) : (
              <div className="space-y-2">
                {data?.modeBreakdown.map((mb) => (
                  <div key={mb.mode} className="flex items-center justify-between text-sm">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {mb.mode} <span className="text-xs text-slate-400">({mb.count})</span>
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-white">{formatINR(mb.amount)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Latest Receipts & Pending Flats */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Latest Generated Receipts</h2>
            <button
              onClick={() => onNavigate('history')}
              className="text-xs font-semibold text-pink-600 hover:underline dark:text-pink-400"
            >
              View All History →
            </button>
          </div>
          {(data?.latestReceipts || []).length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-sm text-slate-500 dark:border-slate-700">
              No receipts generated yet. Upload your monthly Excel file on Generate Receipts to get started.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500 uppercase dark:border-slate-800">
                    <th className="py-2.5 pr-3">Receipt #</th>
                    <th className="py-2.5 pr-3">Flat</th>
                    <th className="py-2.5 pr-3">Owner</th>
                    <th className="py-2.5 pr-3">Period</th>
                    <th className="py-2.5 pr-3">Amount</th>
                    <th className="py-2.5 pr-3">Mode</th>
                    <th className="py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data?.latestReceipts.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 pr-3 font-semibold text-pink-600 dark:text-pink-400">
                        #{r.receipt_number}
                      </td>
                      <td className="py-2.5 pr-3 font-medium">{r.flat_number}</td>
                      <td className="py-2.5 pr-3">{r.owner_name}</td>
                      <td className="py-2.5 pr-3 text-xs text-slate-500">
                        {r.period_label}
                        <div>{formatDisplayDate(r.payment_date)}</div>
                      </td>
                      <td className="py-2.5 pr-3 font-semibold">{formatINR(r.amount)}</td>
                      <td className="py-2.5 pr-3">
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium dark:bg-slate-800">
                          {r.payment_mode}
                        </span>
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => onPreviewReceipt(r.id, `Receipt #${r.receipt_number} - Flat ${r.flat_number}`)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
                            title="View Receipt"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            onClick={() =>
                              downloadFileWithAuth(`/api/receipts/${r.id}/download`, r.pdf_filename).catch((e) =>
                                notify('error', e.message)
                              )
                            }
                            className="rounded-lg p-1.5 text-pink-600 hover:bg-pink-50 dark:text-pink-400 dark:hover:bg-pink-950/40"
                            title="Download PDF"
                          >
                            <Download className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Pending ({MONTHS[month - 1].slice(0, 3)} {year})
            </h2>
            <button
              onClick={() => onNavigate('flats')}
              className="text-xs font-semibold text-pink-600 hover:underline dark:text-pink-400"
            >
              Manage Flats
            </button>
          </div>
          {(data?.pendingFlats || []).length === 0 ? (
            <p className="text-sm text-slate-500">
              {data?.stats.activeFlats ? 'All active flats have paid for this month!' : 'No registered flats yet.'}
            </p>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {data?.pendingFlats.map((f) => (
                <div
                  key={f.id}
                  className="flex items-center justify-between rounded-xl border border-amber-200/70 bg-amber-50/50 px-3 py-2 text-sm dark:border-amber-900/40 dark:bg-amber-950/20"
                >
                  <div>
                    <span className="font-semibold text-slate-900 dark:text-white">Flat {f.flat_number}</span>
                    <div className="text-xs text-slate-500">{f.owner_name}</div>
                  </div>
                  <span className="text-xs font-medium text-amber-700 dark:text-amber-300">
                    {formatINR(f.monthly_maintenance)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
