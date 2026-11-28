"use client";

import React from "react";
import { Ban, Undo2, X } from "lucide-react";

/**
 * The single popup shown when the owner clicks the exclude/include icon
 * on an account. One popup per click, nothing stacked behind it.
 *
 * Excluding only records the account code in the exclusion list (stored
 * in the database) so future uploads skip it. It never deletes the
 * account's current copy from the database at click time.
 */
export default function ExcludeConfirmModal({
  account,
  excluded = false,
  busy = false,
  onConfirm,
  onCancel,
}) {
  if (!account) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-sm bg-slate-900 rounded-3xl shadow-xl border border-slate-700 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-800 flex items-center gap-2">
          {excluded ? (
            <Undo2 size={17} className="text-emerald-400" />
          ) : (
            <Ban size={17} className="text-amber-400" />
          )}
          <h3 className="font-bold text-slate-100 text-sm">
            {excluded ? "إدراج الحساب مرة أخرى" : "استثناء الحساب من الرفع"}
          </h3>
          <button
            onClick={onCancel}
            className="ms-auto p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
            title="إغلاق"
          >
            <X size={15} />
          </button>
        </div>

        <div className="px-5 py-4 space-y-2">
          <p className="text-sm font-semibold text-slate-200">
            {account.account}
          </p>
          {account.accountCode && (
            <p className="text-[11px] font-mono text-slate-500">
              {account.accountCode}
            </p>
          )}
          <p className="text-xs leading-relaxed text-slate-400">
            {excluded
              ? "سيتم رفع هذا الحساب إلى قاعدة البيانات مرة أخرى ابتداءً من الرفعة القادمة."
              : "سيتم حفظ كود العميل في قائمة الاستثناء، ولن يُرفع إلى قاعدة البيانات في الرفعات القادمة. النسخة الحالية في قاعدة البيانات ستظل كما هي ولن تُحذف الآن."}
          </p>
        </div>

        <div className="px-5 py-4 border-t border-slate-800 flex gap-2">
          <button
            onClick={onConfirm}
            disabled={busy}
            className={`flex-1 px-4 py-2 text-sm font-bold text-white rounded-xl disabled:opacity-50 transition-colors ${
              excluded
                ? "bg-emerald-600 hover:bg-emerald-500"
                : "bg-amber-600 hover:bg-amber-500"
            }`}
          >
            {busy
              ? "جاري الحفظ…"
              : excluded
                ? "تأكيد الإدراج"
                : "تأكيد الاستثناء"}
          </button>
          <button
            onClick={onCancel}
            disabled={busy}
            className="px-4 py-2 text-sm font-bold text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-xl disabled:opacity-50 transition-colors"
          >
            إلغاء
          </button>
        </div>
      </div>
    </div>
  );
}
