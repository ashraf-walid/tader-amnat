import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import Settings from "@/models/Settings";
import { requireAdmin, requireOwner } from "@/lib/auth";
import { logActivity } from "@/lib/activityLog";
import {
  EXCLUDED_ACCOUNTS_KEY,
  exclusionEntryMatches,
  normalizeAccountCode,
  normalizeAccountName,
  sanitizeExcludedEntry,
  sanitizeExcludedList,
} from "@/lib/excludedAccounts";

export const dynamic = "force-dynamic";

async function readExcludedList() {
  const doc = await Settings.findOne({ key: EXCLUDED_ACCOUNTS_KEY }).lean();
  return sanitizeExcludedList(doc?.value);
}

async function writeExcludedList(list) {
  await Settings.findOneAndUpdate(
    { key: EXCLUDED_ACCOUNTS_KEY },
    { value: list },
    { upsert: true, returnDocument: "after" }
  );
}

function authErrorResponse(error) {
  if (error.name === "AuthError") {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  if (error.name === "ForbiddenError") {
    return NextResponse.json(
      { success: false, error: "Forbidden - Owner only" },
      { status: 403 }
    );
  }
  return null;
}

/**
 * GET /api/settings/excluded-accounts
 * Staff (owner/admin/employee) can read the list so the UI can mark
 * excluded accounts and filter uploads.
 */
export async function GET(request) {
  try {
    requireAdmin(request);
    await connectToDatabase();
    const excludedAccounts = await readExcludedList();
    return NextResponse.json({ success: true, excludedAccounts });
  } catch (error) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    console.error("GET /api/settings/excluded-accounts Error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

/**
 * POST /api/settings/excluded-accounts  — owner only
 * Body: { code, name }
 * Adds an account to the exclusion list. This only records the account
 * code for future uploads; it never deletes the account's current copy
 * from the database.
 */
export async function POST(request) {
  try {
    const actor = requireOwner(request);
    const body = await request.json();
    const entry = sanitizeExcludedEntry(body, actor.username);
    if (!entry) {
      return NextResponse.json(
        { success: false, error: "Account code or name is required" },
        { status: 400 }
      );
    }

    await connectToDatabase();
    const list = await readExcludedList();
    const alreadyExists = list.some((e) => exclusionEntryMatches(e, entry));
    if (!alreadyExists) {
      list.push(entry);
      await writeExcludedList(list);
    }

    await logActivity(actor, "accounts.exclude", {
      target: { kind: "account", id: entry.code || entry.name, name: entry.name },
      details: { code: entry.code, name: entry.name },
    });

    return NextResponse.json({
      success: true,
      excludedAccounts: list,
      alreadyExists,
    });
  } catch (error) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    console.error("POST /api/settings/excluded-accounts Error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

/**
 * DELETE /api/settings/excluded-accounts  — owner only
 * Body: { code } or { name } — removes the entry, so the account is
 * included again from the next upload onward.
 */
export async function DELETE(request) {
  try {
    const actor = requireOwner(request);
    const body = await request.json().catch(() => ({}));
    const code = normalizeAccountCode(body?.code);
    const name = normalizeAccountName(body?.name);
    if (!code && !name) {
      return NextResponse.json(
        { success: false, error: "Account code or name is required" },
        { status: 400 }
      );
    }

    await connectToDatabase();
    const list = await readExcludedList();
    // Remove exactly the matching entry: an exact code match always
    // removes; a digit-variant code removes only with a matching name,
    // so re-including one office never un-excludes its prefix siblings.
    const target = { code, name: body?.name || "" };
    const next = list.filter((e) => !exclusionEntryMatches(e, target));
    const removed = list.length - next.length;
    if (removed > 0) await writeExcludedList(next);

    await logActivity(actor, "accounts.include", {
      target: { kind: "account", id: code || body?.name || "", name: body?.name || "" },
      details: { code, removed },
    });

    return NextResponse.json({ success: true, excludedAccounts: next, removed });
  } catch (error) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    console.error("DELETE /api/settings/excluded-accounts Error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
