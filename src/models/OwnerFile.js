import mongoose from "mongoose";

// Ashraf's private files and text notes (2026-12-30): uploaded from
// one device, viewed/downloaded from another, inside the app.
// Access is ashraf-only at the API (requireAshraf) — nobody else,
// not even another owner or an admin, can list, read or delete them.
// File bytes live in the private Vercel Blob store under
// owner-files/; this document is the metadata. Text notes live here
// directly.
const OwnerFileSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ["file", "text"], required: true },
    // Display name: the file's original name, or the note's title.
    title: { type: String, required: true },
    // File entries only.
    pathname: { type: String, default: "" },
    blobUrl: { type: String, default: "" },
    size: { type: Number, default: 0 },
    contentType: { type: String, default: "" },
    // Text entries only.
    text: { type: String, default: "" },
  },
  { timestamps: true },
);

export default mongoose.models.OwnerFile ||
  mongoose.model("OwnerFile", OwnerFileSchema);
