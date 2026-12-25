import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Database,
  Download,
  Edit2,
  HardDrive,
  Hash,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Table2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch, downloadFileWithAuth, formatDisplayDate, formatINR } from '../lib/api';
import { ReceiptEditModal } from '../components/ReceiptEditModal';
import type { AuditLog, Flat, Receipt } from '../types';

interface BackupInfo {
  dbSize: number;
  counts: {
    flats: number;
    transactions: number;
    receipts: number;
    batches: number;
    audits: number;
  };
  snapshots: Array<{ filename: string; size: number; createdAt: string }>;
}

interface TablesData {
  receipts: Receipt[];
  flats: Flat[];
  audits: AuditLog[];
  numberingInfo: {
    lastIssuedNumber: number;
    counterLastNumber: number;
    nextReceiptInt: number;
    nextReceiptNumber: string;
  };
}

interface BackupRestorePageProps {
  notify: (type: 'success' | 'error', msg: string) => void;
}

export function BackupRestorePage({ notify }: BackupRestorePageProps) {
  const [info, setInfo] = useState<BackupInfo | null>(null);
  const [tables, setTables] = useState<TablesData | null>(null);
  const [activeTab, setActiveTab] = useState<'receipts' | 'flats' | 'numbering' | 'audits'>('receipts');
  const [searchQ, setSearchQ] = useState('');

  const [restoring, setRestoring] = useState(false);
  const restoreRef = useRef<HTMLInputElement | null>(null);

  const [editingReceipt, setEditingReceipt] = useState<Receipt | null>(null);
  const [flatModal, setFlatModal] = useState<{ open: boolean; editing: Flat | null }>({ open: false, editing: null });
  const [flatForm, setFlatForm] = useState({
    flat_number: '',
    owner_name: '',
    phone: '',
    share_certificate_number: '',
    monthly_maintenance: '1000',
    is_active: true,
  });
  const [nextReceiptInput, setNextReceiptInput] = useState('');

  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteScope, setDeleteScope] = useState<'receipts_only' | 'all'>('receipts_only');
  const [deleteFiles, setDeleteFiles] = useState(true);
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);

  const load = async () => {
    try {
      const [infoRes, tablesRes] = await Promise.all([
        apiFetch<BackupInfo>('/api/backup/info'),
        apiFetch<TablesData>('/api/backup/tables'),
      ]);
      setInfo(infoRes);
      setTables(tablesRes);
      setNextReceiptInput(String(tablesRes.numberingInfo.nextReceiptInt));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load database info');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const createSnapshot = async () => {
    try {
      const res = await apiFetch<{ snapshot: { filename: string } }>('/api/backup/snapshot', { method: 'POST' });
      notify('success', `Snapshot created: ${res.snapshot.filename}`);
      load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Snapshot creation failed');
    }
  };

  const handleRestore = async (file: File) => {
    setRestoring(true);
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await apiFetch<{ restored: { flats: number; receipts: number } }>('/api/backup/restore', {
        method: 'POST',
        body: fd,
      });
      notify('success', `Database restored cleanly! (${res.restored.flats} flats, ${res.restored.receipts} receipts)`);
      load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Restore failed');
    } finally {
      setRestoring(false);
    }
  };

  const handleDeleteSingleReceipt = async (r: Receipt) => {
    if (
      !window.confirm(
        `Delete Receipt #${r.receipt_number} for Flat ${r.flat_number} (${r.owner_name})?\n\nAny higher receipt numbers will automatically shift down by 1 and regenerate their PDFs.`
      )
    ) {
      return;
    }
    try {
      const res = await apiFetch<{ renumberedCount: number; nextReceiptNumber: string }>(
        `/api/backup/receipts/${r.id}`,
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

  const openAddFlat = () => {
    setFlatForm({
      flat_number: '',
      owner_name: '',
      phone: '',
      share_certificate_number: '',
      monthly_maintenance: '1000',
      is_active: true,
    });
    setFlatModal({ open: true, editing: null });
  };

  const openEditFlat = (f: Flat) => {
    setFlatForm({
      flat_number: f.flat_number,
      owner_name: f.owner_name,
      phone: f.phone || '',
      share_certificate_number: f.share_certificate_number || '',
      monthly_maintenance: String(f.monthly_maintenance || 1000),
      is_active: Boolean(f.is_active),
    });
    setFlatModal({ open: true, editing: f });
  };

  const handleSaveFlat = async (e: FormEvent) => {
    e.preventDefault();
    try {
      if (flatModal.editing) {
        await apiFetch(`/api/flats/${flatModal.editing.id}`, {
          method: 'PUT',
          body: JSON.stringify({ ...flatForm, monthly_maintenance: Number(flatForm.monthly_maintenance) }),
        });
        notify('success', `Updated flat ${flatForm.flat_number}`);
      } else {
        await apiFetch('/api/flats', {
          method: 'POST',
          body: JSON.stringify({ ...flatForm, monthly_maintenance: Number(flatForm.monthly_maintenance) }),
        });
        notify('success', `Added flat ${flatForm.flat_number}`);
      }
      setFlatModal({ open: false, editing: null });
      load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save flat');
    }
  };

  const handleDeleteFlat = async (f: Flat) => {
    if (!window.confirm(`Remove or deactivate Flat ${f.flat_number} (${f.owner_name})?`)) return;
    try {
      const res = await apiFetch<{ action: string; reason?: string }>(`/api/flats/${f.id}?hard=true`, { method: 'DELETE' });
      notify('success', res.reason ? `Flat ${f.flat_number}: ${res.reason}` : `Deleted flat ${f.flat_number}`);
      load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to remove flat');
    }
  };

  const handleUpdateNextNumber = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ numberingInfo: { nextReceiptNumber: string } }>('/api/backup/counter', {
        method: 'PUT',
        body: JSON.stringify({ nextReceiptNumber: Number(nextReceiptInput) }),
      });
      notify('success', `Next receipt number set to #${res.numberingInfo.nextReceiptNumber}`);
      load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update receipt number');
    }
  };

  const handleDeleteData = async () => {
    if (confirmText.trim().toUpperCase() !== 'DELETE') {
      notify('error', 'Please type DELETE to confirm');
      return;
    }
    setDeleting(true);
    try {
      const res = await apiFetch<{
        deleted: { receipts: number; transactions: number; flats: number };
        deletedFilesCount: number;
        safetySnapshot: string | null;
      }>('/api/backup/reset', {
        method: 'POST',
        body: JSON.stringify({
          scope: deleteScope,
          confirmText: confirmText.trim(),
          deleteGeneratedFiles: deleteFiles,
        }),
      });
      notify(
        'success',
        `Deleted ${res.deleted.receipts} receipt(s)${
          deleteScope === 'all' ? ` and ${res.deleted.flats} flat(s)` : ''
        }. Safety snapshot saved: ${res.safetySnapshot || 'none'}`
      );
      setDeleteModalOpen(false);
      setConfirmText('');
      load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to delete database data');
    } finally {
      setDeleting(false);
    }
  };

  const formatBytes = (b: number) => {
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  };

  const q = searchQ.trim().toLowerCase();
  const filteredReceipts = (tables?.receipts || []).filter(
    (r) =>
      !q ||
      r.receipt_number.toLowerCase().includes(q) ||
      r.flat_number.toLowerCase().includes(q) ||
      r.owner_name.toLowerCase().includes(q) ||
      r.period_label.toLowerCase().includes(q)
  );
  const filteredFlats = (tables?.flats || []).filter(
    (f) => !q || f.flat_number.toLowerCase().includes(q) || f.owner_name.toLowerCase().includes(q)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Database Manager, Backup &amp; Restore</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Browse and customise stored database records, adjust receipt numbering, create backups, or restore safely
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={createSnapshot}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
          >
            <HardDrive className="h-4 w-4" /> Save Local Snapshot
          </button>
          <button
            onClick={() =>
              downloadFileWithAuth('/api/backup/download', 'shantam_nirvanta_backup.db').catch((e) =>
                notify('error', e.message)
              )
            }
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-pink-600 to-fuchsia-700 px-4 py-2 text-sm font-semibold text-white hover:from-pink-700 hover:to-fuchsia-800"
          >
            <Download className="h-4 w-4" /> Download Full Backup (.db)
          </button>
        </div>
      </div>

      {/* Live DB Stats */}
      {info && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs text-slate-500 uppercase">DB Size</div>
            <div className="mt-1 text-lg font-bold">{formatBytes(info.dbSize)}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs text-slate-500 uppercase">Flats</div>
            <div className="mt-1 text-lg font-bold">{info.counts.flats}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs text-slate-500 uppercase">Transactions</div>
            <div className="mt-1 text-lg font-bold">{info.counts.transactions}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs text-slate-500 uppercase">Receipts</div>
            <div className="mt-1 text-lg font-bold text-pink-600">{info.counts.receipts}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs text-slate-500 uppercase">Batches</div>
            <div className="mt-1 text-lg font-bold">{info.counts.batches}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs text-slate-500 uppercase">Audit Logs</div>
            <div className="mt-1 text-lg font-bold">{info.counts.audits}</div>
          </div>
        </div>
      )}

      {/* View & Customise Database Data */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Table2 className="h-5 w-5 text-pink-600" />
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">View &amp; Customise Database Data</h2>
              <p className="text-xs text-slate-500">
                Directly edit or delete receipts, flats, and receipt numbering inside the database
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Filter records..."
                className="w-44 rounded-xl border border-slate-300 bg-white py-1.5 pr-3 pl-8 text-xs outline-none focus:border-pink-500 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            {activeTab === 'flats' && (
              <button
                onClick={openAddFlat}
                className="inline-flex items-center gap-1 rounded-xl bg-pink-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-pink-700"
              >
                <Plus className="h-3.5 w-3.5" /> Add Flat
              </button>
            )}
          </div>
        </div>

        {/* Tabs */}
        <div className="mb-4 flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
          {(
            [
              ['receipts', `Receipts (${tables?.receipts.length ?? 0})`],
              ['flats', `Flats (${tables?.flats.length ?? 0})`],
              ['numbering', 'Receipt Numbering'],
              ['audits', `Audit Logs (${tables?.audits.length ?? 0})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === id
                  ? 'bg-pink-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {activeTab === 'receipts' && (
          <div className="overflow-x-auto">
            {filteredReceipts.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">No receipts stored in database.</p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 uppercase dark:border-slate-800">
                    <th className="py-2 pr-3">Receipt #</th>
                    <th className="py-2 pr-3">Flat</th>
                    <th className="py-2 pr-3">Owner</th>
                    <th className="py-2 pr-3">Amount</th>
                    <th className="py-2 pr-3">Period</th>
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Mode</th>
                    <th className="py-2 text-right">Customise</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredReceipts.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 pr-3 font-bold text-pink-600">#{r.receipt_number}</td>
                      <td className="py-2 pr-3 font-semibold">{r.flat_number}</td>
                      <td className="py-2 pr-3">{r.owner_name}</td>
                      <td className="py-2 pr-3 font-semibold">{formatINR(r.amount)}</td>
                      <td className="py-2 pr-3">{r.period_label}</td>
                      <td className="py-2 pr-3">{formatDisplayDate(r.payment_date)}</td>
                      <td className="py-2 pr-3">{r.payment_mode}</td>
                      <td className="py-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => setEditingReceipt(r)}
                            className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2 py-1 font-medium text-blue-700 hover:bg-blue-100 dark:bg-blue-950/50 dark:text-blue-300"
                          >
                            <Edit2 className="h-3 w-3" /> Edit
                          </button>
                          <button
                            onClick={() => handleDeleteSingleReceipt(r)}
                            className="inline-flex items-center gap-1 rounded-lg bg-red-50 px-2 py-1 font-medium text-red-700 hover:bg-red-100 dark:bg-red-950/50 dark:text-red-300"
                          >
                            <Trash2 className="h-3 w-3" /> Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {activeTab === 'flats' && (
          <div className="overflow-x-auto">
            {filteredFlats.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">No flats registered in database.</p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 uppercase dark:border-slate-800">
                    <th className="py-2 pr-3">Flat No.</th>
                    <th className="py-2 pr-3">Owner Name</th>
                    <th className="py-2 pr-3">Share Cert. No.</th>
                    <th className="py-2 pr-3">Phone</th>
                    <th className="py-2 pr-3">Maintenance</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Customise</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredFlats.map((f) => (
                    <tr key={f.id}>
                      <td className="py-2 pr-3 font-bold text-pink-600">{f.flat_number}</td>
                      <td className="py-2 pr-3 font-medium">{f.owner_name}</td>
                      <td className="py-2 pr-3 font-mono text-slate-600 dark:text-slate-300">
                        {f.share_certificate_number || '—'}
                      </td>
                      <td className="py-2 pr-3 text-slate-500">{f.phone || '—'}</td>
                      <td className="py-2 pr-3">{formatINR(f.monthly_maintenance)}</td>
                      <td className="py-2 pr-3">{f.is_active ? 'Active' : 'Inactive'}</td>
                      <td className="py-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => openEditFlat(f)}
                            className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2 py-1 font-medium text-blue-700 hover:bg-blue-100 dark:bg-blue-950/50 dark:text-blue-300"
                          >
                            <Edit2 className="h-3 w-3" /> Edit
                          </button>
                          <button
                            onClick={() => handleDeleteFlat(f)}
                            className="inline-flex items-center gap-1 rounded-lg bg-red-50 px-2 py-1 font-medium text-red-700 hover:bg-red-100 dark:bg-red-950/50 dark:text-red-300"
                          >
                            <Trash2 className="h-3 w-3" /> Remove
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {activeTab === 'numbering' && tables && (
          <form onSubmit={handleUpdateNextNumber} className="max-w-md space-y-3 text-sm">
            <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
              <div>
                Highest issued receipt in DB:{' '}
                <strong>#{String(tables.numberingInfo.lastIssuedNumber).padStart(4, '0')}</strong>
              </div>
              <div>
                Current next receipt number:{' '}
                <strong className="text-pink-600">#{tables.numberingInfo.nextReceiptNumber}</strong>
              </div>
            </div>
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label className="mb-1 block text-xs font-semibold">Customise Next Receipt Number</label>
                <div className="relative">
                  <Hash className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                  <input
                    type="number"
                    min={tables.numberingInfo.lastIssuedNumber + 1}
                    value={nextReceiptInput}
                    onChange={(e) => setNextReceiptInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 py-2 pr-3 pl-9 text-sm dark:border-slate-700 dark:bg-slate-800"
                    required
                  />
                </div>
              </div>
              <button
                type="submit"
                className="rounded-xl bg-pink-600 px-4 py-2 text-sm font-semibold text-white hover:bg-pink-700"
              >
                Update Counter
              </button>
            </div>
          </form>
        )}

        {activeTab === 'audits' && (
          <div className="max-h-72 space-y-2 overflow-y-auto text-xs">
            {(tables?.audits || []).map((a) => (
              <div
                key={a.id}
                className="flex items-center justify-between rounded-xl border border-slate-100 px-3 py-2 dark:border-slate-800"
              >
                <div>
                  <span className="mr-2 rounded bg-pink-50 px-1.5 py-0.5 font-semibold text-pink-700 dark:bg-pink-950/50 dark:text-pink-300">
                    {a.entity_type}:{a.action}
                  </span>
                  <span>{a.summary}</span>
                </div>
                <span className="ml-3 shrink-0 text-slate-400">{new Date(a.created_at).toLocaleString()}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Restore Section */}
      <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-5 dark:border-amber-900/40 dark:bg-amber-950/20">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-6 w-6 text-amber-600" />
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Restore Database from Backup (.db)</h2>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Uploaded backups are verified via SQLite integrity checks before restoring. A pre-restore safety snapshot is
                automatically saved first.
              </p>
            </div>
          </div>
          <div>
            <input
              ref={restoreRef}
              type="file"
              accept=".db,.sqlite,.sqlite3"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleRestore(f);
                e.target.value = '';
              }}
            />
            <button
              onClick={() => restoreRef.current?.click()}
              disabled={restoring}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              {restoring ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              {restoring ? 'Restoring...' : 'Upload & Restore .db'}
            </button>
          </div>
        </div>
      </div>

      {/* Snapshots Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-3 flex items-center gap-2 text-base font-semibold">
          <Database className="h-4 w-4 text-pink-600" /> Saved Backup Snapshots
        </h2>
        {!info || info.snapshots.length === 0 ? (
          <p className="text-sm text-slate-500">No snapshots saved yet. Click &ldquo;Save Local Snapshot&rdquo; above.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase dark:border-slate-800">
                  <th className="py-2 pr-3">Snapshot Filename</th>
                  <th className="py-2 pr-3">Size</th>
                  <th className="py-2 pr-3">Created</th>
                  <th className="py-2 text-right">Download</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {info.snapshots.map((s) => (
                  <tr key={s.filename}>
                    <td className="py-2 pr-3 font-mono font-medium">{s.filename}</td>
                    <td className="py-2 pr-3">{formatBytes(s.size)}</td>
                    <td className="py-2 pr-3 text-slate-500">{new Date(s.createdAt).toLocaleString()}</td>
                    <td className="py-2 text-right">
                      <button
                        onClick={() =>
                          downloadFileWithAuth(
                            `/api/backup/download?filename=${encodeURIComponent(s.filename)}`,
                            s.filename
                          ).catch((e) => notify('error', e.message))
                        }
                        className="inline-flex items-center gap-1 font-semibold text-pink-600 hover:underline"
                      >
                        <Download className="h-3.5 w-3.5" /> Download
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Delete Data from Database */}
      <div className="rounded-2xl border border-red-200 bg-red-50/60 p-5 dark:border-red-900/50 dark:bg-red-950/20">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-6 w-6 text-red-600" />
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Delete Data from Database</h2>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Clear receipts &amp; payment history (or all flats &amp; receipts) and reset receipt numbering back to 0001.
                An automatic safety backup snapshot is saved before deleting.
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              setConfirmText('');
              setDeleteModalOpen(true);
            }}
            className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
          >
            <Trash2 className="h-4 w-4" /> Delete Database Data
          </button>
        </div>
      </div>

      {/* Edit Receipt Modal */}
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

      {/* Add / Edit Flat Modal */}
      {flatModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold">
                {flatModal.editing ? `Edit Flat ${flatModal.editing.flat_number}` : 'Add Flat'}
              </h3>
              <button
                onClick={() => setFlatModal({ open: false, editing: null })}
                className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveFlat} className="space-y-3 text-sm">
              <div>
                <label className="mb-1 block text-xs font-medium">Flat Number *</label>
                <input
                  type="text"
                  value={flatForm.flat_number}
                  onChange={(e) => setFlatForm({ ...flatForm, flat_number: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Owner Name *</label>
                <input
                  type="text"
                  value={flatForm.owner_name}
                  onChange={(e) => setFlatForm({ ...flatForm, owner_name: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium">Phone</label>
                  <input
                    type="text"
                    value={flatForm.phone}
                    onChange={(e) => setFlatForm({ ...flatForm, phone: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Maintenance (₹)</label>
                  <input
                    type="number"
                    value={flatForm.monthly_maintenance}
                    onChange={(e) => setFlatForm({ ...flatForm, monthly_maintenance: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Share Certificate Number</label>
                <input
                  type="text"
                  value={flatForm.share_certificate_number}
                  onChange={(e) => setFlatForm({ ...flatForm, share_certificate_number: e.target.value })}
                  placeholder="e.g. SC-001"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={flatForm.is_active}
                  onChange={(e) => setFlatForm({ ...flatForm, is_active: e.target.checked })}
                />
                Active Flat
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFlatModal({ open: false, editing: null })}
                  className="rounded-xl border border-slate-300 px-4 py-2 dark:border-slate-700"
                >
                  Cancel
                </button>
                <button type="submit" className="rounded-xl bg-pink-600 px-4 py-2 font-semibold text-white hover:bg-pink-700">
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2 text-red-600">
                <AlertTriangle className="h-5 w-5" />
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">Delete Database Data</h3>
              </div>
              <button
                onClick={() => setDeleteModalOpen(false)}
                className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3 text-sm">
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 p-3 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/50">
                <input
                  type="radio"
                  name="deleteScope"
                  checked={deleteScope === 'receipts_only'}
                  onChange={() => setDeleteScope('receipts_only')}
                  className="mt-1"
                />
                <div>
                  <div className="font-semibold">Delete Receipts &amp; Payment History Only</div>
                  <div className="text-xs text-slate-500">
                    Keeps your registered Flats and Society Settings; resets receipt counter to 0001.
                  </div>
                </div>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-red-200 p-3 hover:bg-red-50/50 dark:border-red-900/50 dark:hover:bg-red-950/20">
                <input
                  type="radio"
                  name="deleteScope"
                  checked={deleteScope === 'all'}
                  onChange={() => setDeleteScope('all')}
                  className="mt-1"
                />
                <div>
                  <div className="font-semibold text-red-700 dark:text-red-400">
                    Delete All Data (Receipts, Payments &amp; Flats)
                  </div>
                  <div className="text-xs text-slate-500">
                    Removes all receipts, payments, flats, and audit logs; keeps Society Settings &amp; Admin Login.
                  </div>
                </div>
              </label>

              <label className="flex cursor-pointer items-center gap-2 pt-1 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={deleteFiles}
                  onChange={(e) => setDeleteFiles(e.target.checked)}
                />
                Also delete generated PDF, ZIP, and Excel files from storage
              </label>

              <div className="pt-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Type <span className="font-mono text-red-600">DELETE</span> to confirm:
                </label>
                <input
                  type="text"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="DELETE"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-red-500 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDeleteModalOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium dark:border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deleting || confirmText.trim().toUpperCase() !== 'DELETE'}
                  onClick={handleDeleteData}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                  {deleting ? 'Deleting...' : 'Permanently Delete'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
