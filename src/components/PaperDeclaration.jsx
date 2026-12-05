'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';

import { InfoIcon, RefreshIcon, NavFileTextIcon } from './Icons';

function fmtDate(value) {
  try {
    return format(new Date(value), 'dd MMMM yyyy - HH:mm', { locale: ar });
  } catch {
    return '';
  }
}

const STATUS_META = {
  none: { label: 'لم يُرفع بعد', cls: 'bg-slate-500/15 text-slate-300 border-slate-500/30' },
  pending: { label: 'قيد مراجعة إدارة الحسابات', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  approved: { label: 'معتمد — تقديم الإيداعات مفتوح', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  rejected: { label: 'مرفوض — يحتاج إعادة رفع', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
};

export default function PaperDeclaration() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState(null);
  const [uploaded, setUploaded] = useState(false);
  const fileRef = useRef(null);

  const fetchStatus = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/client/declaration');
      const result = await res.json();
      if (result.success) setData(result);
      else setError(result.error || 'فشل في جلب حالة الإقرار');
    } catch {
      setError('حدث خطأ في الاتصال بالخادم');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(fetchStatus, 0);
    return () => clearTimeout(timer);
  }, []);

  const pickFile = (f) => {
    setFile(f || null);
    setUploadError(null);
    setUploaded(false);
    setPreview(f ? URL.createObjectURL(f) : null);
  };

  const upload = async () => {
    if (!file) {
      setUploadError('اختر صورة الإقرار أولاً');
      return;
    }
    setUploading(true);
    setUploadError(null);
    try {
      const form = new FormData();
      form.append('image', file, 'declaration.jpg');
      const res = await fetch('/api/client/declaration', { method: 'POST', body: form });
      const result = await res.json();
      if (!result.success) {
        setUploadError(result.error || 'فشل رفع الصورة');
        return;
      }
      setUploaded(true);
      setFile(null);
      setPreview(null);
      await fetchStatus();
    } catch {
      setUploadError('حدث خطأ في الاتصال بالخادم');
    } finally {
      setUploading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] space-y-4">
        <div className="w-12 h-12 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
        <p className="text-slate-400 font-medium">جاري تحميل حالة الإقرار الورقي...</p>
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
          <p className="text-amber-400 text-sm leading-relaxed">{error}</p>
          <button
            onClick={fetchStatus}
            className="flex items-center gap-2 px-5 py-2.5 bg-slate-700 text-white rounded-xl hover:bg-slate-600 transition-colors font-medium text-sm cursor-pointer"
          >
            <RefreshIcon size={16} />
            إعادة المحاولة
          </button>
        </div>
      </div>
    );
  }

  const d = data.declaration;
  const meta = STATUS_META[d.status] || STATUS_META.none;

  return (
    <div className="max-w-4xl mx-auto p-4 md:p-8 space-y-8 animate-in fade-in duration-500">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold text-white flex items-center gap-3">
          <div className="p-2 bg-blue-900/30 text-blue-400 rounded-xl">
            <NavFileTextIcon size={28} />
          </div>
          الإقرار الورقي
        </h1>
        <p className="text-slate-400 font-medium mt-2">{data.linkedAccountName}</p>
      </div>

      <div className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-5 md:p-6 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-white font-bold">حالة إقرار مكتبكم:</span>
          <span className={`text-xs font-bold px-3 py-1 rounded-full border ${meta.cls}`}>{meta.label}</span>
        </div>
        {d.status === 'approved' && (
          <p className="text-slate-400 text-sm">
            اعتمده {d.reviewedBy} في {fmtDate(d.reviewedAt)} —{' '}
            {d.originalReceived
              ? `تم استلام الأصل الورقي في ${fmtDate(d.originalReceivedAt)}.`
              : 'بانتظار تسليم الأصل الورقي للشركة.'}
          </p>
        )}
        {d.status === 'pending' && (
          <p className="text-slate-400 text-sm">رُفع بواسطة {d.uploadedByUsername} في {fmtDate(d.uploadedAt)} — تقديم الإيداعات يفتح فور الاعتماد.</p>
        )}
        {d.status === 'rejected' && d.reviewNote && (
          <p className="text-rose-300 text-sm">سبب الرفض: {d.reviewNote} — صحّح المطلوب وارفع صورة جديدة.</p>
        )}
        {d.status === 'none' && (
          <p className="text-slate-400 text-sm leading-relaxed">
            إقرار ورقي واحد يوقّعه صاحب المكتب أو المفوّض عنه ويُختم بختم المكتب، ويغطي كل حسابات الدخول التابعة لحساب شركتكم. لا يمكن تقديم أي إيداع قبل اعتماده من إدارة الحسابات.
          </p>
        )}
      </div>

      <div className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-5 md:p-6 space-y-4">
        <h2 className="text-white font-bold text-lg">الخطوات</h2>
        <ol className="space-y-2 text-slate-300 text-sm leading-relaxed list-none">
          <li>١ — اطبع قالب الإقرار من الزر بالأسفل (بيانات مكتبكم مطبوعة عليه جاهزة).</li>
          <li>٢ — املأ البيانات بخط اليد (الاسم والصفة والرقم القومي ورقم الهاتف)، ووقّع، واختم بختم المكتب.</li>
          <li>٣ — صوّر الورقة كاملة بوضوح وارفع صورتها من هنا.</li>
          <li>٤ — بعد الاعتماد، سلّم أصل الورقة للشركة — الصورة وحدها لا تغني عن الأصل.</li>
        </ol>
        <Link
          href="/client/declaration/print"
          target="_blank"
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-500 transition-colors font-medium text-sm no-underline cursor-pointer"
        >
          طباعة قالب الإقرار
        </Link>
      </div>

      {d.hasImage && (
        <div className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-5 md:p-6 space-y-3">
          <h2 className="text-white font-bold text-lg">الصورة المرفوعة حاليًا</h2>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/api/client/declaration/image"
            alt="صورة الإقرار الورقي المرفوعة"
            className="rounded-xl border border-slate-700/60 max-h-[420px] w-auto mx-auto"
          />
        </div>
      )}

      <div className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-5 md:p-6 space-y-4">
        <h2 className="text-white font-bold text-lg">{d.status === 'none' ? 'رفع صورة الإقرار' : 'رفع صورة جديدة'}</h2>
        {d.status === 'approved' && (
          <p className="text-amber-300 text-sm">تنبيه: رفع صورة جديدة يعيد الإقرار إلى «قيد المراجعة» ويوقف تقديم الإيداعات حتى يُعتمد من جديد — لا تفعل ذلك إلا عند الحاجة (تغيّر الختم أو المفوّض أو رقم الهاتف).</p>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => pickFile(e.target.files?.[0])}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="w-full border-2 border-dashed border-slate-600 rounded-xl py-6 text-slate-300 hover:border-blue-500 hover:text-white transition-colors cursor-pointer bg-transparent"
        >
          {file ? file.name : 'اضغط لاختيار صورة الإقرار (JPG أو PNG أو WebP — حتى 5 ميجابايت)'}
        </button>
        {preview && (
          <div className="relative h-56 rounded-xl overflow-hidden border border-slate-700/60">
            <Image src={preview} alt="معاينة الإقرار" fill className="object-contain" unoptimized />
          </div>
        )}
        {uploadError && (
          <p className="bg-rose-950/40 border border-rose-500/30 text-rose-300 rounded-xl px-4 py-3 text-sm">{uploadError}</p>
        )}
        {uploaded && (
          <p className="bg-emerald-950/40 border border-emerald-500/30 text-emerald-300 rounded-xl px-4 py-3 text-sm">تم رفع الإقرار — بانتظار مراجعة إدارة الحسابات.</p>
        )}
        <button
          type="button"
          onClick={upload}
          disabled={uploading || !file}
          className="w-full py-3 bg-emerald-600 text-white rounded-xl font-bold hover:bg-emerald-500 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          {uploading ? 'جاري الرفع...' : 'رفع الإقرار'}
        </button>
      </div>
    </div>
  );
}
