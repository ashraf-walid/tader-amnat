"use client";

import React, { useState, useEffect } from "react";

const ROLE_LABELS = {
  owner: "مالك",
  admin: "مدير",
  employee: "موظف",
  client: "عميل",
};

/**
 * Shown at the very top of every page while the owner is impersonating
 * another user, so the preview can never be confused with the owner's
 * real session. Renders nothing outside impersonation.
 */
export default function ImpersonationBanner() {
  const [status, setStatus] = useState(null);
  const [ending, setEnding] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/impersonation")
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && data?.active) setStatus(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!status) return null;

  const endImpersonation = async () => {
    setEnding(true);
    try {
      const res = await fetch("/api/auth/impersonation", { method: "DELETE" });
      const data = await res.json();
      if (data.success) {
        window.location.href = "/admin";
        return;
      }
      // The parked owner session is gone — fall back to a fresh login.
      window.location.href = "/login";
    } catch {
      window.location.href = "/login";
    }
  };

  return (
    <div className="bg-amber-500 text-slate-950 px-4 py-2.5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 shadow-md relative z-50">
      <p className="m-0 text-sm font-bold">
        👁 وضع المعاينة — أنت تتصفح كـ {status.username}
        {status.role ? ` (${ROLE_LABELS[status.role] || status.role})` : ""}
        {status.impersonatorName ? ` — المعاينة بواسطة المالك ${status.impersonatorName}` : ""}
      </p>
      <button
        type="button"
        onClick={endImpersonation}
        disabled={ending}
        className="bg-slate-950 text-white text-xs font-bold px-4 py-1.5 rounded-full hover:bg-slate-800 transition-colors disabled:opacity-60 cursor-pointer"
      >
        {ending ? "جاري الإنهاء..." : "إنهاء المعاينة والعودة لحسابي"}
      </button>
    </div>
  );
}
