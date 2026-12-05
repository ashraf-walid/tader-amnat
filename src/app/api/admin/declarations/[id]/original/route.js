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
 * POST /api/admin/declarations/[id]/original
 * Records that the company received the paper ORIGINAL of an approved
 * declaration (the upload itself is only a photo copy). Accounts
 * management only.
 */
export async function POST(request, { params }) {
  try {
    const decoded = requireAccountsManager(request);
    assertActionAllowedDuringImpersonation(decoded);
    await connectToDatabase();

    const { id } = await params;
    const declaration = await PaperDeclaration.findById(id);
    if (!declaration) {
      return NextResponse.json(
        { success: false, error: "الإقرار غير موجود" },
        { status: 404 },
      );
    }
    if (declaration.status !== "approved") {
      return NextResponse.json(
        { success: false, error: "لا يُسجَّل استلام الأصل إلا لإقرار معتمد" },
        { status: 409 },
      );
    }
    if (declaration.originalReceived) {
      return NextResponse.json(
        { success: false, error: "الأصل مسجّل استلامه من قبل" },
        { status: 409 },
      );
    }

    declaration.originalReceived = true;
    declaration.originalReceivedAt = new Date();
    declaration.originalReceivedBy = decoded.username || "";
    await declaration.save();

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("POST /api/admin/declarations/[id]/original error:", error);
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: "غير مصرح، يرجى تسجيل الدخول أولاً" },
        { status: 401 },
      );
    }
    if (error instanceof ForbiddenError) {
      return NextResponse.json(
        { success: false, error: error.message || "تسجيل استلام الأصل متاح لإدارة الحسابات فقط" },
        { status: 403 },
      );
    }
    return NextResponse.json(
      { success: false, error: "حدث خطأ في الخادم أثناء تسجيل استلام الأصل" },
      { status: 500 },
    );
  }
}
