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

// One account row, memoized: typing in the search box or in one
// account's amount field must not re-render every other row. That
// only holds while the props stay stable — `item` and `pending` keep
// their identity for untouched accounts, and the callbacks are
// stable (see page.js / usePendingChanges).
const AccountRow = memo(function AccountRow({
  item,
  amanahNumber,
  accountKey,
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
  // One amanah number per row (Ashraf, 2026-12-30): an account
  // deducted twice appears twice, once at each number's place in
  // the sequence — see expandAmanahRows.

  return (
    <tr
      className={cn(
        "group hover:bg-slate-800/30 border-r-4 transition-colors",
        hasChanges
          ? "border-r-blue-500 bg-blue-900/5"
          : "border-r-transparent",
      )}
    >
      <td
        className="px-4 py-4 max-w-80 cursor-pointer group/cell"
        onClick={() => {
          setSelectedAccount(item);
          setIsHistoryOpen(true);
        }}
      >
        <div className="flex flex-col gap-1 overflow-hidden">
          <div className="font-semibold text-white flex items-center gap-2 group-hover/cell:text-blue-400 transition-colors">
            <span
              className="truncate whitespace-nowrap"
              title={item.account}
            >
              {item.account}
            </span>
            {transactionCount > 0 && (
              <span className="shrink-0 text-[10px] px-1.5 py-0.5 bg-blue-900/30 rounded text-blue-400 flex items-center gap-1">
                <History size={10} />
                {transactionCount}
              </span>
            )}
            {excluded && (
              <span className="shrink-0 text-[10px] px-1.5 py-0.5 bg-slate-800/70 rounded text-slate-400 flex items-center gap-1">
                <Ban size={10} className="text-amber-500/70" />
                مستثنى
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={handleCopyCode}
              className={cn(
                "group/btn relative px-2 py-0.5 w-fit text-[10px] font-bold rounded uppercase tracking-wider cursor-pointer transition-all duration-200 flex items-center gap-1",
                copied
                  ? "bg-emerald-900/30 text-emerald-400 scale-[1.05]"
                  : "bg-slate-800 text-slate-500 hover:bg-sky-900/20 hover:text-sky-400"
              )}
              title="انقر لنسخ كود العميل"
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
            {isAshraf && onOpenOpeningBalance && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenOpeningBalance(item);
                }}
                className="p-1 w-fit rounded cursor-pointer transition-all flex items-center text-slate-500 hover:text-sky-400 hover:bg-slate-800"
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
                  "p-1 w-fit rounded cursor-pointer transition-all flex items-center",
                  excluded
                    ? "text-emerald-500/80 hover:text-emerald-400 hover:bg-emerald-900/20"
                    : "text-slate-600 hover:text-amber-400 hover:bg-slate-800 opacity-0 group-hover:opacity-100 focus:opacity-100"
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
          </div>
        </div>
      </td>

      <td className="px-4 py-4 text-center font-mono text-sm whitespace-nowrap">
        {amanahNumber ? (
          <span className="px-2 py-0.5 rounded bg-amber-900/20 text-amber-400 font-bold">
            {amanahNumber}
          </span>
        ) : (
          <span className="text-slate-700">—</span>
        )}
      </td>

      <td className="px-4 py-4 text-center font-mono text-sm whitespace-nowrap">
        <span
          className={cn(
            "px-2 py-0.5 rounded",
            openingBalanceVal > 0
              ? "text-slate-400"
              : "text-red-400 bg-red-950/20",
          )}
          title={getFullNumberTooltip(openingBalanceVal)}
        >
          {formatLargeNumber(openingBalanceVal)}
        </span>
      </td>

      <td className="px-4 py-4 text-center font-mono text-sm whitespace-nowrap">
        <span
          className={cn(
            "px-2 py-0.5 rounded",
            movementDebit > 0
              ? "text-green-400 bg-green-900/20"
              : "text-slate-700",
          )}
          title={getFullNumberTooltip(movementDebit)}
        >
          {movementDebit > 0 ? "+" : ""}
          {formatLargeNumber(movementDebit)}
        </span>
      </td>

      <td className="px-4 py-4 text-center font-mono text-sm whitespace-nowrap">
        <span
          className={cn(
            "px-2 py-0.5 rounded",
            movementCredit > 0
              ? "text-orange-500 bg-orange-950/20"
              : "text-slate-700",
          )}
          title={getFullNumberTooltip(movementCredit)}
        >
          {movementCredit > 0 ? "-" : ""}
          {formatLargeNumber(movementCredit)}
        </span>
      </td>

      <td className="px-4 py-4 text-center">
        <input
          type="number"
          placeholder="0"
          value={pending.manualAddition || ""}
          onChange={(e) =>
            updateManualValue(
              accountKey,
              "manualAddition",
              e.target.value,
            )
          }
          className="w-24 px-2 py-1 text-center text-sm font-mono text-blue-400 bg-blue-900/10 border border-blue-900/30 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 no-spinner"
        />
      </td>
      <td className="px-4 py-4 text-center">
        <input
          type="number"
          placeholder="0"
          value={pending.manualDeduction || ""}
          onChange={(e) =>
            updateManualValue(
              accountKey,
              "manualDeduction",
              e.target.value,
            )
          }
          className="w-24 px-2 py-1 text-center text-sm font-mono text-red-400 bg-red-900/10 border border-red-900/30 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500/20 no-spinner"
        />
        <input
          type="number"
          placeholder="رقم أمانة؟"
          title="رقم أمانة مخصص (اختياري) — اتركه فارغًا ليأخذ الرقم التالي في التسلسل. لو كتبت رقمًا مستخدمًا، الأمانات من عنده تترحل رقمًا لقدام"
          value={pending.amanahNumber || ""}
          onChange={(e) =>
            updateManualValue(accountKey, "amanahNumber", e.target.value)
          }
          className="w-24 mt-1 px-2 py-1 text-center text-xs font-mono text-amber-400 bg-amber-900/10 border border-amber-900/30 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/20 no-spinner"
        />
      </td>
      <td className="w-28 text-center">
        {hasChanges && (
          <button
            onClick={() => commitChanges(accountKey)}
            className="px-2 py-1 bg-green-600 text-white rounded-lg shadow-sm flex items-center gap-1 mx-auto text-xs"
          >
            <Check size={12} /> حفظ
          </button>
        )}
      </td>
      <td className="px-4 py-4 text-left font-bold font-mono whitespace-nowrap">
        <div
          className={cn(
            "inline-block px-3 py-1 rounded-lg text-lg",
            finalBalance > 0
              ? "bg-green-600 text-white"
              : "bg-red-600 text-white shadow-lg",
          )}
          title={getFullNumberTooltip(finalBalance)}
        >
          {formatLargeNumber(finalBalance)}
        </div>
      </td>
    </tr>
  );
});

const EMPTY_PENDING = {};

export default memo(function AccountsTable({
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
    <div className="hidden md:block overflow-x-auto">
      <table className="w-full">
        <thead>
          <tr className="bg-slate-800/50 text-slate-400 text-sm">
            <th className="px-4 py-4 text-right font-medium">
              العميل / الحساب
            </th>
            <th className="px-4 py-4 text-center font-medium text-amber-500">
              رقم الأمانة
            </th>
            <th className="px-4 py-4 text-center font-medium">
              الرصيد الإفتتاحي
            </th>
            <th className="px-4 py-4 text-center font-medium text-green-600">
              دائن
            </th>
            <th className="px-4 py-4 text-center font-medium text-orange-600">
              مدين
            </th>
            <th className="px-4 py-4 text-center font-medium text-blue-600">
              إضافة مبلغ (+)
            </th>
            <th className="px-4 py-4 text-center font-medium text-red-600">
              تخصيم مبلغ (-)
            </th>
            <th className="px-4 py-4 text-center w-4"></th>
            <th className="px-4 py-4 text-left font-medium">
              الرصيد النهائي
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-800">
          {expandAmanahRows(filteredData).map(({ item, amanahNumber }, idx) => {
            const accountKey =
              item.accountCode || item._id || item.account || idx;
            return (
              <AccountRow
                key={`${accountKey}:${amanahNumber ?? "none"}`}
                item={item}
                amanahNumber={amanahNumber}
                accountKey={accountKey}
                pending={pendingChanges[accountKey] || EMPTY_PENDING}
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
            );
          })}
        </tbody>
      </table>
    </div>
  );
});
