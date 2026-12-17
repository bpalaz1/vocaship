"use client";

import React, { useState, useEffect } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  X,
  Copy,
  Check,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserX,
} from "lucide-react";
import { useLanguage } from "../../context/LanguageContext";

/**
 * 3 Karakter - 3 Karakter PIN üretici (Örn: 7A2-5K9)
 * Sadece rakamlar ve A, B, K, M, T karakterleri kullanılır.
 */
export function generateClassPin(): string {
  const chars = "0123456789ABKMT";
  let part1 = "";
  let part2 = "";
  for (let i = 0; i < 3; i++) {
    part1 += chars[Math.floor(Math.random() * chars.length)];
    part2 += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${part1}-${part2}`;
}

export interface ClassPinModalProps {
  isOpen: boolean;
  onClose: () => void;
  classCode: string | null;
  className?: string;
  onRegeneratePin?: (newPin: string) => void;
}

export default function ClassPinModal({
  isOpen,
  onClose,
  classCode,
  className,
  onRegeneratePin,
}: ClassPinModalProps) {
  const { t } = useLanguage();
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState(() =>
    typeof window !== "undefined"
      ? window.location.origin
      : (process.env.NEXT_PUBLIC_APP_URL || "https://vocaship.vercel.app").replace(/\/+$/, "")
  );
  const [activePin, setActivePin] = useState<string>(classCode || "");
  const [guestStudent, setGuestStudent] = useState<string | null>(
    "Caner T. (Misafir)"
  );

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
  }, []);

  useEffect(() => {
    if (classCode) {
      setActivePin(classCode);
    }
  }, [classCode]);

  if (!isOpen || !activePin) return null;

  const cleanPin = activePin.trim().replace(/\s+/g, "");
  const joinUrl = `${origin}/join/${encodeURIComponent(cleanPin)}`;

  const handleCopy = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    try {
      navigator.clipboard.writeText(cleanPin);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  const handleRegenerate = () => {
    const newPin = generateClassPin();
    setActivePin(newPin);
    if (onRegeneratePin) {
      onRegeneratePin(newPin);
    }
  };

  // 3 Karakter - 3 Karakter ayrımı (örn. PEF - 842)
  const formattedPin = cleanPin.includes("-")
    ? cleanPin.replace(/-+/, " - ")
    : cleanPin.length === 6
    ? `${cleanPin.slice(0, 3)} - ${cleanPin.slice(3)}`
    : cleanPin;

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-xl animate-in fade-in duration-200 select-none overflow-y-auto"
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-3xl bg-slate-900 border border-slate-800 p-6 sm:p-8 shadow-2xl text-center space-y-5 animate-in zoom-in-95 duration-200 relative overflow-hidden my-4"
      >
        {/* Dekoratif Glow Efektleri */}
        <div className="absolute top-0 right-0 w-72 h-72 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-72 h-72 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />

        {/* Kapat Butonu */}
        <button
          type="button"
          onClick={onClose}
          className="absolute top-5 right-5 p-2 rounded-xl bg-slate-800/80 text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          title="Kapat"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Başlık */}
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>{t("cls_pin_modal_hdr", "Katılım Kodu & Davetiye")}</span>
          </div>

          <h2 className="text-xl sm:text-2xl font-black text-white">
            {className || t("cls_pin_default_name", "Sınıf Katılım Kodu")}
          </h2>
          <p className="text-xs text-slate-400">
            {t("cls_pin_modal_sub", "Kayıtlı öğrenciler doğrudan katılır. Misafir öğrenciler için öğretmen onayı gerekir.")}
          </p>
        </div>

        {/* ========================================================================= */}
        {/* PIN KUTUSU & QR KOD                                                      */}
        {/* ========================================================================= */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-stretch pt-1">
          {/* PIN Kodu Alanı (Sol 8 Kolon — kesilme olmadan tek satırda tam görünüm) */}
          <div className="sm:col-span-8 p-5 rounded-2xl bg-slate-950 border border-indigo-500/30 shadow-inner flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 font-mono">
                  {t("cls_pin_lbl", "Ders Katılım PIN")}
                </span>
                {onRegeneratePin && (
                  <button
                    type="button"
                    onClick={handleRegenerate}
                    className="text-[11px] text-indigo-400 hover:text-indigo-300 flex items-center gap-1 font-semibold transition cursor-pointer"
                    title={t("cls_pin_regen_tip", "Yeni bir PIN kodu oluştur")}
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>↻</span>
                  </button>
                )}
              </div>

              <div className="mt-2.5 py-3.5 px-4 rounded-xl bg-indigo-950/30 border border-indigo-500/30 flex items-center justify-center overflow-x-auto">
                <span className="text-2xl sm:text-3xl font-mono font-extrabold tracking-[0.25em] whitespace-nowrap text-white selection:bg-indigo-600">
                  {formattedPin}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleCopy}
              className={`w-full py-2.5 px-4 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition active:scale-95 cursor-pointer shadow-md ${
                copied
                  ? "bg-emerald-600 text-white"
                  : "bg-slate-800 hover:bg-slate-700 text-white border border-slate-700"
              }`}
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 text-emerald-200" />
                  <span className="text-emerald-100">{t("cls_pin_copied", "PIN Kopyalandı!")}</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  <span>{t("cls_pin_copied", "Copy PIN").replace("PIN Kopyalandı!", "Copy PIN")}</span>
                </>
              )}
            </button>
          </div>

          {/* Dinamik QR Kod (Sağ 4 Kolon) */}
          <div className="sm:col-span-4 p-4 rounded-2xl bg-slate-950 border border-slate-800 flex flex-col items-center justify-between text-center space-y-2">
            <div className="p-2.5 bg-white rounded-xl shadow-lg border border-slate-200">
              <QRCodeSVG value={joinUrl} size={104} level="M" includeMargin={false} />
            </div>

            <div className="space-y-0.5">
              <span className="text-[11px] font-bold text-slate-200 block">
                📷 QR
              </span>
              <p className="text-[10px] text-slate-400">{t("cls_pin_direct_sub", "Doğrudan sınıfa bağlan")}</p>
            </div>
          </div>
        </div>

        {/* Misafir Öğrenci Katılım Onay Rozeti (Adım 1 - NEW 4) */}
        {guestStudent && (
          <div className="flex items-center justify-between p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-left animate-in fade-in duration-200">
            <div className="flex items-center gap-2 text-amber-300">
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping shrink-0" />
              <span>
                <b className="text-white">{guestStudent}</b>
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setGuestStudent(null)}
                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] flex items-center gap-1 transition cursor-pointer"
                title={t("cls_pin_admit_tip", "Sınıfa Al")}
              >
                <UserCheck className="w-3 h-3" />
                <span>✓</span>
              </button>
              <button
                type="button"
                onClick={() => setGuestStudent(null)}
                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white font-bold text-[11px] flex items-center gap-1 transition cursor-pointer"
              >
                <UserX className="w-3 h-3" />
                <span>✕</span>
              </button>
            </div>
          </div>
        )}

        {/* Öğrenci Katılım Yönergesi */}
        <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800 text-[11px] text-slate-400 flex items-center justify-between gap-3 text-left">
          <span>
            {t("cls_pin_footer_pre", "Öğrenciler")} <b>vocaship.com/classroom</b> {t("cls_pin_footer_post", "adresine bu 6 haneli kodu girerek anında bağlanır.")}
          </span>
          <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400 font-bold shrink-0">
            <ShieldCheck className="w-3.5 h-3.5" />
            {t("cls_pin_live", "Canlı")}
          </span>
        </div>

        {/* Kapat Butonu */}
        <div className="pt-1">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs transition cursor-pointer"
          >
            {t("close", "Kapat")}
          </button>
        </div>
      </div>
    </div>
  );
}
