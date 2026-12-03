import ClientDeposits from "@/components/ClientDeposits";

export const metadata = {
  title: "إيداعاتي البنكية | أمانات",
  description: "تقديم إيداع بنكي جديد ومتابعة الإيداعات السابقة",
};

export default function ClientDepositsPage() {
  return (
    <div className="min-h-screen bg-slate-950" dir="rtl">
      <main className="animate-in fade-in slide-in-from-bottom-4 duration-700">
        <ClientDeposits />
      </main>
    </div>
  );
}
