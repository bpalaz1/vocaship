"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  X,
  Check,
  Loader2,
  Shield,
  Globe,
  CreditCard,
  CheckCircle2,
  AlertCircle,
  TrendingUp,
  Lock,
  User,
  Building2,
  Landmark,
  Mail,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useProfile } from "../../context/ProfileContext";
import { useLanguage } from "../../context/LanguageContext";
import { API_BASE } from "../../config";
import {
  PAYOUT_COUNTRIES,
  detectSuggestedCountryCode,
  getCountryCurrencyInfo,
  normalizePayoutCountryCode,
} from "../../utils/countries";

export function maskIban(rawIban?: string | null, fallbackText = "—"): string {
  if (!rawIban) return fallbackText;
  const clean = rawIban.replace(/\s+/g, "").toUpperCase();
  if (clean.length < 4) return "****";
  const last4 = clean.slice(-4);
  const prefix = /^[A-Z]{2}/.test(clean) ? `${clean.slice(0, 2)}**` : "****";
  return `${prefix} **** **** ${last4}`;
}

export function maskIdentityNumber(rawId?: string | null): string {
  if (!rawId) return "***********";
  const clean = rawId.replace(/\D/g, "");
  if (clean.length <= 4) return "****";
  const last4 = clean.slice(-4);
  return `${"*".repeat(clean.length - 4)}${last4}`;
}

export interface PayoutSetupModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved?: (maskedSummary: {
    maskedIban: string;
    maskedIdentity?: string;
  }) => void;
}

interface MaskedPayoutSummary {
  countryCode: string;
  payoutMethod: "tr_iban" | "intl_bank" | "wise_payoneer";
  fullName: string;
  maskedIban: string;
  maskedIdentity?: string;
  payoutEmail?: string;
}

export default function PayoutSetupModal({
  isOpen,
  onClose,
  onSaved,
}: PayoutSetupModalProps) {
  const { user } = useAuth();
  const { userProfile } = useProfile();
  const { t, language } = useLanguage();

  const [countryCode, setCountryCode] = useState<string>(() =>
    detectSuggestedCountryCode(language)
  );
  const [payoutMethod, setPayoutMethod] = useState<"tr_iban" | "intl_bank" | "wise_payoneer">(() =>
    detectSuggestedCountryCode(language) === "TR" ? "tr_iban" : "intl_bank"
  );
  const [accountType, setAccountType] = useState<"individual" | "company">("individual");
  const [fullName, setFullName] = useState("");
  const [identityNumber, setIdentityNumber] = useState("");
  const [iban, setIban] = useState("");
  const [swiftBic, setSwiftBic] = useState("");
  const [payoutEmail, setPayoutEmail] = useState("");

  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [savedMaskedSummary, setSavedMaskedSummary] =
    useState<MaskedPayoutSummary | null>(null);
  const [earningsData, setEarningsData] = useState<{
    total_gross_revenue: number;
    total_teacher_payout: number;
    currency: string;
  } | null>(null);
  const [toast, setToast] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const wipeSensitiveFields = useCallback(() => {
    const suggested = detectSuggestedCountryCode(language);
    setCountryCode(suggested);
    setPayoutMethod(suggested === "TR" ? "tr_iban" : "intl_bank");
    setAccountType("individual");
    setFullName("");
    setIdentityNumber("");
    setIban("");
    setSwiftBic("");
    setPayoutEmail("");
  }, [language]);

  const handleClose = useCallback(() => {
    wipeSensitiveFields();
    setToast(null);
    onClose();
  }, [wipeSensitiveFields, onClose]);

  const formatIbanInput = (val: string, forceTrPrefix: boolean) => {
    let clean = val.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (forceTrPrefix && !clean.startsWith("TR") && clean.length > 0) {
      clean = "TR" + clean.replace(/^TR/g, "");
    }
    const maxLen = forceTrPrefix ? 26 : 34;
    if (clean.length > maxLen) {
      clean = clean.slice(0, maxLen);
    }
    return clean.match(/.{1,4}/g)?.join(" ") || clean;
  };

  useEffect(() => {
    if (!isOpen) {
      wipeSensitiveFields();
      setSavedMaskedSummary(null);
      setEarningsData(null);
      setToast(null);
      return;
    }

    const userId =
      user?.id ||
      userProfile?.id ||
      userProfile?.username ||
      "00000000-0000-0000-0000-000000000001";

    const loadMaskedSummary = async () => {
      setIsLoading(true);
      try {
        const [profileRes, earningsRes] = await Promise.all([
          fetch(
            `${API_BASE}/api/v1/payments/payout-profile?user_id=${encodeURIComponent(
              userId
            )}`
          ),
          fetch(
            `${API_BASE}/api/v1/payments/earnings?teacher_id=${encodeURIComponent(
              userId
            )}`
          ),
        ]);

        if (profileRes.ok) {
          const data = await profileRes.json();
          if (data.has_profile && data.profile) {
            const prof = data.profile;
            const resolvedCode = normalizePayoutCountryCode(
              prof.country_code || prof.country,
              language
            );
            const isResolvedTr = resolvedCode === "TR";
            const resolvedMethod: "tr_iban" | "intl_bank" | "wise_payoneer" =
              isResolvedTr
                ? "tr_iban"
                : prof.payout_method === "wise_payoneer"
                ? "wise_payoneer"
                : "intl_bank";

            setCountryCode(resolvedCode);
            setPayoutMethod(resolvedMethod);
            setAccountType(prof.account_type === "company" ? "company" : "individual");
            setFullName(prof.legal_full_name || prof.full_name || "");
            setSwiftBic(!isResolvedTr ? prof.swift_bic || "" : "");
            setPayoutEmail(!isResolvedTr ? prof.payout_email || "" : "");

            setSavedMaskedSummary({
              countryCode: resolvedCode,
              payoutMethod: resolvedMethod,
              fullName: prof.legal_full_name || prof.full_name || "",
              maskedIban: prof.iban || prof.payout_email || "Wise / Payoneer / Stripe",
              maskedIdentity:
                isResolvedTr && prof.identity_number
                  ? String(prof.identity_number)
                  : undefined,
              payoutEmail: prof.payout_email || undefined,
            });
          } else {
            const suggested = detectSuggestedCountryCode(language);
            setCountryCode(suggested);
            setPayoutMethod(suggested === "TR" ? "tr_iban" : "intl_bank");
            setSavedMaskedSummary(null);
          }
        }

        if (earningsRes.ok) {
          const eData = await earningsRes.json();
          setEarningsData({
            total_gross_revenue: eData.total_gross_revenue || 0,
            total_teacher_payout: eData.total_teacher_payout || 0,
            currency: eData.currency || "TRY",
          });
        }
      } catch (err) {
        console.warn("[PayoutSetupModal] Hakediş özeti yüklenemedi:", err);
      } finally {
        setIsLoading(false);
      }
    };

    loadMaskedSummary();
  }, [isOpen, user?.id, userProfile?.id, userProfile?.username, language, wipeSensitiveFields]);

  if (!isOpen) return null;

  const selectedCountry = getCountryCurrencyInfo(countryCode, language);
  const isTr = selectedCountry.code === "TR";
  const displayCurrency = selectedCountry.displayCurrency;
  const needsSettlementNote =
    selectedCountry.displayCurrency !== selectedCountry.settlementCurrency;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setToast(null);

    if (!fullName.trim()) {
      setToast({
        type: "error",
        text: t("payout_err_name", "Yasal Ad Soyad alanı zorunludur."),
      });
      return;
    }

    const userId =
      user?.id ||
      userProfile?.id ||
      userProfile?.username ||
      "00000000-0000-0000-0000-000000000001";

    const payload: Record<string, any> = {
      user_id: userId,
      country: selectedCountry.code,
      country_code: selectedCountry.code,
      payout_method: isTr ? "tr_iban" : payoutMethod,
      account_type: isTr ? accountType : "individual",
      full_name: fullName.trim(),
      legal_full_name: fullName.trim(),
    };

    if (isTr) {
      const cleanId = identityNumber.replace(/\D/g, "");
      if (!cleanId && savedMaskedSummary?.maskedIdentity) {
        payload.identity_number = savedMaskedSummary.maskedIdentity;
      } else {
        if (accountType === "individual" && cleanId.length !== 11) {
          setToast({
            type: "error",
            text: t("payout_err_tckn", "Bireysel hesaplar için 11 haneli T.C. Kimlik Numarası (TCKN) giriniz."),
          });
          return;
        }
        if (accountType === "company" && cleanId.length !== 10) {
          setToast({
            type: "error",
            text: t("payout_err_vkn", "Şirket / Serbest Meslek hesapları için 10 haneli Vergi Numarası (VKN) giriniz."),
          });
          return;
        }
        payload.identity_number = cleanId;
      }

      const cleanIban = iban.replace(/\s+/g, "").toUpperCase();
      if (!cleanIban && savedMaskedSummary?.maskedIban?.startsWith("TR")) {
        payload.iban = savedMaskedSummary.maskedIban;
      } else {
        if (!/^TR[0-9A-Z]{24}$/.test(cleanIban)) {
          setToast({
            type: "error",
            text: t("payout_err_tr_iban", "Lütfen TR ile başlayan 26 haneli geçerli bir IBAN numarası giriniz."),
          });
          return;
        }
        payload.iban = cleanIban;
      }
      payload.swift_bic = null;
      payload.payout_email = null;
    } else {
      // Uluslararası kullanıcılar için TCKN / VKN kesinlikle istenmez
      payload.identity_number = null;
      if (payoutMethod === "wise_payoneer") {
        const cleanEmail = payoutEmail.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          setToast({
            type: "error",
            text: t("payout_err_email", "Lütfen geçerli bir Wise / Payoneer / Stripe e-posta adresi giriniz."),
          });
          return;
        }
        payload.payout_email = cleanEmail;
        payload.iban = "";
        payload.swift_bic = null;
      } else {
        const cleanIban = iban.replace(/\s+/g, "").toUpperCase();
        if (
          !cleanIban &&
          savedMaskedSummary?.maskedIban &&
          !savedMaskedSummary.maskedIban.startsWith("TR") &&
          !savedMaskedSummary.maskedIban.includes("@")
        ) {
          payload.iban = savedMaskedSummary.maskedIban;
        } else {
          if (!/^[A-Z]{2}[0-9A-Z]{13,32}$/.test(cleanIban)) {
            setToast({
              type: "error",
              text: t("payout_err_intl_iban", "Lütfen geçerli bir uluslararası IBAN numarası giriniz (örn: DE89..., GB29...)."),
            });
            return;
          }
          payload.iban = cleanIban;
        }
        const cleanSwift = swiftBic.replace(/\s+/g, "").toUpperCase();
        if (cleanSwift && !/^[A-Z0-9]{8}([A-Z0-9]{3})?$/.test(cleanSwift)) {
          setToast({
            type: "error",
            text: t("payout_err_swift", "BIC / SWIFT kodu 8 veya 11 alfanümerik karakter olmalıdır."),
          });
          return;
        }
        payload.swift_bic = cleanSwift || null;
        payload.payout_email = null;
      }
    }

    setIsSaving(true);
    try {
      const res = await fetch(`${API_BASE}/api/v1/payments/payout-profile`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const resData = await res.json().catch(() => ({}));
        const prof = resData?.profile || {};
        const displayIban =
          prof.iban ||
          prof.payout_email ||
          (isTr ? maskIban(payload.iban) : payload.payout_email || maskIban(payload.iban));
        const maskedId = isTr ? prof.identity_number || undefined : undefined;
        setSavedMaskedSummary({
          countryCode,
          payoutMethod: isTr ? "tr_iban" : payoutMethod,
          fullName: fullName.trim(),
          maskedIban: displayIban,
          maskedIdentity: maskedId,
          payoutEmail: prof.payout_email || undefined,
        });
        setIdentityNumber("");
        setIban("");
        setToast({
          type: "success",
          text: t("payout_saved_ok", "Hakediş profiliniz güvenli şekilde kaydedildi."),
        });
        onSaved?.({ maskedIban: displayIban, maskedIdentity: maskedId });
      } else {
        const err = await res.json().catch(() => ({}));
        setToast({
          type: "error",
          text: err.detail || t("cls_pay_err_save", "Kaydedilirken bir hata oluştu."),
        });
      }
    } catch {
      setToast({
        type: "error",
        text: t("cls_pay_err_conn", "Sunucuya bağlanılamadı. Lütfen tekrar deneyin."),
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[115] flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-md animate-in fade-in duration-150 overflow-y-auto"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        data-testid="payout-setup-modal"
        className="relative w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100 my-auto"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="absolute -top-24 -right-24 w-56 h-56 rounded-full bg-emerald-500/15 blur-3xl pointer-events-none" />

        {/* Başlık */}
        <div className="relative z-10 flex items-center justify-between px-6 pt-6 pb-4 border-b border-emerald-200/80 dark:border-slate-800/80 bg-emerald-50/70 dark:bg-emerald-950/20">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-700 dark:text-emerald-400">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-slate-900 dark:text-white font-extrabold text-lg tracking-tight">
                {t("payout_form_title", "Hakediş Profili Formu")}
              </h2>
              <p className="text-slate-600 dark:text-slate-400 font-medium text-xs">
                {t("cls_pay_sub", "Ücretli ders gelirleriniz için şifreli ödeme profili")}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white transition cursor-pointer"
            aria-label={t("close", "Kapat")}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="relative z-10 p-6 space-y-4">
          {isLoading ? (
            <div className="p-4 rounded-2xl bg-slate-100 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-600 dark:text-emerald-400" />
              <span>{t("cls_pay_checking", "Ödeme profili kontrol ediliyor...")}</span>
            </div>
          ) : (
            savedMaskedSummary && (
              <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-500/30 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5" />
                    <span>{t("cls_pay_masked_hdr", "Kayıtlı Korumalı Profil (Maskeli)")}</span>
                  </span>
                  {earningsData && (
                    <span className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                      <TrendingUp className="w-3 h-3" />
                      Net: {earningsData.total_teacher_payout} {displayCurrency}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-white dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                      {savedMaskedSummary.countryCode === "TR"
                        ? t("payout_tr_iban_label", "TR IBAN Numarası")
                        : savedMaskedSummary.payoutMethod === "wise_payoneer"
                        ? t("payout_method_wise", "Wise / Payoneer / Stripe")
                        : t("payout_intl_iban_label", "Uluslararası IBAN")}
                    </span>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300 tracking-wider truncate block">
                      {savedMaskedSummary.maskedIban}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                      {t("payout_legal_name", "Yasal Ad Soyad")}
                    </span>
                    <span className="font-bold text-indigo-700 dark:text-indigo-300 truncate block">
                      {savedMaskedSummary.fullName || "—"}
                    </span>
                  </div>
                </div>
              </div>
            )
          )}

          {/* Ülke / Bölge Açılır Kutusu (Country Dropdown) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="payout-modal-country-select"
                className="text-xs text-slate-700 dark:text-slate-300 font-semibold flex items-center gap-1.5"
              >
                <Globe className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>{t("payout_region_label", "Ülke / Bölge")}</span>
              </label>
              <span className="px-2 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-500/20 border border-indigo-300 dark:border-indigo-500/40 text-[10px] font-mono font-bold text-indigo-800 dark:text-indigo-200">
                {selectedCountry.displayCurrency}
              </span>
            </div>
            <select
              id="payout-modal-country-select"
              value={selectedCountry.code}
              onChange={(e) => {
                const nextCode = e.target.value;
                setCountryCode(nextCode);
                if (nextCode === "TR") {
                  setPayoutMethod("tr_iban");
                } else if (payoutMethod === "tr_iban") {
                  setPayoutMethod("intl_bank");
                }
                setToast(null);
              }}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none cursor-pointer"
            >
              {PAYOUT_COUNTRIES.map((country) => (
                <option key={country.code} value={country.code}>
                  {country.flag} {country.name} ({country.displayCurrency})
                </option>
              ))}
            </select>

            {needsSettlementNote && (
              <div className="px-3 py-2 rounded-xl bg-sky-50 dark:bg-sky-950/35 border border-sky-200 dark:border-sky-500/35 text-[11px] font-medium text-sky-900 dark:text-sky-200 leading-snug">
                ℹ️{" "}
                {t(
                  "payout_settlement_currency_notice",
                  "Yerel para birimi ({local}) gösterim içindir; uluslararası ödemeler/aktarımlar {settlement} üzerinden işlenir.",
                  {
                    local: selectedCountry.displayCurrency,
                    settlement: selectedCountry.settlementCurrency,
                  }
                )}
              </div>
            )}
          </div>

          {isTr ? (
            <>
              {/* Hesap Türü */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAccountType("individual")}
                  className={`p-2.5 rounded-xl border text-left transition cursor-pointer flex items-center gap-2 ${
                    accountType === "individual"
                      ? "bg-indigo-600 border-indigo-600 text-white shadow-sm ring-2 ring-indigo-500/35 font-semibold"
                      : "bg-slate-50 border-slate-300 text-slate-800 hover:border-indigo-400 dark:bg-slate-950 dark:border-slate-800 dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  <User
                    className={`w-4 h-4 shrink-0 ${
                      accountType === "individual"
                        ? "text-white"
                        : "text-indigo-600 dark:text-indigo-400"
                    }`}
                  />
                  <span className="text-xs font-bold">{t("payout_acct_individual", "Bireysel (TCKN)")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAccountType("company")}
                  className={`p-2.5 rounded-xl border text-left transition cursor-pointer flex items-center gap-2 ${
                    accountType === "company"
                      ? "bg-indigo-600 border-indigo-600 text-white shadow-sm ring-2 ring-indigo-500/35 font-semibold"
                      : "bg-slate-50 border-slate-300 text-slate-800 hover:border-indigo-400 dark:bg-slate-950 dark:border-slate-800 dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  <Building2
                    className={`w-4 h-4 shrink-0 ${
                      accountType === "company"
                        ? "text-white"
                        : "text-indigo-600 dark:text-indigo-400"
                    }`}
                  />
                  <span className="text-xs font-bold">{t("payout_acct_company", "Şirket / Serbest Meslek (VKN)")}</span>
                </button>
              </div>

              {/* Yasal Ad Soyad */}
              <div className="space-y-1">
                <label className="text-xs text-slate-700 dark:text-slate-300 font-semibold block">
                  {t("payout_legal_name", "Yasal Ad Soyad")}{" "}
                  <span className="font-normal text-slate-500">
                    {t("payout_legal_name_tr_hint", "(IBAN ile eşleşen ad)")}
                  </span>
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Ahmet Yılmaz"
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none"
                />
              </div>

              {/* TCKN / VKN */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs text-slate-700 dark:text-slate-300 font-semibold">
                    {accountType === "company"
                      ? t("payout_vkn_label", "Vergi Numarası (VKN)")
                      : t("payout_tckn_label", "T.C. Kimlik Numarası (TCKN)")}
                  </label>
                  <span className="text-[10px] text-slate-500">
                    {savedMaskedSummary?.maskedIdentity
                      ? `${t("payout_saved_masked", "Kayıtlı:")} ${savedMaskedSummary.maskedIdentity}`
                      : accountType === "company"
                      ? t("payout_vkn_digits", "10 hane VKN")
                      : t("payout_tckn_digits", "11 hane TCKN")}
                  </span>
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={accountType === "company" ? 10 : 11}
                  value={identityNumber}
                  onChange={(e) => setIdentityNumber(e.target.value.replace(/\D/g, ""))}
                  placeholder={
                    savedMaskedSummary?.maskedIdentity ||
                    (accountType === "company" ? "1234567890" : "12345678901")
                  }
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-3.5 py-2.5 text-xs font-mono tracking-wider text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none"
                />
              </div>

              {/* TR IBAN */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs text-slate-700 dark:text-slate-300 font-semibold">
                    {t("payout_tr_iban_label", "TR IBAN Numarası")}
                  </label>
                  <span className="text-[10px] text-slate-500">
                    {t("payout_tr_iban_hint", "TR ile başlar (26 hane)")}
                  </span>
                </div>
                <input
                  type="text"
                  value={iban}
                  onChange={(e) => setIban(formatIbanInput(e.target.value, true))}
                  placeholder={
                    savedMaskedSummary?.maskedIban?.startsWith("TR")
                      ? savedMaskedSummary.maskedIban
                      : "TR00 0000 0000 0000 0000 0000 00"
                  }
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-xs font-mono tracking-widest uppercase text-emerald-800 dark:text-emerald-300 placeholder-slate-400 focus:outline-none"
                />
              </div>
            </>
          ) : (
            <>
              {/* Uluslararası Ödeme Yöntemi */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPayoutMethod("intl_bank")}
                  className={`p-2.5 rounded-xl border text-left transition cursor-pointer flex items-center gap-2 ${
                    payoutMethod !== "wise_payoneer"
                      ? "bg-indigo-600 border-indigo-600 text-white shadow-sm ring-2 ring-indigo-500/35 font-semibold"
                      : "bg-slate-50 border-slate-300 text-slate-800 hover:border-indigo-400 dark:bg-slate-950 dark:border-slate-800 dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  <Landmark
                    className={`w-4 h-4 shrink-0 ${
                      payoutMethod !== "wise_payoneer"
                        ? "text-white"
                        : "text-indigo-600 dark:text-indigo-400"
                    }`}
                  />
                  <span className="text-xs font-bold">
                    {t("payout_method_intl_bank", "Uluslararası Banka (IBAN / SWIFT)")}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setPayoutMethod("wise_payoneer")}
                  className={`p-2.5 rounded-xl border text-left transition cursor-pointer flex items-center gap-2 ${
                    payoutMethod === "wise_payoneer"
                      ? "bg-indigo-600 border-indigo-600 text-white shadow-sm ring-2 ring-indigo-500/35 font-semibold"
                      : "bg-slate-50 border-slate-300 text-slate-800 hover:border-indigo-400 dark:bg-slate-950 dark:border-slate-800 dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  <Mail
                    className={`w-4 h-4 shrink-0 ${
                      payoutMethod === "wise_payoneer"
                        ? "text-white"
                        : "text-emerald-600 dark:text-emerald-400"
                    }`}
                  />
                  <span className="text-xs font-bold">
                    {t("payout_method_wise", "Wise / Payoneer / Stripe")}
                  </span>
                </button>
              </div>

              {/* Yasal Ad Soyad */}
              <div className="space-y-1">
                <label className="text-xs text-slate-700 dark:text-slate-300 font-semibold block">
                  {t("payout_legal_name", "Yasal Ad Soyad")}
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Jane Doe"
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none"
                />
              </div>

              {payoutMethod === "wise_payoneer" ? (
                <div className="space-y-1">
                  <label className="text-xs text-slate-700 dark:text-slate-300 font-semibold block">
                    {t("payout_email_label", "Hesap E-posta Adresi")}
                  </label>
                  <input
                    type="email"
                    required
                    value={payoutEmail}
                    onChange={(e) => setPayoutEmail(e.target.value)}
                    placeholder="payout@example.com"
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none"
                  />
                </div>
              ) : (
                <>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs text-slate-700 dark:text-slate-300 font-semibold">
                        {t("payout_intl_iban_label", "Uluslararası IBAN")}
                      </label>
                      <span className="text-[10px] text-slate-500">
                        {t("payout_intl_iban_hint", "Örn: DE89..., GB29...")}
                      </span>
                    </div>
                    <input
                      type="text"
                      value={iban}
                      onChange={(e) => setIban(formatIbanInput(e.target.value, false))}
                      placeholder="DE89 3704 0044 0532 0130 00"
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-xs font-mono tracking-widest uppercase text-emerald-800 dark:text-emerald-300 placeholder-slate-400 focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs text-slate-700 dark:text-slate-300 font-semibold">
                        {t("payout_swift_label", "BIC / SWIFT Kodu")}
                      </label>
                      <span className="text-[10px] text-slate-500">
                        {t("ev_create_optional", "İsteğe Bağlı")}
                      </span>
                    </div>
                    <input
                      type="text"
                      maxLength={11}
                      value={swiftBic}
                      onChange={(e) =>
                        setSwiftBic(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))
                      }
                      placeholder="COBADEFFXXX"
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 rounded-xl px-3.5 py-2.5 text-xs font-mono tracking-wider uppercase text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none"
                    />
                  </div>
                </>
              )}
            </>
          )}

          <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80 flex items-center gap-2.5 text-[11px] text-slate-600 dark:text-slate-400">
            <Shield className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>
              {isTr
                ? t("payout_encrypted_hint_tr", "Şifreli IBAN & Kimlik Doğrulaması")
                : t("payout_encrypted_hint_intl", "Şifreli Küresel Ödeme Profili")}
            </span>
          </div>

          {toast && (
            <div
              className={`p-3 rounded-xl text-xs font-bold animate-in fade-in flex items-center justify-center gap-2 ${
                toast.type === "success"
                  ? "bg-emerald-500/15 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300"
                  : "bg-rose-500/15 border border-rose-500/30 text-rose-800 dark:text-rose-300"
              }`}
            >
              {toast.type === "success" ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <AlertCircle className="w-4 h-4" />
              )}
              <span>{toast.text}</span>
            </div>
          )}

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={handleClose}
              disabled={isSaving}
              className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold transition cursor-pointer"
            >
              {savedMaskedSummary ? t("close", "Kapat") : t("cancel", "Vazgeç")}
            </button>
            <button
              type="submit"
              disabled={isSaving || !fullName.trim()}
              className="px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-40 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-lg shadow-emerald-600/30 cursor-pointer active:scale-95"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{t("payout_btn_saving", "Kaydediliyor...")}</span>
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>{t("payout_btn_save_update", "Kaydet / Güncelle")}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
