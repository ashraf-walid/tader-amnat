'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';

import {
  InfoIcon,
  RefreshIcon,
  NavBankIcon,
  PlusIcon,
} from './Icons';
import { DECLARATION_TEXT } from '@/lib/depositSubmission';

// The deposit image is a temporary verification aid (kept at most one
// week in MongoDB), so it is compressed on the client before upload to
// keep the shared database small. Screenshots stay perfectly readable.
const MAX_SIDE_PX = 1600;
const JPEG_QUALITY = 0.82;

async function compressImage(file) {
  try {
    if (!('createImageBitmap' in window)) return file;
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE_PX / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
    bitmap.close();
    return blob || file;
  } catch {
    return file;
  }
}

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

export default function ClientDeposits() {
  const [deposits, setDeposits] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [amount, setAmount] = useState('');
  const [bank, setBank] = useState('');
  const [banks, setBanks] = useState([]);
  const [file, setFile] = useState(null);
  const [paperGate, setPaperGate] = useState(null);

  useEffect(() => {
    fetch('/api/client/declaration')
      .then((r) => r.json())
      .then((result) => {
        if (result.success) setPaperGate(result.declaration);
      })
      .catch(() => {});
  }, []);
  const [preview, setPreview] = useState(null);
  const [declaration, setDeclaration] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [copied, setCopied] = useState(false);
  const fileInputRef = useRef(null);

  const fetchDeposits = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/client/deposits');
      const result = await res.json();
      if (result.success) {
        setDeposits(result.deposits || []);
        setBanks(result.banks || []);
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
    const timer = setTimeout(fetchDeposits, 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  const onFileChange = (e) => {
    const picked = e.target.files?.[0];
    if (!picked) return;
    if (preview) URL.revokeObjectURL(preview);
    setFile(picked);
    setPreview(URL.createObjectURL(picked));
    setSubmitError(null);
    setSuccess(null);
  };

  const submit = async (e) => {
    e.preventDefault();
    setSubmitError(null);
    setSuccess(null);
    if (!bank) {
      setSubmitError('يرجى اختيار البنك الذي أودعت فيه المبلغ');
      return;
    }
    if (!file) {
      setSubmitError('يرجى إرفاق صورة الإيداع');
      return;
    }
    if (!declaration) {
      setSubmitError('يرجى تأكيد إقرار الإيداع قبل الإرسال');
      return;
    }
    setSubmitting(true);
    try {
      const image = await compressImage(file);
      const form = new FormData();
      form.append('amount', amount);
      form.append('bank', bank);
      form.append('declaration', 'true');
      form.append('image', image, 'deposit.jpg');

      const res = await fetch('/api/client/deposits', { method: 'POST', body: form });
      const result = await res.json();
      if (result.success) {
        setSuccess(result);
        setAmount('');
        setBank('');
        setFile(null);
        if (preview) URL.revokeObjectURL(preview);
        setPreview(null);
        setDeclaration(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
        fetchDeposits();
      } else {
        setSubmitError(
          result.reference
            ? `${result.error} (الطلب الأصلي: ${result.reference})`
            : result.error || 'فشل تقديم الإيداع',
        );
      }
    } catch {
      setSubmitError('حدث خطأ في الاتصال بالخادم');
    } finally {
      setSubmitting(false);
    }
  };

  const copyReference = async (reference) => {
    try {
      await navigator.clipboard.writeText(reference);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard unavailable — the reference stays visible on screen
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] space-y-4">
        <div className="w-12 h-12 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
        <p className="text-slate-400 font-medium">جاري تحميل بيانات الإيداعات...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="max-w-lg mx-auto p-6 mt-16">
        <div className="bg-amber-900/10 border border-amber-800/30 rounded-2xl p-8 flex flex-col items-center text-center space-y-4">
          <div className="w-16 h-16 bg-amber-900/20 rounded-full flex items-center justify-center text-amber-500">
            <InfoIcon size={32} />
          </div>
          <div className="space-y-2">
            <h3 className="text-amber-300 font-bold text-lg">تقديم الإيداعات غير متاح حاليًا</h3>
            <p className="text-amber-400 text-sm leading-relaxed">{error}</p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 w-full justify-center">
            <Link
              href="/client/balance"
              className="flex items-center justify-center gap-2 px-5 py-2.5 bg-amber-600 border border-amber-500/30 text-white rounded-xl hover:bg-amber-500 transition-all font-medium text-sm no-underline cursor-pointer w-full sm:w-auto"
            >
              العودة إلى رصيد الحساب
            </Link>
            <button
              onClick={fetchDeposits}
              className="flex items-center justify-center gap-2 px-5 py-2.5 bg-slate-700 text-white rounded-xl hover:bg-slate-600 transition-colors font-medium text-sm cursor-pointer"
            >
              <RefreshIcon size={16} />
              إعادة المحاولة
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto p-4 md:p-8 space-y-8 animate-in fade-in duration-500">
      {/* Header */}
      <div>
        <h1 className="text-2xl md:text-3xl font-bold text-white flex items-center gap-3">
          <div className="p-2 bg-emerald-900/30 text-emerald-400 rounded-xl">
            <NavBankIcon size={28} />
          </div>
          أرسل الإيداع لإدارة الحسابات
        </h1>
        <p className="text-slate-400 font-medium mt-2">
          قدّم إيداعًا جديدًا بالمبلغ والبنك وصورة الإيصال — سيتم مراجعته من قبل الإدارة واثباته في حسابك.
        </p>
      </div>

      {/* Success receipt */}
      {success && (
        <div className="bg-emerald-950/40 border border-emerald-500/40 rounded-2xl p-6 space-y-3">
          <h3 className="text-emerald-300 font-bold text-lg">تم استلام طلب الإيداع بنجاح</h3>
          <p className="text-emerald-200/80 text-sm">
            احتفظ برقمك المرجعي — هو إثبات تقديمك لدى المحاسبة حتى يتم تأكيد الإيداع وإدراجه في حسابك.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-2xl font-black tracking-wider text-white bg-slate-900 border border-emerald-500/30 rounded-xl px-4 py-2 ltr">
              {success.reference}
            </span>
            <button
              onClick={() => copyReference(success.reference)}
              className="px-4 py-2 bg-emerald-600 text-white rounded-xl hover:bg-emerald-500 transition-colors font-medium text-sm cursor-pointer"
            >
              {copied ? 'تم النسخ ✓' : 'نسخ الرقم'}
            </button>
          </div>
          <p className="text-slate-400 text-sm">
            المبلغ: <span className="text-white font-bold">{Number(success.amount).toLocaleString('ar-EG')} جنيه</span>
            {success.bank && (
              <>
                {' — '}
                البنك: <span className="text-white font-medium">{success.bank}</span>
              </>
            )}
            {' — '}
            الحساب: <span className="text-white font-medium">{success.linkedAccountName}</span>
          </p>
        </div>
      )}

      {/* Submission form — replaced by the gate notice until the
          office's paper declaration is approved */}
      {paperGate && !paperGate.depositsAllowed ? (
        <div className="bg-amber-900/10 border border-amber-700/40 rounded-2xl p-6 space-y-3">
          <h2 className="text-amber-300 font-bold text-lg">تقديم الإيداعات متوقف حتى اعتماد الإقرار الورقي</h2>
          <p className="text-amber-200/80 text-sm leading-relaxed">
            {paperGate.status === 'pending'
              ? 'إقرار مكتبكم قيد مراجعة إدارة الحسابات الآن — سيُفتح تقديم الإيداعات فور اعتماده.'
              : paperGate.status === 'rejected'
                ? `تم رفض الإقرار المرفوع${paperGate.reviewNote ? ` — السبب: ${paperGate.reviewNote}` : ''} — يرجى إعادة الرفع بعد التصحيح.`
                : 'لم يُرفع إقرار ورقي لحساب شركتكم بعد — اطبع القالب ووقّعه واختمه وارفعه من صفحة الإقرار الورقي.'}
          </p>
          <Link
            href="/client/declaration"
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-amber-600 text-white rounded-xl hover:bg-amber-500 transition-colors font-medium text-sm no-underline cursor-pointer"
          >
            الذهاب إلى صفحة الإقرار الورقي
          </Link>
        </div>
      ) : (
      <form
        onSubmit={submit}
        className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-5 md:p-6 space-y-5"
      >
        <h2 className="text-white font-bold text-lg flex items-center gap-2">
          <PlusIcon size={20} className="text-emerald-400" />
          إيداع جديد
        </h2>

        <div>
          <label htmlFor="deposit-amount" className="block text-slate-300 font-medium text-sm mb-2">
            مبلغ الإيداع (جنيه)
          </label>
          <input
            id="deposit-amount"
            type="number"
            inputMode="decimal"
            min="0.01"
            step="0.01"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="مثال: 15000"
            className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
          />
        </div>

        <div>
          <label htmlFor="deposit-bank" className="block text-slate-300 font-medium text-sm mb-2">
            البنك الذي أودعت فيه المبلغ
          </label>
          <select
            id="deposit-bank"
            required
            value={bank}
            onChange={(e) => setBank(e.target.value)}
            className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-emerald-500"
          >
            <option value="" disabled>
              اختر البنك
            </option>
            {banks.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-slate-300 font-medium text-sm mb-2">
            صورة إيصال الإيداع
          </label>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={onFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full border-2 border-dashed border-slate-600 hover:border-emerald-500 rounded-2xl p-6 flex flex-col items-center gap-2 text-slate-400 hover:text-emerald-300 transition-colors cursor-pointer"
          >
            <span className="text-3xl">📷</span>
            <span className="font-medium text-sm">التقط صورة الإيصال أو اخترها من المعرض</span>
            <span className="text-xs text-slate-500">JPG أو PNG أو WebP — بحد أقصى 5 ميجابايت</span>
          </button>
          {preview && (
            <div className="mt-4">
              <Image
                src={preview}
                alt="معاينة صورة الإيصال"
                width={640}
                height={480}
                unoptimized
                className="max-h-64 w-auto mx-auto rounded-xl border border-slate-700"
              />
              <p className="text-center text-slate-500 text-xs mt-2">
                {file?.name} — {(file.size / 1024).toFixed(0)} كيلوبايت
              </p>
            </div>
          )}
        </div>

        <label className="flex items-start gap-3 bg-slate-900/60 border border-slate-700/60 rounded-xl p-4 cursor-pointer">
          <input
            type="checkbox"
            checked={declaration}
            onChange={(e) => setDeclaration(e.target.checked)}
            className="mt-1 h-5 w-5 accent-emerald-500 shrink-0 cursor-pointer"
          />
          <span className="text-slate-300 text-sm leading-relaxed">
            {DECLARATION_TEXT}
          </span>
        </label>

        {submitError && (
          <p className="bg-rose-950/40 border border-rose-500/30 text-rose-300 rounded-xl px-4 py-3 text-sm">
            {submitError}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-3.5 bg-emerald-600 text-white rounded-xl hover:bg-emerald-500 transition-colors font-bold disabled:opacity-50 cursor-pointer"
        >
          {submitting ? 'جاري الإرسال...' : 'تقديم الإيداع'}
        </button>
      </form>
      )}

      {/* Own submissions */}
      <div className="space-y-4">
        <h2 className="text-white font-bold text-lg">إيداعاتي السابقة</h2>
        {deposits.length === 0 ? (
          <div className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-8 text-center">
            <p className="text-slate-400">لم تقدّم أي إيداع بعد — ستظهر إيداعاتك هنا فور تقديم أول إيداع.</p>
          </div>
        ) : (
          deposits.map((d) => {
            const status = STATUS[d.status] || STATUS.pending;
            return (
              <div
                key={d.reference}
                className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-white font-black tracking-wider ltr">{d.reference}</span>
                    <span className={`text-xs font-bold px-3 py-1 rounded-full border ${status.cls}`}>
                      {status.label}
                    </span>
                  </div>
                  <p className="text-slate-400 text-sm">
                    {Number(d.amount).toLocaleString('ar-EG')} جنيه
                    {d.bank ? ` — ${d.bank}` : ''} — {fmtDate(d.submittedAt)}
                  </p>
                  <p className="text-slate-500 text-xs">
                    {d.imageAvailable
                      ? `الصورة محفوظة حتى ${fmtDate(d.imageExpiresAt)}`
                      : 'انتهت مدة الاحتفاظ بالصورة (أسبوع)'}
                  </p>
                </div>
                <p className="text-slate-400 text-sm md:text-left">{d.linkedAccountName}</p>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
