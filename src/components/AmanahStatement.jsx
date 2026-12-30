'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useUser } from '@/hooks/useUser';

// كشف الأمانات — بيان بالمبالغ التقديرية المستحقة عن العملاء جاري
// أمانات (Ashraf, 2026-12-30). Rows ascending from amanah 1 to the
// last; company names imported from Excel (Payee Name = اسم الحساب,
// contract customer name = اسم الشركة) with the Excel amanah
// numbers compared against the app's; amanah numbers editable with
// a conflict alert; ملاحظات stays blank for handwriting after
// printing; no totals row; seven signatures in one row. Past
// statements are archived automatically before a new file upload
// clears the previous day's transactions.

const SIGNATURES = [
  'مختص الأمانات',
  'مراجع',
  'مدير إدارة الإيرادات',
  'مدير مراجعة الإيرادات',
  'مدير عام المراجعة',
  'مختص الحسابات',
  'مدير عام الحسابات',
];

function fmtAmount(n) {
  if (!n) return '';
  return Number(n).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function statementTitle(dateValue) {
  const date = new Date(dateValue);
  const weekday = date.toLocaleDateString('ar-EG', { weekday: 'long' });
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `بيان بالمبالغ التقديرية المستحقة عن العملاء جاري أمانات عن يوم ${weekday} الموافق ${day}/${month}/${date.getFullYear()}`;
}

// Statement names are shortened for display and print (Ashraf,
// 2026-12-30): full account/company names take too much room. A
// leading «شركة» is dropped and only the first four words show.
// Display only — matching and stored names stay complete.
function shortenName(value) {
  const words = String(value ?? '').trim().split(/\s+/).filter(Boolean);
  if (words[0] === 'شركة' || words[0] === 'شركه') words.shift();
  return words.slice(0, 4).join(' ');
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function printStatement(statement) {
  const rowsHtml = statement.rows
    .map(
      (row) => `<tr>
        <td class="num">${row.amanahNumber}</td>
        <td class="name">${escapeHtml(shortenName(row.accountName))}</td>
        <td class="name">${escapeHtml(shortenName(row.companyName))}</td>
        <td class="amount">${fmtAmount(row.estimatedAmount)}</td>
        <td class="amount">${fmtAmount(row.depositAmount)}</td>
        <td class="notes"></td>
      </tr>`,
    )
    .join('');
  const signaturesHtml = SIGNATURES.map(
    (title) => `<div class="sig"><div class="sig-title">${title}</div><div class="sig-line"></div></div>`,
  ).join('');
  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8">
<title>كشف الأمانات</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&family=Cairo:wght@600;800&display=swap" rel="stylesheet">
<style>
  @page { size: A4; margin: 0; @bottom-center { content: "صفحة " counter(page) " من " counter(pages); font-size: 11px; } }
  body { font-family: 'Amiri', 'Traditional Arabic', 'Segoe UI', Tahoma, serif; font-size: 15px; color: #000; margin: 0; padding: 8mm 12mm 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  h1 { text-align: center; font-size: 20px; margin: 0 0 4px; font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif; font-weight: 800; }
  h2 { text-align: center; font-size: 15px; font-weight: 700; margin: 0 0 6px; font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; table-layout: fixed; }
  thead { display: table-header-group; }
  tfoot { display: table-footer-group; }
  tr.spacer td { border: none; padding: 0; }
  tr.top-spacer td { height: 4mm; }
  tr.bottom-spacer td { height: 36mm; }
  th, td { border: 1px solid #000; padding: 6px 8px; text-align: right; }
  th { background: #eee; text-align: center; padding-top: 10px; padding-bottom: 10px; font-weight: 800; }
  td.num { text-align: center; }
  td.name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  td.amount { text-align: left; direction: ltr; font-variant-numeric: tabular-nums; }
  .signatures { position: fixed; bottom: 12mm; right: 12mm; left: 12mm; display: flex; justify-content: space-between; gap: 10px; background: #fff; padding-top: 8px; }
  .sig { flex: 1; text-align: center; }
  .sig-title { font-size: 12px; font-weight: 700; margin-bottom: 34px; }
  .sig-line { border-top: 1px solid #000; }
</style></head><body>
<h1>قطاع الشؤون المالية والتجارية</h1>
<h2>${escapeHtml(statementTitle(statement.statementDate))}</h2>
<table>
  <colgroup><col style="width:7%"><col style="width:20%"><col style="width:20%"><col style="width:14%"><col style="width:20%"><col style="width:19%"></colgroup>
  <thead>
    <tr class="spacer top-spacer"><td colspan="6"></td></tr>
    <tr>
    <th>م</th><th>اسم الحساب</th><th>اسم الشركة</th>
    <th>المبالغ التقديرية</th><th>مبلغ الإيداع</th><th>ملاحظات</th>
  </tr></thead>
  <tbody>${rowsHtml}</tbody>
  <tfoot><tr class="spacer bottom-spacer"><td colspan="6"></td></tr></tfoot>
</table>
<div class="signatures">${signaturesHtml}</div>
<script>window.onload = () => { if (document.fonts?.ready) { document.fonts.ready.then(() => setTimeout(() => window.print(), 150)); } else { window.print(); } };</script>
</body></html>`;
  const win = window.open('', '_blank');
  if (!win) return false;
  win.document.write(html);
  win.document.close();
  return true;
}

// Find the Excel columns by header text, tolerating case and extra
// spaces. Real file shape (Invoice_20261230_2043.xls, confirmed
// 2026-12-30): a few blank/title rows, then headers — Status |
// Draft Nbr | Owed | الأمانة بالرقم | Contract Customer | Key Word 2
// | Payee Name | Contract Customer Name | Final_User | Exchange
// Rate. Patterns are tried in order so "contract customer name"
// wins over the earlier "Contract Customer" code column.
function pickColumn(headers, patterns) {
  for (const pattern of patterns) {
    const index = headers.findIndex((h) =>
      String(h || '').toLowerCase().includes(pattern),
    );
    if (index >= 0) return index;
  }
  return -1;
}

export default function AmanahStatement() {
  const { data: currentUser } = useUser();
  // Statement/data management is ashraf alone; viewing and printing
  // stay open to whoever can open the accounts page (2026-12-30).
  const isAshraf = currentUser?.role === 'owner' && currentUser?.username === 'ashraf';
  const [current, setCurrent] = useState(null);
  const [archives, setArchives] = useState([]);
  const [selectedId, setSelectedId] = useState('current');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [differences, setDifferences] = useState(null);
  const [editingNumber, setEditingNumber] = useState(null);
  const [editingCompany, setEditingCompany] = useState(null);
  const [companyDraft, setCompanyDraft] = useState('');
  const [newNumber, setNewNumber] = useState('');
  const fileInputRef = useRef(null);

  const fetchStatement = useCallback(async () => {
    try {
      const res = await fetch('/api/amanah-statement', { cache: 'no-store' });
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result.success) {
        throw new Error(result.error || 'فشل تحميل الكشف');
      }
      setCurrent(result.current);
      setArchives(result.archives || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStatement();
  }, [fetchStatement]);

  const statement =
    selectedId === 'current'
      ? current
      : archives.find((a) => a._id === selectedId) || current;
  const isCurrent = selectedId === 'current';

  const saveCompanyName = async (row) => {
    const companyName = companyDraft.trim();
    if (!companyName) return;
    setBusy(true);
    try {
      const res = await fetch('/api/amanah-statement', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountName: row.accountName, companyName }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result.success) throw new Error(result.error || 'فشل حفظ اسم الشركة');
      setEditingCompany(null);
      await fetchStatement();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const downloadCsv = (stmt) => {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
      ['م', 'اسم الحساب', 'اسم الشركة', 'المبالغ التقديرية', 'مبلغ الإيداع', 'ملاحظات'].join(','),
      ...(stmt.rows || []).map((r) =>
        [r.amanahNumber, esc(r.accountName), esc(r.companyName), r.estimatedAmount, r.depositAmount, ''].join(','),
      ),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const d = new Date(stmt.statementDate);
    a.href = url;
    a.download = `كشف-الأمانات-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const deleteArchive = async (archive) => {
    const dateLabel = new Date(archive.statementDate).toLocaleDateString('ar-EG');
    if (!window.confirm(`حذف كشف ${dateLabel} نهائيًا من قاعدة البيانات؟`)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/amanah-statement?id=${archive._id}`, { method: 'DELETE' });
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result.success) throw new Error(result.error || 'فشل حذف الكشف');
      if (selectedId === archive._id) setSelectedId('current');
      await fetchStatement();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const importExcel = async (file) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    setDifferences(null);
    try {
      const XLSX = await import('xlsx');
      const workbook = XLSX.read(await file.arrayBuffer());
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const grid = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
      // The header row is not the first row: blank rows and a
      // "Displaying N item(s)" title sit above it. Find the row
      // that actually carries the Payee Name header.
      const headerRow = grid.findIndex((cells) =>
        cells.some((c) => String(c || '').toLowerCase().includes('payee')),
      );
      if (headerRow < 0) {
        throw new Error(
          'لم أجد عمود Payee Name في الملف — تأكد إن ده ملف الفواتير الصح',
        );
      }
      const headers = grid[headerRow];
      const payeeCol = pickColumn(headers, ['payee']);
      const companyCol = pickColumn(headers, ['contract customer name', 'customer name']);
      const numberCol = pickColumn(headers, ['الأمانة بالرقم', 'amanah', 'أمانة', 'امانة', 'مسلسل']);
      if (companyCol < 0) {
        throw new Error(
          'لم أجد عمود Contract Customer Name في الملف — تأكد من أسماء الأعمدة',
        );
      }
      const rows = grid
        .slice(headerRow + 1)
        .map((cells) => ({
          payeeName: String(cells[payeeCol] || '').trim(),
          contractCustomerName: String(cells[companyCol] || '').trim(),
          amanahNumber: numberCol >= 0 ? Number(cells[numberCol]) || null : null,
        }))
        .filter((r) => r.payeeName || r.contractCustomerName);
      const res = await fetch('/api/amanah-statement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result.success) {
        throw new Error(result.error || 'فشل الاستيراد');
      }
      setDifferences(result.differences || []);
      setNotice(
        `اتستوردت أسماء الشركات (${result.saved} ربط) — ` +
          (result.differences?.length
            ? `وفي ${result.differences.length} اختلاف في أرقام الأمانات بين الإكسل والتطبيق، شوفها تحت.`
            : 'وأرقام الأمانات في الإكسل مطابقة للتطبيق.'),
      );
      await fetchStatement();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const renumber = async (row) => {
    const toNumber = Number(newNumber);
    if (!Number.isInteger(toNumber) || toNumber <= 0) {
      setError('اكتب رقم أمانة صحيح');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/amanah-statement', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountCode: row.accountCode,
          fromNumber: row.amanahNumber,
          toNumber,
        }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result.success) {
        throw new Error(result.error || 'فشل تعديل الرقم');
      }
      setEditingNumber(null);
      setNewNumber('');
      await fetchStatement();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="max-w-5xl mx-auto p-6 text-slate-400 text-sm">جاري التحميل…</div>;
  }

  return (
    <div className="max-w-5xl mx-auto p-4 md:p-8 space-y-6" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">كشف الأمانات</h1>
          <p className="text-slate-400 text-sm mt-1">
            {statement ? statementTitle(statement.statementDate) : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-200 text-sm font-bold"
          >
            <option value="current">كشف الملف الحالي</option>
            {archives.map((a) => (
              <option key={a._id} value={a._id}>
                كشف {new Date(a.statementDate).toLocaleDateString('ar-EG')}
              </option>
            ))}
          </select>
          <label
            className={`px-4 py-2.5 rounded-xl text-sm font-bold border ${
              busy
                ? 'bg-slate-800 text-slate-500 border-slate-700 cursor-not-allowed'
                : 'bg-slate-900 text-emerald-400 border-emerald-900/30 hover:bg-slate-800 cursor-pointer'
            }`}
          >
            استيراد أسماء الشركات (إكسل)
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              disabled={busy}
              onChange={(e) => importExcel(e.target.files?.[0])}
            />
          </label>
          <button
            onClick={() => {
              if (statement && !printStatement(statement)) {
                setError('المتصفح منع نافذة الطباعة — اسمح بالنوافذ المنبثقة وحاول تاني');
              }
            }}
            disabled={!statement?.rows?.length}
            className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-800 disabled:text-slate-500 text-white text-sm font-bold"
          >
            طباعة الكشف
          </button>
          {isAshraf && (
          <button
            onClick={() => statement && downloadCsv(statement)}
            disabled={!statement?.rows?.length}
            className="px-4 py-2.5 rounded-xl bg-slate-900 border border-amber-900/30 text-amber-400 disabled:text-slate-500 text-sm font-bold hover:bg-slate-800"
          >
            تحميل إكسل
          </button>
          )}
        </div>
      </div>

      {error && (
        <div className="bg-rose-950/30 border border-rose-900/40 text-rose-300 rounded-2xl px-4 py-3 text-sm">
          {error}
        </div>
      )}
      {notice && (
        <div className="bg-emerald-950/30 border border-emerald-900/40 text-emerald-300 rounded-2xl px-4 py-3 text-sm">
          {notice}
        </div>
      )}
      {differences?.length > 0 && (
        <div className="bg-amber-950/30 border border-amber-900/40 rounded-2xl px-4 py-3 text-sm text-amber-200 space-y-1">
          <p className="font-bold">اختلافات أرقام الأمانات بين الإكسل والتطبيق:</p>
          {differences.map((d) => (
            <p key={`${d.kind}-${d.amanahNumber}`}>
              أمانة {d.amanahNumber}:{' '}
              {d.kind === 'in-excel-not-in-app' &&
                `موجودة في الإكسل باسم «${d.excelName}» ومش موجودة في التطبيق`}
              {d.kind === 'in-app-not-in-excel' &&
                `موجودة في التطبيق باسم «${d.appName}» ومش موجودة في الإكسل`}
              {d.kind === 'name-mismatch' &&
                `الاسم في الإكسل «${d.excelName}» وفي التطبيق «${d.appName}»`}
            </p>
          ))}
        </div>
      )}

      {!statement?.rows?.length ? (
        <p className="text-slate-500 text-sm">
          لسه ما فيش أمانات في الكشف ده — أول تخصيم ياخد رقم أمانة هيظهر هنا.
        </p>
      ) : (
        <div className="bg-slate-900 border border-slate-800 rounded-3xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-800/50 text-slate-400">
                <th className="px-4 py-3 text-center font-medium">م</th>
                <th className="px-4 py-3 text-right font-medium">اسم الحساب</th>
                <th className="px-4 py-3 text-right font-medium">اسم الشركة</th>
                <th className="px-4 py-3 text-center font-medium">المبالغ التقديرية</th>
                <th className="px-4 py-3 text-center font-medium">مبلغ الإيداع</th>
                <th className="px-4 py-3 text-center font-medium">ملاحظات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {statement.rows.map((row) => (
                <tr key={`${row.accountCode}-${row.amanahNumber}`} className="hover:bg-slate-800/30">
                  <td className="px-4 py-3 text-center font-mono font-bold text-amber-400">
                    {isCurrent && editingNumber === row.amanahNumber ? (
                      <span className="inline-flex items-center gap-1">
                        <input
                          type="number"
                          value={newNumber}
                          onChange={(e) => setNewNumber(e.target.value)}
                          className="w-16 px-2 py-1 text-center rounded-lg bg-slate-800 border border-slate-700 text-white"
                          autoFocus
                        />
                        <button
                          onClick={() => renumber(row)}
                          disabled={busy}
                          className="px-2 py-1 rounded-lg bg-green-600 text-white text-xs font-bold disabled:opacity-50"
                        >
                          حفظ
                        </button>
                        <button
                          onClick={() => setEditingNumber(null)}
                          className="px-2 py-1 rounded-lg bg-slate-800 text-slate-300 text-xs font-bold"
                        >
                          إلغاء
                        </button>
                      </span>
                    ) : (
                      <button
                        onClick={() => {
                          if (!isCurrent) return;
                          setEditingNumber(row.amanahNumber);
                          setNewNumber(String(row.amanahNumber));
                        }}
                        title={isCurrent ? 'تعديل رقم الأمانة — الأمانات بين الرقمين تترحل تلقائيًا' : undefined}
                        className={isCurrent ? 'inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-900/20 hover:bg-amber-900/40 cursor-pointer' : 'cursor-default'}
                      >
                        {row.amanahNumber}
                        {isCurrent && <span className="text-[10px]">✎ تعديل</span>}
                      </button>
                    )}
                  </td>
                  <td className="px-4 py-3 text-white font-medium">{shortenName(row.accountName)}</td>
                  <td className="px-4 py-3 text-slate-300">
                    {isCurrent && editingCompany === row.amanahNumber ? (
                      <span className="flex items-center gap-1">
                        <input
                          value={companyDraft}
                          onChange={(e) => setCompanyDraft(e.target.value)}
                          placeholder="اسم الشركة"
                          autoFocus
                          className="w-40 px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 text-white text-sm"
                        />
                        <button
                          onClick={() => saveCompanyName(row)}
                          disabled={busy}
                          className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-xs font-bold"
                        >
                          حفظ
                        </button>
                        <button
                          onClick={() => setEditingCompany(null)}
                          className="px-2 py-1 rounded-lg bg-slate-800 text-slate-300 text-xs font-bold"
                        >
                          إلغاء
                        </button>
                      </span>
                    ) : (
                      <button
                        onClick={() => {
                          if (!isCurrent) return;
                          setEditingCompany(row.amanahNumber);
                          setCompanyDraft(row.companyName || '');
                        }}
                        title={isCurrent ? 'اضغط لكتابة أو تعديل اسم الشركة' : undefined}
                        className={isCurrent ? 'hover:underline cursor-pointer text-right' : 'cursor-default'}
                      >
                        {shortenName(row.companyName) || (
                          <span className="text-slate-500 text-xs">✎ اكتب اسم الشركة</span>
                        )}
                      </button>
                    )}
                  </td>
                  <td className="px-4 py-3 text-left font-mono text-slate-200" dir="ltr">
                    {fmtAmount(row.estimatedAmount)}
                  </td>
                  <td className="px-4 py-3 text-left font-mono text-slate-200" dir="ltr">
                    {fmtAmount(row.depositAmount)}
                  </td>
                  <td className="px-4 py-3"></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {archives.length > 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 space-y-2">
          <h2 className="text-white font-bold text-sm">الكشوف المحفوظة</h2>
          {archives.map((a) => (
            <div
              key={a._id}
              className="flex flex-wrap items-center justify-between gap-2 bg-slate-950/60 border border-slate-800 rounded-2xl px-3 py-2"
            >
              <span className="text-slate-200 text-sm font-bold">
                كشف {new Date(a.statementDate).toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                <span className="text-slate-500 font-normal"> — {a.rows?.length || 0} أمانة</span>
              </span>
              <span className="flex gap-1">
                <button
                  onClick={() => setSelectedId(a._id)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 text-blue-400 text-xs font-bold hover:bg-slate-700"
                >
                  عرض
                </button>
                <button
                  onClick={() => printStatement(a)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 text-emerald-400 text-xs font-bold hover:bg-slate-700"
                >
                  طباعة / PDF
                </button>
                {isAshraf && (
                <button
                  onClick={() => downloadCsv(a)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 text-amber-400 text-xs font-bold hover:bg-slate-700"
                >
                  تحميل إكسل
                </button>
                )}
                {isAshraf && (
                <button
                  onClick={() => deleteArchive(a)}
                  disabled={busy}
                  className="px-3 py-1.5 rounded-lg bg-rose-950/60 text-rose-400 text-xs font-bold hover:bg-rose-900/60"
                >
                  حذف
                </button>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
      {isCurrent && statement?.rows?.length > 0 && (
        <p className="text-slate-500 text-xs">
          لتعديل رقم أمانة اضغط «تعديل» جنب الرقم، والأمانات اللي بين الرقم القديم والجديد تترحل تلقائيًا عشان التسلسل يفضل كامل من غير تكرار. الكشف بيتحفظ تلقائيًا قبل رفع ملف اليوم
          الجديد، وتقدر ترجع تطبع كشوف الأيام اللي فاتت من القائمة اللي فوق.
        </p>
      )}
    </div>
  );
}
