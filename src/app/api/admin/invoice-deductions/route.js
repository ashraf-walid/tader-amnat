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
import InvoiceDeduction from "@/models/InvoiceDeduction";
import User from "@/models/User";
import { sendInvoiceDeductionNotification } from "@/lib/invoiceDeductionNotification";
import {
  extractNavisInvoiceRows,
  matchPayeeToAccount,
  parseInvoiceDate,
  INVOICE_DEDUCTION_FEE,
  deductionTotal,
} from "@/lib/invoiceDeductions";

export const dynamic = "force-dynamic";

// Uploading Navis invoice files for deduction is restricted to ONE
// specific owner account (Ashraf's ruling, 2026-12-06): not "any
// owner" — the username itself must be "ashraf", exactly like the full
// database export. The admin page only shows the entry to that
// account, and this route enforces the same rule server-side.
// Impersonation is blocked entirely (also like the export): the upload
// must happen from ashraf's own session.
const DEDUCTION_OWNER_USERNAME = "ashraf";

function requireAshrafOwner(request) {
  const actor = requireOwner(request);
  assertNotImpersonating(actor);
  if (actor.username !== DEDUCTION_OWNER_USERNAME) {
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

// GET — the deductions already applied (latest first), so the owner can
// see what has been deducted so far and from which uploads.
export async function GET(request) {
  try {
    requireAshrafOwner(request);
    await connectToDatabase();

    const deductions = await InvoiceDeduction.find({})
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();

    return NextResponse.json({
      success: true,
      deductions: deductions.map((d) => ({
        id: String(d._id),
        invoiceNumber: d.invoiceNumber,
        accountCode: d.accountCode,
        accountName: d.accountName,
        importer: d.importer || "",
        invoiceAmount: d.invoiceAmount,
        fee: d.fee || 0,
        amount: d.amount,
        invoiceDate: d.invoiceDate,
        sourceFileName: d.sourceFileName || "",
        appliedAt: d.createdAt,
      })),
    });
  } catch (error) {
    return errorResponse(error, "GET /api/admin/invoice-deductions");
  }
}

// POST — two steps of one flow:
//   mode "preview": parse the uploaded sheet (row arrays from the
//     browser) and report, per invoice, whether its payee matched a
//     company account, is unmatched/ambiguous, is a duplicate of an
//     already-applied invoice, or is unreadable. NOTHING is saved.
//   mode "apply": after the owner confirms the preview (choosing
//     accounts by hand for unmatched rows), re-validate everything
//     server-side and insert all rows — or none when anything is off.
export async function POST(request) {
  try {
    const actor = requireAshrafOwner(request);
    const body = await request.json().catch(() => null);
    if (!body || (body.mode !== "preview" && body.mode !== "apply")) {
      return NextResponse.json(
        { success: false, error: "طلب غير صالح" },
        { status: 400 },
      );
    }

    await connectToDatabase();

    if (body.mode === "preview") {
      const { rows, invalid, headerFound } = extractNavisInvoiceRows(
        body.sheetRows,
      );
      if (!headerFound) {
        return NextResponse.json(
          {
            success: false,
            error:
              "لم يتم العثور على أعمدة فواتير Navis في هذا الملف (Final Nbr / Owed). تأكد أن الملف هو تصدير فواتير Navis.",
          },
          { status: 400 },
        );
      }

      const [accounts, existing] = await Promise.all([
        AccountData.find({}).select("account accountCode").lean(),
        InvoiceDeduction.find({
          invoiceNumber: { $in: rows.map((r) => r.invoiceNumber) },
        })
          .select("invoiceNumber")
          .lean(),
      ]);
      const accountList = accounts
        .map((a) => ({
          accountCode: String(a.accountCode ?? ""),
          account: a.account || "",
        }))
        .filter((a) => a.accountCode);
      const alreadyApplied = new Set(existing.map((d) => d.invoiceNumber));

      const seenInFile = new Set();
      const previewRows = rows.map((row) => {
        // Every invoice carries the flat fee on top of its Navis
        // amount; the preview shows the real deducted total.
        const withFee = {
          ...row,
          fee: INVOICE_DEDUCTION_FEE,
          totalAmount: deductionTotal(row.amount),
        };
        if (alreadyApplied.has(row.invoiceNumber)) {
          return { ...withFee, status: "duplicate", account: null };
        }
        if (seenInFile.has(row.invoiceNumber)) {
          return { ...withFee, status: "duplicateInFile", account: null };
        }
        seenInFile.add(row.invoiceNumber);
        const match = matchPayeeToAccount(row.payeeName, accountList);
        return {
          ...withFee,
          status: match.status,
          account: match.account
            ? {
                accountCode: match.account.accountCode,
                account: match.account.account,
              }
            : null,
          candidates: (match.candidates || []).map((c) => ({
            accountCode: c.accountCode,
            account: c.account,
          })),
        };
      });

      return NextResponse.json({
        success: true,
        rows: previewRows,
        invalid,
        accounts: accountList,
      });
    }

    // ─── mode "apply" ────────────────────────────────────────────────
    const fileName = String(body.fileName || "").trim();
    const input = Array.isArray(body.rows) ? body.rows : [];
    if (!input.length) {
      return NextResponse.json(
        { success: false, error: "لا توجد فواتير لتطبيقها" },
        { status: 400 },
      );
    }

    const accounts = await AccountData.find({})
      .select("account accountCode")
      .lean();
    const accountByCode = new Map(
      accounts.map((a) => [
        String(a.accountCode ?? ""),
        { accountCode: String(a.accountCode ?? ""), account: a.account || "" },
      ]),
    );

    // Validate EVERYTHING before inserting anything: a confirmed batch
    // applies in full or not at all.
    const problems = [];
    const seen = new Set();
    const docs = [];
    for (const row of input) {
      const invoiceNumber = String(row?.invoiceNumber ?? "").trim();
      const accountCode = String(row?.accountCode ?? "").trim();
      const amount = Number(row?.amount);
      const date = parseInvoiceDate(row?.date);
      if (!invoiceNumber) {
        problems.push("فاتورة بدون رقم");
        continue;
      }
      if (seen.has(invoiceNumber)) {
        problems.push(`رقم الفاتورة ${invoiceNumber} مكرر داخل نفس الرفع`);
        continue;
      }
      seen.add(invoiceNumber);
      const account = accountByCode.get(accountCode);
      if (!account) {
        problems.push(`الفاتورة ${invoiceNumber}: حساب الشركة (${accountCode}) غير موجود`);
        continue;
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        problems.push(`الفاتورة ${invoiceNumber}: مبلغ غير صالح`);
        continue;
      }
      if (!date) {
        problems.push(`الفاتورة ${invoiceNumber}: تاريخ غير صالح`);
        continue;
      }
      docs.push({
        invoiceNumber,
        accountCode: account.accountCode,
        accountName: account.account,
        payeeNameRaw: String(row?.payeeName ?? "").trim(),
        importer: String(row?.importer ?? "").trim(),
        // The fee is computed HERE, from the file's amount — the
        // client's numbers are never trusted for money.
        invoiceAmount: amount,
        fee: INVOICE_DEDUCTION_FEE,
        amount: deductionTotal(amount),
        invoiceDate: date,
        uploadedBy: actor.username,
        sourceFileName: fileName,
      });
    }

    if (problems.length) {
      return NextResponse.json(
        { success: false, error: "تعذّر التطبيق", problems },
        { status: 400 },
      );
    }

    const clashes = await InvoiceDeduction.find({
      invoiceNumber: { $in: docs.map((d) => d.invoiceNumber) },
    })
      .select("invoiceNumber")
      .lean();
    if (clashes.length) {
      return NextResponse.json(
        {
          success: false,
          error: "بعض الفواتير مطبّقة من قبل ولم يتم خصم أي فاتورة",
          problems: clashes.map(
            (c) => `الفاتورة ${c.invoiceNumber} مخصومة من قبل`,
          ),
        },
        { status: 409 },
      );
    }

    await InvoiceDeduction.insertMany(docs);
    const total = docs.reduce((sum, d) => sum + d.amount, 0);

    await logActivity(actor, "invoice_deductions.apply", {
      details: { count: docs.length, total, fileName },
    });

    // Notify every platform login of each affected office (an office
    // can have several logins sharing one account). A notification
    // failure never undoes the deduction.
    try {
      const byAccount = new Map();
      for (const d of docs) {
        const group = byAccount.get(d.accountCode) || [];
        group.push(d);
        byAccount.set(d.accountCode, group);
      }
      for (const [accountCode, group] of byAccount) {
        const officeUsers = await User.find({
          accountCode: Number(accountCode),
          role: "client",
          isActive: true,
        })
          .select("_id")
          .lean();
        const summary = {
          count: group.length,
          total: group.reduce((sum, d) => sum + d.amount, 0),
          invoiceNumber: group[0].invoiceNumber,
          importer: group[0].importer,
        };
        await Promise.allSettled(
          officeUsers.map((u) => sendInvoiceDeductionNotification(u._id, summary)),
        );
      }
    } catch (notifyError) {
      console.error("Invoice deduction notifications failed:", notifyError);
    }

    return NextResponse.json({
      success: true,
      applied: docs.length,
      total,
    });
  } catch (error) {
    return errorResponse(error, "POST /api/admin/invoice-deductions");
  }
}
