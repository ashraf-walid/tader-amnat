import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import {
  requireAccountsManager,
  assertActionAllowedDuringImpersonation,
  AuthError,
  ForbiddenError,
} from "@/lib/auth";
import PaperDeclaration from "@/models/PaperDeclaration";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/declarations/[id]/review  { action: "approve"|"reject", note? }
 * Approving a paper declaration opens deposit submission for the
 * whole office. Accounts management ONLY — not even the owner — and
 * never during impersonation, exactly like deposit review. A
 * declaration can be reviewed only while pending; rejection requires
 * a reason the office will see.
 */
export async function POST(request, { params }) {
  try {
    const decoded = requireAccountsManager(request);
    assertActionAllowedDuringImpersonation(decoded);
    await connectToDatabase();

    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const action = body?.action;
    const note = typeof body?.note === "string" ? body.note.trim() : "";

    if (action !== "approve" && action !== "reject") {
      return NextResponse.json(
        { success: false, error: "إجراء غير صحيح — اختر اعتماد أو رفض" },
        { status: 400 },
      );
    }
    if (action === "reject" && !note) {
      return NextResponse.json(
        { success: false, error: "يرجى كتابة سبب الرفض ليظهر للمكتب" },
        { status: 400 },
      );
    }

    const declaration = await PaperDeclaration.findById(id);
    if (!declaration) {
      return NextResponse.json(
        { success: false, error: "الإقرار غير موجود" },
        { status: 404 },
      );
    }
    if (declaration.status !== "pending") {
      return NextResponse.json(
        { success: false, error: "تمت مراجعة هذا الإقرار من قبل ولا يمكن مراجعته مرة أخرى" },
        { status: 409 },
      );
    }

    declaration.status = action === "approve" ? "approved" : "rejected";
    declaration.reviewedBy = decoded.username || "";
    declaration.reviewedAt = new Date();
    declaration.reviewNote = note;
    await declaration.save();

    return NextResponse.json({
      success: true,
      status: declaration.status,
    });
  } catch (error) {
    console.error("POST /api/admin/declarations/[id]/review error:", error);
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: "غير مصرح، يرجى تسجيل الدخول أولاً" },
        { status: 401 },
      );
    }
    if (error instanceof ForbiddenError) {
      return NextResponse.json(
        { success: false, error: error.message || "مراجعة الإقرارات متاحة لإدارة الحسابات فقط" },
        { status: 403 },
      );
    }
    return NextResponse.json(
      { success: false, error: "حدث خطأ في الخادم أثناء مراجعة الإقرار" },
      { status: 500 },
    );
  }
}
