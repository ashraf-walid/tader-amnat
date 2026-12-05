import jwt from "jsonwebtoken";
import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import {
  requireAuth,
  requireOwner,
  verifyToken,
  getTokenFromReq,
  JWT_SECRET,
  AuthError,
  ForbiddenError,
} from "@/lib/auth";
import {
  OWNER_SESSION_COOKIE,
  IMPERSONATION_TTL_SECONDS,
  canImpersonate,
  canRestoreOwnerSession,
  impersonationLandingPath,
} from "@/lib/impersonation";
import User from "@/models/User";
import ActivityLog from "@/models/ActivityLog";

export const dynamic = "force-dynamic";

const COOKIE_BASE = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
};

async function logImpersonation(action, owner, target) {
  try {
    await ActivityLog.create({
      actorId: String(owner.userId || owner.id || ""),
      actorName: owner.username || "غير معروف",
      actorRole: "owner",
      action,
      target: {
        kind: "user",
        id: String(target?._id || target?.id || ""),
        name: target?.username || "",
        accountCode: target?.accountCode != null ? String(target.accountCode) : "",
      },
      details: {},
    });
  } catch (error) {
    console.error(`Failed to log ${action}:`, error);
  }
}

/**
 * GET /api/auth/impersonation
 * Status for the impersonation banner: is the current session an
 * impersonation session, and as whom?
 */
export async function GET(request) {
  try {
    const decoded = requireAuth(request);
    if (!decoded.impersonatedBy) {
      return NextResponse.json({ success: true, active: false });
    }
    return NextResponse.json({
      success: true,
      active: true,
      username: decoded.username,
      role: decoded.role,
      impersonatorName: decoded.impersonatorName || "",
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: true, active: false });
    }
    console.error("GET /api/auth/impersonation error:", error);
    return NextResponse.json({ success: true, active: false });
  }
}

/**
 * POST /api/auth/impersonation  { userId }
 * Owner only: parks the owner's session in the owner-session cookie
 * and replaces the auth cookie with a real session for the target
 * user (same claims as login, plus the impersonatedBy marker), so
 * every route — including the client's own balance path — behaves
 * exactly as it does for that user.
 */
export async function POST(request) {
  try {
    const owner = requireOwner(request);
    const body = await request.json().catch(() => null);
    const userId = body?.userId;
    if (!userId) {
      return NextResponse.json(
        { success: false, error: "يرجى تحديد المستخدم المراد معاينته" },
        { status: 400 },
      );
    }

    await connectToDatabase();
    const target = await User.findById(userId).lean();

    const verdict = canImpersonate(owner, target);
    if (!verdict.ok) {
      return NextResponse.json(
        { success: false, error: verdict.error },
        { status: 403 },
      );
    }

    const originalToken = getTokenFromReq(request);
    const impersonationToken = jwt.sign(
      {
        userId: target._id.toString(),
        id: target._id.toString(),
        username: target.username,
        role: target.role,
        accountCode: target.accountCode,
        impersonatedBy: String(owner.userId || owner.id || ""),
        impersonatedByUsername: String(owner.username || ""),
        impersonatorName: owner.username || "",
      },
      JWT_SECRET,
      { expiresIn: IMPERSONATION_TTL_SECONDS },
    );

    await logImpersonation("impersonation.start", owner, target);

    const response = NextResponse.json({
      success: true,
      user: { username: target.username, role: target.role },
      redirectTo: impersonationLandingPath(target.role),
      message: `أنت الآن تعاين التطبيق كـ ${target.username}`,
    });
    response.cookies.set("auth-token", impersonationToken, {
      ...COOKIE_BASE,
      maxAge: IMPERSONATION_TTL_SECONDS,
    });
    response.cookies.set(OWNER_SESSION_COOKIE, originalToken, {
      ...COOKIE_BASE,
      maxAge: 7 * 24 * 60 * 60,
    });
    return response;
  } catch (error) {
    console.error("POST /api/auth/impersonation error:", error);
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: "غير مصرح، يرجى تسجيل الدخول أولاً" },
        { status: 401 },
      );
    }
    if (error instanceof ForbiddenError) {
      return NextResponse.json(
        { success: false, error: "المعاينة متاحة للمالك فقط" },
        { status: 403 },
      );
    }
    return NextResponse.json(
      { success: false, error: "حدث خطأ أثناء بدء المعاينة" },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/auth/impersonation
 * Ends impersonation: restores the parked owner session and clears
 * the parking cookie.
 */
export async function DELETE(request) {
  try {
    const current = requireAuth(request);
    if (!current.impersonatedBy) {
      return NextResponse.json(
        { success: false, error: "أنت لست في وضع المعاينة" },
        { status: 400 },
      );
    }

    const ownerToken = request.cookies.get(OWNER_SESSION_COOKIE)?.value;
    if (!ownerToken) {
      return NextResponse.json(
        { success: false, error: "جلسة المالك الأصلية غير موجودة — سجّل الدخول من جديد" },
        { status: 400 },
      );
    }

    let owner;
    try {
      owner = verifyToken(ownerToken);
    } catch {
      owner = null;
    }
    if (!canRestoreOwnerSession(owner)) {
      const response = NextResponse.json(
        { success: false, error: "جلسة المالك الأصلية انتهت — سجّل الدخول من جديد" },
        { status: 401 },
      );
      response.cookies.set("auth-token", "", { ...COOKIE_BASE, maxAge: 0 });
      response.cookies.set(OWNER_SESSION_COOKIE, "", { ...COOKIE_BASE, maxAge: 0 });
      return response;
    }

    await connectToDatabase();
    await logImpersonation("impersonation.stop", owner, {
      _id: current.userId || current.id,
      username: current.username,
      accountCode: current.accountCode,
    });

    const response = NextResponse.json({
      success: true,
      message: "تم إنهاء المعاينة والعودة إلى حساب المالك",
    });
    response.cookies.set("auth-token", ownerToken, {
      ...COOKIE_BASE,
      maxAge: 7 * 24 * 60 * 60,
    });
    response.cookies.set(OWNER_SESSION_COOKIE, "", { ...COOKIE_BASE, maxAge: 0 });
    return response;
  } catch (error) {
    console.error("DELETE /api/auth/impersonation error:", error);
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: "غير مصرح، يرجى تسجيل الدخول أولاً" },
        { status: 401 },
      );
    }
    return NextResponse.json(
      { success: false, error: "حدث خطأ أثناء إنهاء المعاينة" },
      { status: 500 },
    );
  }
}
