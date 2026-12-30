"use client";

import { useState, useCallback } from "react";

export function usePendingChanges() {
  const [pendingChanges, setPendingChanges] = useState({});

  // Stable callbacks: memoized account rows receive these, so a new
  // identity on every render would re-render every row on each
  // keystroke in an amount field.
  const updateManualValue = useCallback((accountCode, field, amount) => {
    setPendingChanges((prev) => ({
      ...prev,
      [accountCode]: {
        ...(prev[accountCode] || {}),
        [field]: parseFloat(amount) || 0,
      },
    }));
  }, []);

  const clearPendingChanges = useCallback((accountCode) => {
    setPendingChanges((prev) => {
      const next = { ...prev };
      delete next[accountCode];
      return next;
    });
  }, []);

  return {
    pendingChanges,
    updateManualValue,
    clearPendingChanges,
  };
}
