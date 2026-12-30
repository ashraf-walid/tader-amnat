import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import AccountData from "@/models/AccountData";
import Settings from "@/models/Settings";
import { requireAdmin, requireOwner, assertActionAllowedDuringImpersonation } from "@/lib/auth";
import { invalidateCache } from "@/lib/cache";
import { logActivity } from "@/lib/activityLog";
import { calculateNetBalance, sendBalanceNotification } from "@/lib/balanceNotification";
import {
  EXCLUDED_ACCOUNTS_KEY,
  partitionAccounts,
  sanitizeExcludedList,
} from "@/lib/excludedAccounts";
import {
  startNewAmanahBatch,
  currentAmanahBatchId,
  ensureAmanahInitialized,
} from "@/lib/amanahCounter";
import { archiveCurrentStatement } from "@/lib/amanahStatement";

export const dynamic = "force-dynamic";

export async function GET(request) {
  try {
    requireAdmin(request);
    await connectToDatabase();

    // Number any deductions made on the current file before the
    // amanah feature shipped, in the order they were made, so the
    // column and today's statement are complete on first fetch.
    // Runs once per batch; afterwards this is one cheap lookup.
    try {
      await ensureAmanahInitialized(await currentAmanahBatchId());
    } catch (err) {
      // Never let numbering block the data fetch itself; the next
      // fetch or deduction save retries initialization.
      console.error("Amanah initialization failed:", err);
    }

    // fetch all data
    const [data, dateRangeSetting] = await Promise.all([
      AccountData.find({}).sort({ accountCode: 1 }),
      Settings.findOne({ key: "dateRange" }),
    ]);
    return NextResponse.json(
      { data, dateRange: dateRangeSetting?.value || "", timestamp: Date.now() },
      {
        headers: {
          "Cache-Control": "no-store, max-age=0, must-revalidate",
          Pragma: "no-cache",
          Expires: "0",
        },
      },
    );
  } catch (error) {
    console.error("GET /api/data Error:", error);
    if (error.name === "AuthError") {
      return NextResponse.json(
        { data: [], timestamp: Date.now(), success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }
    if (error.name === "ForbiddenError") {
      return NextResponse.json(
        { data: [], timestamp: Date.now(), success: false, error: "Forbidden - Admin only" },
        { status: 403 },
      );
    }
    return NextResponse.json(
      { data: [], timestamp: Date.now(), error: error.message || String(error) },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/data
 * Clear ALL financial data — owner only.
 */
export async function DELETE(request) {
  try {
    const actor = requireOwner(request);

    await connectToDatabase();
    const deleted = await AccountData.deleteMany({});
    await logActivity(actor, "data.clear", { details: { accounts: deleted.deletedCount } });

    // 🔥 Invalidate all data cache
    invalidateCache("data:");
    console.log(`🗑️ All financial data cleared (${deleted.deletedCount} accounts) by owner`);

    return NextResponse.json({
      success: true,
      deletedCount: deleted.deletedCount,
      timestamp: Date.now(),
    });
  } catch (error) {
    console.error("DELETE /api/data Error:", error);
    if (error.name === "AuthError") {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }
    if (error.name === "ForbiddenError") {
      return NextResponse.json(
        { success: false, error: "Forbidden - Owner only" },
        { status: 403 },
      );
    }
    return NextResponse.json(
      { success: false, error: error.message },
      { status: 500 },
    );
  }
}

export async function POST(request) {
  try {
    const actor = requireAdmin(request);
    assertActionAllowedDuringImpersonation(actor);

    const body = await request.json();
    await connectToDatabase();

    let dataToSave = [];
    let dateRange = null;
    let clearTransactions = false;
    let source = "accounting-file";

    if (Array.isArray(body)) {
      dataToSave = body;
    } else if (body && body.data) {
      dataToSave = body.data;
      dateRange = body.dateRange;
      clearTransactions = body.clearTransactions === true; // ⚠️ Saved here
      if (typeof body.source === "string") source = body.source;
    }

    // 🚫 Owner exclusion list: excluded accounts never reach MongoDB.
    // Runs before everything else (snapshots, notifications, replace-all),
    // so an excluded account produces no ledger entries and no notifications.
    const excludedDoc = await Settings.findOne({ key: EXCLUDED_ACCOUNTS_KEY }).lean();
    const excludedList = sanitizeExcludedList(excludedDoc?.value);
    let skippedExcluded = [];
    if (excludedList.length > 0 && dataToSave.length > 0) {
      const partitioned = partitionAccounts(dataToSave, excludedList);
      dataToSave = partitioned.included;
      skippedExcluded = partitioned.excluded.map(
        (acc) => acc.accountCode || acc.account || ""
      );
      if (skippedExcluded.length > 0) {
        console.log(
          `🚫 Skipped ${skippedExcluded.length} excluded account(s): ${skippedExcluded.join(", ")}`
        );
      }
    }

    // All uploaded accounts were excluded — succeed without touching stored data
    // (important: the replace-all below would otherwise wipe the database).
    if (skippedExcluded.length > 0 && dataToSave.length === 0) {
      return NextResponse.json({
        success: true,
        savedCount: 0,
        skippedExcluded,
        message: "All uploaded accounts are excluded by the owner",
        timestamp: Date.now(),
      });
    }

    // 🚫 Block empty POST — use DELETE /api/data to clear all data (owner only)
    if (dataToSave.length === 0) {
      return NextResponse.json(
        { success: false, error: "Cannot clear data via POST. Use DELETE /api/data (owner only)." },
        { status: 400 },
      );
    }

    // ⚠️ Safety check: Prevent accidental data loss
    if (dataToSave.length > 0 && dataToSave.length < 5) {
      const currentCount = await AccountData.countDocuments();
      if (currentCount > dataToSave.length * 2) {
        console.warn(
          `⚠️ WARNING: Attempting to replace ${currentCount} accounts with only ${dataToSave.length}. This might be a filtered dataset!`,
        );
        // Optionally, you can reject the request:
        // return NextResponse.json(
        //   { success: false, error: "Suspicious data replacement detected" },
        //   { status: 400 }
        // );
      }
    }

    // Get existing accounts to calculate balances before update and preserve manual transactions
    const oldAccounts = await AccountData.find({}).lean();
    const oldBalancesMap = new Map();
    const oldTransactionsMap = new Map();

    for (const acc of oldAccounts) {
      oldBalancesMap.set(acc.accountCode, calculateNetBalance(acc));
      if (acc.transactions && acc.transactions.length > 0) {
        oldTransactionsMap.set(acc.accountCode, acc.transactions);
      }
    }

    // ⚠️ Check the clear-transactions flag (when merging with 30/06 balances)
    const shouldClearTransactions = clearTransactions;

    // Archive the outgoing file's amanat statement before its
    // transactions are cleared, so كشف الأمانات for that day stays
    // printable after the new file replaces it (Ashraf, 2026-12-30).
    // Best-effort: a failed archive must not block the daily upload,
    // but it is logged loudly rather than silently.
    if (shouldClearTransactions) {
      try {
        await archiveCurrentStatement();
      } catch (archiveErr) {
        console.error("Failed to archive amanat statement:", archiveErr);
      }
    }
    
    console.log("🔍 POST /api/data - clearTransactions flag:", shouldClearTransactions);
    console.log("🔍 POST /api/data - body structure:", {
      hasData: !!body.data,
      dataLength: dataToSave.length,
      hasClearFlag: 'clearTransactions' in body,
      clearValue: body.clearTransactions
    });

    // Merge transactions into the new data being saved (unless the request carries the clear flag)
    for (const newAcc of dataToSave) {
      if (shouldClearTransactions) {
        // Clear old transactions when merging
        newAcc.transactions = [];
        console.log(`✅ تم تعيين transactions = [] للحساب ${newAcc.accountCode}`);
      } else {
        // Keep old transactions in normal cases
        const oldTx = oldTransactionsMap.get(newAcc.accountCode);
        newAcc.transactions = oldTx || [];
        if (oldTx && oldTx.length > 0) {
          console.log(`📌 تم الحفاظ على ${oldTx.length} معاملات للحساب ${newAcc.accountCode}`);
        }
      }
    }

    // Replace all data with the new uploaded data
    await AccountData.deleteMany({});
    if (dataToSave && dataToSave.length > 0) {
      await AccountData.insertMany(dataToSave);
    }

    // A new daily file is worked from scratch with a new amanat
    // statement: start a new amanah batch so the sequence restarts
    // from 1 for this file's accounts (also on a same-day re-upload).
    if (shouldClearTransactions) {
      await startNewAmanahBatch(dateRange);
    }

    await logActivity(actor, "data.upload", {
      details: {
        accounts: dataToSave.length,
        source,
        skippedExcluded: skippedExcluded.length,
      },
    });

    // Compare new balances with old ones and send push notifications
    for (const newAcc of dataToSave) {
      const newBal = calculateNetBalance(newAcc);
      const oldBal = oldBalancesMap.get(newAcc.accountCode);
      // Notify client if balance changed
      if (oldBal === undefined || Math.abs(oldBal - newBal) > 0.001) {
        // Execute asynchronously
        sendBalanceNotification(newAcc.accountCode, newBal);
      }
    }

    // Save dateRange if provided
    if (dateRange !== null) {
      await Settings.findOneAndUpdate(
        { key: "dateRange" },
        { value: dateRange },
        { upsert: true, returnDocument: "after" }
      );
    }

    // 🔥 Invalidate all data cache
    invalidateCache("data:");
    console.log("🗑️ Data cache invalidated after bulk upload");

    console.log("POST /api/data: Saved", dataToSave.length, "items to MongoDB");
    return NextResponse.json({
      success: true,
      savedCount: dataToSave.length,
      skippedExcluded,
      timestamp: Date.now(),
    });
  } catch (error) {
    console.error("POST /api/data Error:", error);
    if (error.name === "AuthError") {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }
    if (error.name === "ForbiddenError") {
      return NextResponse.json(
        { success: false, error: "Forbidden - Admin only" },
        { status: 403 },
      );
    }
    return NextResponse.json(
      { success: false, error: error.message },
      { status: 500 },
    );
  }
}
