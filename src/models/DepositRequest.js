import mongoose from "mongoose";

// One bank-deposit submission by a platform client (deposit-proof
// feature, step 1: proving the client's submission). The record is the
// lasting, binding proof — who submitted, from which linked company
// account, what amount, with which image (by hash), and when. It is
// created once and never edited by the submission flow; review fields
// belong to the later accounting-review step.
//
// The image itself lives in DepositImage and is deleted automatically
// after one week; this record — including the image hash — stays.
const DepositRequestSchema = new mongoose.Schema(
  {
    // Reference number issued to the client as his copy (e.g. DEP-00001).
    reference: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    // The platform user who submitted (an office can have several
    // logins sharing one company account — both are recorded).
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    username: {
      type: String,
      required: true,
      trim: true,
    },
    // The linked company account the deposit belongs to (snapshot at
    // submission time, so later re-linking never rewrites history).
    accountCode: {
      type: Number,
      required: true,
    },
    linkedAccountName: {
      type: String,
      required: true,
      trim: true,
    },
    // The only data the client enters, besides the image.
    amount: {
      type: Number,
      required: true,
      min: 0.01,
    },
    // The company bank the client deposited into (chosen from the
    // company's bank list) — lets accounting match the deposit against
    // that bank's statement during review.
    bank: {
      type: String,
      required: true,
      trim: true,
    },
    // SHA-256 of the submitted image. Unique: the same image can never
    // be submitted twice, even after the image itself is deleted.
    imageHash: {
      type: String,
      required: true,
      unique: true,
    },
    imageContentType: {
      type: String,
      default: "",
    },
    imageSize: {
      type: Number,
      default: 0,
    },
    // When the stored image will be auto-deleted (submission + 7 days).
    imageExpiresAt: {
      type: Date,
      required: true,
    },
    // The client explicitly confirmed, inside the request, that he made
    // this deposit to the company's account.
    declarationAccepted: {
      type: Boolean,
      required: true,
    },
    // Snapshot of the exact declaration wording the client accepted,
    // stamped by the SERVER at submission time (text + version +
    // SHA-256 of the text). The on-screen text alone is editable UI
    // copy; this snapshot is what makes the acceptance provable from
    // the record. Empty on requests submitted before this was added.
    declarationText: {
      type: String,
      default: "",
    },
    declarationVersion: {
      type: Number,
      default: 0,
    },
    declarationTextHash: {
      type: String,
      default: "",
    },
    status: {
      type: String,
      enum: ["pending", "confirmed", "rejected"],
      default: "pending",
    },
    // Filled by accounting during review (the later review step).
    reviewedBy: {
      type: String,
      default: "",
      trim: true,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    // Mandatory when rejected (the reason the client sees); optional
    // note when confirmed.
    reviewNote: {
      type: String,
      default: "",
      trim: true,
    },
  },
  { timestamps: true },
);

DepositRequestSchema.index({ createdAt: -1 });
DepositRequestSchema.index({ userId: 1, createdAt: -1 });
DepositRequestSchema.index({ accountCode: 1, createdAt: -1 });
DepositRequestSchema.index({ status: 1, createdAt: -1 });

export default mongoose.models.DepositRequest ||
  mongoose.model("DepositRequest", DepositRequestSchema);
