import PushSubscription from "@/models/PushSubscription";
import webpush from "@/lib/webpush";

/**
 * Ashraf's ruling (2026-12-14): when saving a trial-balance backup
 * file fails, HE alone is notified — owner username exactly
 * "ashraf", by push — and no message is shown to the uploader or
 * anyone else. (The failure that prompted this was silent for over
 * a week: accounts_manager uploads were rejected by the backup
 * route's narrower guard while the client logged success.)
 *
 * Mirrors the deposit-notification pattern: one payload per
 * subscription, expired subscriptions are removed, and a push
 * failure never breaks anything.
 */
export async function notifyAshrafBackupFailure({
  filename,
  uploadedBy,
  role,
  reason,
} = {}) {
  try {
    const subscriptions = await PushSubscription.find({ username: "ashraf" });
    if (subscriptions.length === 0) return;

    const payload = JSON.stringify({
      title: "⚠️ فشل حفظ نسخة احتياطية",
      body: `ملف «${filename || "غير معروف"}»${
        uploadedBy ? ` — رفعه ${uploadedBy}${role ? ` (${role})` : ""}` : ""
      }${reason ? ` — السبب: ${reason}` : ""}`,
      url: "/admin",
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
            console.error(
              "Failed to send backup-failure notification:",
              err.message,
            );
          }
        }
      }),
    );
  } catch (err) {
    console.error("Failed to process backup-failure notification:", err);
  }
}
