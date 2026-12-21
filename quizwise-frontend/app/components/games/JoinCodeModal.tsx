"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { X, KeyRound, Loader2, ArrowRight, Sparkles, CheckCircle2 } from "lucide-react";
import confetti from "canvas-confetti";
import { API_BASE } from "../../config";
import { useLanguage } from "../../context/LanguageContext";
import { normalizePinCode, parsePinPrefix } from "../../utils/pinCodes";

export interface JoinCodeModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialCode?: string;
  onSuccess?: (code: string) => void;
  onJoinSuccess?: (shareData: any) => void;
}

export default function JoinCodeModal({
  isOpen,
  onClose,
  initialCode = "",
  onSuccess,
  onJoinSuccess,
}: JoinCodeModalProps) {
  const router = useRouter();
  const { t } = useLanguage();
  const [pinCode, setPinCode] = useState(initialCode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);

  useEffect(() => {
    if (isOpen && initialCode) {
      setPinCode(initialCode.trim().toUpperCase());
      setError(null);
    }
  }, [isOpen, initialCode]);

  if (!isOpen) return null;

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const raw = e.target.value.toUpperCase();
    // Standart XXX-XXXX formatı (GAM-, CLS-, WRD-, CLB-, STR-)
    setPinCode(raw);
  };

  const handleQuickPreset = (preset: string) => {
    setError(null);
    setPinCode(preset);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizePinCode(pinCode, "GAM");

    if (!clean || clean.length < 4) {
      setError(t("game_join_pin_err", "Lütfen en az 4-6 haneli geçerli bir sınıf veya yarışma kodu girin."));
      return;
    }

    const parsed = parsePinPrefix(clean);
    setLoading(true);
    setError(null);

    // Ön eke göre akıllı modül yönlendirmesi
    if (parsed.prefix === "CLB") {
      setLoading(false);
      setPinCode("");
      onClose();
      router.push(`/events/${encodeURIComponent(parsed.normalized)}`);
      return;
    }
    if (parsed.prefix === "WRD") {
      setLoading(false);
      setPinCode("");
      onClose();
      router.push(`/?join=${encodeURIComponent(parsed.normalized)}`);
      return;
    }
    if (parsed.prefix === "STR") {
      setLoading(false);
      setPinCode("");
      onClose();
      router.push(`/reading?join=${encodeURIComponent(parsed.normalized)}`);
      return;
    }
    if (parsed.prefix === "CLS") {
      setLoading(false);
      setPinCode("");
      onClose();
      router.push(`/join/${encodeURIComponent(parsed.normalized)}`);
      return;
    }

    try {
      // GAM- veya oyun odası katılımı
      const res = await fetch(`${API_BASE}/api/v1/classroom/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: parsed.normalized }),
      });

      if (res.ok) {
        setIsSuccess(true);
        confetti({ particleCount: 50, spread: 60 });
        setTimeout(() => {
          setIsSuccess(false);
          setPinCode("");
          if (onSuccess) onSuccess(parsed.normalized);
          if (onJoinSuccess) onJoinSuccess({ code: parsed.normalized, item_type: "game" });
          onClose();
        }, 1000);
        return;
      }
    } catch (err) {
      console.warn("Backend bağlantı hatası, canlı oyun lobisine yönlendiriliyor:", err);
    }

    setIsSuccess(true);
    confetti({ particleCount: 50, spread: 60 });
    setTimeout(() => {
      setLoading(false);
      setIsSuccess(false);
      setPinCode("");
      if (onSuccess) onSuccess(parsed.normalized);
      if (onJoinSuccess) onJoinSuccess({ code: parsed.normalized, item_type: "game" });
      onClose();
    }, 1000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/80 backdrop-blur-md transition-opacity animate-in fade-in duration-200"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      />

      {/* Modal Kutusu */}
      <div className="relative w-full max-w-md rounded-3xl bg-slate-900 border border-slate-800 p-6 sm:p-7 shadow-2xl shadow-indigo-950/60 z-10 space-y-5 animate-in zoom-in-95 duration-200">
        {/* Üst Başlık & Kapat */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shadow-inner">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-white flex items-center gap-1.5">
                <span>{t("game_join_title", "Kod ile Katıl")}</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/40">
                  {t("game_join_badge", "Hızlı PIN")}
                </span>
              </h3>
              <p className="text-xs text-slate-400">
                {t("game_join_sub", "Sınıf canlı yarışmasına veya ödev odasına giriş yap")}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-400 hover:text-white transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Alanı */}
        {isSuccess ? (
          <div className="py-8 text-center space-y-3 animate-in zoom-in-95 duration-200">
            <div className="w-16 h-16 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 mx-auto">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h4 className="text-base font-black text-white">{t("game_join_success", "Sınıfa Başarıyla Katıldınız!")}</h4>
            <p className="text-xs text-emerald-300 font-mono">
              {t("game_join_code_lbl", "Kod:")} {pinCode} • {t("game_join_redirect", "Canlı lobiye yönlendiriliyorsunuz...")}
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-300 block">
                {t("game_join_input_lbl", "6 Haneli Katılım Kodu (PIN)")}
              </label>
              <div className="relative">
                <input
                  type="text"
                  maxLength={14}
                  value={pinCode}
                  onChange={handleInputChange}
                  placeholder={t("game_join_input_ph", "Örn: GAM-8M4X veya CLS-7K9W")}
                  autoFocus
                  className="w-full text-center tracking-widest text-lg sm:text-xl font-mono font-black py-3.5 px-4 rounded-2xl bg-slate-950 border-2 border-indigo-500/40 text-white placeholder-slate-600 focus:outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-400/20 uppercase transition shadow-inner"
                />
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed text-center">
                {t("game_join_hint", "Öğretmeninizin akıllı tahtada yansıttığı veya paylaştığı kodu yazın.")}
              </p>
            </div>

            {/* Hızlı Örnek Kod Rozetleri */}
            <div className="flex items-center justify-center gap-2 pt-1">
              <span className="text-[10px] text-slate-500 font-mono">{t("game_join_presets", "Hazır Kodlar:")}</span>
              {["GAM-8M4X", "CLS-7K9W"].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleQuickPreset(preset)}
                  className="px-2 py-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-indigo-300 text-[10px] font-mono font-bold transition cursor-pointer border border-slate-700"
                >
                  {preset}
                </button>
              ))}
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-rose-300 text-xs text-center font-medium">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white font-black text-sm shadow-xl shadow-indigo-600/30 transition active:scale-98 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                  <span>{t("game_join_checking", "Kontrol Ediliyor...")}</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  <span>{t("game_join_btn", "Sınıfa Katıl ➔")}</span>
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
