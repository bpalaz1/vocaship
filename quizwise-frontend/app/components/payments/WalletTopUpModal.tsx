"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { initializePaddle, type Paddle } from "@paddle/paddle-js";
import {
  X,
  Wallet,
  Lock,
  Plus,
  CreditCard,
  ShieldCheck,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  RotateCcw,
  History,
  Crown,
  Sparkles,
  ChevronDown,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useProfile } from "../../context/ProfileContext";
import { useLanguage } from "../../context/LanguageContext";
import { useAppTheme } from "../../context/ThemeContext";
import { API_BASE } from "../../config";
import { detectDefaultCurrency } from "../../utils/currency";
import {
  getOrInitPaddle,
  createPaddleEventCallback,
  registerPendingWalletPaddleTx,
} from "./PaddleCheckoutListener";

export const WALLET_UPDATED_EVENT = "vocaship_wallet_updated";

export type WalletCurrency = "TRY" | "USD" | "EUR";

export interface CurrencyBalanceEntry {
  available?: number;
  locked?: number;
  available_balance?: number;
  locked_balance?: number;
}

export interface WalletState {
  user_id: string;
  available_balance: number;
  locked_balance: number;
  currency: string;
  balances?: Partial<Record<WalletCurrency | string, CurrencyBalanceEntry>>;
  updated_at?: string;
}

export interface WalletTransactionItem {
  id: string;
  user_id: string;
  tx_type: "top_up" | "booking_lock" | "booking_refund" | "booking_settled" | "subscription_payment" | string;
  amount: number;
  currency: string;
  status: string;
  target_type?: string | null;
  target_id?: string | null;
  provider?: string | null;
  reference_id?: string | null;
  description?: string | null;
  created_at: string;
}

import { getCountryCurrencySymbol } from "../../utils/countries";

export function getCurrencySymbol(currency?: string | null): string {
  return getCountryCurrencySymbol(currency);
}

export function formatWalletAmount(amount: number, currency: string = "TRY"): string {
  const safeVal = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  const cur = String(currency || "TRY").trim().toUpperCase();
  const formatted = safeVal.toLocaleString("tr-TR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${formatted} ${getCurrencySymbol(cur)}`;
}

export function dispatchWalletUpdated(wallet: WalletState) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(WALLET_UPDATED_EVENT, { detail: wallet }));
}

export interface WalletTopUpModalProps {
  isOpen: boolean;
  onClose: () => void;
  suggestedAmount?: number;
  currency?: string;
  onTopUpSuccess?: (wallet: WalletState) => void;
}

function normalizeCurrency(raw?: string | null): WalletCurrency {
  const up = String(raw || "TRY").trim().toUpperCase();
  if (up === "USD") return "USD";
  if (up === "EUR") return "EUR";
  return "TRY";
}

function isProfileTurkey(
  profile?: { country?: string | null; country_code?: string | null } | null
): boolean {
  const userCountry = String(profile?.country || profile?.country_code || "")
    .trim()
    .toUpperCase();
  if (userCountry !== "") {
    return (
      userCountry === "TR" ||
      userCountry === "TURKIYE" ||
      userCountry === "TÜRKİYE" ||
      userCountry === "TÜRKIYE" ||
      userCountry === "TURKEY"
    );
  }
  return detectDefaultCurrency() === "TRY";
}

function getSmartDefaultCurrency(
  propCurrency?: string | null,
  uiLang?: string | null,
  profile?: { country?: string | null; country_code?: string | null } | null
): WalletCurrency {
  if (propCurrency) return normalizeCurrency(propCurrency);
  if (isProfileTurkey(profile)) return "TRY";
  const lang = String(uiLang || "").trim().toLowerCase();
  if (lang === "de" || lang === "fr" || lang === "es" || lang === "it") {
    return "EUR";
  }
  return "USD";
}

export default function WalletTopUpModal({
  isOpen,
  onClose,
  suggestedAmount,
  currency,
  onTopUpSuccess,
}: WalletTopUpModalProps) {
  const { user } = useAuth();
  const { userProfile } = useProfile();
  const { t, language } = useLanguage();
  const { isDark } = useAppTheme();

  const walletUserId = String(user?.id || userProfile?.id || "").trim();
  const paddleRef = useRef<Paddle | undefined>(undefined);
  const activePaddleTxIdRef = useRef<string | null>(null);
  const wasOpenRef = useRef<boolean>(false);

  const [selectedCurrency, setSelectedCurrency] = useState<WalletCurrency>(() =>
    getSmartDefaultCurrency(currency, language, userProfile as { country?: string | null; country_code?: string | null } | null)
  );
  const [amountInput, setAmountInput] = useState<string>("");

  const [wallet, setWallet] = useState<WalletState | null>(null);
  const [balancesByCurrency, setBalancesByCurrency] = useState<
    Partial<Record<WalletCurrency, { available: number; locked: number }>> | null
  >(null);
  const [transactions, setTransactions] = useState<WalletTransactionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);

  // Pop-up ödeme akışı durumları (ana modalda inline kart alanı yoktur)
  const [openingCheckout, setOpeningCheckout] = useState(false);
  const [isTryPopupOpen, setIsTryPopupOpen] = useState(false);
  const [tryCardHolder, setTryCardHolder] = useState("");
  const [tryCardNumber, setTryCardNumber] = useState("");
  const [tryCardExpiry, setTryCardExpiry] = useState("");
  const [tryCardCvc, setTryCardCvc] = useState("");
  const [tryPopupError, setTryPopupError] = useState<string | null>(null);
  const [trySubmitting, setTrySubmitting] = useState(false);

  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [modalTab, setModalTab] = useState<"topup" | "withdraw">("topup");
  const [withdrawableByCurrency, setWithdrawableByCurrency] = useState<
    Record<WalletCurrency, number>
  >({ TRY: 0, USD: 0, EUR: 0 });
  const [withdrawRequests, setWithdrawRequests] = useState<
    Array<{
      id: string;
      amount: number;
      currency: string;
      status: string;
      description?: string;
      created_at?: string;
    }>
  >([]);
  const [withdrawAmountInput, setWithdrawAmountInput] = useState<string>("");
  const [payoutHolder, setPayoutHolder] = useState<string>("");
  const [payoutIban, setPayoutIban] = useState<string>("");
  const [payoutNationalId, setPayoutNationalId] = useState<string>("");
  const [payoutMaskedHint, setPayoutMaskedHint] = useState<string>("");
  const [payoutLoading, setPayoutLoading] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawToast, setWithdrawToast] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const fetchPayoutSummary = useCallback(async () => {
    if (!walletUserId) return;
    setPayoutLoading(true);
    try {
      const cleanBase = API_BASE.replace(/\/+$/, "");
      const res = await fetch(
        `${cleanBase}/api/v1/wallet/payout-summary?user_id=${encodeURIComponent(walletUserId)}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = await res.json();
        const wb = data?.withdrawable_by_currency || data?.withdrawable_balance || {};
        setWithdrawableByCurrency({
          TRY: Number(wb.TRY ?? 0) || 0,
          USD: Number(wb.USD ?? 0) || 0,
          EUR: Number(wb.EUR ?? 0) || 0,
        });
        setWithdrawRequests(Array.isArray(data?.pending_requests) ? data.pending_requests : []);
        if (data?.payout_profile) {
          if (data.payout_profile.account_holder) {
            setPayoutHolder((prev) => prev || String(data.payout_profile.account_holder));
          }
          if (data.payout_profile.iban_masked) {
            setPayoutMaskedHint(String(data.payout_profile.iban_masked));
          }
        }
      }
    } catch (err) {
      console.warn("[WalletTopUpModal] Payout summary yüklenemedi:", err);
    } finally {
      setPayoutLoading(false);
    }
  }, [walletUserId]);

  const fetchWallet = useCallback(async () => {
    if (!walletUserId) return;
    setLoading(true);
    try {
      const cleanBase = API_BASE.replace(/\/+$/, "");
      const res = await fetch(
        `${cleanBase}/api/v1/wallet/me?user_id=${encodeURIComponent(walletUserId)}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = await res.json();
        if (data?.wallet) {
          setWallet(data.wallet);
          dispatchWalletUpdated(data.wallet);
        }
        const rawBalances = data?.balances || data?.wallet?.balances;
        if (rawBalances && typeof rawBalances === "object") {
          const parsed: Partial<Record<WalletCurrency, { available: number; locked: number }>> = {};
          (["TRY", "USD", "EUR"] as WalletCurrency[]).forEach((curKey) => {
            const entry = rawBalances[curKey] || rawBalances[curKey.toLowerCase()];
            if (entry && typeof entry === "object") {
              parsed[curKey] = {
                available: Number(entry.available ?? entry.available_balance ?? 0) || 0,
                locked: Number(entry.locked ?? entry.locked_balance ?? 0) || 0,
              };
            }
          });
          setBalancesByCurrency(Object.keys(parsed).length > 0 ? parsed : null);
        } else {
          setBalancesByCurrency(null);
        }
        setTransactions(Array.isArray(data?.transactions) ? data.transactions : []);
      }
    } catch (err) {
      console.warn("[WalletTopUpModal] Cüzdan yüklenemedi:", err);
    } finally {
      setLoading(false);
    }
  }, [walletUserId]);

  // Modal yalnızca kapalıdan açığa geçerken başlangıç değerlerini kur (kullanıcının seçtiği para birimini asla ezme!)
  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      setIsTryPopupOpen(false);
      setTryPopupError(null);
      setOpeningCheckout(false);
      setIsHistoryOpen(false);
      return;
    }

    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      setToast(null);
      setWithdrawToast(null);
      setModalTab("topup");
      setWithdrawAmountInput("");
      setSelectedCurrency(
        getSmartDefaultCurrency(currency, language, userProfile as { country?: string | null; country_code?: string | null } | null)
      );
      setAmountInput(
        suggestedAmount && suggestedAmount > 0 ? String(suggestedAmount) : ""
      );
      const defaultName = userProfile?.full_name || user?.fullName || user?.username || "";
      setTryCardHolder(defaultName);
      setPayoutHolder(defaultName);
      void fetchWallet();
      void fetchPayoutSummary();

      getOrInitPaddle().then((instance) => {
        if (instance) {
          paddleRef.current = instance;
        }
      });
    }
  }, [isOpen, currency, language, suggestedAmount, fetchWallet, fetchPayoutSummary, userProfile, user?.fullName, user?.username]);

  const parsedAmount = (() => {
    const normalized = amountInput.trim().replace(",", ".");
    if (!normalized) return NaN;
    return Number(normalized);
  })();

  // Paddle Overlay Checkout tamamlandığında cüzdan onayını ve anlık yenilemeyi dinle
  useEffect(() => {
    if (!isOpen) return;

    const handlePaddleDone = async (ev: Event) => {
      const ce = ev as CustomEvent<{ transactionId?: string | null }>;
      const txId = String(ce?.detail?.transactionId || "").trim();
      if (!txId || !walletUserId) return;
      if (activePaddleTxIdRef.current && activePaddleTxIdRef.current !== txId) return;

      activePaddleTxIdRef.current = null;
      try {
        const cleanBase = API_BASE.replace(/\/+$/, "");
        const res = await fetch(`${cleanBase}/api/v1/wallet/top-up/confirm-paddle`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            user_id: walletUserId,
            transaction_id: txId,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.wallet) {
            setWallet(data.wallet);
            dispatchWalletUpdated(data.wallet);
            onTopUpSuccess?.(data.wallet);
          }
          await fetchWallet();
          setAmountInput("");
          setToast({
            type: "success",
            text: `${formatWalletAmount(
              Number(data?.transaction?.amount || parsedAmount || 0),
              String(data?.wallet?.currency || selectedCurrency)
            )} ${t("wallet_topup_ok", "cüzdana başarıyla yüklendi!")}`,
          });
        }
      } catch (err) {
        console.warn("[WalletTopUpModal] confirm-paddle hatası:", err);
      }
    };

    const handleGlobalWalletUpdate = (ev: Event) => {
      const detail = (ev as CustomEvent<WalletState>).detail;
      if (detail && typeof detail.available_balance === "number") {
        setWallet(detail);
      }
    };

    window.addEventListener("vocaship_paddle_checkout_completed", handlePaddleDone);
    window.addEventListener(WALLET_UPDATED_EVENT, handleGlobalWalletUpdate);
    return () => {
      window.removeEventListener("vocaship_paddle_checkout_completed", handlePaddleDone);
      window.removeEventListener(WALLET_UPDATED_EVENT, handleGlobalWalletUpdate);
    };
  }, [isOpen, walletUserId, selectedCurrency, parsedAmount, fetchWallet, onTopUpSuccess, t]);

  if (!isOpen) return null;

  const isAmountValid =
    Number.isFinite(parsedAmount) && parsedAmount > 0 && parsedAmount <= 100000;
  const profileCountryObj = userProfile as
    | { country?: string | null; country_code?: string | null }
    | null;
  const isTurkey = isProfileTurkey(profileCountryObj);
  const hasTryBalance =
    (balancesByCurrency?.TRY?.available ?? 0) > 0 ||
    (balancesByCurrency?.TRY?.locked ?? 0) > 0 ||
    (normalizeCurrency(wallet?.currency) === "TRY" &&
      ((wallet?.available_balance ?? 0) > 0 || (wallet?.locked_balance ?? 0) > 0));
  const showTry = isTurkey || hasTryBalance;
  const effectiveCurrency: WalletCurrency =
    !showTry && selectedCurrency === "TRY"
      ? getSmartDefaultCurrency(undefined, language, profileCountryObj)
      : selectedCurrency;
  const availableCurrencies: WalletCurrency[] = showTry
    ? ["TRY", "USD", "EUR"]
    : ["USD", "EUR"];
  const curSymbol = getCurrencySymbol(effectiveCurrency);
  const primaryWalletCurrency: WalletCurrency = normalizeCurrency(
    wallet?.currency || effectiveCurrency
  );
  const hasMultiCurrencyBalances = Boolean(balancesByCurrency);
  const selectedCurrencyEntry = balancesByCurrency?.[effectiveCurrency];
  const displayedAvailableBalance = hasMultiCurrencyBalances
    ? Number(selectedCurrencyEntry?.available ?? 0)
    : effectiveCurrency === primaryWalletCurrency
    ? Number(wallet?.available_balance ?? 0)
    : 0;
  const displayedLockedBalance = hasMultiCurrencyBalances
    ? Number(selectedCurrencyEntry?.locked ?? 0)
    : effectiveCurrency === primaryWalletCurrency
    ? Number(wallet?.locked_balance ?? 0)
    : 0;
  const showDifferentWalletCurrencyHint = Boolean(
    wallet && !hasMultiCurrencyBalances && effectiveCurrency !== primaryWalletCurrency
  );

  const withdrawMinLimit = effectiveCurrency === "TRY" ? 300 : 20;
  const currentWithdrawable = Number(withdrawableByCurrency[effectiveCurrency] ?? 0);
  const parsedWithdrawAmount = parseFloat(withdrawAmountInput.replace(",", "."));
  const cleanIban = payoutIban.replace(/\s+/g, "").toUpperCase();
  const cleanNationalId = payoutNationalId.replace(/\D/g, "");
  const isWithdrawIbanValid =
    effectiveCurrency === "TRY"
      ? /^TR[0-9]{24}$/.test(cleanIban)
      : cleanIban.length >= 6;
  const isWithdrawIdValid =
    effectiveCurrency === "TRY" ? /^[0-9]{11}$/.test(cleanNationalId) : true;
  const canSubmitWithdraw =
    !withdrawing &&
    Number.isFinite(parsedWithdrawAmount) &&
    parsedWithdrawAmount >= withdrawMinLimit &&
    parsedWithdrawAmount <= currentWithdrawable &&
    payoutHolder.trim().length >= 2 &&
    isWithdrawIbanValid &&
    isWithdrawIdValid;

  const handleWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setWithdrawToast(null);
    if (!walletUserId || !canSubmitWithdraw) return;

    setWithdrawing(true);
    try {
      const cleanBase = API_BASE.replace(/\/+$/, "");
      const res = await fetch(`${cleanBase}/api/v1/wallet/withdraw`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: walletUserId,
          currency: effectiveCurrency,
          amount: parsedWithdrawAmount,
          account_holder: payoutHolder.trim(),
          iban_or_account: cleanIban,
          national_id: effectiveCurrency === "TRY" ? cleanNationalId : null,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const msg =
          (typeof data?.detail === "string" && data.detail) ||
          (typeof data?.message === "string" && data.message) ||
          t("wallet_withdraw_error", "Talep oluşturulamadı.");
        setWithdrawToast({ type: "error", text: msg });
        return;
      }
      if (data?.wallet) {
        setWallet(data.wallet);
        dispatchWalletUpdated(data.wallet);
      }
      const sum = data?.payout_summary;
      if (sum) {
        const wb = sum.withdrawable_by_currency || {};
        setWithdrawableByCurrency({
          TRY: Number(wb.TRY ?? 0) || 0,
          USD: Number(wb.USD ?? 0) || 0,
          EUR: Number(wb.EUR ?? 0) || 0,
        });
        setWithdrawRequests(Array.isArray(sum.pending_requests) ? sum.pending_requests : []);
      }
      setWithdrawAmountInput("");
      setWithdrawToast({
        type: "success",
        text: t("wallet_withdraw_success", "Talebiniz alındı ve incelemeye gönderildi."),
      });
      void fetchWallet();
    } catch {
      setWithdrawToast({
        type: "error",
        text: t("wallet_withdraw_error", "Bağlantı hatası. Lütfen tekrar deneyin."),
      });
    } finally {
      setWithdrawing(false);
    }
  };

  const handleAmountChange = (rawVal: string) => {
    // Serbest rakam ve ondalık nokta/virgül girişi (tamamen silinebilir)
    const sanitized = rawVal.replace(/[^0-9.,]/g, "");
    const parts = sanitized.split(/[.,]/);
    if (parts.length > 2) {
      return;
    }
    if (parts.length === 2 && parts[1].length > 2) {
      setAmountInput(`${parts[0]}.${parts[1].slice(0, 2)}`);
      return;
    }
    setAmountInput(sanitized);
  };

  const handleOpenSecureCheckoutPopup = async (e: React.FormEvent) => {
    e.preventDefault();
    setToast(null);

    if (!walletUserId) {
      setToast({
        type: "error",
        text: t("wallet_err_auth", "Bakiye yüklemek için lütfen giriş yapın."),
      });
      return;
    }
    if (!isAmountValid) {
      setToast({
        type: "error",
        text: t("wallet_err_amount", "Lütfen 0'dan büyük geçerli bir yükleme tutarı girin."),
      });
      return;
    }

    // DURUM A: TRY -> Ayrı TRY Ödeme Pop-Up Penceresini Aç
    if (effectiveCurrency === "TRY") {
      setTryPopupError(null);
      setTryCardNumber("");
      setTryCardExpiry("");
      setTryCardCvc("");
      setIsTryPopupOpen(true);
      return;
    }

    // DURUM B: USD veya EUR -> Resmi Paddle Overlay Checkout Pop-Up Aç
    setOpeningCheckout(true);
    try {
      const cleanBase = API_BASE.replace(/\/+$/, "");
      const email = user?.email || userProfile?.email || undefined;
      const sessionRes = await fetch(`${cleanBase}/api/v1/wallet/top-up/paddle-session`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: walletUserId,
          amount: Math.round(parsedAmount * 100) / 100,
          currency: effectiveCurrency,
          email,
        }),
      });

      const sessionData = await sessionRes.json().catch(() => ({}));
      if (!sessionRes.ok) {
        throw new Error(
          sessionData?.detail || t("wallet_paddle_session_err", "Paddle ödeme oturumu başlatılamadı. Lütfen tekrar deneyin.")
        );
      }

      const txId = String(sessionData?.transaction_id || "").trim();
      if (!txId) {
        throw new Error(t("wallet_paddle_tx_err", "Paddle işlem numarası alınamadı."));
      }

      const rawToken = (process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN || "").trim();
      const environment: "sandbox" | "production" = rawToken.startsWith("test_")
        ? "sandbox"
        : "production";

      let paddle = paddleRef.current || (await getOrInitPaddle());
      if (!paddle && rawToken) {
        paddle = await initializePaddle({
          environment,
          token: rawToken,
          eventCallback: createPaddleEventCallback(),
        });
      }

      if (!paddle) {
        throw new Error(t("wallet_paddle_init_err", "Paddle ödeme penceresi başlatılamadı."));
      }

      paddleRef.current = paddle;
      activePaddleTxIdRef.current = txId;
      registerPendingWalletPaddleTx(txId);
      paddle.Checkout.open({ transactionId: txId });
    } catch (err: any) {
      setToast({
        type: "error",
        text: err?.message || t("wallet_err_topup", "Ödeme penceresi açılamadı."),
      });
    } finally {
      setOpeningCheckout(false);
    }
  };

  const handleConfirmTryPopupPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setTryPopupError(null);

    const digitsOnly = tryCardNumber.replace(/\D/g, "");
    if (!tryCardHolder.trim() || digitsOnly.length < 12 || !tryCardExpiry.trim() || tryCardCvc.trim().length < 3) {
      setTryPopupError(
        t(
          "pay_card_validation",
          "Lütfen kart bilgilerini eksiksiz girin veya test kartı doldur butonunu kullanın."
        )
      );
      return;
    }

    const last4 = digitsOnly.slice(-4);
    setTrySubmitting(true);
    try {
      const cleanBase = API_BASE.replace(/\/+$/, "");
      const res = await fetch(`${cleanBase}/api/v1/wallet/top-up`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: walletUserId,
          amount: Math.round(parsedAmount * 100) / 100,
          currency: "TRY",
          provider: "iyzico_sandbox",
          card_last4: last4,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.detail || t("wallet_err_topup", "Bakiye yüklenemedi."));
      }

      if (data?.wallet) {
        setWallet(data.wallet);
        dispatchWalletUpdated(data.wallet);
        onTopUpSuccess?.(data.wallet);
      }
      if (data?.transaction) {
        setTransactions((prev) => [data.transaction, ...prev].slice(0, 20));
      } else {
        await fetchWallet();
      }

      const loadedAmt = parsedAmount;
      setIsTryPopupOpen(false);
      setAmountInput("");
      setToast({
        type: "success",
        text: `${formatWalletAmount(loadedAmt, "TRY")} ${t("wallet_topup_ok", "cüzdana başarıyla yüklendi!")}`,
      });
    } catch (err: any) {
      setTryPopupError(err?.message || t("wallet_err_topup", "Bakiye yüklenemedi."));
    } finally {
      setTrySubmitting(false);
    }
  };

  const renderTxBadge = (tx: WalletTransactionItem) => {
    const type = String(tx.tx_type || "").toLowerCase();
    if (type === "top_up") {
      return {
        icon: <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-500" />,
        label: t("wallet_tx_topup", "Bakiye Yükleme"),
        sign: "+",
        color: isDark ? "text-emerald-400" : "text-emerald-700",
      };
    }
    if (type === "booking_refund") {
      return {
        icon: <RotateCcw className="w-3.5 h-3.5 text-sky-500" />,
        label: t("wallet_tx_refund", "Bloke İadesi"),
        sign: "+",
        color: isDark ? "text-sky-400" : "text-sky-700",
      };
    }
    if (type === "subscription_payment") {
      return {
        icon: <Crown className="w-3.5 h-3.5 text-amber-500" />,
        label: t("wallet_tx_subscription", "PRO Abonelik"),
        sign: "-",
        color: isDark ? "text-amber-300" : "text-amber-700",
      };
    }
    if (type === "booking_lock") {
      return {
        icon: <Lock className="w-3.5 h-3.5 text-amber-500" />,
        label: t("wallet_tx_lock", "Emanet Bloke"),
        sign: "-",
        color: isDark ? "text-amber-400" : "text-amber-700",
      };
    }
    return {
      icon: <ArrowUpRight className="w-3.5 h-3.5 text-indigo-500" />,
      label: t("wallet_tx_settled", "Oturum Tamamlandı"),
      sign: "",
      color: isDark ? "text-indigo-300" : "text-indigo-700",
    };
  };

  return (
    <>
      <div
        className="fixed inset-0 z-[130] flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-150 overflow-y-auto"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget && !isTryPopupOpen) onClose();
        }}
      >
        <div
          data-testid="wallet-topup-modal"
          className={`relative w-full max-w-lg rounded-2xl sm:rounded-3xl border shadow-2xl overflow-hidden my-auto ${
            isDark
              ? "bg-slate-900 border-slate-800 text-slate-100"
              : "bg-white border-slate-300 text-slate-900"
          }`}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {/* Başlık */}
          <div
            className={`flex items-center justify-between py-3 px-4 border-b ${
              isDark
                ? "border-slate-800 bg-gradient-to-r from-indigo-950/60 via-slate-900 to-emerald-950/40"
                : "border-slate-200 bg-gradient-to-r from-indigo-50 via-white to-emerald-50"
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center text-white shadow-md shadow-emerald-600/25 shrink-0">
                <Wallet className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className={`text-sm sm:text-base font-black tracking-tight truncate ${isDark ? "text-white" : "text-slate-900"}`}>
                  {t("wallet_title", "VocaShip Cüzdan & Bakiye")}
                </h2>
                <p className={`text-[11px] truncate ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                  {t("wallet_modal_sub", "Tek tıkla ders & kulüp katılımı ve emanet güvencesi")}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label={t("ev_close", "Kapat")}
              className={`p-1.5 rounded-xl transition cursor-pointer shrink-0 ${
                isDark
                  ? "bg-slate-800 hover:bg-slate-700 text-slate-300"
                  : "bg-slate-200 hover:bg-slate-300 text-slate-700"
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Gövde (Tek Ekrana Sığan Kompakt Düzen) */}
          <div className="p-4 sm:p-5 space-y-3 max-h-[88vh] overflow-y-auto">
            {/* 2'li Sekme Geçişi: Bakiye Yükle | Para Çek */}
            <div
              className={`grid grid-cols-2 gap-1 p-1 rounded-2xl border ${
                isDark
                  ? "bg-slate-950/80 border-slate-800"
                  : "bg-slate-100 border-slate-200"
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setModalTab("topup");
                  setWithdrawToast(null);
                }}
                className={`py-2 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  modalTab === "topup"
                    ? isDark
                      ? "bg-emerald-600 text-white shadow-sm"
                      : "bg-white text-emerald-700 shadow-sm"
                    : isDark
                    ? "text-slate-400 hover:text-slate-200"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t("wallet_tab_topup", "Bakiye Yükle")}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setModalTab("withdraw");
                  setToast(null);
                  void fetchPayoutSummary();
                }}
                className={`py-2 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  modalTab === "withdraw"
                    ? isDark
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "bg-white text-indigo-700 shadow-sm"
                    : isDark
                    ? "text-slate-400 hover:text-slate-200"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                <span>{t("wallet_tab_withdraw", "Para Çek")}</span>
              </button>
            </div>

            {modalTab === "withdraw" ? (
              <div className="space-y-3">
                {/* Çekilebilir Hakediş Özeti */}
                <div
                  className={`p-3 rounded-2xl border space-y-1.5 ${
                    isDark
                      ? "bg-indigo-950/30 border-indigo-500/35"
                      : "bg-indigo-50 border-indigo-300"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-[11px] font-bold flex items-center gap-1.5 ${isDark ? "text-indigo-300" : "text-indigo-800"}`}>
                      <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                      <span>{t("wallet_withdrawable_label", "Çekilebilir Hakediş")}</span>
                    </span>
                    <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${
                      isDark ? "bg-slate-900 border-indigo-500/30 text-indigo-200" : "bg-white border-indigo-300 text-indigo-800"
                    }`}>
                      {effectiveCurrency}
                    </span>
                  </div>
                  <div className={`text-xl sm:text-2xl font-black font-mono tabular-nums ${isDark ? "text-white" : "text-slate-900"}`}>
                    {payoutLoading
                      ? "..."
                      : formatWalletAmount(currentWithdrawable, effectiveCurrency)}
                  </div>
                  <p className={`text-[11px] leading-snug ${isDark ? "text-slate-300" : "text-slate-700"}`}>
                    {t(
                      "wallet_withdraw_note",
                      "Kartla yüklenen bakiyeler çekilemez; yalnızca eğitmen (%88) ve onaylı referans kazançları çekilebilir."
                    )}
                  </p>
                  <p className={`text-[10px] font-medium ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                    {t(
                      "wallet_withdraw_min_info",
                      "Alt limit: 300 TRY / 20 USD / 20 EUR • Referans kazançları 14 gün sonra çekime açılır."
                    )}
                  </p>
                </div>

                {/* Para Çekme Formu */}
                <form
                  onSubmit={handleWithdrawSubmit}
                  className={`p-3.5 rounded-2xl border space-y-2.5 ${
                    isDark
                      ? "bg-slate-950/60 border-slate-800"
                      : "bg-slate-50 border-slate-200"
                  }`}
                >
                  {/* Tutar + Para Birimi Combobox */}
                  <div className="space-y-1">
                    <label className={`text-[11px] font-semibold block ${isDark ? "text-slate-300" : "text-slate-700"}`}>
                      {t("wallet_tab_withdraw", "Para Çek")} ({effectiveCurrency} • min {withdrawMinLimit})
                    </label>
                    <div className="flex items-stretch gap-2">
                      <div className="relative flex-1 min-w-0">
                        <input
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          value={withdrawAmountInput}
                          onChange={(e) => {
                            const sanitized = e.target.value.replace(/[^0-9.,]/g, "");
                            if (sanitized.split(/[.,]/).length <= 2) setWithdrawAmountInput(sanitized);
                          }}
                          placeholder={`${withdrawMinLimit}`}
                          className={`w-full px-3 py-2 pr-8 rounded-xl border text-sm font-mono font-bold focus:outline-none focus:border-indigo-500 ${
                            isDark
                              ? "bg-slate-900 border-slate-800 text-white placeholder-slate-500"
                              : "bg-white border-slate-300 text-slate-900 placeholder-slate-400"
                          }`}
                        />
                        <span className={`pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-black font-mono ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                          {curSymbol}
                        </span>
                      </div>
                      <div className="relative shrink-0">
                        <select
                          aria-label={t("wallet_currency_label", "Para Birimi")}
                          value={effectiveCurrency}
                          onChange={(e) => {
                            setSelectedCurrency(normalizeCurrency(e.target.value));
                            setWithdrawToast(null);
                          }}
                          className={`h-full appearance-none pl-3 pr-7 py-2 rounded-xl border text-xs font-black cursor-pointer focus:outline-none focus:border-indigo-500 ${
                            isDark
                              ? "bg-indigo-950/50 border-indigo-500/50 text-indigo-200"
                              : "bg-indigo-50 border-indigo-400 text-indigo-900"
                          }`}
                        >
                          {availableCurrencies.map((cur) => (
                            <option key={cur} value={cur} className={isDark ? "bg-slate-900 text-white" : "bg-white text-slate-900"}>
                              {getCurrencySymbol(cur)} {cur}
                            </option>
                          ))}
                        </select>
                        <ChevronDown className={`w-3.5 h-3.5 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 ${isDark ? "text-slate-300" : "text-slate-600"}`} />
                      </div>
                    </div>
                  </div>

                  {/* Hesap Sahibi Ad Soyad */}
                  <div className="space-y-1">
                    <label className={`text-[11px] font-semibold block ${isDark ? "text-slate-300" : "text-slate-700"}`}>
                      {t("wallet_payout_account_holder", "Hesap Sahibi Ad Soyad")}
                    </label>
                    <input
                      type="text"
                      value={payoutHolder}
                      onChange={(e) => setPayoutHolder(e.target.value)}
                      className={`w-full px-3 py-2 rounded-xl border text-xs font-semibold focus:outline-none focus:border-indigo-500 ${
                        isDark
                          ? "bg-slate-900 border-slate-800 text-white placeholder-slate-500"
                          : "bg-white border-slate-300 text-slate-900 placeholder-slate-400"
                      }`}
                    />
                  </div>

                  {/* IBAN / Hesap No */}
                  <div className="space-y-1">
                    <label className={`text-[11px] font-semibold block ${isDark ? "text-slate-300" : "text-slate-700"}`}>
                      {t("wallet_payout_iban", "IBAN (TR - 26 hane) / Hesap No")}
                    </label>
                    <input
                      type="text"
                      value={payoutIban}
                      onChange={(e) => setPayoutIban(e.target.value.toUpperCase())}
                      placeholder={
                        effectiveCurrency === "TRY"
                          ? payoutMaskedHint || "TR00 0000 0000 0000 0000 0000 00"
                          : payoutMaskedHint || "IBAN / Account Number"
                      }
                      className={`w-full px-3 py-2 rounded-xl border text-xs font-mono font-semibold focus:outline-none focus:border-indigo-500 ${
                        isDark
                          ? "bg-slate-900 border-slate-800 text-white placeholder-slate-500"
                          : "bg-white border-slate-300 text-slate-900 placeholder-slate-400"
                      }`}
                    />
                  </div>

                  {/* T.C. Kimlik No (Yalnızca TRY için) */}
                  {effectiveCurrency === "TRY" && (
                    <div className="space-y-1">
                      <label className={`text-[11px] font-semibold block ${isDark ? "text-slate-300" : "text-slate-700"}`}>
                        {t("wallet_payout_tckn", "T.C. Kimlik No (11 hane)")}
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={11}
                        value={payoutNationalId}
                        onChange={(e) => setPayoutNationalId(e.target.value.replace(/\D/g, "").slice(0, 11))}
                        placeholder="11111111111"
                        className={`w-full px-3 py-2 rounded-xl border text-xs font-mono font-semibold focus:outline-none focus:border-indigo-500 ${
                          isDark
                            ? "bg-slate-900 border-slate-800 text-white placeholder-slate-500"
                            : "bg-white border-slate-300 text-slate-900 placeholder-slate-400"
                        }`}
                      />
                    </div>
                  )}

                  {withdrawToast && (
                    <div
                      className={`p-2.5 rounded-xl text-xs font-bold flex items-center gap-2 ${
                        withdrawToast.type === "success"
                          ? "bg-emerald-500/15 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300"
                          : "bg-rose-500/15 border border-rose-500/35 text-rose-700 dark:text-rose-300"
                      }`}
                    >
                      {withdrawToast.type === "success" ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0" />
                      )}
                      <span>{withdrawToast.text}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={!canSubmitWithdraw}
                    className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-black shadow-lg shadow-indigo-600/25 transition flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99]"
                  >
                    {withdrawing ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <ArrowUpRight className="w-4 h-4 shrink-0" />
                    )}
                    <span>{t("wallet_withdraw_submit", "Para Çekme Talebi Oluştur")}</span>
                  </button>
                </form>

                {/* Bekleyen / Geçmiş Çekim Talepleri */}
                <div
                  className={`rounded-2xl border p-3 space-y-2 ${
                    isDark ? "bg-slate-950/50 border-slate-800" : "bg-slate-50 border-slate-200"
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-extrabold">
                    <span className={isDark ? "text-slate-200" : "text-slate-800"}>
                      {t("wallet_withdraw_requests_title", "Çekim Talepleri")}
                    </span>
                    <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${isDark ? "bg-slate-800 text-slate-300" : "bg-slate-200 text-slate-700"}`}>
                      {withdrawRequests.length}
                    </span>
                  </div>
                  {withdrawRequests.length === 0 ? (
                    <p className={`text-[11px] ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                      {t("wallet_withdraw_requests_empty", "Henüz para çekme talebiniz yok.")}
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                      {withdrawRequests.map((req) => {
                        const st = String(req.status || "pending").toLowerCase();
                        const badgeClass =
                          st === "approved" || st === "completed" || st === "paid"
                            ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                            : st === "rejected" || st === "cancelled"
                            ? "bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300"
                            : "bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300";
                        const statusLabel =
                          st === "approved" || st === "completed" || st === "paid"
                            ? t("wallet_status_approved", "Onaylandı")
                            : st === "rejected" || st === "cancelled"
                            ? t("wallet_status_rejected", "Reddedildi")
                            : t("wallet_status_pending", "Beklemede");
                        return (
                          <div
                            key={req.id}
                            className={`p-2 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                              isDark ? "bg-slate-900/80 border-slate-800" : "bg-white border-slate-200"
                            }`}
                          >
                            <div className="min-w-0">
                              <div className={`font-mono font-black ${isDark ? "text-white" : "text-slate-900"}`}>
                                {formatWalletAmount(req.amount, req.currency)}
                              </div>
                              {req.description && (
                                <div className={`text-[10px] truncate ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                                  {req.description}
                                </div>
                              )}
                            </div>
                            <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold shrink-0 ${badgeClass}`}>
                              {statusLabel}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ) : (
            <>
            {/* Bakiye Özet Kartları (Seçili Para Birimine Senkronize) */}
            <div className="space-y-1.5">
              <div className="grid grid-cols-2 gap-2.5">
                <div
                  data-testid="wallet-available-card"
                  className={`p-3 rounded-2xl border space-y-0.5 ${
                    isDark
                      ? "bg-emerald-950/30 border-emerald-500/35"
                      : "bg-emerald-50 border-emerald-300"
                  }`}
                >
                  <span className={`text-[11px] font-bold flex items-center gap-1.5 ${isDark ? "text-emerald-300" : "text-emerald-800"}`}>
                    <Wallet className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{t("wallet_available_balance", "Kullanılabilir Bakiye")}</span>
                  </span>
                  <div className={`text-xl sm:text-2xl font-black font-mono tabular-nums ${isDark ? "text-white" : "text-slate-900"}`}>
                    {loading && !wallet
                      ? "..."
                      : formatWalletAmount(displayedAvailableBalance, effectiveCurrency)}
                  </div>
                </div>

                <div
                  data-testid="wallet-locked-card"
                  className={`p-3 rounded-2xl border space-y-0.5 ${
                    isDark
                      ? "bg-amber-950/25 border-amber-500/35"
                      : "bg-amber-50 border-amber-300"
                  }`}
                >
                  <span className={`text-[11px] font-bold flex items-center gap-1.5 ${isDark ? "text-amber-300" : "text-amber-800"}`}>
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{t("wallet_locked_balance", "Bloke Bakiye (Emanet)")}</span>
                  </span>
                  <div className={`text-xl sm:text-2xl font-black font-mono tabular-nums ${isDark ? "text-white" : "text-slate-900"}`}>
                    {loading && !wallet
                      ? "..."
                      : formatWalletAmount(displayedLockedBalance, effectiveCurrency)}
                  </div>
                </div>
              </div>

              {showDifferentWalletCurrencyHint && (
                <p className={`text-[10px] font-mono px-1 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                  {t(
                    "wallet_other_currency_hint",
                    "Mevcut cüzdan kuru ({currency}): {amount}",
                    {
                      currency: primaryWalletCurrency,
                      amount: formatWalletAmount(
                        wallet?.available_balance ?? 0,
                        primaryWalletCurrency
                      ),
                    }
                  )}
                </p>
              )}
            </div>

            {/* Kompakt Escrow Bilgi Şeridi */}
            <div
              className={`py-2 px-3 rounded-xl border text-[11px] leading-snug flex items-center gap-2 ${
                isDark
                  ? "bg-slate-950/70 border-slate-800 text-slate-300"
                  : "bg-slate-50 border-slate-200 text-slate-700"
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span className="line-clamp-2">
                {t(
                  "wallet_escrow_note",
                  "Ücretli ders ve kulüp kayıtlarında tutar oturum bitene kadar emanette bloke tutulur. Eğitmen katılmazsa veya oturum iptal edilirse tutar anında cüzdanınıza iade edilir."
                )}
              </span>
            </div>

            {/* Para Birimi + Serbest Tutar Girişi */}
            <form
              onSubmit={handleOpenSecureCheckoutPopup}
              className={`relative z-10 p-3.5 rounded-2xl border space-y-2.5 ${
                isDark
                  ? "bg-slate-950/60 border-slate-800"
                  : "bg-slate-50 border-slate-200"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className={`text-xs font-extrabold flex items-center gap-1.5 ${isDark ? "text-white" : "text-slate-900"}`}>
                  <Plus className="w-3.5 h-3.5 text-indigo-500" />
                  <span>{t("wallet_quick_topup", "Hızlı Bakiye Yükle")}</span>
                </h3>
                <span
                  data-testid="wallet-provider-badge"
                  className={`inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                    isDark
                      ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                      : "bg-emerald-100 border-emerald-300 text-emerald-800"
                  }`}
                >
                  <ShieldCheck className="w-3 h-3 shrink-0" />
                  <span>{t("wallet_secure_badge", "Güvenli Ödeme")}</span>
                </span>
              </div>

              {/* Serbest Tutar Girişi + Entegre Para Birimi Combobox */}
              <div className="space-y-1">
                <label className={`text-[11px] font-semibold block ${isDark ? "text-slate-300" : "text-slate-700"}`}>
                  {t("wallet_custom_amount", "Yüklenecek Tutar")} ({effectiveCurrency})
                </label>
                <div className="flex items-stretch gap-2">
                  <div className="relative flex-1 min-w-0">
                    <input
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={amountInput}
                      onChange={(e) => handleAmountChange(e.target.value)}
                      placeholder={t("wallet_amount_placeholder", "Örn: 120 veya 250.50")}
                      className={`w-full px-3 py-2.5 pr-9 rounded-xl border text-sm font-mono font-bold focus:outline-none focus:border-indigo-500 ${
                        isDark
                          ? "bg-slate-900 border-slate-800 text-white placeholder-slate-500"
                          : "bg-white border-slate-300 text-slate-900 placeholder-slate-400"
                      }`}
                    />
                    <span
                      className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-black font-mono ${
                        isDark ? "text-slate-400" : "text-slate-500"
                      }`}
                    >
                      {curSymbol}
                    </span>
                  </div>

                  <div className="relative shrink-0">
                    <select
                      data-testid="wallet-currency-select"
                      aria-label={t("wallet_currency_label", "Para Birimi")}
                      value={effectiveCurrency}
                      onChange={(e) => {
                        setSelectedCurrency(normalizeCurrency(e.target.value));
                        setToast(null);
                      }}
                      className={`h-full appearance-none pl-3 pr-8 py-2.5 rounded-xl border text-xs sm:text-sm font-black cursor-pointer focus:outline-none focus:border-indigo-500 transition ${
                        effectiveCurrency === "TRY"
                          ? isDark
                            ? "bg-emerald-950/50 border-emerald-500/50 text-emerald-200"
                            : "bg-emerald-50 border-emerald-400 text-emerald-900"
                          : isDark
                          ? "bg-indigo-950/50 border-indigo-500/50 text-indigo-200"
                          : "bg-indigo-50 border-indigo-400 text-indigo-900"
                      }`}
                    >
                      {availableCurrencies.map((cur) => (
                        <option key={cur} value={cur} className={isDark ? "bg-slate-900 text-white" : "bg-white text-slate-900"}>
                          {getCurrencySymbol(cur)} {cur}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      className={`w-3.5 h-3.5 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 ${
                        isDark ? "text-slate-300" : "text-slate-600"
                      }`}
                    />
                  </div>
                </div>
              </div>

              <p className={`text-[11px] flex items-center gap-1.5 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                <Lock className="w-3 h-3 text-emerald-500 shrink-0" />
                <span>
                  {effectiveCurrency === "TRY"
                    ? t("wallet_card_popup_hint", "Kart bilgileri yalnızca güvenli ödeme penceresinde girilir.")
                    : t("wallet_paddle_provider_note", "USD ve EUR yüklemeleri resmi Paddle Overlay Checkout pop-up penceresinde işlenir.")}
                </span>
              </p>

              {toast && (
                <div
                  className={`p-2.5 rounded-xl text-xs font-bold flex items-center gap-2 ${
                    toast.type === "success"
                      ? "bg-emerald-500/15 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300"
                      : "bg-rose-500/15 border border-rose-500/35 text-rose-700 dark:text-rose-300"
                  }`}
                >
                  {toast.type === "success" ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{toast.text}</span>
                </div>
              )}

              {/* 3. Tek Ana Buton (Tek Kilit İkonlu) */}
              <button
                type="submit"
                disabled={openingCheckout || !isAmountValid}
                className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-black shadow-lg shadow-emerald-600/25 transition flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99]"
              >
                {openingCheckout ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>{t("wallet_paddle_opening", "Güvenli Ödeme Penceresi Açılıyor...")}</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {t("wallet_open_payment_btn", "Güvenli Ödeme Penceresini Aç")}
                      {isAmountValid ? ` (${formatWalletAmount(parsedAmount, effectiveCurrency)})` : ""}
                    </span>
                  </>
                )}
              </button>
            </form>

            {/* Son İşlem Geçmişi (Açılır/Kapanır — Varsayılan Kapalı) */}
            <div
              className={`rounded-2xl border overflow-hidden ${
                isDark
                  ? "bg-slate-950/50 border-slate-800"
                  : "bg-slate-50 border-slate-200"
              }`}
            >
              <button
                type="button"
                onClick={() => setIsHistoryOpen((prev) => !prev)}
                className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-extrabold transition cursor-pointer ${
                  isDark
                    ? "text-slate-200 hover:bg-slate-900/70"
                    : "text-slate-800 hover:bg-slate-100/80"
                }`}
              >
                <span className="flex items-center gap-2">
                  <History className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                  <span>{t("wallet_history_title", "Son Cüzdan Hareketleri")}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                      isDark
                        ? "bg-slate-800 text-slate-300"
                        : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {transactions.length}
                  </span>
                </span>
                <ChevronDown
                  className={`w-4 h-4 transition-transform duration-150 ${
                    isHistoryOpen ? "rotate-180" : ""
                  } ${isDark ? "text-slate-400" : "text-slate-500"}`}
                />
              </button>

              {isHistoryOpen && (
                <div
                  className={`px-3 pb-3 pt-1 border-t ${
                    isDark ? "border-slate-800/80" : "border-slate-200"
                  }`}
                >
                  {transactions.length === 0 ? (
                    <div
                      className={`p-3 rounded-xl border border-dashed text-center text-xs ${
                        isDark
                          ? "bg-slate-950/40 border-slate-800 text-slate-400"
                          : "bg-white border-slate-300 text-slate-500"
                      }`}
                    >
                      {t("wallet_history_empty", "Henüz bir cüzdan hareketi bulunmuyor.")}
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                      {transactions.map((tx) => {
                        const meta = renderTxBadge(tx);
                        const dtLabel = tx.created_at
                          ? new Date(tx.created_at).toLocaleString(language === "tr" ? "tr-TR" : language, {
                              day: "2-digit",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "";
                        return (
                          <div
                            key={tx.id}
                            className={`p-2 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                              isDark
                                ? "bg-slate-900/80 border-slate-800/80"
                                : "bg-white border-slate-200"
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <div
                                className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                                  isDark ? "bg-slate-950" : "bg-slate-100"
                                }`}
                              >
                                {meta.icon}
                              </div>
                              <div className="min-w-0">
                                <div className={`font-bold truncate ${isDark ? "text-slate-100" : "text-slate-900"}`}>
                                  {tx.description || meta.label}
                                </div>
                                <div className={`text-[10px] ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                                  {dtLabel}
                                </div>
                              </div>
                            </div>
                            <span className={`font-mono font-black shrink-0 tabular-nums ${meta.color}`}>
                              {meta.sign}
                              {formatWalletAmount(tx.amount, tx.currency)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
            </>
            )}
          </div>
        </div>
      </div>

      {/* AYRI TRY ÖDEME POP-UP PENCERESİ (iyzico / Sandbox) */}
      {isTryPopupOpen && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-150"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !trySubmitting) setIsTryPopupOpen(false);
          }}
        >
          <form
            onSubmit={handleConfirmTryPopupPayment}
            onMouseDown={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-3xl border shadow-2xl overflow-hidden ${
              isDark
                ? "bg-slate-900 border-emerald-500/40 text-slate-100"
                : "bg-white border-emerald-400 text-slate-900"
            }`}
          >
            <div
              className={`px-5 py-4 border-b flex items-center justify-between ${
                isDark
                  ? "border-slate-800 bg-emerald-950/30"
                  : "border-slate-200 bg-emerald-50"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-500">
                  <CreditCard className="w-4 h-4" />
                </div>
                <div>
                  <h3 className={`text-sm font-black ${isDark ? "text-white" : "text-slate-900"}`}>
                    {t("wallet_popup_try_title", "Güvenli TRY Ödeme (iyzico / Sandbox)")}
                  </h3>
                  <p className={`text-[11px] font-mono font-bold ${isDark ? "text-emerald-300" : "text-emerald-700"}`}>
                    {formatWalletAmount(parsedAmount, "TRY")}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={trySubmitting}
                onClick={() => setIsTryPopupOpen(false)}
                className={`p-1.5 rounded-lg cursor-pointer ${
                  isDark ? "bg-slate-800 text-slate-300" : "bg-slate-200 text-slate-700"
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className={`text-xs font-bold ${isDark ? "text-slate-300" : "text-slate-700"}`}>
                  {t("pay_card_info_hdr", "Kart Bilgileri")}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setTryCardHolder(userProfile?.full_name || user?.fullName || "VOCASHIP TEST");
                    setTryCardNumber("4543 6000 1234 5678");
                    setTryCardExpiry("12/28");
                    setTryCardCvc("842");
                    setTryPopupError(null);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/35 text-[11px] font-bold text-indigo-500 dark:text-indigo-300 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{t("pay_fill_test_card", "Test Kartı Doldur")}</span>
                </button>
              </div>

              <input
                type="text"
                value={tryCardHolder}
                onChange={(e) => setTryCardHolder(e.target.value)}
                placeholder={t("wallet_card_holder", "Kart Üzerindeki İsim")}
                className={`w-full px-3.5 py-2.5 rounded-xl border text-xs focus:outline-none focus:border-emerald-500 ${
                  isDark
                    ? "bg-slate-950 border-slate-800 text-white"
                    : "bg-slate-50 border-slate-300 text-slate-900"
                }`}
              />

              <input
                type="text"
                maxLength={19}
                value={tryCardNumber}
                onChange={(e) => setTryCardNumber(e.target.value)}
                placeholder="4543 6000 1234 5678"
                className={`w-full px-3.5 py-2.5 rounded-xl border text-xs font-mono focus:outline-none focus:border-emerald-500 ${
                  isDark
                    ? "bg-slate-950 border-slate-800 text-white"
                    : "bg-slate-50 border-slate-300 text-slate-900"
                }`}
              />

              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  maxLength={5}
                  value={tryCardExpiry}
                  onChange={(e) => setTryCardExpiry(e.target.value)}
                  placeholder={t("wallet_expiry_ph", "AA/YY")}
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-xs font-mono focus:outline-none focus:border-emerald-500 ${
                    isDark
                      ? "bg-slate-950 border-slate-800 text-white"
                      : "bg-slate-50 border-slate-300 text-slate-900"
                  }`}
                />
                <input
                  type="text"
                  maxLength={4}
                  value={tryCardCvc}
                  onChange={(e) => setTryCardCvc(e.target.value)}
                  placeholder={t("wallet_cvc_ph", "CVC")}
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-xs font-mono focus:outline-none focus:border-emerald-500 ${
                    isDark
                      ? "bg-slate-950 border-slate-800 text-white"
                      : "bg-slate-50 border-slate-300 text-slate-900"
                  }`}
                />
              </div>

              {tryPopupError && (
                <p className="text-xs font-bold text-rose-500 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
                  {tryPopupError}
                </p>
              )}

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  disabled={trySubmitting}
                  onClick={() => setIsTryPopupOpen(false)}
                  className={`px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer ${
                    isDark ? "bg-slate-800 text-slate-300" : "bg-slate-200 text-slate-800"
                  }`}
                >
                  {t("ev_create_btn_cancel", "İptal")}
                </button>
                <button
                  type="submit"
                  disabled={trySubmitting}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-600/25 cursor-pointer disabled:opacity-50"
                >
                  {trySubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t("wallet_btn_loading", "Yükleniyor...")}</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      <span>
                        {t("wallet_btn_confirm_topup", "Bakiye Yükle")} ({formatWalletAmount(parsedAmount, "TRY")})
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
