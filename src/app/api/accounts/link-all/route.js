import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import User from "@/models/User";
import { requireOwnerOrAdmin } from "@/lib/auth";
import { logActivity } from "@/lib/activityLog";
import { invalidateCache } from "@/lib/cache";
import { resolveCompanyAccount } from "@/lib/accountLink";

export const dynamic = "force-dynamic";

/**
 * POST /api/accounts/link-all — owner/admin only
 * Bulk-link every user that already has an accountCode to its official
 * company account: resolves the code against the current company
 * accounts and stores the company's actual code + official name.
 * Users whose code is not found are left untouched and reported back.
 */
export async function POST(request) {
  try {
    const actor = requireOwnerOrAdmin(request);
    await connectToDatabase();

    const users = await User.find({ accountCode: { $ne: null } })
      .select("username accountCode linkedAccountName")
      .lean();

    let linked = 0;
    let changed = 0;
    const notFoundUsers = [];

    for (const user of users) {
      const found = await resolveCompanyAccount(user.accountCode);
      if (!found) {
        notFoundUsers.push(user.username);
        continue;
      }
      linked++;
      const newCode = Number(found.accountCode);
      if (newCode !== user.accountCode || (user.linkedAccountName || "") !== found.account) {
        await User.findByIdAndUpdate(user._id, {
          $set: { accountCode: newCode, linkedAccountName: found.account },
        });
        changed++;
      }
    }

    if (changed > 0) invalidateCache("accounts:");

    await logActivity(actor, "accounts.linkAll", {
      details: {
        total: users.length,
        linked,
        changed,
        notFound: notFoundUsers.length,
      },
    });

    return NextResponse.json({
      success: true,
      total: users.length,
      linked,
      changed,
      notFound: notFoundUsers.length,
      notFoundUsers,
    });
  } catch (error) {
    console.error("POST /api/accounts/link-all Error:", error);
    if (error.name === "AuthError" || error.name === "ForbiddenError") {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
