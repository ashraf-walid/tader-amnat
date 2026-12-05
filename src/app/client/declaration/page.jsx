import PaperDeclaration from "@/components/PaperDeclaration";

export const metadata = {
  title: "الإقرار الورقي | أمانات",
  description: "الإقرار الورقي الشامل لحساب الشركة — طباعة القالب ورفع النسخة الموقعة والمختومة",
};

export default function ClientDeclarationPage() {
  return (
    <div className="min-h-screen bg-slate-950" dir="rtl">
      <main className="animate-in fade-in slide-in-from-bottom-4 duration-700">
        <PaperDeclaration />
      </main>
    </div>
  );
}
