import { useEffect, useState, type FormEvent } from 'react';
import { Edit2, Eye, KeyRound, Mail, MonitorDown, Plus, Save, Shield, Trash2, Upload, UserPlus, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Administrator, AppSettings, AuditLog } from '../types';

interface SettingsPageProps {
  onSettingsUpdated: (s: AppSettings) => void;
  onPreviewHtml: (html: string, title: string) => void;
  notify: (type: 'success' | 'error', msg: string) => void;
}

export function SettingsPage({ onSettingsUpdated, onPreviewHtml, notify }: SettingsPageProps) {
  const [form, setForm] = useState<AppSettings | null>(null);
  const [numbering, setNumbering] = useState<{ lastIssuedNumber: number; nextReceiptNumber: string } | null>(null);
  const [audits, setAudits] = useState<AuditLog[]>([]);
  const [saving, setSaving] = useState(false);
  const [creatingShortcut, setCreatingShortcut] = useState(false);
  const [testingSmtp, setTestingSmtp] = useState(false);

  const [pwdForm, setPwdForm] = useState({ currentPassword: '', newPassword: '', newUsername: '' });
  const [admins, setAdmins] = useState<Administrator[]>([]);
  const [currentAdminId, setCurrentAdminId] = useState<number | null>(null);
  const [adminModal, setAdminModal] = useState<{ open: boolean; editing: Administrator | null }>({
    open: false,
    editing: null,
  });
  const [adminForm, setAdminForm] = useState({
    username: '',
    full_name: '',
    email: '',
    role: 'ADMIN' as 'ADMIN' | 'SUPER_ADMIN',
    password: '',
    is_active: true,
  });
  const [savingAdmin, setSavingAdmin] = useState(false);

  const load = async () => {
    try {
      const [sRes, aRes, adminsRes] = await Promise.all([
        apiFetch<{ settings: AppSettings; numberingInfo: { lastIssuedNumber: number; nextReceiptNumber: string } }>('/api/settings'),
        apiFetch<{ logs: AuditLog[] }>('/api/settings/audit-logs?limit=30'),
        apiFetch<{ admins: Administrator[]; currentAdminId: number }>('/api/auth/admins'),
      ]);
      setForm(sRes.settings);
      setNumbering(sRes.numberingInfo);
      setPwdForm((p) => ({ ...p, newUsername: sRes.settings.admin_username || 'admin' }));
      setAudits(aRes.logs);
      setAdmins(adminsRes.admins);
      setCurrentAdminId(adminsRes.currentAdminId);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load settings');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    try {
      const res = await apiFetch<{
        settings: AppSettings;
        numberingInfo: { lastIssuedNumber: number; nextReceiptNumber: string };
      }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      setForm(res.settings);
      setNumbering(res.numberingInfo);
      onSettingsUpdated(res.settings);
      notify('success', 'Settings saved successfully');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleAssetUpload = async (target: 'society_logo' | 'receipt_background', file: File) => {
    const fd = new FormData();
    fd.append('target', target);
    fd.append('file', file);
    try {
      const res = await apiFetch<{ key: string; dataUrl: string }>('/api/settings/upload-asset', {
        method: 'POST',
        body: fd,
      });
      setForm((prev) => (prev ? { ...prev, [res.key]: res.dataUrl } : prev));
      notify('success', `Uploaded custom ${target.replace('_', ' ')}`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Upload failed');
    }
  };

  const handlePreviewTemplate = async () => {
    try {
      const res = await apiFetch<{ html: string }>('/api/receipts/preview-html', {
        method: 'POST',
        body: JSON.stringify({
          ownerName: 'Yatin bhai',
          flatNumber: '302',
          amount: 1000,
          paymentDate: '2026-12-21',
          periodMonth: 12,
          periodYear: 2026,
          paymentMode: form?.default_payment_mode || 'Online',
        }),
      });
      onPreviewHtml(res.html, 'Live Receipt Template Preview');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Preview failed');
    }
  };

  const handleCreateShortcut = async () => {
    setCreatingShortcut(true);
    try {
      const res = await apiFetch<{ shortcutPath: string }>('/api/settings/create-desktop-shortcut', {
        method: 'POST',
      });
      notify('success', `Desktop shortcut created: ${res.shortcutPath}`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to create desktop shortcut');
    } finally {
      setCreatingShortcut(false);
    }
  };

  const handleTestSmtp = async () => {
    if (!form) return;
    setTestingSmtp(true);
    try {
      // Save SMTP settings first so credentials are persisted immediately when testing passes
      const saved = await apiFetch<{ settings: AppSettings }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      setForm(saved.settings);
      onSettingsUpdated(saved.settings);

      const res = await apiFetch<{ host: string; port: number }>('/api/settings/test-smtp', {
        method: 'POST',
        body: JSON.stringify({
          smtp_host: form.smtp_host,
          smtp_port: form.smtp_port,
          smtp_secure: form.smtp_secure,
          smtp_user: form.smtp_user,
          smtp_pass: form.smtp_pass,
        }),
      });
      notify('success', `SMTP connected & saved (${res.host}:${res.port})`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'SMTP connection failed');
    } finally {
      setTestingSmtp(false);
    }
  };

  const handlePasswordChange = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify(pwdForm),
      });
      setPwdForm((p) => ({ ...p, currentPassword: '', newPassword: '' }));
      notify('success', 'Administrator credentials updated');
      load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Password update failed');
    }
  };

  const openAddAdmin = () => {
    setAdminForm({ username: '', full_name: '', email: '', role: 'ADMIN', password: '', is_active: true });
    setAdminModal({ open: true, editing: null });
  };

  const openEditAdmin = (a: Administrator) => {
    setAdminForm({
      username: a.username,
      full_name: a.full_name || '',
      email: a.email || '',
      role: a.role || 'ADMIN',
      password: '',
      is_active: Boolean(a.is_active),
    });
    setAdminModal({ open: true, editing: a });
  };

  const handleSaveAdmin = async (e: FormEvent) => {
    e.preventDefault();
    setSavingAdmin(true);
    try {
      if (adminModal.editing) {
        const payload: Record<string, unknown> = {
          username: adminForm.username,
          full_name: adminForm.full_name,
          email: adminForm.email,
          role: adminForm.role,
          is_active: adminForm.is_active,
        };
        if (adminForm.password.trim()) {
          payload.password = adminForm.password;
        }
        await apiFetch(`/api/auth/admins/${adminModal.editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        notify('success', `Updated administrator "${adminForm.username}"`);
      } else {
        await apiFetch('/api/auth/admins', {
          method: 'POST',
          body: JSON.stringify(adminForm),
        });
        notify('success', `Created new administrator "${adminForm.username}"`);
      }
      setAdminModal({ open: false, editing: null });
      load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save administrator');
    } finally {
      setSavingAdmin(false);
    }
  };

  const handleDeleteAdmin = async (a: Administrator) => {
    if (!window.confirm(`Delete administrator "${a.username}"? They will no longer be able to sign in.`)) return;
    try {
      await apiFetch(`/api/auth/admins/${a.id}`, { method: 'DELETE' });
      notify('success', `Deleted administrator "${a.username}"`);
      load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to delete administrator');
    }
  };

  if (!form) return <div className="py-12 text-center text-sm text-slate-500">Loading settings...</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Administrator Settings</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Society details, receipt layout assets, numbering sequence, and security
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={handleCreateShortcut}
            disabled={creatingShortcut}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
          >
            <MonitorDown className="h-4 w-4 text-pink-600" />
            {creatingShortcut ? 'Creating Shortcut...' : 'Create Desktop Shortcut'}
          </button>
          <button
            onClick={handlePreviewTemplate}
            className="inline-flex items-center gap-2 rounded-xl border border-pink-300 bg-pink-50 px-4 py-2 text-sm font-semibold text-pink-700 hover:bg-pink-100 dark:border-pink-800 dark:bg-pink-950/40 dark:text-pink-300"
          >
            <Eye className="h-4 w-4" /> Preview Live Receipt Template
          </button>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-4 text-base font-semibold">Society &amp; Receipt Details</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold">Society Name</label>
              <input
                type="text"
                value={form.society_name}
                onChange={(e) => setForm({ ...form, society_name: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Tower Name</label>
              <input
                type="text"
                value={form.tower_name}
                onChange={(e) => setForm({ ...form, tower_name: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Registration Number</label>
              <input
                type="text"
                value={form.registration_number}
                onChange={(e) => setForm({ ...form, registration_number: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold">Society Address</label>
              <input
                type="text"
                value={form.society_address}
                onChange={(e) => setForm({ ...form, society_address: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Authorised Signatory Name (Optional)</label>
              <input
                type="text"
                value={form.signatory_name}
                onChange={(e) => setForm({ ...form, signatory_name: e.target.value })}
                placeholder="Leave blank for signature line only"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Signatory Designation</label>
              <input
                type="text"
                value={form.signatory_designation}
                onChange={(e) => setForm({ ...form, signatory_designation: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-4 text-base font-semibold">Defaults, Formatting &amp; Receipt Numbering</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold">Default Payment Purpose</label>
              <input
                type="text"
                value={form.default_payment_purpose}
                onChange={(e) => setForm({ ...form, default_payment_purpose: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Default Payment Mode</label>
              <select
                value={form.default_payment_mode}
                onChange={(e) => setForm({ ...form, default_payment_mode: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="Online">Online</option>
                <option value="Cash">Cash</option>
                <option value="Cheque">Cheque</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Date Format</label>
              <select
                value={form.date_format}
                onChange={(e) => setForm({ ...form, date_format: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                <option value="DD-MM-YYYY">DD-MM-YYYY</option>
                <option value="DD MMM YYYY">DD MMM YYYY</option>
                <option value="YYYY-MM-DD">YYYY-MM-DD</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Currency Format</label>
              <select
                value={form.currency_format}
                onChange={(e) => setForm({ ...form, currency_format: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="INR">₹ (Indian Rupee Symbol)</option>
                <option value="RS">Rs. (Text Prefix)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Starting Receipt Number</label>
              <input
                type="number"
                min={1}
                value={form.starting_receipt_number}
                onChange={(e) => setForm({ ...form, starting_receipt_number: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
              {numbering && (
                <p className="mt-1 text-[11px] text-slate-500">
                  Last issued: {numbering.lastIssuedNumber} · Next assigned: <strong>#{numbering.nextReceiptNumber}</strong>
                </p>
              )}
            </div>
            <div className="flex items-center gap-2 pt-5">
              <input
                id="auth-toggle"
                type="checkbox"
                checked={form.auth_enabled === 'true'}
                onChange={(e) => setForm({ ...form, auth_enabled: e.target.checked ? 'true' : 'false' })}
              />
              <label htmlFor="auth-toggle" className="text-xs font-semibold">
                Require Admin Password Login
              </label>
            </div>
          </div>

          {/* Logo & Background Uploads */}
          <div className="mt-5 grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 sm:grid-cols-2 dark:border-slate-800">
            <div>
              <label className="mb-1.5 block text-xs font-semibold">Custom Society Logo (Optional)</label>
              <div className="flex items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
                  <Upload className="h-3.5 w-3.5" /> Upload Logo
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => e.target.files?.[0] && handleAssetUpload('society_logo', e.target.files[0])}
                  />
                </label>
                {form.society_logo && (
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, society_logo: '' })}
                    className="inline-flex items-center gap-1 text-xs text-red-600 hover:underline"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Reset to Built-in Crest
                  </button>
                )}
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold">Custom Receipt Background (Optional)</label>
              <div className="flex items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
                  <Upload className="h-3.5 w-3.5" /> Upload Background
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => e.target.files?.[0] && handleAssetUpload('receipt_background', e.target.files[0])}
                  />
                </label>
                {form.receipt_background && (
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, receipt_background: '' })}
                    className="inline-flex items-center gap-1 text-xs text-red-600 hover:underline"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Clear Background
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="mt-5 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-pink-600 to-fuchsia-700 px-5 py-2.5 text-sm font-semibold text-white hover:from-pink-700 hover:to-fuchsia-800"
            >
              <Save className="h-4 w-4" /> {saving ? 'Saving...' : 'Save All Settings'}
            </button>
          </div>
        </div>

        {/* Email / SMTP Configuration */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <Mail className="h-4 w-4 text-pink-600" /> Email / SMTP Configuration
              </h2>
              <p className="text-xs text-slate-500">
                Configure your society email (e.g. Gmail + App Password) to send generated PDF receipts via Send All
              </p>
            </div>
            <button
              type="button"
              onClick={handleTestSmtp}
              disabled={testingSmtp}
              className="rounded-xl border border-slate-300 px-3.5 py-1.5 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              {testingSmtp ? 'Saving & Testing...' : 'Save & Test SMTP Connection'}
            </button>
          </div>

          <div className="mb-4 rounded-xl border border-pink-200 bg-pink-50/70 p-3 text-xs text-slate-700 dark:border-pink-900/40 dark:bg-pink-950/20 dark:text-slate-300">
            <strong>For Gmail:</strong> Keep Host <code className="font-mono">smtp.gmail.com</code> and Port{' '}
            <code className="font-mono">587</code>, enter your Gmail address below, and use a{' '}
            <strong>16-character Google App Password</strong> (Google Account → Security → 2-Step Verification → App passwords)
            instead of your regular Gmail password.
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold">SMTP Host</label>
              <input
                type="text"
                value={form.smtp_host || ''}
                onChange={(e) => setForm({ ...form, smtp_host: e.target.value })}
                placeholder="smtp.gmail.com"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">SMTP Port</label>
              <input
                type="number"
                value={form.smtp_port || '587'}
                onChange={(e) => setForm({ ...form, smtp_port: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div className="flex items-center gap-2 pt-5">
              <input
                id="smtp-secure"
                type="checkbox"
                checked={form.smtp_secure === 'true'}
                onChange={(e) => setForm({ ...form, smtp_secure: e.target.checked ? 'true' : 'false' })}
              />
              <label htmlFor="smtp-secure" className="text-xs font-semibold">
                Use SSL/TLS (Port 465)
              </label>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Sender Email / Username</label>
              <input
                type="email"
                value={form.smtp_user || ''}
                onChange={(e) => setForm({ ...form, smtp_user: e.target.value })}
                placeholder="society@gmail.com"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">
                SMTP Password / App Password {form.smtp_pass_configured ? '(Saved)' : ''}
              </label>
              <input
                type="password"
                value={form.smtp_pass || ''}
                onChange={(e) => setForm({ ...form, smtp_pass: e.target.value })}
                placeholder={form.smtp_pass_configured ? 'Leave blank to keep saved password' : 'Enter SMTP / App Password'}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Sender Display Name</label>
              <input
                type="text"
                value={form.smtp_from_name || ''}
                onChange={(e) => setForm({ ...form, smtp_from_name: e.target.value })}
                placeholder="Shantam Nirvanta Tower-C"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="mb-1 block text-xs font-semibold">Default Email Subject</label>
              <input
                type="text"
                value={form.email_subject_template || 'Management of the month'}
                onChange={(e) => setForm({ ...form, email_subject_template: e.target.value })}
                placeholder="Management of the month"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          <div className="mt-5 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-pink-600 to-fuchsia-700 px-5 py-2.5 text-sm font-semibold text-white hover:from-pink-700 hover:to-fuchsia-800"
            >
              <Save className="h-4 w-4" /> {saving ? 'Saving...' : 'Save All Settings'}
            </button>
          </div>
        </div>
      </form>

      {/* Administrator Accounts Management (Create, Update, Delete) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Shield className="h-4 w-4 text-pink-600" /> Administrator Accounts
            </h2>
            <p className="text-xs text-slate-500">
              Create new administrators, update roles/passwords, or remove administrator accounts
            </p>
          </div>
          <button
            type="button"
            onClick={openAddAdmin}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-pink-600 to-fuchsia-700 px-3.5 py-2 text-xs font-semibold text-white hover:from-pink-700 hover:to-fuchsia-800"
          >
            <UserPlus className="h-4 w-4" /> Create New Administrator
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 uppercase dark:border-slate-800">
                <th className="py-2 pr-3">Username</th>
                <th className="py-2 pr-3">Full Name</th>
                <th className="py-2 pr-3">Email</th>
                <th className="py-2 pr-3">Role</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {admins.map((a) => {
                const isSelf = currentAdminId === a.id;
                const isProtectedFounder = a.username.toLowerCase() === 'aditya';
                const currentIsFounder = admins.find((x) => x.id === currentAdminId)?.username.toLowerCase() === 'aditya';
                const canUpdate = !isProtectedFounder || currentIsFounder;
                const canDelete = !isSelf && !isProtectedFounder;
                return (
                  <tr key={a.id}>
                    <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white">
                      {a.username}
                      {isSelf && (
                        <span className="ml-1.5 rounded bg-pink-100 px-1.5 py-0.5 text-[10px] font-semibold text-pink-700 dark:bg-pink-950/60 dark:text-pink-300">
                          YOU
                        </span>
                      )}
                      {isProtectedFounder && (
                        <span className="ml-1.5 rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-semibold text-purple-700 dark:bg-purple-950/60 dark:text-purple-300">
                          PROTECTED
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3">{a.full_name || '—'}</td>
                    <td className="py-2.5 pr-3 text-slate-500">{a.email || '—'}</td>
                    <td className="py-2.5 pr-3">
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium dark:bg-slate-800">
                        {a.role === 'SUPER_ADMIN' ? 'Super Admin' : 'Admin'}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`rounded-full px-2 py-0.5 font-semibold ${
                          a.is_active
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {a.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={!canUpdate}
                          onClick={() => openEditAdmin(a)}
                          title={!canUpdate ? 'Only aditya can update this protected account' : 'Update Administrator'}
                          className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2 py-1 font-medium text-blue-700 hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-blue-950/50 dark:text-blue-300"
                        >
                          <Edit2 className="h-3 w-3" /> Update
                        </button>
                        <button
                          type="button"
                          disabled={!canDelete}
                          onClick={() => handleDeleteAdmin(a)}
                          title={
                            isProtectedFounder
                              ? 'Protected administrator "aditya" cannot be deleted'
                              : isSelf
                              ? 'Cannot delete currently signed-in admin'
                              : 'Delete Administrator'
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-red-50 px-2 py-1 font-medium text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-red-950/50 dark:text-red-300"
                        >
                          <Trash2 className="h-3 w-3" /> Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Password Change */}
      <form
        onSubmit={handlePasswordChange}
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
      >
        <h2 className="mb-4 flex items-center gap-2 text-base font-semibold">
          <KeyRound className="h-4 w-4 text-pink-600" /> Change My Password
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <input
            type="text"
            value={pwdForm.newUsername}
            onChange={(e) => setPwdForm({ ...pwdForm, newUsername: e.target.value })}
            placeholder="Admin username"
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
          />
          <input
            type="password"
            value={pwdForm.currentPassword}
            onChange={(e) => setPwdForm({ ...pwdForm, currentPassword: e.target.value })}
            placeholder="Current password"
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            required
          />
          <input
            type="password"
            value={pwdForm.newPassword}
            onChange={(e) => setPwdForm({ ...pwdForm, newPassword: e.target.value })}
            placeholder="New password"
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            required
          />
          <button
            type="submit"
            className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-pink-600"
          >
            Update Password
          </button>
        </div>
      </form>

      {/* Recent Audit Log */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-3 text-base font-semibold">System Audit History (Latest 30)</h2>
        <div className="max-h-72 space-y-2 overflow-y-auto text-xs">
          {audits.map((a) => (
            <div key={a.id} className="flex items-center justify-between rounded-xl border border-slate-100 px-3 py-2 dark:border-slate-800">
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
      </div>
      {/* Create / Update Administrator Modal */}
      {adminModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-lg font-bold">
                <Plus className="h-5 w-5 text-pink-600" />
                {adminModal.editing ? `Update Administrator "${adminModal.editing.username}"` : 'Create New Administrator'}
              </h3>
              <button
                type="button"
                onClick={() => setAdminModal({ open: false, editing: null })}
                className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveAdmin} className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold">Username *</label>
                  <input
                    type="text"
                    value={adminForm.username}
                    onChange={(e) => setAdminForm({ ...adminForm, username: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                    required
                    minLength={3}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">Role</label>
                  <select
                    value={adminForm.role}
                    onChange={(e) => setAdminForm({ ...adminForm, role: e.target.value as 'ADMIN' | 'SUPER_ADMIN' })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="ADMIN">Admin</option>
                    <option value="SUPER_ADMIN">Super Admin</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Full Name</label>
                <input
                  type="text"
                  value={adminForm.full_name}
                  onChange={(e) => setAdminForm({ ...adminForm, full_name: e.target.value })}
                  placeholder="e.g. Treasurer / Secretary"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Email</label>
                <input
                  type="email"
                  value={adminForm.email}
                  onChange={(e) => setAdminForm({ ...adminForm, email: e.target.value })}
                  placeholder="Optional"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">
                  {adminModal.editing ? 'New Password (leave blank to keep current)' : 'Password *'}
                </label>
                <input
                  type="password"
                  value={adminForm.password}
                  onChange={(e) => setAdminForm({ ...adminForm, password: e.target.value })}
                  required={!adminModal.editing}
                  minLength={adminModal.editing ? undefined : 4}
                  placeholder={adminModal.editing ? 'Optional new password' : 'Minimum 4 characters'}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={adminForm.is_active}
                  onChange={(e) => setAdminForm({ ...adminForm, is_active: e.target.checked })}
                />
                Active Account (can sign in)
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAdminModal({ open: false, editing: null })}
                  className="rounded-xl border border-slate-300 px-4 py-2 dark:border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingAdmin}
                  className="rounded-xl bg-pink-600 px-4 py-2 font-semibold text-white hover:bg-pink-700 disabled:opacity-50"
                >
                  {savingAdmin ? 'Saving...' : adminModal.editing ? 'Update Admin' : 'Create Admin'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
