'use client';

import { useState, useEffect, useCallback } from 'react';
import { format } from 'date-fns';
import { STORAGE_CONFIG, SERVICES_LIST } from '@/lib/storageConstants';
import { calculateDaysBetweenDates, calculateMultiContainerInvoice, calculateStorageFee } from '@/lib/storageCalculator';
import { useCalculatorStore } from '@/store/useCalculatorStore';

function formatNumber(n, dec = 2) {
  return Number(n).toLocaleString('ar-EG', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

// Calculate days between two dates
function calculateLiveDays(arrDate, relDate) {
  if (!arrDate || !relDate) return null;
  return calculateDaysBetweenDates(arrDate, relDate) || null;
}

// Calculate ns multiplier for a given size
function calculateNsMultiplier(cargoType, nonStdType, sizeCfg) {
  if (cargoType === "NON_STANDARD") {
    return sizeCfg?.NON_STANDARD?.[nonStdType]?.RATE_MULTIPLIER || 1;
  }
  return 1;
}

// Save invoice in the background without blocking the UI
async function trackInvoiceInBackground(payload, retries = 2) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const trackRes = await fetch('/api/calculator/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify(payload),
      });

      if (trackRes.status === 401) {
        window.location.href = '/login';
        return;
      }

      if (trackRes.ok) {
        return;
      }

      if (trackRes.status < 500 || attempt === retries) {
        const trackError = await trackRes.json().catch(() => ({}));
        console.error('Failed to save invoice:', trackError.error || trackRes.statusText);
        return;
      }
    } catch (trackError) {
      if (attempt === retries) {
        console.error('Failed to save invoice:', trackError);
        return;
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
  }
}

export function useStorageCalculator(adminExchangeRate) {
  // ── Primary state ──
  const [arrDate, setArrDate] = useState(null);
  const [relDate, setRelDate] = useState(new Date());
  const [billingType, setBillingTypeState] = useState("INITIAL");
  const [firstInvoiceDate, setFirstInvoiceDateState] = useState(null);
  const [twentyCount, setTwentyCount] = useState(0);
  const [fortyCount, setFortyCount] = useState(0);

  // ── Per-size cargo type ──
  const [twentyCargoType, setTwentyCargoType] = useState("FULL");
  const [fortyCargoType, setFortyCargoType] = useState("FULL");

  // ── Per-size non-standard sub-type ──
  const [nonStdType20, setNonStdType20] = useState("LASHING");
  const [nonStdType40, setNonStdType40] = useState("LASHING");

  // ── Exchange rate ──
  const [isEditingRate, setIsEditingRate] = useState(false);
  const [isRateOverridden, setIsRateOverridden] = useState(false);
  const [customRate, setCustomRate] = useState(String(adminExchangeRate));
  const exchangeRate = isRateOverridden ? (Number(customRate) || adminExchangeRate) : adminExchangeRate;

  // ── Init state ──
  const [isInitializing, setIsInitializing] = useState(false);
  const [initError, setInitError] = useState('');

  // ── Attempts (Temporarily suspended) ──
  const [remainingAttempts, setRemainingAttempts] = useState(null);
  const [attemptsLoading, setAttemptsLoading] = useState(false);

  // ── Advanced / secondary state ──
  const [advOpen, setAdvOpen] = useState(false);
  const [, setPrevDays] = useState(0);

  // ── New Appended Features ──
  const [isHolidayRelease, setIsHolidayRelease] = useState(false);
  const [hasCargoStripping, setHasCargoStripping] = useState(false);

  // ── Per-size danger yard ──
  const [hasDangerYard20, setHasDangerYard20] = useState(false);
  const [hasDangerYard40, setHasDangerYard40] = useState(false);

  const [hasCargoStorage, setHasCargoStorage] = useState(false);
  const [cargoExitDate, setCargoExitDate] = useState(null);
  const [isExternalStorage, setIsExternalStorage] = useState(false);
  const [isLCLStorage, setIsLCLStorage] = useState(false);

  const [services, setServices] = useState({});
  const [serviceQuantities, setServiceQuantities] = useState({});

  // ── Result from Store ──
  const result = useCalculatorStore((state) => state.result);
  const setResult = useCalculatorStore((state) => state.setResult);
  const clearResult = useCalculatorStore((state) => state.clearResult);
  const [error, setError] = useState("");

  // ── Dirty flag: true = form changed since last calculation ──
  const [isFormDirty, setIsFormDirty] = useState(true);

  // Derived state
  const days = calculateLiveDays(arrDate, relDate);
  const renewalPrevDays = calculateLiveDays(arrDate, firstInvoiceDate) || 0;
  const effectivePrevDays = billingType === "RENEWAL" ? renewalPrevDays : 0;

  const setFirstInvoiceDate = useCallback((date) => {
    if (!date) {
      setFirstInvoiceDateState(null);
      return;
    }

    const first = new Date(date);
    first.setHours(0, 0, 0, 0);

    if (arrDate) {
      const arrival = new Date(arrDate);
      arrival.setHours(0, 0, 0, 0);
      if (first < arrival) return;
    }

    if (relDate) {
      const release = new Date(relDate);
      release.setHours(0, 0, 0, 0);
      if (first > release) return;
    }

    setFirstInvoiceDateState(date);
  }, [arrDate, relDate]);

  const setBillingType = useCallback((nextBillingType) => {
    setBillingTypeState(nextBillingType);
    setPrevDays(0);
    if (nextBillingType !== "RENEWAL") {
      setFirstInvoiceDateState(null);
    }
  }, []);

  // Per-size multipliers (using respective size config)
  const nsMultiplier20 = calculateNsMultiplier(
    twentyCargoType, nonStdType20, STORAGE_CONFIG.IMPORT.TWENTY_FT
  );
  const nsMultiplier40 = calculateNsMultiplier(
    fortyCargoType, nonStdType40, STORAGE_CONFIG.IMPORT.FORTY_FT
  );

  // For backward compat in AdvancedOptions — use 20ft as primary for shared services display
  const nsMultiplier = nsMultiplier20;

  const hasAdvanced =
    billingType === "RENEWAL" ||
    twentyCargoType !== "FULL" ||
    fortyCargoType !== "FULL" ||
    hasCargoStripping ||
    hasCargoStorage ||
    hasDangerYard20 ||
    hasDangerYard40 ||
    isHolidayRelease ||
    isExternalStorage ||
    isLCLStorage ||
    Object.values(services).some(Boolean);

  // Initialize attempts (Temporarily suspended)
  const initializeAttempts = useCallback(async () => {
    /*
    setIsInitializing(true);
    setInitError('');
    try {
      const res = await fetch('/api/calculator/init');
      const data = await res.json();
      if (data.success) {
        setRemainingAttempts(data.remainingAttempts);
      } else {
        setInitError(data.error || 'فشل في تحميل البيانات');
      }
    } catch (err) {
      setInitError('حدث خطأ في الاتصال بالخادم');
    } finally {
      setIsInitializing(false);
    }
    */
  }, []);

  /*
  useEffect(() => {
    initializeAttempts();
  }, [initializeAttempts]);
  */

  // Service toggle
  function toggleService(id) {
    setServices(prev => {
      const isNowOn = !prev[id];
      if (!isNowOn) {
        setServiceQuantities(p => { const newQ = { ...p }; delete newQ[id]; return newQ; });
      }
      return { ...prev, [id]: isNowOn };
    });
  }

  // Reset form
  function resetForm() {
    clearResult();
    setArrDate(null);
    setRelDate(new Date());
    setFirstInvoiceDateState(null);
    setTwentyCount(0);
    setFortyCount(0);
    setTwentyCargoType("FULL");
    setFortyCargoType("FULL");
    setNonStdType20("LASHING");
    setNonStdType40("LASHING");
    setPrevDays(0);
    setCargoExitDate(null);
    setIsLCLStorage(false);
    setHasCargoStripping(false);
    setHasCargoStorage(false);
    setIsExternalStorage(false);
    setIsHolidayRelease(false);
    setHasDangerYard20(false);
    setHasDangerYard40(false);
    setServices({});
    setServiceQuantities({});
  }

  // Calculate invoice
  const calculate = useCallback(async () => {
    setError("");
    setResult(null);

    if (!arrDate || !relDate) {
      setError("الرجاء إدخال تاريخ الوصول والصرف.");
      return;
    }

    if (twentyCount <= 0 && fortyCount <= 0) {
      setError("الرجاء إدخال عدد الحاويات (20 أو 40 قدم).");
      return;
    }

    if (billingType === "RENEWAL" && !firstInvoiceDate) {
      setError("الرجاء تحديد تاريخ سداد الفاتورة الأولى.");
      return;
    }

    // Validate the included-cargo exit date
    if (hasCargoStorage && !cargoExitDate) {
      setError("الرجاء تحديد تاريخ خروج المشمول من الحاوية.");
      return;
    }

    // Never calculate without a valid exchange rate — a missing or
    // corrupt rate silently produced a 0 EGP total before this guard.
    if (!(typeof exchangeRate === "number" && Number.isFinite(exchangeRate) && exchangeRate > 0)) {
      setError("سعر الصرف غير متاح حاليًا — لا يمكن إتمام الحساب. يرجى المحاولة بعد قليل أو التواصل مع الإدارة.");
      return;
    }

    // Use one attempt and track calculation (Attempts API call is temporarily suspended)
    /*
    setAttemptsLoading(true);
    try {
      const attemptRes = await fetch('/api/attempts/use', { method: 'POST' });
      const attemptData = await attemptRes.json();
      if (!attemptRes.ok || !attemptData.success) {
        setError(attemptData.error || 'لا توجد محاولات كافية. يرجى الاتصال بالإدارة.');
        setAttemptsLoading(false);
        return;
      }
      setRemainingAttempts(attemptData.remainingAttempts);
    } catch (err) {
      setError('حدث خطأ في الاتصال بالخادم أثناء التحقق من المحاولات.');
      setAttemptsLoading(false);
      return;
    }
    setAttemptsLoading(false);
    */

    const maxDays = days || 0;
    if (billingType === "RENEWAL" && effectivePrevDays > maxDays) {
      setError(`الأيام المسددة سابقاً (${effectivePrevDays} يوم) لا يمكن أن تتجاوز إجمالي مدة التخزين (${maxDays} يوم).`);
      return;
    }

    try {
      const arrStr = format(arrDate, 'yyyy-MM-dd');
      const relStr = format(relDate, 'yyyy-MM-dd');

      const daysCalc = maxDays;

      // Calculate included-cargo storage days
      let cargoDays = 0;
      if (hasCargoStorage && cargoExitDate) {
        cargoDays = calculateDaysBetweenDates(cargoExitDate, relDate);
      }

      const containerGroups = [];
      const totalConts = twentyCount + fortyCount;

      // Extract quantities for special services
      const strippedQty = serviceQuantities['stripping'] !== undefined ? Number(serviceQuantities['stripping']) : totalConts;
      const holidayQty = serviceQuantities['holiday'] !== undefined ? Number(serviceQuantities['holiday']) : totalConts;
      const cargoStorageQty = serviceQuantities['cargostorage'] !== undefined ? Number(serviceQuantities['cargostorage']) : totalConts;

      // Distribute stripping qty (prioritize 40ft, then 20ft)
      let remStripped = strippedQty;
      const stripping40 = fortyCount > 0 ? Math.min(remStripped, fortyCount) : 0;
      remStripped -= stripping40;
      const stripping20 = twentyCount > 0 ? Math.min(remStripped, twentyCount) + Math.max(0, remStripped - twentyCount) : remStripped;

      // Distribute cargo storage qty
      let remCargoStorage = cargoStorageQty;
      const cargoStorage40 = fortyCount > 0 ? Math.min(remCargoStorage, fortyCount) : 0;
      remCargoStorage -= cargoStorage40;
      const cargoStorage20 = twentyCount > 0 ? Math.min(remCargoStorage, twentyCount) + Math.max(0, remCargoStorage - twentyCount) : remCargoStorage;

      // ── 20-foot container group ──
      if (twentyCount > 0) {
        const baseConfig = STORAGE_CONFIG.IMPORT.TWENTY_FT;
        let surchargeConfig = null;
        let rateMultiplier = 1;
        const isReefer20 = twentyCargoType === "REEFER" || twentyCargoType === "REEFER_DANGEROUS";
        const isDangerous20 = twentyCargoType === "DANGEROUS" || twentyCargoType === "REEFER_DANGEROUS";

        if (isReefer20) {
          surchargeConfig = baseConfig.REEFER;
        } else if (twentyCargoType === "NON_STANDARD") {
          rateMultiplier = baseConfig.NON_STANDARD[nonStdType20]?.RATE_MULTIPLIER || 1;
        }

        containerGroups.push({
          sizeLabel: "٢٠ قدم",
          count: twentyCount,
          config: { ...baseConfig.FULL, CARGO_SERVICE_FEE: baseConfig.CARGO_SERVICE_FEE * nsMultiplier20 },
          dangerousConfig: { ...baseConfig.DANGEROUS, CARGO_SERVICE_FEE: baseConfig.CARGO_SERVICE_FEE * nsMultiplier20 },
          surchargeConfig,
          surchargeMultiplier: isReefer20 && isDangerous20 ? 1.5 : 1,
          rateMultiplier,
          isDangerous: isDangerous20,
          hasCargoService: hasCargoStripping && stripping20 > 0,
          cargoServiceCount: stripping20,
          hasCargoStorage: hasCargoStorage && cargoStorage20 > 0,
          cargoStorageCount: cargoStorage20
        });
      }

      // ── 40-foot container group ──
      if (fortyCount > 0) {
        const baseConfig = STORAGE_CONFIG.IMPORT.FORTY_FT;
        let surchargeConfig = null;
        let rateMultiplier = 1;
        const isReefer40 = fortyCargoType === "REEFER" || fortyCargoType === "REEFER_DANGEROUS";
        const isDangerous40 = fortyCargoType === "DANGEROUS" || fortyCargoType === "REEFER_DANGEROUS";

        if (isReefer40) {
          surchargeConfig = baseConfig.REEFER;
        } else if (fortyCargoType === "NON_STANDARD") {
          rateMultiplier = baseConfig.NON_STANDARD[nonStdType40]?.RATE_MULTIPLIER || 1;
        }

        containerGroups.push({
          sizeLabel: "٤٠ قدم",
          count: fortyCount,
          config: { ...baseConfig.FULL, CARGO_SERVICE_FEE: baseConfig.CARGO_SERVICE_FEE * nsMultiplier40 },
          dangerousConfig: { ...baseConfig.DANGEROUS, CARGO_SERVICE_FEE: baseConfig.CARGO_SERVICE_FEE * nsMultiplier40 },
          surchargeConfig,
          surchargeMultiplier: isReefer40 && isDangerous40 ? 1.5 : 1,
          rateMultiplier,
          isDangerous: isDangerous40,
          hasCargoService: hasCargoStripping && stripping40 > 0,
          cargoServiceCount: stripping40,
          hasCargoStorage: hasCargoStorage && cargoStorage40 > 0,
          cargoStorageCount: cargoStorage40
        });
      }

      // Build selected services list
      const selectedServices = SERVICES_LIST.filter(s => services[s.id]).map(s => {
        let finalRate = s.rate * nsMultiplier20; // use 20ft multiplier as baseline for shared services

        if (s.id === 'yard') {
          const shiftCfg = STORAGE_CONFIG.SERVICES.SHIFTING.YARD_TO_YARD;
          const totalC = twentyCount + fortyCount;
          if (totalC > 0) {
            finalRate = (
              (shiftCfg.rate20 * twentyCount * nsMultiplier20 + shiftCfg.rate40 * fortyCount * nsMultiplier40) / totalC
            );
          } else {
            finalRate = shiftCfg.rate40 * nsMultiplier40;
          }
          if (isHolidayRelease) finalRate *= 1.5;
        }

        return {
          ...s,
          rate: finalRate,
          quantity: serviceQuantities[s.id] !== undefined && serviceQuantities[s.id] !== ""
            ? Number(serviceQuantities[s.id])
            : totalConts
        };
      });

      // Add holiday release service if enabled
      if (isHolidayRelease) {
        selectedServices.push({
          name: "صرف يوم العطلة",
          rate: 10,
          quantity: holidayQty
        });
      }

      // ── Per-size danger yard calculation ──
      let dangerYardUSD = 0;
      let dangerYardBreakdown = [];

      const hasDangerYardAny = hasDangerYard20 || hasDangerYard40;

      if (hasDangerYardAny) {
        const dyConfig = STORAGE_CONFIG.SERVICES.DANGER_YARD;
        const dyRes = calculateStorageFee(daysCalc, dyConfig, {});

        const dangerYardQty20 = serviceQuantities['dangeryard20'] !== undefined
          ? Number(serviceQuantities['dangeryard20'])
          : (hasDangerYard20 ? twentyCount : 0);

        const dangerYardQty40 = serviceQuantities['dangeryard40'] !== undefined
          ? Number(serviceQuantities['dangeryard40'])
          : (hasDangerYard40 ? fortyCount : 0);

        const totalDangerQty = dangerYardQty20 + dangerYardQty40;

        dangerYardUSD = dyRes.storageFeeUSD * totalDangerQty;
        dangerYardBreakdown = dyRes.breakdown;
      }

      const invoice = calculateMultiContainerInvoice(
        arrStr, relStr, containerGroups, STORAGE_CONFIG.GLOBAL,
        {
          exchangeRate,
          billingType,
          previousDays: effectivePrevDays,
          isExternalStorage,
          isLCLStorage,
          additionalServices: selectedServices,
          isDangerous:
            twentyCargoType === "DANGEROUS" ||
            twentyCargoType === "REEFER_DANGEROUS" ||
            fortyCargoType === "DANGEROUS" ||
            fortyCargoType === "REEFER_DANGEROUS",
          isHolidayRelease,
          cargoStorageDays: cargoDays
        }
      );

      // Override cargo stripping cost if holiday release (+50%)
      if (isHolidayRelease && hasCargoStripping) {
        invoice.usd.cargoServiceFee = invoice.usd.cargoServiceFee * 1.5;
        invoice.usd.subtotal =
          (invoice.usd.storageFee || 0) +
          (invoice.usd.surchargeFee || 0) +
          (invoice.usd.cargoStorageFee || 0) +
          (invoice.usd.fixedFees || 0) +
          (invoice.usd.additionalServices || 0) +
          (invoice.usd.cargoServiceFee || 0);

        const newEgpSubtotal = invoice.usd.subtotal * exchangeRate;
        const vatRate = STORAGE_CONFIG.GLOBAL.VAT_RATE || 0.14;
        const martyrStamp = STORAGE_CONFIG.GLOBAL.MARTYR_STAMP_FEE || 5;
        const vatAmount = newEgpSubtotal * vatRate;

        invoice.egp.subtotal = newEgpSubtotal;
        invoice.egp.vatAmount = vatAmount;
        invoice.egp.total = Math.ceil(newEgpSubtotal + vatAmount + martyrStamp);
      }

      // Merge danger yard cost into final invoice
      if (hasDangerYardAny && dangerYardUSD > 0) {
        invoice.usd.dangerYardFee = dangerYardUSD;
        invoice.usd.subtotal += dangerYardUSD;
        if (dangerYardBreakdown.length) {
          invoice.details.dangerYardBreakdown = dangerYardBreakdown;
        }
        const newEgpSubtotal2 = invoice.usd.subtotal * exchangeRate;
        const vatRate2 = STORAGE_CONFIG.GLOBAL.VAT_RATE || 0.14;
        const martyrStamp2 = STORAGE_CONFIG.GLOBAL.MARTYR_STAMP_FEE || 5;
        const vatAmount2 = newEgpSubtotal2 * vatRate2;
        invoice.egp.subtotal = newEgpSubtotal2;
        invoice.egp.vatAmount = vatAmount2;
        invoice.egp.total = Math.ceil(newEgpSubtotal2 + vatAmount2 + martyrStamp2);
      }

      setResult(invoice);
      setIsFormDirty(false);

      const invoiceInputs = {
        arrivalDate: arrStr,
        releaseDate: relStr,
        billingType,
        firstInvoiceDate: firstInvoiceDate ? format(firstInvoiceDate, 'yyyy-MM-dd') : null,
        days: daysCalc,
        previousDays: effectivePrevDays,
        containers: {
          twentyFoot: { count: twentyCount, cargoType: twentyCargoType, nonStandardType: nonStdType20 },
          fortyFoot: { count: fortyCount, cargoType: fortyCargoType, nonStandardType: nonStdType40 },
        },
        exchangeRate,
        options: {
          isHolidayRelease,
          hasCargoStripping,
          hasCargoStorage,
          cargoExitDate: cargoExitDate ? format(cargoExitDate, 'yyyy-MM-dd') : null,
          isExternalStorage,
          isLCLStorage,
          hasDangerYard20,
          hasDangerYard40,
          services,
          serviceQuantities,
        },
      };

      void trackInvoiceInBackground({ inputs: invoiceInputs, result: invoice });
    } catch (err) {
      setError(err.message);
    }
  }, [
    arrDate, relDate, billingType, firstInvoiceDate, twentyCount, fortyCount,
    twentyCargoType, fortyCargoType, nonStdType20, nonStdType40,
    hasCargoStripping, hasCargoStorage, isExternalStorage, isLCLStorage,
    isHolidayRelease, hasDangerYard20, hasDangerYard40,
    services, serviceQuantities,
    exchangeRate, days, effectivePrevDays, nsMultiplier20, nsMultiplier40, cargoExitDate,
    setResult
  ]);

  // Reset dirty flag when any form input changes
  useEffect(() => {
    setIsFormDirty(true);
  }, [
    arrDate, relDate, billingType, firstInvoiceDate, twentyCount, fortyCount,
    twentyCargoType, fortyCargoType, nonStdType20, nonStdType40,
    hasCargoStripping, hasCargoStorage, isExternalStorage, isLCLStorage,
    isHolidayRelease, hasDangerYard20, hasDangerYard40,
    services, serviceQuantities,
    exchangeRate, cargoExitDate
  ]);

  // Auto effects
  useEffect(() => {
    if (hasCargoStorage && !hasCargoStripping) {
      setHasCargoStripping(true);
    }
  }, [hasCargoStorage, hasCargoStripping]);

  useEffect(() => {
    if (isLCLStorage) {
      setHasCargoStripping(true);
    }
  }, [isLCLStorage]);

  // Reset danger yard if cargo type changes away from a compatible type
  useEffect(() => {
    if (twentyCargoType === "NON_STANDARD") setHasDangerYard20(false);
  }, [twentyCargoType]);

  useEffect(() => {
    if (fortyCargoType === "NON_STANDARD") setHasDangerYard40(false);
  }, [fortyCargoType]);

  return {
    // Primary
    arrDate, setArrDate,
    relDate, setRelDate,
    billingType, setBillingType,
    firstInvoiceDate, setFirstInvoiceDate,
    twentyCount, setTwentyCount,
    fortyCount, setFortyCount,

    // Per-size cargo type
    twentyCargoType, setTwentyCargoType,
    fortyCargoType, setFortyCargoType,

    // Per-size non-standard type
    nonStdType20, setNonStdType20,
    nonStdType40, setNonStdType40,

    // Exchange rate
    isEditingRate, setIsEditingRate,
    isRateOverridden, setIsRateOverridden,
    customRate, setCustomRate,
    exchangeRate,

    // Init
    isInitializing,
    initError,
    initializeAttempts,

    // Attempts
    remainingAttempts,
    attemptsLoading,

    // Advanced
    advOpen, setAdvOpen,
    prevDays: effectivePrevDays, setPrevDays,

    // Features
    isHolidayRelease, setIsHolidayRelease,
    hasCargoStripping, setHasCargoStripping,
    hasDangerYard20, setHasDangerYard20,
    hasDangerYard40, setHasDangerYard40,
    hasCargoStorage, setHasCargoStorage,
    cargoExitDate, setCargoExitDate,
    isExternalStorage, setIsExternalStorage,
    isLCLStorage, setIsLCLStorage,
    services, setServices,
    serviceQuantities, setServiceQuantities,

    // Result
    result, setResult,
    error, setError,

    // Derived
    days,
    nsMultiplier20, nsMultiplier40,
    nsMultiplier, // backward compat alias for shared services display
    hasAdvanced,
    isFormDirty,

    // Methods
    calculate,
    toggleService,
    resetForm,
    formatNumber
  };
}
