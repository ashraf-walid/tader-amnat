'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';
import { useUser } from '@/hooks/useUser';
import { RefreshIcon, NavFileTextIcon } from './Icons';

// Upload Navis invoices to deduct from the consolidated balance — owner ashraf only
// (Ashraf's decision, 2026-12-06). The page itself is hidden from others in navigation,
// and every API checks the username on the server, so hiding the UI here
// is just UX — the real guard is in the API.
//
// Steps: choose the export file ← preview (match each invoice to a company
// account, with manual selection for unmatched ones) ← one confirmation ← deduction.
// Already-deducted invoices are recognised by number and excluded automatically.

const STATUS = {
  matched: { label: 'تمت المطابقة', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  suggested: { label: 'اقتراح تلقائي — راجعه قبل التأكيد', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  unmatched: { label: 'غير مطابقة — اختر الحساب', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
  ambiguous: { label: 'أكثر من حساب بنفس الاسم — اختر', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  duplicate: { label: 'مخصومة من قبل — لن تُخصم', cls: 'bg-slate-500/15 text-slate-300 border-slate-500/30' },
  duplicateInFile: { label: 'مكررة داخل الملف — لن تُخصم', cls: 'bg-slate-500/15 text-slate-300 border-slate-500/30' },
};

function fmtDate(value) {
  if (!value) return '—';
  try {
    return format(new Date(value), 'dd MMMM yyyy', { locale: ar });
  } catch {
    return '—';
  }
}

function fmtMoney(n) {
  return Number(n || 0).toLocaleString('ar-EG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export default function InvoiceDeductionsUpload() {
  const { data: user, isLoading: userLoading } = useUser();
  const isAshraf = user?.role === 'owner' && user?.username === 'ashraf';

  const [fileName, setFileName] = useState('');
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [rows, setRows] = useState(null); // preview rows
  const [invalid, setInvalid] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState([]);
  const [appliedLoading, setAppliedLoading] = useState(true);

  const fetchApplied = useCallback(async () => {
    setAppliedLoading(true);
    try {
      const res = await fetch('/api/admin/invoice-deductions');
      const result = await res.json();
      if (result.success) setApplied(result.deductions || []);
    } catch {
      // The previous list is display-only — its failure does not block the upload
    } finally {
      setAppliedLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isAshraf) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/admin/invoice-deductions');
        const result = await res.json();
        if (!cancelled && result.success) setApplied(result.deductions || []);
      } catch {
        // The previous list is display-only — its failure does not block the upload
      } finally {
        if (!cancelled) setAppliedLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAshraf]);

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setParsing(true);
    setError(null);
    setNotice(null);
    setRows(null);
    setInvalid([]);
    try {
      const XLSX = await import('xlsx');
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      if (!ws) throw new Error('الملف لا يحتوي على أي ورقة بيانات');
      const sheetRows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true });

      const res = await fetch('/api/admin/invoice-deductions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'preview', sheetRows }),
      });
      const result = await res.json();
      if (!result.success) {
        setError(result.error || 'فشل في قراءة الملف');
        return;
      }
      setFileName(file.name);
      setAccounts(result.accounts || []);
      setInvalid(result.invalid || []);
      setRows(
        (result.rows || []).map((r) => ({
          ...r,
          chosenAccountCode: r.account?.accountCode || '',
          included: r.status === 'matched' || r.status === 'suggested',
        })),
      );
    } catch {
      setError('حدث خطأ أثناء قراءة الملف — تأكد أنه ملف Excel صالح');
    } finally {
      setParsing(false);
    }
  };

  const setRow = (idx, patch) =>
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));

  const applicable = (rows || []).filter(
    (r) => r.status !== 'duplicate' && r.status !== 'duplicateInFile',
  );
  const ready = applicable.filter((r) => r.included && r.chosenAccountCode);
  const blocked = applicable.filter((r) => r.included && !r.chosenAccountCode);
  const readyTotal = ready.reduce((sum, r) => sum + (r.totalAmount ?? r.amount ?? 0), 0);

  const apply = async () => {
    setApplying(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/invoice-deductions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'apply',
          fileName,
          rows: ready.map((r) => ({
            invoiceNumber: r.invoiceNumber,
            accountCode: r.chosenAccountCode,
            payeeName: r.payeeName,
            importer: r.importer,
            amount: r.amount,
            date: r.date,
          })),
        }),
      });
      const result = await res.json();
      if (result.success) {
        setNotice(
          `تم خصم ${result.applied} فاتورة بإجمالي ${fmtMoney(result.total)} جنيه — ظهرت الآن في «الرصيد المجمع» لكل مكتب.`,
        );
        setConfirmOpen(false);
        setRows(null);
        setFileName('');
        fetchApplied();
      } else {
        setConfirmOpen(false);
        setError(
          result.problems?.length
            ? `${result.error}: ${result.problems.join('؛ ')}`
            : result.error || 'فشل في تطبيق الخصم',
        );
      }
    } catch {
      setConfirmOpen(false);
      setError('حدث خطأ في الاتصال بالخادم');
    } finally {
      setApplying(false);
    }
  };

  if (userLoading) {
    return <div className="max-w-5xl mx-auto p-8 text-slate-400">جارٍ التحميل…</div>;
  }

  if (!isAshraf) {
    return (
      <div className="max-w-5xl mx-auto p-4 md:p-8">
        <div className="bg-slate-900 rounded-2xl border border-white/[0.08] p-6 text-center">
          <p className="text-slate-200 font-bold m-0">هذه الصفحة متاحة لحساب المالك المحدد فقط</p>
          <p className="text-slate-400 text-sm mt-2 mb-0">رفع فواتير Navis للخصم مقصور على المالك ashraf.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto p-4 md:p-8 space-y-6 animate-in fade-in duration-500">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold text-white flex items-center gap-3">
          <div className="p-2 bg-blue-900/30 text-blue-400 rounded-xl">
            <NavFileTextIcon size={28} />
          </div>
          خصم فواتير Navis
        </h1>
        <p className="text-slate-400 text-sm mt-2">
          ارفع ملف تصدير فواتير Navis (Excel) — كل فاتورة تُخصم من حساب مكتبها
          وتظهر في «الرصيد المجمع» باسم المستورد، ويصل العميل إشعار بالخصم.
          المبلغ المخصوم فعليًا = مبلغ الفاتورة + ٥ جنيه رسوم على كل فاتورة.
          لن تُخصم أي فاتورة قبل المعاينة والتأكيد.
        </p>
      </div>

      {notice && (
        <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 rounded-xl px-4 py-3 text-sm">
          {notice}
        </div>
      )}
      {error && (
        <div className="bg-rose-500/10 border border-rose-500/30 text-rose-200 rounded-xl px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {/* ── File selection ── */}
      <div className="bg-slate-900 rounded-2xl border border-white/[0.08] p-5">
        <label className="block text-sm font-bold text-slate-200 mb-3">ملف فواتير Navis (.xls أو .xlsx)</label>
        <input
          type="file"
          accept=".xls,.xlsx"
          onChange={handleFile}
          disabled={parsing}
          className="block w-full text-sm text-slate-300 file:ml-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-sky-500 file:text-white file:font-semibold file:cursor-pointer disabled:opacity-50"
        />
        {parsing && <p className="text-slate-400 text-sm mt-3 mb-0">جارٍ قراءة الملف ومطابقة الحسابات…</p>}
        {fileName && rows && <p className="text-slate-400 text-sm mt-3 mb-0">الملف: <span className="text-slate-200">{fileName}</span></p>}
      </div>

      {/* ── Preview ── */}
      {rows && (
        <div className="bg-slate-900 rounded-2xl border border-white/[0.08] p-5 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-base font-bold text-white m-0">معاينة قبل الخصم</h2>
            <p className="text-sm text-slate-300 m-0">
              الجاهز للخصم: <span className="font-bold text-white">{ready.length}</span> فاتورة
              بإجمالي <span className="font-bold text-white">{fmtMoney(readyTotal)}</span> جنيه
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[760px]">
              <thead>
                <tr className="text-slate-400 border-b border-white/[0.08]">
                  <th className="py-2 px-2 text-right font-semibold">تضمين</th>
                  <th className="py-2 px-2 text-right font-semibold">رقم الفاتورة</th>
                  <th className="py-2 px-2 text-right font-semibold">المكتب (Payee)</th>
                  <th className="py-2 px-2 text-right font-semibold">المستورد</th>
                  <th className="py-2 px-2 text-right font-semibold">مبلغ الفاتورة</th>
                  <th className="py-2 px-2 text-right font-semibold">المخصوم فعليًا (+٥ رسوم)</th>
                  <th className="py-2 px-2 text-right font-semibold">التاريخ</th>
                  <th className="py-2 px-2 text-right font-semibold">الحساب الذي سيُخصم منه</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, idx) => {
                  const st = STATUS[r.status];
                  const isDup = r.status === 'duplicate' || r.status === 'duplicateInFile';
                  return (
                    <tr key={`${r.invoiceNumber}-${idx}`} className={`border-b border-white/[0.05] ${isDup ? 'opacity-50' : ''}`}>
                      <td className="py-3 px-2">
                        <input
                          type="checkbox"
                          checked={!!r.included}
                          disabled={isDup}
                          onChange={(e) => setRow(idx, { included: e.target.checked })}
                          className="w-4 h-4 accent-sky-500"
                        />
                      </td>
                      <td className="py-3 px-2 text-slate-100 font-semibold whitespace-nowrap">{r.invoiceNumber}</td>
                      <td className="py-3 px-2 text-slate-300">{r.payeeName || '—'}</td>
                      <td className="py-3 px-2 text-slate-300">{r.importer || '—'}</td>
                      <td className="py-3 px-2 text-slate-300 whitespace-nowrap">{fmtMoney(r.amount)}</td>
                      <td className="py-3 px-2 text-slate-100 font-semibold whitespace-nowrap">{fmtMoney(r.totalAmount ?? r.amount)}</td>
                      <td className="py-3 px-2 text-slate-300 whitespace-nowrap">{fmtDate(r.date)}</td>
                      <td className="py-3 px-2">
                        {isDup ? (
                          <span className={`inline-block px-2 py-1 rounded-lg border text-xs ${st.cls}`}>{st.label}</span>
                        ) : (
                          <div className="space-y-1.5">
                            <select
                              value={r.chosenAccountCode}
                              onChange={(e) => setRow(idx, { chosenAccountCode: e.target.value, included: true })}
                              className="w-full min-w-[220px] bg-slate-800 border border-white/10 rounded-lg px-2 py-1.5 text-slate-100 text-sm"
                            >
                              <option value="">— اختر حساب الشركة —</option>
                              {(r.candidates?.length ? r.candidates : []).map((c) => (
                                <option key={`cand-${c.accountCode}`} value={c.accountCode}>
                                  {c.account} ({c.accountCode})
                                </option>
                              ))}
                              {accounts
                                .filter((a) => !(r.candidates || []).some((c) => c.accountCode === a.accountCode))
                                .map((a) => (
                                  <option key={a.accountCode} value={a.accountCode}>
                                    {a.account} ({a.accountCode})
                                  </option>
                                ))}
                            </select>
                            <span className={`inline-block px-2 py-0.5 rounded-lg border text-[11px] ${st.cls}`}>{st.label}</span>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {invalid.length > 0 && (
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3">
              <p className="text-amber-200 text-sm font-bold m-0">صفوف لم تُقرأ ولن تُخصم:</p>
              <ul className="text-amber-100/80 text-sm mt-1 mb-0 pr-5">
                {invalid.map((inv, i) => (
                  <li key={i}>فاتورة {inv.invoiceNumber || 'بدون رقم'} — {inv.reason}</li>
                ))}
              </ul>
            </div>
          )}

          {blocked.length > 0 && (
            <p className="text-rose-300 text-sm m-0">
              فيه {blocked.length} فاتورة مُضمّنة بدون حساب مختار — اختر حسابها أو ألغِ تضمينها قبل التأكيد.
            </p>
          )}

          <div className="flex justify-end">
            <button
              onClick={() => setConfirmOpen(true)}
              disabled={ready.length === 0 || blocked.length > 0}
              className="px-5 py-2.5 rounded-xl bg-sky-500 text-white font-bold text-sm disabled:opacity-40 disabled:cursor-not-allowed hover:bg-sky-400 transition-colors border-none cursor-pointer"
            >
              تأكيد وخصم {ready.length} فاتورة
            </button>
          </div>
        </div>
      )}

      {/* ── Previously deducted ── */}
      <div className="bg-slate-900 rounded-2xl border border-white/[0.08] p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-bold text-white m-0">فواتير مخصومة سابقًا</h2>
          <button
            onClick={fetchApplied}
            className="text-slate-300 hover:text-white bg-white/5 hover:bg-white/10 rounded-lg px-3 py-1.5 text-xs font-semibold border-none cursor-pointer inline-flex items-center gap-1.5"
          >
            <RefreshIcon size={14} /> تحديث
          </button>
        </div>
        {appliedLoading ? (
          <p className="text-slate-400 text-sm m-0">جارٍ التحميل…</p>
        ) : applied.length === 0 ? (
          <p className="text-slate-400 text-sm m-0">لا توجد فواتير مخصومة بعد.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[680px]">
              <thead>
                <tr className="text-slate-400 border-b border-white/[0.08]">
                  <th className="py-2 px-2 text-right font-semibold">رقم الفاتورة</th>
                  <th className="py-2 px-2 text-right font-semibold">الحساب</th>
                  <th className="py-2 px-2 text-right font-semibold">المستورد</th>
                  <th className="py-2 px-2 text-right font-semibold">المخصوم فعليًا</th>
                  <th className="py-2 px-2 text-right font-semibold">تاريخ الفاتورة</th>
                  <th className="py-2 px-2 text-right font-semibold">من ملف</th>
                </tr>
              </thead>
              <tbody>
                {applied.map((d) => (
                  <tr key={d.id} className="border-b border-white/[0.05]">
                    <td className="py-2.5 px-2 text-slate-100 font-semibold whitespace-nowrap">{d.invoiceNumber}</td>
                    <td className="py-2.5 px-2 text-slate-300">{d.accountName} ({d.accountCode})</td>
                    <td className="py-2.5 px-2 text-slate-300">{d.importer || '—'}</td>
                    <td className="py-2.5 px-2 text-slate-100 whitespace-nowrap">
                      {fmtMoney(d.amount)}
                      {d.fee ? (
                        <span className="block text-[11px] text-slate-400">الفاتورة {fmtMoney(d.invoiceAmount)} + {Number(d.fee).toLocaleString('ar-EG')} رسوم</span>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-2 text-slate-300 whitespace-nowrap">{fmtDate(d.invoiceDate)}</td>
                    <td className="py-2.5 px-2 text-slate-400">{d.sourceFileName || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── One confirmation before deduction ── */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={() => !applying && setConfirmOpen(false)}>
          <div className="bg-slate-900 border border-white/10 rounded-2xl p-6 max-w-md w-full" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-white m-0">تأكيد خصم الفواتير</h3>
            <p className="text-slate-300 text-sm leading-relaxed mt-3">
              سيتم خصم <strong className="text-white">{ready.length} فاتورة</strong> بإجمالي{' '}
              <strong className="text-white">{fmtMoney(readyTotal)} جنيه</strong> من حسابات المكاتب
              المحددة (شاملًا ٥ جنيه رسوم على كل فاتورة)، وستظهر فورًا في «الرصيد المجمع»
              لكل مكتب مع إشعار يصل للعميل. الفاتورة الواحدة لا يمكن خصمها مرتين.
            </p>
            <div className="flex gap-2 mt-5">
              <button
                onClick={apply}
                disabled={applying}
                className="flex-1 px-4 py-2.5 rounded-xl bg-sky-500 text-white font-bold text-sm disabled:opacity-40 hover:bg-sky-400 transition-colors border-none cursor-pointer"
              >
                {applying ? 'جارٍ الخصم…' : 'نعم، نفّذ الخصم'}
              </button>
              <button
                onClick={() => setConfirmOpen(false)}
                disabled={applying}
                className="flex-1 px-4 py-2.5 rounded-xl bg-white/5 text-slate-200 font-bold text-sm hover:bg-white/10 transition-colors border border-white/10 cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
