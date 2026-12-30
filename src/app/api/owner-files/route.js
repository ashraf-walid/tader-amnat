import { put, del } from "@vercel/blob";
import { NextResponse } from "next/server";
import { requireAshraf } from "@/lib/auth";
import { connectToDatabase } from "@/lib/mongodb";
import OwnerFile from "@/models/OwnerFile";
import { logActivity } from "@/lib/activityLog";

export const dynamic = "force-dynamic";

// Ashraf's private files and text notes — upload from one device,
// view/download from another. Every route here is requireAshraf:
// owner role AND username exactly "ashraf" AND not impersonating.
// Nobody else can list, read, add or delete anything here.
//
// File size cap: uploads pass through this serverless function,
// whose request-body limit on Vercel is about 4.5 MB, so 4 MB is
// the honest ceiling for this route. Bigger files would need a
// direct-to-Blob client upload.
const MAX_OWNER_FILE_BYTES = 4 * 1024 * 1024;
const MAX_TEXT_CHARS = 200_000;

function authErrorResponse(err) {
  if (err.name === "AuthError" || err.name === "ForbiddenError") {
    return NextResponse.json({ success: false, error: "غير مصرح" }, { status: 403 });
  }
  return null;
}

export async function GET(request) {
  try {
    requireAshraf(request);
    await connectToDatabase();
    const items = await OwnerFile.find({}).sort({ createdAt: -1 }).lean();
    return NextResponse.json({ success: true, items });
  } catch (err) {
    return (
      authErrorResponse(err) ||
      NextResponse.json({ success: false, error: err.message }, { status: 500 })
    );
  }
}

export async function POST(request) {
  try {
    const actor = requireAshraf(request);
    const { searchParams } = new URL(request.url);
    const filename = searchParams.get("filename");
    await connectToDatabase();

    // Text note: JSON body, no filename parameter.
    if (!filename) {
      const body = await request.json().catch(() => ({}));
      const text = typeof body.text === "string" ? body.text : "";
      if (!text.trim()) {
        return NextResponse.json(
          { success: false, error: "النص فارغ" },
          { status: 400 },
        );
      }
      if (text.length > MAX_TEXT_CHARS) {
        return NextResponse.json(
          { success: false, error: "النص أطول من الحد المسموح" },
          { status: 413 },
        );
      }
      const title =
        (typeof body.title === "string" && body.title.trim()) ||
        text.trim().split("\n")[0].slice(0, 80);
      const item = await OwnerFile.create({ kind: "text", title, text });
      await logActivity(actor, "owner_file.create", { details: { kind: "text" } });
      return NextResponse.json({ success: true, item });
    }

    // File upload: raw body, filename in the query string (same
    // pattern as the trial-balance backup upload).
    const size = Number(request.headers.get("content-length")) || 0;
    if (size > MAX_OWNER_FILE_BYTES) {
      return NextResponse.json(
        {
          success: false,
          error: "الملف أكبر من 4 ميجا — ده الحد الأقصى للرفع من داخل البرنامج حاليًا",
        },
        { status: 413 },
      );
    }
    if (!request.body) {
      return NextResponse.json(
        { success: false, error: "لا يوجد ملف في الطلب" },
        { status: 400 },
      );
    }
    const safeFilename = filename.replace(/[^a-zA-Z0-9._\-أ-ي]/g, "_");
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const blob = await put(`owner-files/${timestamp}_${safeFilename}`, request.body, {
      access: "private",
      contentType:
        request.headers.get("content-type") || "application/octet-stream",
    });
    let item;
    try {
      item = await OwnerFile.create({
        kind: "file",
        title: filename,
        pathname: blob.pathname,
        blobUrl: blob.url,
        size: blob.size || size,
        contentType: blob.contentType || "",
      });
    } catch (dbErr) {
      // Do not leave an orphaned private blob behind a failed record.
      await del(blob.pathname).catch(() => {});
      throw dbErr;
    }
    await logActivity(actor, "owner_file.create", { details: { kind: "file" } });
    return NextResponse.json({ success: true, item });
  } catch (err) {
    console.error("Owner file upload error:", err);
    return (
      authErrorResponse(err) ||
      NextResponse.json(
        { success: false, error: err.message || "فشل الرفع" },
        { status: 500 },
      )
    );
  }
}

// Edit a text note (title and/or body).
export async function PATCH(request) {
  try {
    requireAshraf(request);
    const body = await request.json().catch(() => ({}));
    if (!body.id) {
      return NextResponse.json(
        { success: false, error: "معرف العنصر مطلوب" },
        { status: 400 },
      );
    }
    await connectToDatabase();
    const item = await OwnerFile.findById(body.id);
    if (!item || item.kind !== "text") {
      return NextResponse.json(
        { success: false, error: "النص غير موجود" },
        { status: 404 },
      );
    }
    if (typeof body.text === "string") {
      if (!body.text.trim()) {
        return NextResponse.json(
          { success: false, error: "النص فارغ" },
          { status: 400 },
        );
      }
      if (body.text.length > MAX_TEXT_CHARS) {
        return NextResponse.json(
          { success: false, error: "النص أطول من الحد المسموح" },
          { status: 413 },
        );
      }
      item.text = body.text;
    }
    if (typeof body.title === "string" && body.title.trim()) {
      item.title = body.title.trim();
    }
    await item.save();
    return NextResponse.json({ success: true, item });
  } catch (err) {
    return (
      authErrorResponse(err) ||
      NextResponse.json({ success: false, error: err.message }, { status: 500 })
    );
  }
}

export async function DELETE(request) {
  try {
    const actor = requireAshraf(request);
    const id = new URL(request.url).searchParams.get("id");
    if (!id) {
      return NextResponse.json(
        { success: false, error: "معرف العنصر مطلوب" },
        { status: 400 },
      );
    }
    await connectToDatabase();
    const item = await OwnerFile.findById(id);
    if (!item) {
      return NextResponse.json(
        { success: false, error: "العنصر غير موجود" },
        { status: 404 },
      );
    }
    if (item.kind === "file" && item.pathname) {
      try {
        await del(item.pathname);
      } catch (blobErr) {
        console.warn("Could not delete owner file from Blob:", blobErr.message);
      }
    }
    await OwnerFile.findByIdAndDelete(item._id);
    await logActivity(actor, "owner_file.delete", { details: { kind: item.kind } });
    return NextResponse.json({ success: true });
  } catch (err) {
    return (
      authErrorResponse(err) ||
      NextResponse.json({ success: false, error: err.message }, { status: 500 })
    );
  }
}
