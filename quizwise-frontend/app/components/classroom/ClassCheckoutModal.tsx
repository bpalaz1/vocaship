"use client";

import React, { useEffect, useState } from "react";
import {
  X,
  Lock,
  CreditCard,
  ShieldCheck,
  Sparkles,
  Loader2,
  Calendar,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import { API_BASE } from "../../config";
import { useLanguage } from "../../context/LanguageContext";

export interface ClassCheckoutInfo {
  classId: string;
  className: string;
  inviteSlug: string;
  teacherName: string;
  price: number;
  currency: string;
  sourceType?: "classroom" | "event";
  paymentChoice: "per_session" | "monthly" | "ticket";
  sessionId?: string | null;
  sessionSummary?: string | null;
}

interface ClassCheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId?: string | null;
  classInfo: ClassCheckoutInfo | null;
  onPaymentSuccess: (result: any) => void;
}

export default function ClassCheckoutModal({
  isOpen,
  onClose,
  userId,
  classInfo,
  onPaymentSuccess,
}: ClassCheckoutModalProps) {
  const { t } = useLanguage();
  const [isInitializing, setIsInitializing] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [checkoutData, setCheckoutData] = useState<any | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [cardNumber, setCardNumber] = useState("");
  const [cardExpiry, setCardExpiry] = useState("");
  const [cardCvc, setCardCvc] = useState("");
  const [cardHolder, setCardHolder] = useState("");

  useEffect(() => {
    if (!isOpen || !classInfo || !userId) return;

    let cancelled = false;
    const initCheckout = async () => {
      setIsInitializing(true);
      setErrorMsg(null);
      setCheckoutData(null);

      try {
        const sourceType = classInfo.sourceType || "classroom";
        const res = await fetch(`${API_BASE}/api/v1/payments/marketplace/checkout`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            user_id: userId,
            source_type: sourceType,
            source_id: classInfo.classId,
            payment_choice: classInfo.paymentChoice,
            session_id: classInfo.sessionId || null,
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.detail || t("cc_err_init", "Ödeme oturumu başlatılamadı."));
        }
        if (!cancelled) {
          setCheckoutData(data);
        }
      } catch (err: any) {
        if (!cancelled) {
          setErrorMsg(err.message || t("cc_err_init", "Ödeme oturumu başlatılamadı."));
        }
      } finally {
        if (!cancelled) {
          setIsInitializing(false);
        }
      }
    };

    initCheckout();
    return () => {
      cancelled = true;
    };
  }, [isOpen, userId, classInfo?.classId, classInfo?.paymentChoice, classInfo?.sessionId]);

  if (!isOpen || !classInfo) return null;

  const isMonthly = classInfo.paymentChoice === "monthly";
  const displayAmount = checkoutData?.amount ?? classInfo.price;
  const displayCurrency = checkoutData?.currency ?? classInfo.currency ?? "TRY";
  const providerLabel =
    displayCurrency === "TRY"
      ? "iyzico Pazaryeri Sandbox"
      : "Stripe Connect Sandbox";

  const handleFillTestCard = () => {
    setCardNumber("4242 4242 4242 4242");
    setCardExpiry("12/28");
    setCardCvc("424");
    setCardHolder("VocaShip Test Öğrenci");
    setErrorMsg(null);
  };

  const handleConfirmPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId) {
      setErrorMsg(t("cc_err_login", "Ödemeyi tamamlamak için giriş yapmış olmalısınız."));
      return;
    }

    const digits = cardNumber.replace(/\s+/g, "");
    if (digits.length < 12 || !cardExpiry.trim() || cardCvc.trim().length < 3) {
      setErrorMsg(
        t(
          "pay_card_validation",
          "Lütfen kart bilgilerini eksiksiz girin veya test kartı doldur butonunu kullanın."
        )
      );
      return;
    }

    setIsConfirming(true);
    setErrorMsg(null);
    try {
      const sourceType = classInfo.sourceType || "classroom";
      const res = await fetch(`${API_BASE}/api/v1/payments/marketplace/confirm-sandbox`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transaction_id: checkoutData?.transaction_id || null,
          user_id: userId,
          source_type: sourceType,
          source_id: classInfo.classId,
          class_id: sourceType === "classroom" ? classInfo.classId : null,
          payment_choice: classInfo.paymentChoice,
          session_id: classInfo.sessionId || null,
        }),
      });

      const confirmData = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(confirmData.detail || t("cc_err_confirm", "Ödeme onaylanırken bir hata oluştu."));
      }

      onPaymentSuccess(confirmData);
    } catch (err: any) {
      setErrorMsg(err.message || t("cc_err_confirm", "Ödeme onaylanırken bir hata oluştu."));
    } finally {
      setIsConfirming(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-4">
      <div className="w-full max-w-md rounded-3xl bg-slate-900 border border-slate-700/80 shadow-2xl overflow-hidden text-slate-100 animate-in fade-in zoom-in-95 duration-200">
        {/* Üst Başlık */}
        <div className="px-6 py-4 bg-gradient-to-r from-indigo-950/90 via-slate-900 to-violet-950/80 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
              <CreditCard className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-white leading-tight">
                {t("cc_secure_title", "Güvenli Sınıf Ödemesi")}
              </h3>
              <p className="text-[11px] text-indigo-300 font-semibold">
                {providerLabel} • {checkoutData?.checkout_mode === "live" ? "Live" : "Sandbox"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isConfirming}
            className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleConfirmPayment} className="p-6 space-y-5">
          {/* Ders & Ödeme Türü Özeti */}
          <div className="p-4 rounded-2xl bg-slate-950/90 border border-slate-800 space-y-2.5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 inline-flex items-center gap-1">
                  {isMonthly ? (
                    <>
                      <RefreshCw className="w-3 h-3" />
                      {t("cc_monthly_pkg", "Aylık Paket (30 Gün)")}
                    </>
                  ) : classInfo.sourceType === "event" || classInfo.paymentChoice === "ticket" ? (
                    <>
                      <Calendar className="w-3 h-3" />
                      {t("cc_event_ticket", "Kulüp Bileti")}
                    </>
                  ) : (
                    <>
                      <Calendar className="w-3 h-3" />
                      {t("payout_item_single", "Tek Oturum Bileti")}
                    </>
                  )}
                </span>
                <h4 className="text-sm font-black text-white mt-1.5">
                  {classInfo.className}
                </h4>
                <p className="text-[11px] text-slate-400">
                  {t("cc_teacher_lbl", "Eğitmen:")} {classInfo.teacherName}
                </p>
              </div>
              <div className="text-right shrink-0">
                <div className="text-lg font-black font-mono text-emerald-400">
                  {displayAmount} {displayCurrency}
                </div>
                <span className="text-[10px] text-slate-500 font-semibold">
                  {isMonthly ? t("cc_per_30_days", "/ 30 gün") : t("cc_single_lesson", "tek ders")}
                </span>
              </div>
            </div>

            {classInfo.sessionSummary && (
              <div className="pt-2 border-t border-slate-800/80 text-[11px] text-slate-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>{classInfo.sessionSummary}</span>
              </div>
            )}

            {checkoutData?.split_preview && (
              <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-[10px] text-slate-400">
                <span>{t("cc_split_badge", "Split Payment Korumalı Tahsilat")}</span>
                <span className="font-mono text-slate-300">
                  Tx: {String(checkoutData.transaction_id).slice(0, 12)}...
                </span>
              </div>
            )}
          </div>

          {/* Sandbox Kart Formu */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-300">
                {t("pay_card_info_hdr", "Kart Bilgileri")} (Sandbox)
              </span>
              <button
                type="button"
                onClick={handleFillTestCard}
                className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 transition cursor-pointer inline-flex items-center gap-1"
              >
                <Sparkles className="w-3 h-3" />
                <span>{t("cc_fill_test", "Test Kartı Doldur (4242...)")}</span>
              </button>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                {t("wallet_card_number", "Kart Numarası")}
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={cardNumber}
                onChange={(e) => setCardNumber(e.target.value)}
                placeholder="4242 4242 4242 4242"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white font-mono placeholder:text-slate-600 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                  {t("cc_expiry_lbl", "Son Kullanma (AA/YY)")}
                </label>
                <input
                  type="text"
                  value={cardExpiry}
                  onChange={(e) => setCardExpiry(e.target.value)}
                  placeholder="12/28"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white font-mono placeholder:text-slate-600 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                  CVC / CVV
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={cardCvc}
                  onChange={(e) => setCardCvc(e.target.value)}
                  placeholder="424"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white font-mono placeholder:text-slate-600 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                {t("cc_holder_lbl", "Kart Üzerindeki İsim")}
              </label>
              <input
                type="text"
                value={cardHolder}
                onChange={(e) => setCardHolder(e.target.value)}
                placeholder={t("pay_card_holder_ph", "Kart Üzerindeki İsim")}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Güvenli Ödemeyi Tamamla */}
          <button
            type="submit"
            disabled={isInitializing || isConfirming}
            className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-white font-black text-sm shadow-xl shadow-emerald-600/25 flex items-center justify-center gap-2 transition cursor-pointer active:scale-95"
          >
            {isInitializing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{t("cc_opening_session", "Ödeme Oturumu Açılıyor...")}</span>
              </>
            ) : isConfirming ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{t("cc_confirming", "Ödeme Onaylanıyor...")}</span>
              </>
            ) : (
              <>
                <Lock className="w-4 h-4" />
                <span>{t("cc_complete_btn", "Güvenli Ödemeyi Tamamla")} ({displayAmount} {displayCurrency})</span>
              </>
            )}
          </button>

          <p className="text-[10px] text-slate-400 flex items-center justify-center gap-1.5 text-center">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>{t("cc_escrow_footer", "256-bit şifreli pazaryeri güvencesi • Eğitmen ödemesi 7 gün emanette korunur")}</span>
          </p>
        </form>
      </div>
    </div>
  );
}
