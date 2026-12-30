import { NextResponse } from "next/server";
import { requireAdmin, assertActionAllowedDuringImpersonation } from "@/lib/auth";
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
import { currentAmanahBatchId, amanahCounterKey } from "@/lib/amanahCounter";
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
        rows: buildStatementRows(accounts, companyLinks),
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

// Change an amanah number. If the target number is already used,
// the caller must say what to do with the other amanah: "swap"
// exchanges the two numbers, "remove" deletes the other's number.
// Without an action the conflict is reported back (409) so the UI
// can alert first — never a silent duplicate.
export async function PATCH(request) {
  try {
    const actor = requireAdmin(request);
    assertActionAllowedDuringImpersonation(actor);
    const body = await request.json().catch(() => ({}));
    const accountCode = String(body.accountCode || "");
    const fromNumber = Number(body.fromNumber);
    const toNumber = Number(body.toNumber);
    const conflictAction = body.conflictAction;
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
    const accounts = await AccountData.find({
      "transactions.amanahNumber": { $in: [fromNumber, toNumber] },
    });
    let source = null;
    let conflict = null;
    for (const account of accounts) {
      for (const t of account.transactions || []) {
        if (t.type !== "deduction") continue;
        if (t.amanahNumber === fromNumber && account.accountCode === accountCode) {
          source = { account, transaction: t };
        } else if (t.amanahNumber === toNumber) {
          conflict = { account, transaction: t };
        }
      }
    }
    if (!source) {
      return NextResponse.json(
        { success: false, error: "الأمانة غير موجودة" },
        { status: 404 },
      );
    }
    if (conflict && conflictAction !== "swap" && conflictAction !== "remove") {
      return NextResponse.json(
        {
          success: false,
          conflict: true,
          error: `رقم الأمانة ${toNumber} مستخدم بالفعل لحساب «${conflict.account.account}»`,
          conflictAccountName: conflict.account.account,
        },
        { status: 409 },
      );
    }
    source.transaction.amanahNumber = toNumber;
    await source.account.save();
    if (conflict) {
      if (conflictAction === "swap") {
        conflict.transaction.amanahNumber = fromNumber;
      } else {
        conflict.transaction.amanahNumber = undefined;
        conflict.transaction.amanahBatch = undefined;
        conflict.transaction.amanahDate = undefined;
      }
      await conflict.account.save();
    }
    // The batch counter never moves backwards, but a manual jump
    // above it must raise it so the next deduction cannot repeat
    // the number just taken.
    const batchId = await currentAmanahBatchId();
    await Settings.findOneAndUpdate(
      { key: amanahCounterKey(batchId) },
      { $max: { value: toNumber } },
      { upsert: true },
    );
    await logActivity(actor, "amanah_statement.renumber", {
      details: { accountCode, fromNumber, toNumber, conflictAction: conflictAction || null },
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
