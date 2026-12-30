"use client";

import React, { useState } from "react";
import { X, History, Pencil } from "lucide-react";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

// Transaction log — with inline editing of manual transactions.
// Editing (amount + type) is open with no time limit (Ashraf's final
// ruling, 2026-12-15, after first considering an 8-hour window).
// The original date is kept.
export default function TransactionModal({
  isOpen, selectedAccount, onClose, onEditTransaction }) {
  // The page remounts this modal on every open (key), so state starts
  // fresh from the account that was just clicked.
  const [transactions, setTransactions] = useState(
    () => selectedAccount?.transactions || [],
  );
  const [editingIndex, setEditingIndex] = useState(null);
  const [editAmount, setEditAmount] = useState("");
  const [editType, setEditType] = useState("addition");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  if (!isOpen || !selectedAccount) return null;

  const startEdit = (index, t) => {
    setEditingIndex(index);
    setEditAmount(String(t.amount ?? ""));
    setEditType(t.type === "deduction" ? "deduction" : "addition");
    setError(null);
  };

  const saveEdit = async () => {
    const amount = Number(editAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("أدخل مبلغًا صحيحًا أكبر من صفر");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await onEditTransaction(selectedAccount, editingIndex, {
        amount,
        type: editType,
      });
      if (result?.success) {
        // Prefer the server's copy: it carries the amanah number when
        // the edit turned an addition into a deduction.
        if (Array.isArray(result.transactions)) {
          setTransactions(result.transactions);
        } else {
          setTransactions((prev) =>
            prev.map((t, i) =>
              i === editingIndex ? { ...t, amount, type: editType } : t,
            ),
          );
        }
        setEditingIndex(null);
      } else {
        setError(result?.error || "فشل حفظ التعديل");
      }
    } catch {
      setError("حدث خطأ في الاتصال بالخادم");
    } finally {
      setSaving(false);
    }
  };

  // Newest first on screen; keep the original index for editing.
  const displayRows = transactions
    .map((t, index) => ({ t, index }))
    .reverse();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-slate-900 w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden border border-slate-800 animate-in zoom-in duration-300">
        <div className="p-6 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-blue-900/20 text-blue-400 rounded-xl">
              <History size={20} />
            </div>
            <div>
              <h3 className="font-bold text-white">
                سجل العمليات
              </h3>
              <p className="text-xs text-slate-500">
                {selectedAccount.account}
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

        <div className="p-6 max-h-[400px] overflow-y-auto">
          {transactions.length === 0 ? (
            <div className="text-center py-8 text-slate-400 text-sm italic">
              لا توجد عمليات مسجلة لهذا الحساب حتى الآن
            </div>
          ) : (
            <div className="space-y-4">
              {displayRows.map(({ t, index }) => (
                <div
                  key={index}
                  className="p-3 bg-slate-800/50 rounded-2xl border border-slate-800"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div
                        className={cn(
                          "w-2 h-2 rounded-full",
                          t.type === "addition"
                            ? "bg-green-500"
                            : "bg-red-500",
                        )}
                      ></div>
                      <div>
                        <p className="text-sm font-bold text-white">
                          {t.type === "addition"
                            ? "إضافة رصيد"
                            : "تخصيم رصيد"}
                        </p>
                        <p className="text-[10px] text-slate-500">
                          {new Date(t.date).toLocaleString("ar-EG")}
                          {t.createdBy ? ` — ${t.createdBy}` : ""}
                          {t.amanahNumber
                            ? ` — رقم الأمانة: ${t.amanahNumber}`
                            : ""}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div
                        className={cn(
                          "font-mono font-bold",
                          t.type === "addition"
                            ? "text-green-600"
                            : "text-red-600",
                        )}
                      >
                        {t.type === "addition" ? "+" : "-"}
                        {t.amount.toLocaleString()}
                      </div>
                      {onEditTransaction && editingIndex !== index && (
                        <button
                          onClick={() => startEdit(index, t)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-sky-400 hover:bg-slate-800 transition-colors cursor-pointer"
                          title="تعديل المعاملة"
                        >
                          <Pencil size={13} />
                        </button>
                      )}
                    </div>
                  </div>

                  {editingIndex === index && (
                    <div className="mt-3 pt-3 border-t border-slate-700/60">
                      <div className="flex items-center gap-2">
                        <select
                          value={editType}
                          onChange={(e) => setEditType(e.target.value)}
                          className="bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-2 text-white text-sm font-bold focus:outline-none focus:border-sky-500 cursor-pointer"
                        >
                          <option value="addition">إضافة رصيد</option>
                          <option value="deduction">تخصيم رصيد</option>
                        </select>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          dir="ltr"
                          value={editAmount}
                          onChange={(e) => setEditAmount(e.target.value)}
                          className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white text-sm font-bold text-left focus:outline-none focus:border-sky-500"
                        />
                        <button
                          onClick={saveEdit}
                          disabled={saving}
                          className="px-3.5 py-2 rounded-xl bg-sky-500 text-white text-sm font-bold hover:bg-sky-400 transition-colors disabled:opacity-40 border-none cursor-pointer shrink-0"
                        >
                          {saving ? "جارٍ الحفظ…" : "حفظ"}
                        </button>
                        <button
                          onClick={() => setEditingIndex(null)}
                          disabled={saving}
                          className="px-3 py-2 rounded-xl bg-slate-800 text-slate-300 text-sm font-bold hover:bg-slate-700 transition-colors disabled:opacity-40 border-none cursor-pointer shrink-0"
                        >
                          إلغاء
                        </button>
                      </div>
                      {error && (
                        <p className="text-rose-300 text-xs mt-2 mb-0">{error}</p>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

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
