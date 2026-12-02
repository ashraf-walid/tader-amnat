import mongoose from "mongoose";

// The deposit image itself, stored in MongoDB (the app's existing
// database — no external storage service). Kept separate from
// DepositRequest so request queries never load image bytes.
//
// Retention: accounting verifies the deposit, posts it to the client's
// account, and the process ends — so the image lives for at most one
// week. The TTL index below makes MongoDB delete these documents
// automatically 7 days after creation; the DepositRequest record and
// the image hash remain as the permanent proof.
const DepositImageSchema = new mongoose.Schema({
  requestId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "DepositRequest",
    required: true,
    unique: true,
  },
  // Mirrors DepositRequest.imageHash — a second, independent guard
  // against storing the same image twice.
  hash: {
    type: String,
    required: true,
    unique: true,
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
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

// Automatic deletion one week after upload.
DepositImageSchema.index({ createdAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 });

export default mongoose.models.DepositImage ||
  mongoose.model("DepositImage", DepositImageSchema);
