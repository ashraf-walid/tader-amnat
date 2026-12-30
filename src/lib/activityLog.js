import ActivityLog from "@/models/ActivityLog";

export async function logBalanceChange(actor, { additions = 0, deductions = 0, removed = 0 } = {}) {
  try {
    const actorId = actor?.userId || actor?.id || null;
    const actorName = actor?.username || "غير معروف";
    const actorRole = actor?.role || "";

    // Start of today (UTC) for daily aggregation
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    const updated = await ActivityLog.findOneAndUpdate(
      {
        actorName,
        action: "balance.change",
        createdAt: { $gte: today },
      },
      {
        $setOnInsert: {
          actorId,
          actorName,
          actorRole,
          action: "balance.change",
          createdAt: new Date(),
        },
        $inc: {
          "details.additions": additions,
          "details.deductions": deductions,
          "details.removed": removed,
        },
      },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );
    return updated;
  } catch (error) {
    console.error("Failed to write daily balance activity log:", error);
  }
}

/**
 * Records who did a sensitive action. A failure here is logged and
 * swallowed so it never blocks the action itself.
 *
 * @param {object} actor - decoded token from requireAdmin/requireOwner
 * @param {string} action - e.g. "account.create", "balance.change"
 */
export async function logActivity(actor, action, { target, details } = {}) {
  try {
    // If it's a balance change, aggregate into a single daily total per user
    if (action === "balance.change") {
      return await logBalanceChange(actor, details);
    }

    await ActivityLog.create({
      actorId: actor?.userId || actor?.id || null,
      actorName: actor?.username || "غير معروف",
      actorRole: actor?.role || "",
      action,
      target,
      details: details || {},
    });
  } catch (error) {
    console.error(`Failed to write activity log (${action}):`, error);
  }
}

const transactionKey = (t) => {
  const time = new Date(t?.date).getTime();
  return `${t?.type}|${Number(t?.amount) || 0}|${Number.isNaN(time) ? "" : time}`;
};

/**
 * Compares a client's transactions before and after a save.
 * The client always sends the whole array, so this works out what changed.
 * New transactions get `createdBy`; kept ones keep their original `createdBy`.
 */
export function diffTransactions(oldTransactions = [], newTransactions = [], actorName) {
  const unmatched = new Map();
  for (const t of oldTransactions) {
    const key = transactionKey(t);
    if (!unmatched.has(key)) unmatched.set(key, []);
    unmatched.get(key).push(t);
  }

  const added = [];
  const transactions = newTransactions.map((t) => {
    const match = unmatched.get(transactionKey(t))?.shift();
    if (match) {
      // Kept transaction: the server's stamps win over a stale local
      // copy, so an amanah number assigned on another device is never
      // wiped by this save.
      return {
        ...t,
        createdBy: match.createdBy ?? t.createdBy,
        amanahNumber: match.amanahNumber ?? t.amanahNumber,
        amanahDate: match.amanahDate ?? t.amanahDate,
        amanahBatch: match.amanahBatch ?? t.amanahBatch,
      };
    }
    const stamped = { ...t, createdBy: actorName };
    added.push(stamped);
    return stamped;
  });

  const removed = [...unmatched.values()].flat();
  const summarize = (list) => list.map((t) => ({ type: t.type, amount: Number(t.amount) || 0 }));

  return {
    transactions,
    added: summarize(added),
    // Full added transactions (references into `transactions`), so the
    // caller can stamp amanah numbers on new deductions in place.
    addedTransactions: added,
    removed: summarize(removed),
  };
}
