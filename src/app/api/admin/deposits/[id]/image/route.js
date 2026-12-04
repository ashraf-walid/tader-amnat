import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { requireAccountsManager, AuthError, ForbiddenError } from "@/lib/auth";
import DepositImage from "@/models/DepositImage";
import DepositRequest from "@/models/DepositRequest";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/deposits/[id]/image
 * The deposit receipt image for accounting review — accounts
 * management only (إدارة الحسابات).
 * Returns 410 when the image has passed its one-week retention and
 * was auto-deleted; the request record and hash remain.
 */
export async function GET(request, { params }) {
  try {
    requireAccountsManager(request);
    await connectToDatabase();

    const { id } = await params;
    const deposit = await DepositRequest.findById(id).select("_id imageContentType").lean();
    if (!deposit) {
      return NextResponse.json(
        { success: false, error: "طلب الإيداع غير موجود" },
        { status: 404 },
      );
    }
    const image = await DepositImage.findOne({ requestId: deposit._id }).lean();
    if (!image) {
      return NextResponse.json(
        { success: false, error: "انتهت مدة الاحتفاظ بالصورة (أسبوع) وتم حذفها تلقائيًا" },
        { status: 410 },
      );
    }

    // With .lean() the data field comes back as a BSON Binary, not a
    // Node Buffer — Buffer.from(binary) silently yields ZERO bytes and
    // the browser shows a broken image. Convert through the Binary's
    // own buffer/position/length instead.
    const raw = image.data;
    const buffer = Buffer.isBuffer(raw)
      ? raw
      : typeof raw?.length === "function" && raw.buffer
        ? Buffer.from(raw.buffer, raw.position || 0, raw.length())
        : Buffer.from(raw);

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": image.contentType || deposit.imageContentType || "image/jpeg",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("GET /api/admin/deposits/[id]/image error:", error);
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: "غير مصرح، يرجى تسجيل الدخول أولاً" },
        { status: 401 },
      );
    }
    if (error instanceof ForbiddenError) {
      return NextResponse.json(
        { success: false, error: "عرض صور الإيداعات متاح لإدارة الحسابات فقط" },
        { status: 403 },
      );
    }
    return NextResponse.json(
      { success: false, error: "حدث خطأ في الخادم أثناء جلب الصورة" },
      { status: 500 },
    );
  }
}
