"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { checkSubscription, enableNotificationsQuiet } from "@/lib/enableNotifications";

const DISMISS_KEY = "amanat-notif-prompt-dismissed";

/**
 * One-time, dismissible prompt shown to CLIENTS who have not enabled
 * push notifications yet — deposit confirmations and balance updates
 * only reach a client through push, and most clients never found the
 * toggle in the menu. Renders nothing for staff, for subscribed
 * clients, after dismissal, and when the browser cannot do push.
 */
export default function NotificationPrompt() {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);
  const [state, setState] = useState("idle"); // idle | working | denied | error

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) return;
        if (Notification.permission === "denied") return;
        if (window.localStorage.getItem(DISMISS_KEY) === "1") return;
        const res = await fetch("/api/auth/me");
        const me = await res.json();
        if (!me?.success || me.user?.role !== "client") return;
        const subscribed = await checkSubscription();
        if (!cancelled && !subscribed) setVisible(true);
      } catch {
        // Stay hidden on any failure — the prompt is an enhancement.
      }
    })();
    return () => {
      cancelled = true;
    };
    // Re-check on navigation: the root layout never remounts, and the
    // first check usually runs on the login page itself (before the
    // user is signed in) — without this, the prompt would only appear
    // on the next full app launch instead of right after login.
  }, [pathname]);

  if (!visible) return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(DISMISS_KEY, "1");
    } catch { /* private mode */ }
    setVisible(false);
  };

  const enable = async () => {
    setState("working");
    const result = await enableNotificationsQuiet();
    if (result === "enabled") {
      dismiss();
    } else if (result === "denied") {
      setState("denied");
    } else {
      setState("error");
    }
  };

  return (
    <div className="bg-sky-950/70 border-b border-sky-400/25 text-sky-100">
      <div className="mx-auto max-w-5xl px-4 py-2.5 flex items-center gap-3 flex-wrap">
        <span className="text-base leading-none">🔔</span>
        {state === "denied" ? (
          <p className="m-0 text-[13px] leading-relaxed flex-1 min-w-[220px]">
            الإشعارات محظورة من إعدادات المتصفح — فعّلها من إعدادات الموقع ليصلك تأكيد إيداعاتك فور اعتمادها.
          </p>
        ) : (
          <p className="m-0 text-[13px] leading-relaxed flex-1 min-w-[220px]">
            فعّل الإشعارات ليصلك تأكيد إيداعاتك وتحديثات حسابك فور حدوثها.
            {state === "error" && <span className="text-red-300"> حدثت مشكلة أثناء التفعيل — حاول مرة أخرى.</span>}
          </p>
        )}
        {state !== "denied" && (
          <button
            type="button"
            onClick={enable}
            disabled={state === "working"}
            className="px-4 py-1.5 rounded-lg bg-[#f0b429] text-slate-950 text-[13px] font-bold border-none cursor-pointer disabled:opacity-60 hover:bg-[#f5bc4d] transition-colors"
          >
            {state === "working" ? "جارٍ التفعيل..." : "تفعيل الإشعارات"}
          </button>
        )}
        <button
          type="button"
          onClick={dismiss}
          aria-label="إغلاق"
          className="px-2 py-1.5 rounded-lg bg-transparent text-sky-300/80 text-[13px] border-none cursor-pointer hover:text-sky-100 transition-colors"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
