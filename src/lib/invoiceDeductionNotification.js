import PushSubscription from "@/models/PushSubscription";
import webpush from "@/lib/webpush";

/**
 * Notifies one platform user of an office that Navis invoices were
 * deducted from the office's consolidated balance (Ashraf's rule,
 * 2026-12-06: applying a deduction sends the client a notification).
 * Mirrors the deposit-notification pattern: one payload per
 * subscription, expired subscriptions are removed, and a push failure
 * never breaks the deduction itself.
 *
 * `summary` describes THIS office's share of the applied batch:
 * { count, total, invoiceNumber, importer } — invoiceNumber/importer
 * are used when count is 1.
 */
export async function sendInvoiceDeductionNotification(userId, summary = {}) {
  try {
    if (!userId) return;
    const subscriptions = await PushSubscription.find({ userId });
    if (subscriptions.length === 0) return;

    const { count = 0, total = 0, invoiceNumber = "", importer = "" } = summary;
    const totalText = Number(total || 0).toLocaleString("ar-EG", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    const body =
      count === 1
        ? `تم خصم فاتورة ${invoiceNumber} بمبلغ ${totalText} جنيه${importer ? ` (المستورد: ${importer})` : ""} من رصيدك — التفاصيل في الرصيد المجمع.`
        : `تم خصم ${count} فاتورة Navis بإجمالي ${totalText} جنيه من رصيدك — التفاصيل في الرصيد المجمع.`;

    const payload = JSON.stringify({
      title: "تم خصم فواتير من رصيدك",
      body,
      url: "/client/consolidated-balance",
    });

    await Promise.allSettled(
      subscriptions.map(async (sub) => {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: sub.keys },
            payload,
          );
        } catch (err) {
          if (err.statusCode === 410 || err.statusCode === 404) {
            await PushSubscription.deleteOne({ _id: sub._id });
          } else {
            console.error("Failed to send invoice deduction notification:", err.message);
          }
        }
      }),
    );
  } catch (err) {
    console.error("Failed to process invoice deduction notification:", err);
  }
}
