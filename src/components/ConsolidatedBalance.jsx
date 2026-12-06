'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';

import {
  InfoIcon,
  RefreshIcon,
  NavBankIcon,
  NavChartIcon,
  PlusIcon,
} from './Icons';

function fmtDate(value) {
  try {
    return format(new Date(value), 'dd MMMM yyyy - HH:mm', { locale: ar });
  } catch {
    return '';
  }
}

export default function ConsolidatedBalance() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchBalance = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/client/consolidated-balance');
      const result = await res.json();
      if (result.success) {
        setData(result);
      } else {
        setError(result.error || 'فشل في جلب الرصيد المجمع');
      }
    } catch {
      setError('حدث خطأ في الاتصال بالخادم');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(fetchBalance, 0);
    return () => clearTimeout(timer);
  }, []);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] space-y-4">
        <div className="w-12 h-12 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
        <p className="text-slate-400 font-medium">جاري تحميل الرصيد المجمع...</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-lg mx-auto p-6 mt-16">
        <div className="bg-amber-900/10 border border-amber-800/30 rounded-2xl p-8 flex flex-col items-center text-center space-y-4">
          <div className="w-16 h-16 bg-amber-900/20 rounded-full flex items-center justify-center text-amber-500">
            <InfoIcon size={32} />
          </div>
          <div className="space-y-2">
            <h3 className="text-amber-300 font-bold text-lg">الرصيد المجمع غير متاح حاليًا</h3>
            <p className="text-amber-400 text-sm leading-relaxed">{error}</p>
          </div>
          <button
            onClick={fetchBalance}
            className="flex items-center gap-2 px-5 py-2.5 bg-slate-700 text-white rounded-xl hover:bg-slate-600 transition-colors font-medium text-sm cursor-pointer"
          >
            <RefreshIcon size={16} />
            إعادة المحاولة
          </button>
        </div>
      </div>
    );
  }

  if (!data.hasAccountCode) {
    return (
      <div className="max-w-lg mx-auto p-6 mt-16">
        <div className="bg-amber-900/10 border border-amber-800/30 rounded-2xl p-8 flex flex-col items-center text-center space-y-4">
          <div className="w-16 h-16 bg-amber-900/20 rounded-full flex items-center justify-center text-amber-500">
            <InfoIcon size={32} />
          </div>
          <h3 className="text-amber-300 font-bold text-lg">حسابك غير مرتبط بعد</h3>
          <p className="text-amber-400 text-sm leading-relaxed">{data.message}</p>
        </div>
      </div>
    );
  }

  const { confirmed = [], pending = [], deductions = [] } = data;

  // ─── Unified statement (ميزان) ─────────────────────────────────────
  // Deposits and (future) deductions merge into ONE chronological
  // ledger with a running balance, oldest first for the computation
  // and newest first on screen — the shape of a bank statement.
  const fmtMoney = (n) => Number(n || 0).toLocaleString('ar-EG');
  const movements = [
    ...confirmed.map((d) => ({
      key: `dep-${d.reference}`,
      kind: "deposit",
      date: d.confirmedAt || d.submittedAt,
      title: `إيداع بنكي — ${d.bank || ""}`,
      sub: `مرجع ${d.reference} · قُدّم ${fmtDate(d.submittedAt)}`,
      amount: Number(d.amount) || 0,
    })),
    // Ashraf's emphasis ruling (2026-12-06): on a deducted invoice the
    // eye goes to the DEDUCTION AMOUNT (the amount column) and the
    // CLIENT/IMPORTER NAME (the row title) — the invoice number, date
    // and fee breakdown are secondary and live in the small sub line.
    ...deductions.map((d, i) => ({
      key: `ded-${d.id || i}`,
      kind: "deduction",
      date: d.date || d.deductedAt || d.createdAt,
      title: d.importer || d.label || "فاتورة مخصومة",
      sub: [
        d.label || "",
        d.fee
          ? `مبلغ الفاتورة ${fmtMoney(d.invoiceAmount)} + ${Number(d.fee).toLocaleString('ar-EG')} رسوم`
          : "",
      ]
        .filter(Boolean)
        .join(" · "),
      amount: -(Number(d.amount) || 0),
    })),
  ].sort((a, b) => new Date(a.date) - new Date(b.date));

  // The running balance starts from the opening balance (الرصيد
  // الافتتاحي) when the owner set one for this account — it is the
  // anchor that ties this statement to the company's books. Without
  // one, the statement starts from zero, exactly as before.
  const openingAmount = Number(data.openingBalance) || 0;
  const balances = movements.reduce(
    (arr, m) => [...arr, (arr.length ? arr[arr.length - 1] : openingAmount) + m.amount],
    [],
  );
  const ledger = movements.map((m, i) => ({ ...m, balanceAfter: balances[i] }));
  const displayLedger = [...ledger].reverse();
  if (data.hasOpeningBalance) {
    displayLedger.push({
      key: "opening",
      kind: "opening",
      date: data.openingSetAt || null,
      title: "رصيد افتتاحي",
      sub: "الرصيد عند بدء الكشف المجمع",
      amount: openingAmount,
      balanceAfter: openingAmount,
    });
  }

  return (
    <div className="max-w-4xl mx-auto p-4 md:p-8 space-y-8 animate-in fade-in duration-500">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-white flex items-center gap-3">
            <div className="p-2 bg-blue-900/30 text-blue-400 rounded-xl">
              <NavChartIcon size={28} />
            </div>
            الرصيد المجمع
          </h1>
          <p className="text-slate-400 font-medium mt-2">{data.linkedAccountName}</p>
        </div>
        <Link
          href="/client/deposits"
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 text-white rounded-xl hover:bg-emerald-500 transition-colors font-medium text-sm no-underline cursor-pointer"
        >
          <PlusIcon size={16} />
          إيداع جديد
        </Link>
      </div>

      {/* Final balance + the equation behind it */}
      <div className="bg-linear-to-br from-emerald-600 to-emerald-800 rounded-3xl p-8 md:p-10 shadow-xl border border-emerald-500/30 flex flex-col items-center justify-center text-white">
        <p className="text-emerald-100/80 font-medium">الرصيد النهائي</p>
        <p className="text-5xl md:text-6xl font-black mt-3 ltr">
          {fmtMoney(data.balance)}
          <span className="text-2xl md:text-3xl font-bold mr-2">جنيه</span>
        </p>
        <p className="text-emerald-100/80 text-sm mt-3 text-center">
          {data.hasOpeningBalance && (
            <>
              رصيد افتتاحي: <span className="font-bold text-white">{fmtMoney(data.openingBalance)} جنيه</span>
              <span className="mx-2 text-emerald-200/60">+</span>
            </>
          )}
          إيداعات مؤكدة: <span className="font-bold text-white">{fmtMoney(data.confirmedTotal)} جنيه</span>
          <span className="mx-2 text-emerald-200/60">−</span>
          فواتير مخصومة: <span className="font-bold text-white">{fmtMoney(data.deductionsTotal)} جنيه</span>
        </p>
        {data.pendingTotal > 0 && (
          <p className="text-amber-200 text-sm mt-1">
            قيد المراجعة (لم تُدرج بعد): {fmtMoney(data.pendingTotal)} جنيه
          </p>
        )}
      </div>

      {/* The statement — every movement with its running balance */}
      <div className="space-y-4">
        <h2 className="text-white font-bold text-lg flex items-center gap-2">
          <NavBankIcon size={20} className="text-emerald-400" />
          كشف الحركات
        </h2>
        {displayLedger.length === 0 ? (
          <div className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-8 text-center">
            <p className="text-slate-400">لا توجد حركات بعد — سيظهر هنا كل إيداع مؤكد وكل فاتورة مخصومة مع الرصيد بعد كل حركة.</p>
          </div>
        ) : (
          <div className="bg-slate-800/40 border border-slate-700/50 rounded-2xl overflow-hidden">
            <div className="hidden md:grid grid-cols-[1fr_auto_auto] gap-4 px-5 py-3 bg-slate-900/60 border-b border-slate-700/50 text-[12px] font-bold text-slate-400">
              <span>البيان</span>
              <span className="w-36 text-left">المبلغ</span>
              <span className="w-36 text-left">الرصيد بعد الحركة</span>
            </div>
            <div className="divide-y divide-slate-700/40">
              {displayLedger.map((m) => {
                // The opening-balance row is deliberately quieter than
                // the real movements (Ashraf, 2026-12-06): smaller
                // type, muted colours — it is an anchor, not a حركة.
                const quiet = m.kind === "opening";
                return (
                <div key={m.key} className={`grid grid-cols-[1fr_auto] md:grid-cols-[1fr_auto_auto] gap-x-4 gap-y-1 px-5 items-center ${quiet ? "py-3" : "py-4"}`}>
                  <div className="space-y-0.5 min-w-0">
                    <p className={`truncate ${quiet ? "text-slate-400 font-medium text-xs" : "text-slate-100 font-semibold text-sm"}`}>{m.title}</p>
                    <p className={quiet ? "text-slate-600 text-[11px]" : "text-slate-500 text-xs"}>{fmtDate(m.date)}{m.sub ? ` — ${m.sub}` : ""}</p>
                  </div>
                  <span className={quiet
                    ? "w-auto md:w-36 text-left font-bold text-xs text-slate-400"
                    : `w-auto md:w-36 text-left font-black text-[15px] ${m.amount >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                    {m.amount >= 0 ? "+" : "−"}{fmtMoney(Math.abs(m.amount))} جنيه
                  </span>
                  <span className={quiet
                    ? "col-span-2 md:col-span-1 md:w-36 text-left text-slate-500 font-medium text-xs"
                    : "col-span-2 md:col-span-1 md:w-36 text-left text-slate-300 font-bold text-sm"}>
                    <span className="md:hidden text-slate-500 font-medium">الرصيد: </span>
                    {fmtMoney(m.balanceAfter)} جنيه
                  </span>
                </div>
                );
              })}
            </div>
            <p className="px-5 py-3 text-[12px] text-slate-500 border-t border-slate-700/50">
              {data.hasOpeningBalance
                ? "يبدأ الكشف بالرصيد الافتتاحي المحدد من الإدارة — تُدرج الإيداعات عند تأكيد الحسابات لوصولها، وتُخصم الفواتير عند تسجيل خصمها."
                : "يبدأ الرصيد المجمع من صفر — تُدرج الإيداعات عند تأكيد الحسابات لوصولها، وتُخصم الفواتير عند تسجيل خصمها."}
            </p>
          </div>
        )}
      </div>

      {/* Pending deposits — not part of the balance yet */}
      {pending.length > 0 && (
        <div className="space-y-4">
          <h2 className="text-white font-bold text-lg">قيد المراجعة</h2>
          {pending.map((d) => (
            <div
              key={d.reference}
              className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-3"
            >
              <div className="space-y-1">
                <span className="text-white font-black tracking-wider ltr">{d.reference}</span>
                <p className="text-slate-400 text-sm">
                  {d.bank} — قُدّم في {fmtDate(d.submittedAt)}
                </p>
              </div>
              <span className="text-amber-300 font-black text-xl">
                {fmtMoney(d.amount)} جنيه
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
