import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import Settings from "@/models/Settings";
import { notifyAdmins, saveExchangeRate } from "@/lib/exchangeRate";
import { parseCbeUsdSellRate, CBE_RATES_URL } from "@/lib/cbeRates";

export const dynamic = "force-dynamic";

// The source is the Central Bank of Egypt's own rates page — no
// third-party mirror. The bank offers no public API/webhook, so the
// daily cron reads its published table directly.
const AUTO_SETTING_KEY = "exchangeRateAuto";
const MAX_CHANGE_RATIO = 0.05;
const HISTORY_LIMIT = 30;

async function fetchUsdSellRate() {
  const response = await fetch(CBE_RATES_URL, {
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
    headers: {
      // The bank's site serves a trimmed page to unknown agents.
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
      "Accept-Language": "ar",
    },
  });
  if (!response.ok) {
    throw new Error(`CBE rates page returned ${response.status}`);
  }

  const parsed = parseCbeUsdSellRate(await response.text());
  if (!parsed || !(parsed.rate > 0) || !parsed.rateDate) {
    throw new Error("CBE rates page shape not recognized — no USD sell rate parsed");
  }
  return parsed;
}

async function updateRate(isLive) {
  const { rate, rateDate } = await fetchUsdSellRate();

  await connectToDatabase();

  const autoSetting = await Settings.findOne({ key: AUTO_SETTING_KEY }).lean();
  const history = autoSetting?.value?.history ?? [];

  // Fridays, Saturdays and holidays publish nothing, so the date stays old.
  // Comparing to the last run, not to today, also catches up on a missed day.
  const lastRateDate = history.at(-1)?.rateDate;
  if (lastRateDate && rateDate <= lastRateDate) {
    return { status: "no-new-rate", rateDate };
  }

  const currentSetting = await Settings.findOne({ key: "exchangeRate" }).lean();
  const previousRate = Number(currentSetting?.value) || null;
  const changeRatio = previousRate ? Math.abs(rate - previousRate) / previousRate : 0;

  let status;
  if (changeRatio > MAX_CHANGE_RATIO) {
    status = "rejected";
  } else if (rate === previousRate) {
    status = "unchanged";
  } else {
    status = isLive ? "updated" : "trial";
  }

  if (status === "updated") {
    await saveExchangeRate(rate);
  }

  const entry = { rateDate, rate, previousRate, status, checkedAt: new Date() };
  await Settings.findOneAndUpdate(
    { key: AUTO_SETTING_KEY },
    { value: { history: [...history, entry].slice(-HISTORY_LIMIT) } },
    { upsert: true },
  );
  console.log("Automatic exchange rate:", entry);

  if (status === "rejected" && isLive) {
    await notifyAdmins(
      `السعر الجديد ${rate} ج.م بعيد عن السعر الحالي ${previousRate} ج.م ولم يتم حفظه. راجعوا السعر يدويًا.`,
    );
  }

  return { status, rateDate, rate, previousRate };
}

export async function GET(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const isLive = process.env.NEXT_PUBLIC_AUTO_EXCHANGE_RATE_LIVE === "true";

  try {
    const result = await updateRate(isLive);
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    console.error("Automatic exchange rate update failed:", error);

    try {
      await connectToDatabase();
      const autoSetting = await Settings.findOne({ key: AUTO_SETTING_KEY }).lean();
      const history = autoSetting?.value?.history ?? [];
      const entry = {
        rateDate: null,
        rate: null,
        previousRate: null,
        status: "error",
        error: String(error?.message || error).slice(0, 200),
        checkedAt: new Date(),
      };
      await Settings.findOneAndUpdate(
        { key: AUTO_SETTING_KEY },
        { value: { history: [...history, entry].slice(-HISTORY_LIMIT) } },
        { upsert: true },
      );
    } catch (logError) {
      console.error("Failed to record exchange-rate error:", logError);
    }

    if (isLive) {
      try {
        await notifyAdmins("تعذر تحديث سعر الصرف تلقائيًا. برجاء تسجيله يدويًا.");
      } catch (notifyError) {
        console.error("Failed to alert admins:", notifyError);
      }
    }

    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
