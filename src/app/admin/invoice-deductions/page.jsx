import InvoiceDeductionsUpload from "@/components/InvoiceDeductionsUpload";

export const metadata = {
  title: "خصم فواتير Navis | أمانات",
  description: "رفع فواتير Navis وخصمها من الرصيد المجمع للعملاء — للمالك فقط",
};

export default function AdminInvoiceDeductionsPage() {
  return (
    <div className="min-h-screen bg-slate-950" dir="rtl">
      <main className="animate-in fade-in slide-in-from-bottom-4 duration-700">
        <InvoiceDeductionsUpload />
      </main>
    </div>
  );
}
