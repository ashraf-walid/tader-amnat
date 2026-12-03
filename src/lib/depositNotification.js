import PushSubscription from "@/models/PushSubscription";
import webpush from "@/lib/webpush";

/**
 * Notifies the submitting client that his deposit was approved and has
 * been posted to his account. Mirrors the balance-notification pattern:
 * one payload per subscription, expired subscriptions are removed, and
 * a push failure never breaks the approval itself.
 */
export async function sendDepositApprovedNotification(userId, { reference, amount, bank } = {}) {
  try {
    if (!userId) return;
    const subscriptions = await PushSubscription.find({ userId });
    if (subscriptions.length === 0) return;

    const amountText = Number(amount || 0).toLocaleString("ar-EG");
    const payload = JSON.stringify({
      title: "تم تأكيد إيداعك ✅",
      body: `وصل إيداعك بنجاح — ${amountText} جنيه${bank ? ` في ${bank}` : ""} (المرجع ${reference || ""}). تم إدراجه في حسابك.`,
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
            console.error("Failed to send deposit approval notification:", err.message);
          }
        }
      }),
    );
  } catch (err) {
    console.error("Failed to process deposit approval notification:", err);
  }
}

/**
 * Notifies the submitting client that his deposit was rejected, with
 * the reviewer's reason.
 */
export async function sendDepositRejectedNotification(userId, { reference, amount, note } = {}) {
  try {
    if (!userId) return;
    const subscriptions = await PushSubscription.find({ userId });
    if (subscriptions.length === 0) return;

    const amountText = Number(amount || 0).toLocaleString("ar-EG");
    const payload = JSON.stringify({
      title: "تم رفض طلب الإيداع",
      body: `لم يتم تأكيد إيداعك ${amountText} جنيه (المرجع ${reference || ""})${note ? ` — السبب: ${note}` : ""}.`,
      url: "/client/deposits",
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
            console.error("Failed to send deposit rejection notification:", err.message);
          }
        }
      }),
    );
  } catch (err) {
    console.error("Failed to process deposit rejection notification:", err);
  }
}
