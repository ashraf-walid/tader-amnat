'use client';

import { OptionsIcon, CheckIcon } from '@/components/Icons';
import ArabicDatePicker from '@/components/ArabicDatePicker';
import { STORAGE_CONFIG, SERVICES_LIST } from '@/lib/storageConstants';

// Helper: qty counter widget (Defined outside to preserve component identity across renders)
function QtyCounter({ storeKey, defaultQty, serviceQuantities, setServiceQuantities }) {
  const qty = serviceQuantities[storeKey] !== undefined ? serviceQuantities[storeKey] : defaultQty;
  return (
    <div className="flex items-center gap-0 w-[90px] rounded-xl border-[1.5px] border-[#f0b429] overflow-hidden">
      <button
        type="button"
        className="w-[30px] h-full border-none bg-transparent text-[#8892a4] text-lg cursor-pointer flex items-center justify-center transition-all hover:bg-[#1f2847] hover:text-[#f0b429]"
        onClick={() => setServiceQuantities(p => ({ ...p, [storeKey]: Math.max(1, Number(qty) - 1) }))}
      >−</button>
      <div className="flex-1 text-center text-sm font-extrabold text-[#f0f2f8] select-none">{qty}</div>
      <button
        type="button"
        className="w-[30px] h-full border-none bg-transparent text-[#8892a4] text-lg cursor-pointer flex items-center justify-center transition-all hover:bg-[#1f2847] hover:text-[#f0b429]"
        onClick={() => setServiceQuantities(p => ({ ...p, [storeKey]: Number(qty) + 1 }))}
      >+</button>
    </div>
  );
}

// Helper: checkbox toggle label (Defined outside to preserve component identity across renders)
function CheckLabel({ checked, onChange, disabled, children }) {
  return (
    <label
      className={`flex items-center gap-2.5 py-3 px-3 rounded-xl border-[1.5px] cursor-pointer select-none transition-all flex-1 ${checked ? 'border-[#f0b429] bg-[rgba(240,180,41,0.12)]' : 'border-white/[0.07] bg-[#1a2035] hover:border-white/[0.12]'}`}
      style={{ cursor: disabled ? 'not-allowed' : 'pointer' }}
    >
      <input type="checkbox" checked={checked} onChange={onChange} disabled={disabled} className="hidden" />
      <span className={`w-[19px] h-[19px] shrink-0 rounded-md border-[1.5px] flex items-center justify-center transition-all ${checked ? 'bg-[#f0b429] border-[#f0b429]' : 'bg-[#0b1120] border-white/[0.12]'}`}>
        {checked && <CheckIcon />}
      </span>
      {children}
    </label>
  );
}

export default function AdvancedOptions({
  advOpen, setAdvOpen,
  hasAdvanced,
  // Per-size cargo type
  twentyCargoType, fortyCargoType,
  // Per-size non-standard type
  nonStdType20, setNonStdType20,
  nonStdType40, setNonStdType40,
  // Per-size danger yard
  hasDangerYard20, setHasDangerYard20,
  hasDangerYard40, setHasDangerYard40,
  // Cargo services
  hasCargoStripping, setHasCargoStripping,
  hasCargoStorage, setHasCargoStorage,
  cargoExitDate, setCargoExitDate, arrDate, relDate,
  // Release type
  isExternalStorage, setIsExternalStorage,
  isLCLStorage, setIsLCLStorage,
  isHolidayRelease, setIsHolidayRelease,
  // Yard services
  services, toggleService,
  serviceQuantities, setServiceQuantities,
  twentyCount, fortyCount,
  nsMultiplier20, nsMultiplier40
}) {
  const totalConts = twentyCount + fortyCount;
  const nsMultiplier = nsMultiplier20; // baseline for shared services

  const canDangerYard20 = twentyCount > 0 && twentyCargoType !== "NON_STANDARD";
  const canDangerYard40 = fortyCount > 0 && fortyCargoType !== "NON_STANDARD";
  const showDangerYardSection = canDangerYard20 || canDangerYard40;

  const smoothScrollBy = (distance, duration = 650) => {
    const start = window.scrollY;
    const startTime = performance.now();

    const easeInOutCubic = (t) =>
      t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

    const step = (currentTime) => {
      const elapsed = currentTime - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const ease = easeInOutCubic(progress);

      window.scrollTo(0, start + distance * ease);

      if (progress < 1) {
        requestAnimationFrame(step);
      }
    };

    requestAnimationFrame(step);
  };

  const handleToggle = () => {
    setAdvOpen((prev) => {
      const willOpen = !prev;
      if (willOpen) {
        requestAnimationFrame(() => {
          smoothScrollBy(200, 650);
        });
      }
      return willOpen;
    });
  };

  return (
    <>
      <button
        className={`flex items-center justify-between w-full bg-[#111827] border border-white/[0.07] rounded-2xl px-[18px] py-3.5 cursor-pointer text-sm font-semibold text-[#8892a4] transition-all mb-0 hover:border-white/[0.12] hover:text-[#f0f2f8] ${advOpen ? 'rounded-b-none border-b-transparent text-[#f0f2f8]' : ''
          }`}
        onClick={handleToggle}>
        <span className="flex items-center gap-2">
          <OptionsIcon />
          خدمات اضافية
          {hasAdvanced && <span className="w-[7px] h-[7px] rounded-full bg-[#f0b429] inline-block mr-0.5" />}
        </span>
        <span className={`text-lg transition-transform duration-500 ${advOpen ? 'rotate-180' : ''}`}>⌄</span>
      </button>

      <div
        className={`overflow-hidden transition-all duration-700 ease-in-out ${
          advOpen
            ? 'max-h-[1600px] opacity-100 mb-4'
            : 'max-h-0 opacity-0 mb-0 pointer-events-none'
        }`}
      >
        <div className="bg-[#111827] border border-white/[0.07] border-t-0 rounded-b-2xl p-5">

          {/* ── Group 3: Yard services ── */}
          <div className="mb-4">
            <div className="flex items-center gap-2 text-[10px] font-bold tracking-widest uppercase text-[#4a5568] mb-2">
              <span className="w-0.5 h-3.5 bg-[#f0b429] rounded-sm" />
              خدمات الساحة
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">

              {/* SERVICES_LIST mapping */}
              {SERVICES_LIST.map(svc => {
                const on = !!services[svc.id];
                const qty = serviceQuantities[svc.id] !== undefined ? serviceQuantities[svc.id] : totalConts;
                let rateToShow;
                if (svc.id === 'yard') {
                  const shiftCfg = STORAGE_CONFIG.SERVICES.SHIFTING.YARD_TO_YARD;
                  if (totalConts > 0) {
                    rateToShow = (
                      (shiftCfg.rate20 * twentyCount * nsMultiplier20 + shiftCfg.rate40 * fortyCount * nsMultiplier40) / totalConts
                    );
                  } else {
                    rateToShow = shiftCfg.rate40 * nsMultiplier40;
                  }
                  if (isHolidayRelease) rateToShow *= 1.5;
                } else {
                  rateToShow = svc.rate * nsMultiplier;
                }
                return (
                  <div key={svc.id} className="flex gap-1.5 items-stretch">
                    <CheckLabel checked={on} onChange={() => toggleService(svc.id)}>
                      <span className="text-[13px] text-[#f0f2f8] flex-1 font-medium">{svc.name}</span>
                      <span className="text-[11px] text-slate-300 font-bold">
                        ${rateToShow.toFixed(1)}
                      </span>
                    </CheckLabel>
                    {on && (
                      <QtyCounter storeKey={svc.id} defaultQty={totalConts} serviceQuantities={serviceQuantities} setServiceQuantities={setServiceQuantities} />
                    )}
                  </div>
                );
              })}

              {/* ── Emergency yard, per-size ── */}
              {showDangerYardSection && (
                <>
                  {canDangerYard20 && (
                    <div className="flex gap-1.5 items-stretch">
                      <CheckLabel
                        checked={hasDangerYard20}
                        onChange={() => setHasDangerYard20(!hasDangerYard20)}
                      >
                        <span className="text-[13px] text-[#f0f2f8] flex-1 font-medium flex items-center justify-between">
                          <span>ساحة الطوارئ</span>
                          <span className="text-[10px] text-amber-400 font-bold bg-amber-400/10 px-1.5 py-0.5 rounded">٢٠ قدم</span>
                        </span>
                      </CheckLabel>
                      {hasDangerYard20 && (
                        <QtyCounter storeKey="dangeryard20" defaultQty={twentyCount} serviceQuantities={serviceQuantities} setServiceQuantities={setServiceQuantities} />
                      )}
                    </div>
                  )}

                  {canDangerYard40 && (
                    <div className="flex gap-1.5 items-stretch">
                      <CheckLabel
                        checked={hasDangerYard40}
                        onChange={() => setHasDangerYard40(!hasDangerYard40)}
                      >
                        <span className="text-[13px] text-[#f0f2f8] flex-1 font-medium flex items-center justify-between">
                          <span>ساحة الطوارئ</span>
                          <span className="text-[10px] text-amber-400 font-bold bg-amber-400/10 px-1.5 py-0.5 rounded">٤٠ قدم</span>
                        </span>
                      </CheckLabel>
                      {hasDangerYard40 && (
                        <QtyCounter storeKey="dangeryard40" defaultQty={fortyCount} serviceQuantities={serviceQuantities} setServiceQuantities={setServiceQuantities} />
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Matching divider */}
          <div className="h-px bg-white/[0.05] my-4" />

          {/* ── Group 1: Included-cargo services ── */}
          <div className="mb-4">
            <div className="flex items-center gap-2 text-[10px] font-bold tracking-widest uppercase text-[#4a5568] mb-2">
              <span className="w-0.5 h-3.5 bg-[#f0b429] rounded-sm" />
              خدمات المشمول
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {/* Included-cargo stripping */}
              <div className="flex gap-1.5 items-stretch">
                <CheckLabel checked={hasCargoStripping} onChange={() => setHasCargoStripping(!hasCargoStripping)}>
                  <span className="text-[13px] text-[#f0f2f8] flex-1 font-medium">تفريغ مشمول</span>
                </CheckLabel>
                {hasCargoStripping && (
                  <QtyCounter storeKey="stripping" defaultQty={totalConts} serviceQuantities={serviceQuantities} setServiceQuantities={setServiceQuantities} />
                )}
              </div>

              {/* Included-cargo storage fees */}
              <div className="flex gap-1.5 items-stretch">
                <CheckLabel checked={hasCargoStorage} onChange={() => setHasCargoStorage(!hasCargoStorage)}>
                  <span className="text-[12px] text-[#f0f2f8] flex-1 font-medium truncate">أرضيات المشمول (تفريغ بالساحة)</span>
                </CheckLabel>
                {hasCargoStorage && (
                  <QtyCounter storeKey="cargostorage" defaultQty={totalConts} serviceQuantities={serviceQuantities} setServiceQuantities={setServiceQuantities} />
                )}
              </div>

              {/* Included-cargo exit date */}
              {hasCargoStorage && (
                <div className="mt-1 p-4 bg-blue-500/5 rounded-xl border border-blue-500/15 md:col-span-2">
                  <label className="block mb-2 text-sm font-semibold text-[#f0f2f8]">تاريخ خروج المشمول من الحاوية</label>
                  <ArabicDatePicker
                    selected={cargoExitDate}
                    onChange={(date) => setCargoExitDate(date)}
                    placeholderText="اختر تاريخ خروج المشمول"
                    minDate={arrDate}
                    maxDate={relDate}
                  />
                  <div className="text-xs text-[#4a5568] mt-2">
                    💡 يتم حساب أرضيات المشمول من هذا التاريخ حتى تاريخ الصرف بفترة سماح يوم واحد
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* ── Group 2: Release type ── */}
          <div className="h-px bg-white/[0.05] my-4" />
          <div>
            <div className="flex items-center gap-2 text-[10px] font-bold tracking-widest uppercase text-[#4a5568] mb-2">
              <span className="w-0.5 h-3.5 bg-[#f0b429] rounded-sm" />
              نوع الصرف
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {/* Holiday release */}
              <div className="flex gap-1.5 items-stretch">
                <CheckLabel checked={isHolidayRelease} onChange={() => setIsHolidayRelease(!isHolidayRelease)}>
                  <span className="text-[13px] text-[#f0f2f8] flex-1 font-medium">
                    صرف يوم عطلة
                    <span className="text-[10px] block text-[#4a5568] mt-0.5">رسوم إضافية ٥٠٪ على الخدمات</span>
                  </span>
                </CheckLabel>
                {isHolidayRelease && (
                  <QtyCounter storeKey="holiday" defaultQty={totalConts} serviceQuantities={serviceQuantities} setServiceQuantities={setServiceQuantities} />
                )}
              </div>

              {/* Release to external storage */}
              <div className="flex gap-1.5 items-stretch">
                <CheckLabel checked={isExternalStorage} onChange={() => setIsExternalStorage(!isExternalStorage)}>
                  <span className="text-[13px] text-[#f0f2f8] flex-1 font-medium">
                    صرف للتخزين الخارجي
                    <span className="text-[10px] block text-[#4a5568] mt-0.5">يلغي فترة السماح</span>
                  </span>
                </CheckLabel>
              </div>

              {/* Storage in the shared LCL warehouse */}
              <div className="flex gap-1.5 items-stretch md:col-span-2">
                <CheckLabel checked={isLCLStorage} onChange={() => setIsLCLStorage(!isLCLStorage)}>
                  <span className="text-[13px] text-[#f0f2f8] flex-1 font-medium">
                    مخزن مشترك (LCL)
                    <span className="text-[10px] block text-[#4a5568] mt-0.5">سماح 3 أيام + تفريغ بنصف السعر + نقل</span>
                  </span>
                </CheckLabel>
              </div>
            </div>
          </div>

        </div>
      </div>
    </>
  );
}
