import { NextResponse } from "next/server";
import { requireAdmin, requireAshraf, assertActionAllowedDuringImpersonation } from "@/lib/auth";
import { connectToDatabase } from "@/lib/mongodb";
import AccountData from "@/models/AccountData";
import Settings from "@/models/Settings";
import AmanahStatement from "@/models/AmanahStatement";
import {
  getCompanyLinks,
  saveCompanyLinks,
  buildStatementRows,
  currentStatementDate,
  accountNamesMatch,
} from "@/lib/amanahStatement";
import { currentAmanahBatchId, amanahCounterKey, compactAmanahSequence } from "@/lib/amanahCounter";
import { logActivity } from "@/lib/activityLog";

export const dynamic = "force-dynamic";

// The amanat statement (كشف الأمانات). Whoever can open the
// accounts page may view, edit and print it (Ashraf, 2026-12-30) —
// requireAdmin is exactly that set of roles.

function authErrorResponse(err) {
  if (err.name === "AuthError" || err.name === "ForbiddenError") {
    return NextResponse.json({ success: false, error: "غير مصرح" }, { status: 403 });
  }
  return null;
}

export async function GET(request) {
  try {
    requireAdmin(request);
    await connectToDatabase();
    // The sequence never shows gaps: close any holes left by
    // earlier manual edits before building the statement.
    await compactAmanahSequence(await currentAmanahBatchId());
    const [accounts, companyLinks, archives] = await Promise.all([
      AccountData.find({}).lean(),
      getCompanyLinks(),
      AmanahStatement.find({})
        .sort({ statementDate: -1 })
        .select("batchId statementDate dateRange rows")
        .lean(),
    ]);
    return NextResponse.json({
      success: true,
      current: {
        batchId: await currentAmanahBatchId(),
        statementDate: await currentStatementDate(accounts),
        rows: buildStatementRows(
          accounts,
          companyLinks,
          await currentAmanahBatchId(),
          (await Settings.findOne({ key: "amanahBatch" }).lean())?.value
            ?.startedAt,
        ),
      },
      archives,
      companyLinksCount: Object.keys(companyLinks).length,
    });
  } catch (err) {
    return (
      authErrorResponse(err) ||
      NextResponse.json({ success: false, error: err.message }, { status: 500 })
    );
  }
}

// Import company names from the Excel file (parsed in the browser;
// rows arrive as { payeeName, contractCustomerName, amanahNumber }).
// Saves the name links and compares the Excel amanah numbers with
// the app's to surface any difference.
export async function POST(request) {
  try {
    const actor = requireAdmin(request);
    assertActionAllowedDuringImpersonation(actor);
    const body = await request.json().catch(() => ({}));
    const rows = Array.isArray(body.rows) ? body.rows : [];
    if (rows.length === 0) {
      return NextResponse.json(
        { success: false, error: "الملف لا يحتوي على صفوف صالحة" },
        { status: 400 },
      );
    }
    await connectToDatabase();
    const saved = await saveCompanyLinks(rows);

    // Comparison by amanah number: Excel vs app.
    const accounts = await AccountData.find({}).lean();
    const appByNumber = new Map();
    for (const account of accounts) {
      for (const t of account.transactions || []) {
        if (t.type === "deduction" && t.amanahNumber) {
          appByNumber.set(t.amanahNumber, account.account || "");
        }
      }
    }
    const differences = [];
    const excelNumbers = new Set();
    for (const row of rows) {
      const num = Number(row?.amanahNumber);
      if (!Number.isInteger(num) || num <= 0) continue;
      excelNumbers.add(num);
      const appName = appByNumber.get(num);
      if (!appName) {
        differences.push({
          amanahNumber: num,
          kind: "in-excel-not-in-app",
          excelName: row.payeeName || "",
        });
      } else if (!accountNamesMatch(appName, row.payeeName || "")) {
        differences.push({
          amanahNumber: num,
          kind: "name-mismatch",
          excelName: row.payeeName || "",
          appName,
        });
      }
    }
    if (excelNumbers.size > 0) {
      for (const [num, appName] of appByNumber) {
        if (!excelNumbers.has(num)) {
          differences.push({
            amanahNumber: num,
            kind: "in-app-not-in-excel",
            appName,
          });
        }
      }
    }
    differences.sort((a, b) => a.amanahNumber - b.amanahNumber);

    await logActivity(actor, "amanah_statement.import_company_names", {
      details: { saved, differences: differences.length },
    });
    return NextResponse.json({ success: true, saved, differences });
  } catch (err) {
    console.error("Company-names import error:", err);
    return (
      authErrorResponse(err) ||
      NextResponse.json(
        { success: false, error: err.message || "فشل الاستيراد" },
        { status: 500 },
      )
    );
  }
}

// Change an amanah number, shifting the amanat between the old and
// new places one step (ترحيل) so the sequence stays complete with
// no duplicates and no gaps: moving an amanah earlier pushes the
// ones in between one step later, moving it later pulls them one
// step earlier. Moving beyond the last number simply takes that
// number and raises the batch counter.
export async function PATCH(request) {
  try {
    const actor = requireAdmin(request);
    assertActionAllowedDuringImpersonation(actor);
    const body = await request.json().catch(() => ({}));
    const accountCode = String(body.accountCode || "");
    const fromNumber = Number(body.fromNumber);
    const toNumber = Number(body.toNumber);
    if (
      !accountCode ||
      !Number.isInteger(fromNumber) ||
      !Number.isInteger(toNumber) ||
      toNumber <= 0
    ) {
      return NextResponse.json(
        { success: false, error: "رقم الأمانة الجديد غير صالح" },
        { status: 400 },
      );
    }
    if (fromNumber === toNumber) {
      return NextResponse.json({ success: true, unchanged: true });
    }
    await connectToDatabase();
    const currentBatchId = await currentAmanahBatchId();
    // Find the amanah by its number on this account, in whatever
    // batch it was stamped — the column shows numbers from the
    // file they belong to, which may not be the current batch if a
    // newer file was uploaded since. Prefer the current batch when
    // the same number exists in more than one.
    const accounts = await AccountData.find({
      "transactions.amanahNumber": { $exists: true },
    });
    const normalizeCode = (code) =>
      String(code || "").trim().replace(/^0+(?=\d)/, "");
    let source = null;
    const sameNumber = [];
    for (const account of accounts) {
      for (const t of account.transactions || []) {
        if (t.type !== "deduction" || t.amanahNumber !== fromNumber) continue;
        sameNumber.push({ account, transaction: t });
        if (normalizeCode(account.accountCode) !== normalizeCode(accountCode)) continue;
        if (!source || t.amanahBatch === currentBatchId) {
          source = { account, transaction: t };
        }
      }
    }
    // The number alone identifies an amanah within its batch. If the
    // account code the page sent does not match the stored one
    // (formatting differences between the uploaded file and the
    // database copy) but exactly one amanah carries this number,
    // that is unambiguously the one being edited.
    if (!source && sameNumber.length === 1) {
      source = sameNumber[0];
    }
    if (!source) {
      return NextResponse.json(
        {
          success: false,
          error: `الأمانة رقم ${fromNumber} غير موجودة على الحساب ${accountCode} — اضغط «تحديث من السيرفر» وحاول تاني`,
        },
        { status: 404 },
      );
    }
    const batchId = source.transaction.amanahBatch || currentBatchId;
    // No gaps ever (Ashraf, 2026-12-30): close existing holes
    // first, then clamp the target inside the sequence — moving an
    // amanah past the end puts it last, never beyond it. Compaction
    // may renumber the source itself, so reload and find it again
    // by account, amount and date before shifting.
    const sourceAmount = source.transaction.amount;
    const sourceDate = String(source.transaction.date);
    const sequenceLength = await compactAmanahSequence(batchId);
    const freshAccounts = await AccountData.find({
      "transactions.amanahNumber": { $exists: true },
    });
    let freshSource = null;
    for (const account of freshAccounts) {
      if (String(account.accountCode || "") !== String(source.account.accountCode || "")) continue;
      for (const t of account.transactions || []) {
        if (
          t.type === "deduction" &&
          t.amanahBatch === batchId &&
          t.amount === sourceAmount &&
          String(t.date) === sourceDate
        ) {
          freshSource = { account, transaction: t };
        }
      }
    }
    if (freshSource) source = freshSource;
    const currentNumber = source.transaction.amanahNumber;
    const targetNumber = Math.min(toNumber, sequenceLength);
    const between = [];
    for (const account of freshAccounts) {
      for (const t of account.transactions || []) {
        if (t.type !== "deduction" || t.amanahBatch !== batchId) continue;
        if (t === source.transaction) continue;
        if (
          targetNumber < currentNumber &&
          t.amanahNumber >= targetNumber &&
          t.amanahNumber < currentNumber
        ) {
          between.push({ account, transaction: t, delta: 1 });
        } else if (
          targetNumber > currentNumber &&
          t.amanahNumber > currentNumber &&
          t.amanahNumber <= targetNumber
        ) {
          between.push({ account, transaction: t, delta: -1 });
        }
      }
    }
    const touched = new Set();
    for (const { account, transaction, delta } of between) {
      transaction.amanahNumber += delta;
      touched.add(account);
    }
    source.transaction.amanahNumber = targetNumber;
    touched.add(source.account);
    for (const account of touched) await account.save();
    // The batch counter never moves backwards, but a manual jump
    // above it must raise it so the next deduction cannot repeat
    // the number just taken.
    await Settings.findOneAndUpdate(
      { key: amanahCounterKey(batchId) },
      { $max: { value: targetNumber } },
      { upsert: true },
    );
    await logActivity(actor, "amanah_statement.renumber", {
      details: { accountCode, fromNumber, toNumber, shifted: between.length },
    });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Amanah renumber error:", err);
    return (
      authErrorResponse(err) ||
      NextResponse.json(
        { success: false, error: err.message || "فشل تعديل الرقم" },
        { status: 500 },
      )
    );
  }
}

// Write one company name by hand on the statement (Ashraf,
// 2026-12-30) for accounts the Excel import did not cover. Saved
// in the same links store, so later statements reuse it.
export async function PUT(request) {
  try {
    const actor = requireAdmin(request);
    assertActionAllowedDuringImpersonation(actor);
    const body = await request.json().catch(() => ({}));
    const accountName = String(body.accountName || "").trim();
    const companyName = String(body.companyName || "").trim();
    if (!accountName || !companyName) {
      return NextResponse.json(
        { success: false, error: "اسم الحساب واسم الشركة مطلوبين" },
        { status: 400 },
      );
    }
    await connectToDatabase();
    await saveCompanyLinks([{ payeeName: accountName, contractCustomerName: companyName }]);
    await logActivity(actor, "amanah_statement.company_name", {
      details: { accountName, companyName },
    });
    return NextResponse.json({ success: true });
  } catch (err) {
    return (
      authErrorResponse(err) ||
      NextResponse.json(
        { success: false, error: err.message || "فشل حفظ اسم الشركة" },
        { status: 500 },
      )
    );
  }
}

// Delete one archived statement (Ashraf, 2026-12-30) to clean up
// stored statement data. The current statement is not an archive
// and cannot be deleted here.
export async function DELETE(request) {
  try {
    const actor = requireAshraf(request);
    assertActionAllowedDuringImpersonation(actor);
    const id = new URL(request.url).searchParams.get("id") || "";
    if (!id) {
      return NextResponse.json(
        { success: false, error: "معرّف الكشف مطلوب" },
        { status: 400 },
      );
    }
    await connectToDatabase();
    const deleted = await AmanahStatement.findByIdAndDelete(id).lean();
    if (!deleted) {
      return NextResponse.json(
        { success: false, error: "الكشف غير موجود" },
        { status: 404 },
      );
    }
    await logActivity(actor, "amanah_statement.delete_archive", {
      details: { id, statementDate: deleted.statementDate },
    });
    return NextResponse.json({ success: true });
  } catch (err) {
    return (
      authErrorResponse(err) ||
      NextResponse.json(
        { success: false, error: err.message || "فشل حذف الكشف" },
        { status: 500 },
      )
    );
  }
}
