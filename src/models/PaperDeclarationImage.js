import mongoose from "mongoose";

// The photo of the signed paper declaration. Unlike deposit receipts
// (kept one week), this image is a lasting legal record: NO TTL
// index — it is kept permanently, next to the declaration's hash.
const PaperDeclarationImageSchema = new mongoose.Schema(
  {
    declarationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PaperDeclaration",
      required: true,
      unique: true,
      index: true,
    },
    hash: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    data: {
      type: Buffer,
      required: true,
    },
    contentType: {
      type: String,
      required: true,
    },
    size: {
      type: Number,
      required: true,
    },
  },
  { timestamps: true },
);

export default mongoose.models.PaperDeclarationImage ||
  mongoose.model("PaperDeclarationImage", PaperDeclarationImageSchema);
