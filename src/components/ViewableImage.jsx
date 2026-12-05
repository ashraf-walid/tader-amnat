'use client';

import { useEffect, useState } from 'react';

/**
 * An uploaded photo (deposit receipt / paper declaration) shown inline
 * as a modest preview that opens FULL-SCREEN on tap: the reviewer can
 * actually read the receipt, open it in a new tab, or download it.
 * The overlay is app-local — no navigation, no new dependency.
 */
export default function ViewableImage({ src, alt, className }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open ]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="block mx-auto cursor-zoom-in"
        title="اضغط لعرض الصورة بالحجم الكامل"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} className={className} />
        <span className="block text-center text-sky-400 text-xs mt-2">
          اضغط على الصورة لعرضها بالحجم الكامل
        </span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[100] bg-black/95 flex flex-col"
          onClick={() => setOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={alt}
        >
          <div className="flex items-center justify-between gap-2 p-3">
            <div className="flex gap-2">
              <a
                href={src}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="px-3 py-1.5 bg-slate-800 text-slate-200 rounded-lg text-sm no-underline hover:bg-slate-700"
              >
                فتح في تبويب جديد
              </a>
              <a
                href={src}
                download
                onClick={(e) => e.stopPropagation()}
                className="px-3 py-1.5 bg-slate-800 text-slate-200 rounded-lg text-sm no-underline hover:bg-slate-700"
              >
                تحميل الصورة
              </a>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="px-3 py-1.5 bg-slate-800 text-white rounded-lg text-sm hover:bg-slate-700 cursor-pointer"
              aria-label="إغلاق"
            >
              ✕ إغلاق
            </button>
          </div>
          <div className="flex-1 flex items-center justify-center overflow-auto p-3 pt-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={alt}
              className="max-w-full max-h-full object-contain"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        </div>
      )}
    </>
  );
}
