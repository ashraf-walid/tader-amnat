import AmanahStatement from "@/components/AmanahStatement";

export const metadata = {
  title: "كشف الأمانات | أمانات",
  description:
    "بيان بالمبالغ التقديرية المستحقة عن العملاء جاري أمانات — عرض وتعديل وطباعة",
};

export default function AdminAmanahStatementPage() {
  return (
    <div className="min-h-screen bg-slate-950" dir="rtl">
      <main className="animate-in fade-in slide-in-from-bottom-4 duration-700">
        <AmanahStatement />
      </main>
    </div>
  );
}
