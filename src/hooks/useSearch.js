"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  normalizeArabicText,
  convertEnglishToArabic,
  convertEnglishToArabicLib,
  isEnglishTyping,
} from "@/lib/search-utils";
import { useSearchStore } from "@/store/useSearchStore";

const DEBOUNCE_MS = 200;

export function useSearch(allAccounts, setData) {
  const {
    search,
    setSearch,
    isTransactionsOnlyActive,
    setIsTransactionsOnlyActive,
    isNegativeOnlyActive,
    setIsNegativeOnlyActive,
  } = useSearchStore();
  const searchInputRef = useRef(null);
  const [debouncedSearch, setDebouncedSearch] = useState(search);

  // Debounce the search input for better performance
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search]);

  // Derived state: Detect English keyboard typing synchronously without extra render cascade
  const isEnglishKeyboard = Boolean(search && isEnglishTyping(search));

  // Build all search query variants once
  const queryVariants = useMemo(() => {
    if (!debouncedSearch) return [];
    const variants = new Set();
    // Original query normalized
    variants.add(normalizeArabicText(debouncedSearch));
    // If user might be typing in English keyboard, convert to Arabic
    if (isEnglishTyping(debouncedSearch)) {
      const winConverted = normalizeArabicText(convertEnglishToArabic(debouncedSearch));
      const libConverted = normalizeArabicText(convertEnglishToArabicLib(debouncedSearch));
      if (winConverted) variants.add(winConverted);
      if (libConverted) variants.add(libConverted);
    }
    return [...variants];
  }, [debouncedSearch]);

  // Normalized name/code per account, computed once when the data
  // changes — not re-normalized for every account on every search.
  const searchIndex = useMemo(
    () =>
      allAccounts.map((account) => ({
        account,
        name: normalizeArabicText(account.account || ''),
        code: normalizeArabicText(account.accountCode || ''),
      })),
    [allAccounts],
  );

  // 🔍 Search and filter locally when changing the search or filter
  useEffect(() => {
    const performLocalSearch = () => {
      let results = [...allAccounts];

      // Apply search filter (in-memory)
      if (queryVariants.length > 0) {
        results = searchIndex
          .filter(
            ({ name, code }) =>
              queryVariants.some((q) => name.includes(q) || code.includes(q)),
          )
          .map(({ account }) => account);
      }

      // Apply transactions only filter
      if (isTransactionsOnlyActive) {
        results = results.filter(
          (acc) =>
            acc.transactions &&
            Array.isArray(acc.transactions) &&
            acc.transactions.length > 0
        );
      }

      // Apply negative balance only filter (< 0)
      if (isNegativeOnlyActive) {
        results = results.filter((acc) => {
          const baseBalance =
            (acc.closingBalance?.debit || 0) -
            (acc.closingBalance?.credit || 0);
          const historyAddition = (acc.transactions || [])
            .filter((t) => t.type === "addition")
            .reduce((sum, t) => sum + (t.amount || 0), 0);
          const historyDeduction = (acc.transactions || [])
            .filter((t) => t.type === "deduction")
            .reduce((sum, t) => sum + (t.amount || 0), 0);
          const netBalance = baseBalance + historyAddition - historyDeduction;
          return netBalance < 0;
        });
      }

      setData(results);
    };

    performLocalSearch();
  }, [
    queryVariants,
    isTransactionsOnlyActive,
    isNegativeOnlyActive,
    allAccounts,
    searchIndex,
    setData,
  ]);

  // Focus on search input on mount
  useEffect(() => {
    searchInputRef.current?.focus();
  }, []);

  const clearSearch = useCallback(() => {
    setSearch("");
    searchInputRef.current?.focus();
  }, [setSearch]);

  return {
    search,
    setSearch,
    isEnglishKeyboard,
    isTransactionsOnlyActive,
    setIsTransactionsOnlyActive,
    isNegativeOnlyActive,
    setIsNegativeOnlyActive,
    searchInputRef,
    clearSearch,
  };
}
