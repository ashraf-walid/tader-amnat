import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { requireAccountsManager, AuthError, ForbiddenError } from "@/lib/auth";
import PaperDeclaration from "@/models/PaperDeclaration";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/declarations?status=pending|approved|rejected|all
 * Paper declarations awaiting or past review — accounts management
 * (إدارة الحسابات) only, the same exclusivity as deposit review.
 */
export async function GET(request) {
  try {
    requireAccountsManager(request);
    await connectToDatabase();

    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status") || "pending";
    const filter = status === "all" ? {} : { status };

    const declarations = await PaperDeclaration.find(filter)
      .sort({ createdAt: status === "pending" ? 1 : -1 })
      .limit(100)
      .lean();

    const countsRows = await PaperDeclaration.aggregate([
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]);
    const counts = { pending: 0, approved: 0, rejected: 0 };
    for (const row of countsRows) counts[row._id] = row.count;

    return NextResponse.json({
      success: true,
      counts,
      declarations: declarations.map((d) => ({
        id: String(d._id),
        accountCode: d.accountCode,
        linkedAccountName: d.linkedAccountName || "",
        uploadedByUsername: d.uploadedByUsername,
        uploadedAt: d.createdAt,
        status: d.status,
        reviewedBy: d.reviewedBy || "",
        reviewedAt: d.reviewedAt,
        reviewNote: d.reviewNote || "",
        originalReceived: !!d.originalReceived,
        originalReceivedAt: d.originalReceivedAt,
        originalReceivedBy: d.originalReceivedBy || "",
      })),
    });
  } catch (error) {
    console.error("GET /api/admin/declarations error:", error);
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: "غير مصرح، يرجى تسجيل الدخول أولاً" },
        { status: 401 },
      );
    }
    if (error instanceof ForbiddenError) {
      return NextResponse.json(
        { success: false, error: "مراجعة الإقرارات الورقية متاحة لإدارة الحسابات فقط" },
        { status: 403 },
      );
    }
    return NextResponse.json(
      { success: false, error: "حدث خطأ في الخادم أثناء جلب الإقرارات" },
      { status: 500 },
    );
  }
}
