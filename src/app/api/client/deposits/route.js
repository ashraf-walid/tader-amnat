import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { requireAuth, assertActionAllowedDuringImpersonation, AuthError, ForbiddenError } from "@/lib/auth";
import {
  validateDepositInput,
  formatDepositReference,
  imageExpiresAt,
  resolveDepositBanks,
  DECLARATION_TEXT,
  DECLARATION_VERSION,
} from "@/lib/depositSubmission";
import User from "@/models/User";
import Settings from "@/models/Settings";
import DepositRequest from "@/models/DepositRequest";
import PaperDeclaration from "@/models/PaperDeclaration";
import { depositsAllowed, PAPER_DECLARATION_ENABLED } from "@/lib/paperDeclaration";
import DepositImage from "@/models/DepositImage";

export const dynamic = "force-dynamic";

const DUPLICATE_IMAGE_MESSAGE =
  "هذه الصورة تم تقديمها من قبل — لا يمكن إرسال نفس صورة الإيداع مرتين";

/**
 * Loads the submitting user and enforces the deposit-submission rules:
 * a platform CLIENT whose login is linked to a company account (code +
 * official name). Linking is the prerequisite for submitting deposits.
 * Returns { user } or { response } with the error to send back.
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
        { success: false, error: "تقديم الإيداعات متاح لحسابات العملاء فقط" },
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
            "حسابك غير مرتبط بعد بحساب شركة — يرجى مراجعة الإدارة لإتمام الربط قبل تقديم أي إيداع",
        },
        { status: 403 },
      ),
    };
  }
  return { user };
}

/**
 * POST /api/client/deposits
 * A linked client submits a bank deposit: amount + bank + deposit
 * image only, plus his explicit in-request declaration. The image is stored in
 * MongoDB and auto-deleted after one week; the request record and the
 * image hash are the permanent proof. Returns the reference number as
 * the client's receipt.
 *
 * FormData fields: amount (number), bank (string), declaration
 * ("true"), image (file).
 */
export async function POST(request) {
  try {
    const { user, response } = await requireLinkedClient(request);
    if (response) return response;
    assertActionAllowedDuringImpersonation(requireAuth(request));

    // The paper-declaration gate (Ashraf's ruling, 2026-12-05): an
    // office may not submit deposits until its standing signed and
    // stamped paper declaration is approved by accounts management.
    const paper = await PaperDeclaration.findOne({
      accountCode: user.accountCode,
    })
      .select("status")
      .lean();
    if (PAPER_DECLARATION_ENABLED && !depositsAllowed(paper)) {
      return NextResponse.json(
        {
          success: false,
          error:
            "تقديم الإيداعات متوقف لحساب شركتكم حتى اعتماد الإقرار الورقي — اطبع القالب من صفحة «الإقرار الورقي» ووقّعه واختمه وارفعه من حسابك، وسيُفتح التقديم فور اعتماد إدارة الحسابات له",
        },
        { status: 403 },
      );
    }

    const form = await request.formData().catch(() => null);
    if (!form) {
      return NextResponse.json(
        { success: false, error: "تعذر قراءة بيانات الطلب" },
        { status: 400 },
      );
    }

    const banksSetting = await Settings.findOne({ key: "depositBanks" }).select("value").lean();
    const banks = resolveDepositBanks(banksSetting?.value);

    const image = form.get("image");
    const hasImage = image && typeof image === "object" && typeof image.arrayBuffer === "function";
    const validation = validateDepositInput({
      amount: form.get("amount"),
      bank: form.get("bank"),
      banks,
      imageType: hasImage ? image.type : undefined,
      imageSize: hasImage ? image.size : undefined,
      declarationAccepted: form.get("declaration") === "true",
    });
    if (!validation.ok) {
      return NextResponse.json(
        { success: false, error: validation.error },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await image.arrayBuffer());
    const imageHash = createHash("sha256").update(buffer).digest("hex");

    // The same image can never be submitted twice (the unique index on
    // imageHash is the hard guard; this pre-check gives a clean reply).
    const existing = await DepositRequest.findOne({ imageHash }).select("_id reference").lean();
    if (existing) {
      return NextResponse.json(
        { success: false, error: DUPLICATE_IMAGE_MESSAGE, reference: existing.reference },
        { status: 409 },
      );
    }

    // Sequential reference number, atomic via the Settings counter.
    const counter = await Settings.findOneAndUpdate(
      { key: "depositReferenceCounter" },
      { $inc: { value: 1 } },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );
    const reference = formatDepositReference(counter?.value);
    const expiresAt = imageExpiresAt(new Date());

    let deposit;
    try {
      deposit = await DepositRequest.create({
        reference,
        userId: user._id,
        username: user.username,
        accountCode: user.accountCode,
        linkedAccountName: user.linkedAccountName,
        amount: validation.amount,
        bank: validation.bank,
        imageHash,
        imageContentType: image.type,
        imageSize: buffer.length,
        imageExpiresAt: expiresAt,
        declarationAccepted: true,
        declarationText: DECLARATION_TEXT,
        declarationVersion: DECLARATION_VERSION,
        declarationTextHash: createHash("sha256").update(DECLARATION_TEXT, "utf8").digest("hex"),
        status: "pending",
      });
      await DepositImage.create({
        requestId: deposit._id,
        hash: imageHash,
        data: buffer,
        contentType: image.type,
        size: buffer.length,
      });
    } catch (error) {
      // Lost a duplicate race or the image store failed: never leave an
      // orphan request behind.
      if (deposit?._id) {
        await DepositRequest.deleteOne({ _id: deposit._id }).catch(() => {});
      }
      if (error?.code === 11000) {
        return NextResponse.json(
          { success: false, error: DUPLICATE_IMAGE_MESSAGE },
          { status: 409 },
        );
      }
      throw error;
    }

    return NextResponse.json(
      {
        success: true,
        reference,
        status: "pending",
        amount: validation.amount,
        bank: validation.bank,
        accountCode: user.accountCode,
        linkedAccountName: user.linkedAccountName,
        submittedAt: deposit.createdAt,
        imageExpiresAt: expiresAt,
        message: `تم استلام طلب الإيداع بنجاح — رقمك المرجعي هو ${reference}`,
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("POST /api/client/deposits error:", error);
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: "غير مصرح، يرجى تسجيل الدخول أولاً" },
        { status: 401 },
      );
    }
    if (error instanceof ForbiddenError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 403 },
      );
    }
    return NextResponse.json(
      { success: false, error: "حدث خطأ في الخادم أثناء تقديم الإيداع" },
      { status: 500 },
    );
  }
}

/**
 * GET /api/client/deposits
 * The client's own submissions (his copies) — no image data, newest
 * first. `imageAvailable` tells whether the image is still within its
 * one-week retention window.
 */
export async function GET(request) {
  try {
    const { user, response } = await requireLinkedClient(request);
    if (response) return response;

    const banksSetting = await Settings.findOne({ key: "depositBanks" }).select("value").lean();
    const banks = resolveDepositBanks(banksSetting?.value);

    const deposits = await DepositRequest.find({ userId: user._id })
      .sort({ createdAt: -1 })
      .limit(50)
      .select(
        "reference amount bank status accountCode linkedAccountName imageHash imageExpiresAt createdAt",
      )
      .lean();

    const now = Date.now();
    return NextResponse.json({
      success: true,
      banks,
      deposits: deposits.map((d) => ({
        reference: d.reference,
        amount: d.amount,
        bank: d.bank || "",
        status: d.status,
        accountCode: d.accountCode,
        linkedAccountName: d.linkedAccountName,
        submittedAt: d.createdAt,
        imageExpiresAt: d.imageExpiresAt,
        imageAvailable: new Date(d.imageExpiresAt).getTime() > now,
      })),
    });
  } catch (error) {
    console.error("GET /api/client/deposits error:", error);
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: "غير مصرح، يرجى تسجيل الدخول أولاً" },
        { status: 401 },
      );
    }
    return NextResponse.json(
      { success: false, error: "حدث خطأ في الخادم أثناء جلب الإيداعات" },
      { status: 500 },
    );
  }
}
