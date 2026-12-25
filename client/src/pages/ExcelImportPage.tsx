import { useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, Download, FileSpreadsheet, Upload, XCircle } from 'lucide-react';
import { apiFetch, downloadFileWithAuth, formatINR, MONTHS } from '../lib/api';
import type { ColumnMap, ValidatedExcelRow } from '../types';

interface ExcelImportPageProps {
  onSendToGenerate: (payload: {
    filename: string;
    headers: string[];
    columnMap: ColumnMap;
    rawRows: Record<string, string>[];
    rows: ValidatedExcelRow[];
    periodMonth: number;
    periodYear: number;
  }) => void;
  notify: (type: 'success' | 'error', msg: string) => void;
}

export function ExcelImportPage({ onSendToGenerate, notify }: ExcelImportPageProps) {
  const now = new Date();
  const [periodMonth, setPeriodMonth] = useState(now.getMonth() + 1);
  const [periodYear, setPeriodYear] = useState(now.getFullYear());
  const [parsed, setParsed] = useState<{
    filename: string;
    headers: string[];
    columnMap: ColumnMap;
    rawRows: Record<string, string>[];
    rows: ValidatedExcelRow[];
    summary: { totalRows: number; validCount: number; invalidCount: number; totalAmount: number };
  } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleFile = async (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('periodMonth', String(periodMonth));
    fd.append('periodYear', String(periodYear));
    try {
      const res = await apiFetch<NonNullable<typeof parsed>>('/api/excel/parse', {
        method: 'POST',
        body: fd,
      });
      setParsed(res);
      notify('success', `Validated ${res.rows.length} rows from ${res.filename}`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Excel parse failed');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Excel Import &amp; Validation</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Download the monthly sample Excel template or pre-validate your maintenance sheet
          </p>
        </div>
        <button
          onClick={() =>
            downloadFileWithAuth('/api/excel/template', 'Shantam_Nirvanta_Sample_Import.xlsx').catch((e) =>
              notify('error', e.message)
            )
          }
          className="inline-flex items-center gap-2 rounded-xl bg-pink-600 px-4 py-2 text-sm font-semibold text-white hover:bg-pink-700"
        >
          <Download className="h-4 w-4" /> Download Sample Excel Template
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <select
            value={periodMonth}
            onChange={(e) => setPeriodMonth(Number(e.target.value))}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
          >
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>{m}</option>
            ))}
          </select>
          <select
            value={periodYear}
            onChange={(e) => setPeriodYear(Number(e.target.value))}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
          >
            {[2024, 2025, 2026, 2027, 2028].map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
              e.target.value = '';
            }}
          />
          <button
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-xl border border-pink-300 bg-pink-50 px-4 py-2 text-sm font-semibold text-pink-700 hover:bg-pink-100 dark:border-pink-800 dark:bg-pink-950/40 dark:text-pink-300"
          >
            <Upload className="h-4 w-4" /> Select Excel File (.xlsx / .xls)
          </button>
        </div>

        <div className="rounded-xl bg-slate-50 p-4 text-xs text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
          <div className="mb-1 flex items-center gap-1.5 font-semibold">
            <FileSpreadsheet className="h-4 w-4 text-pink-600" /> Expected Excel Format
          </div>
          Mandatory columns: <strong>Flat Number</strong>, <strong>Owner Name</strong>, <strong>Amount Received</strong>.
          Optional columns: <strong>Payment Mode</strong> (Cash / Cheque / Online) and <strong>Transaction Reference</strong>.
        </div>
      </div>

      {parsed && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm">
              <strong>{parsed.filename}</strong> — {parsed.summary.validCount} valid / {parsed.summary.invalidCount} invalid — Total:{' '}
              <strong className="text-pink-600">{formatINR(parsed.summary.totalAmount)}</strong>
            </div>
            <button
              onClick={() =>
                onSendToGenerate({
                  filename: parsed.filename,
                  headers: parsed.headers,
                  columnMap: parsed.columnMap,
                  rawRows: parsed.rawRows,
                  rows: parsed.rows,
                  periodMonth,
                  periodYear,
                })
              }
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-pink-600 to-fuchsia-700 px-4 py-2 text-sm font-semibold text-white hover:from-pink-700 hover:to-fuchsia-800"
            >
              Proceed to Generate Receipts <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase dark:border-slate-800">
                  <th className="py-2 pr-2">Row</th>
                  <th className="py-2 pr-2">Flat</th>
                  <th className="py-2 pr-2">Owner</th>
                  <th className="py-2 pr-2">Amount</th>
                  <th className="py-2 pr-2">Mode</th>
                  <th className="py-2">Validation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {parsed.rows.map((r) => (
                  <tr key={r.rowNumber}>
                    <td className="py-2 pr-2">{r.rowNumber}</td>
                    <td className="py-2 pr-2 font-semibold">{r.flatNumber}</td>
                    <td className="py-2 pr-2">{r.ownerName}</td>
                    <td className="py-2 pr-2">{formatINR(r.amount)}</td>
                    <td className="py-2 pr-2">{r.paymentMode}</td>
                    <td className="py-2">
                      {r.valid ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Valid
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400">
                          <XCircle className="h-3.5 w-3.5" /> {r.errors.join('; ')}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
