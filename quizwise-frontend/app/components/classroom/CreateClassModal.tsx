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
  ArrowRight,
  School,
  Globe,
  CreditCard,
  Loader2,
  CheckCircle2,
  Lock,
  Layers,
  Link as LinkIcon,
} from "lucide-react";
import confetti from "canvas-confetti";
import { useAuth, getAuthToken } from "../../context/AuthContext";
import { useProfile } from "../../context/ProfileContext";
import { useLanguage } from "../../context/LanguageContext";
import { API_BASE } from "../../config";
import { maskIban } from "./PayoutSetupModal";

export interface CreateClassModalProps {
  isOpen: boolean;
  onClose: () => void;
  onClassCreated?: (createdClass: any) => void;
  onOpenIbanSettings?: () => void;
  onOpenPayoutModal?: () => void;
  payoutRefreshKey?: number;
  initialDateTime?: string | null;
}

const AML_LIMITS: Record<
  "TRY" | "USD" | "EUR",
  {
    perSessionMin: number;
    perSessionMax: number;
    monthlyMin: number;
    monthlyMax: number;
    symbol: string;
    label: string;
  }
> = {
  TRY: {
    perSessionMin: 50,
    perSessionMax: 7500,
    monthlyMin: 100,
    monthlyMax: 30000,
    symbol: "TL",
    label: "Güvenlik limiti: Ders başı 50–7.500 TL, Aylık 100–30.000 TL",
  },
  USD: {
    perSessionMin: 2,
    perSessionMax: 250,
    monthlyMin: 5,
    monthlyMax: 1000,
    symbol: "USD",
    label: "Güvenlik limiti: Ders başı 2–250 USD, Aylık 5–1.000 USD",
  },
  EUR: {
    perSessionMin: 2,
    perSessionMax: 250,
    monthlyMin: 5,
    monthlyMax: 1000,
    symbol: "EUR",
    label: "Güvenlik limiti: Ders başı 2–250 EUR, Aylık 5–1.000 EUR",
  },
};

const WEEKDAY_OPTIONS = [
  { value: 1, label: "Pazartesi" },
  { value: 2, label: "Salı" },
  { value: 3, label: "Çarşamba" },
  { value: 4, label: "Perşembe" },
  { value: 5, label: "Cuma" },
  { value: 6, label: "Cumartesi" },
  { value: 0, label: "Pazar" },
];

export default function CreateClassModal({
  isOpen,
  onClose,
  onClassCreated,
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
  const [price, setPrice] = useState<number>(250);
  const [monthlyPrice, setMonthlyPrice] = useState<number>(800);
  const [currency, setCurrency] = useState<"TRY" | "USD" | "EUR">("TRY");

  // Ders Açıklaması & Hedef Kitle
  const [description, setDescription] = useState("");
  const [targetAudience, setTargetAudience] = useState("");

  // İhtiyaç Anında IBAN Kontrolü (Lazy Onboarding)
  const [hasIban, setHasIban] = useState<boolean | null>(null);
  const [maskedIban, setMaskedIban] = useState<string | null>(null);
  const [isCheckingIban, setIsCheckingIban] = useState<boolean>(false);
  const [hasAutoPromptedPayout, setHasAutoPromptedPayout] = useState<boolean>(false);

  // İşlem Durumları
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createdClassData, setCreatedClassData] = useState<any | null>(null);
  const [isCopied, setIsCopied] = useState<boolean>(false);

  // Yerel Saat Dilimi Etiketi
  const userTimezone =
    typeof Intl !== "undefined"
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : "UTC";

  const activeCurrencyLimits = AML_LIMITS[currency] || AML_LIMITS.TRY;
  const amlValidationError = (() => {
    if (!isPaid) return null;
    if (billingModel === "per_session") {
      const p = Number(price);
      if (!Number.isFinite(p) || p < activeCurrencyLimits.perSessionMin || p > activeCurrencyLimits.perSessionMax) {
        return `Ders başı ücret ${activeCurrencyLimits.perSessionMin}–${activeCurrencyLimits.perSessionMax} ${activeCurrencyLimits.symbol} aralığında olmalıdır.`;
      }
    }
    if (billingModel === "monthly") {
      const mp = Number(monthlyPrice);
      if (!Number.isFinite(mp) || mp < activeCurrencyLimits.monthlyMin || mp > activeCurrencyLimits.monthlyMax) {
        return `Aylık tek ödeme ${activeCurrencyLimits.monthlyMin}–${activeCurrencyLimits.monthlyMax} ${activeCurrencyLimits.symbol} aralığında olmalıdır.`;
      }
    }
    return null;
  })();

  const dateOptions = useMemo(() => {
    const locale = language === "en" ? "en-US" : "tr-TR";
    const formatDateLabel = (dt: Date) => {
      const dd = String(dt.getDate()).padStart(2, "0");
      const mm = String(dt.getMonth() + 1).padStart(2, "0");
      const yyyy = dt.getFullYear();
      const dayName = dt.toLocaleDateString(locale, { weekday: "long" });
      return `${dd}.${mm}.${yyyy} • ${dayName}`;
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
  }, [language, startDate]);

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
      setIsPaid(false);
      setBillingModel("per_session");
      setPrice(250);
      setMonthlyPrice(800);
      setCurrency("TRY");
      setDescription("");
      setTargetAudience("");
      setHasIban(null);
      setMaskedIban(null);
      setHasAutoPromptedPayout(false);
      setErrorMessage(null);
      setCreatedClassData(null);
      setIsCopied(false);
    }
  }, [isOpen, initialDateTime]);

  // Bağımsız Korumalı Hakediş Penceresini Aç (yalnızca ücretli sınıf akışında)
  const handleOpenIbanModal = () => {
    if (!isPaid) return;
    if (onOpenPayoutModal) {
      onOpenPayoutModal();
    }
  };

  // Ücretli seçildiğinde IBAN profilini arka planda sorgula
  const checkTeacherIban = async (autoPromptIfMissing: boolean = false) => {
    const userId = user?.id || userProfile?.username || "00000000-0000-0000-0000-000000000001";
    setIsCheckingIban(true);
    try {
      const res = await fetch(`${API_BASE}/api/v1/payments/payout-profile?user_id=${encodeURIComponent(userId)}`);
      if (res.ok) {
        const data = await res.json();
        const valid = Boolean(data.has_profile && data.profile?.iban);
        setHasIban(valid);
        setMaskedIban(valid ? maskIban(data.profile.iban) : null);
        if (!valid && autoPromptIfMissing && !hasAutoPromptedPayout) {
          setHasAutoPromptedPayout(true);
          onOpenPayoutModal?.();
        }
      } else {
        setHasIban(false);
        setMaskedIban(null);
        if (autoPromptIfMissing && !hasAutoPromptedPayout) {
          setHasAutoPromptedPayout(true);
          onOpenPayoutModal?.();
        }
      }
    } catch {
      setHasIban(false);
      setMaskedIban(null);
      if (autoPromptIfMissing && !hasAutoPromptedPayout) {
        setHasAutoPromptedPayout(true);
        onOpenPayoutModal?.();
      }
    } finally {
      setIsCheckingIban(false);
    }
  };

  useEffect(() => {
    if (isOpen && isPaid && hasIban === null) {
      checkTeacherIban(true);
    }
  }, [isOpen, isPaid, hasIban]);

  useEffect(() => {
    if (isOpen && isPaid && payoutRefreshKey > 0) {
      checkTeacherIban(false);
    }
  }, [isOpen, isPaid, payoutRefreshKey]);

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

  // Sınıfı Oluştur
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!className.trim()) return;

    if (isPaid && amlValidationError) {
      setErrorMessage(amlValidationError);
      return;
    }

    // Ücretli ise ve IBAN yoksa engelle
    if (isPaid && hasIban === false) {
      setErrorMessage(t("cls_cm_err_iban", "Ücretli ders açabilmek için önce IBAN bilgilerinizi tanımlamalısınız."));
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    const userId = String(user?.id || userProfile?.username || "").trim();
    if (!userId) {
      setErrorMessage(
        t(
          "cls_cm_err_auth",
          "Sınıf kaydedilirken veritabanı yetki hatası oluştu. Lütfen oturumunuzu yenileyip tekrar deneyin."
        )
      );
      setIsSubmitting(false);
      return;
    }

    const authToken = getAuthToken();
    const scheduledDatesUtc = buildScheduledDatesUtc();
    const resolvedBillingModel = !isPaid ? "free" : billingModel;
    const resolvedPrice =
      !isPaid || resolvedBillingModel === "monthly" ? 0.0 : Number(price);
    const resolvedMonthlyPrice =
      !isPaid || resolvedBillingModel === "per_session" ? 0.0 : Number(monthlyPrice);

    try {
      const res = await fetch(`${API_BASE}/api/v1/classroom/classes`, {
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
        confetti({ particleCount: 60, spread: 70, origin: { y: 0.6 } });
        setCreatedClassData(data);
        onClassCreated?.(data);
      } else {
        const err = await res.json().catch(() => ({}));
        console.error("[CreateClassModal] Class creation failed:", {
          status: res.status,
          detail: err?.detail,
          message: err?.message,
          raw: err,
        });

        const rawDetail =
          typeof err?.detail === "string"
            ? err.detail
            : typeof err?.message === "string"
            ? err.message
            : JSON.stringify(err?.detail || err?.message || "");
        const looksLikeDbOrRlsError =
          res.status === 401 ||
          res.status === 403 ||
          /42501|row-level security|DB_CLASS_INSERT_FAILED|new row violates|\{'message':|\{"message":|\{'code':/i.test(
            rawDetail
          );

        if (err.detail === "IBAN_REQUIRED") {
          setHasIban(false);
          setErrorMessage(
            err.message ||
              t("cls_cm_err_iban", "Ücretli ders açabilmek için önce IBAN bilgilerinizi tanımlamalısınız.")
          );
        } else if (looksLikeDbOrRlsError) {
          setErrorMessage(
            t(
              "cls_cm_err_rls",
              "Sınıf kaydedilirken veritabanı yetki hatası oluştu. Lütfen oturumunuzu yenileyip tekrar deneyin."
            )
          );
        } else if (Array.isArray(err.detail) && err.detail[0]?.msg) {
          setErrorMessage(String(err.detail[0].msg));
        } else if (typeof err?.detail === "string" && !err.detail.trim().startsWith("{")) {
          setErrorMessage(err.detail);
        } else if (typeof err?.message === "string" && !err.message.trim().startsWith("{")) {
          setErrorMessage(err.message);
        } else {
          setErrorMessage(t("cls_cm_err_create", "Sınıf oluşturulurken bir hata oluştu."));
        }
      }
    } catch (err) {
      console.error("[CreateClassModal] Network error while creating class:", err);
      setErrorMessage(t("cls_cm_err_conn", "Sunucu bağlantısı sağlanamadı. Lütfen tekrar deneyin."));
    } finally {
      setIsSubmitting(false);
    }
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
        className="relative w-full max-w-lg rounded-3xl bg-white border border-slate-300 shadow-2xl overflow-hidden text-slate-900 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-100 my-auto"
      >
        {/* Parıltı Efektleri */}
        <div className="absolute -top-24 -right-24 w-52 h-52 rounded-full bg-indigo-500/15 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-52 h-52 rounded-full bg-emerald-500/10 blur-3xl pointer-events-none" />

        {/* Modal Üst Başlığı */}
        <div className="relative z-10 flex items-center justify-between px-6 pt-6 pb-4 border-b border-slate-200 dark:border-slate-800/80">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-indigo-600 to-violet-600 flex items-center justify-center text-white shadow-lg shadow-indigo-600/30">
              <School className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-black text-slate-900 dark:text-white tracking-tight">
                {createdClassData
                  ? t("cls_cm_ready_title", "🎉 Sınıfınız Hazır!")
                  : t("cls_cm_new_title", "Yeni Sınıf / Ders Oluştur")}
              </h2>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                {createdClassData
                  ? t("cls_cm_ready_sub", "Davet linkinizi öğrencilerinizle hemen paylaşın")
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
          <div className="p-6 space-y-5 animate-in zoom-in-95 duration-200">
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
                  ? `💰 Ders Başı: ${createdClassData.price} ${createdClassData.currency} • Aylık: ${createdClassData.monthly_price} ${createdClassData.currency}`
                  : createdClassData.billing_model === "monthly" || Number(createdClassData.monthly_price) > 0
                  ? `💰 Aylık Paket: ${createdClassData.monthly_price || createdClassData.price} ${createdClassData.currency}`
                  : Number(createdClassData.price) > 0
                  ? t("cls_cm_paid_badge", "💰 Ücretli Bilet: {price} {currency}")
                      .replace("{price}", String(createdClassData.price))
                      .replace("{currency}", String(createdClassData.currency))
                  : t("cls_cm_free_badge", "🟢 Ücretsiz Katılım")}
                {" • "}
                {scheduleType === "recurring"
                  ? `${createdClassData.sessions?.length || recurringWeeks} Haftalık Oturum`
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
        ) : (
          /* ========================================================================= */
          /* FORM DURUMU: SINIF DETAYLARI, ZAMANLAMA VE FİYATLANDIRMA                  */
          /* ========================================================================= */
          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            {/* 1. Sınıf / Ders Adı */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-900 dark:text-slate-200">
                {t("cls_cm_title_lbl", "Sınıf / Ders Başlığı")}
              </label>
              <input
                type="text"
                required
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                placeholder={t("cls_cm_title_ph", "Örn: IELTS Okuma & Kelime Grubu veya Ahmet ile Birebir")}
                className="w-full bg-white border border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white focus:border-indigo-500 rounded-xl px-3.5 py-2.5 text-xs placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>

            {/* 2. Zamanlama Tipi: Tek Seferlik Ders vs Düzenli / Çoklu Ders */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-900 dark:text-slate-200 flex items-center justify-between">
                <span>{t("cls_cm_sched_model", "Zamanlama Tipi")}</span>
                <span className="text-[10px] text-slate-600 dark:text-slate-400 font-normal">
                  {t("cls_cm_local_time", "Yerel Saat:")} {userTimezone}
                </span>
              </label>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setScheduleType("one_time")}
                  className={`p-2.5 rounded-xl border text-left transition cursor-pointer flex items-center gap-2 ${
                    scheduleType === "one_time"
                      ? "bg-indigo-100 border-indigo-500 text-indigo-950 dark:bg-indigo-600/20 dark:border-indigo-500 dark:text-indigo-300 ring-1 ring-indigo-500/40"
                      : "bg-slate-100 border-slate-300 text-slate-700 hover:text-slate-900 dark:bg-slate-950/70 dark:border-slate-800 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  <Calendar className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <div>
                    <div className="text-xs font-bold text-inherit">Tek Seferlik Ders</div>
                    <div className="text-[10px] text-inherit opacity-80">Tek tarih ve saat</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setScheduleType("recurring")}
                  className={`p-2.5 rounded-xl border text-left transition cursor-pointer flex items-center gap-2 ${
                    scheduleType === "recurring"
                      ? "bg-indigo-100 border-indigo-500 text-indigo-950 dark:bg-indigo-600/20 dark:border-indigo-500 dark:text-indigo-300 ring-1 ring-indigo-500/40"
                      : "bg-slate-100 border-slate-300 text-slate-700 hover:text-slate-900 dark:bg-slate-950/70 dark:border-slate-800 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  <Clock className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <div>
                    <div className="text-xs font-bold text-inherit">Düzenli / Çoklu Ders</div>
                    <div className="text-[10px] text-inherit opacity-80">Haftalık tekrar serisi</div>
                  </div>
                </button>
              </div>

              <div className="space-y-2.5 p-3 rounded-2xl bg-slate-50 border border-slate-200 dark:bg-slate-950/60 dark:border-slate-800/80">
                <div className="grid grid-cols-1 sm:grid-cols-[1.45fr_1fr_1fr] gap-2">
                  <div className="space-y-1 col-span-1">
                    <label className="text-[10px] font-semibold text-slate-900 dark:text-slate-200">
                      {scheduleType === "recurring" ? "Başlangıç" : t("cls_cm_date_lbl", "Tarih")}
                    </label>
                    <div className="relative">
                      <select
                        required
                        aria-label={t("cls_cm_date_lbl", "Tarih")}
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                        className="w-full h-9 bg-white border border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white rounded-lg pl-2.5 pr-7 text-xs font-medium appearance-none cursor-pointer focus:outline-none focus:border-indigo-500"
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

                  <div className="space-y-1 col-span-1">
                    <label className="text-[10px] font-semibold text-slate-900 dark:text-slate-200">{t("cls_cm_time_lbl", "Saat")}</label>
                    <div className="relative">
                      <select
                        required
                        aria-label={t("cls_cm_time_lbl", "Saat")}
                        value={startTime}
                        onChange={(e) => setStartTime(e.target.value)}
                        className="w-full h-9 bg-white border border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white rounded-lg pl-2.5 pr-7 text-xs font-medium appearance-none cursor-pointer focus:outline-none focus:border-indigo-500"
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

                  <div className="space-y-1 col-span-1">
                    <label className="text-[10px] font-semibold text-slate-900 dark:text-slate-200">{t("cls_cm_duration", "Süre")}</label>
                    <div className="relative">
                      <select
                        aria-label={t("cls_cm_duration", "Süre")}
                        value={durationMinutes}
                        onChange={(e) => setDurationMinutes(Number(e.target.value))}
                        className="w-full h-9 bg-white border border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white rounded-lg pl-2.5 pr-7 text-xs font-medium appearance-none cursor-pointer focus:outline-none focus:border-indigo-500"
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
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div className="space-y-1">
                      <label className="text-[10px] font-semibold text-slate-900 dark:text-slate-200">
                        Haftalık Tekrar Günü
                      </label>
                      <select
                        value={recurringDay}
                        onChange={(e) => setRecurringDay(Number(e.target.value))}
                        className="w-full bg-white border border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white rounded-lg px-2.5 py-1.5 text-xs focus:outline-none"
                      >
                        {WEEKDAY_OPTIONS.map((w) => (
                          <option key={w.value} value={w.value}>
                            Her {w.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] font-semibold text-slate-900 dark:text-slate-200">
                        Toplam Süre (Hafta)
                      </label>
                      <select
                        value={recurringWeeks}
                        onChange={(e) => setRecurringWeeks(Number(e.target.value))}
                        className="w-full bg-white border border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white rounded-lg px-2.5 py-1.5 text-xs focus:outline-none"
                      >
                        {[2, 3, 4, 6, 8, 12].map((w) => (
                          <option key={w} value={w}>
                            {w} Hafta ({w} Oturum)
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* 2.5 Ders İçeriği ve Hedef Kitle */}
            <div className="space-y-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 dark:bg-slate-950/60 dark:border-slate-800/80">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-900 dark:text-slate-200">
                  {t("cls_cm_short_desc", "Kısa Ders İçeriği")}
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t("cls_cm_short_desc_ph", "Bu derste hangi konuları işleyeceksiniz?")}
                  className="w-full bg-white border border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white rounded-xl px-3 py-2 text-xs placeholder-slate-500 focus:outline-none focus:border-indigo-500 resize-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-900 dark:text-slate-200">
                  {t("cls_cm_who_join", "Kimler Katılmalı")}
                </label>
                <input
                  type="text"
                  value={targetAudience}
                  onChange={(e) => setTargetAudience(e.target.value)}
                  placeholder={t("cls_cm_who_join_ph", "Örn: B1-B2 seviyesinde konuşma pratiği yapmak isteyenler")}
                  className="w-full bg-white border border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white rounded-xl px-3 py-2 text-xs placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            {/* 3. Katılım & Ödeme Modeli (Ücretsiz vs Ücretli + Çift Ödeme Seçeneği) */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-900 dark:text-slate-200">
                {t("cls_cm_pricing_hdr", "Ücret & Ödeme Modeli")}
              </label>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setIsPaid(false)}
                  className={`p-3 rounded-2xl border text-left transition cursor-pointer flex items-center gap-2.5 ${
                    !isPaid
                      ? "bg-emerald-100 border-emerald-500 text-emerald-950 dark:bg-emerald-600/20 dark:border-emerald-500 dark:text-emerald-300 ring-2 ring-emerald-500/40"
                      : "bg-slate-100 border-slate-300 text-slate-700 hover:text-slate-900 dark:bg-slate-950/70 dark:border-slate-800 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  <span className="text-lg">🟢</span>
                  <div>
                    <div className="text-xs font-bold text-inherit">{t("cls_cm_free_class", "Ücretsiz Ders")}</div>
                    <div className="text-[10px] text-inherit opacity-80">{t("cls_cm_free_sub", "0 TL • Serbest Katılım")}</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsPaid(true);
                    if (hasIban === false) {
                      onOpenPayoutModal?.();
                    }
                  }}
                  className={`p-3 rounded-2xl border text-left transition cursor-pointer flex items-center gap-2.5 ${
                    isPaid
                      ? "bg-indigo-100 border-indigo-500 text-indigo-950 dark:bg-indigo-600/20 dark:border-indigo-500 dark:text-indigo-300 ring-2 ring-indigo-500/40"
                      : "bg-slate-100 border-slate-300 text-slate-700 hover:text-slate-900 dark:bg-slate-950/70 dark:border-slate-800 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  <span className="text-lg">💰</span>
                  <div>
                    <div className="text-xs font-bold text-inherit">{t("cls_cm_paid_class", "Ücretli Ders")}</div>
                    <div className="text-[10px] text-inherit opacity-80">{t("cls_cm_paid_sub", "Ders Başı / Aylık Gelir")}</div>
                  </div>
                </button>
              </div>

              {/* Ücretli Seçildiğinde Para Birimi, Ödeme Seçeneği, Tutarlar & AML Limitleri */}
              {isPaid && (
                <div className="space-y-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 dark:bg-slate-950/80 dark:border-slate-800 animate-in fade-in">
                  {/* Para Birimi */}
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-semibold text-slate-900 dark:text-slate-200">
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
                      className="bg-white border border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white rounded-xl px-3 py-1.5 text-xs font-bold focus:outline-none"
                    >
                      <option value="TRY">TRY (₺)</option>
                      <option value="USD">USD ($)</option>
                      <option value="EUR">EUR (€)</option>
                    </select>
                  </div>

                  {/* Öğrenci Ödeme Seçeneği (Tekli Seçim) */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold text-slate-900 dark:text-slate-200 block">
                      {t("cls_cm_student_pay_opt", "Öğrenci Ödeme Seçeneği")}
                    </label>
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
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
                                price < activeCurrencyLimits.perSessionMin ||
                                price > activeCurrencyLimits.perSessionMax
                              ) {
                                setPrice(currency === "TRY" ? 250 : 15);
                              }
                            } else {
                              if (
                                !Number.isFinite(monthlyPrice) ||
                                monthlyPrice < activeCurrencyLimits.monthlyMin ||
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
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label
                        className={`text-[10px] font-semibold block ${
                          billingModel === "per_session"
                            ? "text-slate-900 dark:text-slate-200"
                            : "text-slate-400 dark:text-slate-500"
                        }`}
                      >
                        Ders Başı Ücret ({currency})
                      </label>
                      <input
                        type="number"
                        disabled={billingModel !== "per_session"}
                        min={activeCurrencyLimits.perSessionMin}
                        max={activeCurrencyLimits.perSessionMax}
                        value={billingModel === "per_session" ? price : 0}
                        onChange={(e) => setPrice(Number(e.target.value))}
                        className={`w-full border rounded-xl px-3 py-2 text-xs font-bold focus:outline-none transition ${
                          billingModel === "per_session"
                            ? "bg-white border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white focus:border-indigo-500"
                            : "opacity-40 cursor-not-allowed bg-slate-900/30 border-slate-300/60 dark:border-slate-800/60 text-slate-500 dark:text-slate-500"
                        }`}
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        className={`text-[10px] font-semibold block ${
                          billingModel === "monthly"
                            ? "text-slate-900 dark:text-slate-200"
                            : "text-slate-400 dark:text-slate-500"
                        }`}
                      >
                        Aylık Tek Ödeme ({currency})
                      </label>
                      <input
                        type="number"
                        disabled={billingModel !== "monthly"}
                        min={activeCurrencyLimits.monthlyMin}
                        max={activeCurrencyLimits.monthlyMax}
                        value={billingModel === "monthly" ? monthlyPrice : 0}
                        onChange={(e) => setMonthlyPrice(Number(e.target.value))}
                        className={`w-full border rounded-xl px-3 py-2 text-xs font-bold focus:outline-none transition ${
                          billingModel === "monthly"
                            ? "bg-white border-slate-300 text-slate-900 dark:bg-slate-950 dark:border-slate-800 dark:text-white focus:border-indigo-500"
                            : "opacity-40 cursor-not-allowed bg-slate-900/30 border-slate-300/60 dark:border-slate-800/60 text-slate-500 dark:text-slate-500"
                        }`}
                      />
                    </div>
                  </div>

                  {/* Canlı AML Limit Bilgisi ve Uyarı */}
                  <div
                    className={`p-2.5 rounded-xl text-[11px] flex items-start gap-2 border ${
                      amlValidationError
                        ? "bg-rose-500/15 border-rose-500/40 text-rose-800 dark:text-rose-300 font-semibold"
                        : "bg-indigo-50 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-500/30 text-indigo-900 dark:text-indigo-200"
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <div>
                      <div>{activeCurrencyLimits.label}</div>
                      {amlValidationError && (
                        <div className="mt-0.5 text-rose-700 dark:text-rose-300">{amlValidationError}</div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* İHTİYAÇ ANINDA IBAN KAPISI (Yalnızca ücretli sınıf seçiliyse) */}
            {isPaid && (
              isCheckingIban ? (
                <div className="p-3 rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 flex items-center justify-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-500 dark:text-amber-400" />
                  <span>{t("cls_cm_checking_iban", "IBAN profiliniz kontrol ediliyor...")}</span>
                </div>
              ) : hasIban === false ? (
                <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-900 dark:text-amber-200 text-xs space-y-2 animate-in fade-in">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <p className="leading-relaxed">
                      {t("cls_cm_iban_warn", "Ücretli ders açabilmek ve hakedişinizin doğrudan hesabınıza yatması için önce IBAN ve hakediş bilgilerinizi tanımlamalısınız.")}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleOpenIbanModal}
                    className="w-full py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs transition cursor-pointer flex items-center justify-center gap-1.5 shadow-md shadow-amber-500/20 active:scale-95"
                  >
                    <CreditCard className="w-3.5 h-3.5 text-slate-950" />
                    <span>💳 Hemen IBAN &amp; Hakediş Tanımla</span>
                  </button>
                </div>
              ) : hasIban === true ? (
                <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-[11px] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="truncate">
                      {t("cls_cm_iban_ready", "Hakediş IBAN tanımlı")}{" "}
                      {maskedIban ? (
                        <strong className="font-mono text-emerald-900 dark:text-emerald-200">
                          ({maskedIban})
                        </strong>
                      ) : null}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleOpenIbanModal}
                    className="px-2 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-900 dark:text-emerald-200 font-bold text-[10px] shrink-0 transition cursor-pointer"
                  >
                    {t("cls_cm_update", "Güncelle")}
                  </button>
                </div>
              ) : null
            )}

            {/* Hata Mesajı */}
            {errorMessage && (
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-800 dark:text-rose-300 text-xs font-semibold animate-in fade-in">
                {errorMessage}
              </div>
            )}

            {/* Alt Butonlar */}
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="px-4 py-2.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 text-xs font-semibold transition cursor-pointer"
              >
                {t("cancel", "Vazgeç")}
              </button>

              <button
                type="submit"
                disabled={isSubmitting || !className.trim() || (isPaid && hasIban === false) || Boolean(amlValidationError)}
                className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white font-bold text-xs shadow-md transition flex items-center gap-2 cursor-pointer active:scale-95"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{t("cls_cm_creating", "Oluşturuluyor...")}</span>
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

