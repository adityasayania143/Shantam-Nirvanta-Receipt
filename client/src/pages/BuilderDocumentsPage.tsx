import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';
import {
  Download,
  Edit2,
  Eye,
  FileText,
  FolderOpen,
  KeyRound,
  Loader2,
  Lock,
  Search,
  Shield,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch, downloadFileWithAuth, getStoredToken } from '../lib/api';
import type { BuilderDocument } from '../types';

const DOC_CATEGORIES = [
  'General',
  'RERA & Registration',
  'Building Plans',
  'NOC & Approvals',
  'Legal & Society',
  'Maintenance Contracts',
  'Other',
];

interface BuilderDocumentsPageProps {
  notify: (type: 'success' | 'error', msg: string) => void;
}

export function BuilderDocumentsPage({ notify }: BuilderDocumentsPageProps) {
  const [docsToken, setDocsToken] = useState<string>('');
  const [unlockedBy, setUnlockedBy] = useState<string>('');
  const [unlockUsername, setUnlockUsername] = useState('');
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const [unlocking, setUnlocking] = useState(false);

  const [documents, setDocuments] = useState<BuilderDocument[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);

  const [q, setQ] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [uploadCategory, setUploadCategory] = useState('General');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [renameTarget, setRenameTarget] = useState<BuilderDocument | null>(null);
  const [renameTitle, setRenameTitle] = useState('');
  const [renameCategory, setRenameCategory] = useState('General');

  const [viewer, setViewer] = useState<{
    open: boolean;
    doc: BuilderDocument | null;
    blobUrl: string;
  }>({ open: false, doc: null, blobUrl: '' });

  const docsHeaders = (): Record<string, string> => ({ 'X-Docs-Token': docsToken });

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault();
    setUnlockError('');
    setUnlocking(true);
    try {
      const res = await apiFetch<{ docsToken: string; username: string }>('/api/documents/unlock', {
        method: 'POST',
        body: JSON.stringify({ username: unlockUsername, password: unlockPassword }),
      });
      setDocsToken(res.docsToken);
      setUnlockedBy(res.username);
      setUnlockPassword('');
      notify('success', `Builder Documents unlocked by ${res.username}`);
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setUnlocking(false);
    }
  };

  const handleLock = () => {
    setDocsToken('');
    setUnlockedBy('');
    setDocuments([]);
    if (viewer.blobUrl) URL.revokeObjectURL(viewer.blobUrl);
    setViewer({ open: false, doc: null, blobUrl: '' });
  };

  const load = async () => {
    if (!docsToken) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (q.trim()) qs.set('q', q.trim());
      if (categoryFilter) qs.set('category', categoryFilter);
      const res = await apiFetch<{ documents: BuilderDocument[] }>(`/api/documents?${qs}`, {
        headers: docsHeaders(),
      });
      setDocuments(res.documents);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load builder documents';
      if (msg.toLowerCase().includes('verification')) {
        handleLock();
      }
      notify('error', msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (docsToken) load();
  }, [docsToken, categoryFilter]);

  const handleUploadFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('category', uploadCategory);
      for (const f of files) {
        fd.append('files', f);
      }
      const res = await apiFetch<{ documents: BuilderDocument[] }>('/api/documents/upload', {
        method: 'POST',
        headers: docsHeaders(),
        body: fd,
      });
      notify('success', `Uploaded ${res.documents.length} builder document(s)`);
      load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleView = async (doc: BuilderDocument) => {
    try {
      const token = getStoredToken();
      const headers: Record<string, string> = { ...docsHeaders() };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`/api/documents/${doc.id}/view`, { headers });
      if (!res.ok) {
        if (res.status === 403) handleLock();
        throw new Error(`Failed to open document (${res.status})`);
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      setViewer({ open: true, doc, blobUrl });
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to view document');
    }
  };

  const closeViewer = () => {
    if (viewer.blobUrl) URL.revokeObjectURL(viewer.blobUrl);
    setViewer({ open: false, doc: null, blobUrl: '' });
  };

  const openRename = (doc: BuilderDocument) => {
    setRenameTarget(doc);
    setRenameTitle(doc.title);
    setRenameCategory(doc.category || 'General');
  };

  const submitRename = async (e: FormEvent) => {
    e.preventDefault();
    if (!renameTarget) return;
    try {
      await apiFetch(`/api/documents/${renameTarget.id}/rename`, {
        method: 'PUT',
        headers: docsHeaders(),
        body: JSON.stringify({ title: renameTitle, category: renameCategory }),
      });
      notify('success', `Renamed document to "${renameTitle}"`);
      setRenameTarget(null);
      load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Rename failed');
    }
  };

  const handleDelete = async (doc: BuilderDocument) => {
    if (!window.confirm(`Permanently delete builder document "${doc.title}"?`)) return;
    try {
      await apiFetch(`/api/documents/${doc.id}`, {
        method: 'DELETE',
        headers: docsHeaders(),
      });
      notify('success', `Deleted "${doc.title}"`);
      load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const formatBytes = (b: number) => {
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) {
      handleUploadFiles(e.dataTransfer.files);
    }
  };

  // Admin User ID + Password Gate before accessing Builder Documents
  if (!docsToken) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-pink-200 bg-white p-7 shadow-lg dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-5 flex flex-col items-center text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-pink-600 to-fuchsia-700 text-white shadow-sm">
              <Lock className="h-6 w-6" />
            </div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">Builder Documents Vault</h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Admin verification required. Enter your Administrator User ID and Password to access builder documents.
            </p>
          </div>

          <form onSubmit={handleUnlock} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Admin User ID
              </label>
              <input
                type="text"
                value={unlockUsername}
                onChange={(e) => setUnlockUsername(e.target.value)}
                placeholder="Enter admin username"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-pink-500 focus:ring-2 focus:ring-pink-500/20 dark:border-slate-700 dark:bg-slate-800"
                required
                autoFocus
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Password
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute top-3 left-3.5 h-4 w-4 text-slate-400" />
                <input
                  type="password"
                  value={unlockPassword}
                  onChange={(e) => setUnlockPassword(e.target.value)}
                  placeholder="Enter admin password"
                  className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3.5 pl-10 text-sm outline-none focus:border-pink-500 focus:ring-2 focus:ring-pink-500/20 dark:border-slate-700 dark:bg-slate-800"
                  required
                />
              </div>
            </div>

            {unlockError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                {unlockError}
              </div>
            )}

            <button
              type="submit"
              disabled={unlocking}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-pink-600 to-fuchsia-700 px-4 py-2.5 text-sm font-semibold text-white hover:from-pink-700 hover:to-fuchsia-800 disabled:opacity-60"
            >
              <Unlock className="h-4 w-4" />
              {unlocking ? 'Verifying...' : 'Unlock Builder Documents'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Builder Documents</h1>
            <span className="inline-flex items-center gap-1 rounded-full bg-pink-100 px-2.5 py-0.5 text-xs font-semibold text-pink-700 dark:bg-pink-950/60 dark:text-pink-300">
              <Shield className="h-3 w-3" /> Verified: {unlockedBy}
            </span>
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Securely upload, view, rename, download, and manage all society documents provided by the builder
          </p>
        </div>
        <button
          onClick={handleLock}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
        >
          <Lock className="h-4 w-4 text-pink-600" /> Lock Vault
        </button>
      </div>

      {/* Upload Box */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-semibold text-slate-900 dark:text-white">Upload Builder Documents</div>
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-slate-500">Category:</label>
            <select
              value={uploadCategory}
              onChange={(e) => setUploadCategory(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              {DOC_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          onClick={() => fileRef.current?.click()}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-7 text-center transition-colors ${
            dragging
              ? 'border-pink-500 bg-pink-50/70 dark:bg-pink-950/30'
              : 'border-slate-300 hover:border-pink-400 hover:bg-slate-50/80 dark:border-slate-700 dark:hover:bg-slate-800/40'
          }`}
        >
          <input
            ref={fileRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) handleUploadFiles(e.target.files);
              e.target.value = '';
            }}
          />
          {uploading ? (
            <Loader2 className="mb-2 h-9 w-9 animate-spin text-pink-600" />
          ) : (
            <Upload className="mb-2 h-9 w-9 text-pink-600" />
          )}
          <div className="text-sm font-semibold text-slate-900 dark:text-white">
            {uploading ? 'Uploading documents...' : 'Drag & drop one or multiple builder files here, or click to select'}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Supports PDF, images, Word, Excel, ZIP, and any builder documents (up to 50 MB per file)
          </p>
        </div>
      </div>

      {/* Filter & Search */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            placeholder="Search documents by name, original filename, or category..."
            className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm outline-none focus:border-pink-500 dark:border-slate-700 dark:bg-slate-800"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
        >
          <option value="">All Categories</option>
          {DOC_CATEGORIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <button
          onClick={load}
          className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white dark:bg-pink-600"
        >
          Search
        </button>
      </div>

      {/* Documents List */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-3 flex items-center gap-2 text-base font-semibold">
          <FolderOpen className="h-4 w-4 text-pink-600" /> Stored Documents ({documents.length})
        </h2>

        {loading ? (
          <div className="py-10 text-center text-sm text-slate-500">Loading documents...</div>
        ) : documents.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500">
            No builder documents uploaded yet. Drag and drop files above to store them permanently.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 uppercase dark:border-slate-800">
                  <th className="py-2.5 pr-3">Document Name</th>
                  <th className="py-2.5 pr-3">Category</th>
                  <th className="py-2.5 pr-3">Size</th>
                  <th className="py-2.5 pr-3">Uploaded By</th>
                  <th className="py-2.5 pr-3">Date</th>
                  <th className="py-2.5 text-right">Actions (View / Rename / Delete)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {documents.map((doc) => (
                  <tr key={doc.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                        <FileText className="h-4 w-4 shrink-0 text-pink-600" />
                        <span>{doc.title}</span>
                      </div>
                      <div className="pl-6 text-xs text-slate-400">{doc.original_filename}</div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium dark:bg-slate-800">
                        {doc.category}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-xs">{formatBytes(doc.file_size)}</td>
                    <td className="py-2.5 pr-3 text-xs text-slate-500">{doc.uploaded_by}</td>
                    <td className="py-2.5 pr-3 text-xs text-slate-500">
                      {new Date(doc.updated_at).toLocaleDateString()}
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() => handleView(doc)}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                          title="View Document"
                        >
                          <Eye className="h-3.5 w-3.5" /> View
                        </button>
                        <button
                          onClick={() =>
                            downloadFileWithAuth(
                              `/api/documents/${doc.id}/download`,
                              doc.original_filename,
                              docsHeaders()
                            ).catch((e) => notify('error', e.message))
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-pink-50 px-2.5 py-1 text-xs font-medium text-pink-700 hover:bg-pink-100 dark:bg-pink-950/40 dark:text-pink-300"
                          title="Download Document"
                        >
                          <Download className="h-3.5 w-3.5" /> Download
                        </button>
                        <button
                          onClick={() => openRename(doc)}
                          className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100 dark:bg-blue-950/40 dark:text-blue-300"
                          title="Rename Document"
                        >
                          <Edit2 className="h-3.5 w-3.5" /> Rename
                        </button>
                        <button
                          onClick={() => handleDelete(doc)}
                          className="inline-flex items-center gap-1 rounded-lg bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-300"
                          title="Delete Document"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Delete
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

      {/* Rename Modal */}
      {renameTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold">Rename Document</h3>
              <button onClick={() => setRenameTarget(null)} className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={submitRename} className="space-y-3 text-sm">
              <div>
                <label className="mb-1 block text-xs font-semibold">Document Name *</label>
                <input
                  type="text"
                  value={renameTitle}
                  onChange={(e) => setRenameTitle(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Category</label>
                <select
                  value={renameCategory}
                  onChange={(e) => setRenameCategory(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                >
                  {DOC_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setRenameTarget(null)} className="rounded-xl border border-slate-300 px-4 py-2 dark:border-slate-700">
                  Cancel
                </button>
                <button type="submit" className="rounded-xl bg-pink-600 px-4 py-2 font-semibold text-white hover:bg-pink-700">
                  Save Name
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* In-App Document Viewer Modal */}
      {viewer.open && viewer.doc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="truncate text-base font-bold">{viewer.doc.title}</h3>
                <div className="text-xs text-slate-500">{viewer.doc.original_filename}</div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() =>
                    downloadFileWithAuth(
                      `/api/documents/${viewer.doc!.id}/download`,
                      viewer.doc!.original_filename,
                      docsHeaders()
                    ).catch((e) => notify('error', e.message))
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-pink-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-pink-700"
                >
                  <Download className="h-3.5 w-3.5" /> Download
                </button>
                <button onClick={closeViewer} className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800">
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-slate-100 p-4 dark:bg-slate-950">
              {viewer.doc.mime_type.startsWith('image/') ? (
                <div className="flex h-full items-center justify-center">
                  <img src={viewer.blobUrl} alt={viewer.doc.title} className="max-h-full max-w-full rounded-lg object-contain shadow" />
                </div>
              ) : viewer.doc.mime_type === 'application/pdf' || viewer.doc.mime_type.startsWith('text/') ? (
                <iframe src={viewer.blobUrl} title={viewer.doc.title} className="h-full w-full rounded-lg bg-white" />
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                  <FileText className="h-12 w-12 text-pink-600" />
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Browser inline preview is unavailable for <code className="font-mono">{viewer.doc.mime_type}</code>.
                  </p>
                  <button
                    onClick={() =>
                      downloadFileWithAuth(
                        `/api/documents/${viewer.doc!.id}/download`,
                        viewer.doc!.original_filename,
                        docsHeaders()
                      ).catch((e) => notify('error', e.message))
                    }
                    className="inline-flex items-center gap-2 rounded-xl bg-pink-600 px-4 py-2 text-sm font-semibold text-white hover:bg-pink-700"
                  >
                    <Download className="h-4 w-4" /> Download to Open
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
