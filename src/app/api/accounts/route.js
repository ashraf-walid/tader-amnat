import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import User from "@/models/User";
import PushSubscription from "@/models/PushSubscription";
import CalculationLog from "@/models/CalculationLog";
import cache, { CacheKeys, CacheTTL, invalidateCache } from "@/lib/cache";
import { logActivity } from "@/lib/activityLog";
import { requireAdmin, requireOwnerOrAdmin, requireUserManagers, assertActionAllowedDuringImpersonation } from "@/lib/auth";
import { normalizeUsername, cleanPasswordForStorage } from "@/lib/credentialNormalize";
import { resolveCompanyAccount } from "@/lib/accountLink";

export const dynamic = "force-dynamic";

/**
 * GET /api/accounts
 * Get all user accounts with caching
 */
export async function GET(request) {
  try {
    // 🔒 Check admin permissions
    const decoded = requireAdmin(request);
    const isOwner = decoded.role === "owner";
    const { searchParams } = new URL(request.url);
    const forceFresh = searchParams.has("t");

    // 1️⃣ Try reading from memory (unless an immediate refresh was requested)
    const cachedAccounts = forceFresh ? null : cache.get(CacheKeys.ALL_ACCOUNTS);
    if (cachedAccounts !== null) {
      const visible = isOwner ? cachedAccounts : cachedAccounts.filter(a => a.role !== "owner");
      console.log("✅ Accounts from cache:", visible.length);
      return NextResponse.json(
        {
          success: true,
          accounts: visible,
          count: visible.length,
          timestamp: Date.now(),
          fromCache: true,
        },
        {
          headers: {
            "Cache-Control": "private, max-age=60, stale-while-revalidate=30",
          },
        },
      );
    }

    // 2️⃣ If not found, read from MongoDB
    await connectToDatabase();

    const users = await User.find({})
      .select("-password") // Exclude password from response
      .sort({ createdAt: -1 })
      .lean();

    // Transform _id to id for frontend compatibility
    const accounts = users.map((user) => ({
      id: user._id.toString(),
      username: user.username,
      phone: user.phone || "",
      officeName: user.officeName || "",
      role: user.role,
      attempts: user.attempts,
      calculationsCount: user.calculationsCount || 0,
      accountCode: user.accountCode,
      linkedAccountName: user.linkedAccountName || "",
      isActive: user.isActive,
      isPwaInstalled: user.isPwaInstalled || false,
      lastLogin: user.lastLogin,
      lastBalanceView: user.lastBalanceViewAt || null,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      hasNotifications: false,
    }));

    // 3️⃣ Compute the notification status and last invoice date for each account
    const userIds = users.map(u => u._id);
    const [subs, lastCalculations] = await Promise.all([
      PushSubscription.find({ userId: { $in: userIds } }).select('userId').lean(),
      CalculationLog.aggregate([
        { $match: { userId: { $in: userIds } } },
        { $group: { _id: "$userId", lastCalculation: { $max: "$createdAt" } } },
      ]),
    ]);

    const subSet = new Set(subs.map(s => s.userId.toString()));
    const calcDateMap = new Map(lastCalculations.map(c => [c._id.toString(), c.lastCalculation]));

    accounts.forEach(acc => {
      acc.hasNotifications = subSet.has(acc.id);
      acc.lastCalculation = calcDateMap.get(acc.id) || null;
    });

    // 3️⃣ Save in memory for 5 minutes
    cache.set(CacheKeys.ALL_ACCOUNTS, accounts, CacheTTL.ACCOUNTS_LIST);
    console.log("📦 Accounts cached:", accounts.length);

    const visible = isOwner ? accounts : accounts.filter(a => a.role !== "owner");

    return NextResponse.json(
      {
        success: true,
        accounts: visible,
        count: visible.length,
        timestamp: Date.now(),
        fromCache: false,
      },
      {
        headers: {
          "Cache-Control": "private, max-age=60, stale-while-revalidate=30",
        },
      },
    );
  } catch (error) {
    console.error("GET /api/accounts Error:", error);
    if (error.name === "AuthError" || error.name === "ForbiddenError") {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      );
    }
    return NextResponse.json(
      {
        success: false,
        error: "فشل في تحميل الحسابات",
        message: error.message,
      },
      { status: 500 },
    );
  }
}

/**
 * POST /api/accounts
 * Create a new user account
 */
export async function POST(request) {
  try {
    // 🔒 Check admin permissions
    const actor = requireUserManagers(request);
    assertActionAllowedDuringImpersonation(actor);

    const body = await request.json();
    const { username, password, phone, officeName, role, attempts, accountCode } = body;

    // Role-assignment guard: only the owner may grant the owner role,
    // and accounts_manager may not grant the admin role either —
    // otherwise the fenced role could escalate itself past its limits.
    const requestedRole = role || "client";
    if (actor.role !== "owner" && requestedRole === "owner") {
      return NextResponse.json(
        { success: false, error: "لا يمكن منح دور المالك إلا من المالك نفسه" },
        { status: 403 },
      );
    }
    if (actor.role === "accounts_manager" && requestedRole === "admin") {
      return NextResponse.json(
        { success: false, error: "إدارة الحسابات لا يمكنها منح دور المدير" },
        { status: 403 },
      );
    }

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

    // Check if username already exists (canonical form: no invisible
    // characters, so a pasted name can never haunt the login)
    const canonicalUsername = normalizeUsername(username);
    const existingUser = await User.findOne({
      username: canonicalUsername,
    });

    if (existingUser) {
      return NextResponse.json(
        {
          success: false,
          error: "اسم المستخدم موجود بالفعل",
        },
        { status: 409 },
      );
    }

    // Link by code AND official name: resolve the entered code against
    // the company accounts; when found, adopt the company's actual code
    // and store its official name alongside the user.
    let finalAccountCode = accountCode ? Number(accountCode) : null;
    let linkedAccountName = "";
    let linkStatus = null;
    if (finalAccountCode) {
      const linked = await resolveCompanyAccount(finalAccountCode);
      if (linked) {
        finalAccountCode = Number(linked.accountCode);
        linkedAccountName = linked.account;
        linkStatus = linked.matchType;
      } else {
        linkStatus = "not_found";
      }
    }

    // Create new user
    const newUser = new User({
      username: canonicalUsername,
      password: cleanPasswordForStorage(password), // Cleaned, then hashed by pre-save middleware
      phone: phone || "",
      officeName: officeName || "",
      role: role || "client",
      attempts: typeof attempts === "number" ? attempts : 5,
      accountCode: finalAccountCode,
      linkedAccountName,
      isActive: true,
    });

    console.log("💾 Saving user with officeName:", officeName);
    await newUser.save();

    // 🔥 Clear the Cache because the data changed
    invalidateCache("accounts:");
    console.log("🗑️ Accounts cache invalidated");

    // Return user without password
    const userResponse = {
      id: newUser._id.toString(),
      username: newUser.username,
      phone: newUser.phone,
      officeName: newUser.officeName,
      role: newUser.role,
      attempts: newUser.attempts,
      accountCode: newUser.accountCode,
      linkedAccountName: newUser.linkedAccountName || "",
      linkStatus,
      isActive: newUser.isActive,
      createdAt: newUser.createdAt,
    };

    console.log("✅ New user created:", newUser.username);

    await logActivity(actor, "account.create", {
      target: { kind: "user", id: userResponse.id, name: newUser.username },
      details: { role: newUser.role, officeName: newUser.officeName },
    });

    return NextResponse.json(
      {
        success: true,
        account: userResponse,
        message: "تم إضافة الحساب بنجاح",
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("POST /api/accounts Error:", error);
    if (error.name === "AuthError" || error.name === "ForbiddenError") {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      );
    }
    return NextResponse.json(
      {
        success: false,
        error: "فشل في إضافة الحساب",
        message: error.message,
      },
      { status: 500 },
    );
  }
}
