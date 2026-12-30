"use client";

import React, { useState, memo } from "react";
import { Check, History, Copy, Ban, Undo2, Wallet } from "lucide-react";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import { formatLargeNumber, getFullNumberTooltip } from "@/lib/formatUtils";
import { isAccountExcluded } from "@/lib/excludedAccounts";
import { expandAmanahRows } from "@/lib/amanahNumber";

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

// One account card, memoized for the same reason as the table row:
// typing in search or in one amount field must not re-render every
// other card. Props stay stable for untouched accounts.
const AccountCardItem = memo(function AccountCardItem({
  item,
  amanahNumber,
  pending,
  updateManualValue,
  commitChanges,
  setSelectedAccount,
  setIsHistoryOpen,
  isOwner,
  isAshraf,
  onOpenOpeningBalance,
  excluded,
  onToggleExclude,
}) {
  const [copied, setCopied] = useState(false);

  const handleCopyCode = (e) => {
    e.stopPropagation();
    navigator.clipboard.writeText(item.accountCode || "");
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const historyAddition = (item.transactions || [])
    .filter((t) => t.type === "addition")
    .reduce((sum, t) => sum + t.amount, 0);
  const historyDeduction = (item.transactions || [])
    .filter((t) => t.type === "deduction")
    .reduce((sum, t) => sum + t.amount, 0);
  const addition = pending.manualAddition || 0;
  const deduction = pending.manualDeduction || 0;
  const baseBalance =
    (item.closingBalance?.debit || 0) -
    (item.closingBalance?.credit || 0);
  const openingBalanceVal =
    (item.openingBalance?.debit || 0) -
    (item.openingBalance?.credit || 0);
  const movementCredit = item.totals?.credit || 0;
  const movementDebit = item.totals?.debit || 0;

  const finalBalance =
    baseBalance +
    historyAddition +
    addition -
    (historyDeduction + deduction);
  const hasChanges = addition > 0 || deduction > 0;
  const transactionCount = (item.transactions || []).length;

  return (
    <div
    className={cn(
      "p-4 space-y-4",
      hasChanges && "bg-blue-900/5",
    )}
  >
    <div
      className="flex justify-between items-start"
      onClick={() => {
        setSelectedAccount(item);
        setIsHistoryOpen(true);
      }}
    >
      <div className="space-y-1">
        <h4 className="font-bold text-white leading-tight">
          {item.account}
        </h4>
        <button
          onClick={handleCopyCode}
          className={cn(
            "group/btn relative px-2 py-0.5 w-fit text-[10px] font-bold rounded uppercase tracking-wider cursor-pointer transition-all duration-200 flex items-center gap-1",
            copied
              ? "bg-emerald-900/30 text-emerald-400 scale-[1.05]"
              : "bg-slate-800 text-slate-500 hover:bg-sky-900/20 hover:text-sky-400"
          )}
        >
          {copied ? (
            <>
              <Check size={10} className="text-emerald-500" />
              <span>تم</span>
            </>
          ) : (
            <>
              <span>{item.accountCode || "---"}</span>
              <Copy size={9} className="opacity-80 group-hover/btn:opacity-70 transition-opacity duration-150" />
            </>
          )}
        </button>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span
            className="text-[9px] font-bold px-1.5 py-0.5 bg-slate-800 text-slate-400 rounded border border-slate-700"
            title={getFullNumberTooltip(openingBalanceVal)}
          >
            سابق: {formatLargeNumber(openingBalanceVal)}
          </span>
          <span
            className="text-[9px] font-bold px-1.5 py-0.5 bg-green-900/10 text-green-500 rounded border border-green-900/20"
            title={getFullNumberTooltip(movementDebit)}
          >
            إيداع: +{formatLargeNumber(movementDebit)}
          </span>
          <span
            className="text-[9px] font-bold px-1.5 py-0.5 bg-orange-900/10 text-orange-500 rounded border border-orange-900/20"
            title={getFullNumberTooltip(movementCredit)}
          >
            سحب: -{formatLargeNumber(movementCredit)}
          </span>
          {amanahNumber && (
            <span className="text-[9px] font-bold px-1.5 py-0.5 bg-amber-900/10 text-amber-400 rounded border border-amber-900/20">
              رقم الأمانة: {amanahNumber}
            </span>
          )}
        </div>
      </div>
      <div className="flex items-center gap-2">
        {excluded && (
          <span className="bg-slate-800/70 text-slate-400 text-[10px] px-1.5 py-0.5 rounded flex items-center gap-1">
            <Ban size={10} className="text-amber-500/70" />
            مستثنى
          </span>
        )}
        {isAshraf && onOpenOpeningBalance && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onOpenOpeningBalance(item);
            }}
            className="p-2 -m-1 rounded cursor-pointer transition-all flex items-center text-slate-500 hover:text-sky-400"
            title="الرصيد الافتتاحي — الرصيد المجمع (يظهر لك فقط)"
          >
            <Wallet size={13} />
          </button>
        )}
        {isOwner && onToggleExclude && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onToggleExclude(item);
            }}
            className={cn(
              "p-2 -m-1 rounded cursor-pointer transition-all flex items-center",
              excluded
                ? "text-emerald-500/80 hover:text-emerald-400"
                : "text-slate-500 hover:text-amber-400"
            )}
            title={
              excluded
                ? "إدراج الحساب مرة أخرى في الرفع إلى قاعدة البيانات"
                : "استثناء الحساب من الرفع إلى قاعدة البيانات"
            }
          >
            {excluded ? <Undo2 size={13} /> : <Ban size={13} />}
          </button>
        )}
        {transactionCount > 0 && (
          <span className="bg-blue-900/30 text-blue-400 text-[10px] px-1.5 py-0.5 rounded flex items-center gap-1">
            <History size={10} />
            {transactionCount}
          </span>
        )}
        <div
          className={cn(
            "px-3 py-1 rounded text-lg font-bold font-mono",
            finalBalance > 0
              ? "text-green-600"
              : "text-red-500",
          )}
          title={getFullNumberTooltip(finalBalance)}
        >
          {formatLargeNumber(finalBalance)}
        </div>
      </div>
    </div>

    <div className="grid grid-cols-2 gap-3 items-end">
      <div className="space-y-1">
        <span className="text-[10px] font-bold text-blue-600 uppercase">
          إضافة (+)
        </span>
        <input
          type="number"
          placeholder="0"
          value={pending.manualAddition || ""}
          onChange={(e) =>
            updateManualValue(
              item.accountCode,
              "manualAddition",
              e.target.value,
            )
          }
          className="w-full p-2 text-center text-sm font-mono text-blue-400 bg-blue-900/10 border border-blue-900/30 rounded-xl focus:outline-none"
        />
      </div>
      <div className="space-y-1">
        <span className="text-[10px] font-bold text-red-600 uppercase">
          خصم (-)
        </span>
        <input
          type="number"
          placeholder="0"
          value={pending.manualDeduction || ""}
          onChange={(e) =>
            updateManualValue(
              item.accountCode,
              "manualDeduction",
              e.target.value,
            )
          }
          className="w-full p-2 text-center text-sm font-mono text-red-400 bg-red-900/10 border border-red-900/30 rounded-xl focus:outline-none"
        />
        <input
          type="number"
          placeholder="رقم أمانة؟ (اختياري)"
          title="رقم أمانة مخصص — اتركه فارغًا ليأخذ الرقم التالي في التسلسل"
          value={pending.amanahNumber || ""}
          onChange={(e) =>
            updateManualValue(item.accountCode, "amanahNumber", e.target.value)
          }
          className="w-full mt-1 p-2 text-center text-xs font-mono text-amber-400 bg-amber-900/10 border border-amber-900/30 rounded-xl focus:outline-none"
        />
      </div>
    </div>

    {hasChanges && (
      <button
        onClick={() => commitChanges(item.accountCode)}
        className="w-full py-2.5 bg-green-600 text-white rounded-xl font-bold text-sm shadow-lg shadow-green-500/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
      >
        <Check size={16} /> حفظ التعديلات
      </button>
    )}
  </div>
  );
});

const EMPTY_PENDING = {};

export default memo(function AccountCard({
  filteredData,
  pendingChanges,
  updateManualValue,
  commitChanges,
  setSelectedAccount,
  setIsHistoryOpen,
  isOwner = false,
  isAshraf = false,
  onOpenOpeningBalance,
  excludedAccounts = [],
  onToggleExclude,
}) {
  return (
    <div className="md:hidden divide-y divide-slate-800">
      {expandAmanahRows(filteredData).map(({ item, amanahNumber }, idx) => (
        <AccountCardItem
          key={`${item.accountCode || item._id || item.account || idx}:${amanahNumber ?? "none"}`}
          item={item}
          amanahNumber={amanahNumber}
          pending={pendingChanges[item.accountCode] || EMPTY_PENDING}
          updateManualValue={updateManualValue}
          commitChanges={commitChanges}
          setSelectedAccount={setSelectedAccount}
          setIsHistoryOpen={setIsHistoryOpen}
          isOwner={isOwner}
          isAshraf={isAshraf}
          onOpenOpeningBalance={onOpenOpeningBalance}
          excluded={isAccountExcluded(item, excludedAccounts)}
          onToggleExclude={onToggleExclude}
        />
      ))}
    </div>
  );
});
