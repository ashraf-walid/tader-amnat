'use client';

import React, { useState, useEffect } from 'react';
import { buildDeclarationParagraphs, COMPANY_OFFICIAL_NAME } from '@/lib/paperDeclaration';

// The printable paper declaration. Rendered on a plain white A4 sheet
// (independent of the app's dark theme) with the office's data
// prefilled by the system; the signer completes the ruled lines by
// hand, signs and stamps.
export default function DeclarationTemplate() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    fetch('/api/client/declaration')
      .then((r) => r.json())
      .then((result) => {
        if (result.success) setData(result);
        else setError(result.error || 'فشل في جلب البيانات');
      })
      .catch(() => setError('حدث خطأ في الاتصال بالخادم'));
  }, []);

  if (error) {
    return <p style={{ padding: 32, fontFamily: 'sans-serif' }}>{error}</p>;
  }
  if (!data) {
    return <p style={{ padding: 32, fontFamily: 'sans-serif' }}>جاري تجهيز القالب...</p>;
  }

  const paragraphs = buildDeclarationParagraphs({
    officeName: data.linkedAccountName,
    accountCode: data.accountCode,
  });

  const line = (label, width = '55%') => (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, marginTop: 12 }}>
      <span style={{ whiteSpace: 'nowrap', fontWeight: 700 }}>{label}</span>
      <span style={{ borderBottom: '1.5px dotted #444', width, height: 18 }} />
    </div>
  );

  return (
    <div style={{ background: '#fff', color: '#111', minHeight: '100vh', padding: '24px 16px', fontFamily: 'serif' }} dir="rtl">
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          #declaration-sheet, #declaration-sheet * { visibility: visible !important; }
          #declaration-sheet {
            position: absolute !important;
            inset: 0 !important;
            padding: 0 !important;
            margin: 0 !important;
            max-width: none !important;
            overflow: visible !important;
          }
        }
          #declaration-sheet p { font-size: 15px !important; line-height: 1.85 !important; margin-bottom: 8px !important; }
          #declaration-sheet h1 { font-size: 23px !important; }
        }
        @page { size: A4; margin: 12mm; }
      `}</style>
      <div style={{ maxWidth: 760, margin: '0 auto' }}>
        <button
          onClick={() => window.print()}
          style={{ background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 10, padding: '10px 22px', fontSize: 15, cursor: 'pointer', marginBottom: 20 }}
        >
          طباعة
        </button>
      </div>
      <div id="declaration-sheet" style={{ maxWidth: 760, margin: '0 auto' }}>

        {COMPANY_OFFICIAL_NAME && (
          <p style={{ textAlign: 'center', fontSize: 17, fontWeight: 700, margin: '0 0 4px' }}>{COMPANY_OFFICIAL_NAME}</p>
        )}
        <h1 style={{ textAlign: 'center', fontSize: 26, fontWeight: 800, margin: '6px 0 4px' }}>إقرار وتعهد</h1>
        <p style={{ textAlign: 'center', fontSize: 14, color: '#333', margin: '0 0 26px' }}>
          بشأن طلبات الإيداع البنكي المقدّمة إلكترونيًا — {data.linkedAccountName} (حساب رقم {data.accountCode})
        </p>

        {paragraphs.map((p, i) => (
          <p key={i} style={{ fontSize: 16.5, lineHeight: 2.05, textAlign: 'justify', margin: '0 0 14px' }}>{p}</p>
        ))}

        <div style={{ marginTop: 20, fontSize: 16 }}>
          {line('اسم الموقّع')}
          {line('الصفة (صاحب المكتب / مفوّض بالتوقيع عنه)')}
          {line('الرقم القومي')}
          {line('رقم الهاتف')}
          {line('التاريخ', '30%')}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 30, fontSize: 16, fontWeight: 700 }}>
          <span>توقيع المُقِرّ: ............................</span>
          <span>ختم المكتب: ............................</span>
        </div>

        <p style={{ marginTop: 24, fontSize: 12.5, color: '#555', borderTop: '1px solid #ccc', paddingTop: 10 }}>
          وُقّع هذا الإقرار ليُرفع عبر حساب المكتب في النظام، ويُسلَّم أصله إلى الشركة. صورة هذا الإقرار محفوظة في سجل النظام ببصمتها الرقمية وتوقيت رفعها.
        </p>
      </div>
    </div>
  );
}
