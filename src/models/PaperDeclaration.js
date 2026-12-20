import mongoose from "mongoose";

// One standing paper declaration per company account (office). The
// client uploads a photo of the signed, stamped paper from his own
// account; accounts management ("إدارة الحسابات") alone approves or
// rejects it. While no approved declaration exists for the office,
// its users cannot submit deposits (enforced in the deposits route).
const PaperDeclarationSchema = new mongoose.Schema(
  {
    // The company account this declaration belongs to — the office,
    // not a single platform login (several logins share one office).
    accountCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    // The office's official name snapshot at upload time.
    linkedAccountName: {
      type: String,
      default: "",
      trim: true,
    },
    // Which platform login uploaded the current photo.
    uploadedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    uploadedByUsername: {
      type: String,
      required: true,
      trim: true,
    },
    // SHA-256 of the uploaded photo — the same photo can never serve
    // two offices, and the stored image can be verified against it.
    imageHash: {
      type: String,
      required: true,
    },
    imageContentType: {
      type: String,
      default: "",
    },
    imageSize: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
      index: true,
    },
    reviewedBy: {
      type: String,
      default: "",
      trim: true,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    // Mandatory when rejected — the reason the office sees.
    reviewNote: {
      type: String,
      default: "",
      trim: true,
    },
    // The paper ORIGINAL: an uploaded photo is a copy, so delivery of
    // the original to the company is tracked separately.
    originalReceived: {
      type: Boolean,
      default: false,
    },
    originalReceivedAt: {
      type: Date,
      default: null,
    },
    originalReceivedBy: {
      type: String,
      default: "",
      trim: true,
    },
  },
  { timestamps: true },
);

export default mongoose.models.PaperDeclaration ||
  mongoose.model("PaperDeclaration", PaperDeclarationSchema);
