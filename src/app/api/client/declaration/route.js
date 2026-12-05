import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { requireAuth, assertActionAllowedDuringImpersonation, AuthError, ForbiddenError } from "@/lib/auth";
import { ALLOWED_IMAGE_TYPES, MAX_IMAGE_BYTES } from "@/lib/depositSubmission";
import { COMPANY_OFFICIAL_NAME, depositsAllowed, PAPER_DECLARATION_ENABLED } from "@/lib/paperDeclaration";
import User from "@/models/User";
import PaperDeclaration from "@/models/PaperDeclaration";
import PaperDeclarationImage from "@/models/PaperDeclarationImage";

export const dynamic = "force-dynamic";

/**
 * The paper-declaration endpoints for clients.
 * GET  — the declaration status of the office (company account) this
 *        login belongs to, plus the data the print template needs.
 * POST — upload the photo of the signed, stamped paper. One record
 *        per office; re-uploading replaces the photo and returns the
 *        declaration to "pending" until accounts management approves
 *        it again. Approval is accounts management's alone.
 */

async function requireLinkedClient(request) {
  const decoded = requireAuth(request);
  await connectToDatabase();

  const userId = decoded.userId || decoded.id;
  const user = userId ? await User.findById(userId).lean() : null;
  if (!user || !user.isActive) {
    return {
      response: NextResponse.json(
        { success: false, error: "الحساب غير موجود أو غير مفعّل" },
        { status: 403 },
      ),
    };
  }
  if (String(user.role).toLowerCase() !== "client") {
    return {
      response: NextResponse.json(
        { success: false, error: "الإقرار الورقي متاح لحسابات العملاء فقط" },
        { status: 403 },
      ),
    };
  }
  if (!user.accountCode || !user.linkedAccountName) {
    return {
      response: NextResponse.json(
        {
          success: false,
          error:
            "حسابك غير مرتبط بعد بحساب شركة — يرجى مراجعة الإدارة لإتمام الربط أولاً",
        },
        { status: 403 },
      ),
    };
  }
  return { user };
}

function declarationView(d) {
  if (!d) {
    return { status: "none", depositsAllowed: !PAPER_DECLARATION_ENABLED };
  }
  return {
    status: d.status,
    depositsAllowed: !PAPER_DECLARATION_ENABLED || depositsAllowed(d),
    uploadedByUsername: d.uploadedByUsername,
    uploadedAt: d.createdAt,
    updatedAt: d.updatedAt,
    reviewedBy: d.reviewedBy || "",
    reviewedAt: d.reviewedAt,
    reviewNote: d.reviewNote || "",
    originalReceived: !!d.originalReceived,
    originalReceivedAt: d.originalReceivedAt,
    hasImage: true,
  };
}

export async function GET(request) {
  try {
    const { user, response } = await requireLinkedClient(request);
    if (response) return response;

    const declaration = await PaperDeclaration.findOne({
      accountCode: user.accountCode,
    }).lean();

    return NextResponse.json({
      success: true,
      accountCode: user.accountCode,
      linkedAccountName: user.linkedAccountName,
      companyName: COMPANY_OFFICIAL_NAME,
      declaration: declarationView(declaration),
    });
  } catch (error) {
    console.error("GET /api/client/declaration error:", error);
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: "غير مصرح، يرجى تسجيل الدخول أولاً" },
        { status: 401 },
      );
    }
    return NextResponse.json(
      { success: false, error: "حدث خطأ في الخادم أثناء جلب حالة الإقرار" },
      { status: 500 },
    );
  }
}

export async function POST(request) {
  try {
    const { user, response } = await requireLinkedClient(request);
    if (response) return response;
    assertActionAllowedDuringImpersonation(requireAuth(request));

    const form = await request.formData();
    const image = form.get("image");
    if (!image || typeof image === "string") {
      return NextResponse.json(
        { success: false, error: "يرجى إرفاق صورة الإقرار الورقي" },
        { status: 400 },
      );
    }
    if (!ALLOWED_IMAGE_TYPES.includes(image.type)) {
      return NextResponse.json(
        { success: false, error: "صيغة الصورة غير مدعومة — استخدم صورة JPG أو PNG أو WebP" },
        { status: 400 },
      );
    }
    if (image.size > MAX_IMAGE_BYTES) {
      return NextResponse.json(
        { success: false, error: "حجم الصورة أكبر من الحد المسموح (5 ميجابايت)" },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await image.arrayBuffer());
    const imageHash = createHash("sha256").update(buffer).digest("hex");

    // The same photo can never serve two different offices.
    const clash = await PaperDeclarationImage.findOne({ hash: imageHash })
      .select("declarationId")
      .lean();
    if (clash) {
      const owner = await PaperDeclaration.findById(clash.declarationId)
        .select("accountCode")
        .lean();
      if (owner && owner.accountCode !== user.accountCode) {
        return NextResponse.json(
          { success: false, error: "هذه الصورة مسجلة لحساب شركة آخر — صوّر إقرار مكتبك الخاص" },
          { status: 409 },
        );
      }
    }

    const declaration = await PaperDeclaration.findOneAndUpdate(
      { accountCode: user.accountCode },
      {
        accountCode: user.accountCode,
        linkedAccountName: user.linkedAccountName,
        uploadedByUserId: user._id,
        uploadedByUsername: user.username,
        imageHash,
        imageContentType: image.type,
        imageSize: buffer.length,
        status: "pending",
        reviewedBy: "",
        reviewedAt: null,
        reviewNote: "",
        originalReceived: false,
        originalReceivedAt: null,
        originalReceivedBy: "",
      },
      { upsert: true, returnDocument: "after" },
    );

    await PaperDeclarationImage.findOneAndUpdate(
      { declarationId: declaration._id },
      {
        declarationId: declaration._id,
        hash: imageHash,
        data: buffer,
        contentType: image.type,
        size: buffer.length,
      },
      { upsert: true },
    );

    return NextResponse.json({
      success: true,
      declaration: declarationView(declaration.toObject()),
    });
  } catch (error) {
    console.error("POST /api/client/declaration error:", error);
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: "غير مصرح، يرجى تسجيل الدخول أولاً" },
        { status: 401 },
      );
    }
    if (error?.code === 11000) {
      return NextResponse.json(
        { success: false, error: "هذه الصورة مسجلة من قبل — لا يمكن رفع نفس الصورة مرتين" },
        { status: 409 },
      );
    }
    if (error instanceof ForbiddenError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 403 },
      );
    }
    return NextResponse.json(
      { success: false, error: "حدث خطأ في الخادم أثناء رفع الإقرار" },
      { status: 500 },
    );
  }
}
