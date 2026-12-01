"use client";

import React, { useState, useRef, useEffect } from "react";
import {
  Check,
  ChevronDown,
  Coins,
  Globe,
  Pause,
  Play,
  Sparkles,
  Users,
  Volume2,
} from "lucide-react";
import { VocaShipLogo } from "../brand/VocaShipLogo";
import { Language, useLanguage } from "../../context/LanguageContext";
import { pickUiText } from "../../utils/uiLocale";

export interface WelcomeVoyageModalProps {
  isOpen: boolean;
  onSkip: () => void;
  onOpenRegister: () => void;
  onOpenLogin: () => void;
}

const WELCOME_LANGS: { code: Language; label: string; nativeName: string }[] = [
  { code: "tr", label: "TR", nativeName: "Türkçe" },
  { code: "en", label: "EN", nativeName: "English" },
  { code: "de", label: "DE", nativeName: "Deutsch" },
  { code: "es", label: "ES", nativeName: "Español" },
  { code: "fr", label: "FR", nativeName: "Français" },
  { code: "it", label: "IT", nativeName: "Italiano" },
  { code: "ru", label: "RU", nativeName: "Русский" },
];

const WAVE_BARS = [
  { height: "42%", delay: "0s" },
  { height: "85%", delay: "0.12s" },
  { height: "100%", delay: "0.24s" },
  { height: "68%", delay: "0.36s" },
  { height: "92%", delay: "0.48s" },
  { height: "54%", delay: "0.60s" },
  { height: "76%", delay: "0.72s" },
];

export default function WelcomeVoyageModal({
  isOpen,
  onSkip,
  onOpenRegister,
  onOpenLogin,
}: WelcomeVoyageModalProps) {
  const { language, setLanguage, t } = useLanguage();
  const [isLangOpen, setIsLangOpen] = useState(false);
  const [activeStep, setActiveStep] = useState<number>(0);
  const [isAutoAdvancing, setIsAutoAdvancing] = useState<boolean>(true);
  const [isSpeakingWord, setIsSpeakingWord] = useState<boolean>(false);
  const [showEloquentCard, setShowEloquentCard] = useState<boolean>(true);
  const [showC1Upgrade, setShowC1Upgrade] = useState<boolean>(true);
  const langDropdownRef = useRef<HTMLDivElement | null>(null);

  const speakWord = (word: string = "eloquent") => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(word);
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

  // Kullanıcı bir adıma tıklamadığı sürece her 3.5 saniyede bir 1 -> 4 otomatik geçiş
  useEffect(() => {
    if (!isOpen || !isAutoAdvancing) return;
    const timer = setInterval(() => {
      setActiveStep((prev) => (prev + 1) % 4);
    }, 3500);
    return () => clearInterval(timer);
  }, [isOpen, isAutoAdvancing]);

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

  const handleSelectStep = (idx: number) => {
    setIsAutoAdvancing(false);
    setActiveStep(idx);
  };

  const stepTabs = [
    {
      id: 0,
      label: pickUiText(
        {
          tr: "1. 📖 Oku",
          en: "1. 📖 Read",
          de: "1. 📖 Lesen",
          es: "1. 📖 Lee",
          fr: "1. 📖 Lire",
          it: "1. 📖 Leggi",
          ru: "1. 📖 Читай",
        },
        language
      ),
    },
    {
      id: 1,
      label: pickUiText(
        {
          tr: "2. 🧠 Kilitle",
          en: "2. 🧠 Lock",
          de: "2. 🧠 Merken",
          es: "2. 🧠 Fija",
          fr: "2. 🧠 Mémoriser",
          it: "2. 🧠 Fissa",
          ru: "2. 🧠 Закрепи",
        },
        language
      ),
    },
    {
      id: 2,
      label: pickUiText(
        {
          tr: "3. 🎙️ Konuş",
          en: "3. 🎙️ Speak",
          de: "3. 🎙️ Sprechen",
          es: "3. 🎙️ Habla",
          fr: "3. 🎙️ Parler",
          it: "3. 🎙️ Parla",
          ru: "3. 🎙️ Говори",
        },
        language
      ),
    },
    {
      id: 3,
      label: pickUiText(
        {
          tr: "4. ✍️ & 🏫 Ustalaş",
          en: "4. ✍️ & 🏫 Master",
          de: "4. ✍️ & 🏫 Meistern",
          es: "4. ✍️ & 🏫 Domina",
          fr: "4. ✍️ & 🏫 Maîtriser",
          it: "4. ✍️ & 🏫 Padroneggia",
          ru: "4. ✍️ & 🏫 Освой",
        },
        language
      ),
    },
  ];

  const headlineText = pickUiText(
    {
      tr: "Kelimeleri tek başına ezberleme. Oku, hafızana kilitle, konuş ve yaz.",
      en: "Don't memorize words alone. Read, lock into memory, speak, and write.",
      de: "Lerne Wörter nicht isoliert. Lesen, im Gedächtnis verankern, sprechen und schreiben.",
      es: "No memorices palabras sueltas. Lee, fija en tu memoria, habla y escribe.",
      fr: "N'apprenez pas les mots isolément. Lisez, mémorisez, parlez et écrivez.",
      it: "Non memorizzare parole isolate. Leggi, fissa nella memoria, parla e scrivi.",
      ru: "Не зубрите слова отдельно. Читайте, закрепляйте в памяти, говорите и пишите.",
    },
    language
  );

  const proofPoints = [
    pickUiText(
      {
        tr: "Oyuncak cümleler yok, gerçek bağlam var",
        en: "No toy sentences — real-world context",
        de: "Keine Spielzeugsätze — echter Kontext",
        es: "Sin frases artificiales — contexto real",
        fr: "Pas de phrases jouets — vrai contexte",
        it: "Niente frasi finte — contesto reale",
        ru: "Никаких шаблонных фраз — живой контекст",
      },
      language
    ),
    pickUiText(
      {
        tr: "Hata kaygısı yaratmayan Canlı AI Mentor",
        en: "Zero-anxiety Live AI Speaking Mentor",
        de: "Angstfreier Live-KI-Sprachmentor",
        es: "Mentor de IA en vivo sin ansiedad",
        fr: "Mentor IA en direct sans anxiété",
        it: "Mentor IA dal vivo senza ansia",
        ru: "Живой ИИ-наставник без страха ошибок",
      },
      language
    ),
    pickUiText(
      {
        tr: "Akıllı Tahtalı Canlı Sınıf & Oyun Arenası",
        en: "Live Smartboard Classroom & Game Arena",
        de: "Live-Smartboard-Klasse & Spielarena",
        es: "Aula con pizarra inteligente y Arena",
        fr: "Classe en direct & Arène de jeux",
        it: "Classe con lavagna live & Arena",
        ru: "Живой класс с доской и игровая арена",
      },
      language
    ),
  ];

  const progressWidthPct = ((activeStep + 1) / 4) * 100;

  return (
    <div
      data-testid="welcome-voyage-modal"
      data-theme-preserve="dark"
      className="fixed inset-0 z-[110] h-dvh w-screen overflow-hidden bg-slate-950/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 lg:p-6 text-slate-100 animate-in fade-in duration-300"
    >
      {/* Ana Kapalı Döngü Sahne Kutusu */}
      <div className="relative w-full max-w-6xl h-full max-h-[670px] rounded-3xl border border-slate-700/80 bg-[radial-gradient(circle_at_30%_35%,rgba(16,185,129,0.20),rgba(79,70,229,0.16)_46%,rgba(11,15,25,0.96)_86%)] overflow-hidden flex flex-col justify-between p-4 sm:p-6 lg:p-8 shadow-[0_0_70px_rgba(16,185,129,0.16)]">
        {/* Sağ Üst Köşe: 7 Dilli Kompakt Dil Combo Box */}
        <div
          ref={langDropdownRef}
          data-testid="welcome-lang-switcher"
          className="absolute top-3.5 right-3.5 sm:top-5 sm:right-5 z-30"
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

        {/* 2 KOLONLU ANA SAHNE */}
        <div className="relative z-10 w-full flex-1 min-h-0 overflow-y-auto lg:overflow-hidden grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-center">
          {/* ================================================================= */}
          {/* 1. SOL KOLON — MARKA VAADİ & SIFIR SÜRTÜNMELİ GİRİŞ               */}
          {/* ================================================================= */}
          <div className="lg:col-span-5 flex flex-col justify-center gap-3.5 sm:gap-4 text-left">
            {/* Logo + Marka Adı */}
            <div className="flex items-center gap-3.5">
              <div className="animate-[shipFloat_5s_ease-in-out_infinite] w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-[#111827] border border-emerald-400/35 p-2 flex items-center justify-center shadow-[0_0_28px_rgba(16,185,129,0.22)] shrink-0">
                <VocaShipLogo variant="icon" className="w-full h-full" />
              </div>
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-950/80 border border-emerald-400/35 text-emerald-300 mb-1">
                  ✨ {t("welcome_badge", "Yeni Nesil Akıllı Dil Platformu").replace(/^✨\s*/, "")}
                </span>
                <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-white leading-none">
                  Voca<span className="text-[#10B981]">Ship</span>
                </h1>
                <p className="mt-1 text-xs sm:text-sm font-extrabold bg-gradient-to-r from-emerald-300 via-sky-300 to-indigo-300 bg-clip-text text-transparent tracking-wide">
                  Sail to Fluency.
                </p>
              </div>
            </div>

            {/* Pedagojik Ana Başlık */}
            <h2 className="text-lg sm:text-2xl font-extrabold text-white leading-snug tracking-tight">
              {headlineText}
            </h2>

            {/* 3 Kısa Kanıt Maddesi */}
            <ul className="space-y-1.5 sm:space-y-2 text-xs sm:text-sm text-slate-200 font-medium">
              {proofPoints.map((pt, i) => (
                <li key={i} className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[11px] font-black flex items-center justify-center shrink-0">
                    ✓
                  </span>
                  <span>{pt}</span>
                </li>
              ))}
            </ul>

            {/* Alt Aksiyon Butonları: 1. Ücretsiz Başla, 2. Kayıtsız Hemen Dene, 3. Giriş Yap */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                data-testid="welcome-register-btn"
                onClick={onOpenRegister}
                className="flex-1 sm:flex-none px-4 sm:px-5 py-2.5 rounded-2xl bg-gradient-to-r from-emerald-500 via-teal-500 to-sky-500 hover:from-emerald-400 hover:to-sky-400 text-slate-950 font-black text-xs sm:text-sm shadow-lg shadow-emerald-500/25 transition active:scale-95 cursor-pointer whitespace-nowrap"
              >
                🚀{" "}
                {pickUiText(
                  {
                    tr: "Ücretsiz Başla",
                    en: "Start Free",
                    de: "Kostenlos starten",
                    es: "Empezar gratis",
                    fr: "Commencer",
                    it: "Inizia gratis",
                    ru: "Начать бесплатно",
                  },
                  language
                )}
              </button>

              <button
                type="button"
                data-testid="welcome-skip-btn"
                onClick={onSkip}
                className="flex-1 sm:flex-none px-4 py-2.5 rounded-2xl bg-white/10 hover:bg-white/15 border border-emerald-400/35 backdrop-blur-md text-emerald-200 hover:text-white font-extrabold text-xs sm:text-sm transition active:scale-95 cursor-pointer whitespace-nowrap"
              >
                ⚡{" "}
                {pickUiText(
                  {
                    tr: "Kayıtsız Hemen Dene",
                    en: "Try Without Sign Up",
                    de: "Ohne Konto testen",
                    es: "Probar sin registro",
                    fr: "Essayer sans compte",
                    it: "Prova subito",
                    ru: "Попробовать сразу",
                  },
                  language
                )}
              </button>

              <button
                type="button"
                data-testid="welcome-login-btn"
                onClick={onOpenLogin}
                className="px-4 py-2.5 rounded-2xl bg-slate-900/85 hover:bg-slate-800 border border-slate-700/80 text-slate-100 font-bold text-xs sm:text-sm transition active:scale-95 cursor-pointer whitespace-nowrap"
              >
                🔑 {t("welcome_btn_login", "Giriş Yap")}
              </button>
            </div>
          </div>

          {/* ================================================================= */}
          {/* 2. SAĞ KOLON — ETKİLEŞİMLİ 4 ADIMLI ÖĞRENME DÖNGÜSÜ (CANLI DEMO)  */}
          {/* ================================================================= */}
          <div className="lg:col-span-7 flex flex-col justify-center min-h-0">
            <div className="rounded-2xl bg-slate-900/85 backdrop-blur-md border border-slate-700/80 shadow-2xl p-3.5 sm:p-5 flex flex-col gap-3.5">
              {/* Döngü Üst Başlık & Otomatik Oynatma Kontrolü */}
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {pickUiText(
                      {
                        tr: "Kapalı Öğrenme Döngüsü • Canlı Önizleme",
                        en: "Closed-Loop Fluency • Interactive Demo",
                        de: "Geschlossener Lernkreis • Live-Demo",
                        es: "Ciclo de Fluidez • Demo Interactiva",
                        fr: "Boucle d'Apprentissage • Démo",
                        it: "Ciclo di Apprendimento • Demo",
                        ru: "Замкнутый цикл обучения • Демо",
                      },
                      language
                    )}
                  </span>
                </span>

                <button
                  type="button"
                  onClick={() => setIsAutoAdvancing((p) => !p)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-[10px] font-bold text-slate-300 cursor-pointer transition"
                >
                  {isAutoAdvancing ? (
                    <>
                      <Pause className="w-2.5 h-2.5 text-emerald-400" />
                      <span>Auto</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-2.5 h-2.5 text-indigo-400" />
                      <span>Auto</span>
                    </>
                  )}
                </button>
              </div>

              {/* 4 Adımlı Sekme Çubuğu + Aradaki İlerleme Çizgisi */}
              <div className="relative">
                {/* Arka İlerleme Çizgisi */}
                <div className="h-1 w-full rounded-full bg-slate-800 overflow-hidden mb-2.5">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-500 via-indigo-500 to-emerald-400 transition-all duration-500"
                    style={{ width: `${progressWidthPct}%` }}
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {stepTabs.map((tab) => {
                    const isActive = activeStep === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => handleSelectStep(tab.id)}
                        className={`px-2.5 py-2 rounded-xl text-[11px] sm:text-xs font-extrabold transition-all cursor-pointer border text-center truncate ${
                          isActive
                            ? "bg-indigo-600/90 border-indigo-400 text-white shadow-md shadow-indigo-500/25 scale-[1.02]"
                            : "bg-slate-950/60 hover:bg-slate-800/80 border-slate-800 text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Aktif Adım İçerik Sahnesi */}
              <div className="min-h-[210px] sm:min-h-[225px] rounded-2xl bg-slate-950/70 border border-slate-800/90 p-4 flex flex-col justify-between gap-3">
                {/* ADIM 1: BAĞLAMDA OKUMA */}
                {activeStep === 0 && (
                  <div className="flex flex-col justify-between gap-3 h-full animate-in fade-in duration-200">
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2.5 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/35 text-[11px] font-bold text-sky-200">
                        📖{" "}
                        {pickUiText(
                          {
                            tr: "Adım 1 • Bağlamda Okuma",
                            en: "Step 1 • Contextual Reading",
                            de: "Schritt 1 • Lesen im Kontext",
                            es: "Paso 1 • Lectura en Contexto",
                            fr: "Étape 1 • Lecture en Contexte",
                            it: "Passo 1 • Lettura nel Contesto",
                            ru: "Шаг 1 • Чтение в контексте",
                          },
                          language
                        )}
                      </span>
                      <span className="text-[11px] text-slate-400 font-medium">
                        {t("welcome_tap_listen", "Dinlemek için tıkla")}
                      </span>
                    </div>

                    <p className="text-base sm:text-xl font-semibold text-slate-100 leading-relaxed">
                      &ldquo;She delivered an{" "}
                      <button
                        type="button"
                        onClick={() => {
                          setIsAutoAdvancing(false);
                          setShowEloquentCard(true);
                          speakWord("eloquent");
                        }}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg ring-1 font-extrabold transition cursor-pointer ${
                          isSpeakingWord
                            ? "bg-emerald-500/25 ring-emerald-400 text-emerald-200 scale-105"
                            : "bg-sky-500/20 hover:bg-sky-500/30 ring-sky-400/70 text-white"
                        }`}
                      >
                        <span>eloquent</span>
                        <Volume2
                          className={`w-4 h-4 ${
                            isSpeakingWord ? "text-emerald-300 animate-pulse" : "text-sky-300"
                          }`}
                        />
                      </button>{" "}
                      speech.&rdquo;
                    </p>

                    {showEloquentCard && (
                      <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-black text-white">eloquent</span>
                            <span className="text-xs font-mono text-amber-200">/ˈel.ə.kwənt/</span>
                          </div>
                          <p className="text-xs sm:text-sm font-semibold text-amber-200 mt-0.5">
                            {pickUiText(
                              {
                                tr: "💬 akıcı, ikna edici ve etkileyici",
                                en: "💬 fluent, persuasive & expressive",
                                de: "💬 wortgewandt & ausdrucksstark",
                                es: "💬 elocuente y persuasivo",
                                fr: "💬 éloquent et persuasif",
                                it: "💬 eloquente ed espressivo",
                                ru: "💬 красноречивый и убедительный",
                              },
                              language
                            )}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setIsAutoAdvancing(false);
                            speakWord("eloquent");
                          }}
                          className="p-2 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-amber-200 cursor-pointer transition shrink-0"
                          title={t("welcome_tap_listen", "Dinlemek için tıkla")}
                        >
                          <Volume2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* ADIM 2: SM-2 HAFIZA KİLİDİ */}
                {activeStep === 1 && (
                  <div className="flex flex-col justify-between gap-3 h-full animate-in fade-in duration-200">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="px-2.5 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/35 text-[11px] font-bold text-indigo-200">
                        🧠{" "}
                        {pickUiText(
                          {
                            tr: "Adım 2 • SM-2 Hafıza Kilidi",
                            en: "Step 2 • SM-2 Memory Lock",
                            de: "Schritt 2 • SM-2 Gedächtnisanker",
                            es: "Paso 2 • Fijación SM-2",
                            fr: "Étape 2 • Ancrage SM-2",
                            it: "Passo 2 • Blocco Memoria SM-2",
                            ru: "Шаг 2 • Закрепление SM-2",
                          },
                          language
                        )}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-[11px] font-extrabold text-emerald-300">
                        {pickUiText(
                          {
                            tr: "Sonraki Tekrar: 3 Gün (Bilimsel SM-2)",
                            en: "Next Review: 3 Days (Scientific SM-2)",
                            de: "Nächste Wiederholung: 3 Tage (SM-2)",
                            es: "Próximo repaso: 3 días (SM-2)",
                            fr: "Prochaine révision : 3 jours (SM-2)",
                            it: "Prossimo ripasso: 3 giorni (SM-2)",
                            ru: "Повтор через 3 дня (алгоритм SM-2)",
                          },
                          language
                        )}
                      </span>
                    </div>

                    <div className="p-3.5 rounded-2xl bg-slate-900/90 border border-indigo-500/35 flex items-center justify-between gap-3">
                      <div>
                        <div className="flex items-baseline gap-2.5">
                          <span className="text-xl sm:text-2xl font-black text-white tracking-tight">
                            eloquent
                          </span>
                          <span className="text-xs font-mono text-indigo-300">/ˈel.ə.kwənt/</span>
                        </div>
                        <p className="text-xs sm:text-sm text-slate-300 font-medium mt-1">
                          {pickUiText(
                            {
                              tr: "akıcı, etkileyici konuşan • Bağlamdan desteye kilitlendi",
                              en: "fluent & persuasive • Locked from story to your deck",
                              de: "wortgewandt • Aus dem Text ins Deck gespeichert",
                              es: "elocuente • Guardado del texto a tu mazo",
                              fr: "éloquent • Verrouillé du récit vers votre paquet",
                              it: "eloquente • Salvato dal testo al tuo mazzo",
                              ru: "красноречивый • Закреплено из контекста",
                            },
                            language
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setIsAutoAdvancing(false);
                          speakWord("eloquent");
                        }}
                        className="p-2.5 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-indigo-200 cursor-pointer transition shrink-0"
                      >
                        <Volume2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-400">
                        <span>Memory Retention</span>
                        <span className="text-emerald-300 font-mono">94%</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                        <div className="h-full w-[94%] rounded-full bg-gradient-to-r from-indigo-500 to-emerald-400" />
                      </div>
                    </div>
                  </div>
                )}

                {/* ADIM 3: SIFIR KAYGILI AI SPEAKING */}
                {activeStep === 2 && (
                  <div className="flex flex-col justify-between gap-2.5 h-full animate-in fade-in duration-200">
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-[11px] font-bold text-emerald-200">
                        🎙️{" "}
                        {pickUiText(
                          {
                            tr: "Adım 3 • Sıfır Kaygılı AI Speaking",
                            en: "Step 3 • Zero-Anxiety AI Speaking",
                            de: "Schritt 3 • Angstfreies KI-Sprechen",
                            es: "Paso 3 • Speaking IA sin Ansiedad",
                            fr: "Étape 3 • Speaking IA sans Anxiété",
                            it: "Passo 3 • Speaking IA senza Ansia",
                            ru: "Шаг 3 • Разговор с ИИ без стресса",
                          },
                          language
                        )}
                      </span>
                      <div className="flex items-end gap-1 h-4" aria-hidden="true">
                        {WAVE_BARS.map((bar, idx) => (
                          <span
                            key={idx}
                            style={{ height: bar.height, animationDelay: bar.delay }}
                            className="w-1 rounded-full bg-emerald-400 animate-pulse"
                          />
                        ))}
                      </div>
                    </div>

                    <div className="px-3 py-2 rounded-xl bg-indigo-500/15 border border-indigo-400/35 text-xs sm:text-sm font-semibold text-indigo-100">
                      <span className="text-indigo-300 font-bold mr-1.5">AI Mentor:</span>
                      &ldquo;Your turn! Use &apos;eloquent&apos; in a sentence about someone you admire.&rdquo;
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-700/80">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">
                          🎙️ You
                        </span>
                        <span className="text-slate-200">
                          &ldquo;My teacher give a very eloquent talk yesterday.&rdquo;
                        </span>
                      </div>
                      <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/35">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 block mb-0.5">
                          ✨ Natural Recasting
                        </span>
                        <span className="text-emerald-100 font-semibold">
                          &ldquo;Nice! So she <strong>gave</strong> a really eloquent talk! What was it about?&rdquo;
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* ADIM 4: C1 WRITING + CANLI SINIF & ARENA */}
                {activeStep === 3 && (
                  <div className="flex flex-col justify-between gap-2.5 h-full animate-in fade-in duration-200">
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2.5 py-0.5 rounded-full bg-violet-500/20 border border-violet-400/35 text-[11px] font-bold text-violet-200">
                        ✍️{" "}
                        {pickUiText(
                          {
                            tr: "Adım 4 • C1 Writing + Sınıf & Arena",
                            en: "Step 4 • C1 Writing + Classroom & Arena",
                            de: "Schritt 4 • C1-Schreiben + Klasse & Arena",
                            es: "Paso 4 • Escritura C1 + Aula y Arena",
                            fr: "Étape 4 • Écriture C1 + Classe & Arène",
                            it: "Passo 4 • Scrittura C1 + Classe & Arena",
                            ru: "Шаг 4 • Письмо C1 + Класс и Арена",
                          },
                          language
                        )}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-indigo-500/25 border border-indigo-400/40 text-[10px] font-mono font-bold text-indigo-200">
                        C1 Upgrade
                      </span>
                    </div>

                    {/* Tek Tıkla C1 Writing Dönüşümü */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsAutoAdvancing(false);
                        setShowC1Upgrade((p) => !p);
                      }}
                      title={t("welcome_tap_toggle", "Dönüşümü gör")}
                      className="w-full text-left p-3 rounded-xl bg-slate-900/90 hover:bg-slate-900 border border-emerald-400/40 cursor-pointer transition space-y-1"
                    >
                      {showC1Upgrade ? (
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="line-through text-rose-300/80 text-xs">
                            &ldquo;She speak very good&rdquo;
                          </span>
                          <span className="text-slate-400">→</span>
                          <span className="font-extrabold text-emerald-300">
                            &ldquo;She spoke eloquently&rdquo;
                          </span>
                        </div>
                      ) : (
                        <div className="text-sm font-medium text-rose-200">
                          &ldquo;She speak very good&rdquo;
                        </div>
                      )}
                      <div className="text-[11px] font-bold text-emerald-300/90">
                        {t("welcome_writing_ai_fix", "✓ Anlık AI Düzeltme")}
                      </div>
                    </button>

                    {/* Canlı Akıllı Tahta & Arena Özet Şeridi */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div className="px-3 py-2 rounded-xl bg-slate-900/90 border border-slate-700/80 flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-100 truncate">
                          🏫{" "}
                          {pickUiText(
                            {
                              tr: "Canlı Akıllı Tahta",
                              en: "Live Smartboard",
                              de: "Live-Smartboard",
                              es: "Pizarra en Vivo",
                              fr: "Tableau en Direct",
                              it: "Lavagna Live",
                              ru: "Умная доска",
                            },
                            language
                          )}
                        </span>
                        <span className="inline-flex items-center gap-1 text-teal-300 font-mono text-[11px] shrink-0">
                          <Users className="w-3.5 h-3.5" />
                          24
                        </span>
                      </div>
                      <div className="px-3 py-2 rounded-xl bg-slate-900/90 border border-slate-700/80 flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-100 truncate">
                          🏆 Arena
                        </span>
                        <span className="inline-flex items-center gap-1 text-amber-300 font-bold text-[11px] shrink-0">
                          <Coins className="w-3.5 h-3.5 text-amber-400" />
                          {t("welcome_gold_reward", "+120 Altın")}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Alt Kenarda İnce 3 Katmanlı Hareketli Deniz Dalgaları */}
        <div className="absolute bottom-0 inset-x-0 h-16 pointer-events-none overflow-hidden opacity-75">
          <svg
            viewBox="0 0 2400 120"
            preserveAspectRatio="none"
            className="absolute bottom-0 left-0 w-[200%] h-16 opacity-30 animate-[waveFlow_14s_linear_infinite]"
          >
            <path
              d="M0,44 C200,96 400,12 600,48 C800,84 1000,14 1200,44 C1400,96 1600,12 1800,48 C2000,84 2200,14 2400,44 L2400,120 L0,120 Z"
              fill="#4F46E5"
            />
          </svg>
          <svg
            viewBox="0 0 2400 120"
            preserveAspectRatio="none"
            className="absolute bottom-0 left-0 w-[200%] h-12 opacity-40 animate-[waveFlow_10s_linear_infinite_reverse]"
          >
            <path
              d="M0,56 C180,18 420,98 600,56 C780,14 1020,96 1200,56 C1380,18 1620,98 1800,56 C1980,14 2220,96 2400,56 L2400,120 L0,120 Z"
              fill="#06B6D4"
            />
          </svg>
          <svg
            viewBox="0 0 2400 120"
            preserveAspectRatio="none"
            className="absolute bottom-0 left-0 w-[200%] h-10 opacity-50 animate-[waveFlow_7s_linear_infinite]"
          >
            <path
              d="M0,66 C220,24 380,102 600,66 C820,30 980,98 1200,66 C1420,24 1580,102 1800,66 C2020,30 2180,98 2400,66 L2400,120 L0,120 Z"
              fill="#10B981"
            />
            <path
              d="M0,66 C220,24 380,102 600,66 C820,30 980,98 1200,66 C1420,24 1580,102 1800,66 C2020,30 2180,98 2400,66"
              fill="none"
              stroke="#34D399"
              strokeWidth="2"
            />
          </svg>
        </div>
      </div>
    </div>
  );
}
