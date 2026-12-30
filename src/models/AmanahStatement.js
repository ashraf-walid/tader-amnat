import mongoose from "mongoose";

// Archived amanat statement (كشف الأمانات) for one uploaded file's
// batch. Uploading the next day's file clears the previous day's
// transactions, so before that happens the statement is snapshotted
// here (Ashraf, 2026-12-30) and stays printable by date.
const AmanahStatementSchema = new mongoose.Schema(
  {
    batchId: { type: String, required: true, unique: true, index: true },
    // The accounts-file upload date the statement belongs to.
    statementDate: { type: Date, required: true },
    dateRange: { type: String, default: "" },
    rows: [
      {
        amanahNumber: Number,
        accountCode: String,
        accountName: String,
        companyName: String,
        estimatedAmount: Number,
        depositAmount: Number,
      },
    ],
  },
  { timestamps: true },
);

export default mongoose.models.AmanahStatement ||
  mongoose.model("AmanahStatement", AmanahStatementSchema);
