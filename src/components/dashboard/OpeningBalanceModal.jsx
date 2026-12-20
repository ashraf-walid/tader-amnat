"use client";

import React, { useState, useEffect } from "react";
import { X, Wallet } from "lucide-react";

function fmtMoney(n) {
  return Number(n || 0).toLocaleString("ar-EG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

// ─── Opening balance for the consolidated balance — owner ashraf only ─────────────
// Opened from a small standalone button in the client row (Ashraf, 2026-12-15) — no longer
// inside the «سجل العمليات» modal. The API itself rejects anyone other than ashraf.
// Reads the current value and the server-computed suggestion: the suggestion is
// the figure that makes the «الرصيد المجمع» match the current trial-balance figure immediately.
function OpeningBalanceEditor({ account }) {
  const accountCode = account?.accountCode ? String(account.accountCode) : "";
  const [loading, setLoading] = useState(true);
  const [current, setCurrent] = useState(null);
  const [suggestion, setSuggestion] = useState(null);
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `/api/admin/opening-balance?accountCode=${encodeURIComponent(accountCode)}`,
        );
        const result = await res.json();
        if (cancelled) return;
        if (result.success) {
          setCurrent(result.openingBalance);
          setSuggestion(result.suggestion || null);
          setValue(
            result.openingBalance !== null && result.openingBalance !== undefined
              ? String(result.openingBalance)
              : result.suggestion
                ? String(result.suggestion.suggestedOpening)
                : "",
          );
        } else {
          setError(result.error || "تعذر جلب الرصيد الافتتاحي");
        }
      } catch {
        if (!cancelled) setError("حدث خطأ في الاتصال بالخادم");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [accountCode]);

  const save = async () => {
    const amount = Number(value);
    if (value === "" || !Number.isFinite(amount)) {
      setError("أدخل قيمة رقمية صحيحة للرصيد الافتتاحي");
      return;
    }
    setSaving(true);
    setError(null);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/opening-balance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountCode, amount }),
      });
      const result = await res.json();
      if (result.success) {
        setCurrent(result.openingBalance);
        setMsg("تم حفظ الرصيد الافتتاحي — هيظهر في «الرصيد المجمع» للعميل فورًا");
      } else {
        setError(result.error || "فشل في الحفظ");
      }
    } catch {
      setError("حدث خطأ في الاتصال بالخادم");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="px-6 py-5">
      {loading ? (
        <p className="text-slate-400 text-sm m-0">جارٍ التحميل…</p>
      ) : (
        <>
          <p className="text-xs text-slate-400 m-0">
            الحالي:{" "}
            <strong className="text-slate-200">
              {current === null ? "غير محدد (الكشف يبدأ من صفر)" : `${fmtMoney(current)} جنيه`}
            </strong>
            {" · "}موجب = العميل له رصيد عند الشركة، سالب = العميل مديون.
          </p>

          {suggestion && (
            <div className="mt-3 bg-blue-900/20 border border-blue-500/25 rounded-xl px-3.5 py-3">
              <p className="text-xs text-blue-200 m-0 leading-relaxed">
                المقترح للمطابقة مع الميزان الآن:{" "}
                <strong className="text-white text-sm">{fmtMoney(suggestion.suggestedOpening)} جنيه</strong>
                <br />
                <span className="text-blue-300/80">
                  رصيد الميزان الحالي {fmtMoney(suggestion.trialSigned)} − صافي حركات التطبيق
                  (إيداعات {fmtMoney(suggestion.depositsTotal)} − فواتير {fmtMoney(suggestion.deductionsTotal)})
                </span>
              </p>
              <button
                onClick={() => setValue(String(suggestion.suggestedOpening))}
                className="mt-2 px-3 py-1.5 rounded-lg bg-blue-500/20 text-blue-200 text-xs font-bold hover:bg-blue-500/30 transition-colors border border-blue-500/30 cursor-pointer"
              >
                استخدام المقترح
              </button>
            </div>
          )}

          <div className="flex items-center gap-2 mt-3">
            <input
              type="number"
              step="0.01"
              dir="ltr"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="0.00"
              className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-white text-sm font-bold text-left focus:outline-none focus:border-blue-500"
            />
            <button
              onClick={save}
              disabled={saving}
              className="px-4 py-2.5 rounded-xl bg-sky-500 text-white text-sm font-bold hover:bg-sky-400 transition-colors disabled:opacity-40 border-none cursor-pointer shrink-0"
            >
              {saving ? "جارٍ الحفظ…" : "حفظ"}
            </button>
          </div>

          {msg && <p className="text-emerald-300 text-xs mt-2 mb-0">{msg}</p>}
          {error && <p className="text-rose-300 text-xs mt-2 mb-0">{error}</p>}
        </>
      )}
    </div>
  );
}

export default function OpeningBalanceModal({ account, onClose }) {
  if (!account) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-slate-900 w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden border border-slate-800 animate-in zoom-in duration-300">
        <div className="p-6 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-blue-900/20 text-blue-400 rounded-xl">
              <Wallet size={20} />
            </div>
            <div>
              <h3 className="font-bold text-white">
                الرصيد الافتتاحي — الرصيد المجمع
              </h3>
              <p className="text-xs text-slate-500">
                {account.account}
                <span className="text-slate-600"> (يظهر لك فقط)</span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-slate-800 rounded-full transition-colors"
          >
            <X size={20} className="text-slate-400" />
          </button>
        </div>

        <OpeningBalanceEditor account={account} />

        <div className="p-6 bg-slate-800/30 border-t border-slate-800">
          <button
            onClick={onClose}
            className="w-full py-3 bg-slate-900 border border-slate-800 rounded-xl font-bold text-sm hover:bg-slate-800 transition-colors"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
}
