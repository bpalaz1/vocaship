"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Gift,
  Copy,
  Check,
  Lock,
  Wallet,
  Users,
  Crown,
  ArrowUpRight,
  Share2,
  RefreshCw,
  Loader2,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Send,
} from "lucide-react";
import { API_BASE } from "../config";
import { useAuth, getAuthToken } from "../context/AuthContext";
import { useProfile } from "../context/ProfileContext";
import { useLanguage } from "../context/LanguageContext";
import { useAppTheme } from "../context/ThemeContext";
import { getEffectiveDisplayCurrency } from "../utils/countries";
import { detectDefaultCurrency } from "../utils/currency";
import CheckoutModal from "../components/payments/CheckoutModal";
import {
  dispatchWalletUpdated,
  formatWalletAmount,
} from "../components/payments/WalletTopUpModal";

interface ReferralItem {
  id: string;
  referred_name: string;
  created_at?: string | null;
  converted_at?: string | null;
  plan_period?: "monthly" | "yearly" | string | null;
  commission_rate: number;
  commission_amount: number;
  currency: string;
  status: "pending" | "locked" | "available" | "cancelled" | string;
  unlock_at?: string | null;
}

interface ReferralSummary {
  user_id: string;
  referral_code: string;
  invite_link: string;
  total_invited: number;
  pending_count: number;
  pending_amount: number;
  locked_amount: number;
  available_amount: number;
  wallet_available_balance: number;
  wallet_locked_balance: number;
  currency: string;
  min_withdrawal_threshold: number;
  can_withdraw: boolean;
  remaining_to_withdraw: number;
  lock_days: number;
  referrals: ReferralItem[];
}

export default function ReferralsPage() {
  const { user, isGuest, openAuthModal } = useAuth();
  const { userProfile, setIsSettingsModalOpen, setSettingsInitialTab } = useProfile();
  const { t, language } = useLanguage();
  const { isDark } = useAppTheme();

  const currentUserId = String(user?.id || userProfile?.id || "").trim();
  const preferredCurrency = (() => {
    const c =
      (userProfile?.country_code
        ? getEffectiveDisplayCurrency(userProfile.country_code)
        : detectDefaultCurrency()) || "TRY";
    return c === "USD" || c === "EUR" || c === "TRY" ? c : "USD";
  })();

  const [summary, setSummary] = useState<ReferralSummary | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [codeCopied, setCodeCopied] = useState<boolean>(false);
  const [withdrawing, setWithdrawing] = useState<boolean>(false);
  const [withdrawFeedback, setWithdrawFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [isProModalOpen, setIsProModalOpen] = useState<boolean>(false);

  const loadSummary = useCallback(async () => {
    if (!currentUserId || isGuest) return;
    setLoading(true);
    setError(null);
    try {
      const cleanBase = API_BASE.replace(/\/+$/, "");
      const res = await fetch(
        `${cleanBase}/api/v1/referrals/summary?user_id=${encodeURIComponent(
          currentUserId
        )}&currency=${encodeURIComponent(preferredCurrency)}`,
        { cache: "no-store" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          data?.detail || t("ref_load_err", "Referans özeti yüklenemedi.")
        );
      }
      setSummary(data as ReferralSummary);
    } catch (err: any) {
      setError(err?.message || t("ref_load_err", "Referans özeti yüklenemedi."));
    } finally {
      setLoading(false);
    }
  }, [currentUserId, isGuest, preferredCurrency, t]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const activeCurrency = summary?.currency || preferredCurrency;
  const minThreshold =
    summary?.min_withdrawal_threshold ??
    (activeCurrency === "TRY" ? 300 : 20);
  const availableAmount = Number(summary?.available_amount || 0);
  const lockedAmount = Number(summary?.locked_amount || 0);
  const totalInvited = Number(summary?.total_invited || 0);
  const canWithdraw = Boolean(summary?.can_withdraw);
  const remainingToWithdraw = Math.max(0, minThreshold - availableAmount);
  const progressPercent = Math.min(
    100,
    Math.round((availableAmount / Math.max(1, minThreshold)) * 100)
  );

  const inviteLink =
    summary?.invite_link ||
    (summary?.referral_code
      ? `https://vocaship.com/?ref=${summary.referral_code}`
      : "");

  const shareText = t(
    "ref_share_text",
    "VocaShip ile akıllı kelime havuzu, AI okuma ve canlı dil kulüplerine katıl! Davet linkimle kayıt ol:"
  );

  const handleCopyLink = async () => {
    if (!inviteLink) return;
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {}
  };

  const handleCopyCode = async () => {
    const code = summary?.referral_code?.trim();
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCodeCopied(true);
      setTimeout(() => setCodeCopied(false), 2000);
    } catch {}
  };

  const handleShareWhatsApp = () => {
    if (!inviteLink) return;
    const url = `https://wa.me/?text=${encodeURIComponent(`${shareText} ${inviteLink}`)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const handleShareTelegram = () => {
    if (!inviteLink) return;
    const url = `https://t.me/share/url?url=${encodeURIComponent(
      inviteLink
    )}&text=${encodeURIComponent(shareText)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const handleWithdraw = async () => {
    if (!currentUserId || !summary) return;
    setWithdrawFeedback(null);
    setWithdrawing(true);
    try {
      const cleanBase = API_BASE.replace(/\/+$/, "");
      const authToken = getAuthToken();
      const res = await fetch(`${cleanBase}/api/v1/referrals/withdraw`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          user_id: currentUserId,
          amount: availableAmount,
          currency: activeCurrency,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setWithdrawFeedback({
          type: "error",
          text:
            data?.detail ||
            t(
              "ref_withdraw_below_min",
              "Alt limitin altındaki bakiyenizi PRO üyelik veya bilet alımında kullanabilirsiniz."
            ),
        });
        return;
      }
      if (data?.wallet) {
        dispatchWalletUpdated(data.wallet);
      }
      setWithdrawFeedback({
        type: "success",
        text:
          data?.message ||
          t(
            "ref_withdraw_success",
            "Çekim talebiniz alındı. Hakediş profilinizdeki hesaba işleme alınacaktır."
          ),
      });
      await loadSummary();
    } catch {
      setWithdrawFeedback({
        type: "error",
        text: t("ref_withdraw_err", "Çekim talebi gönderilemedi. Lütfen tekrar deneyin."),
      });
    } finally {
      setWithdrawing(false);
    }
  };

  const formatDate = (iso?: string | null) => {
    if (!iso) return "—";
    try {
      const locale =
        language === "tr"
          ? "tr-TR"
          : language === "de"
          ? "de-DE"
          : language === "es"
          ? "es-ES"
          : language === "fr"
          ? "fr-FR"
          : language === "it"
          ? "it-IT"
          : language === "ru"
          ? "ru-RU"
          : "en-US";
      return new Intl.DateTimeFormat(locale, {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }).format(new Date(iso));
    } catch {
      return iso.slice(0, 10);
    }
  };

  const renderStatusBadge = (item: ReferralItem) => {
    const st = String(item.status || "pending").toLowerCase();
    if (st === "available") {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 border border-emerald-500/40 text-emerald-600 dark:text-emerald-300">
          <CheckCircle2 className="w-3 h-3" />
          <span>{t("ref_status_available", "Kullanılabilir")}</span>
        </span>
      );
    }
    if (st === "locked") {
      return (
        <span
          title={
            item.unlock_at
              ? `${t("ref_unlock_date", "Açılış tarihi")}: ${formatDate(item.unlock_at)}`
              : undefined
          }
          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 border border-amber-500/40 text-amber-700 dark:text-amber-300"
        >
          <Lock className="w-3 h-3" />
          <span>
            {t("ref_status_locked", "14 Gün Kilitli")}
            {item.unlock_at ? ` • ${formatDate(item.unlock_at)}` : ""}
          </span>
        </span>
      );
    }
    if (st === "cancelled") {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-500/15 border border-rose-500/40 text-rose-600 dark:text-rose-300">
          <XCircle className="w-3 h-3" />
          <span>{t("ref_status_cancelled", "İptal / İade")}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-200 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300">
        <Clock className="w-3 h-3" />
        <span>{t("ref_status_pending", "Kayıt Oldu (PRO Bekliyor)")}</span>
      </span>
    );
  };

  if (!user || isGuest) {
    return (
      <div
        className={`min-h-[calc(100vh-64px)] flex items-center justify-center p-6 ${
          isDark ? "bg-[#0B0F19] text-slate-100" : "bg-[#dce3ec] text-slate-900"
        }`}
      >
        <div
          className={`max-w-md w-full rounded-3xl border p-7 text-center space-y-4 shadow-xl ${
            isDark ? "bg-slate-900 border-slate-800" : "bg-white border-slate-300"
          }`}
        >
          <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-500">
            <Gift className="w-7 h-7" />
          </div>
          <h1 className="text-xl font-black">
            {t("ref_title", "Davet Et & Kazan")}
          </h1>
          <p className={`text-xs leading-relaxed ${isDark ? "text-slate-400" : "text-slate-600"}`}>
            {t(
              "ref_guest_desc",
              "Kişisel davet linkini oluşturmak ve arkadaşlarının ilk PRO aboneliğinden %30'a varan komisyon kazanmak için giriş yap."
            )}
          </p>
          <button
            type="button"
            onClick={() => openAuthModal("login")}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-indigo-600 hover:from-emerald-400 hover:to-indigo-500 text-white font-black text-sm shadow-lg transition cursor-pointer"
          >
            {t("nav_auth_cta", "Giriş Yap / Kayıt Ol")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`min-h-[calc(100vh-64px)] py-6 px-4 sm:px-6 lg:px-8 ${
        isDark ? "bg-[#0B0F19] text-slate-100" : "bg-[#dce3ec] text-slate-900"
      }`}
    >
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Başlık */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight flex items-center gap-2.5">
              <span className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-500">
                <Gift className="w-5 h-5" />
              </span>
              <span>{t("ref_title", "Davet Et & Kazan")}</span>
            </h1>
            <p className={`text-xs sm:text-sm ${isDark ? "text-slate-400" : "text-slate-600"}`}>
              {t(
                "ref_subtitle",
                "Arkadaşlarını davet et: İlk aylık PRO aboneliğinden %30, ilk yıllık PRO aboneliğinden %15 tek seferlik komisyon kazan."
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadSummary()}
            disabled={loading}
            className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
              isDark
                ? "bg-slate-900 hover:bg-slate-800 border-slate-800 text-slate-200"
                : "bg-white hover:bg-slate-50 border-slate-300 text-slate-800"
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>{t("refresh", "Yenile")}</span>
          </button>
        </div>

        {error && (
          <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-rose-700 dark:text-rose-200 text-xs font-bold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* 1. DAVET LİNKİ KARTI */}
        <section
          className={`rounded-3xl border p-5 sm:p-6 shadow-lg space-y-4 ${
            isDark
              ? "bg-gradient-to-br from-slate-900 via-indigo-950/35 to-slate-900 border-indigo-500/30"
              : "bg-white border-indigo-200"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Share2 className="w-4 h-4 text-indigo-500" />
              <h2 className="text-sm sm:text-base font-black">
                {t("ref_invite_card_title", "Kişisel Davet Linkin")}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300">
                {t("ref_rate_monthly", "Aylık PRO: %30")}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-500/35 text-indigo-700 dark:text-indigo-300">
                {t("ref_rate_yearly", "Yıllık PRO: %15")}
              </span>
              {summary?.referral_code && (
                <button
                  type="button"
                  onClick={() => void handleCopyCode()}
                  title={t("ref_code_copy_title", "Sadece davet kodunu kopyala")}
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-800 dark:text-amber-300 font-mono transition cursor-pointer active:scale-95"
                >
                  {codeCopied ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-500" />
                      <span>{t("copied", "Kopyalandı!")}</span>
                    </>
                  ) : (
                    <>
                      <span>{summary.referral_code}</span>
                      <Copy className="w-3 h-3 opacity-80" />
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div
              className={`flex-1 px-4 py-3 rounded-2xl border font-mono text-xs sm:text-sm truncate select-all ${
                isDark
                  ? "bg-slate-950/90 border-slate-800 text-indigo-200"
                  : "bg-slate-50 border-slate-300 text-slate-900"
              }`}
            >
              {inviteLink || (loading ? "..." : "https://vocaship.com/?ref=...")}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                disabled={!inviteLink}
                className="flex-1 sm:flex-initial px-4 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-black flex items-center justify-center gap-1.5 shadow-md shadow-indigo-600/25 transition cursor-pointer active:scale-95 disabled:opacity-50"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? t("copied", "Kopyalandı") : t("btn_copy_link", "Linki Kopyala")}</span>
              </button>

              <button
                type="button"
                onClick={handleShareWhatsApp}
                disabled={!inviteLink}
                title="WhatsApp"
                className="px-3.5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center gap-1.5 transition cursor-pointer active:scale-95 disabled:opacity-50"
              >
                <span>WhatsApp</span>
              </button>

              <button
                type="button"
                onClick={handleShareTelegram}
                disabled={!inviteLink}
                title="Telegram"
                className="px-3.5 py-3 rounded-2xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-black flex items-center gap-1.5 transition cursor-pointer active:scale-95 disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Telegram</span>
              </button>
            </div>
          </div>
        </section>

        {/* 2. 3 ÖZET İSTATİSTİK KARTI */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div
            className={`rounded-2xl border p-4 sm:p-5 space-y-1.5 ${
              isDark ? "bg-slate-900/90 border-slate-800" : "bg-white border-slate-300"
            }`}
          >
            <div className="flex items-center justify-between text-xs font-bold text-amber-600 dark:text-amber-400">
              <span>{t("ref_stat_locked", "Bekleyen (14 Gün Kilitli)")}</span>
              <Lock className="w-4 h-4" />
            </div>
            <div className="text-2xl font-black font-mono tabular-nums">
              {formatWalletAmount(lockedAmount, activeCurrency)}
            </div>
            <p className={`text-[11px] ${isDark ? "text-slate-400" : "text-slate-600"}`}>
              {t(
                "ref_stat_locked_sub",
                "14 günlük iade koruma süresi dolduğunda otomatik çözülür."
              )}
            </p>
          </div>

          <div
            className={`rounded-2xl border p-4 sm:p-5 space-y-1.5 ${
              isDark ? "bg-slate-900/90 border-slate-800" : "bg-white border-slate-300"
            }`}
          >
            <div className="flex items-center justify-between text-xs font-bold text-emerald-600 dark:text-emerald-400">
              <span>{t("ref_stat_available", "Kullanılabilir Bakiye")}</span>
              <Wallet className="w-4 h-4" />
            </div>
            <div className="text-2xl font-black font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
              {formatWalletAmount(availableAmount, activeCurrency)}
            </div>
            <p className={`text-[11px] ${isDark ? "text-slate-400" : "text-slate-600"}`}>
              {t(
                "ref_stat_available_sub",
                "PRO yenileme, bilet veya çekim için hazır tutar."
              )}
            </p>
          </div>

          <div
            className={`rounded-2xl border p-4 sm:p-5 space-y-1.5 ${
              isDark ? "bg-slate-900/90 border-slate-800" : "bg-white border-slate-300"
            }`}
          >
            <div className="flex items-center justify-between text-xs font-bold text-indigo-600 dark:text-indigo-400">
              <span>{t("ref_stat_total_invited", "Toplam Davet")}</span>
              <Users className="w-4 h-4" />
            </div>
            <div className="text-2xl font-black font-mono tabular-nums">
              {totalInvited}
            </div>
            <p className={`text-[11px] ${isDark ? "text-slate-400" : "text-slate-600"}`}>
              {t(
                "ref_stat_total_sub",
                "Davet linkinle kayıt olan toplam kullanıcı sayısı."
              )}
            </p>
          </div>
        </section>

        {/* 3. ÇEKİM ALT LİMİTİ İLERLEME ÇUBUĞU & AKSİYONLAR */}
        <section
          className={`rounded-3xl border p-5 space-y-4 ${
            isDark ? "bg-slate-900/90 border-slate-800" : "bg-white border-slate-300"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black">
                {t("ref_threshold_title", "Çekim Alt Limiti")} (300 ₺ / $20 / €20)
              </h3>
              <p className={`text-xs mt-0.5 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                {canWithdraw
                  ? t(
                      "ref_threshold_ready",
                      "Çekim alt limitine ulaştınız! Bakiyenizi hakediş hesabınıza talep edebilirsiniz."
                    )
                  : t(
                      "ref_threshold_below",
                      "Alt limitin altındaki bakiyenizi PRO üyelik veya bilet alımında kullanabilirsiniz."
                    )}
              </p>
            </div>
            <span className="text-xs font-mono font-black px-3 py-1 rounded-full bg-indigo-500/15 border border-indigo-500/35 text-indigo-700 dark:text-indigo-300">
              {formatWalletAmount(availableAmount, activeCurrency)} /{" "}
              {formatWalletAmount(minThreshold, activeCurrency)} ({progressPercent}%)
            </span>
          </div>

          <div
            className={`w-full h-3 rounded-full overflow-hidden ${
              isDark ? "bg-slate-800" : "bg-slate-200"
            }`}
          >
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                canWithdraw
                  ? "bg-gradient-to-r from-emerald-500 to-teal-400"
                  : "bg-gradient-to-r from-indigo-500 to-violet-500"
              }`}
              style={{ width: `${Math.max(progressPercent, availableAmount > 0 ? 4 : 0)}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className={`text-xs ${isDark ? "text-slate-400" : "text-slate-600"}`}>
              {canWithdraw
                ? t("ref_payout_profile_hint", "Ödeme profili ayarlarınız üzerinden aktarılır.")
                : `${t("ref_remaining_for_withdraw", "Çekim için kalan:")} ${formatWalletAmount(
                    remainingToWithdraw,
                    activeCurrency
                  )}`}
            </span>

            <div className="flex flex-wrap items-center gap-2">
              {!canWithdraw ? (
                <button
                  type="button"
                  onClick={() => setIsProModalOpen(true)}
                  className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-emerald-500 hover:from-amber-400 hover:to-emerald-400 text-slate-950 font-black text-xs sm:text-sm flex items-center gap-1.5 shadow-md transition cursor-pointer active:scale-95"
                >
                  <Crown className="w-4 h-4" />
                  <span>{t("ref_use_for_pro_btn", "PRO İçin Kullan")}</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsInitialTab("payout");
                      setIsSettingsModalOpen(true);
                    }}
                    className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold transition cursor-pointer ${
                      isDark
                        ? "bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200"
                        : "bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-800"
                    }`}
                  >
                    {t("ref_payout_settings_btn", "Ödeme Profili")}
                  </button>
                  <button
                    type="button"
                    disabled={withdrawing}
                    onClick={() => void handleWithdraw()}
                    className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-white font-black text-xs sm:text-sm flex items-center gap-1.5 shadow-lg shadow-emerald-600/25 transition cursor-pointer active:scale-95 disabled:opacity-50"
                  >
                    {withdrawing ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ArrowUpRight className="w-4 h-4" />
                    )}
                    <span>{t("ref_withdraw_btn", "Çekim Talep Et")}</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {withdrawFeedback && (
            <div
              className={`p-3 rounded-xl border text-xs font-bold ${
                withdrawFeedback.type === "success"
                  ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-200"
                  : "bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-200"
              }`}
            >
              {withdrawFeedback.text}
            </div>
          )}
        </section>

        {/* 4. DAVET GEÇMİŞİ TABLOSU */}
        <section
          className={`rounded-3xl border overflow-hidden ${
            isDark ? "bg-slate-900/90 border-slate-800" : "bg-white border-slate-300"
          }`}
        >
          <div
            className={`px-5 py-4 border-b flex items-center justify-between ${
              isDark ? "border-slate-800" : "border-slate-200"
            }`}
          >
            <h3 className="text-sm font-black">
              {t("ref_history_title", "Davet Geçmişi")}
            </h3>
            <span className={`text-xs font-mono ${isDark ? "text-slate-400" : "text-slate-600"}`}>
              {summary?.referrals?.length || 0} {t("ref_records_unit", "kayıt")}
            </span>
          </div>

          {loading && !summary ? (
            <div className="p-8 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{t("loading", "Yükleniyor...")}</span>
            </div>
          ) : !summary || summary.referrals.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-sm font-bold">
                {t("ref_history_empty_title", "Henüz davet edilen kullanıcı yok")}
              </p>
              <p className={`text-xs ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                {t(
                  "ref_history_empty_desc",
                  "Yukarıdaki davet linkini arkadaşlarınla paylaş; kayıt olup PRO'ya geçtiklerinde komisyonun burada listelenecek."
                )}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr
                    className={`border-b text-[11px] uppercase tracking-wider font-extrabold ${
                      isDark
                        ? "border-slate-800 bg-slate-950/60 text-slate-400"
                        : "border-slate-200 bg-slate-50 text-slate-600"
                    }`}
                  >
                    <th className="px-5 py-3">{t("ref_col_date", "Tarih")}</th>
                    <th className="px-5 py-3">{t("ref_col_user", "Kullanıcı")}</th>
                    <th className="px-5 py-3">{t("ref_col_plan", "Plan")}</th>
                    <th className="px-5 py-3">{t("ref_col_commission", "Komisyon")}</th>
                    <th className="px-5 py-3">{t("ref_col_status", "Durum")}</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${isDark ? "divide-slate-800/70" : "divide-slate-200"}`}>
                  {summary.referrals.map((item) => (
                    <tr
                      key={item.id}
                      className={isDark ? "hover:bg-slate-800/40" : "hover:bg-slate-50"}
                    >
                      <td className="px-5 py-3.5 font-mono whitespace-nowrap">
                        {formatDate(item.converted_at || item.created_at)}
                      </td>
                      <td className="px-5 py-3.5 font-bold whitespace-nowrap">
                        {item.referred_name}
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        {item.plan_period === "yearly"
                          ? t("pay_yearly_pro", "Yıllık PRO")
                          : item.plan_period === "monthly"
                          ? t("pay_monthly_pro", "Aylık PRO")
                          : "—"}
                      </td>
                      <td className="px-5 py-3.5 font-mono font-black whitespace-nowrap">
                        {item.commission_amount > 0
                          ? formatWalletAmount(item.commission_amount, item.currency)
                          : "—"}
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        {renderStatusBadge(item)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <CheckoutModal
        isOpen={isProModalOpen}
        onClose={() => {
          setIsProModalOpen(false);
          void loadSummary();
        }}
        mode="pro_plan"
        reasonMessage={t(
          "ref_pro_checkout_reason",
          "Referans kazançlarınızla VocaShip PRO üyeliğinizi cüzdan bakiyenizden anında aktifleştirebilirsiniz."
        )}
      />
    </div>
  );
}
