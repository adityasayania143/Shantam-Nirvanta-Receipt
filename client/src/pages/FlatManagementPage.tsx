import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Download, Edit2, Eye, History, Plus, Power, Search, Upload, X } from 'lucide-react';
import { apiFetch, downloadFileWithAuth, formatDisplayDate, formatINR } from '../lib/api';
import type { Flat, Receipt } from '../types';

interface FlatManagementPageProps {
  onPreviewReceipt: (id: number, title: string) => void;
  notify: (type: 'success' | 'error', msg: string) => void;
}

export function FlatManagementPage({ onPreviewReceipt, notify }: FlatManagementPageProps) {
  const [flats, setFlats] = useState<Flat[]>([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Flat | null>(null);
  const [form, setForm] = useState({
    flat_number: '',
    owner_name: '',
    phone: '',
    email: '',
    share_certificate_number: '',
    floor: '',
    monthly_maintenance: '1000',
    notes: '',
  });
  const [historyData, setHistoryData] = useState<{ flat: Flat; receipts: Receipt[] } | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ flats: Flat[] }>(`/api/flats?q=${encodeURIComponent(q.trim())}`);
      setFlats(res.flats);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load flats');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openAdd = () => {
    setEditing(null);
    setForm({
      flat_number: '',
      owner_name: '',
      phone: '',
      email: '',
      share_certificate_number: '',
      floor: '',
      monthly_maintenance: '1000',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEdit = (f: Flat) => {
    setEditing(f);
    setForm({
      flat_number: f.flat_number,
      owner_name: f.owner_name,
      phone: f.phone || '',
      email: f.email || '',
      share_certificate_number: f.share_certificate_number || '',
      floor: f.floor || '',
      monthly_maintenance: String(f.monthly_maintenance || 1000),
      notes: f.notes || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await apiFetch(`/api/flats/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify({ ...form, monthly_maintenance: Number(form.monthly_maintenance) }),
        });
        notify('success', `Updated flat ${form.flat_number}`);
      } else {
        await apiFetch('/api/flats', {
          method: 'POST',
          body: JSON.stringify({ ...form, monthly_maintenance: Number(form.monthly_maintenance) }),
        });
        notify('success', `Added flat ${form.flat_number}`);
      }
      setModalOpen(false);
      load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Save failed');
    }
  };

  const handleToggleActive = async (f: Flat) => {
    try {
      if (f.is_active) {
        await apiFetch(`/api/flats/${f.id}`, { method: 'DELETE' });
        notify('success', `Deactivated flat ${f.flat_number}`);
      } else {
        await apiFetch(`/api/flats/${f.id}`, { method: 'PUT', body: JSON.stringify({ is_active: true }) });
        notify('success', `Reactivated flat ${f.flat_number}`);
      }
      load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Action failed');
    }
  };

  const handleImportExcel = async (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await apiFetch<{ inserted: number; updated: number; skipped: number }>('/api/flats/import', {
        method: 'POST',
        body: fd,
      });
      notify('success', `Flats imported: ${res.inserted} added, ${res.updated} updated`);
      load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Import failed');
    }
  };

  const openHistory = async (f: Flat) => {
    try {
      const res = await apiFetch<{ flat: Flat; receipts: Receipt[] }>(`/api/flats/${f.id}/history`);
      setHistoryData(res);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load flat history');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Flat Management</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Maintain registered Tower-C flats, owners, and per-flat payment history
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            ref={importRef}
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleImportExcel(f);
              e.target.value = '';
            }}
          />
          <button
            onClick={() => importRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
          >
            <Upload className="h-4 w-4" /> Import Flats Excel
          </button>
          <button
            onClick={openAdd}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-pink-600 to-fuchsia-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:from-pink-700 hover:to-fuchsia-800"
          >
            <Plus className="h-4 w-4" /> Add New Flat
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <Search className="h-4 w-4 text-slate-400" />
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && load()}
          placeholder="Search by flat number, owner name, phone, or share certificate no..."
          className="w-full bg-transparent text-sm outline-none"
        />
        <button onClick={load} className="rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white dark:bg-pink-600">
          Search
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        {loading ? (
          <div className="py-12 text-center text-sm text-slate-500">Loading flats...</div>
        ) : flats.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">
            No flats registered yet. Click &ldquo;Add New Flat&rdquo; or import from Excel.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 uppercase dark:border-slate-800">
                  <th className="py-2.5 pr-3">Flat No.</th>
                  <th className="py-2.5 pr-3">Owner Name</th>
                  <th className="py-2.5 pr-3">Share Cert. No.</th>
                  <th className="py-2.5 pr-3">Contact</th>
                  <th className="py-2.5 pr-3">Monthly Fee</th>
                  <th className="py-2.5 pr-3">Receipts</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {flats.map((f) => (
                  <tr key={f.id} className={!f.is_active ? 'opacity-55' : ''}>
                    <td className="py-2.5 pr-3 font-bold text-pink-600 dark:text-pink-400">{f.flat_number}</td>
                    <td className="py-2.5 pr-3 font-medium">{f.owner_name}</td>
                    <td className="py-2.5 pr-3 text-xs font-mono text-slate-600 dark:text-slate-300">
                      {f.share_certificate_number || '—'}
                    </td>
                    <td className="py-2.5 pr-3 text-xs text-slate-500">
                      {f.phone || '—'}
                      {f.email && <div>{f.email}</div>}
                    </td>
                    <td className="py-2.5 pr-3">{formatINR(f.monthly_maintenance)}</td>
                    <td className="py-2.5 pr-3 text-xs">
                      {f.receipt_count || 0} receipts ({formatINR(f.total_paid || 0)})
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                          f.is_active
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {f.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() => openHistory(f)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="Payment History"
                        >
                          <History className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => openEdit(f)}
                          className="rounded-lg p-1.5 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                          title="Edit"
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => handleToggleActive(f)}
                          className="rounded-lg p-1.5 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                          title={f.is_active ? 'Deactivate' : 'Reactivate'}
                        >
                          <Power className="h-4 w-4" />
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

      {/* Add/Edit Flat Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold">{editing ? `Edit Flat ${editing.flat_number}` : 'Add New Flat'}</h3>
              <button onClick={() => setModalOpen(false)} className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium">Flat Number *</label>
                  <input
                    type="text"
                    value={form.flat_number}
                    onChange={(e) => setForm({ ...form, flat_number: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Floor</label>
                  <input
                    type="text"
                    value={form.floor}
                    onChange={(e) => setForm({ ...form, floor: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Owner Name *</label>
                <input
                  type="text"
                  value={form.owner_name}
                  onChange={(e) => setForm({ ...form, owner_name: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium">Phone</label>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Default Maintenance (₹)</label>
                  <input
                    type="number"
                    value={form.monthly_maintenance}
                    onChange={(e) => setForm({ ...form, monthly_maintenance: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium">Share Certificate Number</label>
                  <input
                    type="text"
                    value={form.share_certificate_number}
                    onChange={(e) => setForm({ ...form, share_certificate_number: e.target.value })}
                    placeholder="e.g. SC-001"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Email</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModalOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 dark:border-slate-700">
                  Cancel
                </button>
                <button type="submit" className="rounded-xl bg-pink-600 px-4 py-2 font-semibold text-white hover:bg-pink-700">
                  Save Flat
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Flat Payment History Modal */}
      {historyData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold">Flat {historyData.flat.flat_number} Payment History</h3>
                <p className="text-xs text-slate-500">
                  {historyData.flat.owner_name}
                  {historyData.flat.share_certificate_number
                    ? ` · Share Cert. No.: ${historyData.flat.share_certificate_number}`
                    : ''}
                </p>
              </div>
              <button onClick={() => setHistoryData(null)} className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="h-5 w-5" />
              </button>
            </div>
            {historyData.receipts.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">No payments recorded for this flat yet.</p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 uppercase dark:border-slate-800">
                    <th className="py-2 pr-2">Receipt #</th>
                    <th className="py-2 pr-2">Period</th>
                    <th className="py-2 pr-2">Date</th>
                    <th className="py-2 pr-2">Amount</th>
                    <th className="py-2 pr-2">Mode</th>
                    <th className="py-2 text-right">PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {historyData.receipts.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 pr-2 font-semibold text-pink-600">#{r.receipt_number}</td>
                      <td className="py-2 pr-2">{r.period_label}</td>
                      <td className="py-2 pr-2">{formatDisplayDate(r.payment_date)}</td>
                      <td className="py-2 pr-2 font-semibold">{formatINR(r.amount)}</td>
                      <td className="py-2 pr-2">{r.payment_mode}</td>
                      <td className="py-2 text-right">
                        <button
                          onClick={() => onPreviewReceipt(r.id, `Receipt #${r.receipt_number}`)}
                          className="mr-1 rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() =>
                            downloadFileWithAuth(`/api/receipts/${r.id}/download`, r.pdf_filename).catch((e) =>
                              notify('error', e.message)
                            )
                          }
                          className="rounded p-1 text-pink-600 hover:bg-pink-50"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
