import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import {
  requireOwner,
  assertNotImpersonating,
  AuthError,
  ForbiddenError,
} from "@/lib/auth";
import { logActivity } from "@/lib/activityLog";
import AccountData from "@/models/AccountData";
import DepositRequest from "@/models/DepositRequest";
import InvoiceDeduction from "@/models/InvoiceDeduction";
import OpeningBalance from "@/models/OpeningBalance";
import User from "@/models/User";
import {
  trialSignedBalance,
  suggestOpeningBalance,
  roundMoney,
} from "@/lib/openingBalance";

export const dynamic = "force-dynamic";

// Setting the consolidated-balance opening balance is restricted to
// ONE specific owner account (Ashraf's ruling, 2026-12-06): the
// username itself must be "ashraf" — same pattern as the database
// export and the Navis invoice upload, including the blanket
// impersonation block. The consolidated-balance READING side is the
// client's own page and is not affected by this guard.
const OPENING_BALANCE_OWNER_USERNAME = "ashraf";

function requireAshrafOwner(request) {
  const actor = requireOwner(request);
  assertNotImpersonating(actor);
  if (actor.username !== OPENING_BALANCE_OWNER_USERNAME) {
    throw new ForbiddenError("هذا الإجراء متاح لحساب المالك المحدد فقط");
  }
  return actor;
}

function errorResponse(error, context) {
  if (error instanceof AuthError || error?.name === "AuthError") {
    return NextResponse.json(
      { success: false, error: "غير مصرح، يرجى تسجيل الدخول أولاً" },
      { status: 401 },
    );
  }
  if (error instanceof ForbiddenError || error?.name === "ForbiddenError") {
    return NextResponse.json(
      { success: false, error: error.message || "غير مصرح" },
      { status: 403 },
    );
  }
  console.error(`${context} error:`, error);
  return NextResponse.json(
    { success: false, error: "حدث خطأ في الخادم" },
    { status: 500 },
  );
}

/**
 * The app-era movements already recorded for one company account:
 * confirmed deposits (found through the office's platform users AND
 * through the code stamped on the deposit itself — a deposit made
 * under an older code variant still belongs to the office) and the
 * deducted Navis invoices (keyed by the account code directly).
 */
async function appMovementsForAccount(accountCode) {
  const codeNumber = Number(accountCode);
  const officeUsers = await User.find({ accountCode: codeNumber })
    .select("_id")
    .lean();
  const userIds = officeUsers.map((u) => u._id);

  const [deposits, deductions] = await Promise.all([
    DepositRequest.find({
      status: "confirmed",
      $or: [{ userId: { $in: userIds } }, { accountCode: codeNumber }],
    })
      .select("amount")
      .lean(),
    InvoiceDeduction.find({ accountCode: String(accountCode) })
      .select("amount")
      .lean(),
  ]);

  return {
    depositsTotal: roundMoney(
      deposits.reduce((sum, d) => sum + (d.amount || 0), 0),
    ),
    deductionsTotal: roundMoney(
      deductions.reduce((sum, d) => sum + (d.amount || 0), 0),
    ),
  };
}

// GET ?accountCode=… — the current opening balance for the account,
// plus the computed suggestion that would make the consolidated
// statement agree with the current trial balance.
export async function GET(request) {
  try {
    requireAshrafOwner(request);
    const accountCode = String(
      new URL(request.url).searchParams.get("accountCode") || "",
    ).trim();
    if (!accountCode) {
      return NextResponse.json(
        { success: false, error: "كود الحساب مطلوب" },
        { status: 400 },
      );
    }

    await connectToDatabase();

    const [account, opening] = await Promise.all([
      AccountData.findOne({ accountCode }).select("account closingBalance").lean(),
      OpeningBalance.findOne({ accountCode }).lean(),
    ]);
    if (!account) {
      return NextResponse.json(
        { success: false, error: "حساب الشركة غير موجود في بيانات الميزان الحالية" },
        { status: 404 },
      );
    }

    const { depositsTotal, deductionsTotal } = await appMovementsForAccount(accountCode);
    const trialSigned = trialSignedBalance(account.closingBalance);

    return NextResponse.json({
      success: true,
      accountCode,
      accountName: account.account || "",
      openingBalance: opening ? opening.amount : null,
      openingUpdatedAt: opening ? opening.updatedAt : null,
      suggestion: {
        trialSigned,
        depositsTotal,
        deductionsTotal,
        suggestedOpening: suggestOpeningBalance({
          trialSigned,
          depositsTotal,
          deductionsTotal,
        }),
      },
    });
  } catch (error) {
    return errorResponse(error, "GET /api/admin/opening-balance");
  }
}

// POST { accountCode, amount } — sets (or changes) the opening balance.
// The amount is a signed consolidated-convention number the owner
// enters himself; the server stores exactly what he confirmed.
export async function POST(request) {
  try {
    const actor = requireAshrafOwner(request);
    const body = await request.json().catch(() => null);
    const accountCode = String(body?.accountCode ?? "").trim();
    const amount = Number(body?.amount);
    if (!accountCode || !Number.isFinite(amount)) {
      return NextResponse.json(
        { success: false, error: "كود الحساب وقيمة الرصيد الافتتاحي مطلوبان" },
        { status: 400 },
      );
    }

    await connectToDatabase();

    const account = await AccountData.findOne({ accountCode })
      .select("account")
      .lean();
    if (!account) {
      return NextResponse.json(
        { success: false, error: "حساب الشركة غير موجود في بيانات الميزان الحالية" },
        { status: 404 },
      );
    }

    const previous = await OpeningBalance.findOne({ accountCode }).lean();
    const saved = await OpeningBalance.findOneAndUpdate(
      { accountCode },
      {
        $set: {
          accountName: account.account || "",
          amount: roundMoney(amount),
          updatedBy: actor.username,
        },
      },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    ).lean();

    await logActivity(actor, "opening_balance.set", {
      target: { kind: "account", name: account.account || accountCode, accountCode },
      details: {
        accountCode,
        from: previous ? previous.amount : null,
        to: saved.amount,
      },
    });

    return NextResponse.json({
      success: true,
      accountCode,
      openingBalance: saved.amount,
    });
  } catch (error) {
    return errorResponse(error, "POST /api/admin/opening-balance");
  }
}
