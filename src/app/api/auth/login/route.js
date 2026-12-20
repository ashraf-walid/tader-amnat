import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import User from "@/models/User";
import jwt from "jsonwebtoken";
import { JWT_SECRET } from "@/lib/auth";
import { normalizeUsername, passwordVariants } from "@/lib/credentialNormalize";

// SECURITY VULNERABILITIES — DEFERRED — Planned for remediation in early 2027:
//
// 1. NO RATE LIMITING: This endpoint has no brute-force protection.
//    An attacker can send unlimited login attempts without any throttling,
//    lockout, or CAPTCHA. A proper fix would add IP-based rate limiting
//    (e.g., via middleware or a service like Upstash) and lock the account
//    after N consecutive failed attempts.
//
// 2. DEMO CREDENTIALS IN README: The public README exposes a demo account
//    (username: admin / password: 123). If this account exists in production
//    with the same credentials, it is a ready-made attack vector.
//    Action required before going fully public: either remove/rotate those
//    credentials in production, or remove them from the README entirely.

export const dynamic = "force-dynamic";

/**
 * POST /api/auth/login
 * User login endpoint
 */
export async function POST(request) {
  try {
    const body = await request.json();
    const { username, password, remember } = body;

    // Session duration: 14 days if "remember me", otherwise 7 days
    const sessionDays = remember ? 14 : 7;
    const sessionSeconds = sessionDays * 24 * 60 * 60;

    // Validation
    if (!username || !password) {
      return NextResponse.json(
        {
          success: false,
          error: "اسم المستخدم وكلمة المرور مطلوبان",
        },
        { status: 400 },
      );
    }

    await connectToDatabase();

    // Find user — exact form first, then the canonical stripped form
    // (rescues usernames typed with pasted invisible characters)
    let user = await User.findOne({
      username: username.toLowerCase().trim(),
    });
    if (!user) {
      const canonical = normalizeUsername(username);
      if (canonical && canonical !== username.toLowerCase().trim()) {
        user = await User.findOne({ username: canonical });
      }
    }

    if (!user) {
      // Last resort, only after both direct lookups failed: legacy
      // accounts stored with a non-canonical username (e.g. Fathy with
      // alef maksura) whose owner now types the canonical form (Fathi).
      // Scan the (small) users collection comparing canonical forms;
      // accept only an unambiguous single match, and heal the stored
      // username to its canonical form when that form is still free.
      const canonical = normalizeUsername(username);
      if (canonical) {
        const allUsers = await User.find({}).select("username").lean();
        const matches = allUsers.filter((u) => normalizeUsername(u.username) === canonical);
        if (matches.length === 1) {
          user = await User.findById(matches[0]._id);
          if (user && user.username !== canonical) {
            const clash = await User.findOne({ username: canonical, _id: { $ne: user._id } });
            if (!clash) {
              await User.findByIdAndUpdate(user._id, { $set: { username: canonical } });
              user.username = canonical;
            }
          }
        }
      }
    }

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          error: "اسم المستخدم أو كلمة المرور غير صحيحة",
        },
        { status: 401 },
      );
    }

    // Check if account is active
    if (!user.isActive) {
      return NextResponse.json(
        {
          success: false,
          error: "هذا الحساب غير نشط",
        },
        { status: 403 },
      );
    }

    // Verify password — raw form first (existing accounts), then the
    // normalized variants (invisible chars / Arabic-Indic digits), so a
    // different keyboard never locks the user out
    let isPasswordValid = false;
    for (const variant of passwordVariants(password)) {
      if (await user.comparePassword(variant)) {
        isPasswordValid = true;
        break;
      }
    }

    if (!isPasswordValid) {

      return NextResponse.json(
        {
          success: false,
          error: "اسم المستخدم أو كلمة المرور غير صحيحة",
          remainingAttempts: user.attempts,
        },
        { status: 401 },
      );
    }

    // Update last login using findByIdAndUpdate to bypass bcrypt pre-save hook
    await User.findByIdAndUpdate(user._id, { $set: { lastLogin: new Date() } });

    // Generate JWT token
    const token = jwt.sign(
      {
        userId: user._id.toString(),
        id: user._id.toString(), // Add id for compatibility with requireAuth/me
        username: user.username,
        role: user.role,
        accountCode: user.accountCode,
      },
      JWT_SECRET,
      { expiresIn: `${sessionDays}d` },
    );

    // Return success with user data
    const userResponse = {
      id: user._id.toString(),
      username: user.username,
      phone: user.phone,
      officeName: user.officeName,
      role: user.role,
      attempts: user.attempts,
      lastLogin: user.lastLogin,
      accountCode: user.accountCode,
    };

    console.log("✅ User logged in:", user.username, `(${user.role})`);

    const response = NextResponse.json({
      success: true,
      user: userResponse,
      message: "تم تسجيل الدخول بنجاح",
    });

    // Set HTTP-only cookie
    // A fresh login abandons any parked impersonation session
    response.cookies.set("owner-session", "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 0,
      path: "/",
    });

    response.cookies.set("auth-token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: sessionSeconds, // 7 or 14 days based on "remember me"
      path: "/",
    });

    return response;
  } catch (error) {
    console.error("POST /api/auth/login Error:", error);
    return NextResponse.json(
      {
        success: false,
        error: "حدث خطأ أثناء تسجيل الدخول",
      },
      { status: 500 },
    );
  }
}
