import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { requireAccountsManager, assertActionAllowedDuringImpersonation, AuthError, ForbiddenError } from "@/lib/auth";
import { validateReviewInput } from "@/lib/depositReview";
import {
  sendDepositApprovedNotification,
  sendDepositRejectedNotification,
} from "@/lib/depositNotification";
import DepositRequest from "@/models/DepositRequest";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/deposits/[id]/review
 * Accounting decision on one pending deposit — accounts management
 * only (إدارة الحسابات); no other role may accept or reject deposits,
 * and the action is also blocked during an impersonation session.
 * Approve: the deposit is confirmed, the client is notified by push,
 * and the amount appears automatically in his consolidated balance.
 * Reject: requires a reason, which the client sees.
 */
export async function POST(request, { params }) {
  try {
    const decoded = requireAccountsManager(request);
    assertActionAllowedDuringImpersonation(decoded);
    await connectToDatabase();

    const { id } = await params;
    const body = await request.json().catch(() => null);
    const validation = validateReviewInput(body || {});
    if (!validation.ok) {
      return NextResponse.json(
        { success: false, error: validation.error },
        { status: 400 },
      );
    }

    const deposit = await DepositRequest.findById(id);
    if (!deposit) {
      return NextResponse.json(
        { success: false, error: "طلب الإيداع غير موجود" },
        { status: 404 },
      );
    }
    if (deposit.status !== "pending") {
      return NextResponse.json(
        {
          success: false,
          error: `تمت مراجعة هذا الطلب من قبل (الحالة الحالية: ${deposit.status === "confirmed" ? "تم التأكيد" : "مرفوض"})`,
        },
        { status: 409 },
      );
    }

    const isApprove = validation.action === "approve";
    deposit.status = isApprove ? "confirmed" : "rejected";
    deposit.reviewedBy = decoded.username || "";
    deposit.reviewedAt = new Date();
    deposit.reviewNote = validation.note;
    await deposit.save();

    // Notify the client (best effort — a push failure never undoes the review).
    if (isApprove) {
      await sendDepositApprovedNotification(deposit.userId, {
        reference: deposit.reference,
        amount: deposit.amount,
        bank: deposit.bank,
      });
    } else {
      await sendDepositRejectedNotification(deposit.userId, {
        reference: deposit.reference,
        amount: deposit.amount,
        note: validation.note,
      });
    }

    return NextResponse.json({
      success: true,
      reference: deposit.reference,
      status: deposit.status,
      reviewedAt: deposit.reviewedAt,
      message: isApprove
        ? `تم تأكيد إيداع ${deposit.reference} وإدراجه في حساب العميل`
        : `تم رفض إيداع ${deposit.reference}`,
    });
  } catch (error) {
    console.error("POST /api/admin/deposits/[id]/review error:", error);
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: "غير مصرح، يرجى تسجيل الدخول أولاً" },
        { status: 401 },
      );
    }
    if (error instanceof ForbiddenError) {
      return NextResponse.json(
        { success: false, error: "مراجعة الإيداعات متاحة لإدارة الحسابات فقط" },
        { status: 403 },
      );
    }
    return NextResponse.json(
      { success: false, error: "حدث خطأ في الخادم أثناء مراجعة الإيداع" },
      { status: 500 },
    );
  }
}
