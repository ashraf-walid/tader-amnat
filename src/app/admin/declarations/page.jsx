import DeclarationsReview from "@/components/DeclarationsReview";

export const metadata = {
  title: "الإقرارات الورقية | أمانات",
  description: "مراجعة الإقرارات الورقية الموقعة والمختومة من المكاتب واعتمادها",
};

export default function AdminDeclarationsPage() {
  return (
    <div className="min-h-screen bg-slate-950" dir="rtl">
      <main className="animate-in fade-in slide-in-from-bottom-4 duration-700">
        <DeclarationsReview />
      </main>
    </div>
  );
}
