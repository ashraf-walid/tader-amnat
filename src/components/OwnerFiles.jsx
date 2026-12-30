'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useUser } from '@/hooks/useUser';

// Ashraf's private files and text notes (2026-12-30): upload a file
// or a text from one device, view/download it from another, inside
// the app. Visible to ashraf alone in navigation; the API enforces
// the same rule server-side (requireAshraf), so hiding the UI here
// is just UX — the real guard is in the API.

const MAX_FILE_BYTES = 4 * 1024 * 1024;
const VIEWABLE = /^(image\/(png|jpe?g|gif|webp)|application\/pdf|text\/plain)/;

function fmtSize(bytes) {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} بايت`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} كيلوبايت`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} ميجا`;
}

function fmtDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString('ar-EG', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default function OwnerFiles() {
  const { data: user, isLoading: userLoading } = useUser();
  const isAshraf = user?.role === 'owner' && user?.username === 'ashraf';

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteText, setNoteText] = useState('');
  const [openTextId, setOpenTextId] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editText, setEditText] = useState('');
  const fileInputRef = useRef(null);

  const fetchItems = useCallback(async () => {
    try {
      const res = await fetch('/api/owner-files', { cache: 'no-store' });
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result.success) {
        throw new Error(result.error || 'فشل تحميل القائمة');
      }
      setItems(result.items || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAshraf) fetchItems();
  }, [isAshraf, fetchItems]);

  const uploadFile = async (file) => {
    if (!file) return;
    setError(null);
    setNotice(null);
    if (file.size > MAX_FILE_BYTES) {
      setError(
        `«${file.name}» حجمه ${fmtSize(file.size)} — الحد الأقصى للرفع من داخل البرنامج 4 ميجا للملف الواحد.`,
      );
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(
        `/api/owner-files?filename=${encodeURIComponent(file.name)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': file.type || 'application/octet-stream' },
          body: file,
        },
      );
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result.success) {
        throw new Error(result.error || 'فشل رفع الملف');
      }
      setNotice(`اترفع «${file.name}» — هتلاقيه هنا من أي جهاز تدخل منه بحسابك.`);
      await fetchItems();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const saveNote = async () => {
    if (!noteText.trim()) {
      setError('اكتب النص الأول');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/owner-files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: noteTitle, text: noteText }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result.success) {
        throw new Error(result.error || 'فشل حفظ النص');
      }
      setNoteTitle('');
      setNoteText('');
      setNotice('اتحفظ النص — هتلاقيه هنا من أي جهاز تدخل منه بحسابك.');
      await fetchItems();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async (id) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/owner-files', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, title: editTitle, text: editText }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result.success) {
        throw new Error(result.error || 'فشل حفظ التعديل');
      }
      setEditingId(null);
      await fetchItems();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const deleteItem = async (item) => {
    if (!window.confirm(`حذف «${item.title}» نهائيًا؟`)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/owner-files?id=${item._id}`, {
        method: 'DELETE',
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result.success) {
        throw new Error(result.error || 'فشل الحذف');
      }
      await fetchItems();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const copyText = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice('اتنسخ النص.');
    } catch {
      setError('النسخ ما اشتغلش على الجهاز ده — افتح النص وانسخه يدويًا.');
    }
  };

  if (userLoading) {
    return (
      <div className="max-w-3xl mx-auto p-6 text-slate-400 text-sm">
        جاري التحميل…
      </div>
    );
  }
  if (!isAshraf) {
    return (
      <div className="max-w-3xl mx-auto p-6 text-slate-400 text-sm" dir="rtl">
        الصفحة دي خاصة بحساب المالك ashraf فقط.
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto p-4 md:p-8 space-y-6" dir="rtl">
      <div>
        <h1 className="text-2xl font-bold text-white">ملفاتي الخاصة</h1>
        <p className="text-slate-400 text-sm mt-1">
          ارفع ملف أو نص من جهاز، وافتحه أو نزّله من أي جهاز تاني تدخل منه
          بحسابك ashraf. محدش غيرك يقدر يشوف اللي هنا.
        </p>
      </div>

      {error && (
        <div className="bg-rose-950/30 border border-rose-900/40 text-rose-300 rounded-2xl px-4 py-3 text-sm">
          {error}
        </div>
      )}
      {notice && (
        <div className="bg-emerald-950/30 border border-emerald-900/40 text-emerald-300 rounded-2xl px-4 py-3 text-sm">
          {notice}
        </div>
      )}

      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-4">
        <h2 className="font-bold text-white">رفع ملف</h2>
        <label
          className={`flex items-center justify-center gap-2 px-4 py-4 rounded-2xl border border-dashed text-sm font-bold transition-colors ${
            busy
              ? 'border-slate-700 text-slate-500 cursor-not-allowed'
              : 'border-blue-900/50 text-blue-400 hover:bg-blue-900/10 cursor-pointer'
          }`}
        >
          {busy ? 'جارٍ الرفع…' : 'اختر ملف من الجهاز (حد أقصى 4 ميجا)'}
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            disabled={busy}
            onChange={(e) => uploadFile(e.target.files?.[0])}
          />
        </label>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-3">
        <h2 className="font-bold text-white">حفظ نص</h2>
        <input
          type="text"
          value={noteTitle}
          onChange={(e) => setNoteTitle(e.target.value)}
          placeholder="عنوان النص (اختياري)"
          className="w-full px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-800 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
        />
        <textarea
          value={noteText}
          onChange={(e) => setNoteText(e.target.value)}
          placeholder="اكتب أو الصق النص هنا…"
          rows={5}
          className="w-full px-4 py-3 rounded-xl border border-slate-700 bg-slate-800 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
        />
        <button
          onClick={saveNote}
          disabled={busy || !noteText.trim()}
          className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-800 disabled:text-slate-500 text-white text-sm font-bold transition-colors"
        >
          حفظ النص
        </button>
      </div>

      <div className="space-y-3">
        <h2 className="font-bold text-white">
          المحفوظ عندك {items.length > 0 && `(${items.length})`}
        </h2>
        {loading ? (
          <p className="text-slate-500 text-sm">جاري التحميل…</p>
        ) : items.length === 0 ? (
          <p className="text-slate-500 text-sm">
            لسه ما فيش حاجة محفوظة. ارفع أول ملف أو نص من فوق.
          </p>
        ) : (
          items.map((item) => (
            <div
              key={item._id}
              className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold text-white truncate" title={item.title}>
                    {item.kind === 'text' ? '📝 ' : '📎 '}
                    {item.title}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    {fmtDate(item.createdAt)}
                    {item.kind === 'file' && ` — ${fmtSize(item.size)}`}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  {item.kind === 'text' ? (
                    <>
                      <button
                        onClick={() =>
                          setOpenTextId(openTextId === item._id ? null : item._id)
                        }
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold"
                      >
                        {openTextId === item._id ? 'إخفاء' : 'عرض'}
                      </button>
                      <button
                        onClick={() => copyText(item.text)}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold"
                      >
                        نسخ
                      </button>
                      <button
                        onClick={() => {
                          setEditingId(item._id);
                          setEditTitle(item.title);
                          setEditText(item.text);
                          setOpenTextId(item._id);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold"
                      >
                        تعديل
                      </button>
                    </>
                  ) : (
                    VIEWABLE.test(item.contentType || '') && (
                      <a
                        href={`/api/owner-files/download?id=${item._id}&inline=1`}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold"
                      >
                        فتح
                      </a>
                    )
                  )}
                  <a
                    href={`/api/owner-files/download?id=${item._id}`}
                    className="px-3 py-1.5 rounded-lg bg-blue-900/30 hover:bg-blue-900/50 text-blue-300 text-xs font-bold"
                  >
                    تحميل
                  </a>
                  <button
                    onClick={() => deleteItem(item)}
                    disabled={busy}
                    className="px-3 py-1.5 rounded-lg bg-rose-950/40 hover:bg-rose-950/70 text-rose-300 text-xs font-bold disabled:opacity-50"
                  >
                    حذف
                  </button>
                </div>
              </div>

              {item.kind === 'text' && openTextId === item._id && (
                editingId === item._id ? (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-700 bg-slate-800 text-sm text-white focus:outline-none"
                    />
                    <textarea
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      rows={6}
                      className="w-full px-3 py-2 rounded-xl border border-slate-700 bg-slate-800 text-sm text-white focus:outline-none"
                    />
                    <div className="flex gap-2">
                      <button
                        onClick={() => saveEdit(item._id)}
                        disabled={busy}
                        className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50"
                      >
                        حفظ التعديل
                      </button>
                      <button
                        onClick={() => setEditingId(null)}
                        className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold"
                      >
                        إلغاء
                      </button>
                    </div>
                  </div>
                ) : (
                  <pre className="whitespace-pre-wrap break-words bg-slate-800/60 border border-slate-800 rounded-xl p-4 text-sm text-slate-200 font-sans max-h-96 overflow-y-auto">
                    {item.text}
                  </pre>
                )
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
