import { useEffect, useState } from 'react';
import {
  BarChart3,
  Building2,
  DatabaseBackup,
  FileSpreadsheet,
  FolderLock,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  MonitorDown,
  Moon,
  Receipt as ReceiptIcon,
  Settings as SettingsIcon,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch, downloadFileWithAuth, setStoredToken } from './lib/api';
import type { AppSettings, ColumnMap, ValidatedExcelRow } from './types';
import { ReceiptPreviewModal } from './components/ReceiptPreviewModal';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { GenerateReceiptsPage } from './pages/GenerateReceiptsPage';
import { ReceiptHistoryPage } from './pages/ReceiptHistoryPage';
import { FlatManagementPage } from './pages/FlatManagementPage';
import { MonthlyReportsPage } from './pages/MonthlyReportsPage';
import { ExcelImportPage } from './pages/ExcelImportPage';
import { SettingsPage } from './pages/SettingsPage';
import { BackupRestorePage } from './pages/BackupRestorePage';
import { BuilderDocumentsPage } from './pages/BuilderDocumentsPage';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'generate', label: 'Generate Receipts', icon: ReceiptIcon },
  { id: 'history', label: 'Receipt History', icon: History },
  { id: 'flats', label: 'Flat Management', icon: Building2 },
  { id: 'reports', label: 'Monthly Reports', icon: BarChart3 },
  { id: 'excel', label: 'Excel Import', icon: FileSpreadsheet },
  { id: 'documents', label: 'Builder Documents', icon: FolderLock },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
  { id: 'backup', label: 'Backup & Restore', icon: DatabaseBackup },
] as const;

export function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [authEnabled, setAuthEnabled] = useState(true);
  const [username, setUsername] = useState('admin');

  const [page, setPage] = useState<string>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [dark, setDark] = useState(() => localStorage.getItem('shantam_theme') === 'dark');
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [creatingShortcut, setCreatingShortcut] = useState(false);
  const [welcomePopupOpen, setWelcomePopupOpen] = useState(false);

  const [toast, setToast] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);
  const [previewModal, setPreviewModal] = useState<{
    open: boolean;
    title: string;
    html: string;
    receiptId?: number;
    onPrinted?: () => void;
  }>({ open: false, title: '', html: '' });

  const [stagedImport, setStagedImport] = useState<{
    filename: string;
    headers: string[];
    columnMap: ColumnMap;
    rawRows: Record<string, string>[];
    rows: ValidatedExcelRow[];
    periodMonth: number;
    periodYear: number;
  } | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('shantam_theme', dark ? 'dark' : 'light');
  }, [dark]);

  const notify = (type: 'success' | 'error', msg: string) => {
    setToast({ type, msg });
    setTimeout(() => setToast((curr) => (curr?.msg === msg ? null : curr)), 4500);
  };

  const checkAuthAndLoad = async () => {
    try {
      const status = await apiFetch<{ authEnabled: boolean; authenticated: boolean; username: string | null }>('/api/auth/status');
      setAuthEnabled(status.authEnabled);
      setAuthenticated(status.authenticated);
      if (status.username) setUsername(status.username);
      if (status.authenticated) {
        const sRes = await apiFetch<{ settings: AppSettings }>('/api/settings');
        setSettings(sRes.settings);
      }
    } catch {
      setAuthenticated(false);
    } finally {
      setAuthChecked(true);
    }
  };

  useEffect(() => {
    checkAuthAndLoad();
    const handler = () => setAuthenticated(false);
    window.addEventListener('shantam:unauthorized', handler);
    return () => window.removeEventListener('shantam:unauthorized', handler);
  }, []);

  const handleOpenReceiptPreview = async (id: number, title: string, onPrinted?: () => void) => {
    try {
      const res = await apiFetch<{ html: string }>(`/api/receipts/${id}/preview`);
      setPreviewModal({ open: true, title, html: res.html, receiptId: id, onPrinted });
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Preview failed');
    }
  };

  const handleOpenHtmlPreview = (html: string, title: string) => {
    setPreviewModal({ open: true, title, html });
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

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        Loading Shantam Nirvanta Receipt System...
      </div>
    );
  }

  if (authEnabled && !authenticated) {
    return (
      <LoginPage
        onLoginSuccess={(u) => {
          setUsername(u);
          setAuthenticated(true);
          setWelcomePopupOpen(true);
          checkAuthAndLoad();
        }}
      />
    );
  }

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform lg:static lg:translate-x-0 dark:border-slate-800 dark:bg-slate-900 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-pink-600 to-fuchsia-700 text-white shadow-sm">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-white">Shantam Nirvanta</div>
              <div className="text-[11px] font-semibold text-pink-600 dark:text-pink-400">
                {settings?.tower_name || 'Tower-C'} Receipts
              </div>
            </div>
          </div>
          <button
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-lg p-1 text-slate-500 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = page === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setPage(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition-colors ${
                  active
                    ? 'bg-gradient-to-r from-pink-600 to-fuchsia-700 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-pink-50 hover:text-pink-700 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="space-y-2 border-t border-slate-200 p-3 dark:border-slate-800">
          <button
            onClick={handleCreateShortcut}
            disabled={creatingShortcut}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-pink-300 bg-pink-50 px-3 py-2 text-xs font-semibold text-pink-700 hover:bg-pink-100 disabled:opacity-50 dark:border-pink-800 dark:bg-pink-950/40 dark:text-pink-300 dark:hover:bg-pink-950/60"
          >
            <MonitorDown className="h-3.5 w-3.5" />
            {creatingShortcut ? 'Creating Shortcut...' : 'Create Desktop Shortcut'}
          </button>
          <div className="flex items-center justify-between px-2 text-xs text-slate-500">
            <span>Signed in: <strong>{username}</strong></span>
            <button
              onClick={() => setDark((d) => !d)}
              className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
              title="Toggle theme"
            >
              {dark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
          {authEnabled && (
            <button
              onClick={() => {
                setStoredToken(null);
                setAuthenticated(false);
              }}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign Out
            </button>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 lg:hidden dark:border-slate-800 dark:bg-slate-900">
          <button
            onClick={() => setMobileMenuOpen(true)}
            className="rounded-lg p-1.5 text-slate-700 dark:text-slate-200"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-sm font-bold text-pink-600">Shantam Nirvanta – Tower C</span>
          <button
            onClick={() => setPage('generate')}
            className="rounded-lg bg-pink-600 px-2.5 py-1 text-xs font-semibold text-white"
          >
            <Upload className="inline h-3.5 w-3.5" /> Upload
          </button>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">
          {page === 'dashboard' && (
            <DashboardPage
              onNavigate={setPage}
              onPreviewReceipt={handleOpenReceiptPreview}
              notify={notify}
            />
          )}
          {page === 'generate' && (
            <GenerateReceiptsPage
              settings={settings}
              initialImport={stagedImport}
              onClearInitialImport={() => setStagedImport(null)}
              onPreviewHtml={handleOpenHtmlPreview}
              onPreviewReceipt={handleOpenReceiptPreview}
              notify={notify}
            />
          )}
          {page === 'history' && (
            <ReceiptHistoryPage
              onPreviewReceipt={handleOpenReceiptPreview}
              notify={notify}
            />
          )}
          {page === 'flats' && (
            <FlatManagementPage
              onPreviewReceipt={handleOpenReceiptPreview}
              notify={notify}
            />
          )}
          {page === 'reports' && <MonthlyReportsPage notify={notify} />}
          {page === 'excel' && (
            <ExcelImportPage
              onSendToGenerate={(payload) => {
                setStagedImport(payload);
                setPage('generate');
              }}
              notify={notify}
            />
          )}
          {page === 'documents' && <BuilderDocumentsPage notify={notify} />}
          {page === 'settings' && (
            <SettingsPage
              onSettingsUpdated={setSettings}
              onPreviewHtml={handleOpenHtmlPreview}
              notify={notify}
            />
          )}
          {page === 'backup' && <BackupRestorePage notify={notify} />}
        </main>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed right-5 bottom-5 z-50 max-w-sm rounded-xl px-4 py-3 text-sm font-medium text-white shadow-lg ${
            toast.type === 'success' ? 'bg-emerald-600' : 'bg-red-600'
          }`}
        >
          {toast.msg}
        </div>
      )}

      {/* Receipt Preview Modal */}
      <ReceiptPreviewModal
        open={previewModal.open}
        title={previewModal.title}
        html={previewModal.html}
        onClose={() => setPreviewModal({ open: false, title: '', html: '' })}
        onDownloadPdf={
          previewModal.receiptId
            ? () =>
                downloadFileWithAuth(
                  `/api/receipts/${previewModal.receiptId}/download`,
                  `Receipt_${previewModal.receiptId}.pdf`
                ).catch((e) => notify('error', e.message))
            : undefined
        }
        onPrint={previewModal.onPrinted}
      />

      {/* Post-Login Welcome Popup */}
      {welcomePopupOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-pink-200 bg-white text-center shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="bg-gradient-to-r from-pink-600 to-fuchsia-700 px-6 py-5 text-white">
              <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-white/20">
                <Building2 className="h-6 w-6 text-white" />
              </div>
              <h2 className="text-xl font-extrabold tracking-tight">
                Welcome to Shantam Nirvanta
              </h2>
              <div className="mt-1 inline-block rounded-full bg-white/20 px-4 py-0.5 text-sm font-bold">
                Tower-C
              </div>
            </div>
            <div className="space-y-4 p-6">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Signed in as <strong className="text-slate-900 dark:text-white">{username}</strong>
              </p>
              <div className="rounded-xl border border-pink-200 bg-pink-50/70 px-4 py-3 dark:border-pink-900/40 dark:bg-pink-950/20">
                <p className="text-base font-extrabold text-pink-700 dark:text-pink-300">
                  This is developed by Mr. Aditya Sayania
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWelcomePopupOpen(false)}
                className="w-full rounded-xl bg-gradient-to-r from-pink-600 to-fuchsia-700 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:from-pink-700 hover:to-fuchsia-800"
              >
                Continue to Dashboard
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
