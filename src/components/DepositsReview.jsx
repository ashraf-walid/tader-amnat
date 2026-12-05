'use client';

import React, { useState, useEffect } from 'react';
import { format } from 'date-fns';
import ViewableImage from './ViewableImage';
import { useUser } from '@/hooks/useUser';
import { ar } from 'date-fns/locale';

import {
  InfoIcon,
  RefreshIcon,
  NavBankIcon,
} from './Icons';

const STATUS_TABS = [
  { key: 'pending', label: 'قيد المراجعة' },
  { key: 'confirmed', label: 'تم التأكيد' },
  { key: 'rejected', label: 'مرفوض' },
];

const STATUS = {
  pending: { label: 'قيد المراجعة', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  confirmed: { label: 'تم التأكيد', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  rejected: { label: 'مرفوض', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
};

function fmtDate(value) {
  try {
    return format(new Date(value), 'dd MMMM yyyy - HH:mm', { locale: ar });
  } catch {
    return '';
  }
}

export default function DepositsReview() {
  // Viewing is open to owner/admin/employee too (Ashraf, 2026-12-05),
  // but approve/reject stays accounts-management only — the buttons
  // render only for that role, and the review API enforces it anyway.
  const { data: user } = useUser();
  const canReview = user?.role === 'accounts_manager';
  const [tab, setTab] = useState('pending');
  const [deposits, setDeposits] = useState([]);
  const [counts, setCounts] = useState({ pending: 0, confirmed: 0, rejected: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [rejectFor, setRejectFor] = useState(null);
  const [rejectNote, setRejectNote] = useState('');
  const [acting, setActing] = useState(null);
  const [notice, setNotice] = useState(null);

  const fetchDeposits = async (status = tab) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/deposits?status=${status}`);
      const result = await res.json();
      if (result.success) {
        setDeposits(result.deposits || []);
        setCounts(result.counts || { pending: 0, confirmed: 0, rejected: 0 });
      } else {
        setError(result.error || 'فشل في جلب الإيداعات');
      }
    } catch {
      setError('حدث خطأ في الاتصال بالخادم');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => fetchDeposits(tab), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const review = async (id, action, note = '') => {
    setActing(id);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/deposits/${id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, note }),
      });
      const result = await res.json();
      if (result.success) {
        setNotice(result.message);
        setRejectFor(null);
        setRejectNote('');
        fetchDeposits();
      } else {
        setNotice(result.error || 'فشلت المراجعة');
      }
    } catch {
      setNotice('حدث خطأ في الاتصال بالخادم');
    } finally {
      setActing(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto p-4 md:p-8 space-y-6 animate-in fade-in duration-500">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold text-white flex items-center gap-3">
          <div className="p-2 bg-emerald-900/30 text-emerald-400 rounded-xl">
            <NavBankIcon size={28} />
          </div>
          مراجعة الإيداعات
        </h1>
        <p className="text-slate-400 font-medium mt-2">
          طابَق صورة الإيصال والمبلغ والبنك مع كشف حساب البنك، ثم وافق على الإيداع ليُدرج في حساب العميل تلقائيًا، أو ارفضه مع سبب يظهر للعميل.
        </p>
      </div>

      {notice && (
        <p className="bg-emerald-950/40 border border-emerald-500/30 text-emerald-200 rounded-xl px-4 py-3 text-sm">
          {notice}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {STATUS_TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-4 py-2 rounded-xl font-bold text-sm cursor-pointer transition-colors ${
              tab === t.key
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-800/60 text-slate-300 hover:bg-slate-700/60'
            }`}
          >
            {t.label} ({counts[t.key] || 0})
          </button>
        ))}
        <button
          onClick={() => fetchDeposits()}
          className="px-3 py-2 bg-slate-800/60 text-slate-300 rounded-xl hover:bg-slate-700/60 transition-colors cursor-pointer flex items-center gap-1 text-sm"
        >
          <RefreshIcon size={16} />
          تحديث
        </button>
      </div>

      {loading ? (
        <div className="flex flex-col items-center justify-center min-h-[300px] space-y-4">
          <div className="w-12 h-12 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-slate-400 font-medium">جاري تحميل الإيداعات...</p>
        </div>
      ) : error ? (
        <div className="bg-amber-900/10 border border-amber-800/30 rounded-2xl p-8 flex flex-col items-center text-center space-y-4">
          <InfoIcon size={32} className="text-amber-500" />
          <p className="text-amber-400 text-sm">{error}</p>
          <button
            onClick={() => fetchDeposits()}
            className="px-5 py-2.5 bg-slate-700 text-white rounded-xl hover:bg-slate-600 transition-colors font-medium text-sm cursor-pointer"
          >
            إعادة المحاولة
          </button>
        </div>
      ) : deposits.length === 0 ? (
        <div className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-8 text-center">
          <p className="text-slate-400">لا توجد إيداعات في هذه القائمة.</p>
        </div>
      ) : (
        deposits.map((d) => {
          const status = STATUS[d.status] || STATUS.pending;
          return (
            <div
              key={d.id}
              className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center gap-3 justify-between">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-white font-black tracking-wider ltr">{d.reference}</span>
                  <span className={`text-xs font-bold px-3 py-1 rounded-full border ${status.cls}`}>
                    {status.label}
                  </span>
                </div>
                <span className="text-white font-black text-xl">
                  {Number(d.amount).toLocaleString('ar-EG')} جنيه
                </span>
              </div>

              <div className="grid sm:grid-cols-2 gap-2 text-sm">
                <p className="text-slate-300">
                  العميل: <span className="text-white font-medium">{d.username}</span>
                </p>
                <p className="text-slate-300">
                  الحساب: <span className="text-white font-medium">{d.linkedAccountName}</span>
                  <span className="text-slate-500"> ({d.accountCode})</span>
                </p>
                <p className="text-slate-300">
                  البنك: <span className="text-white font-medium">{d.bank}</span>
                </p>
                <p className="text-slate-400">قُدّم في: {fmtDate(d.submittedAt)}</p>
                {d.reviewedAt && (
                  <p className="text-slate-400">
                    راجعه {d.reviewedBy} في {fmtDate(d.reviewedAt)}
                  </p>
                )}
                {d.reviewNote && (
                  <p className="text-slate-300 sm:col-span-2">
                    ملاحظة المراجعة: <span className="text-white">{d.reviewNote}</span>
                  </p>
                )}
                {d.declarationText ? (
                  <p className="text-slate-400 sm:col-span-2 text-[13px] leading-relaxed">
                    إقرار العميل وقت الإرسال (موثّق في السجل): «{d.declarationText}»
                  </p>
                ) : null}
              </div>

              {d.imageAvailable ? (
                <ViewableImage
                  src={`/api/admin/deposits/${d.id}/image`}
                  alt={`صورة إيصال ${d.reference}`}
                  className="max-h-80 w-auto mx-auto rounded-xl border border-slate-700"
                />
              ) : (
                <p className="text-slate-500 text-sm text-center">
                  انتهت مدة الاحتفاظ بالصورة (أسبوع) — القرار يعتمد على السجل والبصمة فقط
                </p>
              )}

              {d.status === 'pending' && canReview && (
                <div className="space-y-3">
                  {rejectFor === d.id ? (
                    <div className="space-y-3">
                      <textarea
                        value={rejectNote}
                        onChange={(e) => setRejectNote(e.target.value)}
                        placeholder="سبب الرفض — سيظهر للعميل"
                        rows={2}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white placeholder:text-slate-500 focus:outline-none focus:border-rose-500"
                      />
                      <div className="flex gap-3">
                        <button
                          onClick={() => review(d.id, 'reject', rejectNote)}
                          disabled={acting === d.id || !rejectNote.trim()}
                          className="flex-1 py-3 bg-rose-600 text-white rounded-xl hover:bg-rose-500 transition-colors font-bold disabled:opacity-50 cursor-pointer"
                        >
                          تأكيد الرفض
                        </button>
                        <button
                          onClick={() => { setRejectFor(null); setRejectNote(''); }}
                          className="px-5 py-3 bg-slate-700 text-white rounded-xl hover:bg-slate-600 transition-colors font-medium cursor-pointer"
                        >
                          إلغاء
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row gap-3">
                      <button
                        onClick={() => review(d.id, 'approve')}
                        disabled={acting === d.id}
                        className="flex-1 py-3 bg-emerald-600 text-white rounded-xl hover:bg-emerald-500 transition-colors font-bold disabled:opacity-50 cursor-pointer"
                      >
                        {acting === d.id ? 'جاري التنفيذ...' : 'تأكيد وصول الإيداع'}
                      </button>
                      <button
                        onClick={() => setRejectFor(d.id)}
                        disabled={acting === d.id}
                        className="flex-1 py-3 bg-rose-600/80 text-white rounded-xl hover:bg-rose-600 transition-colors font-bold disabled:opacity-50 cursor-pointer"
                      >
                        رفض مع سبب
                      </button>
                    </div>
                  )}
                </div>
              )}
              {d.status === 'pending' && !canReview && (
                <p className="text-slate-500 text-sm text-center">
                  بانتظار مراجعة إدارة الحسابات — الاعتماد والرفض من اختصاصها فقط
                </p>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
