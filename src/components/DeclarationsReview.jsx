'use client';

import React, { useState, useEffect } from 'react';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';

import {
  InfoIcon,
  RefreshIcon,
  NavFileTextIcon,
} from './Icons';

const STATUS_TABS = [
  { key: 'pending', label: 'قيد المراجعة' },
  { key: 'approved', label: 'معتمدة' },
  { key: 'rejected', label: 'مرفوضة' },
];

const STATUS = {
  pending: { label: 'قيد المراجعة', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  approved: { label: 'معتمد', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  rejected: { label: 'مرفوض', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
};

function fmtDate(value) {
  try {
    return format(new Date(value), 'dd MMMM yyyy - HH:mm', { locale: ar });
  } catch {
    return '';
  }
}

export default function DeclarationsReview() {
  const [tab, setTab] = useState('pending');
  const [declarations, setDeclarations] = useState([]);
  const [counts, setCounts] = useState({ pending: 0, approved: 0, rejected: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [rejectFor, setRejectFor] = useState(null);
  const [rejectNote, setRejectNote] = useState('');
  const [acting, setActing] = useState(null);
  const [notice, setNotice] = useState(null);

  const fetchDeclarations = async (status = tab) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/declarations?status=${status}`);
      const result = await res.json();
      if (result.success) {
        setDeclarations(result.declarations || []);
        setCounts(result.counts || { pending: 0, approved: 0, rejected: 0 });
      } else {
        setError(result.error || 'فشل في جلب الإقرارات');
      }
    } catch {
      setError('حدث خطأ في الاتصال بالخادم');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => fetchDeclarations(tab), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const review = async (id, action, note = '') => {
    setActing(id + action);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/declarations/${id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, note }),
      });
      const result = await res.json();
      if (!result.success) {
        setNotice(result.error || 'فشلت المراجعة');
        return;
      }
      setRejectFor(null);
      setRejectNote('');
      await fetchDeclarations(tab);
    } catch {
      setNotice('حدث خطأ في الاتصال بالخادم');
    } finally {
      setActing(null);
    }
  };

  const markOriginal = async (id) => {
    setActing(id + 'original');
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/declarations/${id}/original`, { method: 'POST' });
      const result = await res.json();
      if (!result.success) {
        setNotice(result.error || 'فشل تسجيل استلام الأصل');
        return;
      }
      await fetchDeclarations(tab);
    } catch {
      setNotice('حدث خطأ في الاتصال بالخادم');
    } finally {
      setActing(null);
    }
  };

  return (
    <div className="max-w-4xl mx-auto p-4 md:p-8 space-y-6 animate-in fade-in duration-500">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold text-white flex items-center gap-3">
          <div className="p-2 bg-blue-900/30 text-blue-400 rounded-xl">
            <NavFileTextIcon size={28} />
          </div>
          الإقرارات الورقية
        </h1>
        <p className="text-slate-400 font-medium mt-2 leading-relaxed">
          طابِق الاسم والختم ورقم الهاتف في الصورة مع بيانات المكتب، ثم اعتمد الإقرار ليُفتح تقديم الإيداعات لحساب الشركة كله، أو ارفضه مع سبب يظهر للمكتب.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {STATUS_TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-4 py-2 rounded-xl font-bold text-sm transition-colors cursor-pointer border ${
              tab === t.key
                ? 'bg-blue-600 text-white border-blue-500'
                : 'bg-slate-800/60 text-slate-300 border-slate-700/60 hover:bg-slate-700/60'
            }`}
          >
            {t.label} ({counts[t.key] || 0})
          </button>
        ))}
        <button
          onClick={() => fetchDeclarations(tab)}
          className="mr-auto flex items-center gap-2 px-4 py-2 bg-slate-800/60 text-slate-300 rounded-xl border border-slate-700/60 hover:bg-slate-700/60 transition-colors font-medium text-sm cursor-pointer"
        >
          <RefreshIcon size={15} />
          تحديث
        </button>
      </div>

      {notice && (
        <p className="bg-rose-950/40 border border-rose-500/30 text-rose-300 rounded-xl px-4 py-3 text-sm">{notice}</p>
      )}

      {loading ? (
        <div className="flex flex-col items-center justify-center min-h-[240px] space-y-4">
          <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-slate-400 font-medium">جاري تحميل الإقرارات...</p>
        </div>
      ) : error ? (
        <div className="bg-amber-900/10 border border-amber-800/30 rounded-2xl p-8 flex flex-col items-center text-center space-y-4">
          <div className="w-14 h-14 bg-amber-900/20 rounded-full flex items-center justify-center text-amber-500">
            <InfoIcon size={28} />
          </div>
          <p className="text-amber-400 text-sm leading-relaxed">{error}</p>
        </div>
      ) : declarations.length === 0 ? (
        <div className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-8 text-center">
          <p className="text-slate-400">لا توجد إقرارات في هذه الحالة.</p>
        </div>
      ) : (
        declarations.map((d) => {
          const status = STATUS[d.status] || STATUS.pending;
          return (
            <div key={d.id} className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center gap-3 justify-between">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-white font-black">{d.linkedAccountName}</span>
                  <span className="text-slate-500 text-sm ltr">({d.accountCode})</span>
                  <span className={`text-xs font-bold px-3 py-1 rounded-full border ${status.cls}`}>{status.label}</span>
                </div>
                {d.status === 'approved' && (
                  <span className={`text-xs font-bold px-3 py-1 rounded-full border ${d.originalReceived ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' : 'bg-amber-500/15 text-amber-300 border-amber-500/30'}`}>
                    {d.originalReceived ? 'الأصل مستلم' : 'الأصل لم يُسلَّم بعد'}
                  </span>
                )}
              </div>

              <div className="grid sm:grid-cols-2 gap-2 text-sm">
                <p className="text-slate-300">
                  رفعه: <span className="text-white font-medium">{d.uploadedByUsername}</span>
                </p>
                <p className="text-slate-400">في: {fmtDate(d.uploadedAt)}</p>
                {d.reviewedAt && (
                  <p className="text-slate-400">راجعه {d.reviewedBy} في {fmtDate(d.reviewedAt)}</p>
                )}
                {d.reviewNote && (
                  <p className="text-slate-300 sm:col-span-2">
                    ملاحظة المراجعة: <span className="text-white">{d.reviewNote}</span>
                  </p>
                )}
                {d.originalReceived && (
                  <p className="text-slate-400 sm:col-span-2">
                    استلم الأصل {d.originalReceivedBy} في {fmtDate(d.originalReceivedAt)}
                  </p>
                )}
              </div>

              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`/api/admin/declarations/${d.id}/image`}
                alt={`إقرار ${d.linkedAccountName}`}
                className="rounded-xl border border-slate-700/60 max-h-[460px] w-auto mx-auto"
              />

              {d.status === 'pending' && (
                rejectFor === d.id ? (
                  <div className="space-y-3 bg-slate-900/50 border border-slate-700/50 rounded-xl p-4">
                    <label className="block text-slate-300 text-sm font-medium">سبب الرفض (سيظهر للمكتب):</label>
                    <textarea
                      value={rejectNote}
                      onChange={(e) => setRejectNote(e.target.value)}
                      rows={2}
                      className="w-full bg-slate-800 border border-slate-600 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-rose-500"
                      placeholder="مثال: الختم غير واضح — أعد تصوير الورقة"
                    />
                    <div className="flex gap-2">
                      <button
                        onClick={() => review(d.id, 'reject', rejectNote)}
                        disabled={acting !== null || !rejectNote.trim()}
                        className="px-5 py-2.5 bg-rose-600 text-white rounded-xl font-bold text-sm hover:bg-rose-500 transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        {acting === d.id + 'reject' ? 'جاري الرفض...' : 'تأكيد الرفض'}
                      </button>
                      <button
                        onClick={() => { setRejectFor(null); setRejectNote(''); }}
                        className="px-5 py-2.5 bg-slate-700 text-white rounded-xl font-bold text-sm hover:bg-slate-600 transition-colors cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => review(d.id, 'approve')}
                      disabled={acting !== null}
                      className="px-5 py-2.5 bg-emerald-600 text-white rounded-xl font-bold text-sm hover:bg-emerald-500 transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      {acting === d.id + 'approve' ? 'جاري الاعتماد...' : 'اعتماد الإقرار'}
                    </button>
                    <button
                      onClick={() => setRejectFor(d.id)}
                      disabled={acting !== null}
                      className="px-5 py-2.5 bg-rose-600/80 text-white rounded-xl font-bold text-sm hover:bg-rose-500 transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      رفض
                    </button>
                  </div>
                )
              )}

              {d.status === 'approved' && !d.originalReceived && (
                <button
                  onClick={() => markOriginal(d.id)}
                  disabled={acting !== null}
                  className="px-5 py-2.5 bg-blue-600 text-white rounded-xl font-bold text-sm hover:bg-blue-500 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {acting === d.id + 'original' ? 'جاري التسجيل...' : 'تسجيل استلام الأصل الورقي'}
                </button>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
