import mongoose from "mongoose";

// One deducted Navis invoice in a client's "الرصيد المجمع" (decided by
// Ashraf 2026-12-06). The owner (ashraf only) uploads the Navis billing
// invoice export; each invoice row becomes one deduction against the
// payee office's company account, showing the importer name from the
// export. The record is created once, at the owner's confirmation in
// the preview screen, and is never edited by the flow afterwards.
//
// The invoice number is unique across the whole system: re-uploading
// the same export — or an export that overlaps an earlier one — can
// never deduct the same invoice twice.
const InvoiceDeductionSchema = new mongoose.Schema(
  {
    // Navis "Final Nbr" (e.g. C26-15255) — the dedupe key.
    invoiceNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    // The company account the amount is deducted from (snapshot of the
    // AccountData code + official name at apply time, so later renames
    // never rewrite history). Stored as a string, matching AccountData.
    accountCode: {
      type: String,
      required: true,
      trim: true,
    },
    accountName: {
      type: String,
      required: true,
      trim: true,
    },
    // The payee name exactly as it appeared in the Navis export.
    payeeNameRaw: {
      type: String,
      default: "",
      trim: true,
    },
    // Navis "Contract Customer Name" — the importer shown on the row.
    importer: {
      type: String,
      default: "",
      trim: true,
    },
    // Navis "Owed" — the invoice amount as it appears in the export.
    invoiceAmount: {
      type: Number,
      required: true,
      min: 0.01,
    },
    // The flat per-invoice fee added on top (5 EGP by Ashraf's rule,
    // stamped at apply time so a later fee change never rewrites
    // history).
    fee: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    // The amount actually deducted from the client's balance:
    // invoiceAmount + fee.
    amount: {
      type: Number,
      required: true,
      min: 0.01,
    },
    // Navis "Finalized Date".
    invoiceDate: {
      type: Date,
      required: true,
    },
    // Who applied the deduction (always the owner ashraf by rule) and
    // from which uploaded file, for traceability.
    uploadedBy: {
      type: String,
      required: true,
      trim: true,
    },
    sourceFileName: {
      type: String,
      default: "",
      trim: true,
    },
  },
  { timestamps: true },
);

InvoiceDeductionSchema.index({ accountCode: 1, invoiceDate: -1 });
InvoiceDeductionSchema.index({ createdAt: -1 });

export default mongoose.models.InvoiceDeduction ||
  mongoose.model("InvoiceDeduction", InvoiceDeductionSchema);
