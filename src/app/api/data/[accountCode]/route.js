import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import AccountData from "@/models/AccountData";
import Settings from "@/models/Settings";
import { requireAdmin, assertActionAllowedDuringImpersonation } from "@/lib/auth";
import { diffTransactions, logActivity, logBalanceChange } from "@/lib/activityLog";
import { invalidateCache } from "@/lib/cache";
import { calculateNetBalance, sendBalanceNotification } from "@/lib/balanceNotification";
import {
  reserveAmanahNumbers,
  currentAmanahBatchId,
  shiftAmanahNumbersFrom,
} from "@/lib/amanahCounter";
import { amanahDateKey } from "@/lib/amanahNumber";

export const dynamic = "force-dynamic";

/**
 * GET /api/data/[accountCode]
 * Returns just the account name for the given code — admin only.
 */
export async function GET(request, { params }) {
  try {
    requireAdmin(request);
    const { accountCode } = await params;
    await connectToDatabase();
    const account = await AccountData.findOne({ accountCode }).select("account accountCode").lean();
    if (!account) {
      return NextResponse.json({ success: false, error: "Account not found" }, { status: 404 });
    }
    return NextResponse.json({ success: true, accountName: account.account, accountCode: account.accountCode });
  } catch (error) {
    if (error.name === "AuthError" || error.name === "ForbiddenError") {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

/**
 * PATCH /api/data/[accountCode]
 * Update a single account's transactions
 */
export async function PATCH(request, { params }) {
  try {
    const actor = requireAdmin(request);
    assertActionAllowedDuringImpersonation(actor);

    const { accountCode } = await params;
    const body = await request.json();
    const { transactions } = body;

    if (!transactions || !Array.isArray(transactions)) {
      return NextResponse.json(
        {
          success: false,
          error: "Transactions array is required",
        },
        { status: 400 },
      );
    }

    await connectToDatabase();

    const existingAccount = await AccountData.findOne({ accountCode }).lean();
    if (!existingAccount) {
      return NextResponse.json(
        {
          success: false,
          error: "Account not found",
        },
        { status: 404 },
      );
    }
    // A stale browser copy must not resurrect a previous day's
    // transactions (found 2027-01-01: saving from a local copy
    // that had not refreshed after the daily upload brought back
    // 30/12 transactions on 31/12). The normal workflow — تحديث
    // من السيرفر after upload — already prevents this; this guard
    // closes it on the server regardless: transactions stamped
    // with another batch, or dated before the current file's
    // batch started, are dropped from the save.
    const currentBatchId = await currentAmanahBatchId();
    const batchDoc = await Settings.findOne({ key: "amanahBatch" }).lean();
    const batchStartedAt = batchDoc?.value?.startedAt
      ? new Date(batchDoc.value.startedAt).getTime()
      : null;
    const currentTransactions = transactions.filter((t) => {
      if (t.amanahBatch && t.amanahBatch !== currentBatchId) return false;
      if (
        batchStartedAt &&
        (new Date(t.date).getTime() || 0) < batchStartedAt
      ) {
        return false;
      }
      return true;
    });

    const oldBal = calculateNetBalance(existingAccount);
    const {
      transactions: stampedTransactions,
      added,
      addedTransactions,
      removed,
    } = diffTransactions(
      existingAccount.transactions,
      currentTransactions,
      actor.username,
    );

    // Amanah number: every NEW manual deduction takes the next number
    // in the current uploaded file's sequence (1, 2, 3, …) — each new
    // daily file starts a new batch and a new statement from 1.
    // Assigned here, on the server, from an atomic per-batch counter
    // — never on the client — so two devices saving at the same
    // moment cannot take the same number. An edited deduction keeps
    // the number and batch it already carries; only deductions
    // without a number are stamped, into the current batch.
    const deductionsToStamp = addedTransactions.filter(
      (t) => t.type === "deduction" && !t.amanahNumber,
    );
    if (deductionsToStamp.length > 0) {
      const dateKey = amanahDateKey();
      const batchId = await currentAmanahBatchId();
      // A chosen amanah number (Ashraf, 2026-12-30): the deduction
      // takes that exact place in the sequence and every amanah at
      // or after it shifts one step later (ترحيل) — no duplicates,
      // no gaps created. Without a chosen number it takes the next
      // in sequence as before.
      const desiredNumber = Number(body.amanahNumber);
      if (
        deductionsToStamp.length === 1 &&
        Number.isInteger(desiredNumber) &&
        desiredNumber > 0
      ) {
        await shiftAmanahNumbersFrom(batchId, desiredNumber);
        // The shift also moved this account's other amanat in the
        // database, but stampedTransactions was built from the
        // pre-shift copy and is about to overwrite them — apply the
        // same shift here so the overwrite cannot undo it.
        for (const t of stampedTransactions) {
          if (
            t !== deductionsToStamp[0] &&
            t.type === "deduction" &&
            t.amanahBatch === batchId &&
            typeof t.amanahNumber === "number" &&
            t.amanahNumber >= desiredNumber
          ) {
            t.amanahNumber += 1;
          }
        }
        deductionsToStamp[0].amanahNumber = desiredNumber;
        deductionsToStamp[0].amanahDate = dateKey;
        deductionsToStamp[0].amanahBatch = batchId;
      } else {
        const firstNumber = await reserveAmanahNumbers(
          deductionsToStamp.length,
          batchId,
        );
        deductionsToStamp.forEach((t, i) => {
          t.amanahNumber = firstNumber + i;
          t.amanahDate = dateKey;
          t.amanahBatch = batchId;
        });
      }
    }

    // Update only the transactions field for this specific account
    const updatedAccount = await AccountData.findOneAndUpdate(
      { accountCode },
      { $set: { transactions: stampedTransactions } },
      { returnDocument: "after" },
    );

    if (!updatedAccount) {
      return NextResponse.json(
        {
          success: false,
          error: "Account not found",
        },
        { status: 404 },
      );
    }

    // Compare new balance with old balance and send notification if changed
    const newBal = calculateNetBalance(updatedAccount);
    if (Math.abs(oldBal - newBal) > 0.001) {
      sendBalanceNotification(accountCode, newBal);
    }

    // 🔥 Invalidate cache for data pages
    invalidateCache("data:");
    console.log("🗑️ Data cache invalidated after transaction update");

    if (added.length > 0 || removed.length > 0) {
      const additions = added.filter((t) => t.type === "addition").length;
      const deductions = added.filter((t) => t.type === "deduction").length;
      await logBalanceChange(actor, {
        additions,
        deductions,
        removed: removed.length,
      });
    }

    return NextResponse.json({
      success: true,
      account: updatedAccount,
      message: "تم تحديث المعاملات بنجاح",
    });
  } catch (error) {
    console.error("PATCH /api/data/[accountCode] Error:", error);
    if (error.name === "AuthError" || error.name === "ForbiddenError") {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }
    return NextResponse.json(
      { success: false, error: error.message },
      { status: 500 },
    );
  }
}
