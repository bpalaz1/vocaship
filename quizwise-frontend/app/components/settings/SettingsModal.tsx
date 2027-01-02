"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  X,
  User,
  Check,
  Loader2,
  Sparkles,
  AtSign,
  Palette,
  Globe,
  BookOpen,
  Target,
  Volume2,
  Gauge,
  Moon,
  Sun,
  Lock,
  KeyRound,
  CheckCircle2,
  CreditCard,
  Building2,
  Shield,
  TrendingUp,
  Clock,
  AlertCircle,
  Trophy,
  Landmark,
  Mail,
  Copy,
  Info,
  ExternalLink,
} from "lucide-react";
import { VocaShipMark } from "../brand/VocaShipLogo";
import { useAuth } from "../../context/AuthContext";
import { useProfile } from "../../context/ProfileContext";
import { useAppTheme } from "../../context/ThemeContext";
import { useLanguage, AVAILABLE_LANGUAGES, Language } from "../../context/LanguageContext";
import { usePersona } from "../../context/PersonaContext";
import { API_BASE } from "../../config";
import AvatarPickerModal from "../profile/AvatarPickerModal";
import { getInitials, isImageAvatarUrl } from "../../utils/avatarHelper";
import { NEURAL_VOICES, setStoredNeuralVoice, getLocalizedNeuralVoice } from "../../utils/ttsVoices";
import {
  PAYOUT_COUNTRIES,
  detectSuggestedCountryCode,
  dispatchCountryChangeEvent,
  getCountryCurrencyInfo,
  getStoredProfileCountryCode,
  normalizePayoutCountryCode,
} from "../../utils/countries";

export interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: "profile" | "learning" | "audio_theme" | "payout" | "about";
}

export default function SettingsModal({ isOpen, onClose, initialTab }: SettingsModalProps) {
  const { user } = useAuth();
  const { userProfile, updateProfile, setLeaderboardOptIn } = useProfile();
  const { setAppTheme } = useAppTheme();
  const { language, setLanguage, t } = useLanguage();
  const { selectedCharacter, setSelectedCharacter } = usePersona();

  // Aktif Sekme (1: Profil, 2: Öğrenme, 3: Ses & Görünüm, 4: Ödeme & Hakediş, 5: Hakkında)
  const [activeTab, setActiveTab] = useState<"profile" | "learning" | "audio_theme" | "payout" | "about">("profile");

  // Sekme 1: Profil & Kimlik Form Durumları
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [selectedAvatar, setSelectedAvatar] = useState("");
  const [isAvatarPickerOpen, setIsAvatarPickerOpen] = useState(false);
  const [leaderboardOptIn, setLeaderboardOptInLocal] = useState<boolean>(
    Boolean(userProfile.leaderboard_opt_in)
  );
  const [isTogglingLeaderboard, setIsTogglingLeaderboard] = useState(false);

  // Şifre Değiştirme Alt Formu
  const [showPasswordChange, setShowPasswordChange] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordToast, setPasswordToast] = useState<string | null>(null);

  // Sekme 2: Öğrenme & Dil Tercihleri
  const [selectedLang, setSelectedLang] = useState<Language>(language || "tr");
  const [studyLevel, setStudyLevel] = useState<string>(userProfile.study_level || "B1");
  const [dailyGoal, setDailyGoal] = useState<number>(userProfile.daily_goal || 20);

  // Sekme 3: Ses & Görünüm Tercihleri
  const [voiceTone, setVoiceTone] = useState<string>(() => {
    if (typeof window !== "undefined") {
      const stored = localStorage.getItem("vocaship_neural_voice");
      if (stored) return stored;
    }
    return (
      userProfile.tts_voice || (selectedCharacter === "alex_adult" ? "en-US-GuyNeural" : "en-US-JennyNeural")
    );
  });
  const [playbackSpeed, setPlaybackSpeed] = useState<string>(userProfile.tts_speed || "1.0x");
  const [themeMode, setThemeMode] = useState<"dark" | "ocean" | "light">(userProfile.theme || "dark");

  const [isSaving, setIsSaving] = useState(false);
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const [supportEmailCopied, setSupportEmailCopied] = useState(false);
  const [hostReputation, setHostReputation] = useState<{
    managedCount: number;
    avgRating: number;
    ratingCount: number;
  } | null>(null);

  useEffect(() => {
    if (!isOpen || activeTab !== "profile") return;
    const uid = String(user?.id || userProfile?.id || "").trim();
    if (!uid) return;
    let cancelled = false;
    fetch(`${API_BASE}/api/v1/events/my-events?user_id=${encodeURIComponent(uid)}`, {
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelled || !json) return;
        const evs = Array.isArray(json.events) ? json.events : [];
        const first = evs[0];
        const rawAvg = Number(first?.host_rating);
        const rawCnt = Number(first?.host_rating_count);
        setHostReputation({
          managedCount: Math.max(evs.length, Number(json.count || 0)),
          avgRating: Number.isFinite(rawAvg) && rawAvg > 0 ? rawAvg : 0,
          ratingCount: Number.isFinite(rawCnt) && rawCnt > 0 ? Math.floor(rawCnt) : 0,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeTab, user?.id, userProfile?.id]);

  const handleCopySupportEmail = async () => {
    try {
      await navigator.clipboard.writeText("info@vocaship.com");
      setSupportEmailCopied(true);
      setTimeout(() => setSupportEmailCopied(false), 2000);
    } catch { }
  };

  // Sekme 4: Ödeme & Hakediş Profili ve Ödemeler (Ülke Bazlı Para Birimi & Form)
  const [payoutCountryCode, setPayoutCountryCode] = useState<string>(() =>
    userProfile.country_code || getStoredProfileCountryCode() || detectSuggestedCountryCode(language)
  );
  const [payoutMethod, setPayoutMethod] = useState<"tr_iban" | "intl_bank" | "wise_payoneer">(() =>
    (userProfile.country_code || getStoredProfileCountryCode() || detectSuggestedCountryCode(language)) === "TR"
      ? "tr_iban"
      : "intl_bank"
  );
  const [accountType, setAccountType] = useState<"individual" | "company">("individual");
  const [legalFullName, setLegalFullName] = useState("");
  const [identityNumber, setIdentityNumber] = useState("");
  const [savedMaskedIdentity, setSavedMaskedIdentity] = useState("");
  const [payoutIban, setPayoutIban] = useState("");
  const [savedMaskedIban, setSavedMaskedIban] = useState("");
  const [swiftBic, setSwiftBic] = useState("");
  const [payoutEmail, setPayoutEmail] = useState("");
  const [subMerchantKey, setSubMerchantKey] = useState("");
  const [payoutLoading, setPayoutLoading] = useState(false);
  const [payoutSaving, setPayoutSaving] = useState(false);
  const [payoutToast, setPayoutToast] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [payoutSummary, setPayoutSummary] = useState<{
    total_pending_amount: number;
    total_paid_amount: number;
    currency: string;
    scheduled_payouts: any[];
    paid_payouts: any[];
  } | null>(null);

  const payoutUserId =
    user?.id ||
    userProfile?.id ||
    userProfile?.username ||
    "00000000-0000-0000-0000-000000000001";

  const formatPayoutIbanInput = (val: string) => {
    const clean = val.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (clean.length > 34) return clean.slice(0, 34).match(/.{1,4}/g)?.join(" ") || clean.slice(0, 34);
    return clean.match(/.{1,4}/g)?.join(" ") || clean;
  };

  const loadPayoutData = useCallback(async () => {
    setPayoutLoading(true);
    try {
      const [profileRes, payoutsRes] = await Promise.all([
        fetch(`${API_BASE}/api/v1/payments/payout-profile?user_id=${encodeURIComponent(payoutUserId)}`),
        fetch(`${API_BASE}/api/v1/payments/payouts?teacher_id=${encodeURIComponent(payoutUserId)}`),
      ]);
      if (profileRes.ok) {
        const pData = await profileRes.json();
        if (pData?.has_profile && pData.profile) {
          const prof = pData.profile;
          const resolvedCode = normalizePayoutCountryCode(
            prof.country_code || prof.country,
            language
          );
          const isTr = resolvedCode === "TR";
          setPayoutCountryCode(resolvedCode);
          const resolvedMethod = isTr
            ? "tr_iban"
            : prof.payout_method === "wise_payoneer"
              ? "wise_payoneer"
              : "intl_bank";
          setPayoutMethod(resolvedMethod);
          setAccountType(prof.account_type === "company" ? "company" : "individual");
          setLegalFullName(prof.legal_full_name || prof.full_name || "");
          // Backend maskeli döndürdüğü için mevcut maskeli özeti sakla, inputu temiz bırak
          setSavedMaskedIdentity(isTr && prof.identity_number ? String(prof.identity_number) : "");
          setIdentityNumber("");
          setSavedMaskedIban(prof.iban ? String(prof.iban) : "");
          setPayoutIban("");
          setSwiftBic(!isTr && prof.swift_bic ? String(prof.swift_bic) : "");
          setPayoutEmail(!isTr && prof.payout_email ? String(prof.payout_email) : "");
          setSubMerchantKey(prof.sub_merchant_key || "");
        } else {
          const suggested = detectSuggestedCountryCode(language);
          setPayoutCountryCode(suggested);
          setPayoutMethod(suggested === "TR" ? "tr_iban" : "intl_bank");
          setSavedMaskedIdentity("");
          setSavedMaskedIban("");
        }
      }
      if (payoutsRes.ok) {
        const sData = await payoutsRes.json();
        setPayoutSummary({
          total_pending_amount: Number(sData.total_pending_amount ?? sData.pending_balance ?? 0),
          total_paid_amount: Number(sData.total_paid_amount ?? sData.paid_balance ?? 0),
          currency: sData.currency || getCountryCurrencyInfo(payoutCountryCode, language).displayCurrency,
          scheduled_payouts: Array.isArray(sData.scheduled_payouts) ? sData.scheduled_payouts : [],
          paid_payouts: Array.isArray(sData.paid_payouts) ? sData.paid_payouts : [],
        });
      }
    } catch (err) {
      console.warn("[SettingsModal] Hakediş verisi yüklenemedi:", err);
    } finally {
      setPayoutLoading(false);
    }
  }, [payoutUserId, language]);

  useEffect(() => {
    if (isOpen && activeTab === "payout") {
      loadPayoutData();
    }
  }, [isOpen, activeTab, loadPayoutData]);

  // Modal her açıldığında mevcut değerleri forma doldur (localStorage + ProfileContext)
  useEffect(() => {
    if (isOpen) {
      if (initialTab) {
        setActiveTab(initialTab);
      }
      let storedProfile: Record<string, any> = {};
      if (typeof window !== "undefined") {
        try {
          const scopedKey = userProfile.id ? `vocaship_profile_${userProfile.id}` : null;
          const raw = (scopedKey ? localStorage.getItem(scopedKey) : null) || localStorage.getItem("vocaship_profile");
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === "object") {
              storedProfile = parsed;
            }
          }
        } catch { }
      }

      const resolvedFullName = storedProfile.full_name ?? userProfile.full_name ?? "";
      const resolvedUsername = (storedProfile.username ?? userProfile.username ?? "").replace(/^@+/, "");
      const resolvedEmail = storedProfile.email ?? userProfile.email ?? "";

      setFullName(resolvedFullName);
      setUsername(resolvedUsername);
      setEmail(resolvedEmail);
      setEmailError(null);
      setSelectedAvatar(userProfile.avatar_url || storedProfile.avatar_url || "");
      const initialCountry =
        storedProfile.country_code ||
        userProfile.country_code ||
        getStoredProfileCountryCode() ||
        detectSuggestedCountryCode(language);
      setPayoutCountryCode(normalizePayoutCountryCode(initialCountry, language));
      if (normalizePayoutCountryCode(initialCountry, language) === "TR") {
        setPayoutMethod("tr_iban");
      } else {
        setPayoutMethod((prev) => (prev === "tr_iban" ? "intl_bank" : prev));
      }
      setLeaderboardOptInLocal(
        typeof userProfile.leaderboard_opt_in === "boolean"
          ? userProfile.leaderboard_opt_in
          : Boolean(storedProfile.leaderboard_opt_in)
      );
      setSelectedLang(language || "tr");
      const storedLevel =
        (typeof window !== "undefined" ? localStorage.getItem("vocaship_target_level") : null) ||
        storedProfile.targetLevel ||
        storedProfile.target_level ||
        storedProfile.study_level ||
        userProfile.targetLevel ||
        userProfile.target_level ||
        userProfile.study_level ||
        "B1";
      setStudyLevel(storedLevel);
      setDailyGoal(storedProfile.daily_goal || userProfile.daily_goal || 20);
      const currentStoredVoice =
        (typeof window !== "undefined" ? localStorage.getItem("vocaship_neural_voice") : null) ||
        userProfile.tts_voice ||
        (selectedCharacter === "alex_adult" ? "en-US-GuyNeural" : "en-US-JennyNeural");
      setVoiceTone(currentStoredVoice);
      setPlaybackSpeed(storedProfile.tts_speed || userProfile.tts_speed || "1.0x");
      const currentStoredTheme = (typeof window !== "undefined"
        ? (localStorage.getItem("vocaship_app_theme") || localStorage.getItem("vocaship_reader_theme"))
        : null) as "dark" | "ocean" | "light" | null;
      setThemeMode(
        currentStoredTheme === "light" || currentStoredTheme === "ocean" || currentStoredTheme === "dark"
          ? currentStoredTheme
          : storedProfile.theme || userProfile.theme || "dark"
      );
      setSuccessToast(null);
      setShowPasswordChange(false);
      setNewPassword("");
      setConfirmPassword("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialTab]);

  // Avatar seçiciden veya başka bir kaynaktan userProfile.avatar_url güncellendiğinde yerel state'i senkronize tut
  useEffect(() => {
    if (isOpen && userProfile.avatar_url) {
      setSelectedAvatar(userProfile.avatar_url);
    }
  }, [isOpen, userProfile.avatar_url]);

  if (!isOpen) return null;

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!username.trim()) return;

    const trimmedEmail = email.trim();
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setActiveTab("profile");
      setEmailError(t("settings_email_invalid", "Lütfen geçerli bir e-posta adresi girin."));
      return;
    }
    setEmailError(null);

    setIsSaving(true);
    setSuccessToast(null);

    try {
      // 1. Ülke -> Saat Dilimi / Para Birimi / Varsayılan Dil hesapla
      const selectedCountryInfo = getCountryCurrencyInfo(payoutCountryCode, language);
      const prevCountryCode = userProfile.country_code || getStoredProfileCountryCode() || "";
      const countryChanged = selectedCountryInfo.code !== prevCountryCode;
      const userExplicitlyChangedLang = selectedLang !== language;

      // 2. Ses Tercihini PersonaContext ile eşitle
      if (voiceTone === "en-US-GuyNeural" && selectedCharacter !== "alex_adult") {
        setSelectedCharacter("alex_adult");
      } else if (voiceTone === "en-US-JennyNeural" && selectedCharacter !== "sparky_kid") {
        setSelectedCharacter("sparky_kid");
      }

      // 3. ProfileContext & Backend Profil Güncellemesi (Tek Doğruluk Kaynağı)
      await updateProfile({
        full_name: fullName.trim() || username.trim(),
        username: username.trim().replace(/^@+/, ""),
        email: trimmedEmail || userProfile.email,
        avatar_url: selectedAvatar,
        country_code: selectedCountryInfo.code,
        timezone: selectedCountryInfo.timezone,
        currency: selectedCountryInfo.displayCurrency,
        study_level: studyLevel,
        target_level: studyLevel,
        targetLevel: studyLevel,
        level: studyLevel,
        daily_goal: dailyGoal,
        tts_voice: voiceTone,
        tts_speed: playbackSpeed,
        theme: themeMode,
        leaderboard_opt_in: leaderboardOptIn,
      });

      // Dil senkronizasyonu: Kullanıcı Öğrenme sekmesinde dili manuel değiştirdiyse o geçerli olur;
      // yalnızca ülkeyi değiştirdiyse ilgili ülkenin varsayılan diline geçilir.
      if (userExplicitlyChangedLang) {
        setLanguage(selectedLang);
      } else if (countryChanged) {
        setLanguage(selectedCountryInfo.defaultLang);
        setSelectedLang(selectedCountryInfo.defaultLang);
      }

      // Küresel Nöral Sesi ve Çalışma Seviyesini Kaydet ve Senkronize Et
      if (typeof window !== "undefined") {
        setStoredNeuralVoice(voiceTone);
        try {
          localStorage.setItem("vocaship_target_level", studyLevel);
        } catch { }
        window.dispatchEvent(new Event("vocaship-profile-updated"));
      }

      // Küresel Tema Uygula ve Senkronize Et
      setAppTheme(themeMode);

      // 4. Şifre değiştirildiyse bilgilendir
      if (showPasswordChange && newPassword) {
        if (newPassword !== confirmPassword) {
          setPasswordToast(t("settings_pw_mismatch"));
          setIsSaving(false);
          return;
        }
        if (newPassword.length < 6) {
          setPasswordToast(t("settings_pw_short"));
          setIsSaving(false);
          return;
        }
        setPasswordToast(t("settings_pw_updated"));
      }

      setSuccessToast(t("settings_saved_toast"));
      setTimeout(() => {
        setSuccessToast(null);
        onClose();
      }, 1000);
    } catch (err) {
      console.warn("[SettingsModal] Kaydetme hatası:", err);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSavePayoutProfile = async () => {
    setPayoutToast(null);
    if (!legalFullName.trim()) {
      setPayoutToast({
        type: "error",
        text: t("payout_err_name", "Yasal Ad Soyad alanı zorunludur."),
      });
      return;
    }

    const isTr = payoutCountryCode === "TR";
    let requestBody: Record<string, any> = {
      user_id: payoutUserId,
      country: payoutCountryCode,
      country_code: payoutCountryCode,
      payout_method: isTr ? "tr_iban" : payoutMethod,
      account_type: isTr ? accountType : "individual",
      legal_full_name: legalFullName.trim(),
      full_name: legalFullName.trim(),
    };

    if (isTr) {
      const cleanId = identityNumber.replace(/\D/g, "");
      if (!cleanId && savedMaskedIdentity) {
        requestBody.identity_number = savedMaskedIdentity;
      } else {
        if (accountType === "individual" && cleanId.length !== 11) {
          setPayoutToast({
            type: "error",
            text: t("payout_err_tckn", "Bireysel hesaplar için 11 haneli T.C. Kimlik Numarası (TCKN) giriniz."),
          });
          return;
        }
        if (accountType === "company" && cleanId.length !== 10) {
          setPayoutToast({
            type: "error",
            text: t("payout_err_vkn", "Şirket / Serbest Meslek hesapları için 10 haneli Vergi Numarası (VKN) giriniz."),
          });
          return;
        }
        requestBody.identity_number = cleanId;
      }

      const cleanIban = payoutIban.replace(/\s+/g, "").toUpperCase();
      if (!cleanIban && savedMaskedIban && savedMaskedIban.startsWith("TR")) {
        requestBody.iban = savedMaskedIban;
      } else {
        if (!/^TR[0-9A-Z]{24}$/.test(cleanIban)) {
          setPayoutToast({
            type: "error",
            text: t("payout_err_tr_iban", "Lütfen TR ile başlayan 26 haneli geçerli bir IBAN numarası giriniz."),
          });
          return;
        }
        requestBody.iban = cleanIban;
      }
      requestBody.swift_bic = null;
      requestBody.payout_email = null;
    } else {
      // Uluslararası kullanıcılar için TCKN / VKN kesinlikle gönderilmez ve doğrulanmaz
      requestBody.identity_number = null;
      if (payoutMethod === "wise_payoneer") {
        const trimmedEmail = payoutEmail.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
          setPayoutToast({
            type: "error",
            text: t("payout_err_email", "Lütfen geçerli bir Wise / Payoneer / Stripe e-posta adresi giriniz."),
          });
          return;
        }
        requestBody.payout_email = trimmedEmail;
        requestBody.iban = "";
        requestBody.swift_bic = null;
      } else {
        const cleanIban = payoutIban.replace(/\s+/g, "").toUpperCase();
        if (!cleanIban && savedMaskedIban && !savedMaskedIban.startsWith("TR")) {
          requestBody.iban = savedMaskedIban;
        } else {
          if (!/^[A-Z]{2}[0-9A-Z]{13,32}$/.test(cleanIban)) {
            setPayoutToast({
              type: "error",
              text: t("payout_err_intl_iban", "Lütfen geçerli bir uluslararası IBAN numarası giriniz (örn: DE89..., GB29...)."),
            });
            return;
          }
          requestBody.iban = cleanIban;
        }
        const cleanSwift = swiftBic.replace(/\s+/g, "").toUpperCase();
        if (cleanSwift && !/^[A-Z0-9]{8}([A-Z0-9]{3})?$/.test(cleanSwift)) {
          setPayoutToast({
            type: "error",
            text: t("payout_err_swift", "BIC / SWIFT kodu 8 veya 11 alfanümerik karakter olmalıdır."),
          });
          return;
        }
        requestBody.swift_bic = cleanSwift || null;
        requestBody.payout_email = null;
      }
    }

    setPayoutSaving(true);
    try {
      const res = await fetch(`${API_BASE}/api/v1/payments/payout-profile`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || t("payout_err_save_generic", "Hakediş profili kaydedilemedi."));
      }
      const saveData = await res.json().catch(() => ({}));
      const syncedKey = saveData?.sub_merchant_key || saveData?.profile?.sub_merchant_key || "";
      if (syncedKey) {
        setSubMerchantKey(syncedKey);
      }
      // Seçili ülkeyi tüm uygulamaya tek doğruluk kaynağı olarak yansıt
      const savedCountryInfo = getCountryCurrencyInfo(payoutCountryCode, language);
      const prevCountry = userProfile.country_code || getStoredProfileCountryCode() || "";
      await updateProfile({
        country_code: savedCountryInfo.code,
        timezone: savedCountryInfo.timezone,
        currency: savedCountryInfo.displayCurrency,
      });
      if (savedCountryInfo.code === prevCountry) {
        dispatchCountryChangeEvent(savedCountryInfo);
      }
      setPayoutToast({
        type: "success",
        text: t("payout_saved_ok", "Hakediş profiliniz güvenli şekilde kaydedildi."),
      });
      await loadPayoutData();
    } catch (err: any) {
      setPayoutToast({
        type: "error",
        text: err?.message || t("payout_err_save_generic", "Hakediş profili kaydedilemedi."),
      });
    } finally {
      setPayoutSaving(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-[100] flex items-center justify-center pt-[calc(env(safe-area-inset-top)+0.75rem)] pb-[calc(env(safe-area-inset-bottom)+0.75rem)] px-3 sm:px-4 bg-slate-950/85 backdrop-blur-md animate-in fade-in duration-150 overflow-hidden"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          className="relative w-full max-w-3xl max-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-1.5rem)] flex flex-col rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Arka Plan Dekoratif Parıltıları */}
          <div className="absolute -top-24 -right-24 w-60 h-60 rounded-full bg-indigo-500/15 blur-3xl pointer-events-none" />
          <div className="absolute -bottom-24 -left-24 w-60 h-60 rounded-full bg-violet-500/10 blur-3xl pointer-events-none" />

          {/* Modal Üst Başlığı */}
          <div className="relative z-20 shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 pt-4 sm:pt-5 pb-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-indigo-600 to-violet-500 flex items-center justify-center text-white shadow-lg shadow-indigo-500/30 shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base text-slate-900 dark:text-white font-extrabold tracking-tight truncate">
                  {t("settings_title")}
                </h2>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 font-medium truncate">
                  {t("settings_subtitle")}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="relative z-30 pointer-events-auto w-10 h-10 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full bg-slate-200 hover:bg-slate-300 text-slate-900 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-white border border-slate-300 dark:border-slate-700 transition cursor-pointer shrink-0 active:scale-95"
              aria-label={t("auth_close")}
              title={t("auth_close")}
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* 5'li Sekme Çubuğu */}
          <div className="relative z-10 shrink-0 px-4 sm:px-6 pt-3 pb-2 border-b border-slate-200 dark:border-slate-800/60 bg-slate-100 dark:bg-slate-950/60">
            <div className="flex items-center gap-1 p-1 rounded-2xl bg-slate-200/80 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setActiveTab("profile")}
                className={`flex-1 min-w-fit shrink-0 whitespace-nowrap py-2 px-3 rounded-xl text-xs sm:text-[13px] font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${activeTab === "profile"
                  ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                  : "text-slate-700 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
              >
                <User className="w-3.5 h-3.5 shrink-0" />
                <span>{t("settings_tab_profile")}</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("learning")}
                className={`flex-1 min-w-fit shrink-0 whitespace-nowrap py-2 px-3 rounded-xl text-xs sm:text-[13px] font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${activeTab === "learning"
                  ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                  : "text-slate-700 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
              >
                <BookOpen className="w-3.5 h-3.5 shrink-0" />
                <span>{t("settings_tab_learning")}</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("audio_theme")}
                className={`flex-1 min-w-fit shrink-0 whitespace-nowrap py-2 px-3 rounded-xl text-xs sm:text-[13px] font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${activeTab === "audio_theme"
                  ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                  : "text-slate-700 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
              >
                <Volume2 className="w-3.5 h-3.5 shrink-0" />
                <span>{t("settings_tab_audio_theme")}</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("payout")}
                className={`flex-1 min-w-fit shrink-0 whitespace-nowrap py-2 px-3 rounded-xl text-xs sm:text-[13px] font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${activeTab === "payout"
                  ? "bg-emerald-600 text-white shadow-md shadow-emerald-600/30"
                  : "text-slate-700 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
              >
                <CreditCard className="w-3.5 h-3.5 shrink-0" />
                <span>{t("settings_tab_payout", "Ödeme & Hakediş")}</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("about")}
                className={`flex-1 min-w-fit shrink-0 whitespace-nowrap py-2 px-3 rounded-xl text-xs sm:text-[13px] font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${activeTab === "about"
                  ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                  : "text-slate-700 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
              >
                <Info className="w-3.5 h-3.5 shrink-0" />
                <span>{t("settings_tab_about", "Hakkında")}</span>
              </button>
            </div>
          </div>

          {/* Sekme Gövde İçerikleri */}
          <form onSubmit={handleSave} className="relative z-10 flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6">
            {/* =================================================================== */}
            {/* SEKME 1: PROFİL & KİMLİK                                           */}
            {/* =================================================================== */}
            {activeTab === "profile" && (
              <div className="space-y-4 animate-in fade-in duration-200">
                {/* Avatar Önizleme & Değiştirme Kartı */}
                <div className="flex items-center gap-4 p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800">
                  <div className="w-16 h-16 rounded-full bg-gradient-to-br from-emerald-500 to-indigo-600 border-2 border-emerald-300/50 flex items-center justify-center text-xl font-black text-white shadow-inner shrink-0 overflow-hidden">
                    {isImageAvatarUrl(selectedAvatar) ? (
                      <img src={selectedAvatar} alt="Avatar" className="w-full h-full object-cover" />
                    ) : selectedAvatar ? (
                      <span className="text-2xl leading-none">{selectedAvatar}</span>
                    ) : (
                      <span>{getInitials(fullName, username)}</span>
                    )}
                  </div>

                  <div className="flex-1 flex flex-col justify-center">
                    <span className="text-xs font-bold text-slate-900 dark:text-white">{t("settings_photo_avatar")}</span>
                    <span className="text-[11px] text-slate-600 dark:text-slate-400">{t("settings_avatar_sub")}</span>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setIsAvatarPickerOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-600/20 dark:hover:bg-indigo-600/30 border border-indigo-300 dark:border-indigo-500/40 text-indigo-800 dark:text-indigo-300 text-xs font-semibold transition cursor-pointer"
                      >
                        <Palette className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                        <span>{t("settings_change_avatar")}</span>
                      </button>
                      {selectedAvatar && (
                        <button
                          type="button"
                          onClick={() => setSelectedAvatar("")}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800/90 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white text-xs font-semibold transition cursor-pointer"
                        >
                          <span>{t("settings_back_monogram", "Monograma Dön")}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Ad Soyad */}
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    {t("settings_fullname")}
                  </label>
                  <div className="relative">
                    <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={t("settings_fullname_ph")}
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition"
                    />
                  </div>
                </div>

                {/* Kullanıcı Adı (RUMUZ) - DEĞİŞTİRİLEBİLDİĞİ TEK YER */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <span>{t("settings_username")}</span>
                      <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-indigo-500/20 text-indigo-800 dark:text-indigo-300 border border-indigo-500/30 font-semibold">
                        {t("settings_central_mgmt")}
                      </span>
                    </label>
                    <span className="text-[10px] text-slate-500">
                      {t("settings_non_unique")}
                    </span>
                  </div>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value.replace(/^@+/, ""))}
                      placeholder={t("settings_username_ph")}
                      className="w-full pl-4 pr-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-indigo-400 dark:border-indigo-500/50 focus:border-indigo-500 text-xs text-indigo-900 dark:text-indigo-200 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none transition font-mono font-semibold"
                    />
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 italic">
                    {t("settings_username_hint")}
                  </p>
                </div>

                {/* E-posta Adresi */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      {t("settings_email")}
                    </label>
                  </div>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (emailError) setEmailError(null);
                    }}
                    placeholder="ornek@mail.com"
                    className={`w-full pl-4 pr-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none transition font-mono ${emailError
                      ? "border-rose-500 focus:border-rose-400"
                      : "border-slate-300 dark:border-slate-800 focus:border-indigo-500"
                      }`}
                  />
                  {emailError && (
                    <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                      {emailError}
                    </p>
                  )}
                </div>

                {/* Ülke / Bölge (Saat Dilimi, Takvim, Para Birimi & Varsayılan Dil Kaynağı) */}
                {(() => {
                  const activeCountry = getCountryCurrencyInfo(payoutCountryCode, language);
                  return (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="profile-country-select"
                          className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5"
                        >
                          <Globe className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                          <span>{t("payout_region_label", "Ülke / Bölge")}</span>
                        </label>
                        <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          {activeCountry.timezone} • {activeCountry.displayCurrency}
                        </span>
                      </div>
                      <select
                        id="profile-country-select"
                        value={activeCountry.code}
                        onChange={(e) => {
                          const nextCode = e.target.value;
                          setPayoutCountryCode(nextCode);
                          if (nextCode === "TR") {
                            setPayoutMethod("tr_iban");
                          } else if (payoutMethod === "tr_iban") {
                            setPayoutMethod("intl_bank");
                          }
                        }}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-indigo-500 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none cursor-pointer"
                      >
                        {PAYOUT_COUNTRIES.map((country) => (
                          <option key={country.code} value={country.code}>
                            {country.flag} {country.name} ({country.displayCurrency} • {country.timezone})
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })()}

                {/* Liderlik Tablosu Gizlilik (Opt-In) Anahtarı */}
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 border ${leaderboardOptIn
                          ? "bg-amber-500/15 border-amber-500/40 text-amber-500 dark:text-amber-400"
                          : "bg-slate-200/80 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400"
                          }`}
                      >
                        {leaderboardOptIn ? <Trophy className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0">
                        <span className="text-xs font-bold text-slate-900 dark:text-white block">
                          {t("settings_leaderboard_optin_title", "Liderlik Tablosunda Görün")}
                        </span>
                        <span className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug block mt-0.5">
                          {leaderboardOptIn
                            ? t(
                              "settings_leaderboard_optin_on",
                              "Yarışma Modu açık — haftalık 30 kişilik ligde ve öğrenci olduğun sınıfların podyumunda görünüyorsun."
                            )
                            : t(
                              "settings_leaderboard_optin_off",
                              "Sessiz Öğrenme Modu açık — ismin tüm podyumlardan gizli. Biriktirdiğin toplam ve haftalık XP silinmez."
                            )}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={leaderboardOptIn}
                      disabled={isTogglingLeaderboard}
                      onClick={async () => {
                        const nextVal = !leaderboardOptIn;
                        setLeaderboardOptInLocal(nextVal);
                        setIsTogglingLeaderboard(true);
                        try {
                          await setLeaderboardOptIn(nextVal);
                        } finally {
                          setIsTogglingLeaderboard(false);
                        }
                      }}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-60 ${leaderboardOptIn
                        ? "bg-amber-500 border-amber-400"
                        : "bg-slate-300 dark:bg-slate-700 border-slate-400 dark:border-slate-600"
                        }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${leaderboardOptIn ? "translate-x-5" : "translate-x-1"
                          }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Şifre Güncelleme Bölümü */}
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800/60">
                  <button
                    type="button"
                    onClick={() => setShowPasswordChange((prev) => !prev)}
                    className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:text-indigo-900 dark:hover:text-indigo-300 transition flex items-center gap-1.5 cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>{showPasswordChange ? t("settings_close_pw") : t("settings_change_pw")}</span>
                  </button>

                  {showPasswordChange && (
                    <div className="mt-3 space-y-2.5 p-3.5 rounded-2xl bg-slate-100 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 animate-in fade-in">
                      <input
                        type="password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder={t("settings_new_pw_ph")}
                        className="w-full px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                      />
                      <input
                        type="password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder={t("settings_confirm_pw_ph")}
                        className="w-full px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                      />
                      {passwordToast && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-400 font-medium">
                          {passwordToast}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Organizatör İtibarı (yalnızca en az 1 kulüp yönetmiş veya oy almış kullanıcılarda) */}
                {hostReputation &&
                  (hostReputation.managedCount >= 1 || hostReputation.ratingCount >= 1) && (
                    <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                        {t("events_host_reputation_title", "Organizatör İtibarı")}
                      </span>
                      {hostReputation.ratingCount >= 20 && hostReputation.avgRating >= 4.7 ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-400/35 whitespace-nowrap shrink-0">
                          {t(
                            "events_managed_super_host",
                            "🏆 {avg} • Süper Organizatör ({count} değerlendirme)"
                          )
                            .replace("{avg}", hostReputation.avgRating.toFixed(1))
                            .replace("{count}", String(hostReputation.ratingCount))}
                        </span>
                      ) : hostReputation.ratingCount >= 5 ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-400/30 whitespace-nowrap shrink-0">
                          {t(
                            "events_managed_trusted_host",
                            "⭐ {avg} • Güvenilir Ev Sahibi ({count} değerlendirme)"
                          )
                            .replace("{avg}", hostReputation.avgRating.toFixed(1))
                            .replace("{count}", String(hostReputation.ratingCount))}
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-400/25 whitespace-nowrap shrink-0">
                          {t(
                            "events_managed_new_host",
                            "Yeni Ev Sahibi • {count}/5 değerlendirme"
                          ).replace("{count}", String(hostReputation.ratingCount))}
                        </span>
                      )}
                    </div>
                  )}
              </div>
            )}

            {/* =================================================================== */}
            {/* SEKME 2: ÖĞRENME & DİL TERCİHLERİ                                  */}
            {/* =================================================================== */}
            {activeTab === "learning" && (
              <div className="space-y-4 animate-in fade-in duration-200">
                {/* 1. Arayüz Dili Seçimi */}
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>{t("ui_language")}</span>
                  </label>
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                    {AVAILABLE_LANGUAGES.map((lang) => {
                      const isSelected = selectedLang === lang.code;
                      return (
                        <button
                          key={lang.code}
                          type="button"
                          onClick={() => setSelectedLang(lang.code)}
                          className={`p-2.5 rounded-2xl border flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${isSelected
                            ? "bg-indigo-50 border-indigo-500 ring-2 ring-indigo-500/40 text-indigo-950 dark:bg-indigo-600/20 dark:text-white font-bold scale-[1.02]"
                            : "bg-slate-100 border-slate-300 text-slate-700 hover:text-slate-900 hover:bg-slate-200 dark:bg-slate-950/70 dark:border-slate-800 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-slate-800"
                            }`}
                        >
                          <span className="text-base font-extrabold tracking-wide leading-none">{lang.code.toUpperCase()}</span>
                          <span className={`text-xs font-medium truncate max-w-full ${isSelected ? "text-indigo-700 dark:text-indigo-200" : "text-slate-700 dark:text-slate-300"}`}>
                            {lang.nativeLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Varsayılan Çalışma Seviyesi (CEFR) */}
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800/60">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Target className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                    <span>{t("settings_default_cefr")}</span>
                  </label>
                  <div className="grid grid-cols-5 gap-2">
                    {["A1", "A2", "B1", "B2", "C1"].map((lvl) => {
                      const isSelected = studyLevel === lvl;
                      return (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => setStudyLevel(lvl)}
                          className={`py-2 rounded-xl text-xs font-bold border transition cursor-pointer text-center ${isSelected
                            ? "bg-amber-100 border-amber-500 text-amber-950 dark:bg-amber-500/20 dark:border-amber-500/80 dark:text-amber-300 shadow-sm"
                            : "bg-slate-100 border-slate-300 text-slate-700 hover:text-slate-900 dark:bg-slate-950/60 dark:border-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                            }`}
                        >
                          {lvl}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    {t("settings_cefr_hint")}
                  </p>
                </div>

                {/* 3. Günlük SM-2 Hedefi */}
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800/60">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>{t("settings_daily_goal")}</span>
                  </label>
                  <div className="grid grid-cols-3 gap-2.5">
                    {[
                      { goal: 10, label: t("settings_goal_10"), desc: t("settings_goal_10_desc") },
                      { goal: 20, label: t("settings_goal_20"), desc: t("settings_goal_20_desc") },
                      { goal: 30, label: t("settings_goal_30"), desc: t("settings_goal_30_desc") },
                    ].map((item) => {
                      const isSelected = dailyGoal === item.goal;
                      return (
                        <button
                          key={item.goal}
                          type="button"
                          onClick={() => setDailyGoal(item.goal)}
                          className={`p-2.5 rounded-2xl border text-left transition cursor-pointer ${isSelected
                            ? "bg-emerald-50 border-emerald-500 text-emerald-950 dark:bg-emerald-500/20 dark:border-emerald-500/80 dark:text-emerald-300 shadow-sm"
                            : "bg-slate-100 border-slate-300 text-slate-700 hover:text-slate-900 dark:bg-slate-950/60 dark:border-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                            }`}
                        >
                          <div className="text-xs font-bold">{item.label}</div>
                          <div className="text-[10px] opacity-75">{item.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* =================================================================== */}
            {/* SEKME 3: SES & GÖRÜNÜM                                             */}
            {/* =================================================================== */}
            {activeTab === "audio_theme" && (
              <div className="space-y-4 animate-in fade-in duration-200">
                {/* 1. Nöral Ses Tonu Seçimi (6 Ses Kartı) */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Volume2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span>{t("settings_neural_voice")}</span>
                    </label>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">{t("settings_voices_sub")}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {NEURAL_VOICES.map((v) => {
                      const isSelected = voiceTone === v.id;
                      const locVoice = getLocalizedNeuralVoice(v, language);
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => setVoiceTone(v.id)}
                          className={`p-3 rounded-2xl border text-left transition cursor-pointer flex items-center gap-2.5 relative ${isSelected
                            ? "bg-indigo-50 border-indigo-500 text-indigo-950 dark:bg-indigo-600/20 dark:border-indigo-500 dark:text-indigo-200 ring-2 ring-indigo-500/40 shadow-sm"
                            : "bg-slate-100 border-slate-300 text-slate-700 hover:text-slate-900 dark:bg-slate-950/70 dark:border-slate-800 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:border-slate-700"
                            }`}
                        >
                          <span className="text-2xl shrink-0">{v.avatar}</span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-slate-900 dark:text-slate-200 truncate">{locVoice.name}</span>
                              {locVoice.badge && (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30 shrink-0">
                                  {locVoice.badge}
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] opacity-75 truncate">{locVoice.role} • {locVoice.accent}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Oynatma Hızı */}
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800/60">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Gauge className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                    <span>{t("settings_playback_speed")}</span>
                  </label>
                  <div className="grid grid-cols-3 gap-2.5">
                    {[
                      { speed: "0.75x", desc: t("settings_speed_slow") },
                      { speed: "1.0x", desc: t("settings_speed_normal") },
                      { speed: "1.25x", desc: t("settings_speed_fast") },
                    ].map((item) => {
                      const isSelected = playbackSpeed === item.speed;
                      return (
                        <button
                          key={item.speed}
                          type="button"
                          onClick={() => setPlaybackSpeed(item.speed)}
                          className={`p-2.5 rounded-2xl border text-center transition cursor-pointer ${isSelected
                            ? "bg-cyan-50 border-cyan-500 text-cyan-950 dark:bg-cyan-500/20 dark:border-cyan-500/80 dark:text-cyan-300 shadow-sm"
                            : "bg-slate-100 border-slate-300 text-slate-700 hover:text-slate-900 dark:bg-slate-950/60 dark:border-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                            }`}
                        >
                          <div className="text-xs font-bold">{item.speed}</div>
                          <div className="text-[10px] opacity-75">{item.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Tema Geçişi (Dark / VocaShip Ocean / Light) */}
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800/60">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Moon className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                    <span>{t("settings_theme_label")}</span>
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setThemeMode("dark");
                        setAppTheme("dark");
                      }}
                      className={`p-3 rounded-2xl border text-left transition cursor-pointer flex items-center gap-2.5 ${themeMode === "dark"
                        ? "bg-violet-50 border-violet-500 text-violet-950 dark:bg-violet-600/20 dark:border-violet-500 dark:text-violet-300 ring-2 ring-violet-500/40"
                        : "bg-slate-100 border-slate-300 text-slate-700 hover:text-slate-900 dark:bg-slate-950/70 dark:border-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                        }`}
                    >
                      <span className="w-6 h-6 rounded-full bg-[#0B0F19] border border-slate-600 shrink-0 shadow-inner" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{t("settings_dark_mode")}</div>
                        <div className="text-[10px] opacity-80 truncate">{t("settings_dark_desc")}</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setThemeMode("ocean");
                        setAppTheme("ocean");
                      }}
                      className={`p-3 rounded-2xl border text-left transition cursor-pointer flex items-center gap-2.5 ${themeMode === "ocean"
                        ? "bg-indigo-50 border-indigo-500 text-indigo-950 dark:bg-[#22324E] dark:border-[#34D399] dark:text-[#F1F5F9] ring-2 ring-[#6366F1]/50 shadow-md shadow-[#10B981]/15"
                        : "bg-slate-100 border-slate-300 text-slate-700 hover:text-slate-900 dark:bg-slate-950/70 dark:border-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                        }`}
                    >
                      <span
                        className="w-6 h-6 rounded-full border border-[#334A70] shrink-0 shadow-inner flex items-center justify-center gap-0.5"
                        style={{ background: "linear-gradient(135deg, #1D2B44 0%, #6366F1 55%, #10B981 100%)" }}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{t("settings_ocean_mode", "VocaShip Okyanus")}</div>
                        <div className="text-[10px] opacity-80 truncate">{t("settings_ocean_desc", "Logo uyumlu derin indigo & zümrüt")}</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setThemeMode("light");
                        setAppTheme("light");
                      }}
                      className={`p-3 rounded-2xl border text-left transition cursor-pointer flex items-center gap-2.5 ${themeMode === "light"
                        ? "bg-amber-50 border-amber-500 text-amber-950 dark:bg-amber-600/20 dark:border-amber-500 dark:text-amber-300 ring-2 ring-amber-500/40"
                        : "bg-slate-100 border-slate-300 text-slate-700 hover:text-slate-900 dark:bg-slate-950/70 dark:border-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                        }`}
                    >
                      <span className="w-6 h-6 rounded-full bg-[#F8FAFC] border border-slate-300 shrink-0 shadow-inner" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{t("settings_light_mode")}</div>
                        <div className="text-[10px] opacity-80 truncate">{t("settings_light_desc")}</div>
                      </div>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* =================================================================== */}
            {/* SEKME 4: ÖDEME & HAKEDİŞ                                           */}
            {/* =================================================================== */}
            {activeTab === "payout" && (() => {
              const selectedCountry = getCountryCurrencyInfo(payoutCountryCode, language);
              const isTrRegion = selectedCountry.code === "TR";
              const summaryCurrency = selectedCountry.displayCurrency;
              const needsSettlementNote =
                selectedCountry.displayCurrency !== selectedCountry.settlementCurrency;

              return (
                <div className="space-y-4 animate-in fade-in duration-200">
                  {/* Hakediş & Ödeme Planı Özeti */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-500/30 space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-bold text-amber-900 dark:text-amber-300">
                        <span className="flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>{t("payout_pending_title", "Planlanan Bekleyen Hakediş")}</span>
                        </span>
                        <span className="text-[10px] font-mono opacity-80">
                          {payoutSummary?.scheduled_payouts?.length ?? 0} {t("payout_items_unit", "kalem")}
                        </span>
                      </div>
                      <div className="text-lg font-black font-mono text-slate-900 dark:text-white">
                        {payoutLoading ? "..." : `${payoutSummary?.total_pending_amount ?? 0} ${summaryCurrency}`}
                      </div>
                      <p className="text-[10px] text-amber-800 dark:text-amber-200/80">
                        {t("payout_hold_note", "7 Gün Güvenlik Beklemesi")}
                      </p>
                    </div>

                    <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-500/30 space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-bold text-emerald-900 dark:text-emerald-300">
                        <span className="flex items-center gap-1.5">
                          <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                          <span>{t("payout_paid_title", "Ödenen Toplam Tutar")}</span>
                        </span>
                        <span className="text-[10px] font-mono opacity-80">
                          {payoutSummary?.paid_payouts?.length ?? 0} {t("payout_payments_unit", "ödeme")}
                        </span>
                      </div>
                      <div className="text-lg font-black font-mono text-slate-900 dark:text-white">
                        {payoutLoading ? "..." : `${payoutSummary?.total_paid_amount ?? 0} ${summaryCurrency}`}
                      </div>
                      <p className="text-[10px] text-emerald-800 dark:text-emerald-200/80">
                        {isTrRegion
                          ? t("payout_net_transfer_tr", "Doğrudan IBAN aktarımları (%88 net)")
                          : t("payout_net_transfer_intl", "Uluslararası banka / Wise / Payoneer aktarımları (%88 net)")}
                      </p>
                    </div>
                  </div>

                  {/* Hakediş Profili Formu */}
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Shield className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        <span>{t("payout_form_title", "Hakediş Profili Formu")}</span>
                      </h3>
                      {subMerchantKey ? (
                        <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold inline-flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>{t("payout_verified_badge", "Alt Üye İşyeri Doğrulandı")}</span>
                          <span className="font-mono text-[9px] opacity-80">({subMerchantKey})</span>
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-500 dark:text-slate-400">
                          {isTrRegion
                            ? t("payout_encrypted_hint_tr", "Şifreli IBAN & Kimlik Doğrulaması")
                            : t("payout_encrypted_hint_intl", "Şifreli Küresel Ödeme Profili")}
                        </span>
                      )}
                    </div>

                    {/* Ülke / Bölge Açılır Kutusu (Country Dropdown) */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="settings-payout-country-select"
                          className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5"
                        >
                          <Globe className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                          <span>{t("payout_region_label", "Ülke / Bölge")}</span>
                        </label>
                        <span className="px-2 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-500/20 border border-indigo-300 dark:border-indigo-500/40 text-[10px] font-mono font-bold text-indigo-800 dark:text-indigo-200">
                          {selectedCountry.displayCurrency}
                        </span>
                      </div>
                      <select
                        id="settings-payout-country-select"
                        value={selectedCountry.code}
                        onChange={(e) => {
                          const nextCode = e.target.value;
                          setPayoutCountryCode(nextCode);
                          if (nextCode === "TR") {
                            setPayoutMethod("tr_iban");
                          } else if (payoutMethod === "tr_iban") {
                            setPayoutMethod("intl_bank");
                          }
                          setPayoutToast(null);
                        }}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:border-indigo-500 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none cursor-pointer"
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

                    {/* DURUM A: TÜRKİYE */}
                    {isTrRegion ? (
                      <>
                        {/* Hesap Türü */}
                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                            {t("payout_account_type", "Hesap Türü")}
                          </label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setAccountType("individual")}
                              className={`p-2.5 rounded-xl border text-left transition cursor-pointer flex items-center gap-2 ${accountType === "individual"
                                ? "bg-indigo-600 border-indigo-600 text-white shadow-sm ring-2 ring-indigo-500/35 font-semibold"
                                : "bg-white border-slate-300 text-slate-800 hover:border-indigo-400 hover:text-indigo-900 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-300 dark:hover:text-white"
                                }`}
                            >
                              <User
                                className={`w-4 h-4 shrink-0 ${accountType === "individual"
                                  ? "text-white"
                                  : "text-indigo-600 dark:text-indigo-400"
                                  }`}
                              />
                              <span className="text-xs font-bold">{t("payout_acct_individual", "Bireysel (TCKN)")}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setAccountType("company")}
                              className={`p-2.5 rounded-xl border text-left transition cursor-pointer flex items-center gap-2 ${accountType === "company"
                                ? "bg-indigo-600 border-indigo-600 text-white shadow-sm ring-2 ring-indigo-500/35 font-semibold"
                                : "bg-white border-slate-300 text-slate-800 hover:border-indigo-400 hover:text-indigo-900 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-300 dark:hover:text-white"
                                }`}
                            >
                              <Building2
                                className={`w-4 h-4 shrink-0 ${accountType === "company"
                                  ? "text-white"
                                  : "text-indigo-600 dark:text-indigo-400"
                                  }`}
                              />
                              <span className="text-xs font-bold">{t("payout_acct_company", "Şirket / Serbest Meslek (VKN)")}</span>
                            </button>
                          </div>
                        </div>

                        {/* Yasal Ad Soyad */}
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                            {t("payout_legal_name", "Yasal Ad Soyad")}{" "}
                            <span className="font-normal text-slate-500 dark:text-slate-400">
                              {t("payout_legal_name_tr_hint", "(IBAN ile eşleşen ad)")}
                            </span>
                          </label>
                          <input
                            type="text"
                            value={legalFullName}
                            onChange={(e) => setLegalFullName(e.target.value)}
                            placeholder={
                              accountType === "company"
                                ? t("payout_name_ph_company", "Örn: VocaShip Eğitim A.Ş.")
                                : t("payout_name_ph_person", "Örn: Ahmet Yılmaz")
                            }
                            className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                          />
                        </div>

                        {/* TCKN / VKN (Yalnızca Türkiye için) */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                              {accountType === "company"
                                ? t("payout_vkn_label", "Vergi Numarası (VKN)")
                                : t("payout_tckn_label", "T.C. Kimlik Numarası (TCKN)")}
                            </label>
                            <span className="text-[10px] text-slate-500 dark:text-slate-400">
                              {savedMaskedIdentity
                                ? `${t("payout_saved_masked", "Kayıtlı:")} ${savedMaskedIdentity}`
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
                              savedMaskedIdentity ||
                              (accountType === "company" ? "1234567890" : "12345678901")
                            }
                            className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-800 text-xs font-mono tracking-wider text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                          />
                        </div>

                        {/* TR IBAN Numarası */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                              {t("payout_tr_iban_label", "TR IBAN Numarası")}
                            </label>
                            <span className="text-[10px] text-slate-500 dark:text-slate-400">
                              {savedMaskedIban && savedMaskedIban.startsWith("TR")
                                ? `${t("payout_saved_masked", "Kayıtlı:")} ${savedMaskedIban}`
                                : t("payout_tr_iban_hint", "TR ile başlar (26 hane)")}
                            </span>
                          </div>
                          <input
                            type="text"
                            value={payoutIban}
                            onChange={(e) => setPayoutIban(formatPayoutIbanInput(e.target.value))}
                            placeholder={
                              savedMaskedIban && savedMaskedIban.startsWith("TR")
                                ? savedMaskedIban
                                : "TR00 0000 0000 0000 0000 0000 00"
                            }
                            className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-800 text-xs font-mono tracking-widest uppercase text-emerald-800 dark:text-emerald-300 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                          />
                        </div>
                      </>
                    ) : (
                      /* DURUM B: ULUSLARARASI (TCKN / VKN TAMAMEN GİZLİ) */
                      <>
                        {/* Ödeme Yöntemi Seçici */}
                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                            {t("payout_method_label", "Ödeme Yöntemi")}
                          </label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setPayoutMethod("intl_bank");
                                setPayoutToast(null);
                              }}
                              className={`p-2.5 rounded-xl border text-left transition cursor-pointer flex items-center gap-2 ${payoutMethod !== "wise_payoneer"
                                ? "bg-indigo-600 border-indigo-600 text-white shadow-sm ring-2 ring-indigo-500/35 font-semibold"
                                : "bg-white border-slate-300 text-slate-800 hover:border-indigo-400 hover:text-indigo-900 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-300 dark:hover:text-white"
                                }`}
                            >
                              <Landmark
                                className={`w-4 h-4 shrink-0 ${payoutMethod !== "wise_payoneer"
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
                              onClick={() => {
                                setPayoutMethod("wise_payoneer");
                                setPayoutToast(null);
                              }}
                              className={`p-2.5 rounded-xl border text-left transition cursor-pointer flex items-center gap-2 ${payoutMethod === "wise_payoneer"
                                ? "bg-indigo-600 border-indigo-600 text-white shadow-sm ring-2 ring-indigo-500/35 font-semibold"
                                : "bg-white border-slate-300 text-slate-800 hover:border-indigo-400 hover:text-indigo-900 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-300 dark:hover:text-white"
                                }`}
                            >
                              <Mail
                                className={`w-4 h-4 shrink-0 ${payoutMethod === "wise_payoneer"
                                  ? "text-white"
                                  : "text-emerald-600 dark:text-emerald-400"
                                  }`}
                              />
                              <span className="text-xs font-bold">
                                {t("payout_method_wise", "Wise / Payoneer / Stripe")}
                              </span>
                            </button>
                          </div>
                        </div>

                        {/* Yasal Ad Soyad */}
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                            {t("payout_legal_name", "Yasal Ad Soyad")}
                          </label>
                          <input
                            type="text"
                            value={legalFullName}
                            onChange={(e) => setLegalFullName(e.target.value)}
                            placeholder="e.g. Jane Doe"
                            className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                          />
                        </div>

                        {payoutMethod === "wise_payoneer" ? (
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                                {t("payout_email_label", "Hesap E-posta Adresi")}
                              </label>
                              <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                {t("payout_email_hint", "Wise, Payoneer veya Stripe e-postanız")}
                              </span>
                            </div>
                            <input
                              type="email"
                              value={payoutEmail}
                              onChange={(e) => setPayoutEmail(e.target.value)}
                              placeholder="payout@example.com"
                              className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                            />
                          </div>
                        ) : (
                          <>
                            {/* Uluslararası IBAN */}
                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                                  {t("payout_intl_iban_label", "Uluslararası IBAN")}
                                </label>
                                <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                  {savedMaskedIban && !savedMaskedIban.startsWith("TR")
                                    ? `${t("payout_saved_masked", "Kayıtlı:")} ${savedMaskedIban}`
                                    : t("payout_intl_iban_hint", "Örn: DE89..., GB29...")}
                                </span>
                              </div>
                              <input
                                type="text"
                                value={payoutIban}
                                onChange={(e) => setPayoutIban(formatPayoutIbanInput(e.target.value))}
                                placeholder={
                                  savedMaskedIban && !savedMaskedIban.startsWith("TR")
                                    ? savedMaskedIban
                                    : "DE89 3704 0044 0532 0130 00"
                                }
                                className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-800 text-xs font-mono tracking-widest uppercase text-emerald-800 dark:text-emerald-300 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                              />
                            </div>

                            {/* Opsiyonel BIC / SWIFT */}
                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                                  {t("payout_swift_label", "BIC / SWIFT Kodu")}
                                </label>
                                <span className="text-[10px] text-slate-500 dark:text-slate-400">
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
                                className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-800 text-xs font-mono tracking-wider uppercase text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                              />
                            </div>
                          </>
                        )}
                      </>
                    )}

                    {payoutToast && (
                      <div
                        className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${payoutToast.type === "success"
                          ? "bg-emerald-500/15 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300"
                          : "bg-rose-500/15 border border-rose-500/30 text-rose-800 dark:text-rose-300"
                          }`}
                      >
                        {payoutToast.type === "success" ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                        ) : (
                          <AlertCircle className="w-4 h-4 shrink-0" />
                        )}
                        <span>{payoutToast.text}</span>
                      </div>
                    )}

                    <div className="flex items-center justify-end pt-1">
                      <button
                        type="button"
                        onClick={handleSavePayoutProfile}
                        disabled={payoutSaving}
                        className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-40 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-lg shadow-emerald-600/25 cursor-pointer active:scale-95"
                      >
                        {payoutSaving ? (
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
                  </div>

                  {/* Eğitmen Hakediş Kalemleri Listesi (%12 Platform / %88 Net) */}
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <TrendingUp className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                        <span>{t("payout_ledger_title", "Hakediş Kalemleri & Komisyon Dökümü")}</span>
                      </h3>
                      <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                        {t("payout_split_label", "%88 Eğitmen / %12 Platform")}
                      </span>
                    </div>

                    {(() => {
                      const allPayoutItems = [
                        ...(payoutSummary?.scheduled_payouts || []),
                        ...(payoutSummary?.paid_payouts || []),
                      ];
                      if (payoutLoading) {
                        return (
                          <div className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                            {t("payout_loading_items", "Hakediş kalemleri yükleniyor...")}
                          </div>
                        );
                      }
                      if (allPayoutItems.length === 0) {
                        return (
                          <div className="p-3 rounded-xl bg-white dark:bg-slate-900/60 border border-dashed border-slate-300 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 text-center">
                            {t("payout_empty_items", "Henüz planlanan veya aktarılan bir hakediş kalemi bulunmuyor.")}
                          </div>
                        );
                      }
                      return (
                        <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                          {allPayoutItems.map((item: any, idx: number) => {
                            const cur = item.currency || summaryCurrency;
                            const pStatus = String(item.payout_status || "").toLowerCase();
                            const isPaid = pStatus === "paid";
                            const isRefunded = pStatus === "refunded";
                            const schedDate = item.scheduled_payout_date
                              ? new Date(item.scheduled_payout_date).toLocaleDateString(
                                language === "tr" ? "tr-TR" : language,
                                {
                                  day: "numeric",
                                  month: "short",
                                  year: "numeric",
                                }
                              )
                              : "-";
                            return (
                              <div
                                key={item.id || idx}
                                className="p-3 rounded-xl bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 space-y-2 text-[11px]"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-slate-800 dark:text-slate-200">
                                    {item.payment_type === "monthly"
                                      ? t("payout_item_monthly", "Aylık Paket Satışı")
                                      : item.payment_type === "ticket"
                                        ? t("cc_event_ticket", "Kulüp Bileti Satışı")
                                        : t("payout_item_single", "Tekil Ders Bileti")}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${isPaid
                                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                                      : isRefunded
                                        ? "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30"
                                        : "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30"
                                      }`}
                                  >
                                    {isPaid
                                      ? t("payout_status_paid", "Ödendi")
                                      : isRefunded
                                        ? t("payout_status_refunded", "İade Edildi")
                                        : t("payout_status_scheduled", "Planlandı (7 Gün Bekleme)")}
                                  </span>
                                </div>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 border-t border-slate-100 dark:border-slate-800/80">
                                  <div>
                                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                                      {t("payout_col_gross", "Brüt Tutar")}
                                    </span>
                                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                                      {item.gross_amount ?? 0} {cur}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                                      {t("payout_col_fee", "Platform Komisyonu %12")}
                                    </span>
                                    <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                                      -{item.platform_fee ?? 0} {cur}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                                      {t("payout_col_net", "Net Hakediş %88")}
                                    </span>
                                    <span className="font-mono font-black text-emerald-600 dark:text-emerald-400">
                                      {item.net_teacher_amount ?? 0} {cur}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                                      {t("payout_col_date", "Planlanan Aktarım Tarihi")}
                                    </span>
                                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                                      {schedDate}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              );
            })()}

            {/* =================================================================== */}
            {/* SEKME 5: HAKKINDA & İLETİŞİM                                        */}
            {/* =================================================================== */}
            {activeTab === "about" && (
              <div className="space-y-4 animate-in fade-in duration-200">
                {/* 1. Marka & Sürüm Kartı */}
                <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-start gap-3.5">
                  <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 flex items-center justify-center shrink-0 shadow-md shadow-indigo-600/25">
                    <VocaShipMark className="w-7 h-7" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-black text-slate-900 dark:text-white tracking-tight">
                        VocaShip
                      </h3>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-indigo-100 text-indigo-700 border border-indigo-200 dark:bg-indigo-500/20 dark:text-indigo-300 dark:border-indigo-500/40">
                        v1.0
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 leading-snug">
                      {t(
                        "about_tagline",
                        "Yapay zekâ destekli çok dilli dil öğrenme platformu."
                      )}
                    </p>
                    <ul className="space-y-1 pt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                      <li className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-indigo-500 dark:bg-indigo-400 shrink-0" />
                        <span>
                          {t(
                            "about_bullet_vocab",
                            "Akıllı Kelime: Aralıklı tekrar kartları (SM-2)"
                          )}
                        </span>
                      </li>
                      <li className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-indigo-500 dark:bg-indigo-400 shrink-0" />
                        <span>
                          {t(
                            "about_bullet_reading",
                            "Okuma Odası: Seviyeli hikâyeler ve mesleki vakalar"
                          )}
                        </span>
                      </li>
                      <li className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-indigo-500 dark:bg-indigo-400 shrink-0" />
                        <span>
                          {t(
                            "about_bullet_speaking_writing",
                            "Konuşma & Yazma: Canlı AI pratiği ve geri bildirim"
                          )}
                        </span>
                      </li>
                      <li className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-indigo-500 dark:bg-indigo-400 shrink-0" />
                        <span>
                          {t(
                            "about_bullet_games_classroom",
                            "Oyun & Sınıf: Eğitsel oyun arenaları ve akıllı tahta araçları"
                          )}
                        </span>
                      </li>
                    </ul>
                    <a
                      href="https://vocaship.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-400 dark:hover:text-indigo-300 transition pt-0.5"
                    >
                      <span>https://vocaship.com</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>

                {/* 2. İletişim & Destek Kartı */}
                <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 space-y-2.5">
                  <h4 className="text-xs font-extrabold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-indigo-500" />
                    <span>{t("about_contact_title", "İletişim & Destek")}</span>
                  </h4>
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                    <a
                      href="mailto:info@vocaship.com"
                      className="text-sm font-mono font-bold text-indigo-600 hover:text-indigo-500 dark:text-indigo-400 dark:hover:text-indigo-300 hover:underline underline-offset-2 transition"
                    >
                      info@vocaship.com
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleCopySupportEmail()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition cursor-pointer"
                    >
                      {supportEmailCopied ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                          <span className="text-emerald-600 dark:text-emerald-400">
                            {t("settings_email_copied", "Kopyalandı")}
                          </span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>{t("settings_copy_email", "Kopyala")}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* 3. Yasal & Politika Satırı */}
                <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 space-y-2.5">
                  <h4 className="text-xs font-extrabold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-emerald-500" />
                    <span>{t("about_legal_title", "Yasal Bilgiler")}</span>
                  </h4>
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href="/privacy"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-indigo-400 dark:hover:border-indigo-500/60 text-xs font-semibold text-slate-700 dark:text-slate-200 transition"
                    >
                      <span>{t("about_privacy", "Gizlilik Politikası")}</span>
                      <ExternalLink className="w-3 h-3 opacity-70" />
                    </Link>
                    <Link
                      href="/terms"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-indigo-400 dark:hover:border-indigo-500/60 text-xs font-semibold text-slate-700 dark:text-slate-200 transition"
                    >
                      <span>{t("about_terms", "Kullanım Koşulları")}</span>
                      <ExternalLink className="w-3 h-3 opacity-70" />
                    </Link>
                    <Link
                      href="/delete-account"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 hover:border-rose-400 dark:hover:border-rose-500/70 text-xs font-semibold text-rose-700 dark:text-rose-300 transition"
                    >
                      <span>{t("about_delete_account", "Hesap Silme")}</span>
                      <ExternalLink className="w-3 h-3 opacity-70" />
                    </Link>
                  </div>
                </div>

                {/* 4. Bağımsız Platform Notu */}
                <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400 px-1">
                  {t(
                    "about_disclaimer",
                    "VocaShip bağımsız bir eğitim platformudur; adı geçen sınav kuruluşlarıyla resmî bir bağlantısı yoktur."
                  )}
                </p>
              </div>
            )}

            {/* Bildirim Alanı */}
            {successToast && activeTab !== "payout" && activeTab !== "about" && (
              <div className="mt-4 p-3 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-xs text-center font-bold animate-in fade-in flex items-center justify-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                <span>{successToast}</span>
              </div>
            )}

            {/* Alt Eylem Butonları */}
            {activeTab !== "payout" && activeTab !== "about" ? (
              <div className="mt-6 pt-4 border-t border-slate-200 dark:border-slate-800/80 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSaving}
                  className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 text-xs font-semibold transition cursor-pointer"
                >
                  {t("btn_cancel")}
                </button>
                <button
                  type="button"
                  onClick={() => handleSave()}
                  disabled={isSaving || !username.trim()}
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-40 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-lg shadow-indigo-600/30 cursor-pointer active:scale-95"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{t("settings_saving")}</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>{t("settings_save_changes")}</span>
                    </>
                  )}
                </button>
              </div>
            ) : (
              <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800/80 flex items-center justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 text-xs font-semibold transition cursor-pointer"
                >
                  {t("close", "Kapat")}
                </button>
              </div>
            )}
          </form>
        </div>
      </div>

      {/* Avatar Seçici Stüdyo Modalı */}
      <AvatarPickerModal
        isOpen={isAvatarPickerOpen}
        onClose={() => setIsAvatarPickerOpen(false)}
        onSelectAvatar={(url) => setSelectedAvatar(url)}
      />
    </>
  );
}

