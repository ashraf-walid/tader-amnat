import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { requireAuth, AuthError } from "@/lib/auth";
import User from "@/models/User";
import DepositRequest from "@/models/DepositRequest";
import InvoiceDeduction from "@/models/InvoiceDeduction";
import OpeningBalance from "@/models/OpeningBalance";

export const dynamic = "force-dynamic";

/**
 * GET /api/client/consolidated-balance
 * The client's "الرصيد المجمع": the balance built from accounting-
 * approved deposits — the amount appears here automatically, with its
 * date, the moment a deposit is approved — minus the Navis invoices
 * the owner applied as deductions for this company account (uploaded
 * from the Navis invoice export; see /api/admin/invoice-deductions).
 * Deposits are recorded per submitting login, while deductions belong
 * to the company account itself, so every login of the office sees
 * the same deducted invoices. The statement opens with the account's
 * opening balance (الرصيد الافتتاحي, set by the owner ashraf only)
 * when one is set: final = opening + deposits − deductions. Accounts
 * without one behave exactly as before (opening = 0).
 */
export async function GET(request) {
  try {
    const decoded = requireAuth(request);
    await connectToDatabase();

    const userId = decoded.userId || decoded.id;
    const user = userId ? await User.findById(userId).lean() : null;
    if (!user || !user.isActive) {
      return NextResponse.json(
        { success: false, error: "الحساب غير موجود أو غير مفعّل" },
        { status: 403 },
      );
    }
    if (String(user.role).toLowerCase() !== "client") {
      return NextResponse.json(
        { success: false, error: "صفحة الرصيد المجمع مخصصة لحسابات العملاء فقط" },
        { status: 403 },
      );
    }
    if (!user.accountCode || !user.linkedAccountName) {
      return NextResponse.json({
        success: true,
        hasAccountCode: false,
        message: "حسابك غير مرتبط بعد بحساب شركة — يرجى مراجعة الإدارة لإتمام الربط",
      });
    }

    const [confirmed, pending, invoiceDeductions, openingDoc] = await Promise.all([
      DepositRequest.find({ userId: user._id, status: "confirmed" })
        .sort({ reviewedAt: -1 })
        .select("reference amount bank reviewedAt createdAt")
        .lean(),
      DepositRequest.find({ userId: user._id, status: "pending" })
        .sort({ createdAt: -1 })
        .select("reference amount bank createdAt")
        .lean(),
      InvoiceDeduction.find({ accountCode: String(user.accountCode) })
        .sort({ invoiceDate: -1 })
        .select("invoiceNumber importer amount invoiceAmount fee invoiceDate")
        .lean(),
      OpeningBalance.findOne({ accountCode: String(user.accountCode) })
        .select("amount updatedAt")
        .lean(),
    ]);

    const openingBalance = openingDoc ? openingDoc.amount || 0 : 0;

    const confirmedTotal = confirmed.reduce((sum, d) => sum + (d.amount || 0), 0);
    const pendingTotal = pending.reduce((sum, d) => sum + (d.amount || 0), 0);
    const deductionsTotal = invoiceDeductions.reduce(
      (sum, d) => sum + (d.amount || 0),
      0,
    );

    return NextResponse.json({
      success: true,
      hasAccountCode: true,
      accountCode: user.accountCode,
      linkedAccountName: user.linkedAccountName,
      balance: openingBalance + confirmedTotal - deductionsTotal,
      openingBalance,
      hasOpeningBalance: Boolean(openingDoc),
      openingSetAt: openingDoc ? openingDoc.updatedAt : null,
      confirmedTotal,
      deductionsTotal,
      pendingTotal,
      confirmed: confirmed.map((d) => ({
        reference: d.reference,
        amount: d.amount,
        bank: d.bank || "",
        submittedAt: d.createdAt,
        confirmedAt: d.reviewedAt,
      })),
      pending: pending.map((d) => ({
        reference: d.reference,
        amount: d.amount,
        bank: d.bank || "",
        submittedAt: d.createdAt,
      })),
      deductions: invoiceDeductions.map((d) => ({
        id: String(d._id),
        label: `فاتورة ${d.invoiceNumber}`,
        importer: d.importer || "",
        amount: d.amount,
        invoiceAmount: d.invoiceAmount,
        fee: d.fee || 0,
        date: d.invoiceDate,
      })),
    });
  } catch (error) {
    console.error("GET /api/client/consolidated-balance error:", error);
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: "غير مصرح، يرجى تسجيل الدخول أولاً" },
        { status: 401 },
      );
    }
    return NextResponse.json(
      { success: false, error: "حدث خطأ في الخادم أثناء جلب الرصيد المجمع" },
      { status: 500 },
    );
  }
}
