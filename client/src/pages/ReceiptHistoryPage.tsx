import { useEffect, useState, type FormEvent } from 'react';
import {
  Archive,
  Download,
  Edit2,
  Edit3,
  Eye,
  FileSpreadsheet,
  History,
  Printer,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, downloadFileWithAuth, formatDisplayDate, formatINR, MONTHS } from '../lib/api';
import { ReceiptEditModal } from '../components/ReceiptEditModal';
import type { AuditLog, Receipt } from '../types';

interface ReceiptHistoryPageProps {
  onPreviewReceipt: (id: number, title: string, onPrinted?: () => void) => void;
  notify: (type: 'success' | 'error', msg: string) => void;
}

export function ReceiptHistoryPage({ onPreviewReceipt, notify }: ReceiptHistoryPageProps) {
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [loading, setLoading] = useState(true);

  const [q, setQ] = useState('');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const [paymentMode, setPaymentMode] = useState('');
  const [status, setStatus] = useState('');

  const [reviseTarget, setReviseTarget] = useState<Receipt | null>(null);
  const [revForm, setRevForm] = useState({
    ownerName: '',
    flatNumber: '',
    amount: '',
    paymentDate: '',
    paymentPurpose: '',
    paymentMode: 'Online',
    transactionRef: '',
    revisionReason: '',
  });
  const [revising, setRevising] = useState(false);
  const [editingReceipt, setEditingReceipt] = useState<Receipt | null>(null);
  const [sendingAll, setSendingAll] = useState(false);

  const [detailTarget, setDetailTarget] = useState<{
    receipt: Receipt;
    audits: AuditLog[];
    revisedTo?: { id: number; receipt_number: string } | null;
    revisedFrom?: { id: number; receipt_number: string } | null;
  } | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (q.trim()) qs.set('q', q.trim());
      if (month) qs.set('month', month);
      if (year) qs.set('year', year);
      if (paymentMode) qs.set('paymentMode', paymentMode);
      if (status) qs.set('status', status);
      const res = await apiFetch<{ receipts: Receipt[] }>(`/api/receipts?${qs}`);
      setReceipts(res.receipts);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load receipts');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [month, year, paymentMode, status]);

  const openRevise = (r: Receipt) => {
    setReviseTarget(r);
    setRevForm({
      ownerName: r.owner_name,
      flatNumber: r.flat_number,
      amount: String(r.amount),
      paymentDate: r.payment_date,
      paymentPurpose: r.payment_purpose,
      paymentMode: r.payment_mode,
      transactionRef: r.transaction_ref || '',
      revisionReason: 'Correction to payment details',
    });
  };

  const submitRevision = async (e: FormEvent) => {
    e.preventDefault();
    if (!reviseTarget) return;
    setRevising(true);
    try {
      const res = await apiFetch<{ newReceipt: Receipt }>(`/api/receipts/${reviseTarget.id}/revise`, {
        method: 'POST',
        body: JSON.stringify({
          ...revForm,
          amount: Number(revForm.amount),
        }),
      });
      notify(
        'success',
        `Issued Revised Receipt #${res.newReceipt.receipt_number} (original #${reviseTarget.receipt_number} preserved)`
      );
      setReviseTarget(null);
      load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Revision failed');
    } finally {
      setRevising(false);
    }
  };

  const openDetails = async (id: number) => {
    try {
      const res = await apiFetch<{
        receipt: Receipt;
        audits: AuditLog[];
        revisedTo?: { id: number; receipt_number: string } | null;
        revisedFrom?: { id: number; receipt_number: string } | null;
      }>(`/api/receipts/${id}`);
      setDetailTarget(res);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load details');
    }
  };

  const handleReprint = async (r: Receipt) => {
    try {
      await apiFetch(`/api/receipts/${r.id}/reprint`, { method: 'POST' });
      onPreviewReceipt(r.id, `Reprint Receipt #${r.receipt_number} (Flat ${r.flat_number})`, load);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Reprint failed');
    }
  };

  const handleDeleteReceipt = async (r: Receipt) => {
    if (
      !window.confirm(
        `Delete Receipt #${r.receipt_number} for Flat ${r.flat_number} (${r.owner_name})?\n\nAny higher receipt numbers will automatically shift down by 1 and regenerate their PDFs.`
      )
    ) {
      return;
    }
    try {
      const res = await apiFetch<{ renumberedCount: number; nextReceiptNumber: string }>(
        `/api/receipts/${r.id}`,
        { method: 'DELETE' }
      );
      notify(
        'success',
        `Deleted Receipt #${r.receipt_number}${
          res.renumberedCount > 0 ? ` and adjusted ${res.renumberedCount} subsequent receipt(s)` : ''
        }. Next receipt: #${res.nextReceiptNumber}`
      );
      load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleSendAllFiltered = async () => {
    const active = receipts.filter((r) => r.status === 'ISSUED');
    if (active.length === 0) {
      notify('error', 'No issued receipts to email');
      return;
    }
    setSendingAll(true);
    try {
      const res = await apiFetch<{ summary: { sent: number; failed: number } }>('/api/receipts/send-emails', {
        method: 'POST',
        body: JSON.stringify({
          subject: 'Management of the month',
          items: active.map((r) => ({ receiptId: r.id, email: r.email_to || undefined })),
        }),
      });
      if (res.summary.failed > 0) {
        notify('error', `Sent ${res.summary.sent} email(s), ${res.summary.failed} not sent/failed`);
      } else {
        notify('success', `Sent all ${res.summary.sent} email(s)`);
      }
      load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Send failed');
    } finally {
      setSendingAll(false);
    }
  };

  const handleSendSingle = async (r: Receipt) => {
    try {
      const res = await apiFetch<{ status: string; emailTo: string; error?: string }>(`/api/receipts/${r.id}/send-email`, {
        method: 'POST',
        body: JSON.stringify({ subject: 'Management of the month' }),
      });
      if (res.status === 'SENT') {
        notify('success', `Sent Receipt #${r.receipt_number} to ${res.emailTo}`);
      } else {
        notify('error', `Receipt #${r.receipt_number} not sent: ${res.error}`);
      }
      load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Send failed');
    }
  };

  const exportUrl = () => {
    const qs = new URLSearchParams();
    if (q.trim()) qs.set('q', q.trim());
    if (month) qs.set('month', month);
    if (year) qs.set('year', year);
    if (paymentMode) qs.set('paymentMode', paymentMode);
    if (status) qs.set('status', status);
    return `/api/receipts/export-excel?${qs}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Receipt History</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Permanent ledger of all issued receipts, re-downloads, reprints, and audited revisions
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={handleSendAllFiltered}
            disabled={sendingAll || receipts.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-pink-600 to-fuchsia-700 px-3.5 py-2 text-sm font-semibold text-white hover:from-pink-700 hover:to-fuchsia-800 disabled:opacity-50"
          >
            <Send className="h-4 w-4" /> {sendingAll ? 'Sending...' : 'Send All'}
          </button>
          {month && year && (
            <button
              onClick={() =>
                downloadFileWithAuth(
                  `/api/receipts/download-zip?month=${month}&year=${year}`,
                  `${MONTHS[Number(month) - 1]}_${year}_All_Receipts.zip`
                ).catch((e) => notify('error', e.message))
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-pink-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-pink-700"
            >
              <Archive className="h-4 w-4" /> Download Period ZIP
            </button>
          )}
          <button
            onClick={() =>
              downloadFileWithAuth(exportUrl(), 'Receipt_History.xlsx').catch((e) => notify('error', e.message))
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
          >
            <FileSpreadsheet className="h-4 w-4" /> Export Excel
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:grid-cols-2 lg:grid-cols-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            placeholder="Search flat, owner, or receipt #..."
            className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm outline-none focus:border-pink-500 dark:border-slate-700 dark:bg-slate-800"
          />
        </div>
        <select
          value={month}
          onChange={(e) => setMonth(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
        >
          <option value="">All Months</option>
          {MONTHS.map((m, i) => (
            <option key={m} value={i + 1}>{m}</option>
          ))}
        </select>
        <select
          value={year}
          onChange={(e) => setYear(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
        >
          <option value="">All Years</option>
          {[2024, 2025, 2026, 2027, 2028].map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
        <select
          value={paymentMode}
          onChange={(e) => setPaymentMode(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
        >
          <option value="">All Modes</option>
          <option value="Online">Online</option>
          <option value="Cash">Cash</option>
          <option value="Cheque">Cheque</option>
        </select>
        <div className="flex gap-2">
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="">All Status</option>
            <option value="ISSUED">Issued</option>
            <option value="REVISED">Revised (Old)</option>
          </select>
          <button
            onClick={load}
            className="rounded-xl bg-slate-900 px-3.5 py-2 text-sm font-medium text-white dark:bg-pink-600"
          >
            Go
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        {loading ? (
          <div className="py-12 text-center text-sm text-slate-500">Loading receipt records...</div>
        ) : receipts.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">No matching receipts found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 uppercase dark:border-slate-800">
                  <th className="py-2.5 pr-3">Receipt #</th>
                  <th className="py-2.5 pr-3">Date</th>
                  <th className="py-2.5 pr-3">Flat</th>
                  <th className="py-2.5 pr-3">Owner</th>
                  <th className="py-2.5 pr-3">Period</th>
                  <th className="py-2.5 pr-3">Amount</th>
                  <th className="py-2.5 pr-3">Mode / Ref</th>
                  <th className="py-2.5 pr-3">Email</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {receipts.map((r) => (
                  <tr key={r.id} className={r.status === 'REVISED' ? 'opacity-65' : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'}>
                    <td className="py-2.5 pr-3 font-bold text-pink-600 dark:text-pink-400">
                      #{r.receipt_number}
                      {r.is_revision === 1 && (
                        <span className="ml-1.5 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                          REV
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-xs">{formatDisplayDate(r.payment_date)}</td>
                    <td className="py-2.5 pr-3 font-semibold">{r.flat_number}</td>
                    <td className="py-2.5 pr-3">{r.owner_name}</td>
                    <td className="py-2.5 pr-3 text-xs">{r.period_label}</td>
                    <td className="py-2.5 pr-3 font-semibold">{formatINR(r.amount)}</td>
                    <td className="py-2.5 pr-3 text-xs">
                      <div>{r.payment_mode}</div>
                      {r.transaction_ref && <div className="text-slate-400">{r.transaction_ref}</div>}
                    </td>
                    <td className="py-2.5 pr-3 text-xs">
                      {r.email_status === 'SENT' ? (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                          Sent
                        </span>
                      ) : r.email_status === 'FAILED' ? (
                        <span
                          title={r.email_error || 'Failed'}
                          className="rounded-full bg-red-100 px-2 py-0.5 font-semibold text-red-700 dark:bg-red-950/60 dark:text-red-300"
                        >
                          Not Sent
                        </span>
                      ) : (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                          Pending
                        </span>
                      )}
                      {r.email_to && <div className="mt-0.5 max-w-[140px] truncate text-[11px] text-slate-500">{r.email_to}</div>}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                          r.status === 'ISSUED'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() => onPreviewReceipt(r.id, `Receipt #${r.receipt_number} – Flat ${r.flat_number}`)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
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
                          className="rounded-lg p-1.5 text-pink-600 hover:bg-pink-50 dark:hover:bg-pink-950/40"
                          title="Download PDF"
                        >
                          <Download className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => handleReprint(r)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                          title={`Reprint (${r.print_count}x)`}
                        >
                          <Printer className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => openDetails(r.id)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="Audit Trail & Details"
                        >
                          <History className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => handleSendSingle(r)}
                          className="rounded-lg p-1.5 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                          title={r.email_status === 'SENT' ? 'Resend Email' : 'Send Email'}
                        >
                          <Send className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => setEditingReceipt(r)}
                          className="rounded-lg p-1.5 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                          title="Edit / Customise Receipt"
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>
                        {r.status === 'ISSUED' && (
                          <button
                            onClick={() => openRevise(r)}
                            className="rounded-lg p-1.5 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                            title="Issue Revised Receipt"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          onClick={() => handleDeleteReceipt(r)}
                          className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                          title="Delete Receipt"
                        >
                          <Trash2 className="h-4 w-4" />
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

      {/* Revise Modal */}
      {reviseTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold">Revise Receipt #{reviseTarget.receipt_number}</h3>
              <button onClick={() => setReviseTarget(null)} className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mb-4 rounded-xl bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              Original Receipt #{reviseTarget.receipt_number} will be permanently preserved and marked as REVISED. A new
              sequential receipt number will be issued for the corrected record with full audit trail.
            </p>
            <form onSubmit={submitRevision} className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium">Flat No.</label>
                  <input
                    type="text"
                    value={revForm.flatNumber}
                    onChange={(e) => setRevForm({ ...revForm, flatNumber: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Owner Name</label>
                  <input
                    type="text"
                    value={revForm.ownerName}
                    onChange={(e) => setRevForm({ ...revForm, ownerName: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                    required
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium">Amount (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={revForm.amount}
                    onChange={(e) => setRevForm({ ...revForm, amount: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Payment Date</label>
                  <input
                    type="date"
                    value={revForm.paymentDate}
                    onChange={(e) => setRevForm({ ...revForm, paymentDate: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                    required
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium">Payment Mode</label>
                  <select
                    value={revForm.paymentMode}
                    onChange={(e) => setRevForm({ ...revForm, paymentMode: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="Online">Online</option>
                    <option value="Cash">Cash</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Transaction Ref</label>
                  <input
                    type="text"
                    value={revForm.transactionRef}
                    onChange={(e) => setRevForm({ ...revForm, transactionRef: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Reason for Revision</label>
                <input
                  type="text"
                  value={revForm.revisionReason}
                  onChange={(e) => setRevForm({ ...revForm, revisionReason: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  required
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setReviseTarget(null)} className="rounded-xl border border-slate-300 px-4 py-2 dark:border-slate-700">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={revising}
                  className="rounded-xl bg-pink-600 px-4 py-2 font-semibold text-white hover:bg-pink-700"
                >
                  {revising ? 'Issuing Revision...' : 'Issue Revised Receipt'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Audit & Detail Modal */}
      {detailTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold">Receipt #{detailTarget.receipt.receipt_number} Details &amp; Audit</h3>
              <button onClick={() => setDetailTarget(null)} className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-2 rounded-xl bg-slate-50 p-4 text-xs dark:bg-slate-800/60">
              <div><strong>Flat:</strong> {detailTarget.receipt.flat_number} — {detailTarget.receipt.owner_name}</div>
              <div><strong>Amount:</strong> {formatINR(detailTarget.receipt.amount)} ({detailTarget.receipt.amount_in_words})</div>
              <div><strong>Period:</strong> {detailTarget.receipt.period_label} | <strong>Date:</strong> {formatDisplayDate(detailTarget.receipt.payment_date)}</div>
              <div><strong>PDF File:</strong> {detailTarget.receipt.pdf_filename}</div>
              <div><strong>Print Count:</strong> {detailTarget.receipt.print_count}</div>
              {detailTarget.revisedFrom && (
                <div className="text-blue-600 dark:text-blue-400">
                  <strong>Supersedes Original Receipt:</strong> #{detailTarget.revisedFrom.receipt_number}
                </div>
              )}
              {detailTarget.revisedTo && (
                <div className="text-amber-600 dark:text-amber-400">
                  <strong>Superseded By Revised Receipt:</strong> #{detailTarget.revisedTo.receipt_number}
                </div>
              )}
            </div>
            <h4 className="mt-4 mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">Audit Trail</h4>
            <div className="space-y-2">
              {detailTarget.audits.map((a) => (
                <div key={a.id} className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-800">
                  <div className="flex items-center justify-between font-semibold">
                    <span>{a.action}</span>
                    <span className="text-slate-400">{new Date(a.created_at).toLocaleString()}</span>
                  </div>
                  <div className="mt-1 text-slate-600 dark:text-slate-300">{a.summary}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {editingReceipt && (
        <ReceiptEditModal
          key={editingReceipt.id}
          receipt={editingReceipt}
          onClose={() => setEditingReceipt(null)}
          onSaved={() => {
            setEditingReceipt(null);
            load();
          }}
          notify={notify}
        />
      )}
    </div>
  );
}
