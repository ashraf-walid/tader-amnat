import ConsolidatedBalance from "@/components/ConsolidatedBalance";

export const metadata = {
  title: "الرصيد المجمع | أمانات",
  description: "رصيد العميل المجمع من الإيداعات المؤكدة والفواتير المخصومة",
};

export default function ConsolidatedBalancePage() {
  return (
    <div className="min-h-screen bg-slate-950" dir="rtl">
      <main className="animate-in fade-in slide-in-from-bottom-4 duration-700">
        <ConsolidatedBalance />
      </main>
    </div>
  );
}
