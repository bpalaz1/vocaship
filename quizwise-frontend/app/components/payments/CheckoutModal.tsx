"use client";

import React, { useState, useEffect, useRef } from "react";
import { initializePaddle, type Paddle } from "@paddle/paddle-js";
import {
  X,
  Ticket,
  User,
  CheckCircle2,
  CreditCard,
  Loader2,
  Lock,
  Crown,
  Zap,
  Shield,
  Sparkles,
  Gift,
  ChevronDown,
} from "lucide-react";
import { useLanguage } from "../../context/LanguageContext";
import { useAuth, getAuthToken } from "../../context/AuthContext";
import { useProfile } from "../../context/ProfileContext";
import { API_BASE } from "../../config";
import {
  getOrInitPaddle,
  getPaddleEnvironment,
  createPaddleEventCallback,
} from "./PaddleCheckoutListener";
import WalletTopUpModal, {
  dispatchWalletUpdated,
  formatWalletAmount,
  WALLET_UPDATED_EVENT,
  WalletState,
} from "./WalletTopUpModal";

function extractTransactionId(data: any): string | null {
  const directId =
    typeof data?.transaction_id === "string" && data.transaction_id.trim()
      ? data.transaction_id.trim()
      : typeof data?.data?.id === "string" && data.data.id.trim()
      ? data.data.id.trim()
      : null;
  if (directId) return directId;

  const checkoutUrl = data?.checkout_url || data?.checkout?.url;
  if (typeof checkoutUrl === "string" && checkoutUrl.trim()) {
    try {
      const parsed = new URL(
        checkoutUrl,
        typeof window !== "undefined" ? window.location.origin : "https://vocaship.com"
      );
      const ptxn = parsed.searchParams.get("_ptxn");
      if (ptxn && ptxn.trim()) return ptxn.trim();
    } catch {
      const match = checkoutUrl.match(/[?&]_ptxn=([^&#]+)/);
      if (match?.[1]) return decodeURIComponent(match[1]);
    }
  }
  return null;
}

export interface ClassTicketCheckoutInfo {
  className: string;
  inviteSlug?: string;
  teacherName?: string;
  price: number;
  currency: string;
  billingType?: "one_time" | "monthly" | string;
  sessionSummary?: string | null;
}

export interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: "class_ticket" | "pro_plan";
  classInfo?: ClassTicketCheckoutInfo | null;
  reasonMessage?: string | null;
  isProcessing?: boolean;
  onConfirmClassCheckout?: () => void | Promise<void>;
  onConfirmProCheckout?: (billingCycle: "monthly" | "yearly") => void | Promise<void>;
}

const PRO_PLAN_FEATURES = [
  "Sınırsız canlı sınıf oluşturma ve akıllı tahta oturumları",
  "AI ile metinlerden otomatik soru ve hedef kelime çıkarma",
  "Sınırsız Speaking Lounge ve özel kelime havuzları",
];

export default function CheckoutModal({
  isOpen,
  onClose,
  mode,
  classInfo,
  reasonMessage,
  isProcessing = false,
  onConfirmClassCheckout,
  onConfirmProCheckout,
}: CheckoutModalProps) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const { userProfile, updateProfile, refreshProfile } = useProfile();
  const paddleRef = useRef<Paddle | undefined>(undefined);
  const [proBillingCycle, setProBillingCycle] = useState<"monthly" | "yearly">(
    "yearly"
  );
  const [cardHolder, setCardHolder] = useState("");
  const [cardNumber, setCardNumber] = useState("");
  const [cardExpiry, setCardExpiry] = useState("");
  const [cardCvc, setCardCvc] = useState("");
  const [cardError, setCardError] = useState<string | null>(null);
  const [isClassCardPopupOpen, setIsClassCardPopupOpen] = useState<boolean>(false);
  const [paddleError, setPaddleError] = useState<string | null>(null);
  const [internalProcessing, setInternalProcessing] = useState(false);

  // Cüzdan Bakiyesi ile PRO Satın Alma Durumları
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [walletCurrency, setWalletCurrency] = useState<string>("TRY");
  const [walletLoaded, setWalletLoaded] = useState<boolean>(false);
  const [walletPurchasing, setWalletPurchasing] = useState<boolean>(false);
  const [walletSuccessMsg, setWalletSuccessMsg] = useState<string | null>(null);
  const [isWalletTopUpOpen, setIsWalletTopUpOpen] = useState<boolean>(false);

  // Opsiyonel Davet Kodu (varsayılan kapalı, zaten PRO veya referred_by varsa gizli)
  const [isRefBoxOpen, setIsRefBoxOpen] = useState<boolean>(false);
  const [refCodeInput, setRefCodeInput] = useState<string>("");
  const [refApplying, setRefApplying] = useState<boolean>(false);
  const [refAppliedCode, setRefAppliedCode] = useState<string | null>(null);
  const [refDiscountAmount, setRefDiscountAmount] = useState<number>(0);
  const [refErrorMsg, setRefErrorMsg] = useState<string | null>(null);
  const [hasExistingReferrer, setHasExistingReferrer] = useState<boolean>(false);

  const isAlreadyPro = Boolean(
    user?.isPro ||
      user?.planTier === "pro" ||
      user?.role === "admin" ||
      userProfile?.is_pro ||
      userProfile?.planTier === "pro" ||
      userProfile?.plan_tier === "pro"
  );

  const effectiveProcessing = isProcessing || internalProcessing || walletPurchasing;
  const activeUid = String(
    user?.id || userProfile?.id || userProfile?.user_id || ""
  ).trim();

  // PRO planının cüzdan para birimine karşılık gelen liste fiyatı & ilk ödeme 1 aylık %10 davet indirimi
  const proWalletAmount =
    walletCurrency === "TRY"
      ? proBillingCycle === "yearly"
        ? 1099
        : 149
      : proBillingCycle === "yearly"
      ? 59
      : 7.99;
  const defaultOneMonthDiscount = walletCurrency === "TRY" ? 14.9 : 0.8;
  const appliedDiscountAmount =
    refAppliedCode && !isAlreadyPro
      ? refDiscountAmount > 0
        ? refDiscountAmount
        : defaultOneMonthDiscount
      : 0;
  const proFinalWalletAmount = Math.max(
    0,
    Math.round((proWalletAmount - appliedDiscountAmount) * 100) / 100
  );
  const hasEnoughWalletForPro = Boolean(
    activeUid && walletLoaded && walletBalance >= proFinalWalletAmount
  );
  const missingProWalletAmount = Math.max(
    0,
    Math.round((proFinalWalletAmount - walletBalance) * 100) / 100
  );

  // PRO modalı açıldığında cüzdan bakiyesini yükle ve canlı güncellemeleri dinle
  useEffect(() => {
    if (!isOpen || mode !== "pro_plan" || !activeUid) {
      return;
    }
    let cancelled = false;
    const loadWallet = async () => {
      try {
        const cleanedBase = (API_BASE || "").replace(/\/+$/, "");
        const walletUrl = cleanedBase.endsWith("/api/v1")
          ? `${cleanedBase}/wallet/me?user_id=${encodeURIComponent(activeUid)}`
          : `${cleanedBase}/api/v1/wallet/me?user_id=${encodeURIComponent(activeUid)}`;
        const res = await fetch(walletUrl, { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (!cancelled && data?.wallet) {
          setWalletBalance(Number(data.wallet.available_balance || 0));
          setWalletCurrency(String(data.wallet.currency || "TRY").toUpperCase());
          setWalletLoaded(true);
        }
      } catch {}
    };
    void loadWallet();

    const handleWalletEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<WalletState>).detail;
      if (detail && typeof detail.available_balance === "number") {
        setWalletBalance(Number(detail.available_balance));
        if (detail.currency) setWalletCurrency(String(detail.currency).toUpperCase());
        setWalletLoaded(true);
      }
    };
    window.addEventListener(WALLET_UPDATED_EVENT, handleWalletEvent);
    return () => {
      cancelled = true;
      window.removeEventListener(WALLET_UPDATED_EVENT, handleWalletEvent);
    };
  }, [isOpen, mode, activeUid]);

  // Paddle.js ön-başlatma & ödeme tamamlandığında modalı kapatma
  useEffect(() => {
    let active = true;
    getOrInitPaddle().then((paddleInstance) => {
      if (active && paddleInstance) {
        paddleRef.current = paddleInstance;
      }
    });
    const handleCompletedClose = () => {
      onClose();
    };
    window.addEventListener(
      "vocaship_paddle_checkout_completed",
      handleCompletedClose
    );
    return () => {
      active = false;
      window.removeEventListener(
        "vocaship_paddle_checkout_completed",
        handleCompletedClose
      );
    };
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) {
      setProBillingCycle("yearly");
      setCardError(null);
      setIsClassCardPopupOpen(false);
      setPaddleError(null);
      setInternalProcessing(false);
      setWalletPurchasing(false);
      setWalletSuccessMsg(null);
      setIsWalletTopUpOpen(false);
      setIsRefBoxOpen(false);
      setRefApplying(false);
      setRefAppliedCode(null);
      setRefDiscountAmount(0);
      setRefErrorMsg(null);
    } else if (mode === "pro_plan") {
      try {
        const storedRef = (localStorage.getItem("vocaship_ref_code") || "").trim().toUpperCase();
        setRefCodeInput(storedRef);
      } catch {
        setRefCodeInput("");
      }
      // Kullanıcının mevcut referred_by durumunu kontrol et
      const authToken = getAuthToken();
      if (authToken && !isAlreadyPro) {
        const cleanBase = (API_BASE || "").replace(/\/+$/, "");
        const meUrl = cleanBase.endsWith("/api/v1") ? `${cleanBase}/auth/me` : `${cleanBase}/api/v1/auth/me`;
        fetch(meUrl, {
          headers: { Authorization: `Bearer ${authToken}` },
          cache: "no-store",
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((meData) => {
            if (meData && meData.referred_by) {
              setHasExistingReferrer(true);
            } else {
              setHasExistingReferrer(false);
            }
          })
          .catch(() => {});
      }
    }
  }, [isOpen, mode, isAlreadyPro]);

  // Cüzdan para birimi yüklendiğinde/değiştiğinde uygulanan davet indirimini güncelle
  useEffect(() => {
    if (refAppliedCode) {
      setRefDiscountAmount(walletCurrency === "TRY" ? 14.9 : 0.8);
    }
  }, [walletCurrency, refAppliedCode]);

  const handleApplyReferralCode = async () => {
    const clean = refCodeInput.trim().toUpperCase();
    if (!clean) return;
    setRefApplying(true);
    setRefErrorMsg(null);
    try {
      const cleanBase = (API_BASE || "").replace(/\/+$/, "");
      const url = cleanBase.endsWith("/api/v1")
        ? `${cleanBase}/referrals/validate`
        : `${cleanBase}/api/v1/referrals/validate`;
      const authToken = getAuthToken();
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          user_id: activeUid || undefined,
          ref_code: clean,
          currency: walletCurrency,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.valid === false) {
        const errCode = data?.detail?.error || data?.error || "";
        if (errCode === "SELF_REFERRAL") {
          setRefErrorMsg(t("checkout_invite_self_msg", "Kendi davet kodunuzu kullanamazsınız."));
        } else if (errCode === "ALREADY_PRO") {
          setRefErrorMsg(
            t("checkout_invite_already_pro_msg", "Mevcut PRO üyeliklerde davet indirimi uygulanmaz.")
          );
        } else if (errCode === "ALREADY_REFERRED" || errCode === "ALREADY_USED") {
          setRefErrorMsg(
            t(
              "checkout_invite_already_used_msg",
              "Davet indirimi yalnızca ilk PRO ödemesinde bir kez kullanılabilir."
            )
          );
        } else {
          setRefErrorMsg(
            (typeof data?.detail?.message === "string" && data.detail.message) ||
              t("checkout_invite_invalid_msg", "Geçersiz davet kodu.")
          );
        }
        setRefAppliedCode(null);
        setRefDiscountAmount(0);
        return;
      }
      const applied = String(data?.referral_code || clean).toUpperCase();
      const validatedDiscount = Number(data?.discount_amount);
      setRefAppliedCode(applied);
      setRefCodeInput(applied);
      setRefDiscountAmount(
        Number.isFinite(validatedDiscount) && validatedDiscount > 0
          ? validatedDiscount
          : walletCurrency === "TRY"
          ? 14.9
          : 0.8
      );
      setRefErrorMsg(null);
      try {
        localStorage.removeItem("vocaship_ref_code");
      } catch {}
    } catch {
      setRefErrorMsg(t("checkout_invite_invalid_msg", "Geçersiz davet kodu."));
      setRefAppliedCode(null);
      setRefDiscountAmount(0);
    } finally {
      setRefApplying(false);
    }
  };

  const handlePurchaseProWithWallet = async () => {
    setPaddleError(null);
    setWalletSuccessMsg(null);
    if (!activeUid) {
      setPaddleError(t("wallet_err_auth", "İşlem için lütfen giriş yapın."));
      return;
    }
    setWalletPurchasing(true);
    try {
      const cleanedBase = (API_BASE || "").replace(/\/+$/, "");
      const url = cleanedBase.endsWith("/api/v1")
        ? `${cleanedBase}/wallet/purchase-pro`
        : `${cleanedBase}/api/v1/wallet/purchase-pro`;

      const authToken = getAuthToken();
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          user_id: activeUid,
          plan_period: proBillingCycle,
          amount: proFinalWalletAmount,
          currency: walletCurrency,
          ...(refAppliedCode
            ? { ref_code: refAppliedCode }
            : !refErrorMsg && refCodeInput.trim()
            ? { ref_code: refCodeInput.trim().toUpperCase() }
            : {}),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.status === 402) {
        setPaddleError(
          data?.detail || t("wallet_pro_insufficient", "PRO üyelik için cüzdan bakiyeniz yetersiz.")
        );
        setIsWalletTopUpOpen(true);
        return;
      }
      if (!res.ok) {
        setPaddleError(data?.detail || t("wallet_pro_err", "Cüzdan ile PRO abonelik tamamlanamadı."));
        return;
      }

      if (data?.wallet) {
        setWalletBalance(Number(data.wallet.available_balance || 0));
        dispatchWalletUpdated(data.wallet);
      }

      // localStorage + AuthContext + ProfileContext anlık PRO güncellemesi
      try {
        localStorage.setItem("vocaship_plan_tier", "pro");
        const rawAuth = localStorage.getItem("vorego_auth_user");
        if (rawAuth) {
          const parsedAuth = JSON.parse(rawAuth);
          localStorage.setItem(
            "vorego_auth_user",
            JSON.stringify({
              ...parsedAuth,
              isPro: true,
              isEducator: true,
              planTier: "pro",
              tier: "pro",
              monthlyClubsLimit: null,
              subscriptionStatus: "active",
              trialDaysLeft: null,
            })
          );
        }
        const rawProf = localStorage.getItem("vocaship_profile");
        if (rawProf) {
          const parsedProf = JSON.parse(rawProf);
          localStorage.setItem(
            "vocaship_profile",
            JSON.stringify({
              ...parsedProf,
              is_pro: true,
              plan_tier: "pro",
              planTier: "pro",
              subscription_status: "active",
              trial_days_left: null,
            })
          );
        }
      } catch {}

      window.dispatchEvent(new CustomEvent("vocaship_pro_activated"));
      try {
        await updateProfile({
          is_pro: true,
          plan_tier: "pro",
          planTier: "pro",
          subscription_status: "active",
          trial_days_left: null,
        } as any);
        await refreshProfile();
      } catch {}

      if (onConfirmProCheckout) {
        await onConfirmProCheckout(proBillingCycle);
      }

      setWalletSuccessMsg(
        t("wallet_pro_activated", "VocaShip PRO üyeliğiniz cüzdan bakiyenizle anında aktifleştirildi! 🎉")
      );
      setTimeout(() => {
        onClose();
      }, 1200);
    } catch {
      setPaddleError(t("wallet_pro_err", "Cüzdan ile PRO abonelik tamamlanamadı."));
    } finally {
      setWalletPurchasing(false);
    }
  };

  const handleFillTestCard = () => {
    setCardHolder("AYILMAZ DEMO");
    setCardNumber("4543 6000 1234 5678");
    setCardExpiry("12/28");
    setCardCvc("842");
    setCardError(null);
  };

  const validateCardFields = () => {
    const cleanNum = cardNumber.replace(/\s+/g, "");
    if (!cardHolder.trim() || cleanNum.length < 12 || !cardExpiry.trim() || cardCvc.trim().length < 3) {
      setCardError(
        t(
          "pay_card_validation",
          "Lütfen kart bilgilerini eksiksiz girin veya 'Test Kartı Bilgilerini Doldur' butonunu kullanın."
        )
      );
      return false;
    }
    setCardError(null);
    return true;
  };

  const handleCompleteProPayment = async () => {
    setPaddleError(null);
    setInternalProcessing(true);
    try {
      const uid =
        user?.id ||
        userProfile?.id ||
        userProfile?.user_id ||
        "00000000-0000-0000-0000-000000000001";
      const email = user?.email || userProfile?.email || undefined;

      const cleanedBase = (API_BASE || "").replace(/\/+$/, "");
      const paddleUrl = cleanedBase.endsWith("/api/v1")
        ? `${cleanedBase}/payments/paddle/checkout`
        : `${cleanedBase}/api/v1/payments/paddle/checkout`;

      const res = await fetch(paddleUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: uid,
          email,
          plan_period: proBillingCycle,
          currency: walletCurrency,
          ...(refAppliedCode
            ? { ref_code: refAppliedCode }
            : !refErrorMsg && refCodeInput.trim()
            ? { ref_code: refCodeInput.trim().toUpperCase() }
            : {}),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPaddleError(
          data?.detail || t("wallet_paddle_session_err", "Paddle ödeme oturumu başlatılamadı. Lütfen tekrar deneyin.")
        );
        return;
      }

      const transactionId = extractTransactionId(data);

      if (!transactionId) {
        setPaddleError(t("wallet_paddle_tx_err", "Paddle işlem numarası alınamadı."));
        return;
      }

      const rawToken = (process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN || "").trim();
      const environment: "sandbox" | "production" = rawToken.startsWith("test_")
        ? "sandbox"
        : "production";

      let paddle = paddleRef.current || (await getOrInitPaddle());
      if (!paddle) {
        if (!rawToken) {
          setPaddleError(
            t("pay_paddle_no_token_err", "Paddle ödeme penceresi başlatılamadı: NEXT_PUBLIC_PADDLE_CLIENT_TOKEN tanımlı değil.")
          );
          return;
        }
        try {
          paddle = await initializePaddle({
            environment,
            token: rawToken,
            eventCallback: createPaddleEventCallback(),
          });
        } catch (initErr: any) {
          setPaddleError(
            `${t("pay_paddle_init_err", "Paddle başlatılamadı:")} ${initErr?.message || String(initErr)}`
          );
          return;
        }
      }

      if (!paddle) {
        setPaddleError(
          t("pay_paddle_check_token_err", "Paddle ödeme penceresi başlatılamadı. Lütfen NEXT_PUBLIC_PADDLE_CLIENT_TOKEN ayarını kontrol edin.")
        );
        return;
      }

      paddleRef.current = paddle;
      if (onConfirmProCheckout) {
        await onConfirmProCheckout(proBillingCycle);
      }
      onClose();
      paddle.Checkout.open({ transactionId });
    } catch (err: any) {
      setPaddleError(
        `${t("pay_paddle_generic_err", "Paddle ödeme hatası:")} ${err?.message || t("pay_paddle_conn_err", "Paddle ödeme sunucusuna bağlanılamadı.")}`
      );
    } finally {
      setInternalProcessing(false);
    }
  };

  const handleCompleteClassPayment = async () => {
    if (!validateCardFields()) return;
    if (onConfirmClassCheckout) {
      await onConfirmClassCheckout();
      setIsClassCardPopupOpen(false);
    }
  };

  const renderCardForm = () => (
    <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
          <CreditCard className="w-3.5 h-3.5 text-emerald-400" />
          <span>{t("pay_card_info_hdr", "Kart Bilgileri")}</span>
        </span>
        <button
          type="button"
          onClick={handleFillTestCard}
          className="px-2.5 py-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 text-[11px] font-bold text-indigo-300 flex items-center gap-1 transition cursor-pointer"
        >
          <Sparkles className="w-3 h-3" />
          <span>{t("pay_fill_test_card", "Test Kartı Bilgilerini Doldur")}</span>
        </button>
      </div>

      <input
        type="text"
        value={cardHolder}
        onChange={(e) => setCardHolder(e.target.value)}
        placeholder={t("pay_card_holder_ph", "Kart Üzerindeki İsim")}
        className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-800 focus:border-emerald-500 text-xs text-white placeholder-slate-500 focus:outline-none"
      />

      <input
        type="text"
        maxLength={19}
        value={cardNumber}
        onChange={(e) => setCardNumber(e.target.value)}
        placeholder="4543 6000 1234 5678"
        className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-800 focus:border-emerald-500 text-xs text-white placeholder-slate-500 focus:outline-none font-mono"
      />

      <div className="grid grid-cols-2 gap-2.5">
        <input
          type="text"
          maxLength={5}
          value={cardExpiry}
          onChange={(e) => setCardExpiry(e.target.value)}
          placeholder={t("pay_card_expiry_ph", "AA/YY")}
          className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-800 focus:border-emerald-500 text-xs text-white placeholder-slate-500 focus:outline-none font-mono"
        />
        <input
          type="text"
          maxLength={4}
          value={cardCvc}
          onChange={(e) => setCardCvc(e.target.value)}
          placeholder="CVC"
          className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-800 focus:border-emerald-500 text-xs text-white placeholder-slate-500 focus:outline-none font-mono"
        />
      </div>

      {cardError && (
        <p className="text-[11px] text-rose-400 font-medium">{cardError}</p>
      )}
    </div>
  );

  if (!isOpen) return null;

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md animate-in fade-in duration-150 overflow-y-auto"
    >
      <div
        data-testid="checkout-modal"
        onMouseDown={(e) => e.stopPropagation()}
        className="relative w-full max-w-lg p-6 sm:p-8 rounded-3xl bg-white dark:bg-slate-900 border border-amber-500/40 shadow-2xl space-y-5 text-slate-900 dark:text-slate-100 my-auto"
      >
        <button
          type="button"
          onClick={onClose}
          disabled={isProcessing}
          className="absolute top-5 right-5 p-2 rounded-xl bg-slate-800/80 hover:bg-slate-800 text-slate-400 hover:text-white transition cursor-pointer"
          aria-label={t("close", "Kapat")}
        >
          <X className="w-4 h-4" />
        </button>

        {mode === "class_ticket" && classInfo ? (
          <>
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800 pr-8">
              <div className="flex items-center gap-2">
                <Ticket className="w-5 h-5 text-amber-500 dark:text-amber-400" />
                <span className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300 font-mono">
                  {t("pay_ticket_hdr", "Bilet & Ödeme Ekranı")}
                </span>
              </div>
              {classInfo.inviteSlug && (
                <span className="text-[11px] text-slate-600 dark:text-slate-400 font-mono">
                  {classInfo.inviteSlug}
                </span>
              )}
            </div>

            <div>
              <h2 className="text-xl font-black text-slate-900 dark:text-white">
                {classInfo.className}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>
                  {t("cls_teacher_lbl", "Eğitmen:")} {classInfo.teacherName || t("pay_default_teacher", "VocaShip Eğitmeni")}
                </span>
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-100 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-600 dark:text-slate-400">
                  {t("pay_ticket_amount_lbl", "Ders Bilet Tutarı:")}
                </span>
                <span className="text-2xl font-black text-emerald-700 dark:text-emerald-400 font-mono">
                  {classInfo.price} {classInfo.currency}
                </span>
              </div>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800/80 flex items-center justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-400">{t("pay_billing_freq", "Ödeme Sıklığı:")}</span>
                <span className="font-bold text-slate-900 dark:text-slate-200">
                  {classInfo.billingType === "monthly"
                    ? t("cls_cm_monthly_sub", "Aylık Düzenli Abonelik")
                    : t("cls_cm_one_time", "Tek Seferlik Bilet")}
                </span>
              </div>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800/80 flex items-center justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-400">{t("pay_rev_split", "Hakediş Bölüşümü:")}</span>
                <span className="text-indigo-700 dark:text-indigo-300 font-mono text-[11px]">
                  {t("cls_teacher_default", "Eğitmen")}: %88 ({(classInfo.price * 0.88).toFixed(2)}{" "}
                  {classInfo.currency}) • Platform: %12
                </span>
              </div>

              {classInfo.sessionSummary && (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800/80 flex items-center justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-400">{t("pay_session_time", "Oturum Zamanı:")}</span>
                  <span className="font-bold text-indigo-700 dark:text-indigo-300">
                    {classInfo.sessionSummary}
                  </span>
                </div>
              )}
            </div>

            <div className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>
                  {t("pay_feat1", "Akıllı tahtada canlı interaktif anlatım ve çizim katılımı")}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{t("pay_feat2", "Ders materyallerine ve notlara anında erişim")}</span>
              </div>
              <div className="flex items-center gap-2">
                <Shield className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{t("pay_feat3", "256-bit SSL korumalı geçici ödeme oturumu")}</span>
              </div>
            </div>

            <div className="pt-2 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setCardError(null);
                  setIsClassCardPopupOpen(true);
                }}
                disabled={effectiveProcessing}
                className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black text-xs sm:text-sm shadow-xl shadow-emerald-600/30 transition flex items-center justify-center gap-2 cursor-pointer active:scale-95 disabled:opacity-50"
              >
                <Lock className="w-4 h-4" />
                <span>
                  🔒 {t("wallet_open_secure_popup", "Güvenli Ödeme Penceresini Aç")} ({classInfo.price}{" "}
                  {classInfo.currency})
                </span>
              </button>

              <p className="text-[10px] text-center text-slate-500 flex items-center justify-center gap-1">
                <Lock className="w-3 h-3 text-slate-500" />
                <span>
                  {t("pay_privacy_note", "Ödeme bilgileriniz bu oturum dışında tarayıcıda saklanmaz.")}
                </span>
              </p>
            </div>

            {isClassCardPopupOpen && (
              <div
                className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-150"
                onMouseDown={(e) => {
                  if (e.target === e.currentTarget && !effectiveProcessing) {
                    setIsClassCardPopupOpen(false);
                  }
                }}
              >
                <div
                  onMouseDown={(e) => e.stopPropagation()}
                  className="w-full max-w-md rounded-3xl bg-slate-900 border border-emerald-500/40 shadow-2xl p-5 space-y-4 text-slate-100"
                >
                  <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                    <span className="text-sm font-black text-white">
                      🔒 {classInfo.className} ({classInfo.price} {classInfo.currency})
                    </span>
                    <button
                      type="button"
                      disabled={effectiveProcessing}
                      onClick={() => setIsClassCardPopupOpen(false)}
                      className="p-1.5 rounded-lg bg-slate-800 text-slate-300 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {renderCardForm()}

                  <button
                    type="button"
                    onClick={handleCompleteClassPayment}
                    disabled={effectiveProcessing}
                    className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black text-xs sm:text-sm shadow-lg shadow-emerald-600/30 transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {effectiveProcessing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{t("pay_verifying", "Ödeme Doğrulanıyor ve Bilet Tanımlanıyor...")}</span>
                      </>
                    ) : (
                      <>
                        <Lock className="w-4 h-4" />
                        <span>
                          {t("pay_complete_secure", "🔒 Güvenli Ödemeyi Tamamla")} ({classInfo.price}{" "}
                          {classInfo.currency})
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="space-y-2 pr-8">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs font-extrabold">
                <Crown className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
                <span>{t("pay_pro_badge", "PRO ÖDEME PLANI")}</span>
              </div>
              <h2 className="text-xl font-black text-slate-900 dark:text-white">
                {t("pay_pro_title", "VocaShip PRO Planını Seçin")}
              </h2>
              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                {reasonMessage ||
                  t("pay_pro_default_reason", "Seçtiğiniz kilitli PRO özelliğini etkinleştirmek için abonelik planınızı seçin.")}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setProBillingCycle("monthly")}
                className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                  proBillingCycle === "monthly"
                    ? "bg-indigo-50 dark:bg-indigo-600/20 border-indigo-500 dark:border-indigo-400 text-slate-900 dark:text-white ring-2 ring-indigo-500/30"
                    : "bg-slate-100 dark:bg-slate-950/70 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <div className="text-xs font-bold">{t("pay_monthly_pro", "Aylık PRO")}</div>
                <div className="text-lg font-black font-mono text-indigo-700 dark:text-indigo-300 mt-1">
                  $7.99/{t("pay_per_month", "ay")}
                </div>
                {walletCurrency === "TRY" && (
                  <div className="text-[10px] font-mono font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                    💳 149 ₺ / {t("pay_per_month", "ay")}
                  </div>
                )}
              </button>

              <button
                type="button"
                onClick={() => setProBillingCycle("yearly")}
                className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                  proBillingCycle === "yearly"
                    ? "bg-amber-50 dark:bg-amber-500/20 border-amber-500 dark:border-amber-400 text-slate-900 dark:text-white ring-2 ring-amber-500/30"
                    : "bg-slate-100 dark:bg-slate-950/70 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-bold">{t("pay_yearly_pro", "Yıllık PRO")}</span>
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold whitespace-nowrap">
                    {t("pay_discount_38", "%38 İndirim")}
                  </span>
                </div>
                <div className="text-lg font-black font-mono text-amber-700 dark:text-amber-300 mt-1">
                  $59/{t("pay_per_year", "yıl")}
                </div>
                {walletCurrency === "TRY" && (
                  <div className="text-[10px] font-mono font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                    💳 1.099 ₺ / {t("pay_per_year", "yıl")}
                  </div>
                )}
              </button>
            </div>

            {/* Cüzdan Bakiyesi ile Anında PRO Ödeme Bölümü */}
            {activeUid && (
              <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/25 border border-emerald-300 dark:border-emerald-500/35 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-emerald-900 dark:text-emerald-200">
                    💳 {t("wallet_balance_short", "Cüzdan Bakiyen:")}{" "}
                    <span className="font-mono font-black tabular-nums">
                      {walletLoaded ? formatWalletAmount(walletBalance, walletCurrency) : "..."}
                    </span>
                  </span>
                  {walletLoaded && !hasEnoughWalletForPro && (
                    <span className="text-[11px] font-bold font-mono text-amber-700 dark:text-amber-300">
                      {t("wallet_missing_lbl", "Eksik tutar:")}{" "}
                      {formatWalletAmount(missingProWalletAmount, walletCurrency)}
                    </span>
                  )}
                </div>

                {hasEnoughWalletForPro && (
                  <button
                    type="button"
                    disabled={effectiveProcessing}
                    onClick={() => void handlePurchaseProWithWallet()}
                    className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-white font-black text-xs sm:text-sm shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.99] disabled:opacity-50"
                  >
                    {walletPurchasing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{t("wallet_btn_loading", "Yükleniyor...")}</span>
                      </>
                    ) : (
                      <span>
                        💳 {t("wallet_pay_pro_btn", "Cüzdan Bakiyemle Öde")} (
                        {formatWalletAmount(proFinalWalletAmount, walletCurrency)})
                      </span>
                    )}
                  </button>
                )}
              </div>
            )}

            {/* Gizli Açılır Davet Kodu Satırı (Yalnızca PRO olmayan & henüz referred_by olmayan kullanıcılar için) */}
            {activeUid && !isAlreadyPro && !hasExistingReferrer && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/60 px-3.5 py-2.5 space-y-2">
                <button
                  type="button"
                  onClick={() => setIsRefBoxOpen((prev) => !prev)}
                  className="w-full flex items-center justify-between gap-2 text-xs font-bold text-indigo-700 dark:text-indigo-300 hover:text-indigo-600 dark:hover:text-indigo-200 transition cursor-pointer"
                >
                  <span className="flex flex-wrap items-center gap-1.5">
                    <Gift className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>{t("checkout_have_invite_code", "Davet kodunuz var mı?")}</span>
                    {refAppliedCode ? (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-[10px] font-mono">
                        ✓ {refAppliedCode} (-{formatWalletAmount(appliedDiscountAmount, walletCurrency)})
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold">
                        {t("checkout_invite_incentive_badge", "İlk ödemede %10 indirim!")}
                      </span>
                    )}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                      isRefBoxOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {isRefBoxOpen && (
                  <div className="space-y-2 pt-1 animate-in fade-in duration-150">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={refCodeInput}
                        disabled={refApplying || Boolean(refAppliedCode)}
                        onChange={(e) => {
                          const raw = e.target.value;
                          const match = raw.match(/[?&]ref=([A-Za-z0-9_-]+)/i);
                          const cleaned = (match ? match[1] : raw).replace(/\s+/g, "").toUpperCase();
                          setRefCodeInput(cleaned);
                          setRefErrorMsg(null);
                        }}
                        placeholder={t("auth_ph_referral_code", "Örn: VCA-XXXX")}
                        className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:border-indigo-500 text-xs font-mono uppercase tracking-wider text-slate-900 dark:text-white placeholder-slate-400 outline-none disabled:opacity-60"
                      />
                      {refAppliedCode ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="px-2.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-xs font-bold whitespace-nowrap">
                            ✓ {t("checkout_invite_applied_msg", "Davet kodu uygulandı!")}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setRefAppliedCode(null);
                              setRefDiscountAmount(0);
                              setRefCodeInput("");
                              setRefErrorMsg(null);
                            }}
                            className="px-2 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-bold transition cursor-pointer"
                            title={t("checkout_invite_clear_btn", "Temizle")}
                          >
                            {t("checkout_invite_clear_btn", "Temizle")}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={refApplying || !refCodeInput.trim()}
                          onClick={() => void handleApplyReferralCode()}
                          className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-xs font-bold transition cursor-pointer shrink-0 whitespace-nowrap"
                        >
                          {refApplying ? "..." : t("checkout_invite_apply_btn", "Uygula")}
                        </button>
                      )}
                    </div>

                    {refErrorMsg && (
                      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-500/35 rounded-lg px-2.5 py-1.5">
                        <span>{refErrorMsg}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setRefCodeInput("");
                            setRefErrorMsg(null);
                          }}
                          className="underline font-bold text-rose-800 dark:text-rose-200 hover:text-rose-600 cursor-pointer shrink-0"
                        >
                          {t("checkout_invite_clear_btn", "Temizle")}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {appliedDiscountAmount > 0 && (
                  <div className="mt-1 pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1 text-xs">
                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                      <span>{t("checkout_price_list_lbl", "Liste Fiyatı")}</span>
                      <span className="font-mono line-through tabular-nums">
                        {formatWalletAmount(proWalletAmount, walletCurrency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400 font-semibold">
                      <span>{t("checkout_price_discount_lbl", "Davet İndirimi")}</span>
                      <span className="font-mono tabular-nums">
                        -{formatWalletAmount(appliedDiscountAmount, walletCurrency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-900 dark:text-white font-black pt-1 border-t border-slate-200/70 dark:border-slate-800/70">
                      <span>{t("checkout_price_payable_lbl", "Ödenecek Tutar")}</span>
                      <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                        {formatWalletAmount(proFinalWalletAmount, walletCurrency)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2 p-3.5 rounded-2xl bg-slate-100 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800">
              {[
                t("pay_pf1", PRO_PLAN_FEATURES[0]),
                t("pay_pf2", PRO_PLAN_FEATURES[1]),
                t("pay_pf3", PRO_PLAN_FEATURES[2]),
              ].map((feat, idx) => (
                <div
                  key={idx}
                  className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-200 font-medium"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>{feat}</span>
                </div>
              ))}
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-100 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300">
              <Shield className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>
                {t(
                  "pay_paddle_ssl_note",
                  "Ödemeler global ödeme altyapısı Paddle Billing güvencesiyle (Kart, Apple Pay, PayPal) 256-bit SSL üzerinden işlenir."
                )}
              </span>
            </div>

            {walletSuccessMsg && (
              <p className="text-xs text-emerald-700 dark:text-emerald-300 font-bold bg-emerald-500/15 border border-emerald-500/35 rounded-xl px-3 py-2 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{walletSuccessMsg}</span>
              </p>
            )}

            {paddleError && (
              <p className="text-xs text-rose-600 dark:text-rose-400 font-semibold bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
                {paddleError}
              </p>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                disabled={effectiveProcessing}
                onClick={handleCompleteProPayment}
                className="flex-1 py-3 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-emerald-500 hover:from-amber-400 hover:to-emerald-400 text-slate-950 font-black text-xs sm:text-sm flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50"
              >
                {internalProcessing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{t("pay_paddle_opening", "Paddle Ödeme Sayfası Açılıyor...")}</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>{t("pay_paddle_secure_btn", "🔒 Paddle ile Güvenli Öde")}</span>
                  </>
                )}
              </button>

              {activeUid && !hasEnoughWalletForPro && (
                <button
                  type="button"
                  disabled={effectiveProcessing}
                  onClick={() => setIsWalletTopUpOpen(true)}
                  className="py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-black text-xs flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                >
                  <span>+ {t("wallet_btn_topup_shortcut", "Cüzdana Bakiye Yükle")}</span>
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                disabled={effectiveProcessing}
                className="py-3 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs transition cursor-pointer"
              >
                {t("cancel", "Vazgeç")}
              </button>
            </div>
          </>
        )}
      </div>

      <WalletTopUpModal
        isOpen={isWalletTopUpOpen}
        onClose={() => setIsWalletTopUpOpen(false)}
        suggestedAmount={missingProWalletAmount > 0 ? missingProWalletAmount : proFinalWalletAmount}
        currency={walletCurrency}
        onTopUpSuccess={(updated) => {
          setWalletBalance(Number(updated.available_balance || 0));
          setWalletCurrency(String(updated.currency || walletCurrency).toUpperCase());
          setWalletLoaded(true);
          if (Number(updated.available_balance || 0) >= proFinalWalletAmount) {
            setIsWalletTopUpOpen(false);
          }
        }}
      />
    </div>
  );
}
