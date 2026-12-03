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

      {/* The consolidated balance */}
      <div className="bg-linear-to-br from-emerald-600 to-emerald-800 rounded-3xl p-8 md:p-10 shadow-xl border border-emerald-500/30 flex flex-col items-center justify-center text-white">
        <p className="text-emerald-100/80 font-medium">رصيدك المجمع من الإيداعات المؤكدة</p>
        <p className="text-5xl md:text-6xl font-black mt-3 ltr">
          {Number(data.balance || 0).toLocaleString('ar-EG')}
          <span className="text-2xl md:text-3xl font-bold mr-2">جنيه</span>
        </p>
        <p className="text-emerald-100/70 text-sm mt-3">
          إيداعات مؤكدة: {Number(data.confirmedTotal || 0).toLocaleString('ar-EG')} جنيه
          {data.deductionsTotal
            ? ` — فواتير مخصومة: ${Number(data.deductionsTotal).toLocaleString('ar-EG')} جنيه`
            : ''}
        </p>
        {data.pendingTotal > 0 && (
          <p className="text-amber-200 text-sm mt-1">
            قيد المراجعة (لم تُدرج بعد): {Number(data.pendingTotal).toLocaleString('ar-EG')} جنيه
          </p>
        )}
      </div>

      {/* Approved deposits */}
      <div className="space-y-4">
        <h2 className="text-white font-bold text-lg flex items-center gap-2">
          <NavBankIcon size={20} className="text-emerald-400" />
          الإيداعات المؤكدة والمدرجة في حسابك
        </h2>
        {confirmed.length === 0 ? (
          <div className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-8 text-center">
            <p className="text-slate-400">لا توجد إيداعات مؤكدة بعد — ستظهر هنا فور تأكيد الحسابات لأول إيداع.</p>
          </div>
        ) : (
          confirmed.map((d) => (
            <div
              key={d.reference}
              className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-white font-black tracking-wider ltr">{d.reference}</span>
                  <span className="text-xs font-bold px-3 py-1 rounded-full border bg-emerald-500/15 text-emerald-300 border-emerald-500/30">
                    تم التأكيد
                  </span>
                </div>
                <p className="text-slate-400 text-sm">
                  {d.bank} — أُدرج في {fmtDate(d.confirmedAt)}
                </p>
                <p className="text-slate-500 text-xs">تاريخ الإيداع: {fmtDate(d.submittedAt)}</p>
              </div>
              <span className="text-emerald-300 font-black text-xl">
                +{Number(d.amount).toLocaleString('ar-EG')} جنيه
              </span>
            </div>
          ))
        )}
      </div>

      {/* Pending deposits */}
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
                {Number(d.amount).toLocaleString('ar-EG')} جنيه
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Invoice deductions — added in a later step */}
      <div className="space-y-4">
        <h2 className="text-white font-bold text-lg">الفواتير المخصومة من الرصيد</h2>
        {deductions.length === 0 ? (
          <div className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-8 text-center">
            <p className="text-slate-400">
              لم تُخصم أي فواتير بعد — ستظهر هنا قيمة الفواتير المخصومة من رصيدك في نفس الصفحة.
            </p>
          </div>
        ) : (
          deductions.map((d) => (
            <div key={d.id} className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-5">
              <p className="text-slate-300">{d.label}</p>
              <p className="text-rose-300 font-bold">
                -{Number(d.amount).toLocaleString('ar-EG')} جنيه
              </p>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
