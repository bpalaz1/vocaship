"use client";

import React, { useState, useEffect, useCallback } from "react";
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
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useProfile } from "../../context/ProfileContext";
import { useLanguage } from "../../context/LanguageContext";
import { useAppTheme } from "../../context/ThemeContext";
import { API_BASE } from "../../config";

export const WALLET_UPDATED_EVENT = "vocaship_wallet_updated";

export interface WalletState {
  user_id: string;
  available_balance: number;
  locked_balance: number;
  currency: string;
  updated_at?: string;
}

export interface WalletTransactionItem {
  id: string;
  user_id: string;
  tx_type: "top_up" | "booking_lock" | "booking_refund" | "booking_settled" | string;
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

export function getCurrencySymbol(currency?: string | null): string {
  const cur = String(currency || "TRY").trim().toUpperCase();
  if (cur === "USD") return "$";
  if (cur === "EUR") return "€";
  return "₺";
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

const QUICK_AMOUNTS = [250, 500, 1000];

export default function WalletTopUpModal({
  isOpen,
  onClose,
  suggestedAmount,
  currency = "TRY",
  onTopUpSuccess,
}: WalletTopUpModalProps) {
  const { user } = useAuth();
  const { userProfile } = useProfile();
  const { t, language } = useLanguage();
  const { isDark } = useAppTheme();

  const walletUserId = String(user?.id || userProfile?.id || "").trim();
  const activeCurrency = String(currency || "TRY").trim().toUpperCase();

  const [wallet, setWallet] = useState<WalletState | null>(null);
  const [transactions, setTransactions] = useState<WalletTransactionItem[]>([]);
  const [loading, setLoading] = useState(false);

  const [selectedAmount, setSelectedAmount] = useState<string>("500");
  const [cardHolder, setCardHolder] = useState("");
  const [cardNumber, setCardNumber] = useState("4242 4242 4242 4242");
  const [cardExpiry, setCardExpiry] = useState("12/28");
  const [cardCvc, setCardCvc] = useState("424");

  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const fetchWallet = useCallback(async () => {
    if (!walletUserId) return;
    setLoading(true);
    try {
      const cleanBase = API_BASE.replace(/\/+$/, "");
      const res = await fetch(
        `${cleanBase}/api/v1/wallet/me?user_id=${encodeURIComponent(walletUserId)}&currency=${encodeURIComponent(activeCurrency)}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = await res.json();
        if (data?.wallet) {
          setWallet(data.wallet);
          dispatchWalletUpdated(data.wallet);
        }
        setTransactions(Array.isArray(data?.transactions) ? data.transactions : []);
      }
    } catch (err) {
      console.warn("[WalletTopUpModal] Cüzdan yüklenemedi:", err);
    } finally {
      setLoading(false);
    }
  }, [walletUserId, activeCurrency]);

  useEffect(() => {
    if (!isOpen) return;
    setToast(null);
    if (suggestedAmount && suggestedAmount > 0) {
      setSelectedAmount(String(Math.ceil(suggestedAmount)));
    } else {
      setSelectedAmount("500");
    }
    setCardHolder(userProfile?.full_name || user?.fullName || user?.username || "");
    void fetchWallet();
  }, [isOpen, suggestedAmount, fetchWallet, userProfile?.full_name, user?.fullName, user?.username]);

  if (!isOpen) return null;

  const parsedAmount = Number(String(selectedAmount).replace(",", "."));
  const isAmountValid = Number.isFinite(parsedAmount) && parsedAmount >= 10 && parsedAmount <= 100000;
  const displayCurrency = wallet?.currency || activeCurrency;
  const curSymbol = getCurrencySymbol(displayCurrency);

  const handleTopUp = async (e: React.FormEvent) => {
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
        text: t("wallet_err_amount", "Lütfen en az 10 tutarında geçerli bir yükleme miktarı girin."),
      });
      return;
    }

    const digitsOnly = cardNumber.replace(/\D/g, "");
    const last4 = digitsOnly.length >= 4 ? digitsOnly.slice(-4) : "4242";

    setSubmitting(true);
    try {
      const cleanBase = API_BASE.replace(/\/+$/, "");
      const res = await fetch(`${cleanBase}/api/v1/wallet/top-up`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: walletUserId,
          amount: Math.round(parsedAmount * 100) / 100,
          currency: displayCurrency,
          provider: "sandbox",
          card_last4: last4,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || t("wallet_err_topup", "Bakiye yüklenemedi."));
      }
      const data = await res.json();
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
      setToast({
        type: "success",
        text: `${formatWalletAmount(parsedAmount, displayCurrency)} ${t("wallet_topup_ok", "cüzdana başarıyla yüklendi!")}`,
      });
    } catch (err: any) {
      setToast({
        type: "error",
        text: err?.message || t("wallet_err_topup", "Bakiye yüklenemedi."),
      });
    } finally {
      setSubmitting(false);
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
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-150 overflow-y-auto"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        data-testid="wallet-topup-modal"
        className={`relative w-full max-w-xl rounded-3xl border shadow-2xl overflow-hidden my-auto ${
          isDark
            ? "bg-slate-900 border-slate-800 text-slate-100"
            : "bg-white border-slate-300 text-slate-900"
        }`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Başlık */}
        <div
          className={`flex items-center justify-between px-5 sm:px-6 py-4 border-b ${
            isDark
              ? "border-slate-800 bg-gradient-to-r from-indigo-950/60 via-slate-900 to-emerald-950/40"
              : "border-slate-200 bg-gradient-to-r from-indigo-50 via-white to-emerald-50"
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center text-white shadow-lg shadow-emerald-600/25">
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <h2 className={`text-base sm:text-lg font-black tracking-tight ${isDark ? "text-white" : "text-slate-900"}`}>
                {t("wallet_modal_title", "VocaShip Cüzdan & Bakiye")}
              </h2>
              <p className={`text-xs ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                {t("wallet_modal_sub", "Tek tıkla ders & kulüp katılımı ve emanet güvencesi")}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t("ev_close", "Kapat")}
            className={`p-2 rounded-xl transition cursor-pointer ${
              isDark
                ? "bg-slate-800 hover:bg-slate-700 text-slate-300"
                : "bg-slate-200 hover:bg-slate-300 text-slate-700"
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Gövde */}
        <div className="p-5 sm:p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          {/* Bakiye Özet Kartları */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div
              className={`p-4 rounded-2xl border space-y-1 ${
                isDark
                  ? "bg-emerald-950/30 border-emerald-500/35"
                  : "bg-emerald-50 border-emerald-300"
              }`}
            >
              <span className={`text-[11px] font-bold flex items-center gap-1.5 ${isDark ? "text-emerald-300" : "text-emerald-800"}`}>
                <Wallet className="w-3.5 h-3.5" />
                <span>{t("wallet_available_lbl", "Kullanılabilir Bakiye")}</span>
              </span>
              <div className={`text-2xl font-black font-mono tabular-nums ${isDark ? "text-white" : "text-slate-900"}`}>
                {loading && !wallet
                  ? "..."
                  : formatWalletAmount(wallet?.available_balance ?? 0, displayCurrency)}
              </div>
            </div>

            <div
              className={`p-4 rounded-2xl border space-y-1 ${
                isDark
                  ? "bg-amber-950/25 border-amber-500/35"
                  : "bg-amber-50 border-amber-300"
              }`}
            >
              <span className={`text-[11px] font-bold flex items-center gap-1.5 ${isDark ? "text-amber-300" : "text-amber-800"}`}>
                <Lock className="w-3.5 h-3.5" />
                <span>{t("wallet_locked_lbl", "Bloke Bakiye (Emanet)")}</span>
              </span>
              <div className={`text-2xl font-black font-mono tabular-nums ${isDark ? "text-white" : "text-slate-900"}`}>
                {loading && !wallet
                  ? "..."
                  : formatWalletAmount(wallet?.locked_balance ?? 0, displayCurrency)}
              </div>
            </div>
          </div>

          <div
            className={`p-3 rounded-xl border text-[11px] flex items-start gap-2 ${
              isDark
                ? "bg-slate-950/70 border-slate-800 text-slate-300"
                : "bg-slate-50 border-slate-200 text-slate-700"
            }`}
          >
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
            <span>
              {t(
                "wallet_escrow_note",
                "Ücretli ders ve kulüp kayıtlarında tutar oturum bitene kadar emanette bloke tutulur. Eğitmen katılmazsa veya oturum iptal edilirse tutar anında cüzdanınıza iade edilir."
              )}
            </span>
          </div>

          {/* Bakiye Yükleme Formu */}
          <form
            onSubmit={handleTopUp}
            className={`p-4 rounded-2xl border space-y-3.5 ${
              isDark
                ? "bg-slate-950/60 border-slate-800"
                : "bg-slate-50 border-slate-200"
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className={`text-xs font-extrabold flex items-center gap-1.5 ${isDark ? "text-white" : "text-slate-900"}`}>
                <Plus className="w-4 h-4 text-indigo-500" />
                <span>{t("wallet_topup_hdr", "Hızlı Bakiye Yükle")}</span>
              </h3>
              <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${isDark ? "bg-indigo-500/15 border-indigo-500/30 text-indigo-300" : "bg-indigo-100 border-indigo-300 text-indigo-800"}`}>
                SANDBOX / 3D SECURE
              </span>
            </div>

            {/* Hızlı Tutar Seçenekleri */}
            <div className="grid grid-cols-3 gap-2">
              {QUICK_AMOUNTS.map((amt) => {
                const isSelected = Number(selectedAmount) === amt;
                return (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setSelectedAmount(String(amt))}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-black font-mono transition cursor-pointer ${
                      isSelected
                        ? "bg-indigo-600 border-indigo-500 text-white shadow-md shadow-indigo-600/25"
                        : isDark
                        ? "bg-slate-900 border-slate-800 text-slate-200 hover:border-indigo-500/50"
                        : "bg-white border-slate-300 text-slate-800 hover:border-indigo-400"
                    }`}
                  >
                    {amt.toLocaleString("tr-TR")} {curSymbol}
                  </button>
                );
              })}
            </div>

            {/* Özel Tutar */}
            <div className="space-y-1">
              <label className={`text-[11px] font-semibold block ${isDark ? "text-slate-300" : "text-slate-700"}`}>
                {t("wallet_custom_amount", "Özel Tutar")} ({displayCurrency})
              </label>
              <div className="relative">
                <input
                  type="number"
                  min={10}
                  max={100000}
                  step="any"
                  value={selectedAmount}
                  onChange={(e) => setSelectedAmount(e.target.value)}
                  className={`w-full px-3.5 py-2.5 pr-12 rounded-xl border text-sm font-mono font-bold focus:outline-none focus:border-indigo-500 ${
                    isDark
                      ? "bg-slate-900 border-slate-800 text-white"
                      : "bg-white border-slate-300 text-slate-900"
                  }`}
                />
                <span className={`absolute right-3.5 top-2.5 text-sm font-black font-mono ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                  {curSymbol}
                </span>
              </div>
            </div>

            {/* Kart Bilgileri (Sandbox Test Kartı Hazır) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <div className="sm:col-span-2">
                <label className={`text-[11px] font-semibold block mb-1 ${isDark ? "text-slate-300" : "text-slate-700"}`}>
                  {t("wallet_card_number", "Kart Numarası (Sandbox)")}
                </label>
                <div className="relative">
                  <CreditCard className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={cardNumber}
                    onChange={(e) => setCardNumber(e.target.value)}
                    placeholder="4242 4242 4242 4242"
                    className={`w-full pl-9 pr-3 py-2 rounded-xl border text-xs font-mono focus:outline-none focus:border-indigo-500 ${
                      isDark
                        ? "bg-slate-900 border-slate-800 text-slate-100"
                        : "bg-white border-slate-300 text-slate-900"
                    }`}
                  />
                </div>
              </div>
              <div>
                <input
                  type="text"
                  value={cardHolder}
                  onChange={(e) => setCardHolder(e.target.value)}
                  placeholder={t("wallet_card_holder", "Kart Üzerindeki İsim")}
                  className={`w-full px-3 py-2 rounded-xl border text-xs focus:outline-none focus:border-indigo-500 ${
                    isDark
                      ? "bg-slate-900 border-slate-800 text-slate-100"
                      : "bg-white border-slate-300 text-slate-900"
                  }`}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={cardExpiry}
                  onChange={(e) => setCardExpiry(e.target.value)}
                  placeholder="AA/YY"
                  className={`w-full px-3 py-2 rounded-xl border text-xs font-mono focus:outline-none focus:border-indigo-500 ${
                    isDark
                      ? "bg-slate-900 border-slate-800 text-slate-100"
                      : "bg-white border-slate-300 text-slate-900"
                  }`}
                />
                <input
                  type="text"
                  value={cardCvc}
                  onChange={(e) => setCardCvc(e.target.value)}
                  placeholder="CVC"
                  className={`w-full px-3 py-2 rounded-xl border text-xs font-mono focus:outline-none focus:border-indigo-500 ${
                    isDark
                      ? "bg-slate-900 border-slate-800 text-slate-100"
                      : "bg-white border-slate-300 text-slate-900"
                  }`}
                />
              </div>
            </div>

            {toast && (
              <div
                className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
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

            <button
              type="submit"
              disabled={submitting || !isAmountValid}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-white text-xs sm:text-sm font-black shadow-lg shadow-emerald-600/25 transition flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99]"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t("wallet_btn_loading", "Yükleniyor...")}</span>
                </>
              ) : (
                <>
                  <CreditCard className="w-4 h-4" />
                  <span>
                    + {t("wallet_btn_confirm_topup", "Bakiye Yükle")} (
                    {isAmountValid ? formatWalletAmount(parsedAmount, displayCurrency) : `0 ${curSymbol}`})
                  </span>
                </>
              )}
            </button>
          </form>

          {/* Son İşlem Geçmişi */}
          <div className="space-y-2.5">
            <h3 className={`text-xs font-extrabold flex items-center gap-1.5 ${isDark ? "text-slate-200" : "text-slate-800"}`}>
              <History className="w-3.5 h-3.5 text-indigo-500" />
              <span>{t("wallet_history_title", "Son Cüzdan Hareketleri")}</span>
            </h3>

            {transactions.length === 0 ? (
              <div
                className={`p-4 rounded-2xl border border-dashed text-center text-xs ${
                  isDark
                    ? "bg-slate-950/40 border-slate-800 text-slate-400"
                    : "bg-slate-50 border-slate-300 text-slate-500"
                }`}
              >
                {t("wallet_history_empty", "Henüz bir cüzdan hareketi bulunmuyor.")}
              </div>
            ) : (
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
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
                      className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                        isDark
                          ? "bg-slate-950/70 border-slate-800/80"
                          : "bg-white border-slate-200"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                            isDark ? "bg-slate-900" : "bg-slate-100"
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
        </div>
      </div>
    </div>
  );
}
