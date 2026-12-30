import { get } from "@vercel/blob";
import { NextResponse } from "next/server";
import { requireAshraf } from "@/lib/auth";
import { connectToDatabase } from "@/lib/mongodb";
import OwnerFile from "@/models/OwnerFile";

export const dynamic = "force-dynamic";

// Download or view one of ashraf's private items, by id only — the
// Blob pathname never travels from the client, so there is no path
// to guess or traverse. Inline viewing is limited to types that
// cannot run script on this origin (images, PDF, plain text);
// everything else, HTML and SVG included, downloads as a file.
const INLINE_TYPES = /^(image\/(png|jpe?g|gif|webp)|application\/pdf|text\/plain)/;

export async function GET(request) {
  try {
    requireAshraf(request);
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    const inline = searchParams.get("inline") === "1";
    if (!id) {
      return NextResponse.json({ error: "معرف العنصر مطلوب" }, { status: 400 });
    }
    await connectToDatabase();
    const item = await OwnerFile.findById(id).lean();
    if (!item) {
      return NextResponse.json({ error: "العنصر غير موجود" }, { status: 404 });
    }

    if (item.kind === "text") {
      const filename = `${item.title.replace(/[\\/:*?"<>|]/g, "_") || "نص"}.txt`;
      const encoded = encodeURIComponent(filename);
      return new NextResponse(item.text, {
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${encoded}"; filename*=UTF-8''${encoded}`,
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    const result = await get(item.pathname, { access: "private" });
    if (!result || result.statusCode !== 200) {
      return new NextResponse("الملف غير موجود في التخزين", { status: 404 });
    }
    const contentType =
      item.contentType || result.blob?.contentType || "application/octet-stream";
    const disposition =
      inline && INLINE_TYPES.test(contentType) ? "inline" : "attachment";
    const encoded = encodeURIComponent(item.title);
    return new NextResponse(result.stream, {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `${disposition}; filename="${encoded}"; filename*=UTF-8''${encoded}`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    console.error("Owner file download error:", err);
    if (err.name === "AuthError" || err.name === "ForbiddenError") {
      return NextResponse.json({ error: "غير مصرح" }, { status: 403 });
    }
    return NextResponse.json(
      { error: err.message || "فشل تحميل الملف" },
      { status: 500 },
    );
  }
}
