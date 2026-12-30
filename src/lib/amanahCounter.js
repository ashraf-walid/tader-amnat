import Settings from "@/models/Settings";
import AccountData from "@/models/AccountData";
import { amanahDateKey } from "@/lib/amanahNumber";

// Server-only: the amanah sequence belongs to the uploaded file's
// batch, not to the calendar. The app is built around uploading a
// new trial-balance file every official workday; each new file is
// worked from scratch with a new amanat statement, so each upload
// that clears transactions starts a new batch and the sequence
// restarts from 1 — including a corrected file re-uploaded the same
// day. One counter per batch in Settings, keyed
// "amanahNumberCounter:<batchId>"; reserving numbers is a single
// atomic $inc, so concurrent saves from different devices always
// get different numbers within the batch.

export const AMANAH_BATCH_KEY = "amanahBatch";

export const amanahCounterKey = (batchId) =>
  `amanahNumberCounter:${batchId}`;

/** Start a new amanah batch for a freshly uploaded file. */
export async function startNewAmanahBatch(dateRange) {
  const batch = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    dateRange: dateRange || "",
    startedAt: new Date().toISOString(),
  };
  await Settings.findOneAndUpdate(
    { key: AMANAH_BATCH_KEY },
    { value: batch },
    { upsert: true },
  );
  return batch;
}

/**
 * The batch new deductions belong to. Before the first upload since
 * this feature shipped there is no batch yet: the file already on
 * the system is one batch of its own ("initial"), so deductions
 * already made on it and new ones form one statement until the next
 * upload starts a proper batch.
 */
export async function currentAmanahBatchId() {
  const doc = await Settings.findOne({ key: AMANAH_BATCH_KEY }).lean();
  return doc?.value?.id || "initial";
}

/** Highest amanah number already stamped in this batch. */
async function maxStampedAmanahNumber(batchId) {
  const rows = await AccountData.aggregate([
    { $match: { "transactions.amanahBatch": batchId } },
    { $unwind: "$transactions" },
    {
      $match: {
        "transactions.amanahBatch": batchId,
        "transactions.amanahNumber": { $type: "number" },
      },
    },
    { $group: { _id: null, max: { $max: "$transactions.amanahNumber" } } },
  ]);
  return rows[0]?.max || 0;
}

/**
 * Number the deductions that already exist without a number — the
 * ones made on today's file before this feature shipped — in the
 * order they were made, so today's statement reads 1, 2, 3, … from
 * the first deduction of the day, not from the first one saved after
 * the deploy. Returns how many were numbered.
 */
async function backfillUnnumberedDeductions(batchId) {
  const accounts = await AccountData.find({
    "transactions.type": "deduction",
  }).lean();

  const unnumbered = [];
  for (const account of accounts) {
    (account.transactions || []).forEach((t, index) => {
      if (t.type === "deduction" && !t.amanahNumber) {
        unnumbered.push({ account, index, date: new Date(t.date).getTime() || 0 });
      }
    });
  }
  unnumbered.sort(
    (a, b) =>
      a.date - b.date ||
      String(a.account.accountCode || "").localeCompare(
        String(b.account.accountCode || ""),
      ) ||
      a.index - b.index,
  );

  const touched = new Map();
  unnumbered.forEach(({ account, index }, i) => {
    const t = account.transactions[index];
    t.amanahNumber = i + 1;
    t.amanahDate = amanahDateKey(new Date(t.date));
    t.amanahBatch = batchId;
    touched.set(String(account._id), account);
  });
  for (const account of touched.values()) {
    await AccountData.updateOne(
      { _id: account._id },
      { $set: { transactions: account.transactions } },
    );
  }
  return unnumbered.length;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Make sure this batch's counter exists, backfilling pre-feature
 * deductions exactly once. The counter document is claimed with a
 * -1 sentinel via $setOnInsert: only the claimer backfills, everyone
 * else waits for the real value, so two devices cannot number the
 * same deductions twice. A claim abandoned for over a minute (the
 * claimer died mid-backfill) can be taken over.
 */
export async function ensureAmanahInitialized(batchId) {
  const key = amanahCounterKey(batchId);
  for (let attempt = 0; attempt < 50; attempt++) {
    const existing = await Settings.findOne({ key }).lean();
    if (existing && existing.value >= 0) return existing.value;

    if (!existing) {
      // Numbers already stamped in this batch (e.g. a restored
      // backup) mean there is nothing to backfill — just floor the
      // counter at the highest one.
      const maxStamped = await maxStampedAmanahNumber(batchId);
      if (maxStamped > 0) {
        await Settings.findOneAndUpdate(
          { key },
          { $max: { value: maxStamped } },
          { upsert: true },
        );
        continue;
      }
      const before = await Settings.findOneAndUpdate(
        { key },
        { $setOnInsert: { value: -1 } },
        { upsert: true, returnDocument: "before" },
      ).lean();
      if (!before) {
        // We claimed initialization: number what already exists.
        const count = await backfillUnnumberedDeductions(batchId);
        await Settings.findOneAndUpdate(
          { key },
          { $set: { value: count } },
          { upsert: true },
        );
        return count;
      }
      continue; // Someone else claimed it; wait below.
    }

    // A claim is in progress (value -1). Take it over if abandoned.
    const staleBefore = new Date(Date.now() - 60_000);
    if (existing.updatedAt && new Date(existing.updatedAt) < staleBefore) {
      const taken = await Settings.findOneAndUpdate(
        { key, value: -1, updatedAt: { $lt: staleBefore } },
        { $set: { value: -1 } },
        { returnDocument: "after" },
      ).lean();
      if (taken) {
        const count = await backfillUnnumberedDeductions(batchId);
        await Settings.findOneAndUpdate(
          { key },
          { $set: { value: count } },
          { upsert: true },
        );
        return count;
      }
    }
    await sleep(250);
  }
  throw new Error("Amanah counter initialization did not finish");
}

/**
 * Reserve `count` sequential amanah numbers in one batch and return
 * the first one. The batch counter never moves backwards: before
 * incrementing it is raised to at least the highest number already
 * stamped in the batch, so a restored backup carrying higher
 * numbers can never cause a repeat within the batch.
 */
export async function reserveAmanahNumbers(count, batchId) {
  await ensureAmanahInitialized(batchId);
  await compactAmanahSequence(batchId);
  const key = amanahCounterKey(batchId);
  const maxStamped = await maxStampedAmanahNumber(batchId);
  await Settings.findOneAndUpdate(
    { key },
    { $max: { value: maxStamped } },
    { upsert: true },
  );
  const counter = await Settings.findOneAndUpdate(
    { key },
    { $inc: { value: count } },
    { upsert: true, returnDocument: "after" },
  );
  return counter.value - count + 1;
}

/**
 * Shift amanah numbers in a batch to make room at `fromNumber`:
 * every numbered deduction at or after it moves one step later
 * (ترحيل). Used when a deduction is given a chosen earlier number
 * instead of the next in sequence (Ashraf, 2026-12-30). Returns
 * the highest number after shifting.
 */
export async function shiftAmanahNumbersFrom(batchId, fromNumber) {
  await ensureAmanahInitialized(batchId);
  const accounts = await AccountData.find({
    "transactions.amanahBatch": batchId,
    "transactions.amanahNumber": { $gte: fromNumber },
  });
  let highest = fromNumber - 1;
  for (const account of accounts) {
    let changed = false;
    for (const t of account.transactions || []) {
      if (
        t.type === "deduction" &&
        t.amanahBatch === batchId &&
        typeof t.amanahNumber === "number" &&
        t.amanahNumber >= fromNumber
      ) {
        t.amanahNumber += 1;
        highest = Math.max(highest, t.amanahNumber);
        changed = true;
      }
    }
    if (changed) await account.save();
  }
  const key = amanahCounterKey(batchId);
  await Settings.findOneAndUpdate(
    { key },
    { $max: { value: highest } },
    { upsert: true },
  );
  return highest;
}

/**
 * Close any gaps in a batch's sequence (Ashraf, 2026-12-30): the
 * amanah numbers must always read 1, 2, 3, … with nothing missing.
 * Manual renumbering beyond the last number used to leave holes
 * (16, 17 missing, continuing at 18) and the next deduction then
 * landed after the hole. Compaction renumbers the batch's amanat
 * 1..N keeping their relative order, and sets the counter to N so
 * the next deduction takes N+1, directly after the last.
 */
export async function compactAmanahSequence(batchId) {
  const accounts = await AccountData.find({
    "transactions.amanahBatch": batchId,
    "transactions.amanahNumber": { $exists: true },
  });
  const numbered = [];
  for (const account of accounts) {
    for (const t of account.transactions || []) {
      if (
        t.type === "deduction" &&
        t.amanahBatch === batchId &&
        typeof t.amanahNumber === "number"
      ) {
        numbered.push({
          account,
          transaction: t,
          date: new Date(t.date).getTime() || 0,
        });
      }
    }
  }
  numbered.sort(
    (a, b) =>
      a.transaction.amanahNumber - b.transaction.amanahNumber ||
      a.date - b.date,
  );
  const touched = new Set();
  numbered.forEach(({ account, transaction }, i) => {
    if (transaction.amanahNumber !== i + 1) {
      transaction.amanahNumber = i + 1;
      touched.add(account);
    }
  });
  for (const account of touched) await account.save();
  await Settings.findOneAndUpdate(
    { key: amanahCounterKey(batchId) },
    { $set: { value: numbered.length } },
    { upsert: true },
  );
  return numbered.length;
}
