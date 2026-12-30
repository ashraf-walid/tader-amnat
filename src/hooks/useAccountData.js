"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import {
  isDBEmpty,
  getAllAccounts,
  saveAllAccounts,
  updateTransactions,
  setLastSyncTimestamp,
  setDateRange as setDateRangeDB,
  getDateRange as getDateRangeDB,
  isIndexedDBSupported,
  clearAllData,
} from "@/lib/localDB";
import { parseAccountingHTML } from "@/lib/parser";
import { mergeHTMLWithBaseBalances, checkBaseBalancesExists } from "@/lib/mergeBalances";
import { partitionAccounts } from "@/lib/excludedAccounts";
import { mergeServerStamps } from "@/lib/amanahNumber";

export function useAccountData() {
  const [allAccounts, setAllAccounts] = useState([]);
  const [data, setData] = useState([]);
  const [dateRange, setDateRange] = useState("");
  const [loading, setLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [errorStatus, setErrorStatus] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  // Owner-managed list of accounts excluded from database upload
  const [excludedAccounts, setExcludedAccounts] = useState([]);
  // Latest accounts, for background-save callbacks that must merge
  // server stamps (amanah number) into whatever is on screen when the
  // response lands, not into the snapshot from when Save was pressed.
  const allAccountsRef = useRef([]);
  useEffect(() => {
    allAccountsRef.current = allAccounts;
  }, [allAccounts]);

  // Fetch the exclusion list (fresh copy; used before every upload)
  const fetchExcludedAccounts = useCallback(async () => {
    try {
      const res = await fetch("/api/settings/excluded-accounts", {
        cache: "no-store",
      });
      if (!res.ok) return [];
      const result = await res.json();
      const list = Array.isArray(result.excludedAccounts)
        ? result.excludedAccounts
        : [];
      setExcludedAccounts(list);
      return list;
    } catch (error) {
      console.warn("Failed to fetch excluded accounts:", error);
      return [];
    }
  }, []);

  // Split accounts into an upload payload that never contains excluded ones.
  // Excluded accounts stay visible locally (IndexedDB/UI); only the
  // MongoDB upload is filtered. The server filters again as a safety net.
  const buildUploadData = useCallback(
    async (accounts) => {
      const freshList = await fetchExcludedAccounts();
      return partitionAccounts(accounts, freshList);
    },
    [fetchExcludedAccounts]
  );

  // Owner only (enforced by the API): exclude an account from future DB
  // uploads. This only records the account code in the exclusion list —
  // it never deletes the account's current copy from the database.
  const excludeAccount = useCallback(async (account) => {
    const res = await fetch("/api/settings/excluded-accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: account?.accountCode || "",
        name: account?.account || account?.name || "",
      }),
    });
    const result = await res.json().catch(() => ({}));
    if (!res.ok || !result.success) {
      throw new Error(result.error || "فشل في استثناء الحساب");
    }
    setExcludedAccounts(result.excludedAccounts || []);
    return result;
  }, []);

  // Owner only (enforced by the API): re-include a previously excluded account
  const includeAccount = useCallback(async (entry) => {
    const res = await fetch("/api/settings/excluded-accounts", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: entry?.code || entry?.accountCode || "",
        name: entry?.name || entry?.account || "",
      }),
    });
    const result = await res.json().catch(() => ({}));
    if (!res.ok || !result.success) {
      throw new Error(result.error || "فشل في إدراج الحساب");
    }
    setExcludedAccounts(result.excludedAccounts || []);
    return result;
  }, []);

  // Check if dateRange in MongoDB matches local IndexedDB
  const checkDateRangeSync = useCallback(async () => {
    try {
      const response = await fetch('/api/settings/dateRange');
      const result = await response.json();

      if (!result.success) {
        console.warn("Failed to fetch dateRange from MongoDB");
        return true; // Assume sync if can't verify
      }

      const mongoDateRange = result.dateRange || "";
      const localDateRange = await getDateRangeDB();

      console.log("DateRange comparison:", {
        mongo: mongoDateRange,
        local: localDateRange,
        isMatch: mongoDateRange === localDateRange
      });

      return mongoDateRange === localDateRange;
    } catch (error) {
      console.error("Error checking dateRange sync:", error);
      return true; // Assume sync if error occurs
    }
  }, []);

  // Fetch data and save to IndexedDB
  const fetchDataFromMongoDB = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/data`, { cache: "no-store" });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(`HTTP error! status: ${res.status} - Detail: ${errJson.error || "Unknown"}`);
      }
      const result = await res.json();

      if (result && Array.isArray(result.data)) {
        // Check dateRange sync before saving
        const isDateRangeSync = await checkDateRangeSync();

        if (!isDateRangeSync) {
          // DateRange mismatch → Clear all local data first
          console.log("🔄 DateRange mismatch detected during manual sync, clearing local data...");
          await clearAllData();
        }

        // Save data to IndexedDB
        await saveAllAccounts(result.data);
        if (result.dateRange) await setDateRangeDB(result.dateRange);
        await setLastSyncTimestamp(Date.now());

        setAllAccounts(result.data); // Update main state
        setData(result.data);
        if (result.dateRange) setDateRange(result.dateRange);
        setLastUpdated(new Date(result.timestamp).toLocaleTimeString());
        setErrorStatus(null);
        return true;
      }
      return false;
    } catch (err) {
      console.error("Error fetching data:", err);
      setErrorStatus(err.message);
      return false;
    } finally {
      setLoading(false);
    }
  }, [checkDateRangeSync]);

  // Load data strictly from IndexedDB on startup (Never connects to server on load)
  const loadDataSmart = useCallback(async () => {
    setLoading(true);

    try {
      if (!isIndexedDBSupported()) {
        console.warn("⚠️ IndexedDB not supported");
        return;
      }

      // Load data strictly from IndexedDB on startup (Never connects to server on load)
      const localData = await getAllAccounts();
      const localDateRange = await getDateRangeDB();

      setAllAccounts(localData || []);
      setData(localData || []);
      setDateRange(localDateRange || "");
      setLastUpdated(new Date().toLocaleTimeString());
      setErrorStatus(null);
    } catch (err) {
      console.error("Error loading data from IndexedDB:", err);
      setErrorStatus(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  // ☁️ Upload raw backup file to Vercel Blob in background
  const uploadBackupToBlob = async (file, dateRange = "", accountsCount = 0) => {
    try {
      const q = new URLSearchParams({
        filename: file.name,
        dateRange: dateRange || "",
        accountsCount: String(accountsCount || 0),
      });
      const res = await fetch(`/api/backup-files/upload?${q.toString()}`, {
        method: "POST",
        body: file,
      });
      // No message is shown to the uploader either way (Ashraf's
      // ruling): on failure the server push-notifies ashraf alone.
      // The console just stays honest about what happened.
      if (res.ok) {
        console.log("☁️ تم حفظ نسخة أصلية من الملف على Vercel Blob بنجاح");
      } else {
        console.warn("⚠️ Backup save failed with status", res.status);
      }
    } catch (e) {
      console.warn("⚠️ Failed to backup raw file to Vercel Blob:", e);
    }
  };

  // File processing with integration (HTML + basic balances)
  const processFileWithMerge = async (file) => {
    setLoading(true);
    try {
      const fileName = file.name.toLowerCase();

      // Verify that the file is HTML only
      if (!fileName.endsWith(".html") && !fileName.endsWith(".htm")) {
        throw new Error("هذه الوظيفة تدعم ملفات HTML فقط");
      }

      // Checking for the existence of the basic balances file
      const baseExists = await checkBaseBalancesExists();
      if (!baseExists) {
        throw new Error("لم يتم العثور على ملف الأرصدة الأساسية (base-balances-30-06.json)");
      }

      // Merge the new file with the underlying balances
      const { data: results, dateRange: extractedDateRange, mergeInfo } =
        await mergeHTMLWithBaseBalances(file);

      // ☁️ Save raw file backup to Vercel Blob (in background)
      uploadBackupToBlob(file, extractedDateRange, results?.length || 0);

      // Preparing the extracted accounts
      const preparedResults = results.map((newRecord) => ({
        ...newRecord,
        transactions: [],
      }));

      // ✅ 1. Save to IndexedDB first (immediate)
      try {
        await clearAllData(); // Clear old data
        await saveAllAccounts(preparedResults);
        if (extractedDateRange) await setDateRangeDB(extractedDateRange);
      } catch (error) {
        console.error('Failed to save data to IndexedDB:', error);
        // On failure, try to restore data from MongoDB
        await fetchDataFromMongoDB();
        throw error;
      }

      // ✅ 2. Update UI immediately
      setAllAccounts(preparedResults); // Update main state
      setData(preparedResults);
      if (extractedDateRange) setDateRange(extractedDateRange);

      // ✅ 3. Upload to MongoDB in background (no waiting)
      // Excluded accounts are filtered out of the upload payload only;
      // they remain saved locally and visible in the UI.
      const { included: mergeUploadData, excluded: mergeSkipped } =
        await buildUploadData(preparedResults);
      if (mergeSkipped.length > 0) {
        console.log(
          `🚫 تم تخطي ${mergeSkipped.length} حساب مستثنى من الرفع إلى قاعدة البيانات`
        );
      }
      // Use merge path to delete old transactions
      const payload = {
        data: mergeUploadData,
        dateRange: extractedDateRange,
        clearTransactions: true, // ⚠️ Flag to delete old transactions
        source: "merge-30-06",
      };

      console.log("🔍 Sending merge request to API:", {
        accountsCount: preparedResults.length,
        clearTransactions: payload.clearTransactions,
        firstAccountHasTransactions: preparedResults[0]?.transactions?.length || 0
      });

      if (mergeUploadData.length > 0) {
        fetch("/api/data", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
          .then(async (response) => {
            const result = await response.json();
            console.log("✅ تمت المزامنة مع MongoDB بنجاح:", result);
            await setLastSyncTimestamp(Date.now());
          })
          .catch((err) => console.error("⚠️ MongoDB sync failed:", err));
      }

      // Display merge information
      alert(
        `✅ تم الدمج بنجاح!\n\n` +
        `📊 إجمالي الحسابات: ${mergeInfo.totalAccounts}\n` +
        `🔄 حسابات مدمجة: ${mergeInfo.mergedAccounts}\n` +
        `📌 حسابات من 30/06 فقط: ${mergeInfo.onlyInBase}\n` +
        `🆕 حسابات جديدة: ${mergeInfo.onlyInNew}`
      );

      return { success: true, mergeInfo };
    } catch (err) {
      alert(
        err.message ||
        "حدث خطأ أثناء دمج الملفات. يرجى التأكد من صحة الملف.",
      );
      return { success: false, error: err.message };
    } finally {
      setLoading(false);
    }
  };

  // Process file (HTML or JSON backup)
  const processFile = async (file) => {
    setLoading(true);
    try {
      const fileName = file.name.toLowerCase();

      // If file is JSON backup
      if (fileName.endsWith(".json")) {
        const text = await file.text();
        let backup;
        try {
          backup = JSON.parse(text);
        } catch (e) {
          throw new Error(
            "فشل في قراءة محتوى الملف بصيغة JSON. قد يكون الملف تالفاً.",
          );
        }

        // Check for data array existence (either in backup.data or as the file itself)
        const dataToRestore = Array.isArray(backup) ? backup : backup.data;
        const restoredDateRange = backup.dateRange || "";

        if (Array.isArray(dataToRestore)) {
          // ✅ 1. Save to IndexedDB first (immediate)
          try {
            await clearAllData(); // Clear old data
            await saveAllAccounts(dataToRestore);
            if (restoredDateRange) await setDateRangeDB(restoredDateRange);
          } catch (error) {
            console.error('Failed to save data to IndexedDB:', error);
            // On failure, try to restore data from MongoDB
            await fetchDataFromMongoDB();
            throw error;
          }

          // ✅ 2. Update UI immediately
          setAllAccounts(dataToRestore); // Update main state
          setData(dataToRestore);
          if (restoredDateRange) setDateRange(restoredDateRange);

          // ☁️ Save raw file backup to Vercel Blob (in background)
          uploadBackupToBlob(file, restoredDateRange, dataToRestore.length);

          // ✅ 3. Upload to MongoDB in background (no waiting)
          // Excluded accounts are filtered out of the upload payload only
          const { included: restoreUploadData } =
            await buildUploadData(dataToRestore);
          if (restoreUploadData.length > 0) {
            fetch("/api/data", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                data: restoreUploadData,
                dateRange: restoredDateRange,
                clearTransactions: true,
                source: "backup-restore",
              }),
            })
            .then(() => {
              console.log("✅ تمت المزامنة مع MongoDB بنجاح");
              setLastSyncTimestamp(Date.now());
            })
            .catch((err) => console.error("⚠️ MongoDB sync failed:", err));
          }

          return { success: true };
        } else {
          throw new Error(
            "هيكل ملف النسخة الاحتياطية غير صحيح. لم يتم العثور على مصفوفة بيانات.",
          );
        }
      }

      // If HTML file from accounting system
      const { data: results, dateRange: extractedDateRange } =
        await parseAccountingHTML(file);

      // ☁️ Save raw file backup to Vercel Blob (in background)
      uploadBackupToBlob(file, extractedDateRange, results?.length || 0);

      // Initialize extracted accounts without merging old transactions
      const preparedResults = results.map((newRecord) => ({
        ...newRecord,
        transactions: [],
      }));

      // ✅ 1. Save to IndexedDB first (immediate)
      try {
        await clearAllData(); // Clear old data
        await saveAllAccounts(preparedResults);
        if (extractedDateRange) await setDateRangeDB(extractedDateRange);
      } catch (error) {
        console.error('Failed to save data to IndexedDB:', error);
        // On failure, try to restore data from MongoDB
        await fetchDataFromMongoDB();
        throw error;
      }

      // ✅ 2. Update UI immediately
      setAllAccounts(preparedResults); // Update main state
      setData(preparedResults);
      if (extractedDateRange) setDateRange(extractedDateRange);

      // ✅ 3. Upload to MongoDB in background (no waiting)
      // Excluded accounts are filtered out of the upload payload only;
      // they remain saved locally and visible in the UI.
      const { included: uploadData, excluded: skippedExcluded } =
        await buildUploadData(preparedResults);
      if (skippedExcluded.length > 0) {
        console.log(
          `🚫 تم تخطي ${skippedExcluded.length} حساب مستثنى من الرفع إلى قاعدة البيانات`
        );
      }
      if (uploadData.length > 0) {
        fetch("/api/data", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            data: uploadData,
            dateRange: extractedDateRange,
            clearTransactions: true,
            source: "accounting-file",
          }),
        })
          .then(() => {
            console.log("✅ تمت المزامنة مع MongoDB بنجاح");
            setLastSyncTimestamp(Date.now());
          })
          .catch((err) => console.error("⚠️ MongoDB sync failed:", err));
      }

      return { success: true };
    } catch (err) {
      alert(
        err.message ||
        "حدث خطأ أثناء معالجة الملف. يرجى التأكد من أنه ملف صحيح.",
      );
      return { success: false, error: err.message };
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    processFile(file);
  };

  const handleFileUploadWithMerge = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    processFileWithMerge(file);
  };

  const onDragOver = (e) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const onDragLeave = () => setIsDragging(false);

  const onDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) processFile(file);
  };

  const downloadData = async () => {
    if (
      !window.confirm(
        "هل تريد حفظ نسخة احتياطية من البيانات الحالية على جهازك؟",
      )
    )
      return;
    try {
      setLoading(true);
      const res = await fetch("/api/data", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
      const result = await res.json();
      const backupData = {
        timestamp: new Date().toISOString(),
        data: result.data,
        dateRange: result.dateRange,
      };
      const blob = new Blob([JSON.stringify(backupData, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `amanat_backup_${new Date().toISOString().split("T")[0]}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Error downloading backup:", err);
      alert("حدث خطأ أثناء تحميل النسخة الاحتياطية");
    } finally {
      setLoading(false);
    }
  };

  // Helper to get consistent account identifier
  const getAccountKey = (item) =>
    item?.accountCode || item?._id || item?.account;

  // Commit transaction changes
  const commitTransactionChanges = async (
    accountIdentifier,
    transactions,
    pendingChanges,
  ) => {
    // Find the account to update
    const accountToUpdate = data.find(
      (item) => getAccountKey(item) === accountIdentifier,
    );
    if (!accountToUpdate) return;

    // Build new transactions array
    const newTransactions = [...(accountToUpdate.transactions || [])];
    if (pendingChanges.manualAddition > 0) {
      newTransactions.push({
        type: "addition",
        amount: pendingChanges.manualAddition,
        date: new Date().toISOString(),
      });
    }
    if (pendingChanges.manualDeduction > 0) {
      newTransactions.push({
        type: "deduction",
        amount: pendingChanges.manualDeduction,
        date: new Date().toISOString(),
      });
    }

    // ✅ 1. Save to IndexedDB first (immediate)
    await updateTransactions(
      accountToUpdate.accountCode,
      newTransactions,
      accountToUpdate.account,
    );

    // ✅ 2. Update UI immediately. A chosen amanah number shifts
    // every amanah at or after it one step later locally too, the
    // same ترحيل the server applies, so the column is right before
    // the background sync confirms.
    const desiredAmanahNumber =
      pendingChanges.manualDeduction > 0 &&
      Number.isInteger(pendingChanges.amanahNumber) &&
      pendingChanges.amanahNumber > 0
        ? pendingChanges.amanahNumber
        : null;
    const applyLocal = (prev) =>
      prev.map((item) => {
        if (getAccountKey(item) === accountIdentifier) {
          return { ...item, transactions: newTransactions };
        }
        if (!desiredAmanahNumber) return item;
        let changed = false;
        const shifted = (item.transactions || []).map((t) => {
          if (
            t.type === "deduction" &&
            typeof t.amanahNumber === "number" &&
            t.amanahNumber >= desiredAmanahNumber
          ) {
            changed = true;
            return { ...t, amanahNumber: t.amanahNumber + 1 };
          }
          return t;
        });
        return changed ? { ...item, transactions: shifted } : item;
      });
    setAllAccounts(applyLocal);
    setData(applyLocal);

    // ✅ 3. Sync with MongoDB in background (only if accountCode exists)
    if (accountToUpdate.accountCode) {
      fetch(`/api/data/${accountToUpdate.accountCode}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transactions: newTransactions,
          amanahNumber: desiredAmanahNumber || undefined,
        }),
      })
        .then(async (response) => {
          const result = await response.json();
          if (result.success) {
            console.log(
              `✅ تمت مزامنة الحساب ${accountToUpdate.accountCode} مع MongoDB بنجاح`,
            );
            await setLastSyncTimestamp(Date.now());
            // The server stamps the amanah number on a new deduction;
            // merge its stamps into the current local copy so the
            // number appears in its column right after saving, and
            // persist the merged copy to IndexedDB.
            const serverTransactions = result.account?.transactions;
            if (Array.isArray(serverTransactions)) {
              const current = allAccountsRef.current.find(
                (item) => getAccountKey(item) === accountIdentifier,
              );
              if (current) {
                const merged = mergeServerStamps(
                  current.transactions || [],
                  serverTransactions,
                );
                if (merged !== current.transactions) {
                  const applyMerged = (prev) =>
                    prev.map((item) =>
                      getAccountKey(item) === accountIdentifier
                        ? { ...item, transactions: merged }
                        : item,
                    );
                  setAllAccounts(applyMerged);
                  setData(applyMerged);
                  await updateTransactions(
                    accountToUpdate.accountCode,
                    merged,
                    accountToUpdate.account,
                  );
                }
              }
            }
          } else {
            console.error(
              `⚠️ فشلت مزامنة الحساب ${accountToUpdate.accountCode}:`,
              result.error,
            );
          }
        })
        .catch((err) => {
          console.error("⚠️ MongoDB sync failed:", err);
        });
    } else {
      console.warn(
        `⚠️ تم حفظ التعديلات محلياً فقط لعدم توفر كود العميل للحساب: ${accountToUpdate.account}`,
      );
    }
  };

  // Edit one existing manual transaction (amount/type) from the
  // history modal — open, no time limit (Ashraf, 2026-12-15). Unlike
  // add/deduct this WAITS for the server, and the local copy only
  // changes once the server accepts — no silent divergence.
  const editTransaction = async (account, index, changes) => {
    const accountToUpdate = data.find(
      (item) => getAccountKey(item) === getAccountKey(account),
    );
    if (!accountToUpdate?.accountCode) {
      return { success: false, error: "الحساب غير مرتبط بكود — لا يمكن تعديل معاملاته" };
    }
    const current = accountToUpdate.transactions || [];
    if (!current[index]) {
      return { success: false, error: "المعاملة غير موجودة — حدّث الصفحة وحاول مرة أخرى" };
    }
    const newTransactions = current.map((t, i) =>
      i === index ? { ...t, amount: changes.amount, type: changes.type } : t,
    );

    let savedTransactions = newTransactions;
    try {
      const response = await fetch(`/api/data/${accountToUpdate.accountCode}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transactions: newTransactions,
          amanahNumber: desiredAmanahNumber || undefined,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) {
        return {
          success: false,
          error: result.error || "رفض الخادم حفظ التعديل",
        };
      }
      // The server's copy carries its stamps — an amanah number when
      // the edit turned an addition into a deduction, the original
      // number when a deduction's amount was corrected.
      if (Array.isArray(result.account?.transactions)) {
        savedTransactions = result.account.transactions;
      }
    } catch {
      return { success: false, error: "حدث خطأ في الاتصال بالخادم" };
    }

    await updateTransactions(
      accountToUpdate.accountCode,
      savedTransactions,
      accountToUpdate.account,
    );
    const applyEdit = (prev) =>
      prev.map((item) =>
        getAccountKey(item) === getAccountKey(accountToUpdate)
          ? { ...item, transactions: savedTransactions }
          : item,
      );
    setAllAccounts(applyEdit);
    setData(applyEdit);
    await setLastSyncTimestamp(Date.now());
    return { success: true, transactions: savedTransactions };
  };

  // Initialize data
  useEffect(() => {
    loadDataSmart();
    fetchExcludedAccounts();
  }, [loadDataSmart, fetchExcludedAccounts]);

  return {
    allAccounts,
    data,
    setData,
    dateRange,
    loading,
    lastUpdated,
    errorStatus,
    isDragging,
    fetchDataFromMongoDB,
    processFile,
    processFileWithMerge,
    handleFileUpload,
    handleFileUploadWithMerge,
    onDragOver,
    onDragLeave,
    onDrop,
    downloadData,
    commitTransactionChanges,
    editTransaction,
    excludedAccounts,
    fetchExcludedAccounts,
    excludeAccount,
    includeAccount,
  };
}
