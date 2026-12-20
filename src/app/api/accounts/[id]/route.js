import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import User from "@/models/User";
import bcrypt from "bcrypt";
import mongoose from "mongoose";
import { invalidateCache } from "@/lib/cache";
import { requireAdmin, requireOwnerOrAdmin, requireUserManagers, assertActionAllowedDuringImpersonation } from "@/lib/auth";
import { normalizeUsername, cleanPasswordForStorage } from "@/lib/credentialNormalize";
import { logActivity } from "@/lib/activityLog";
import { resolveCompanyAccount } from "@/lib/accountLink";

export const dynamic = "force-dynamic";

/**
 * PUT /api/accounts/[id]
 * Update a user account
 */
export async function PUT(request, { params }) {
  try {
    // 🔒 Check admin permissions
    const actor = requireUserManagers(request);
    assertActionAllowedDuringImpersonation(actor);

    const { id } = await params;
    const body = await request.json();
    const { username, password, phone, officeName, role, attempts, accountCode } = body;

    // Role-assignment guard: only the owner may grant the owner role,
    // and accounts_manager may not grant the admin role either —
    // otherwise the fenced role could escalate itself past its limits.
    const requestedRole = role;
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

    // Validate MongoDB ObjectId
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        {
          success: false,
          error: "معرف الحساب غير صحيح",
        },
        { status: 400 },
      );
    }

    await connectToDatabase();

    // Check if new username conflicts with another user
    if (username) {
      const existingUser = await User.findOne({
        username: normalizeUsername(username),
        _id: { $ne: id },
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
    }

    const before = await User.findById(id).select("-password").lean();

    // Target guard: a non-owner may never modify an owner's account
    // (including its password), whatever their own role is.
    if (before && actor.role !== "owner" && before.role === "owner") {
      return NextResponse.json(
        { success: false, error: "لا يمكن تعديل حساب مالك إلا من المالك نفسه" },
        { status: 403 },
      );
    }

    // Build update object — only include fields that were sent
    const updateFields = {};
    if (username) updateFields.username = normalizeUsername(username);
    if (phone !== undefined) updateFields.phone = phone;
    if (officeName !== undefined) updateFields.officeName = officeName;
    if (role) updateFields.role = role;
    if (typeof attempts === "number") updateFields.attempts = attempts;
    let linkStatus = null;
    if (accountCode !== undefined) {
      if (accountCode) {
        // Re-resolve the link (code + official name) against the
        // company accounts; adopt the company's actual code when found.
        const linked = await resolveCompanyAccount(accountCode);
        if (linked) {
          updateFields.accountCode = Number(linked.accountCode);
          updateFields.linkedAccountName = linked.account;
          linkStatus = linked.matchType;
        } else {
          updateFields.accountCode = Number(accountCode);
          updateFields.linkedAccountName = "";
          linkStatus = "not_found";
        }
      } else {
        updateFields.accountCode = null;
        updateFields.linkedAccountName = "";
      }
    }

    // Hash password manually ONLY when a new plaintext password is provided
    // This avoids the pre-save hook double-hashing the already-hashed value
    if (password && password !== "") {
      const salt = await bcrypt.genSalt(10);
      updateFields.password = await bcrypt.hash(cleanPasswordForStorage(password), salt);
    }

    // Use findByIdAndUpdate with { strict: false } to bypass pre-save hook
    console.log("💾 Updating user fields:", updateFields);
    const user = await User.findByIdAndUpdate(
      id,
      { $set: updateFields },
      { returnDocument: "after", runValidators: true, select: "-password" },
    );

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          error: "الحساب غير موجود",
        },
        { status: 404 },
      );
    }

    const userResponse = {
      id: user._id.toString(),
      username: user.username,
      phone: user.phone,
      officeName: user.officeName,
      role: user.role,
      attempts: user.attempts,
      accountCode: user.accountCode,
      linkedAccountName: user.linkedAccountName || "",
      linkStatus,
      isActive: user.isActive,
      updatedAt: user.updatedAt,
    };

    console.log("✅ User updated:", user.username);

    const TRACKED_FIELDS = ["username", "phone", "officeName", "role", "attempts", "accountCode", "linkedAccountName"];
    const changes = TRACKED_FIELDS
      .filter((field) => field in updateFields && String(before?.[field] ?? "") !== String(updateFields[field] ?? ""))
      .map((field) => ({ field, from: before?.[field] ?? null, to: updateFields[field] ?? null }));
    // The password itself is never logged, only that it changed
    if (updateFields.password) changes.push({ field: "password" });

    if (changes.length > 0) {
      await logActivity(actor, "account.update", {
        target: { kind: "user", id, name: user.username },
        details: { changes },
      });
    }

    // 🔥 Clear the Cache after the update
    invalidateCache("accounts:");
    console.log("🗑️ Accounts cache invalidated after update");

    return NextResponse.json({
      success: true,
      account: userResponse,
      message: "تم تحديث الحساب بنجاح",
    });
  } catch (error) {
    console.error("PUT /api/accounts/[id] Error:", error);
    if (error.name === "AuthError" || error.name === "ForbiddenError") {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      );
    }
    return NextResponse.json(
      {
        success: false,
        error: "فشل في تحديث الحساب",
        message: error.message,
      },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/accounts/[id]
 * Delete a user account
 */
export async function DELETE(request, { params }) {
  try {
    // 🔒 Check admin permissions
    const actor = requireOwnerOrAdmin(request);
    assertActionAllowedDuringImpersonation(actor);

    const { id } = await params;

    // Validate MongoDB ObjectId
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        {
          success: false,
          error: "معرف الحساب غير صحيح",
        },
        { status: 400 },
      );
    }

    await connectToDatabase();

    // Prevent deleting owner accounts
    const targetUser = await User.findById(id).select("role");
    if (targetUser && targetUser.role === "owner") {
      return NextResponse.json(
        {
          success: false,
          error: "لا يمكن حذف حساب المالك",
        },
        { status: 403 },
      );
    }

    // Find and delete user
    const user = await User.findByIdAndDelete(id);

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          error: "الحساب غير موجود",
        },
        { status: 404 },
      );
    }

    console.log("✅ User deleted:", user.username);

    await logActivity(actor, "account.delete", {
      target: { kind: "user", id, name: user.username },
      details: { role: user.role },
    });

    // 🔥 Clear the Cache after deletion
    invalidateCache("accounts:");
    console.log("🗑️ Accounts cache invalidated after deletion");

    return NextResponse.json({
      success: true,
      message: "تم حذف الحساب بنجاح",
    });
  } catch (error) {
    console.error("DELETE /api/accounts/[id] Error:", error);
    if (error.name === "AuthError" || error.name === "ForbiddenError") {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      );
    }
    return NextResponse.json(
      {
        success: false,
        error: "فشل في حذف الحساب",
        message: error.message,
      },
      { status: 500 },
    );
  }
}
