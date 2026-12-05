import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { requireAccountsManager, AuthError, ForbiddenError } from "@/lib/auth";
import PaperDeclaration from "@/models/PaperDeclaration";
import PaperDeclarationImage from "@/models/PaperDeclarationImage";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/declarations/[id]/image
 * The uploaded declaration photo for review — accounts management
 * only. Kept permanently (no retention window, unlike receipts).
 */
export async function GET(request, { params }) {
  try {
    requireAccountsManager(request);
    await connectToDatabase();

    const { id } = await params;
    const declaration = await PaperDeclaration.findById(id)
      .select("_id imageContentType")
      .lean();
    if (!declaration) {
      return NextResponse.json(
        { success: false, error: "الإقرار غير موجود" },
        { status: 404 },
      );
    }
    const image = await PaperDeclarationImage.findOne({
      declarationId: declaration._id,
    }).lean();
    if (!image) {
      return NextResponse.json(
        { success: false, error: "صورة الإقرار غير موجودة" },
        { status: 404 },
      );
    }

    // BSON Binary → Buffer via the Binary's own buffer/position/length
    // (Buffer.from(binary) alone silently yields zero bytes).
    const raw = image.data;
    const buffer = Buffer.isBuffer(raw)
      ? raw
      : typeof raw?.length === "function" && raw.buffer
        ? Buffer.from(raw.buffer, raw.position || 0, raw.length())
        : Buffer.from(raw);

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": image.contentType || declaration.imageContentType || "image/jpeg",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("GET /api/admin/declarations/[id]/image error:", error);
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: "غير مصرح، يرجى تسجيل الدخول أولاً" },
        { status: 401 },
      );
    }
    if (error instanceof ForbiddenError) {
      return NextResponse.json(
        { success: false, error: "صورة الإقرار متاحة لإدارة الحسابات فقط" },
        { status: 403 },
      );
    }
    return NextResponse.json(
      { success: false, error: "حدث خطأ في الخادم أثناء جلب الصورة" },
      { status: 500 },
    );
  }
}
