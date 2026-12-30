import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import { requireOwner, assertNotImpersonating } from "@/lib/auth";
import { logActivity } from "@/lib/activityLog";
import User from "@/models/User";
import AccountData from "@/models/AccountData";
import Settings from "@/models/Settings";
import ActivityLog from "@/models/ActivityLog";
import CalculationLog from "@/models/CalculationLog";
import ClientLedgerEntry from "@/models/ClientLedgerEntry";
import DepositRequest from "@/models/DepositRequest";
import DepositImage from "@/models/DepositImage";
import EmployeeAvailability from "@/models/EmployeeAvailability";
import FileBackup from "@/models/FileBackup";
import PushSubscription from "@/models/PushSubscription";
import InvoiceDeduction from "@/models/InvoiceDeduction";
import OpeningBalance from "@/models/OpeningBalance";
import OwnerFile from "@/models/OwnerFile";
import AmanahStatement from "@/models/AmanahStatement";

export const dynamic = "force-dynamic";

// Full database export — restricted to ONE specific owner account.
// Not "any owner": the username itself must be "ashraf". The admin
// page only shows the button to that account, and this route enforces
// the same rule server-side, so no other session can reach it.
const EXPORT_OWNER_USERNAME = "ashraf";

const COLLECTIONS = [
  ["users", User],
  ["accountdata", AccountData],
  ["settings", Settings],
  ["activitylogs", ActivityLog],
  ["calculationlogs", CalculationLog],
  ["clientledgerentries", ClientLedgerEntry],
  ["depositrequests", DepositRequest],
  ["depositimages", DepositImage],
  ["employeeavailabilities", EmployeeAvailability],
  ["filebackups", FileBackup],
  ["pushsubscriptions", PushSubscription],
  ["invoicedeductions", InvoiceDeduction],
  ["openingbalances", OpeningBalance],
  // Ashraf's private files/texts: metadata + note text travel in the
  // export; file bytes stay in Blob (same as filebackups above).
  ["ownerfiles", OwnerFile],
  ["amanahstatements", AmanahStatement],
];

// Binary payloads (deposit receipt images) travel as base64 markers so
// the export stays a single valid JSON file that can be restored.
function binaryReplacer(key, value) {
  if (value && typeof value === "object") {
    if (Buffer.isBuffer(value)) {
      return { $binaryBase64: value.toString("base64") };
    }
    if (value._bsontype === "Binary" && typeof value.toString === "function") {
      return { $binaryBase64: value.toString("base64") };
    }
    // lean() may surface a Buffer as { type: "Buffer", data: [...] }
    if (value.type === "Buffer" && Array.isArray(value.data)) {
      return { $binaryBase64: Buffer.from(value.data).toString("base64") };
    }
  }
  return value;
}

export async function GET(request) {
  try {
    const actor = requireOwner(request);
    assertNotImpersonating(actor);
    if (actor.username !== EXPORT_OWNER_USERNAME) {
      return NextResponse.json(
        { success: false, error: "هذا الإجراء متاح لحساب المالك المحدد فقط" },
        { status: 403 },
      );
    }

    await connectToDatabase();

    const collections = {};
    const counts = {};
    for (const [name, Model] of COLLECTIONS) {
      const docs = await Model.find({}).lean();
      collections[name] = docs;
      counts[name] = docs.length;
    }

    const payload = {
      exportedAt: new Date().toISOString(),
      exportedBy: actor.username,
      counts,
      collections,
    };

    await logActivity(actor, "data.export", {
      details: { counts },
    });

    const today = new Date().toISOString().slice(0, 10);
    return new NextResponse(JSON.stringify(payload, binaryReplacer, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="amanat-database-${today}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error.name === "AuthError") {
      return NextResponse.json(
        { success: false, error: "غير مصرح" },
        { status: 401 },
      );
    }
    if (error.name === "ForbiddenError") {
      return NextResponse.json(
        { success: false, error: "غير مصرح" },
        { status: 403 },
      );
    }
    console.error("Database export failed:", error);
    return NextResponse.json(
      { success: false, error: "فشل تصدير البيانات" },
      { status: 500 },
    );
  }
}
