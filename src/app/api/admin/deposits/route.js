import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { requireAdmin, AuthError, ForbiddenError } from "@/lib/auth";
import DepositRequest from "@/models/DepositRequest";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/deposits?status=pending|confirmed|rejected|all
 * The submitted-deposits list — VIEWABLE by all internal staff
 * (owner, admin, employee, accounts management) at Ashraf's ruling
 * (2026-12-05). Viewing is read-only for everyone except accounts
 * management: the approve/reject endpoint stays accounts-manager
 * only, as always.
 * Pending first (oldest
 * first, so the longest-waiting deposit is reviewed first).
 */
export async function GET(request) {
  try {
    requireAdmin(request);
    await connectToDatabase();

    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status") || "pending";
    const filter = status === "all" ? {} : { status };

    const deposits = await DepositRequest.find(filter)
      .sort({ createdAt: status === "pending" ? 1 : -1 })
      .limit(100)
      .select(
        "reference userId username accountCode linkedAccountName amount bank imageHash imageContentType imageSize imageExpiresAt declarationText declarationVersion status reviewedBy reviewedAt reviewNote createdAt updatedAt",
      )
      .lean();

    const counts = await DepositRequest.aggregate([
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]);
    const byStatus = { pending: 0, confirmed: 0, rejected: 0 };
    for (const row of counts) byStatus[row._id] = row.count;

    const now = Date.now();
    return NextResponse.json({
      success: true,
      counts: byStatus,
      deposits: deposits.map((d) => ({
        id: String(d._id),
        reference: d.reference,
        username: d.username,
        accountCode: d.accountCode,
        linkedAccountName: d.linkedAccountName,
        amount: d.amount,
        bank: d.bank || "",
        status: d.status,
        submittedAt: d.createdAt,
        reviewedBy: d.reviewedBy || "",
        reviewedAt: d.reviewedAt,
        reviewNote: d.reviewNote || "",
        declarationText: d.declarationText || "",
        declarationVersion: d.declarationVersion || 0,
        imageAvailable: new Date(d.imageExpiresAt).getTime() > now,
        imageExpiresAt: d.imageExpiresAt,
      })),
    });
  } catch (error) {
    console.error("GET /api/admin/deposits error:", error);
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: "غير مصرح، يرجى تسجيل الدخول أولاً" },
        { status: 401 },
      );
    }
    if (error instanceof ForbiddenError) {
      return NextResponse.json(
        { success: false, error: "عرض الإيداعات متاح لطاقم الإدارة والموظفين فقط" },
        { status: 403 },
      );
    }
    return NextResponse.json(
      { success: false, error: "حدث خطأ في الخادم أثناء جلب الإيداعات" },
      { status: 500 },
    );
  }
}
