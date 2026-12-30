import OwnerFiles from "@/components/OwnerFiles";

export const metadata = {
  title: "ملفاتي الخاصة | أمانات",
  description: "ملفات ونصوص المالك ashraf الخاصة — رفع من جهاز وتحميل من جهاز آخر",
};

export default function AdminMyFilesPage() {
  return (
    <div className="min-h-screen bg-slate-950" dir="rtl">
      <main className="animate-in fade-in slide-in-from-bottom-4 duration-700">
        <OwnerFiles />
      </main>
    </div>
  );
}
