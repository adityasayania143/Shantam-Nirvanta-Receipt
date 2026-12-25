import { useRef, useState, type DragEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  Loader2,
  Mail,
  Send,
  Sparkles,
  Upload,
  XCircle,
} from 'lucide-react';
import { apiFetch, downloadFileWithAuth, formatINR, MONTHS } from '../lib/api';
import type { AppSettings, ColumnMap, Receipt, ValidatedExcelRow } from '../types';

interface GenerateReceiptsPageProps {
  settings: AppSettings | null;
  initialImport?: {
    filename: string;
    headers: string[];
    columnMap: ColumnMap;
    rawRows: Record<string, string>[];
    rows: ValidatedExcelRow[];
    periodMonth: number;
    periodYear: number;
  } | null;
  onClearInitialImport?: () => void;
  onPreviewHtml: (html: string, title: string) => void;
  onPreviewReceipt: (id: number, title: string) => void;
  notify: (type: 'success' | 'error', msg: string) => void;
}

export function GenerateReceiptsPage({
  settings,
  initialImport,
  onClearInitialImport,
  onPreviewHtml,
  onPreviewReceipt,
  notify,
}: GenerateReceiptsPageProps) {
  const now = new Date();
  const [periodMonth, setPeriodMonth] = useState(initialImport?.periodMonth || now.getMonth() + 1);
  const [periodYear, setPeriodYear] = useState(initialImport?.periodYear || now.getFullYear());
  const [paymentDate, setPaymentDate] = useState(now.toISOString().slice(0, 10));
  const [paymentPurpose, setPaymentPurpose] = useState(settings?.default_payment_purpose || 'Maintenance');
  const [defaultPaymentMode, setDefaultPaymentMode] = useState(settings?.default_payment_mode || 'Online');

  const [filename, setFilename] = useState(initialImport?.filename || '');
  const [headers, setHeaders] = useState<string[]>(initialImport?.headers || []);
  const [columnMap, setColumnMap] = useState<ColumnMap>(
    initialImport?.columnMap || {
      flatNumber: '',
      ownerName: '',
      amount: '',
      paymentMode: '',
      transactionRef: '',
      email: '',
    }
  );
  const [rawRows, setRawRows] = useState<Record<string, string>[]>(initialImport?.rawRows || []);
  const [rows, setRows] = useState<ValidatedExcelRow[]>(initialImport?.rows || []);

  const [parsing, setParsing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [generatedResult, setGeneratedResult] = useState<{
    receipts: Receipt[];
    zipFilename: string;
    reportFilename: string;
    batchId: number;
  } | null>(null);

  const [emailSubject, setEmailSubject] = useState(
    settings?.email_subject_template || 'Management of the month'
  );
  const [sendingEmails, setSendingEmails] = useState(false);
  const [sendingSingleId, setSendingSingleId] = useState<number | null>(null);

  const activeRows = rows.filter((r) => !r.excluded);
  const validActive = activeRows.filter((r) => r.valid);
  const invalidActive = activeRows.filter((r) => !r.valid);
  const totalAmount = validActive.reduce((sum, r) => sum + Number(r.amount || 0), 0);

  const handleFileUpload = async (file: File) => {
    setParsing(true);
    setGeneratedResult(null);
    if (onClearInitialImport) onClearInitialImport();
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('periodMonth', String(periodMonth));
      fd.append('periodYear', String(periodYear));
      fd.append('paymentPurpose', paymentPurpose);
      fd.append('defaultPaymentMode', defaultPaymentMode);

      const res = await apiFetch<{
        filename: string;
        headers: string[];
        columnMap: ColumnMap;
        rawRows: Record<string, string>[];
        rows: ValidatedExcelRow[];
      }>('/api/excel/parse', { method: 'POST', body: fd });

      setFilename(res.filename);
      setHeaders(res.headers);
      setColumnMap(res.columnMap);
      setRawRows(res.rawRows);
      setRows(res.rows);
      notify('success', `Loaded ${res.rows.length} rows from ${res.filename}`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to parse Excel file');
    } finally {
      setParsing(false);
    }
  };

  const handleRevalidateFromRaw = async (newMap: ColumnMap, nextMonth = periodMonth, nextYear = periodYear, nextPurpose = paymentPurpose, nextMode = defaultPaymentMode) => {
    if (rawRows.length === 0) return;
    try {
      const res = await apiFetch<{ rows: ValidatedExcelRow[] }>('/api/excel/revalidate', {
        method: 'POST',
        body: JSON.stringify({
          rawRows,
          columnMap: newMap,
          periodMonth: nextMonth,
          periodYear: nextYear,
          paymentPurpose: nextPurpose,
          defaultPaymentMode: nextMode,
        }),
      });
      setRows(res.rows);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Re-validation failed');
    }
  };

  const handleRevalidateEdited = async (edited: ValidatedExcelRow[]) => {
    setRows(edited);
    try {
      const res = await apiFetch<{ rows: ValidatedExcelRow[] }>('/api/excel/revalidate', {
        method: 'POST',
        body: JSON.stringify({
          editedRows: edited,
          periodMonth,
          periodYear,
          paymentPurpose,
          defaultPaymentMode,
        }),
      });
      setRows(res.rows);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Validation failed');
    }
  };

  const updateRowField = (idx: number, patch: Partial<ValidatedExcelRow>) => {
    const next = rows.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    setRows(next);
  };

  const handlePreviewRow = async (row: ValidatedExcelRow) => {
    try {
      const res = await apiFetch<{ html: string }>('/api/receipts/preview-html', {
        method: 'POST',
        body: JSON.stringify({
          ownerName: row.ownerName,
          flatNumber: row.flatNumber,
          amount: row.amount,
          paymentDate,
          paymentPurpose,
          paymentMode: row.paymentMode || defaultPaymentMode,
          transactionRef: row.transactionRef,
          periodMonth,
          periodYear,
        }),
      });
      onPreviewHtml(res.html, `Receipt Preview – Flat ${row.flatNumber} (${row.ownerName})`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Preview failed');
    }
  };

  const handleGenerateAll = async () => {
    if (invalidActive.length > 0) {
      notify('error', `Please fix or exclude ${invalidActive.length} invalid row(s) before generating.`);
      return;
    }
    if (validActive.length === 0) {
      notify('error', 'No valid rows available to generate receipts.');
      return;
    }
    setGenerating(true);
    try {
      const res = await apiFetch<{
        batch: { id: number };
        receipts: Receipt[];
        zipFilename: string;
        reportFilename: string;
      }>('/api/receipts/generate-bulk', {
        method: 'POST',
        body: JSON.stringify({
          periodMonth,
          periodYear,
          paymentDate,
          paymentPurpose,
          defaultPaymentMode,
          rows,
        }),
      });

      setGeneratedResult({
        batchId: res.batch.id,
        receipts: res.receipts,
        zipFilename: res.zipFilename,
        reportFilename: res.reportFilename,
      });
      notify('success', `Generated ${res.receipts.length} PDF receipts successfully!`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Bulk generation failed');
    } finally {
      setGenerating(false);
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFileUpload(file);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Generate Monthly Receipts</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Select month &amp; date, upload Excel, validate rows, and generate individual A4 PDFs + ZIP
          </p>
        </div>
        <button
          onClick={() =>
            downloadFileWithAuth('/api/excel/template', 'Shantam_Nirvanta_Sample_Import.xlsx').catch((e) =>
              notify('error', e.message)
            )
          }
          className="inline-flex items-center gap-2 rounded-xl border border-pink-300 bg-pink-50 px-4 py-2 text-sm font-semibold text-pink-700 hover:bg-pink-100 dark:border-pink-800 dark:bg-pink-950/40 dark:text-pink-300"
        >
          <Download className="h-4 w-4" /> Download Sample Excel Template
        </button>
      </div>

      {/* Step 1, 2, 5, 6 Configuration Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-4 text-sm font-semibold tracking-wide text-pink-600 uppercase dark:text-pink-400">
          Step 1 &amp; 2 — Payment Period, Date &amp; Defaults
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">Payment Month</label>
            <select
              value={periodMonth}
              onChange={(e) => {
                const m = Number(e.target.value);
                setPeriodMonth(m);
                if (rawRows.length > 0) handleRevalidateFromRaw(columnMap, m, periodYear);
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            >
              {MONTHS.map((m, i) => (
                <option key={m} value={i + 1}>{m}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">Payment Year</label>
            <select
              value={periodYear}
              onChange={(e) => {
                const y = Number(e.target.value);
                setPeriodYear(y);
                if (rawRows.length > 0) handleRevalidateFromRaw(columnMap, periodMonth, y);
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            >
              {[2024, 2025, 2026, 2027, 2028].map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">Payment Date</label>
            <input
              type="date"
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">Payment Purpose</label>
            <input
              type="text"
              value={paymentPurpose}
              onChange={(e) => setPaymentPurpose(e.target.value)}
              onBlur={() => rawRows.length > 0 && handleRevalidateFromRaw(columnMap, periodMonth, periodYear, paymentPurpose)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">Default Payment Mode</label>
            <select
              value={defaultPaymentMode}
              onChange={(e) => {
                const mode = e.target.value;
                setDefaultPaymentMode(mode);
                if (rawRows.length > 0) handleRevalidateFromRaw(columnMap, periodMonth, periodYear, paymentPurpose, mode);
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="Online">Online</option>
              <option value="Cash">Cash</option>
              <option value="Cheque">Cheque</option>
            </select>
          </div>
        </div>
      </div>

      {/* Step 3: Excel Drag & Drop */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-3 text-sm font-semibold tracking-wide text-pink-600 uppercase dark:text-pink-400">
          Step 3 — Upload Monthly Excel File (.xlsx / .xls)
        </h2>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${
            dragging
              ? 'border-pink-500 bg-pink-50/70 dark:bg-pink-950/30'
              : 'border-slate-300 hover:border-pink-400 hover:bg-slate-50/80 dark:border-slate-700 dark:hover:bg-slate-800/40'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFileUpload(f);
              e.target.value = '';
            }}
          />
          {parsing ? (
            <Loader2 className="mb-2 h-10 w-10 animate-spin text-pink-600" />
          ) : (
            <Upload className="mb-2 h-10 w-10 text-pink-600" />
          )}
          <div className="text-sm font-semibold text-slate-900 dark:text-white">
            {filename ? `Uploaded: ${filename} (click or drop to replace)` : 'Drag & drop your Excel file here, or click to browse'}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Supports Flat Number, Owner Name, Amount Received, and optional Payment Mode &amp; Transaction Reference
          </p>
        </div>

        {/* Column Mapping */}
        {headers.length > 0 && (
          <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/50">
            <div className="mb-2.5 text-xs font-semibold tracking-wide text-slate-600 uppercase dark:text-slate-300">
              Column Header Mapping (Auto-Detected — Adjust if headings differ)
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
              {(
                [
                  ['flatNumber', 'Flat Number *'],
                  ['ownerName', 'Owner Name *'],
                  ['amount', 'Amount Received *'],
                  ['paymentMode', 'Payment Mode (Opt.)'],
                  ['transactionRef', 'Transaction Ref (Opt.)'],
                  ['email', 'Email ID (Opt.)'],
                ] as const
              ).map(([key, label]) => (
                <div key={key}>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">{label}</label>
                  <select
                    value={columnMap[key] || ''}
                    onChange={(e) => {
                      const nextMap = { ...columnMap, [key]: e.target.value };
                      setColumnMap(nextMap);
                      handleRevalidateFromRaw(nextMap);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                  >
                    <option value="">— Not Mapped —</option>
                    {headers.map((h) => (
                      <option key={h} value={h}>{h}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Step 4: Preview & Validate Table */}
      {rows.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-semibold tracking-wide text-pink-600 uppercase dark:text-pink-400">
                Step 4 — Preview &amp; Validation ({MONTHS[periodMonth - 1]} {periodYear})
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-3 text-xs">
                <span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium dark:bg-slate-800">
                  Total Rows: <strong>{rows.length}</strong>
                </span>
                <span className="rounded-full bg-emerald-100 px-2.5 py-1 font-medium text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                  Valid Ready: <strong>{validActive.length}</strong>
                </span>
                {invalidActive.length > 0 && (
                  <span className="rounded-full bg-red-100 px-2.5 py-1 font-medium text-red-700 dark:bg-red-950/60 dark:text-red-300">
                    Invalid / Duplicate: <strong>{invalidActive.length}</strong>
                  </span>
                )}
                <span className="rounded-full bg-pink-100 px-2.5 py-1 font-semibold text-pink-800 dark:bg-pink-950/60 dark:text-pink-300">
                  Total Collection: <strong>{formatINR(totalAmount)}</strong>
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => handleRevalidateEdited(rows)}
                className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                Re-Validate Edits
              </button>
              <button
                onClick={handleGenerateAll}
                disabled={generating || validActive.length === 0 || invalidActive.length > 0}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-pink-600 to-fuchsia-700 px-5 py-2.5 text-sm font-semibold text-white shadow-md hover:from-pink-700 hover:to-fuchsia-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                {generating ? `Generating ${validActive.length} PDFs...` : 'GENERATE ALL RECEIPTS'}
              </button>
            </div>
          </div>

          {invalidActive.length > 0 && (
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
              <XCircle className="h-4 w-4 shrink-0" />
              <span>
                {invalidActive.length} row(s) have validation errors or duplicates. Edit the cell values below and click{' '}
                <strong>Re-Validate Edits</strong>, or check <strong>Exclude</strong> to skip a row explicitly.
              </span>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase dark:border-slate-800">
                  <th className="py-2 pr-2">Exclude</th>
                  <th className="py-2 pr-2">Row</th>
                  <th className="py-2 pr-2">Flat No.</th>
                  <th className="py-2 pr-2">Owner Name</th>
                  <th className="py-2 pr-2">Amount (₹)</th>
                  <th className="py-2 pr-2">Mode</th>
                  <th className="py-2 pr-2">Transaction Ref</th>
                  <th className="py-2 pr-2">Email ID</th>
                  <th className="py-2 pr-2">Status &amp; Notes</th>
                  <th className="py-2 text-right">Preview</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((r, idx) => (
                  <tr
                    key={r.rowNumber + '-' + idx}
                    className={
                      r.excluded
                        ? 'bg-slate-100/70 opacity-50 dark:bg-slate-800/30'
                        : !r.valid
                        ? 'bg-red-50/70 dark:bg-red-950/20'
                        : r.warnings.length > 0
                        ? 'bg-amber-50/40 dark:bg-amber-950/10'
                        : ''
                    }
                  >
                    <td className="py-2 pr-2">
                      <input
                        type="checkbox"
                        checked={r.excluded}
                        onChange={(e) => {
                          const next = rows.map((row, i) => (i === idx ? { ...row, excluded: e.target.checked } : row));
                          handleRevalidateEdited(next);
                        }}
                      />
                    </td>
                    <td className="py-2 pr-2 text-slate-500">#{r.rowNumber}</td>
                    <td className="py-2 pr-2">
                      <input
                        type="text"
                        value={r.flatNumber}
                        onChange={(e) => updateRowField(idx, { flatNumber: e.target.value })}
                        className="w-20 rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                    </td>
                    <td className="py-2 pr-2">
                      <input
                        type="text"
                        value={r.ownerName}
                        onChange={(e) => updateRowField(idx, { ownerName: e.target.value })}
                        className="w-40 rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                    </td>
                    <td className="py-2 pr-2">
                      <input
                        type="text"
                        value={r.amount > 0 ? String(r.amount) : r.amountRaw}
                        onChange={(e) => updateRowField(idx, { amountRaw: e.target.value, amount: Number(e.target.value) || 0 })}
                        className="w-24 rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                    </td>
                    <td className="py-2 pr-2">
                      <select
                        value={['Cash', 'Cheque', 'Online'].includes(r.paymentMode) ? r.paymentMode : defaultPaymentMode}
                        onChange={(e) => updateRowField(idx, { paymentMode: e.target.value })}
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                      >
                        <option value="Online">Online</option>
                        <option value="Cash">Cash</option>
                        <option value="Cheque">Cheque</option>
                      </select>
                    </td>
                    <td className="py-2 pr-2">
                      <input
                        type="text"
                        value={r.transactionRef}
                        onChange={(e) => updateRowField(idx, { transactionRef: e.target.value })}
                        placeholder="Optional"
                        className="w-28 rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                    </td>
                    <td className="py-2 pr-2">
                      <input
                        type="email"
                        value={r.email || ''}
                        onChange={(e) => updateRowField(idx, { email: e.target.value })}
                        placeholder="Optional email"
                        className="w-36 rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                    </td>
                    <td className="py-2 pr-2">
                      {r.excluded ? (
                        <span className="text-slate-500">Excluded</span>
                      ) : !r.valid ? (
                        <div className="space-y-0.5 text-red-600 dark:text-red-400">
                          {r.errors.map((err, ei) => (
                            <div key={ei} className="flex items-center gap-1">
                              <XCircle className="h-3.5 w-3.5 shrink-0" /> {err}
                            </div>
                          ))}
                        </div>
                      ) : r.warnings.length > 0 ? (
                        <div className="space-y-0.5 text-amber-700 dark:text-amber-300">
                          {r.warnings.map((w, wi) => (
                            <div key={wi} className="flex items-center gap-1">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> {w}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Valid
                        </span>
                      )}
                    </td>
                    <td className="py-2 text-right">
                      <button
                        onClick={() => handlePreviewRow(r)}
                        disabled={!r.valid}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800"
                      >
                        <Eye className="h-3.5 w-3.5" /> Preview
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Step 9: Success Screen & Send All Emails */}
      {generatedResult && (() => {
        const sentCount = generatedResult.receipts.filter((r) => r.email_status === 'SENT').length;
        const failedCount = generatedResult.receipts.filter((r) => r.email_status === 'FAILED').length;
        const pendingCount = generatedResult.receipts.length - sentCount - failedCount;

        const updateGeneratedEmail = (receiptId: number, email: string) => {
          setGeneratedResult((prev) =>
            prev
              ? {
                  ...prev,
                  receipts: prev.receipts.map((r) => (r.id === receiptId ? { ...r, email_to: email } : r)),
                }
              : prev
          );
        };

        const applyEmailResults = (
          results: Array<{
            receiptId: number;
            emailTo: string;
            status: 'SENT' | 'FAILED';
            sentAt: string;
            error: string;
          }>
        ) => {
          const map = new Map(results.map((r) => [r.receiptId, r]));
          setGeneratedResult((prev) =>
            prev
              ? {
                  ...prev,
                  receipts: prev.receipts.map((rec) => {
                    const hit = map.get(rec.id);
                    if (!hit) return rec;
                    return {
                      ...rec,
                      email_to: hit.emailTo,
                      email_status: hit.status,
                      email_sent_at: hit.sentAt,
                      email_error: hit.error,
                    };
                  }),
                }
              : prev
          );
        };

        const handleSendAll = async (onlyUnsent = false) => {
          const targetReceipts = onlyUnsent
            ? generatedResult.receipts.filter((r) => r.email_status !== 'SENT')
            : generatedResult.receipts;
          if (targetReceipts.length === 0) {
            notify('success', 'All receipts have already been sent!');
            return;
          }
          setSendingEmails(true);
          try {
            const res = await apiFetch<{
              summary: { total: number; sent: number; failed: number };
              results: Array<{
                receiptId: number;
                emailTo: string;
                status: 'SENT' | 'FAILED';
                sentAt: string;
                error: string;
              }>;
            }>('/api/receipts/send-emails', {
              method: 'POST',
              body: JSON.stringify({
                subject: emailSubject,
                items: targetReceipts.map((r) => ({ receiptId: r.id, email: r.email_to || '' })),
              }),
            });
            applyEmailResults(res.results);
            if (res.summary.failed > 0) {
              notify(
                'error',
                `Sent ${res.summary.sent} email(s), ${res.summary.failed} failed/not sent. See status column below.`
              );
            } else {
              notify('success', `Successfully sent all ${res.summary.sent} receipt email(s)!`);
            }
          } catch (err) {
            notify('error', err instanceof Error ? err.message : 'Failed to send emails');
          } finally {
            setSendingEmails(false);
          }
        };

        const handleSendSingle = async (rec: Receipt) => {
          setSendingSingleId(rec.id);
          try {
            const res = await apiFetch<{
              receiptId: number;
              emailTo: string;
              status: 'SENT' | 'FAILED';
              sentAt: string;
              error: string;
            }>(`/api/receipts/${rec.id}/send-email`, {
              method: 'POST',
              body: JSON.stringify({ email: rec.email_to || '', subject: emailSubject }),
            });
            applyEmailResults([res]);
            if (res.status === 'SENT') {
              notify('success', `Sent Receipt #${rec.receipt_number} to ${res.emailTo}`);
            } else {
              notify('error', `Receipt #${rec.receipt_number} not sent: ${res.error}`);
            }
          } catch (err) {
            notify('error', err instanceof Error ? err.message : 'Failed to send email');
          } finally {
            setSendingSingleId(null);
          }
        };

        return (
          <div className="space-y-5 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-6 shadow-xs dark:border-emerald-900/50 dark:bg-emerald-950/20">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-7 w-7 text-emerald-600" />
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    {generatedResult.receipts.length} Payment Receipts Generated!
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Sequential receipt numbers assigned and saved permanently in the database.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() =>
                    downloadFileWithAuth(
                      `/api/receipts/download-zip?batchId=${generatedResult.batchId}`,
                      generatedResult.zipFilename
                    ).catch((e) => notify('error', e.message))
                  }
                  className="inline-flex items-center gap-2 rounded-xl bg-pink-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-pink-700"
                >
                  <Archive className="h-4 w-4" /> Download All ({generatedResult.zipFilename})
                </button>
                <button
                  onClick={() =>
                    downloadFileWithAuth(
                      `/api/receipts/download-monthly-report?month=${periodMonth}&year=${periodYear}`,
                      generatedResult.reportFilename
                    ).catch((e) => notify('error', e.message))
                  }
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <FileSpreadsheet className="h-4 w-4" /> {generatedResult.reportFilename}
                </button>
              </div>
            </div>

            {/* Email Dispatch Section */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              {(!settings?.smtp_user || !settings?.smtp_pass_configured) && (
                <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>
                    Sender email is not configured yet. Open <strong>Settings → Email / SMTP Configuration</strong>, enter
                    your Gmail address and 16-character Google App Password, and click <strong>Save &amp; Test SMTP Connection</strong>.
                  </span>
                </div>
              )}
              <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                <div className="flex-1">
                  <div className="mb-1 flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                    <Mail className="h-4 w-4 text-pink-600" />
                    Send Receipts by Email
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                      {sentCount} Sent
                    </span>
                    {failedCount > 0 && (
                      <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700 dark:bg-red-950/60 dark:text-red-300">
                        {failedCount} Not Sent / Failed
                      </span>
                    )}
                    {pendingCount > 0 && (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {pendingCount} Pending
                      </span>
                    )}
                  </div>
                  <div className="mt-2 max-w-md">
                    <label className="mb-1 block text-xs font-semibold text-slate-500">Email Subject</label>
                    <input
                      type="text"
                      value={emailSubject}
                      onChange={(e) => setEmailSubject(e.target.value)}
                      placeholder="Management of the month"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {failedCount > 0 && (
                    <button
                      onClick={() => handleSendAll(true)}
                      disabled={sendingEmails}
                      className="inline-flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                    >
                      <Send className="h-4 w-4" /> Retry Unsent ({failedCount + pendingCount})
                    </button>
                  )}
                  <button
                    onClick={() => handleSendAll(false)}
                    disabled={sendingEmails}
                    className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-pink-600 to-fuchsia-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:from-pink-700 hover:to-fuchsia-800 disabled:opacity-50"
                  >
                    {sendingEmails ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    {sendingEmails ? 'Sending All Emails...' : 'Send All'}
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 uppercase dark:border-slate-800">
                      <th className="py-2 pr-3">Receipt #</th>
                      <th className="py-2 pr-3">Flat &amp; Owner</th>
                      <th className="py-2 pr-3">Amount</th>
                      <th className="py-2 pr-3">Recipient Email ID</th>
                      <th className="py-2 pr-3">Email Status</th>
                      <th className="py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {generatedResult.receipts.map((rec) => {
                      const status = rec.email_status || 'PENDING';
                      return (
                        <tr key={rec.id}>
                          <td className="py-2 pr-3 font-bold text-pink-600">#{rec.receipt_number}</td>
                          <td className="py-2 pr-3">
                            <div className="font-semibold">Flat {rec.flat_number}</div>
                            <div className="text-slate-500">{rec.owner_name}</div>
                          </td>
                          <td className="py-2 pr-3 font-semibold">{formatINR(rec.amount)}</td>
                          <td className="py-2 pr-3">
                            <input
                              type="email"
                              value={rec.email_to || ''}
                              onChange={(e) => updateGeneratedEmail(rec.id, e.target.value)}
                              placeholder="Enter owner email..."
                              className="w-52 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                            />
                          </td>
                          <td className="py-2 pr-3">
                            {status === 'SENT' ? (
                              <div>
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                                  <CheckCircle2 className="h-3 w-3" /> Sent
                                </span>
                                {rec.email_sent_at && (
                                  <div className="mt-0.5 text-[10px] text-slate-400">
                                    {new Date(rec.email_sent_at).toLocaleTimeString()}
                                  </div>
                                )}
                              </div>
                            ) : status === 'FAILED' ? (
                              <div>
                                <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 font-semibold text-red-700 dark:bg-red-950/60 dark:text-red-300">
                                  <XCircle className="h-3 w-3" /> Not Sent
                                </span>
                                {rec.email_error && (
                                  <div className="mt-0.5 max-w-xs text-[11px] text-red-600 dark:text-red-400">
                                    {rec.email_error}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                Pending
                              </span>
                            )}
                          </td>
                          <td className="py-2 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                onClick={() => handleSendSingle(rec)}
                                disabled={sendingEmails || sendingSingleId === rec.id}
                                className="inline-flex items-center gap-1 rounded-lg bg-pink-50 px-2.5 py-1 font-semibold text-pink-700 hover:bg-pink-100 disabled:opacity-50 dark:bg-pink-950/40 dark:text-pink-300"
                                title={status === 'SENT' ? 'Resend Email' : 'Send Email'}
                              >
                                <Send className="h-3 w-3" />
                                {sendingSingleId === rec.id ? '...' : status === 'SENT' ? 'Resend' : 'Send'}
                              </button>
                              <button
                                onClick={() => onPreviewReceipt(rec.id, `Receipt #${rec.receipt_number}`)}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                                title="View"
                              >
                                <Eye className="h-4 w-4" />
                              </button>
                              <button
                                onClick={() =>
                                  downloadFileWithAuth(`/api/receipts/${rec.id}/download`, rec.pdf_filename).catch((e) =>
                                    notify('error', e.message)
                                  )
                                }
                                className="rounded-lg p-1.5 text-pink-600 hover:bg-pink-50 dark:hover:bg-pink-950/40"
                                title="Download PDF"
                              >
                                <Download className="h-4 w-4" />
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
          </div>
        );
      })()}
    </div>
  );
}
