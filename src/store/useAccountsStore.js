"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

export const useAccountsStore = create(
  persist(
    (set, get) => ({
      accounts: [],
      lastFetched: 0,
      accLoading: false,

      /**
       * Fetch accounts from the server — shows cached data immediately and refreshes it in the background.
       */
      loadAccounts: async (forceRefresh = false) => {
        const { accounts } = get();
        // Don't show loading indicator if there is cached data (silent background update)
        if (accounts.length === 0 || forceRefresh) set({ accLoading: true });
        try {
          const url = forceRefresh ? `/api/accounts?t=${Date.now()}` : "/api/accounts";
          const res = await fetch(url, {
            cache: forceRefresh ? "no-store" : "default",
          });
          const d = await res.json();
          if (d.success) set({ accounts: d.accounts, lastFetched: Date.now() });
        } catch {
          /* Ignore network errors — the old data stays available */
        } finally {
          set({ accLoading: false });
        }
      },

      /** Local update after add / edit / delete without refetching */
      setAccounts: (accounts) => set({ accounts, lastFetched: Date.now() }),
    }),
    {
      name: "accounts-storage",
      // Don't persist accLoading (temporary state) in storage
      partialize: (state) => ({
        accounts: state.accounts,
        lastFetched: state.lastFetched,
      }),
    },
  ),
);
