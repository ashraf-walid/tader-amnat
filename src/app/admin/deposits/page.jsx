import DepositsReview from "@/components/DepositsReview";

export const metadata = {
  title: "مراجعة الإيداعات | أمانات",
  description: "مراجعة إيداعات العملاء البنكية وتأكيد وصولها لحسابات الشركة",
};

export default function AdminDepositsPage() {
  return (
    <div className="min-h-screen bg-slate-950" dir="rtl">
      <main className="animate-in fade-in slide-in-from-bottom-4 duration-700">
        <DepositsReview />
      </main>
    </div>
  );
}
