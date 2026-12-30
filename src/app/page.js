"use client";

import React, { useState, useMemo, useCallback, useEffect, useRef } from "react";
import Link from "next/link";
import { Search, ShieldOff, FileText } from "lucide-react";
import DashboardHeader from "@/components/dashboard/DashboardHeader";
import SearchBar from "@/components/dashboard/SearchBar";
import AccountsTable from "@/components/dashboard/AccountsTable";
import AccountCard from "@/components/dashboard/AccountCard";
import TransactionModal from "@/components/dashboard/TransactionModal";
import OpeningBalanceModal from "@/components/dashboard/OpeningBalanceModal";
import FileUploadZone from "@/components/dashboard/FileUploadZone";
import { useAccountData } from "@/hooks/useAccountData";
import { useSearch } from "@/hooks/useSearch";
import { usePendingChanges } from "@/hooks/usePendingChanges";
import { useUser } from "@/hooks/useUser";
import { isAccountExcluded } from "@/lib/excludedAccounts";
import ExcludedAccountsPanel from "@/components/dashboard/ExcludedAccountsPanel";
import ExcludeConfirmModal from "@/components/dashboard/ExcludeConfirmModal";

export default function AccountsDashboard() {
  // Account data hook
  const {
    allAccounts,
    data,
    setData,
    dateRange,
    loading,
    lastUpdated,
    errorStatus,
    isDragging,
    fetchDataFromMongoDB,
    handleFileUpload,
    handleFileUploadWithMerge,
    onDragOver,
    onDragLeave,
    onDrop,
    downloadData,
    commitTransactionChanges,
    editTransaction,
    excludedAccounts,
    excludeAccount,
    includeAccount,
  } = useAccountData();

  // Owner-only exclusion controls (the API enforces this too)
  const { data: currentUser } = useUser();
  const isOwner = currentUser?.role === "owner";
  // Whoever can open this page can open the amanat statement.
  const canOpenStatement = ["owner", "admin", "employee", "accounts_manager"].includes(
    currentUser?.role,
  );
  // The opening-balance editor is ashraf's alone (the API enforces it too)
  const isAshraf = isOwner && currentUser?.username === "ashraf";
  const [openingBalanceAccount, setOpeningBalanceAccount] = useState(null);

  // Single confirmation popup for the per-account exclude/include icon.
  // Excluding only saves the account code to the exclusion list for
  // future uploads — it never deletes the current database copy.
  const [toggleTarget, setToggleTarget] = useState(null);
  const [toggleBusy, setToggleBusy] = useState(false);

  const handleToggleExclude = useCallback(
    (account) => {
      setToggleTarget({
        account,
        excluded: isAccountExcluded(account, excludedAccounts),
      });
    },
    [excludedAccounts],
  );

  const confirmToggleExclude = async () => {
    if (!toggleTarget) return;
    setToggleBusy(true);
    try {
      if (toggleTarget.excluded) {
        await includeAccount(toggleTarget.account);
      } else {
        await excludeAccount(toggleTarget.account);
      }
      setToggleTarget(null);
    } catch (err) {
      alert(err.message || "حدث خطأ أثناء تحديث قائمة الاستثناء");
    } finally {
      setToggleBusy(false);
    }
  };

  const handleIncludeEntry = async (entry) => {
    try {
      await includeAccount(entry);
    } catch (err) {
      alert(err.message || "حدث خطأ أثناء إدراج الحساب");
    }
  };

  // Search hook
  const {
    search,
    setSearch,
    isEnglishKeyboard,
    isTransactionsOnlyActive,
    setIsTransactionsOnlyActive,
    isNegativeOnlyActive,
    setIsNegativeOnlyActive,
    searchInputRef,
  } = useSearch(allAccounts, setData);

  // Pending changes hook
  const {
    pendingChanges,
    updateManualValue,
    clearPendingChanges,
  } = usePendingChanges();

  // Modal state
  const [selectedAccount, setSelectedAccount] = useState(null);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isExcludedOpen, setIsExcludedOpen] = useState(false);

  // Commit changes. Stable identity (latest values read through refs)
  // so memoized account rows do not all re-render on every keystroke
  // in an amount field.
  const commitRef = useRef(null);
  useEffect(() => {
    commitRef.current = { pendingChanges, data, commitTransactionChanges };
  });
  // Edit one amanah's number from its own column cell (Ashraf,
  // 2026-12-30). Each expanded row is one amanah: an account
  // deducted twice appears twice, and editing one row's number
  // touches only that deduction — the account's other amanah keeps
  // its number. The server shifts the amanat in between (ترحيل).
  const handleRenumberAmanah = useCallback(
    async (item, fromNumber) => {
      const input = window.prompt(
        `رقم الأمانة الحالي ${fromNumber} لحساب «${item.account}».\nاكتب الرقم الجديد — الأمانات اللي بين الرقمين هتترحل تلقائيًا:`,
        String(fromNumber),
      );
      if (input === null) return;
      const toNumber = parseInt(input, 10);
      if (!Number.isInteger(toNumber) || toNumber <= 0 || toNumber === fromNumber) return;
      try {
        const res = await fetch("/api/amanah-statement", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            accountCode: item.accountCode,
            fromNumber,
            toNumber,
          }),
        });
        const result = await res.json().catch(() => ({}));
        if (!res.ok || !result.success) {
          alert(`❌ ${result.error || "تعذر تعديل رقم الأمانة"}`);
          return;
        }
        await fetchDataFromMongoDB();
      } catch {
        alert("❌ تعذر تعديل رقم الأمانة");
      }
    },
    [fetchDataFromMongoDB],
  );

  const commitChanges = useCallback(
    async (accountCode) => {
      const { pendingChanges, data, commitTransactionChanges } =
        commitRef.current;
      const changes = pendingChanges[accountCode];
      if (!changes) return;

      await commitTransactionChanges(accountCode, data, changes);
      clearPendingChanges(accountCode);
    },
    [clearPendingChanges],
  );

  // Render only the view that fits the screen. Rendering both the
  // desktop table and the mobile cards (one hidden by CSS) doubled
  // the rows, inputs and layout work on every render — a real cost
  // on a weak device. md breakpoint = 768px, same as the CSS classes.
  const [isDesktop, setIsDesktop] = useState(true);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 768px)");
    const apply = () => setIsDesktop(query.matches);
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);

  // Excluded accounts never appear in the main client accounts list —
  // they live only inside the exclusion management module. The data
  // itself is untouched (still stored locally and searchable there).
  // Memoized so typing in search (before the debounce fires) does not
  // hand the table a new array and re-render every row.
  const visibleData = useMemo(
    () =>
      data.filter((acc) => !isAccountExcluded(acc, excludedAccounts)),
    [data, excludedAccounts],
  );

  return (
    <div
      className="min-h-screen bg-slate-950"
      dir="rtl"
    >
      <div className="max-w-7xl mx-auto space-y-8 p-4 md:p-8">
        {/* Dashboard Header */}
        <DashboardHeader
          dateRange={dateRange}
          errorStatus={errorStatus}
          lastUpdated={lastUpdated}
          loading={loading}
          fetchDataFromMongoDB={fetchDataFromMongoDB}
          downloadData={downloadData}
          handleFileUpload={handleFileUpload}
          handleFileUploadWithMerge={handleFileUploadWithMerge}
          allAccounts={allAccounts}
          data={data}
          search={search}
        />

        {/* Entry points kept visible on the accounts page itself:
            the top nav overflows horizontally on narrower screens,
            so كشف الأمانات also gets its own button here. The
            exclusion button stays owner-only and deliberately small
            so daily add/deduct work stays the focus. */}
        {(canOpenStatement || isOwner) && (
          <div className="flex flex-wrap justify-end gap-2 -my-3">
            {canOpenStatement && (
              <Link
                href="/admin/amanah-statement"
                className="inline-flex items-center gap-2 min-h-11 px-4 py-2.5 text-sm font-bold text-amber-400 bg-slate-900 border border-amber-900/30 rounded-xl hover:text-amber-300 hover:border-amber-700/50 active:bg-slate-800 transition-colors"
                title="فتح كشف الأمانات للعرض والتعديل والطباعة"
              >
                <FileText size={16} />
                كشف الأمانات
              </Link>
            )}
            {isOwner && (
            <button
              onClick={() => setIsExcludedOpen(true)}
              className="inline-flex items-center gap-2 min-h-11 px-4 py-2.5 text-sm font-medium text-slate-400 bg-slate-900 border border-slate-800 rounded-xl hover:text-slate-200 hover:border-slate-600 active:bg-slate-800 transition-colors"
              title="إدارة الحسابات المستثناة من الرفع إلى قاعدة البيانات"
            >
              <ShieldOff size={16} />
              الحسابات المستثناة
              {excludedAccounts.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-slate-800 text-slate-300 text-xs">
                  {excludedAccounts.length}
                </span>
              )}
            </button>
            )}
          </div>
        )}

        {/* Loading or Upload or Analysis */}
        {loading &&
          allAccounts.length === 0 &&
          !search &&
          !isTransactionsOnlyActive &&
          !isNegativeOnlyActive ? (
          <div className="flex flex-col items-center justify-center h-75 md:h-100 mx-4 md:mx-0">
            <div className="w-12 h-12 rounded-full border-4 border-blue-900/40 border-t-blue-600 animate-spin mb-4" />
            <p className="text-sm font-medium text-slate-500">
              جاري تحميل البيانات...
            </p>
          </div>
        ) : allAccounts.length === 0 &&
          !search &&
          !loading &&
          !isTransactionsOnlyActive &&
          !isNegativeOnlyActive ? (
          /* Empty State - File Upload Zone */
          <FileUploadZone
            isDragging={isDragging}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onDrop={onDrop}
            handleFileUpload={handleFileUpload}
          />
        ) : (
          /* Analysis View */
          <div className="space-y-6 animate-in">
            <div className="bg-slate-900 rounded-3xl shadow-sm border border-slate-800 overflow-hidden">
              {/* Search Bar */}
              <SearchBar
                search={search}
                setSearch={setSearch}
                searchInputRef={searchInputRef}
                isEnglishKeyboard={isEnglishKeyboard}
                isTransactionsOnlyActive={isTransactionsOnlyActive}
                setIsTransactionsOnlyActive={setIsTransactionsOnlyActive}
                isNegativeOnlyActive={isNegativeOnlyActive}
                setIsNegativeOnlyActive={setIsNegativeOnlyActive}
                filteredData={visibleData}
              />

              {/* Desktop table OR mobile cards — only the one that
                  fits the screen is rendered (see isDesktop above) */}
              {isDesktop ? (
                <AccountsTable
                  filteredData={visibleData}
                  pendingChanges={pendingChanges}
                  updateManualValue={updateManualValue}
                  commitChanges={commitChanges}
                  setSelectedAccount={setSelectedAccount}
                  setIsHistoryOpen={setIsHistoryOpen}
                  isOwner={isOwner}
                  isAshraf={isAshraf}
                  onOpenOpeningBalance={setOpeningBalanceAccount}
                  excludedAccounts={excludedAccounts}
                  onToggleExclude={handleToggleExclude}
                  onRenumberAmanah={handleRenumberAmanah}
                />
              ) : (
                <AccountCard
                  filteredData={visibleData}
                  pendingChanges={pendingChanges}
                  updateManualValue={updateManualValue}
                  commitChanges={commitChanges}
                  setSelectedAccount={setSelectedAccount}
                  setIsHistoryOpen={setIsHistoryOpen}
                  isOwner={isOwner}
                  isAshraf={isAshraf}
                  onOpenOpeningBalance={setOpeningBalanceAccount}
                  excludedAccounts={excludedAccounts}
                  onToggleExclude={handleToggleExclude}
                  onRenumberAmanah={handleRenumberAmanah}
                />
              )}

              {/* No Search Results */}
              {visibleData.length === 0 && search && (
                <div className="text-center py-12 px-4">
                  <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-slate-800 mb-4">
                    <Search size={24} className="text-slate-400" />
                  </div>
                  <h3 className="text-lg font-semibold text-slate-300 mb-1">
                    لا توجد نتائج مطابقة
                  </h3>
                  <p className="text-sm text-slate-500 mb-4">
                    لم يتم العثور على حسابات تطابق &quot;{search}&quot;
                  </p>
                  <button
                    onClick={() => setSearch("")}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-bold text-blue-400 bg-blue-900/20 rounded-xl hover:bg-blue-900/35 transition-colors"
                  >
                    <Search size={14} /> مسح البحث
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Transaction History Modal */}
      <TransactionModal
        key={`${selectedAccount?.accountCode || ""}-${isHistoryOpen}`}
        isOpen={isHistoryOpen}
        selectedAccount={selectedAccount}
        onClose={() => setIsHistoryOpen(false)}
        onEditTransaction={editTransaction}
      />

      {/* Opening balance — ashraf only, its own
          small row button and modal, outside the history popup */}
      {isAshraf && (
        <OpeningBalanceModal
          account={openingBalanceAccount}
          onClose={() => setOpeningBalanceAccount(null)}
        />
      )}

      {/* Owner-only: accounts excluded from database upload (modal, on demand) */}
      {isOwner && (
        <ExcludedAccountsPanel
          open={isExcludedOpen}
          onClose={() => setIsExcludedOpen(false)}
          excludedAccounts={excludedAccounts}
          allAccounts={allAccounts}
          onExclude={excludeAccount}
          onInclude={handleIncludeEntry}
        />
      )}

      {/* The one and only popup for the per-account exclude/include icon */}
      {isOwner && (
        <ExcludeConfirmModal
          account={toggleTarget?.account || null}
          excluded={toggleTarget?.excluded || false}
          busy={toggleBusy}
          onConfirm={confirmToggleExclude}
          onCancel={() => !toggleBusy && setToggleTarget(null)}
        />
      )}

      <footer className="mt-12 text-center text-slate-400 text-sm">
        نظام أمانات لعرض حسابات العملاء &copy; 2026
      </footer>
    </div>
  );
}
