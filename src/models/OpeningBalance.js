import mongoose from "mongoose";

// The opening balance (الرصيد الافتتاحي) of one company account in the
// client's "الرصيد المجمع" (Ashraf's design, 2026-12-06): the anchor
// that ties the app's statement — which only knows confirmed deposits
// and deducted Navis invoices — to the client's real position in the
// company's books, which includes everything before and outside the
// app. One record per company account, set and changed ONLY by the
// owner whose username is "ashraf"; every change is activity-logged.
//
//   final consolidated balance = amount + deposits − deductions
//
// Sign convention: positive = the client has money with the company,
// negative = the client owes.
const OpeningBalanceSchema = new mongoose.Schema(
  {
    accountCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    // Official company-account name snapshot at set time.
    accountName: {
      type: String,
      default: "",
      trim: true,
    },
    amount: {
      type: Number,
      required: true,
    },
    updatedBy: {
      type: String,
      required: true,
      trim: true,
    },
  },
  { timestamps: true },
);

export default mongoose.models.OpeningBalance ||
  mongoose.model("OpeningBalance", OpeningBalanceSchema);
