"use client";

import React, { useState, useEffect, useMemo } from "react";
import {
  X,
  Calendar,
  Clock,
  ChevronDown,
  Sparkles,
  Copy,
  Check,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  School,
  Globe,
  CreditCard,
  Loader2,
  CheckCircle2,
  Lock,
  Layers,
  Link as LinkIcon,
  Pencil,
  ShieldCheck,
} from "lucide-react";
import confetti from "canvas-confetti";
import { useAuth, getAuthToken } from "../../context/AuthContext";
import { useProfile } from "../../context/ProfileContext";
import { useLanguage } from "../../context/LanguageContext";
import { API_BASE, getApiBase } from "../../config";
import { detectDefaultCurrency, SupportedCurrency } from "../../utils/currency";
import { getEffectiveTimezone } from "../../utils/countries";
import { maskIban } from "./PayoutSetupModal";

export interface CreateClassModalProps {
  isOpen: boolean;
  onClose: () => void;
  onClassCreated?: (createdClass: any) => void;
  onSuccess?: (createdClass: any) => void;
  onOpenIbanSettings?: () => void;
  onOpenPayoutModal?: () => void;
  payoutRefreshKey?: number;
  initialDateTime?: string | null;
}

const AML_LIMITS: Record<
  "TRY" | "USD" | "EUR",
  {
    perSessionMax: number;
    monthlyMax: number;
    symbol: string;
  }
> = {
  TRY: {
    perSessionMax: 7500,
    monthlyMax: 30000,
    symbol: "TL",
  },
  USD: {
    perSessionMax: 250,
    monthlyMax: 1000,
    symbol: "USD",
  },
  EUR: {
    perSessionMax: 250,
    monthlyMax: 1000,
    symbol: "EUR",
  },
};

const WEEKDAY_OPTIONS = [
  { value: 1, key: "weekday_mon", label: "Pazartesi" },
  { value: 2, key: "weekday_tue", label: "Salı" },
  { value: 3, key: "weekday_wed", label: "Çarşamba" },
  { value: 4, key: "weekday_thu", label: "Perşembe" },
  { value: 5, key: "weekday_fri", label: "Cuma" },
  { value: 6, key: "weekday_sat", label: "Cumartesi" },
  { value: 0, key: "weekday_sun", label: "Pazar" },
];

export default function CreateClassModal({
  isOpen,
  onClose,
  onClassCreated,
  onSuccess,
  onOpenIbanSettings,
  onOpenPayoutModal,
  payoutRefreshKey = 0,
  initialDateTime = null,
}: CreateClassModalProps) {
  const { user } = useAuth();
  const { userProfile } = useProfile();
  const { t, language } = useLanguage();

  const toLocalIsoDate = (dt: Date) => {
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, "0");
    const day = String(dt.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  };

  // Varsayılan tarih: Yarın saat 18:00
  const getTomorrowDate = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return toLocalIsoDate(d);
  };

  // Form Değerleri
  const [className, setClassName] = useState("");
  const [scheduleType, setScheduleType] = useState<"one_time" | "recurring">("one_time");
  const [startDate, setStartDate] = useState(getTomorrowDate());
  const [startTime, setStartTime] = useState("18:00");
  const [recurringDay, setRecurringDay] = useState<number>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.getDay();
  });
  const [recurringWeeks, setRecurringWeeks] = useState<number>(4);
  const [durationMinutes, setDurationMinutes] = useState<number>(60);

  // Katılım Modeli (Ücretsiz vs Ücretli VocaShip Canlı Sınıf Ödeme Modeli)
  const [isPaid, setIsPaid] = useState<boolean>(false);
  const [billingModel, setBillingModel] = useState<"per_session" | "monthly">("per_session");
  const [currency, setCurrency] = useState<SupportedCurrency>(() => detectDefaultCurrency());
  const [price, setPrice] = useState<number>(() =>
    detectDefaultCurrency() === "TRY" ? 250 : 15
  );
  const [monthlyPrice, setMonthlyPrice] = useState<number>(() =>
    detectDefaultCurrency() === "TRY" ? 800 : 50
  );

  // Ders Açıklaması & Hedef Kitle
  const [description, setDescription] = useState("");
  const [targetAudience, setTargetAudience] = useState("");

  // Adım Adım Sihirbaz Durumu (1: Sınıf & Ücret, 2: Eğitmen IBAN Bilgileri Sayfası — yalnızca ücretli derste)
  const [wizardStep, setWizardStep] = useState<1 | 2>(1);

  // Eğitmen IBAN Profili & Adım 2 Form Durumları (Otomatik popup/geçiş yok)
  const [hasIban, setHasIban] = useState<boolean | null>(null);
  const [maskedIban, setMaskedIban] = useState<string | null>(null);
  const [savedIbanProfile, setSavedIbanProfile] = useState<{
    country: "TR" | "GLOBAL";
    fullName: string;
    rawIban: string;
    maskedIban: string;
  } | null>(null);
  const [isCheckingIban, setIsCheckingIban] = useState<boolean>(false);
  const [isEditingIban, setIsEditingIban] = useState<boolean>(false);
  const [ibanCountry, setIbanCountry] = useState<"TR" | "GLOBAL">("TR");
  const [ibanFullName, setIbanFullName] = useState<string>("");
  const [ibanInput, setIbanInput] = useState<string>("");
  const [ibanTckn, setIbanTckn] = useState<string>("");
  const [isSavingIban, setIsSavingIban] = useState<boolean>(false);

  // İşlem Durumları
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createdClassData, setCreatedClassData] = useState<any | null>(null);
  const [isCopied, setIsCopied] = useState<boolean>(false);

  const formatIbanInput = (val: string) => {
    let clean = val.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!clean.startsWith("TR") && clean.length > 0) {
      clean = "TR" + clean.replace(/^TR/g, "");
    }
    if (clean.length > 26) {
      clean = clean.slice(0, 26);
    }
    return clean.match(/.{1,4}/g)?.join(" ") || clean;
  };

  // Profil ülkesine bağlı etkin saat dilimi etiketi (seçili değilse tarayıcı)
  const userTimezone = getEffectiveTimezone(userProfile?.country_code);

  const activeCurrencyLimits = AML_LIMITS[currency] || AML_LIMITS.TRY;
  const amlValidationError = (() => {
    if (!isPaid) return null;
    if (billingModel === "per_session") {
      const p = Number(price);
      if (!Number.isFinite(p) || p <= 0) {
        return t("ev_price_gt_zero", "Ücretli bilet için 0'dan büyük bir tutar girin.");
      }
      if (p > activeCurrencyLimits.perSessionMax) {
        return t("cls_cm_err_session_max", "Ders başı ücret en fazla {max} {symbol} olabilir.", {
          max: activeCurrencyLimits.perSessionMax,
          symbol: activeCurrencyLimits.symbol,
        });
      }
    }
    if (billingModel === "monthly") {
      const mp = Number(monthlyPrice);
      if (!Number.isFinite(mp) || mp <= 0) {
        return t("cls_cm_err_monthly_gt_zero", "Ücretli aylık paket için 0'dan büyük bir tutar girin.");
      }
      if (mp > activeCurrencyLimits.monthlyMax) {
        return t("cls_cm_err_monthly_max", "Aylık tek ödeme en fazla {max} {symbol} olabilir.", {
          max: activeCurrencyLimits.monthlyMax,
          symbol: activeCurrencyLimits.symbol,
        });
      }
    }
    return null;
  })();

  const dateOptions = useMemo(() => {
    const formatDateLabel = (dt: Date) => {
      const dd = String(dt.getDate()).padStart(2, "0");
      const mm = String(dt.getMonth() + 1).padStart(2, "0");
      const yyyy = dt.getFullYear();
      return `${dd}.${mm}.${yyyy}`;
    };

    const opts: Array<{ value: string; label: string }> = [];
    const seen = new Set<string>();
    const base = new Date();
    base.setHours(12, 0, 0, 0);

    for (let i = 0; i < 60; i++) {
      const dt = new Date(base.getTime());
      dt.setDate(base.getDate() + i);
      const iso = toLocalIsoDate(dt);
      seen.add(iso);
      opts.push({ value: iso, label: formatDateLabel(dt) });
    }

    if (startDate && !seen.has(startDate)) {
      const customDt = new Date(`${startDate}T12:00:00`);
      if (!isNaN(customDt.getTime())) {
        opts.unshift({ value: startDate, label: formatDateLabel(customDt) });
      }
    }

    return opts;
  }, [startDate]);

  const timeOptions = useMemo(() => {
    const opts: string[] = [];
    for (let hour = 7; hour <= 23; hour++) {
      for (const minute of [0, 15, 30, 45]) {
        opts.push(`${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`);
      }
    }
    if (startTime && !opts.includes(startTime)) {
      opts.push(startTime);
      opts.sort();
    }
    return opts;
  }, [startTime]);

  // Modal sıfırlama (veya takvimdeki boş hücreden gelen tarih/saatle ön doldurma)
  useEffect(() => {
    if (isOpen) {
      let defaultDate = getTomorrowDate();
      let defaultTime = "18:00";
      let defaultWeekday = 1;
      try {
        if (initialDateTime) {
          const pre = new Date(initialDateTime);
          if (!isNaN(pre.getTime())) {
            const y = pre.getFullYear();
            const m = String(pre.getMonth() + 1).padStart(2, "0");
            const d = String(pre.getDate()).padStart(2, "0");
            const hh = String(pre.getHours()).padStart(2, "0");
            const mm = String(pre.getMinutes()).padStart(2, "0");
            defaultDate = `${y}-${m}-${d}`;
            defaultTime = `${hh}:${mm}`;
            defaultWeekday = pre.getDay();
          }
        } else {
          defaultWeekday = new Date(`${defaultDate}T12:00:00`).getDay();
        }
      } catch {
        defaultWeekday = 1;
      }

      setClassName("");
      setScheduleType("one_time");
      setStartDate(defaultDate);
      setStartTime(defaultTime);
      setRecurringDay(defaultWeekday);
      setRecurringWeeks(4);
      setDurationMinutes(60);
      const detectedCur = detectDefaultCurrency();
      setIsPaid(false);
      setBillingModel("per_session");
      setCurrency(detectedCur);
      setPrice(detectedCur === "TRY" ? 250 : 15);
      setMonthlyPrice(detectedCur === "TRY" ? 800 : 50);
      setDescription("");
      setTargetAudience("");
      setWizardStep(1);
      setHasIban(null);
      setMaskedIban(null);
      setSavedIbanProfile(null);
      setIsEditingIban(false);
      setIbanCountry("TR");
      setIbanFullName("");
      setIbanInput("");
      setIbanTckn("");
      setIsSavingIban(false);
      setErrorMessage(null);
      setCreatedClassData(null);
      setIsCopied(false);
    }
  }, [isOpen, initialDateTime]);

  // Adım 2'ye geçildiğinde eğitmenin kayıtlı IBAN profilini sorgula (asla otomatik popup açmaz)
  const checkTeacherIban = async () => {
    const userId = String(user?.id || userProfile?.id || userProfile?.username || "00000000-0000-0000-0000-000000000001").trim();
    setIsCheckingIban(true);
    try {
      const res = await fetch(
        `${API_BASE}/api/v1/payments/payout-profile?user_id=${encodeURIComponent(userId)}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = await res.json();
        const prof = data?.profile;
        const profCountry: "TR" | "GLOBAL" =
          String(prof?.country || "TR").toUpperCase() === "GLOBAL" ? "GLOBAL" : "TR";
        const profName = String(prof?.full_name || prof?.legal_full_name || "").trim();
        const rawIban = String(prof?.iban || "").trim();
        const valid = Boolean(
          data?.has_profile && prof && (profCountry === "GLOBAL" ? profName : rawIban)
        );
        setHasIban(valid);
        if (valid) {
          const displayMasked =
            profCountry === "TR" ? maskIban(rawIban) : rawIban || "Stripe / Wise";
          setMaskedIban(displayMasked);
          setSavedIbanProfile({
            country: profCountry,
            fullName: profName,
            rawIban,
            maskedIban: displayMasked,
          });
          setIbanCountry(profCountry);
          setIbanFullName(profName);
          setIbanInput(profCountry === "TR" ? formatIbanInput(rawIban) : rawIban);
          setIsEditingIban(false);
        } else {
          setMaskedIban(null);
          setSavedIbanProfile(null);
          setIsEditingIban(true);
        }
      } else {
        setHasIban(false);
        setMaskedIban(null);
        setSavedIbanProfile(null);
        setIsEditingIban(true);
      }
    } catch {
      setHasIban(false);
      setMaskedIban(null);
      setSavedIbanProfile(null);
      setIsEditingIban(true);
    } finally {
      setIsCheckingIban(false);
    }
  };

  useEffect(() => {
    if (isOpen && isPaid && wizardStep === 2) {
      void checkTeacherIban();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isPaid, wizardStep, payoutRefreshKey]);

  if (!isOpen) return null;

  const buildScheduledDatesUtc = (): string[] => {
    const timePart = startTime || "18:00";
    if (scheduleType === "one_time") {
      try {
        return [new Date(`${startDate}T${timePart}:00`).toISOString()];
      } catch {
        return [new Date().toISOString()];
      }
    }

    const weeks = Math.max(1, Math.min(24, Number(recurringWeeks) || 4));
    const dates: string[] = [];
    try {
      const base = new Date(`${startDate}T${timePart}:00`);
      const diff = (recurringDay - base.getDay() + 7) % 7;
      base.setDate(base.getDate() + diff);
      for (let i = 0; i < weeks; i++) {
        const occ = new Date(base.getTime());
        occ.setDate(base.getDate() + i * 7);
        dates.push(occ.toISOString());
      }
    } catch {
      dates.push(new Date().toISOString());
    }
    return dates;
  };

  // Sınıfı Backend'de Oluştur (Ücretsizde Adım 1'de, Ücretlide yalnızca Adım 2 IBAN onayı sonrası çağrılır)
  const createClassOnBackend = async () => {
    setIsSubmitting(true);
    setErrorMessage(null);

    const userId = String(user?.id || userProfile?.id || userProfile?.username || "").trim();
    if (!userId) {
      setErrorMessage(
        t(
          "cls_cm_err_db_auth",
          "Sınıf kaydedilirken veritabanı yetki hatası oluştu. Lütfen oturumunuzu yenileyip tekrar deneyin."
        )
      );
      setIsSubmitting(false);
      return;
    }

    const authToken = getAuthToken();
    const apiBaseUrl = getApiBase() || process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";
    const targetUrl = `${apiBaseUrl.replace(/\/+$/, "")}/api/v1/classroom/classes`;
    const scheduledDatesUtc = buildScheduledDatesUtc();
    const resolvedBillingModel = !isPaid ? "free" : billingModel;
    const resolvedPrice =
      !isPaid || resolvedBillingModel === "monthly" ? 0.0 : Number(price);
    const resolvedMonthlyPrice =
      !isPaid || resolvedBillingModel === "per_session" ? 0.0 : Number(monthlyPrice);

    try {
      const res = await fetch(targetUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          teacher_id: userId,
          name: className.trim(),
          price: resolvedPrice,
          monthly_price: resolvedMonthlyPrice,
          currency: currency,
          schedule_type: scheduleType,
          billing_model: resolvedBillingModel,
          billing_type: resolvedBillingModel === "monthly" ? "monthly" : "one_time",
          schedule_mode: "fixed",
          scheduled_dates_utc: scheduledDatesUtc,
          duration_minutes: Number(durationMinutes),
          monthly_credits: resolvedBillingModel === "monthly" ? 4 : 0,
          visibility: "invite_only",
          description: description.trim() || null,
          target_audience: targetAudience.trim() || null,
        }),
      });

      if (res.status === 201 || res.ok) {
        const data = await res.json();
        if (typeof window !== "undefined") {
          try {
            localStorage.removeItem(`vocaship_cache_${userId}_classes`);
            localStorage.removeItem(`vocaship_cache_${userId}_timeline`);
          } catch {}
        }
        confetti({ particleCount: 60, spread: 70, origin: { y: 0.6 } });
        setCreatedClassData(data);
        onClassCreated?.(data);
        onSuccess?.(data);
      } else {
        const rawText = await res.text();
        let errData: any = {};
        try {
          errData = JSON.parse(rawText);
        } catch {}

        if (errData?.detail === "IBAN_REQUIRED") {
          setHasIban(false);
          setIsEditingIban(true);
          setWizardStep(2);
          setErrorMessage(
            errData?.message ||
              t("cls_cm_err_iban", "Ücretli ders açabilmek için önce IBAN bilgilerinizi tanımlamalısınız.")
          );
        } else {
          const detailStr = Array.isArray(errData?.detail)
            ? String(errData.detail[0]?.msg || JSON.stringify(errData.detail))
            : typeof errData?.detail === "object" && errData?.detail !== null
            ? JSON.stringify(errData.detail)
            : errData?.detail || errData?.message || rawText.slice(0, 200) || "Empty response";
          const errorSummary = `HTTP ${res.status} (${res.statusText || "Error"}) [${targetUrl}] - ${detailStr}`;
          console.warn("[CreateClassModal] Class creation failed:", errorSummary);
          setErrorMessage(
            t("cls_cm_err_save_failed", "Sınıf kaydedilemedi: {error}").replace(
              "{error}",
              String(errorSummary)
            )
          );
        }
      }
    } catch (err) {
      const errDetail = err instanceof Error ? err.message : String(err || "Bağlantı hatası");
      console.warn("[CreateClassModal] Network error while creating class:", targetUrl, errDetail);
      setErrorMessage(
        `${t("cls_cm_err_conn", "Sunucu bağlantısı sağlanamadı. Lütfen tekrar deneyin.")} (${targetUrl}: ${errDetail})`
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // Adım 1 Gönderimi: Ücretliyse sınıfı oluşturma -> Adım 2 (IBAN Sayfası)'na geç
  const handleStep1Submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!className.trim()) return;

    if (isPaid && amlValidationError) {
      setErrorMessage(amlValidationError);
      return;
    }

    if (isPaid) {
      setWizardStep(2);
      return;
    }

    await createClassOnBackend();
  };

  // Adım 2 Gönderimi: IBAN profilini doğrula / kaydet ve sınıfı oluştur
  const handleStep2ConfirmAndCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const needsSave = !savedIbanProfile || isEditingIban;
    if (needsSave) {
      if (!ibanFullName.trim()) {
        setErrorMessage(t("cls_iban_err_fullname", "Hesap sahibi Adı Soyadı alanı zorunludur."));
        return;
      }

      const cleanIban =
        ibanCountry === "TR"
          ? ibanInput.replace(/\s+/g, "").toUpperCase()
          : ibanInput.trim();

      if (ibanCountry === "TR" && (!cleanIban.startsWith("TR") || cleanIban.length !== 26)) {
        setErrorMessage(
          t("cls_iban_err_tr_iban", "Lütfen 26 haneli geçerli bir TR IBAN numarası girin (Örn: TR12 3456 7890 1234 5678 9012 34).")
        );
        return;
      }

      const cleanTckn = ibanTckn.replace(/\D/g, "").slice(0, 11);
      if (ibanCountry === "TR" && cleanTckn.length !== 11) {
        setErrorMessage(t("cls_iban_err_tckn", "Türkiye bireysel hesapları için 11 haneli T.C. Kimlik Numarası (TCKN) zorunludur."));
        return;
      }

      const userId = String(user?.id || userProfile?.id || userProfile?.username || "").trim();
      if (!userId) {
        setErrorMessage(t("cls_iban_err_session", "Oturum bilgisi bulunamadı. Lütfen tekrar giriş yapın."));
        return;
      }

      const isGlobalEmail = ibanCountry === "GLOBAL" && cleanIban.includes("@");
      const payoutPayload: Record<string, any> =
        ibanCountry === "TR"
          ? {
              user_id: userId,
              country: "TR",
              country_code: "TR",
              account_type: "individual",
              payout_method: "tr_iban",
              full_name: ibanFullName.trim(),
              legal_full_name: ibanFullName.trim(),
              iban: cleanIban,
              identity_number: cleanTckn,
              tckn: cleanTckn,
            }
          : {
              user_id: userId,
              country: "GLOBAL",
              country_code: "INTL",
              account_type: "individual",
              payout_method: isGlobalEmail ? "wise_payoneer" : "intl_bank",
              full_name: ibanFullName.trim(),
              legal_full_name: ibanFullName.trim(),
              iban: isGlobalEmail ? "" : cleanIban.replace(/\s+/g, "").toUpperCase(),
              payout_email: isGlobalEmail ? cleanIban.toLowerCase() : null,
              identity_number: null,
            };

      setIsSavingIban(true);
      try {
        const res = await fetch(`${API_BASE}/api/v1/payments/payout-profile`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payoutPayload),
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          setErrorMessage(err?.detail || t("cls_iban_err_save", "IBAN bilgileri kaydedilemedi. Lütfen kontrol edip tekrar deneyin."));
          setIsSavingIban(false);
          return;
        }

        const displayMasked =
          ibanCountry === "TR" ? maskIban(cleanIban) : cleanIban || "Stripe / Wise";
        setHasIban(true);
        setMaskedIban(displayMasked);
        setSavedIbanProfile({
          country: ibanCountry,
          fullName: ibanFullName.trim(),
          rawIban: cleanIban,
          maskedIban: displayMasked,
        });
        setIsEditingIban(false);
      } catch {
        setErrorMessage(t("cls_iban_err_conn", "IBAN kaydedilirken sunucuya bağlanılamadı. Lütfen tekrar deneyin."));
        setIsSavingIban(false);
        return;
      } finally {
        setIsSavingIban(false);
      }
    }

    await createClassOnBackend();
  };

  // Davet Linkini Kopyala
  const handleCopyLink = () => {
    if (!createdClassData) return;
    const slug = createdClassData.invite_slug || createdClassData.code;
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const inviteUrl = `${origin}/join/${slug}`;
    navigator.clipboard.writeText(inviteUrl);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2500);
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto"
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="relative w-full max-w-2xl max-h-[95vh] flex flex-col rounded-3xl bg-white border border-slate-300 shadow-2xl overflow-hidden text-slate-900 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-100 my-auto"
      >
        {/* Parıltı Efektleri */}
        <div className="absolute -top-24 -right-24 w-52 h-52 rounded-full bg-indigo-500/15 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-52 h-52 rounded-full bg-emerald-500/10 blur-3xl pointer-events-none" />

        {/* Modal Üst Başlığı */}
        <div className="relative z-10 shrink-0 flex items-center justify-between px-4 sm:px-5 pt-3.5 pb-2.5 border-b border-slate-200 dark:border-slate-800/80">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-indigo-600 to-violet-600 flex items-center justify-center text-white shadow-lg shadow-indigo-600/30 shrink-0">
              <School className="w-4.5 h-4.5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight leading-tight">
                {createdClassData
                  ? t("cls_cm_ready_title", "🎉 Sınıfınız Hazır!")
                  : wizardStep === 2
                  ? t("cls_iban_step_title", "Eğitmen IBAN Bilgileri")
                  : t("cls_cm_new_title", "Yeni Sınıf / Ders Oluştur")}
              </h2>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                {createdClassData
                  ? t("cls_cm_ready_sub", "Davet linkinizi öğrencilerinizle hemen paylaşın")
                  : wizardStep === 2
                  ? t("cls_iban_step2_sub", "Adım 2 / 2 • Hakediş ödemeleriniz için IBAN bilginizi onaylayın veya girin")
                  : isPaid
                  ? t("cls_iban_step1_sub", "Adım 1 / 2 • Sınıf bilgilerini ve net ders ücretini belirleyin")
                  : t("cls_cm_new_sub", "Birebir veya grup dersinizi dakikalar içinde başlatın")}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 dark:bg-slate-800/80 dark:hover:bg-slate-800 dark:text-slate-400 dark:hover:text-white transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* ========================================================================= */}
        {/* BAŞARILI DURUM: DAVET LİNKİ PAYLAŞIM KUTUSU                               */}
        {/* ========================================================================= */}
        {createdClassData ? (
          <div className="p-4 sm:p-5 space-y-3 overflow-y-auto animate-in zoom-in-95 duration-200">
            <div className="p-4 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-500/30 space-y-2 text-center">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 text-xs font-bold border border-emerald-500/30">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{createdClassData.name}</span>
              </div>

              <div className="text-2xl font-black font-mono tracking-widest text-slate-900 dark:text-white">
                {createdClassData.invite_slug || createdClassData.code}
              </div>

              <p className="text-xs text-slate-700 dark:text-slate-300">
                {createdClassData.billing_model === "both"
                  ? t(
                      "cls_cm_paid_both_badge",
                      "💰 Ders Başı: {price} {currency} • Aylık: {monthly} {currency}"
                    )
                      .replace("{price}", String(createdClassData.price))
                      .replace("{monthly}", String(createdClassData.monthly_price))
                      .replace(/\{currency\}/g, String(createdClassData.currency))
                  : createdClassData.billing_model === "monthly" || Number(createdClassData.monthly_price) > 0
                  ? t("cls_cm_paid_monthly_badge", "💰 Aylık Paket: {price} {currency}")
                      .replace("{price}", String(createdClassData.monthly_price || createdClassData.price))
                      .replace("{currency}", String(createdClassData.currency))
                  : Number(createdClassData.price) > 0
                  ? t("cls_cm_paid_badge", "💰 Ücretli Bilet: {price} {currency}")
                      .replace("{price}", String(createdClassData.price))
                      .replace("{currency}", String(createdClassData.currency))
                  : t("cls_cm_free_badge", "🟢 Ücretsiz Katılım")}
                {" • "}
                {scheduleType === "recurring"
                  ? t("cls_cm_weekly_sessions_short_fmt", "{weeks} Haftalık Oturum").replace(
                      /\{weeks\}/g,
                      String(createdClassData.sessions?.length || recurringWeeks)
                    )
                  : `${startDate} ${startTime}`}
              </p>
            </div>

            {/* Kopyalanabilir Davet Linki */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <LinkIcon className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>{t("cls_cm_invite_lbl", "Öğrenci Davet Bağlantısı:")}</span>
              </label>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={`${typeof window !== "undefined" ? window.location.origin : ""}/join/${
                    createdClassData.invite_slug || createdClassData.code
                  }`}
                  className="flex-1 bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-indigo-800 dark:text-indigo-300 font-mono select-all focus:outline-none"
                />

                <button
                  type="button"
                  onClick={handleCopyLink}
                  className={`px-4 py-2.5 rounded-xl font-bold text-xs transition cursor-pointer flex items-center gap-1.5 shrink-0 ${
                    isCopied
                      ? "bg-emerald-600 text-white shadow-md shadow-emerald-600/30"
                      : "bg-indigo-600 hover:bg-indigo-500 text-white shadow-md shadow-indigo-600/30"
                  }`}
                >
                  {isCopied ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>{t("cls_cm_copied", "Kopyalandı!")}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>{t("copy", "Kopyala")}</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="w-full py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs transition cursor-pointer"
              >
                {t("cls_cm_back_classes", "Sınıflarıma Dön")}
              </button>
            </div>
          </div>
        ) : wizardStep === 2 && isPaid ? (
          /* ========================================================================= */
          /* ADIM 2: EĞİTMEN IBAN BİLGİLERİ SAYFASI (SADECE ÜCRETLİ SEÇİLDİYSE)        */
          /* ========================================================================= */
            <form onSubmit={handleStep2ConfirmAndCreate} className="p-4 sm:p-5 space-y-3 overflow-y-auto animate-in fade-in duration-150">
              {/* Adım Göstergesi */}
              <div className="flex items-center gap-2 text-[11px] font-bold">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                  <Check className="w-3 h-3" />
                  <span>{t("cls_iban_pill_step1", "1. Sınıf & Ücret")}</span>
                </span>
                <span className="h-px flex-1 bg-indigo-500/40" />
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-600 text-white shadow-sm">
                  <CreditCard className="w-3 h-3" />
                  <span>{t("cls_iban_pill_step2", "2. IBAN Bilgileri")}</span>
                </span>
              </div>

              {/* Seçilen Ders & Şeffaf Ödeme / Komisyon / Net Hakediş Dökümü */}
              {(() => {
                const grossAmount =
                  Number(billingModel === "monthly" ? monthlyPrice : price) || 0;
                const platformFee = Number((grossAmount * 0.12).toFixed(2));
                const teacherNet = Number((grossAmount - platformFee).toFixed(2));
                const numLocale =
                  language === "en"
                    ? "en-US"
                    : language === "de"
                    ? "de-DE"
                    : language === "fr"
                    ? "fr-FR"
                    : language === "es"
                    ? "es-ES"
                    : language === "it"
                    ? "it-IT"
                    : language === "ru"
                    ? "ru-RU"
                    : "tr-TR";
                const fmtMoney = (val: number) =>
                  val.toLocaleString(numLocale, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  });
                const billingTag =
                  billingModel === "monthly"
                    ? t("cls_iban_per_monthly_tag", "Aylık Paket Başı")
                    : t("cls_iban_per_lesson_tag", "Ders Başı");

                return (
                  <div className="p-4 rounded-2xl bg-indigo-50/80 dark:bg-indigo-950/35 border border-indigo-200 dark:border-indigo-500/30 space-y-3">
                    {/* Üst Satır: Sınıf Adı, Tarih/Saat, Süre & Ödeme Tipi Rozeti */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-indigo-700 dark:text-indigo-300 block">
                          {t("cls_iban_paid_summary_hdr", "Oluşturulacak Ücretli Ders")}
                        </span>
                        <div className="text-sm font-black text-slate-900 dark:text-white truncate">
                          {className.trim()}
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400">
                          {scheduleType === "recurring"
                            ? `${t("cls_cm_weekly_sessions_short_fmt", "{weeks} Haftalık Oturum").replace(
                                /\{weeks\}/g,
                                String(recurringWeeks)
                              )} • ${durationMinutes} ${t("cls_min_short", "dk")}`
                            : `${startDate} • ${startTime} (${durationMinutes} ${t("cls_min_short", "dk")})`}
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-indigo-100 dark:bg-indigo-500/20 border border-indigo-300 dark:border-indigo-400/35 text-[10px] font-extrabold text-indigo-800 dark:text-indigo-200 shrink-0">
                        {billingTag}
                      </span>
                    </div>

                    {/* Ayırıcı Çizgi & 3 Satırlı Şeffaf Hakediş Dökümü */}
                    <div className="pt-2.5 border-t border-indigo-200/80 dark:border-indigo-500/25 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-700 dark:text-slate-300 font-semibold">
                          {t("cls_iban_student_pays", "Öğrencinin Ödeyeceği")} ({billingTag}):
                        </span>
                        <span className="font-mono font-black text-slate-900 dark:text-white tabular-nums">
                          {fmtMoney(grossAmount)} {currency}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-slate-500 dark:text-slate-400 font-medium">
                          {t("cls_iban_platform_fee", "Platform Komisyonu (%12)")}:
                        </span>
                        <span className="font-mono font-semibold text-rose-600 dark:text-rose-400/90 tabular-nums">
                          -{fmtMoney(platformFee)} {currency}
                        </span>
                      </div>

                      <div className="pt-1.5 border-t border-indigo-200/60 dark:border-indigo-500/20 flex items-center justify-between gap-2">
                        <span className="text-emerald-800 dark:text-emerald-300 font-extrabold">
                          {t("cls_iban_teacher_net", "Eğitmen Net Hakedişi (%88)")}:
                        </span>
                        <span className="font-mono font-black text-sm text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {fmtMoney(teacherNet)} {currency}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* IBAN Yükleniyor / Kayıtlı IBAN Kartı / Yeni veya Düzenle Formu */}
              {isCheckingIban ? (
                <div className="p-6 rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
                  <span>{t("cls_iban_checking", "Kayıtlı IBAN bilgileriniz kontrol ediliyor...")}</span>
                </div>
              ) : savedIbanProfile && !isEditingIban ? (
                <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-500/40 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{t("cls_iban_saved_hdr", "Kayıtlı Eğitmen IBAN Bilgisi")}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMessage(null);
                        setIsEditingIban(true);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-slate-800 text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>{t("edit", "Düzenle")}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <div className="p-3 rounded-xl bg-white dark:bg-slate-950 border border-emerald-200/80 dark:border-slate-800">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                        {t("cls_iban_holder_lbl", "Hesap Sahibi Adı Soyadı")}
                      </span>
                      <span className="font-bold text-slate-900 dark:text-white block mt-0.5 truncate">
                        {savedIbanProfile.fullName || "—"}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-white dark:bg-slate-950 border border-emerald-200/80 dark:border-slate-800">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                        {savedIbanProfile.country === "TR"
                          ? `🇹🇷 ${t("cls_iban_active_tr", "Aktif TR IBAN")}`
                          : `🌍 ${t("cls_iban_global_acct", "Global Hesap")}`}
                      </span>
                      <span className="font-mono font-extrabold text-emerald-700 dark:text-emerald-300 block mt-0.5 tracking-wider truncate">
                        {savedIbanProfile.maskedIban}
                      </span>
                    </div>
                  </div>

                  <p className="text-[11px] text-emerald-800/90 dark:text-emerald-200/80 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>{t("cls_iban_confirm_note", "Bu IBAN bilgisini onayladığınızda ücretli dersiniz oluşturulacaktır.")}</span>
                  </p>
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <CreditCard className="w-4 h-4 text-indigo-500" />
                      <span>
                        {savedIbanProfile
                          ? t("cls_iban_update_hdr", "IBAN Bilgisini Güncelle")
                          : t("cls_iban_new_hdr", "Yeni IBAN Bilgisi Girin")}
                      </span>
                    </span>
                    {savedIbanProfile && (
                      <button
                        type="button"
                        onClick={() => {
                          setErrorMessage(null);
                          setIsEditingIban(false);
                        }}
                        className="text-[11px] font-bold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
                      >
                        {t("cls_iban_use_saved", "Kayıtlı IBAN'ı Kullan")}
                      </button>
                    )}
                  </div>

                  {/* Bölge Seçimi */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIbanCountry("TR");
                        setIbanInput("");
                        setIbanTckn("");
                        setErrorMessage(null);
                      }}
                      className={`p-2.5 rounded-xl border text-left text-xs font-bold transition cursor-pointer flex items-center gap-2 ${
                        ibanCountry === "TR"
                          ? "bg-indigo-100 border-indigo-500 text-indigo-950 dark:bg-indigo-600/20 dark:border-indigo-500 dark:text-indigo-200"
                          : "bg-white border-slate-300 text-slate-700 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-400"
                      }`}
                    >
                      <span>🇹🇷</span>
                      <span>{t("cls_iban_region_tr", "Türkiye (TR IBAN)")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIbanCountry("GLOBAL");
                        setIbanInput("");
                        setIbanTckn("");
                        setErrorMessage(null);
                      }}
                      className={`p-2.5 rounded-xl border text-left text-xs font-bold transition cursor-pointer flex items-center gap-2 ${
                        ibanCountry === "GLOBAL"
                          ? "bg-indigo-100 border-indigo-500 text-indigo-950 dark:bg-indigo-600/20 dark:border-indigo-500 dark:text-indigo-200"
                          : "bg-white border-slate-300 text-slate-700 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-400"
                      }`}
                    >
                      <span>🌍</span>
                      <span>Global (USD / EUR)</span>
                    </button>
                  </div>

                  {/* Hesap Sahibi Adı Soyadı */}
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 block">
                      {t("cls_iban_holder_lbl", "Hesap Sahibi Adı Soyadı")}
                    </label>
                    <input
                      type="text"
                      required
                      value={ibanFullName}
                      onChange={(e) => setIbanFullName(e.target.value)}
                      placeholder={
                        ibanCountry === "TR"
                          ? t("cls_iban_holder_ph_tr", "Örn: Ahmet Yılmaz")
                          : t("cls_iban_holder_ph_global", "Örn: Jane Doe")
                      }
                      className="w-full bg-white border border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-700 dark:text-white rounded-xl px-3.5 py-2.5 text-xs focus:outline-none focus:border-indigo-500"
                    />
                  </div>

                  {/* IBAN Input */}
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 flex items-center justify-between">
                      <span>
                        {ibanCountry === "TR"
                          ? t("cls_iban_tr_lbl", "TR IBAN Numarası (26 Hane)")
                          : t("cls_iban_global_lbl", "Global IBAN / Wise / Stripe Hesabı")}
                      </span>
                      {ibanCountry === "TR" && (
                        <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          {ibanInput.replace(/\s+/g, "").length}/26
                        </span>
                      )}
                    </label>
                    <input
                      type="text"
                      required={ibanCountry === "TR"}
                      value={ibanInput}
                      onChange={(e) =>
                        setIbanInput(
                          ibanCountry === "TR" ? formatIbanInput(e.target.value) : e.target.value
                        )
                      }
                      placeholder={
                        ibanCountry === "TR"
                          ? "TR12 3456 7890 1234 5678 9012 34"
                          : t("cls_iban_global_ph", "Stripe / Wise e-posta veya IBAN")
                      }
                      className="w-full bg-white border border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-700 dark:text-white rounded-xl px-3.5 py-2.5 text-xs font-mono tracking-wider focus:outline-none focus:border-indigo-500"
                    />
                  </div>

                  {/* T.C. Kimlik Numarası (Yalnızca Türkiye / TR IBAN seçiliyken) */}
                  {ibanCountry === "TR" && (
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 flex items-center justify-between">
                        <span>{t("cls_iban_tckn_lbl", "T.C. Kimlik Numarası (11 Hane)")}</span>
                        <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          {ibanTckn.length}/11
                        </span>
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={11}
                        required
                        value={ibanTckn}
                        onChange={(e) =>
                          setIbanTckn(e.target.value.replace(/\D/g, "").slice(0, 11))
                        }
                        placeholder={t("cls_iban_tckn_ph", "11 haneli T.C. kimlik numaranız")}
                        className="w-full bg-white border border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-700 dark:text-white rounded-xl px-3.5 py-2.5 text-xs font-mono tracking-wider focus:outline-none focus:border-indigo-500"
                      />
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">
                        {t("cls_iban_tckn_hint", "Ödeme kuruluşu ve yasal hakediş doğrulaması için gereklidir.")}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Hata Mesajı */}
              {errorMessage && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-800 dark:text-rose-300 text-xs font-semibold break-words animate-in fade-in">
                  {errorMessage}
                </div>
              )}

              {/* Adım 2 Alt Butonları */}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMessage(null);
                    setWizardStep(1);
                  }}
                  disabled={isSubmitting || isSavingIban}
                  className="px-4 py-2.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 text-xs font-bold transition cursor-pointer inline-flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>{t("back", "Geri Dön")}</span>
                </button>

                <button
                  type="submit"
                  disabled={isCheckingIban || isSavingIban || isSubmitting}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-black text-xs shadow-md shadow-emerald-600/25 transition flex items-center gap-2 cursor-pointer active:scale-95"
                >
                  {isSavingIban ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{t("cls_iban_saving", "IBAN Kaydediliyor...")}</span>
                    </>
                  ) : isSubmitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{t("cls_cm_creating", "Oluşturuluyor...")}</span>
                    </>
                  ) : savedIbanProfile && !isEditingIban ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{t("cls_iban_confirm_create_btn", "IBAN'ı Onayla ve Sınıfı Oluştur")}</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                      <span>{t("cls_iban_save_create_btn", "IBAN'ı Kaydet ve Sınıfı Oluştur")}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          ) : (
          /* ========================================================================= */
          /* ADIM 1: SINIF DETAYLARI, ZAMANLAMA VE FİYATLANDIRMA                       */
          /* ========================================================================= */
          <form onSubmit={handleStep1Submit} className="p-4 sm:p-5 space-y-3 overflow-y-auto">
            {/* Ücretli seçildiğinde 2 Adımlı Sihirbaz Göstergesi */}
            {isPaid && (
              <div className="flex items-center gap-2 text-[11px] font-bold">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-600 text-white shadow-sm">
                  <span>{t("cls_iban_pill_step1", "1. Sınıf & Ücret")}</span>
                </span>
                <span className="h-px flex-1 bg-slate-300 dark:bg-slate-700" />
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                  <CreditCard className="w-3 h-3" />
                  <span>{t("cls_iban_pill_step2", "2. IBAN Bilgileri")}</span>
                </span>
              </div>
            )}
            {/* 1. Sınıf / Ders Adı */}
            <div>
              <label className="block mb-1 text-xs font-semibold text-slate-900 dark:text-slate-200">
                {t("cls_cm_title_lbl", "Sınıf / Ders Başlığı")}
              </label>
              <input
                type="text"
                required
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                placeholder={t("cls_cm_title_ph", "Örn: IELTS Okuma & Kelime Grubu veya Ahmet ile Birebir")}
                className="w-full bg-white border border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white focus:border-indigo-500 rounded-xl px-3 py-2 text-xs sm:text-sm placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>

            {/* 2. Zamanlama Tipi: Tek Seferlik Ders vs Düzenli / Çoklu Ders */}
            <div className="space-y-2.5">
              <label className="mb-1 text-xs font-semibold text-slate-900 dark:text-slate-200 flex items-center justify-between">
                <span>{t("cls_cm_sched_model", "Zamanlama Tipi")}</span>
                <span className="text-[10px] text-slate-600 dark:text-slate-400 font-normal">
                  {t("cls_cm_local_time", "Yerel Saat:")} {userTimezone}
                </span>
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setScheduleType("one_time")}
                  className={`p-2.5 rounded-xl border-2 text-left transition cursor-pointer flex items-center gap-2 ${
                    scheduleType === "one_time"
                      ? "bg-indigo-100 border-indigo-500 text-indigo-950 dark:bg-indigo-600/25 dark:border-indigo-400 dark:text-white"
                      : "bg-slate-100 border-slate-300 text-slate-900 hover:border-indigo-400 dark:bg-slate-950/70 dark:border-slate-800 dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  <Calendar className="w-4 h-4 text-indigo-700 dark:text-indigo-400 shrink-0" />
                  <div>
                    <div className="text-xs font-bold">
                      {t("class_schedule_single_title", "Tek Seferlik Ders")}
                    </div>
                    <div
                      className={`text-[10px] ${
                        scheduleType === "one_time"
                          ? "text-indigo-800 dark:text-indigo-200"
                          : "text-slate-600 dark:text-slate-400"
                      }`}
                    >
                      {t("class_schedule_single_sub", "Tek tarih ve saat")}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setScheduleType("recurring")}
                  className={`p-2.5 rounded-xl border-2 text-left transition cursor-pointer flex items-center gap-2 ${
                    scheduleType === "recurring"
                      ? "bg-indigo-100 border-indigo-500 text-indigo-950 dark:bg-indigo-600/25 dark:border-indigo-400 dark:text-white"
                      : "bg-slate-100 border-slate-300 text-slate-900 hover:border-indigo-400 dark:bg-slate-950/70 dark:border-slate-800 dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  <Clock className="w-4 h-4 text-indigo-700 dark:text-indigo-400 shrink-0" />
                  <div>
                    <div className="text-xs font-bold">{t("cls_cm_recurring_title", "Düzenli / Çoklu Ders")}</div>
                    <div
                      className={`text-[10px] ${
                        scheduleType === "recurring"
                          ? "text-indigo-800 dark:text-indigo-200"
                          : "text-slate-600 dark:text-slate-400"
                      }`}
                    >
                      {t("cls_cm_recurring_sub", "Haftalık tekrar serisi")}
                    </div>
                  </div>
                </button>
              </div>

              <div className="space-y-2.5 p-3 rounded-2xl bg-slate-50 border border-slate-200 dark:bg-slate-950/60 dark:border-slate-800/80">
                <div className="grid grid-cols-1 sm:grid-cols-[1.45fr_1fr_1fr] gap-2.5">
                  <div className="col-span-1">
                    <label className="block mb-1 text-xs font-semibold text-slate-900 dark:text-slate-200">
                      {scheduleType === "recurring" ? t("cls_cm_start_lbl", "Başlangıç") : t("cls_cm_date_lbl", "Tarih")}
                    </label>
                    <div className="relative">
                      <select
                        required
                        aria-label={t("cls_cm_date_lbl", "Tarih")}
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                        className="w-full bg-white border border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white rounded-lg pl-2.5 pr-7 py-2 text-xs sm:text-sm font-medium appearance-none cursor-pointer focus:outline-none focus:border-indigo-500"
                      >
                        {dateOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-300 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
                    </div>
                  </div>

                  <div className="col-span-1">
                    <label className="block mb-1 text-xs font-semibold text-slate-900 dark:text-slate-200">{t("cls_cm_time_lbl", "Saat")}</label>
                    <div className="relative">
                      <select
                        required
                        aria-label={t("cls_cm_time_lbl", "Saat")}
                        value={startTime}
                        onChange={(e) => setStartTime(e.target.value)}
                        className="w-full bg-white border border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white rounded-lg pl-2.5 pr-7 py-2 text-xs sm:text-sm font-medium appearance-none cursor-pointer focus:outline-none focus:border-indigo-500"
                      >
                        {timeOptions.map((slot) => (
                          <option key={slot} value={slot}>
                            {slot}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-300 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
                    </div>
                  </div>

                  <div className="col-span-1">
                    <label className="block mb-1 text-xs font-semibold text-slate-900 dark:text-slate-200">{t("cls_cm_duration", "Süre")}</label>
                    <div className="relative">
                      <select
                        aria-label={t("cls_cm_duration", "Süre")}
                        value={durationMinutes}
                        onChange={(e) => setDurationMinutes(Number(e.target.value))}
                        className="w-full bg-white border border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white rounded-lg pl-2.5 pr-7 py-2 text-xs sm:text-sm font-medium appearance-none cursor-pointer focus:outline-none focus:border-indigo-500"
                      >
                        <option value={30}>30 {t("cls_min_short", "dk")}</option>
                        <option value={45}>45 {t("cls_min_short", "dk")}</option>
                        <option value={60}>60 {t("cls_min_short", "dk")}</option>
                        <option value={90}>90 {t("cls_min_short", "dk")}</option>
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-300 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
                    </div>
                  </div>
                </div>

                {scheduleType === "recurring" && (
                  <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div>
                      <label className="block mb-1 text-xs font-semibold text-slate-900 dark:text-slate-200">
                        {t("cls_cm_recurring_day_lbl", "Haftalık Tekrar Günü")}
                      </label>
                      <select
                        value={recurringDay}
                        onChange={(e) => setRecurringDay(Number(e.target.value))}
                        className="w-full bg-white border border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white rounded-lg px-2.5 py-2 text-xs sm:text-sm focus:outline-none"
                      >
                        {WEEKDAY_OPTIONS.map((w) => (
                          <option key={w.value} value={w.value}>
                            {t("cls_cm_every_day_fmt", "Her {day}").replace(
                              "{day}",
                              t(w.key, w.label)
                            )}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block mb-1 text-xs font-semibold text-slate-900 dark:text-slate-200">
                        {t("cls_cm_total_weeks_lbl", "Toplam Süre (Hafta)")}
                      </label>
                      <select
                        value={recurringWeeks}
                        onChange={(e) => setRecurringWeeks(Number(e.target.value))}
                        className="w-full bg-white border border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white rounded-lg px-2.5 py-2 text-xs sm:text-sm focus:outline-none"
                      >
                        {[2, 3, 4, 6, 8, 12].map((w) => (
                          <option key={w} value={w}>
                            {t("cls_cm_weeks_sessions_fmt", "{weeks} Hafta ({weeks} Oturum)").replace(
                              /\{weeks\}/g,
                              String(w)
                            )}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* 2.5 Ders İçeriği ve Hedef Kitle */}
            <div className="space-y-2.5 p-3 rounded-2xl bg-slate-50 border border-slate-200 dark:bg-slate-950/60 dark:border-slate-800/80">
              <div>
                <label className="block mb-1 text-xs font-semibold text-slate-900 dark:text-slate-200">
                  {t("cls_cm_short_desc", "Kısa Ders İçeriği")}
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t("cls_cm_short_desc_ph", "Bu derste hangi konuları işleyeceksiniz?")}
                  className="w-full min-h-[52px] bg-white border border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white rounded-xl px-3 py-2 text-xs sm:text-sm placeholder-slate-500 focus:outline-none focus:border-indigo-500 resize-none"
                />
              </div>

              <div>
                <label className="block mb-1 text-xs font-semibold text-slate-900 dark:text-slate-200">
                  {t("cls_cm_who_join", "Kimler Katılmalı")}
                </label>
                <input
                  type="text"
                  value={targetAudience}
                  onChange={(e) => setTargetAudience(e.target.value)}
                  placeholder={t("cls_cm_who_join_ph", "Örn: B1-B2 seviyesinde konuşma pratiği yapmak isteyenler")}
                  className="w-full bg-white border border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white rounded-xl px-3 py-2 text-xs sm:text-sm placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            {/* 3. Katılım & Ödeme Modeli (Ücretsiz vs Ücretli + Çift Ödeme Seçeneği) */}
            <div className="space-y-2">
              <label className="block mb-1 text-xs font-semibold text-slate-900 dark:text-slate-200">
                {t("cls_cm_pricing_hdr", "Ücret & Ödeme Modeli")}
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsPaid(false)}
                  className={`p-2.5 rounded-2xl border-2 text-left transition cursor-pointer flex items-center gap-2.5 ${
                    !isPaid
                      ? "bg-emerald-100 border-emerald-500 text-emerald-950 dark:bg-emerald-600/25 dark:border-emerald-400 dark:text-white"
                      : "bg-slate-100 border-slate-300 text-slate-900 hover:border-emerald-400 dark:bg-slate-950/70 dark:border-slate-800 dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  <span className="text-lg">🟢</span>
                  <div>
                    <div className="text-xs font-bold">{t("cls_cm_free_class", "Ücretsiz Ders")}</div>
                    <div
                      className={`text-[10px] ${
                        !isPaid
                          ? "text-emerald-800 dark:text-emerald-200"
                          : "text-slate-600 dark:text-slate-400"
                      }`}
                    >
                      {t("cls_cm_free_sub", "0 TL • Serbest Katılım")}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsPaid(true);
                    setErrorMessage(null);
                  }}
                  className={`p-2.5 rounded-2xl border-2 text-left transition cursor-pointer flex items-center gap-2.5 ${
                    isPaid
                      ? "bg-emerald-100 border-emerald-500 text-emerald-950 dark:bg-emerald-600/25 dark:border-emerald-400 dark:text-white"
                      : "bg-slate-100 border-slate-300 text-slate-900 hover:border-emerald-400 dark:bg-slate-950/70 dark:border-slate-800 dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  <span className="text-lg">💰</span>
                  <div>
                    <div className="text-xs font-bold">{t("cls_cm_paid_class", "Ücretli Ders")}</div>
                    <div
                      className={`text-[10px] ${
                        isPaid
                          ? "text-emerald-800 dark:text-emerald-200"
                          : "text-slate-600 dark:text-slate-400"
                      }`}
                    >
                      {t("cls_cm_paid_sub", "Ders Başı / Aylık Gelir")}
                    </div>
                  </div>
                </button>
              </div>

              {/* Ücretli Seçildiğinde Para Birimi, Ödeme Seçeneği, Tutarlar & AML Limitleri */}
              {isPaid && (
                <div className="space-y-2.5 p-3 rounded-2xl bg-slate-50 border border-slate-200 dark:bg-slate-950/80 dark:border-slate-800 animate-in fade-in">
                  {/* Para Birimi */}
                  <div className="flex items-center justify-between gap-2.5">
                    <label className="text-xs font-semibold text-slate-900 dark:text-slate-200">
                      {t("cls_cm_currency_lbl", "Para Birimi")}
                    </label>
                    <select
                      value={currency}
                      onChange={(e) => {
                        const nextCurr = e.target.value as "TRY" | "USD" | "EUR";
                        setCurrency(nextCurr);
                        if (nextCurr === "TRY") {
                          if (price < 50 || price > 7500) setPrice(250);
                          if (monthlyPrice < 100 || monthlyPrice > 30000) setMonthlyPrice(800);
                        } else {
                          if (price < 2 || price > 250) setPrice(15);
                          if (monthlyPrice < 5 || monthlyPrice > 1000) setMonthlyPrice(50);
                        }
                      }}
                      className="bg-white border border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white rounded-xl px-3 py-2 text-xs sm:text-sm font-bold focus:outline-none"
                    >
                      <option value="TRY">TRY (₺)</option>
                      <option value="USD">USD ($)</option>
                      <option value="EUR">EUR (€)</option>
                    </select>
                  </div>

                  {/* Öğrenci Ödeme Seçeneği (Tekli Seçim) */}
                  <div>
                    <label className="block mb-1 text-xs font-semibold text-slate-900 dark:text-slate-200">
                      {t("cls_cm_student_pay_opt", "Öğrenci Ödeme Seçeneği")}
                    </label>
                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      {[
                        { id: "per_session" as const, label: t("cls_cm_per_session_opt", "Ders Başına Ödeme") },
                        { id: "monthly" as const, label: t("cls_cm_monthly_opt", "Aylık Tek Ödeme") },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setBillingModel(opt.id);
                            if (opt.id === "per_session") {
                              if (
                                !Number.isFinite(price) ||
                                price <= 0 ||
                                price > activeCurrencyLimits.perSessionMax
                              ) {
                                setPrice(currency === "TRY" ? 250 : 15);
                              }
                            } else {
                              if (
                                !Number.isFinite(monthlyPrice) ||
                                monthlyPrice <= 0 ||
                                monthlyPrice > activeCurrencyLimits.monthlyMax
                              ) {
                                setMonthlyPrice(currency === "TRY" ? 800 : 50);
                              }
                            }
                          }}
                          className={`py-2 px-3 rounded-xl border text-center font-semibold transition cursor-pointer ${
                            billingModel === opt.id
                              ? "bg-indigo-600 text-white border-indigo-500 shadow-sm"
                              : "bg-white border-slate-300 text-slate-700 hover:text-slate-900 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-400 dark:hover:text-white"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Fiyat Inputları (Seçilmeyen alan pasif / disabled görünür) */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label
                        className={`block mb-1 text-xs font-semibold ${
                          billingModel === "per_session"
                            ? "text-slate-900 dark:text-slate-200"
                            : "text-slate-400 dark:text-slate-500"
                        }`}
                      >
                        {t("cls_cm_per_session_price_lbl", "Ders Başı Ücret ({currency})").replace(
                          "{currency}",
                          currency
                        )}
                      </label>
                      <input
                        type="number"
                        disabled={billingModel !== "per_session"}
                        min="0.01"
                        max={activeCurrencyLimits.perSessionMax}
                        step="any"
                        value={billingModel === "per_session" ? price : 0}
                        onChange={(e) => setPrice(Number(e.target.value))}
                        className={`w-full border rounded-xl px-3 py-2 text-xs sm:text-sm font-bold focus:outline-none transition ${
                          billingModel === "per_session"
                            ? "bg-white border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white focus:border-indigo-500"
                            : "opacity-40 cursor-not-allowed bg-slate-900/30 border-slate-300/60 dark:border-slate-800/60 text-slate-500 dark:text-slate-500"
                        }`}
                      />
                    </div>

                    <div>
                      <label
                        className={`block mb-1 text-xs font-semibold ${
                          billingModel === "monthly"
                            ? "text-slate-900 dark:text-slate-200"
                            : "text-slate-400 dark:text-slate-500"
                        }`}
                      >
                        {t("cls_cm_monthly_price_lbl", "Aylık Tek Ödeme ({currency})").replace(
                          "{currency}",
                          currency
                        )}
                      </label>
                      <input
                        type="number"
                        disabled={billingModel !== "monthly"}
                        min="0.01"
                        max={activeCurrencyLimits.monthlyMax}
                        step="any"
                        value={billingModel === "monthly" ? monthlyPrice : 0}
                        onChange={(e) => setMonthlyPrice(Number(e.target.value))}
                        className={`w-full border rounded-xl px-3 py-2 text-xs sm:text-sm font-bold focus:outline-none transition ${
                          billingModel === "monthly"
                            ? "bg-white border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white focus:border-indigo-500"
                            : "opacity-40 cursor-not-allowed bg-slate-900/30 border-slate-300/60 dark:border-slate-800/60 text-slate-500 dark:text-slate-500"
                        }`}
                      />
                    </div>
                  </div>

                  {/* Yalnızca <= 0 veya üst limit aşımında uyarı göster */}
                  {amlValidationError && (
                    <div className="p-2.5 rounded-xl text-[11px] flex items-start gap-2 border bg-rose-500/15 border-rose-500/40 text-rose-800 dark:text-rose-300 font-semibold">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{amlValidationError}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Ücretli Sınıf Bilgilendirmesi (Otomatik geçiş yok — sonraki adımda IBAN sayfası açılır) */}
            {isPaid && (
              <div className="p-2.5 rounded-2xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-500/30 text-indigo-900 dark:text-indigo-200 text-[11px] flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span>
                  {t(
                    "cls_cm_iban_next_note",
                    "Devam ettiğinizde Eğitmen IBAN Bilgileri adımına geçeceksiniz; sınıfınız IBAN onayından sonra oluşturulacaktır."
                  )}
                </span>
              </div>
            )}

            {/* Hata Mesajı */}
            {errorMessage && (
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-800 dark:text-rose-300 text-xs font-semibold break-words animate-in fade-in">
                {errorMessage}
              </div>
            )}

            {/* Alt Butonlar */}
            <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="px-4 py-2.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 text-sm font-semibold transition cursor-pointer"
              >
                {t("cancel", "Vazgeç")}
              </button>

              <button
                type="submit"
                disabled={isSubmitting || !className.trim() || Boolean(amlValidationError)}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-semibold text-sm shadow-md shadow-indigo-500/25 disabled:bg-none disabled:bg-slate-300 disabled:text-slate-600 disabled:shadow-none dark:disabled:bg-slate-700 dark:disabled:text-slate-400 disabled:cursor-not-allowed transition flex items-center gap-2 cursor-pointer active:scale-95"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{t("cls_cm_creating", "Oluşturuluyor...")}</span>
                  </>
                ) : isPaid ? (
                  <>
                    <span>{t("btn_continue", "Devam Et")}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                    <span>{t("cls_cm_submit", "Sınıfı Oluştur & Link Al")}</span>
                  </>
                )}
              </button>
            </div>
          </form>
          )}
      </div>
    </div>
  );
}

