"use client";

import React, { useState, useRef, useEffect } from "react";
import { ArrowRight, Check, ChevronDown, Coins, Globe, Users, Volume2 } from "lucide-react";
import { VocaShipLogo } from "../brand/VocaShipLogo";
import { Language, useLanguage } from "../../context/LanguageContext";

export interface WelcomeVoyageModalProps {
  isOpen: boolean;
  onSkip: () => void;
  onOpenRegister: () => void;
  onOpenLogin: () => void;
}

const WELCOME_LANGS: { code: Language; label: string; nativeName: string }[] = [
  { code: "en", label: "EN", nativeName: "English" },
  { code: "de", label: "DE", nativeName: "Deutsch" },
  { code: "es", label: "ES", nativeName: "Español" },
  { code: "fr", label: "FR", nativeName: "Français" },
  { code: "it", label: "IT", nativeName: "Italiano" },
  { code: "tr", label: "TR", nativeName: "Türkçe" },
  { code: "ru", label: "RU", nativeName: "Русский" },
];

const SPARKLES = [
  { top: "14%", left: "34%", delay: "0s", size: "w-1.5 h-1.5" },
  { top: "20%", left: "66%", delay: "0.9s", size: "w-2 h-2" },
  { top: "68%", left: "38%", delay: "1.6s", size: "w-1 h-1" },
  { top: "64%", left: "62%", delay: "2.2s", size: "w-1.5 h-1.5" },
  { top: "12%", left: "50%", delay: "1.2s", size: "w-1 h-1" },
];

const WAVE_BARS = [
  { height: "45%", delay: "0s" },
  { height: "85%", delay: "0.15s" },
  { height: "100%", delay: "0.3s" },
  { height: "70%", delay: "0.45s" },
  { height: "50%", delay: "0.6s" },
];

const WAVE_PARTICLES = [
  { left: "14%", bottom: "18%", delay: "0s" },
  { left: "32%", bottom: "24%", delay: "0.9s" },
  { left: "51%", bottom: "16%", delay: "1.7s" },
  { left: "69%", bottom: "22%", delay: "2.5s" },
  { left: "86%", bottom: "19%", delay: "3.1s" },
];

export default function WelcomeVoyageModal({
  isOpen,
  onSkip,
  onOpenRegister,
  onOpenLogin,
}: WelcomeVoyageModalProps) {
  const { language, setLanguage, t } = useLanguage();
  const [isLangOpen, setIsLangOpen] = useState(false);
  const [isSpeakingWord, setIsSpeakingWord] = useState(false);
  const [showEloquentMeaning, setShowEloquentMeaning] = useState(true);
  const [showWritingCorrected, setShowWritingCorrected] = useState(true);
  const langDropdownRef = useRef<HTMLDivElement | null>(null);

  const speakResilient = () => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance("resilient");
      u.lang = "en-US";
      u.rate = 0.92;
      setIsSpeakingWord(true);
      u.onend = () => setIsSpeakingWord(false);
      u.onerror = () => setIsSpeakingWord(false);
      window.speechSynthesis.speak(u);
    } catch {
      setIsSpeakingWord(false);
    }
  };

  useEffect(() => {
    if (!isLangOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (langDropdownRef.current && !langDropdownRef.current.contains(e.target as Node)) {
        setIsLangOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsLangOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [isLangOpen]);

  if (!isOpen) return null;

  const activeLangItem =
    WELCOME_LANGS.find((l) => l.code === language) || WELCOME_LANGS[0];

  return (
    <div
      data-testid="welcome-voyage-modal"
      data-theme-preserve="dark"
      className="fixed inset-0 z-[110] min-h-dvh w-screen overflow-y-auto bg-slate-950/75 backdrop-blur-md flex flex-col items-center justify-between px-4 pt-4 pb-6 sm:pt-5 sm:pb-7 gap-3 text-slate-100 animate-in fade-in duration-300"
    >
      <style>{`
        @keyframes float {
          0%, 100% { transform: translateY(0px) rotate(-1.2deg); }
          50% { transform: translateY(-7px) rotate(1.2deg); }
        }
        @keyframes cardFloatA {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-5px); }
        }
        @keyframes cardFloatB {
          0%, 100% { transform: translateY(-3px); }
          50% { transform: translateY(3px); }
        }
        @keyframes waveBar {
          0%, 100% { transform: scaleY(0.42); }
          50% { transform: scaleY(1); }
        }
        @keyframes arrowGlide {
          0%, 100% { transform: translateX(0px); }
          50% { transform: translateX(3px); }
        }
        @keyframes waveFlowA {
          0% { transform: translateX(0); }
          100% { transform: translateX(-50%); }
        }
        @keyframes waveFlowB {
          0% { transform: translateX(-50%); }
          100% { transform: translateX(0); }
        }
        @keyframes sparklePulse {
          0%, 100% { opacity: 0.25; transform: scale(0.85); }
          50% { opacity: 0.95; transform: scale(1.35); }
        }
        .sail-float { animation: float 4s ease-in-out infinite; }
        .card-float-a { animation: cardFloatA 4.8s ease-in-out infinite; }
        .card-float-b { animation: cardFloatB 5.2s ease-in-out infinite; }
        .speak-bar { transform-origin: bottom; animation: waveBar 1.1s ease-in-out infinite; }
        .arrow-glide { display: inline-block; animation: arrowGlide 1.8s ease-in-out infinite; }
        .wave-a { animation: waveFlowA 9s linear infinite; }
        .wave-b { animation: waveFlowB 12s linear infinite; }
        .wave-c { animation: waveFlowA 15s linear infinite; }
        .sparkle-dot { animation: sparklePulse 3.2s ease-in-out infinite; }
      `}</style>

      {/* 1. GENİŞLETİLMİŞ MERKEZİ VİTRİN KUTUSU (Aurora + 6 Yüksek Kontrastlı Pedagojik Kart) */}
      <div className="relative w-full max-w-6xl flex-1 min-h-[420px] max-h-[68vh] rounded-3xl border border-slate-700/80 bg-[radial-gradient(circle_at_50%_42%,rgba(16,185,129,0.20),rgba(79,70,229,0.16)_45%,rgba(11,15,25,0.95)_85%)] overflow-hidden flex items-center justify-center px-5 py-4 sm:px-8 shadow-[0_0_70px_rgba(16,185,129,0.16)]">
        {/* Merkezde Yumuşak Zümrüt-İndigo Aurora Işık Halesi */}
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(16,185,129,0.16)_0%,rgba(99,102,241,0.12)_42%,transparent_75%)] pointer-events-none" />

        {/* Sağ Üst Köşe: Kompakt Dil Combo Box ([ 🌐 EN ▾ ]) */}
        <div
          ref={langDropdownRef}
          data-testid="welcome-lang-switcher"
          className="absolute top-3.5 right-3.5 sm:top-4 sm:right-4 z-30"
        >
          <button
            type="button"
            onClick={() => setIsLangOpen((prev) => !prev)}
            aria-haspopup="listbox"
            aria-expanded={isLangOpen}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/95 hover:bg-white border border-slate-300/90 text-slate-900 text-xs font-extrabold tracking-wide shadow-lg transition active:scale-95 cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
            <span className="font-mono">{activeLangItem.label}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-slate-600 transition-transform duration-150 ${
                isLangOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          {isLangOpen && (
            <div
              role="listbox"
              aria-label="Dil Seçimi"
              className="absolute right-0 top-full mt-2 w-48 rounded-2xl bg-white border border-slate-200 shadow-2xl p-1.5 space-y-0.5 z-50 animate-in fade-in zoom-in-95 duration-150"
            >
              {WELCOME_LANGS.map((item) => {
                const active = language === item.code;
                return (
                  <button
                    key={item.code}
                    type="button"
                    role="option"
                    aria-selected={active}
                    data-testid={`welcome-lang-${item.code}`}
                    onClick={() => {
                      setLanguage(item.code);
                      setIsLangOpen(false);
                    }}
                    className={`w-full px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2 transition cursor-pointer ${
                      active
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "text-slate-800 hover:bg-slate-100"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span
                        className={`font-mono font-black ${
                          active ? "text-emerald-300" : "text-indigo-700"
                        }`}
                      >
                        {item.label}
                      </span>
                      <span className={active ? "text-white/70" : "text-slate-400"}>•</span>
                      <span>{item.nativeName}</span>
                    </span>
                    {active && <Check className="w-3.5 h-3.5 text-white shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Parıltılar */}
        {SPARKLES.map((sp, i) => (
          <span
            key={i}
            style={{ top: sp.top, left: sp.left, animationDelay: sp.delay }}
            className={`sparkle-dot absolute ${sp.size} rounded-full bg-emerald-300 shadow-[0_0_10px_rgba(52,211,153,0.9)] pointer-events-none`}
          />
        ))}

        {/* 3 Sütunlu Dengeli Yerleşim */}
        <div className="relative z-10 w-full h-full grid grid-cols-1 md:grid-cols-12 items-center gap-5 pb-10">
          {/* SOL SÜTUN: Word Pool + Speaking Studio + Sınıfım */}
          <div className="hidden md:flex md:col-span-4 flex-col justify-between gap-3 h-full py-4">
            {/* 1. Word Pool Kartı (Tıklanabilir Mikro-Seslendirme) */}
            <button
              type="button"
              onClick={speakResilient}
              title={t("welcome_tap_listen", "Dinlemek için tıkla")}
              className={`text-left flex flex-col gap-1.5 p-3.5 rounded-2xl bg-slate-900/80 hover:bg-slate-900/95 backdrop-blur-md border text-slate-100 shadow-2xl card-float-a cursor-pointer hover:scale-[1.02] transition-all active:scale-[0.99] ${
                isSpeakingWord
                  ? "border-emerald-400/80 shadow-[0_0_24px_rgba(16,185,129,0.35)]"
                  : "border-slate-700/80 hover:border-indigo-400/60"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex w-fit items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/35 text-xs font-bold text-indigo-200">
                  🃏 {t("welcome_mod_wordpool_title", "Kelime Havuzu")}
                </span>
                <Volume2
                  className={`w-4 h-4 shrink-0 transition-all ${
                    isSpeakingWord
                      ? "text-emerald-300 scale-125 drop-shadow-[0_0_10px_rgba(52,211,153,0.95)]"
                      : "text-indigo-300 animate-pulse"
                  }`}
                />
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-lg font-extrabold text-white tracking-tight">resilient</span>
                <span className="text-xs font-mono font-medium text-indigo-300/90">/rɪˈzɪliənt/</span>
              </div>
              <p className="text-sm text-slate-300 font-medium">
                {t("welcome_card_sm2_meaning", "dirençli, çabuk toparlanan")}
              </p>
            </button>

            {/* 2. Speaking Studio Kartı */}
            <div className="flex flex-col gap-2 p-3.5 rounded-2xl bg-slate-900/80 backdrop-blur-md border border-slate-700/80 text-slate-100 shadow-2xl card-float-b">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-violet-500/20 border border-violet-400/35 text-xs font-bold text-violet-200">
                  🎙️ {t("welcome_mod_speaking_title", "Konuşma Stüdyosu")}
                </span>
                <div className="flex items-end gap-1 h-4">
                  {WAVE_BARS.map((bar, idx) => (
                    <span
                      key={idx}
                      style={{ height: bar.height, animationDelay: bar.delay }}
                      className="speak-bar w-1 rounded-full bg-emerald-400"
                    />
                  ))}
                </div>
              </div>
              <div className="px-2.5 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-sm font-bold text-emerald-300">
                {t("welcome_card_speak_xp", "Great pronunciation! +25 XP")}
              </div>
            </div>

            {/* 3. Sınıfım Kartı */}
            <div className="flex flex-col gap-1.5 p-3.5 rounded-2xl bg-slate-900/80 backdrop-blur-md border border-slate-700/80 text-slate-100 shadow-2xl card-float-a">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/35 text-xs font-bold text-indigo-200">
                  🎓 {t("welcome_mod_classroom_title", "Sınıfım")}
                </span>
                <span className="px-2 py-0.5 rounded bg-teal-500/15 border border-teal-400/35 font-mono text-xs font-bold text-teal-300">
                  PIN: 7A2-5K9
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-sm font-bold text-white truncate">
                  <span className="relative flex h-2.5 w-2.5 shrink-0">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-400" />
                  </span>
                  <span className="truncate">
                    {t("welcome_card_class_live", "Canlı Tahta & Ödev").replace(/^●\s*/, "")}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-300 shrink-0">
                  <Users className="w-3.5 h-3.5 text-teal-300" />
                  24
                </span>
              </div>
            </div>
          </div>

          {/* MERKEZ SÜTUN: Taç Rozet + VocaShip Logosu & Sloganı */}
          <div className="md:col-span-4 flex flex-col items-center justify-center text-center px-2">
            <span className="-mt-3 sm:-mt-4 mb-4 sm:mb-5 inline-flex items-center gap-2 px-5 py-2 rounded-full text-sm sm:text-base font-bold tracking-wide bg-emerald-950/70 border border-emerald-400/40 text-emerald-300 shadow-lg shadow-emerald-500/10">
              <span className="text-base sm:text-lg leading-none">✨</span>
              <span>
                {t("welcome_badge", "✨ Yeni Nesil Akıllı Dil Platformu").replace(/^✨\s*/, "")}
              </span>
            </span>

            <div className="animate-[shipFloat_5s_ease-in-out_infinite] mb-2.5 w-20 h-20 sm:w-24 sm:h-24 rounded-3xl bg-[#111827] border border-emerald-400/35 p-2 flex items-center justify-center shadow-[0_0_30px_rgba(16,185,129,0.22)]">
              <VocaShipLogo
                variant="icon"
                className="w-full h-full"
              />
            </div>

            <h1 className="text-4xl sm:text-5xl font-black tracking-tight text-white leading-none">
              Voca<span className="text-[#10B981]">Ship</span>
            </h1>
            <p className="mt-1.5 text-sm sm:text-lg font-extrabold bg-gradient-to-r from-emerald-300 via-sky-300 to-indigo-300 bg-clip-text text-transparent tracking-wide">
              Sail to Fluency.
            </p>

            {/* 7. Kulüpler Kartı (Küresel Dil Kulüpleri) */}
            <div className="mt-4 w-full max-w-[270px] flex flex-col gap-1.5 p-3 rounded-2xl bg-slate-900/80 backdrop-blur-md border border-violet-500/40 text-left text-slate-100 shadow-2xl card-float-b">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-violet-500/20 border border-violet-400/35 text-xs font-bold text-violet-200">
                  🌍 {t("splash_clubs_title", "Kulüpler")}
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-[10px] font-black tracking-wider text-emerald-300">
                  <span className="relative flex h-2 w-2 shrink-0">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
                  </span>
                  LIVE
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-white truncate">
                  {t("splash_clubs_desc", "Canlı Konuşma & Okuma")}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-violet-500/15 border border-violet-400/30 font-mono text-[10px] font-bold text-violet-200 shrink-0">
                  CLB-XXXX
                </span>
              </div>
            </div>
          </div>

          {/* SAĞ SÜTUN: Reading Room + Writing Studio + Game Arena */}
          <div className="hidden md:flex md:col-span-4 flex-col justify-between gap-3 h-full py-4 pt-12">
            {/* 1. Reading Room Kartı (Tıklanabilir Anlam Baloncuğu) */}
            <button
              type="button"
              onClick={() => setShowEloquentMeaning((prev) => !prev)}
              className="text-left flex flex-col gap-1.5 p-3.5 rounded-2xl bg-slate-900/80 hover:bg-slate-900/95 backdrop-blur-md border border-slate-700/80 hover:border-sky-400/60 text-slate-100 shadow-2xl card-float-b cursor-pointer hover:scale-[1.02] transition-all active:scale-[0.99]"
            >
              <span className="inline-flex w-fit items-center gap-1 px-2.5 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/35 text-xs font-bold text-sky-200">
                📖 {t("welcome_mod_reading_title", "Okuma Odası")}
              </span>
              <p className="text-sm text-slate-200 font-medium leading-snug">
                &ldquo;She delivered an{" "}
                <span className="px-1.5 py-0.5 rounded ring-1 ring-sky-400/60 bg-sky-500/20 text-white font-extrabold">
                  eloquent
                </span>{" "}
                speech.&rdquo;
              </p>
              {showEloquentMeaning && (
                <div className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/35 text-xs font-semibold text-amber-200 animate-in fade-in duration-150">
                  {t("welcome_card_read_meaning", "💬 akıcı ve etkileyici")}
                </div>
              )}
            </button>

            {/* 2. Writing Studio Kartı (Tıklanabilir B1 -> C1 Geçişi) */}
            <button
              type="button"
              onClick={() => setShowWritingCorrected((prev) => !prev)}
              title={t("welcome_tap_toggle", "Dönüşümü gör")}
              className="text-left flex flex-col gap-1.5 p-3.5 rounded-2xl bg-slate-900/80 hover:bg-slate-900/95 backdrop-blur-md border border-slate-700/80 hover:border-emerald-400/60 text-slate-100 shadow-2xl card-float-a cursor-pointer hover:scale-[1.02] transition-all active:scale-[0.99]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-xs font-bold text-emerald-200">
                  ✍️ {t("nav_writing", "Writing Studio")}
                </span>
                <span className="px-2 py-0.5 rounded bg-indigo-500/25 border border-indigo-400/40 text-[11px] font-mono font-bold text-indigo-200">
                  B1 → C1
                </span>
              </div>
              {showWritingCorrected ? (
                <div className="flex flex-col gap-0.5 text-sm leading-snug">
                  <span className="line-through text-rose-300/80 font-medium text-xs">
                    &ldquo;She speak very good yesterday.&rdquo;
                  </span>
                  <span className="font-extrabold text-emerald-300">
                    &ldquo;She spoke eloquently yesterday.&rdquo;
                  </span>
                </div>
              ) : (
                <div className="text-sm font-medium text-rose-200">
                  &ldquo;She speak very good yesterday.&rdquo;
                </div>
              )}
              <div className="text-[11px] font-bold text-emerald-300/90">
                {t("welcome_writing_ai_fix", "✓ Anlık AI Düzeltme")}
              </div>
            </button>

            {/* 3. Game Arena Kartı */}
            <div className="flex flex-col gap-1.5 p-3.5 rounded-2xl bg-slate-900/80 backdrop-blur-md border border-slate-700/80 text-slate-100 shadow-2xl card-float-b">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/35 text-xs font-bold text-amber-200">
                  🏆 {t("welcome_mod_arena_title", "Oyun Arenası")}
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-300">
                  <Coins className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
                  {t("welcome_gold_reward", "+120 Altın")}
                </span>
              </div>
              <div className="text-sm font-medium text-slate-200">
                {t("welcome_boss_rank", "🐉 Ejderha Baskını • 1. Sıra")}
              </div>
            </div>
          </div>
        </div>

        {/* Alt Kenarda 3 Katmanlı Belirgin & Akıcı Deniz Dalgaları + Işık Zerrecikleri */}
        <div className="absolute bottom-0 inset-x-0 h-28 pointer-events-none overflow-hidden">
          {/* 1. Arka Dalga Katmanı (İndigo-Mavi) */}
          <svg
            viewBox="0 0 2400 120"
            preserveAspectRatio="none"
            className="absolute bottom-0 left-0 w-[200%] h-28 opacity-35 animate-[waveFlow_14s_linear_infinite]"
          >
            <path
              d="M0,44 C200,96 400,12 600,48 C800,84 1000,14 1200,44 C1400,96 1600,12 1800,48 C2000,84 2200,14 2400,44 L2400,120 L0,120 Z"
              fill="#4F46E5"
            />
          </svg>

          {/* 2. Orta Dalga Katmanı (Turkuaz) */}
          <svg
            viewBox="0 0 2400 120"
            preserveAspectRatio="none"
            className="absolute bottom-0 left-0 w-[200%] h-24 opacity-45 animate-[waveFlow_10s_linear_infinite_reverse]"
          >
            <path
              d="M0,56 C180,18 420,98 600,56 C780,14 1020,96 1200,56 C1380,18 1620,98 1800,56 C1980,14 2220,96 2400,56 L2400,120 L0,120 Z"
              fill="#06B6D4"
            />
          </svg>

          {/* 3. Ön Dalga Katmanı (Zümrüt Yeşili + Belirgin Üst Neon Çizgi) */}
          <svg
            viewBox="0 0 2400 120"
            preserveAspectRatio="none"
            className="absolute bottom-0 left-0 w-[200%] h-20 opacity-55 animate-[waveFlow_7s_linear_infinite]"
          >
            <path
              d="M0,66 C220,24 380,102 600,66 C820,30 980,98 1200,66 C1420,24 1580,102 1800,66 C2020,30 2180,98 2400,66 L2400,120 L0,120 Z"
              fill="#10B981"
            />
            <path
              d="M0,66 C220,24 380,102 600,66 C820,30 980,98 1200,66 C1420,24 1580,102 1800,66 C2020,30 2180,98 2400,66"
              fill="none"
              stroke="#34D399"
              strokeWidth="2.5"
            />
          </svg>

          {/* Dalga Üzerinden Yukarı Süzülen 5 Işık Zerreciği */}
          {WAVE_PARTICLES.map((p, idx) => (
            <span
              key={idx}
              style={{ left: p.left, bottom: p.bottom, animationDelay: p.delay }}
              className="absolute w-1.5 h-1.5 rounded-full bg-emerald-300/70 animate-[particleRise_4s_ease-in-out_infinite]"
            />
          ))}
        </div>
      </div>

      {/* 2. AÇIKLAMA & 3 TEMİZ AKSİYON (Tam Görünür Alt Boşluklu) */}
      <div className="w-full max-w-6xl flex flex-col items-center gap-3 mt-4 pb-6 shrink-0">
        <p className="text-sm sm:text-base text-slate-200 font-medium text-center leading-relaxed max-w-3xl px-4">
          {t(
            "splash_subtitle",
            "Kelime havuzun, okuma odan, konuşma stüdyon, oyun arenan, sınıfın ve kulüplerin tek bir akıllı gemide seni bekliyor."
          )}
        </p>

        <div className="flex flex-row items-center justify-center gap-2 sm:gap-3 w-full sm:w-auto">
          <button
            type="button"
            data-testid="welcome-register-btn"
            onClick={onOpenRegister}
            className="flex-1 sm:flex-none px-4 sm:px-6 py-2.5 rounded-2xl bg-gradient-to-r from-emerald-500 via-teal-500 to-sky-500 hover:from-emerald-400 hover:to-sky-400 text-slate-950 font-black text-xs sm:text-sm shadow-lg shadow-emerald-500/25 transition active:scale-95 cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <span>🚀 {t("welcome_btn_register", "Ücretsiz Kayıt Ol")}</span>
          </button>

          <button
            type="button"
            data-testid="welcome-login-btn"
            onClick={onOpenLogin}
            className="flex-1 sm:flex-none px-4 sm:px-6 py-2.5 rounded-2xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 hover:border-emerald-400/50 backdrop-blur-md text-slate-100 font-extrabold text-xs sm:text-sm transition active:scale-95 cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <span>🔑 {t("welcome_btn_login", "Giriş Yap")}</span>
          </button>

          <button
            type="button"
            data-testid="welcome-skip-btn"
            onClick={onSkip}
            className="px-3.5 sm:px-5 py-2.5 rounded-2xl bg-slate-900/50 hover:bg-slate-800/80 border border-slate-800 text-slate-300 hover:text-white font-bold text-xs sm:text-sm transition active:scale-95 cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap shrink-0"
          >
            <span>{t("welcome_btn_skip", "Atla")}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
