import { useState, type FormEvent } from 'react';
import { Save, X } from 'lucide-react';
import { apiFetch, MONTHS } from '../lib/api';
import type { Receipt } from '../types';

interface ReceiptEditModalProps {
  receipt: Receipt | null;
  onClose: () => void;
  onSaved: (updated: Receipt) => void;
  notify: (type: 'success' | 'error', msg: string) => void;
}

export function ReceiptEditModal({ receipt, onClose, onSaved, notify }: ReceiptEditModalProps) {
  const [form, setForm] = useState(() => ({
    receiptNumber: receipt?.receipt_number || '',
    flatNumber: receipt?.flat_number || '',
    ownerName: receipt?.owner_name || '',
    amount: receipt ? String(receipt.amount) : '',
    paymentDate: receipt?.payment_date || '',
    periodMonth: receipt?.period_month || new Date().getMonth() + 1,
    periodYear: receipt?.period_year || new Date().getFullYear(),
    paymentPurpose: receipt?.payment_purpose || 'Maintenance',
    paymentMode: receipt?.payment_mode || 'Online',
    transactionRef: receipt?.transaction_ref || '',
  }));
  const [saving, setSaving] = useState(false);

  if (!receipt) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ receipt: Receipt }>(`/api/backup/receipts/${receipt.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          ...form,
          amount: Number(form.amount),
          periodMonth: Number(form.periodMonth),
          periodYear: Number(form.periodYear),
        }),
      });
      notify('success', `Updated Receipt #${res.receipt.receipt_number} and regenerated PDF`);
      onSaved(res.receipt);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update receipt');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold">Customise Receipt #{receipt.receipt_number}</h3>
            <p className="text-xs text-slate-500">
              Changes update the database record, recalculate amount in words, and regenerate the PDF file.
            </p>
          </div>
          <button onClick={onClose} className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 text-sm">
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium">Receipt No.</label>
              <input
                type="text"
                value={form.receiptNumber}
                onChange={(e) => setForm({ ...form, receiptNumber: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Flat No.</label>
              <input
                type="text"
                value={form.flatNumber}
                onChange={(e) => setForm({ ...form, flatNumber: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Amount (₹)</label>
              <input
                type="number"
                step="0.01"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                required
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium">Owner / Received From</label>
            <input
              type="text"
              value={form.ownerName}
              onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              required
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium">Payment Date</label>
              <input
                type="date"
                value={form.paymentDate}
                onChange={(e) => setForm({ ...form, paymentDate: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Month</label>
              <select
                value={form.periodMonth}
                onChange={(e) => setForm({ ...form, periodMonth: Number(e.target.value) })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              >
                {MONTHS.map((m, idx) => (
                  <option key={m} value={idx + 1}>{m}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Year</label>
              <select
                value={form.periodYear}
                onChange={(e) => setForm({ ...form, periodYear: Number(e.target.value) })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              >
                {[2024, 2025, 2026, 2027, 2028].map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium">Purpose</label>
              <input
                type="text"
                value={form.paymentPurpose}
                onChange={(e) => setForm({ ...form, paymentPurpose: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Mode</label>
              <select
                value={form.paymentMode}
                onChange={(e) => setForm({ ...form, paymentMode: e.target.value as Receipt['payment_mode'] })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="Online">Online</option>
                <option value="Cash">Cash</option>
                <option value="Cheque">Cheque</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Reference No.</label>
              <input
                type="text"
                value={form.transactionRef}
                onChange={(e) => setForm({ ...form, transactionRef: e.target.value })}
                placeholder="Optional"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-4 py-2 dark:border-slate-700">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-pink-600 px-4 py-2 font-semibold text-white hover:bg-pink-700 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Changes & Update PDF'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
