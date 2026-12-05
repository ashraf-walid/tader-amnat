import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { requireAuth, AuthError } from "@/lib/auth";
import User from "@/models/User";
import PaperDeclaration from "@/models/PaperDeclaration";
import PaperDeclarationImage from "@/models/PaperDeclarationImage";

export const dynamic = "force-dynamic";

/**
 * GET /api/client/declaration/image
 * The office's own uploaded declaration photo — only a login of that
 * same office can view it.
 */
export async function GET(request) {
  try {
    const decoded = requireAuth(request);
    await connectToDatabase();

    const userId = decoded.userId || decoded.id;
    const user = userId ? await User.findById(userId).lean() : null;
    if (!user || !user.isActive || !user.accountCode) {
      return NextResponse.json(
        { success: false, error: "الحساب غير موجود أو غير مرتبط" },
        { status: 403 },
      );
    }

    const declaration = await PaperDeclaration.findOne({
      accountCode: user.accountCode,
    })
      .select("_id imageContentType")
      .lean();
    if (!declaration) {
      return NextResponse.json(
        { success: false, error: "لا يوجد إقرار مرفوع بعد" },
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

    // Same BSON Binary → Buffer care as the deposit image route:
    // Buffer.from(binary) alone silently yields zero bytes.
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
    console.error("GET /api/client/declaration/image error:", error);
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: "غير مصرح، يرجى تسجيل الدخول أولاً" },
        { status: 401 },
      );
    }
    return NextResponse.json(
      { success: false, error: "حدث خطأ في الخادم أثناء جلب الصورة" },
      { status: 500 },
    );
  }
}
