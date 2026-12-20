import { put } from "@vercel/blob";
import { NextResponse } from "next/server";
import {
  requireAdmin,
  assertActionAllowedDuringImpersonation,
  getTokenFromReq,
  verifyToken,
} from "@/lib/auth";
import { connectToDatabase } from "@/lib/mongodb";
import FileBackup from "@/models/FileBackup";
import { notifyAshrafBackupFailure } from "@/lib/backupFailureNotification";

export const dynamic = "force-dynamic";

// Saves the raw trial-balance file to Vercel Blob as a backup.
//
// The guard matches POST /api/data (requireAdmin: owner / admin /
// employee / accounts_manager) — whoever may upload the trial
// balance gets his file backed up. It used to be owner/admin only,
// so accounts_manager uploads (Ahmed Rabie, from 2026-12-06) saved
// their data while every backup was silently rejected.
//
// Ashraf's ruling (2026-12-14): any failure here notifies HIM alone
// by push; no message is shown to the uploader or anyone else.
export async function POST(request) {
  const { searchParams } = new URL(request.url);
  const rawFilename = searchParams.get("filename") || "accounting-backup.html";

  // Best-effort actor for the failure notice (never throws).
  let actor = null;
  try {
    const token = getTokenFromReq(request);
    if (token) actor = verifyToken(token);
  } catch {
    actor = null;
  }

  try {
    actor = requireAdmin(request);
    assertActionAllowedDuringImpersonation(actor);
    const dateRange = searchParams.get("dateRange") || "";
    const accountsCount = parseInt(searchParams.get("accountsCount") || "0", 10);

    const safeFilename = rawFilename.replace(/[^a-zA-Z0-9._\-أ-ي]/g, "_");
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const blobPath = `backups/${timestamp}_${safeFilename}`;

    // Upload raw stream to Vercel Blob (Private store)
    const blob = await put(blobPath, request.body, {
      access: "private",
    });

    // Save metadata in MongoDB
    try {
      await connectToDatabase();
      await FileBackup.create({
        originalName: rawFilename,
        pathname: blob.pathname,
        blobUrl: blob.url,
        // Streamed uploads come back without a size; the request's
        // content-length is the file's real size.
        size: blob.size || Number(request.headers.get("content-length")) || 0,
        uploadedBy: actor.username || actor.name || "admin",
        uploadedByRole: actor.role || "admin",
        dateRange,
        accountsCount,
      });
    } catch (dbErr) {
      console.error("Failed to log file backup to MongoDB:", dbErr);
      await notifyAshrafBackupFailure({
        filename: rawFilename,
        uploadedBy: actor?.username,
        role: actor?.role,
        reason: "الملف اتحفظ على Blob لكن تسجيله في قاعدة البيانات فشل",
      });
    }

    return NextResponse.json({
      success: true,
      blob,
    });
  } catch (err) {
    console.error("Blob upload error:", err);
    // A request with no valid session at all is noise, not a lost
    // backup — everything else (wrong role, Blob/store failure)
    // means a file that should have been saved was not.
    if (err.name !== "AuthError") {
      await notifyAshrafBackupFailure({
        filename: rawFilename,
        uploadedBy: actor?.username,
        role: actor?.role,
        reason: err.message || "خطأ غير معروف",
      });
    }
    if (err.name === "AuthError" || err.name === "ForbiddenError") {
      return NextResponse.json({ error: "غير مصرح" }, { status: 403 });
    }
    return NextResponse.json(
      { error: err.message || "فشل رفع الملف إلى Vercel Blob" },
      { status: 500 }
    );
  }
}
