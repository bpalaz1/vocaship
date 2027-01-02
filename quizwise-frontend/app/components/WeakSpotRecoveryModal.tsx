"use client";

import React, { useState, useEffect } from "react";
import confetti from "canvas-confetti";
import {
  X,
  Check,
  RotateCw,
  Volume2,
  Trophy,
  Target,
  Sparkles,
  ArrowRight,
  BrainCircuit,
  Flame,
  CheckCircle2
} from "lucide-react";
import { useLanguage } from "../context/LanguageContext";
import { useAppTheme } from "../context/ThemeContext";
import { API_BASE } from "../config";
import {
  syncUnifiedWeakSpots,
  removeArenaMistake,
  getArenaMistakes,
} from "../utils/arenaMistakes";

export interface WeakSpotCard {
  id: string;
  word: string;
  phonetic?: string;
  meanings: Array<{ definition?: string; translation?: string; part_of_speech?: string }>;
  example_sentences?: Array<{ en?: string; tr?: string; target?: string; native?: string }>;
  collocations?: string[];
  grammar_notes?: string;
  mistake_count?: number;
  consecutive_correct?: number;
  needs_review?: boolean;
}

interface WeakSpotRecoveryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onMasteredWord?: (cardId: string) => void;
  onRefreshNeeded?: () => void;
  onAllWeakSpotsCleared?: () => void;
}

export default function WeakSpotRecoveryModal({
  isOpen,
  onClose,
  onMasteredWord,
  onRefreshNeeded,
  onAllWeakSpotsCleared,
}: WeakSpotRecoveryModalProps) {
  const { t } = useLanguage();
  const { theme } = useAppTheme();
  const isDark = theme === "dark";
  const isOcean = theme === "ocean";
  const [cards, setCards] = useState<WeakSpotCard[]>([]);
  const [loading, setLoading] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [clearedCount, setClearedCount] = useState(0);
  const [sessionFinished, setSessionFinished] = useState(false);
  const [allClearedCelebration, setAllClearedCelebration] = useState(false);

  // 1. Ortak Zayıf Nokta & İntikam Arenası havuzunu senkronize çek
  useEffect(() => {
    if (!isOpen) return;

    const fetchWeakSpots = async () => {
      setLoading(true);
      setSessionFinished(false);
      setAllClearedCelebration(false);
      setCurrentIndex(0);
      setIsFlipped(false);
      setClearedCount(0);
      try {
        const synced = await syncUnifiedWeakSpots();
        setCards(synced as WeakSpotCard[]);
      } catch (err) {
        console.error("Ortak zayıf noktalar çekilemedi:", err);
        setCards(getArenaMistakes() as WeakSpotCard[]);
      } finally {
        setLoading(false);
      }
    };

    fetchWeakSpots();
  }, [isOpen]);

  // 2. Klavye kısayolları
  useEffect(() => {
    if (!isOpen || sessionFinished || cards.length === 0) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.code === "Space" || e.key === " " || e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        setIsFlipped((prev) => !prev);
      } else if (isFlipped) {
        if (e.key === "1" || e.key === "ArrowLeft") {
          e.preventDefault();
          handleAnswer(false);
        } else if (e.key === "2" || e.key === "ArrowRight") {
          e.preventDefault();
          handleAnswer(true);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isFlipped, currentIndex, cards.length, sessionFinished]);

  // 3. TTS Telaffuz
  const speakText = (text: string, langCode: string = "en", e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = langCode === "tr" ? "tr-TR" : "en-US";
    window.speechSynthesis.speak(utterance);
  };

  // 4. İkili Cevaplama (Biliyorum / Bilemedim) — İntikam Arenası & Backend Çift Yönlü Senkron
  const handleAnswer = async (isCorrect: boolean) => {
    const currentCard = cards[currentIndex];
    if (!currentCard) return;

    const backendTarget =
      currentCard.id && !String(currentCard.id).startsWith("mistake_")
        ? currentCard.id
        : currentCard.word;

    if (isCorrect) {
      // İntikam Arenası yerel listesinden (vocaship_arena_mistakes) anında sil
      removeArenaMistake(currentCard.word, {
        syncBackend: false,
        cardId: backendTarget,
      });
    }

    try {
      const res = await fetch(
        `${API_BASE}/api/v1/cards/${encodeURIComponent(backendTarget)}/review-result`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            is_correct: isCorrect,
            force_clear: isCorrect,
          }),
        }
      );

      if (res.ok) {
        const updateData = await res.json();
        if (isCorrect || !updateData.needs_review) {
          setClearedCount((prev) => prev + 1);
          if (onMasteredWord) onMasteredWord(currentCard.id);
        }
      } else if (isCorrect) {
        setClearedCount((prev) => prev + 1);
      }
    } catch (e) {
      console.error(e);
      if (isCorrect) setClearedCount((prev) => prev + 1);
    }

    // Sıradaki karta geç
    if (currentIndex + 1 < cards.length) {
      setIsFlipped(false);
      setTimeout(() => setCurrentIndex((p) => p + 1), 120);
    } else {
      setSessionFinished(true);
      try {
        const remainingList = await syncUnifiedWeakSpots();
        if (remainingList.length === 0) {
          setAllClearedCelebration(true);
          if (onAllWeakSpotsCleared) {
            onAllWeakSpotsCleared();
          }
        }
      } catch (err) {
        console.error("Zayıf nokta kontrol hatası:", err);
      }

      if (onRefreshNeeded) onRefreshNeeded();
      try {
        confetti({
          particleCount: 120,
          spread: 80,
          origin: { y: 0.6 },
        });
      } catch {}
    }
  };

  if (!isOpen) return null;

  const currentCard = cards[currentIndex];

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 backdrop-blur-md animate-in fade-in duration-200 ${
        isDark ? "bg-slate-950/85" : isOcean ? "bg-[#0B1F38]/55" : "bg-slate-900/50"
      }`}
    >
      <div
        role="dialog"
        aria-modal="true"
        {...(isDark ? { "data-theme-preserve": "dark" } : {})}
        className={`relative w-full max-w-xl rounded-3xl p-6 sm:p-8 shadow-2xl flex flex-col justify-between overflow-hidden ${
          isDark
            ? "bg-[#0F172A] border border-slate-700/80 text-slate-100 shadow-black/60"
            : isOcean
            ? "bg-[#E5F0FB] border border-[#8FB2D8] text-[#0B1F38] shadow-[#0F2744]/25"
            : "bg-[#F8FAFC] border border-slate-300 text-slate-900 shadow-slate-900/20"
        }`}
      >
        {/* Arka plan ışıltısı (yalnızca koyu modda) */}
        {isDark && (
          <>
            <div className="absolute -top-20 -right-20 w-60 h-60 bg-rose-600/12 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute -bottom-20 -left-20 w-60 h-60 bg-indigo-600/12 rounded-full blur-3xl pointer-events-none" />
          </>
        )}

        {/* Üst Bar: Başlık ve Kapat Butonu */}
        <header
          className={`flex items-center justify-between pb-4 border-b relative z-10 ${
            isDark ? "border-slate-800" : isOcean ? "border-[#94B6DA]" : "border-slate-200"
          }`}
        >
          <div className="flex items-center space-x-3">
            <div
              className={`w-10 h-10 rounded-2xl flex items-center justify-center border shadow-inner ${
                isDark
                  ? "bg-rose-500/20 text-rose-400 border-rose-500/40"
                  : isOcean
                  ? "bg-rose-100 text-rose-600 border-rose-300"
                  : "bg-rose-100 text-rose-600 border-rose-200"
              }`}
            >
              <Target className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <h2
                className={`text-base sm:text-lg font-black flex items-center gap-2 ${
                  isDark ? "text-white" : isOcean ? "text-[#0B1F38]" : "text-slate-900"
                }`}
              >
                {t("weak_spot_modal_title", "🎯 Zayıf Nokta Telafi Seansı")}
              </h2>
              <p
                className={`text-[11px] sm:text-xs ${
                  isDark ? "text-slate-400" : isOcean ? "text-[#1E3A5F]" : "text-slate-600"
                }`}
              >
                {cards.length > 0 && !sessionFinished
                  ? `${t("card_count_indicator", "Kart {cur} / {total}", { cur: currentIndex + 1, total: cards.length })} • ${t("weak_spot_auto_melt", "2 kez bilinenler otomatik eritilir")}`
                  : t("weak_spots_modal_desc", "Daha önce karıştırdığın kelimeler")}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (onRefreshNeeded) onRefreshNeeded();
              onClose();
            }}
            aria-label={t("lib_close", "Kapat")}
            className={`p-2 rounded-xl border transition cursor-pointer ${
              isDark
                ? "bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700"
                : isOcean
                ? "bg-[#DCE9F7] hover:bg-[#CFE2F5] text-[#0B1F38] border-[#8FB2D8]"
                : "bg-slate-200 hover:bg-slate-300 text-slate-700 border-slate-300"
            }`}
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        {/* İçerik Alanı */}
        <section className="py-6 relative z-10">
          {loading ? (
            <div className="py-16 text-center flex flex-col items-center justify-center space-y-3">
              <RotateCw className={`w-8 h-8 animate-spin ${isDark ? "text-rose-400" : "text-rose-600"}`} />
              <p
                className={`text-xs ${
                  isDark ? "text-slate-400" : isOcean ? "text-[#1E3A5F]" : "text-slate-600"
                }`}
              >
                {t("scanning_weak_spots", "Zayıf noktaların taranıyor...")}
              </p>
            </div>
          ) : sessionFinished || cards.length === 0 ? (
            /* SEANS BİTİŞ EKRANI */
            <div className="py-8 text-center flex flex-col items-center animate-in zoom-in-95 duration-200">
              <div
                className={`w-16 h-16 rounded-3xl border flex items-center justify-center mb-4 shadow-lg ${
                  isDark
                    ? "bg-emerald-500/20 text-emerald-400 border-emerald-500/40 shadow-emerald-500/20"
                    : "bg-emerald-100 text-emerald-600 border-emerald-300 shadow-emerald-500/15"
                }`}
              >
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h3
                className={`text-xl sm:text-2xl font-black mb-2 ${
                  isDark ? "text-white" : isOcean ? "text-[#0B1F38]" : "text-slate-900"
                }`}
              >
                {t("weak_spots_cleared", "Tebrikler! Seans Tamamlandı! 🎉")}
              </h3>

              {allClearedCelebration && (
                <div
                  className={`my-3 px-4 py-2.5 rounded-2xl border-2 font-extrabold text-xs sm:text-sm flex items-center gap-2 shadow-lg animate-bounce ${
                    isDark
                      ? "bg-gradient-to-r from-emerald-500/20 via-teal-500/20 to-emerald-500/20 border-emerald-500/50 text-emerald-300 shadow-emerald-500/25"
                      : "bg-emerald-100 border-emerald-400 text-emerald-900 shadow-emerald-500/15"
                  }`}
                >
                  <span>{t("all_weak_spots_cleared", "🎉 Tüm zayıf noktalarını temizledin!")}</span>
                </div>
              )}

              <p
                className={`text-xs sm:text-sm max-w-sm mb-6 leading-relaxed ${
                  isDark ? "text-slate-300" : isOcean ? "text-[#1E3A5F]" : "text-slate-600"
                }`}
              >
                {allClearedCelebration
                  ? t("weak_spots_sealed", "Tüm zayıf noktalarını başarıyla temizleyip hafızana mühürledin! Harika bir çalışma.")
                  : clearedCount > 0
                  ? t("session_cleared_count", "Bu seansta {count} zayıf nokta başarıyla temizlendi!", { count: clearedCount })
                  : t("weak_spots_empty", "Şu anda hiç zayıf noktan yok! Harika gidiyorsun.")}
              </p>
              <button
                type="button"
                data-theme-preserve="dark"
                onClick={() => {
                  if (onRefreshNeeded) onRefreshNeeded();
                  onClose();
                }}
                className="px-6 py-3 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs sm:text-sm transition shadow-lg shadow-emerald-600/30 cursor-pointer"
              >
                {t("btn_back_to_library", "Kütüphaneme Dön")}
              </button>
            </div>
          ) : (
            /* AKTİF FLASHCARD */
            <div className="space-y-4">
              {/* İlerleme Çubuğu */}
              <div
                className={`w-full h-1.5 rounded-full overflow-hidden ${
                  isDark ? "bg-slate-800" : isOcean ? "bg-[#C6DCF2]" : "bg-slate-200"
                }`}
              >
                <div
                  className="h-full bg-gradient-to-r from-rose-500 via-amber-500 to-emerald-400 transition-all duration-300"
                  style={{ width: `${Math.round(((currentIndex + 1) / cards.length) * 100)}%` }}
                />
              </div>

              {/* Tıklanabilir 3D Çift Yüzlü Kart - CSS 3D Flip Hiyerarşisi & Güvenli Veri Bağlaması */}
              {(() => {
                const cardWord = currentCard?.word || (currentCard as any)?.front || "";
                const cardPhonetic = currentCard?.phonetic || "";
                const cardMeaning =
                  (currentCard as any)?.meaning ||
                  (currentCard as any)?.translation ||
                  (currentCard as any)?.definition ||
                  (currentCard as any)?.back ||
                  currentCard?.meanings?.[0]?.translation ||
                  currentCard?.meanings?.[0]?.definition ||
                  (currentCard as any)?.turkish_meaning ||
                  "Tanım bulunamadı";

                const cardExEn =
                  currentCard?.example_sentences?.[0]?.target ||
                  currentCard?.example_sentences?.[0]?.en ||
                  (currentCard as any)?.example_sentence ||
                  (currentCard as any)?.example ||
                  (currentCard as any)?.context_sentence ||
                  "";

                const cardExTr =
                  currentCard?.example_sentences?.[0]?.native ||
                  currentCard?.example_sentences?.[0]?.tr ||
                  (currentCard?.example_sentences?.[0] as any)?.source ||
                  (currentCard as any)?.example_sentence_tr ||
                  (currentCard as any)?.example_translation ||
                  "";

                return (
                  <div
                    data-theme-preserve="dark"
                    onClick={() => setIsFlipped(!isFlipped)}
                    className="w-full min-h-[260px] sm:min-h-[300px] cursor-pointer select-none [perspective:1000px] group"
                    style={{ perspective: "1000px" }}
                  >
                    <div
                      className="relative w-full h-full min-h-[260px] sm:min-h-[300px] rounded-3xl shadow-xl transition-transform"
                      style={{
                        transformStyle: "preserve-3d",
                        transition: "transform 0.6s cubic-bezier(0.4, 0, 0.2, 1)",
                        transform: isFlipped ? "rotateY(180deg)" : "rotateY(0deg)",
                      }}
                    >
                      {/* ÖN YÜZ (card-front) */}
                      <div
                        data-theme-preserve="dark"
                        className={`absolute inset-0 w-full h-full bg-[#090D16] bg-gradient-to-b from-[#090D16] via-slate-950 to-[#090D16] border-2 border-rose-500/35 hover:border-rose-400/65 rounded-3xl p-6 sm:p-8 flex flex-col justify-between shadow-xl transition-colors ${
                          isFlipped ? "pointer-events-none z-0 opacity-0" : "z-10 opacity-100"
                        }`}
                        style={{
                          position: "absolute",
                          width: "100%",
                          height: "100%",
                          backfaceVisibility: "hidden",
                          WebkitBackfaceVisibility: "hidden",
                        }}
                      >
                        <div className="flex items-center justify-between text-xs text-slate-300">
                          <span className="uppercase tracking-wider font-bold text-rose-400 flex items-center gap-1.5">
                            <Flame className="w-3.5 h-3.5" />
                            {t("label_target_word", "HEDEF KELİME")}
                          </span>
                          <span className="text-[11px] bg-slate-800 border border-slate-700 px-2.5 py-1 rounded-lg text-slate-200 font-medium">
                            {t("click_to_flip", "Çevirmek için tıkla / Boşluk")}
                          </span>
                        </div>

                        <div className="text-center py-6 flex flex-col items-center justify-center my-auto">
                          <div className="flex items-center justify-center space-x-3 mb-2">
                            <h3 className="text-3xl sm:text-4xl !text-white text-white font-extrabold tracking-tight">
                              {cardWord}
                            </h3>
                            <button
                              type="button"
                              onClick={(e) => speakText(cardWord, "en", e)}
                              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white transition shadow-sm cursor-pointer"
                              title={t("listen", "Seslendir")}
                            >
                              <Volume2 className="w-4 h-4" />
                            </button>
                          </div>
                          {cardPhonetic && (
                            <span className="text-xs sm:text-sm font-mono text-rose-300 font-medium">
                              {cardPhonetic}
                            </span>
                          )}
                        </div>

                        <div className="text-center text-[11px] text-slate-300">
                          {t("flip_to_see_answer", "Cevabı görmek için kartı çevir")}
                        </div>
                      </div>

                      {/* ARKA YÜZ (card-back with transform: rotateY(180deg)) */}
                      <div
                        data-theme-preserve="dark"
                        className={`absolute inset-0 w-full h-full bg-[#090D16] bg-gradient-to-b from-[#090D16] via-slate-950 to-[#090D16] border-2 border-emerald-500/45 rounded-3xl p-6 sm:p-8 flex flex-col justify-between shadow-xl transition-colors ${
                          isFlipped ? "z-20 opacity-100 ring-1 ring-emerald-500/30" : "pointer-events-none z-0 opacity-0"
                        }`}
                        style={{
                          position: "absolute",
                          width: "100%",
                          height: "100%",
                          backfaceVisibility: "hidden",
                          WebkitBackfaceVisibility: "hidden",
                          transform: "rotateY(180deg)",
                        }}
                      >
                        <div className="flex items-center justify-between text-xs text-slate-300">
                          <span className="uppercase tracking-wider font-bold text-emerald-400 flex items-center gap-1.5">
                            <Flame className="w-3.5 h-3.5" />
                            {t("ws_def_meaning_hdr", "TANIM & ANLAM")}
                          </span>
                          <span className="text-[11px] bg-slate-800 border border-slate-700 px-2.5 py-1 rounded-lg text-slate-200 font-medium">
                            {t("ws_flip_front", "Ön Yüze Dön")}
                          </span>
                        </div>

                        <div className="text-center py-4 flex flex-col items-center justify-center my-auto w-full">
                          <div className="space-y-3 max-w-md w-full">
                            <div className="flex items-center justify-center space-x-3">
                              <h3 className="text-2xl sm:text-3xl font-extrabold text-emerald-400 break-words">
                                {cardMeaning}
                              </h3>
                              <button
                                type="button"
                                onClick={(e) => speakText(cardMeaning, "tr", e)}
                                className="p-2 rounded-xl bg-slate-800 hover:bg-emerald-600 border border-slate-600 text-white transition cursor-pointer"
                                title={t("listen", "Seslendir")}
                              >
                                <Volume2 className="w-4 h-4" />
                              </button>
                            </div>

                            {cardExEn && (
                              <div className="pt-2 text-left bg-slate-900/90 p-3 rounded-2xl border border-slate-700">
                                <p className="text-xs text-slate-100 italic mb-0.5">
                                  &quot;{cardExEn}&quot;
                                </p>
                                {cardExTr && (
                                  <p className="text-[11px] text-slate-300">
                                    {cardExTr}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="text-center text-[11px] text-slate-300">
                          {t("evaluate_word", "Kelimeni değerlendir ↓")}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Butonlar */}
              {isFlipped ? (
                <div className="grid grid-cols-2 gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => handleAnswer(false)}
                    className={`flex items-center justify-center space-x-2 py-3.5 px-4 rounded-2xl border-2 font-bold text-xs sm:text-sm transition active:scale-95 shadow-md cursor-pointer ${
                      isDark
                        ? "bg-rose-600/20 hover:bg-rose-600/30 border-rose-500/50 text-rose-200"
                        : "bg-rose-100 hover:bg-rose-200 border-rose-400 text-rose-900"
                    }`}
                  >
                    <X className={`w-4 h-4 ${isDark ? "text-rose-400" : "text-rose-700"}`} />
                    <span>{t("btn_dont_know", "Bilemedim / Hatırlayamadım (✗)")}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleAnswer(true)}
                    className={`flex items-center justify-center space-x-2 py-3.5 px-4 rounded-2xl border-2 font-bold text-xs sm:text-sm transition active:scale-95 shadow-md cursor-pointer ${
                      isDark
                        ? "bg-emerald-600/20 hover:bg-emerald-600/30 border-emerald-500/50 text-emerald-200"
                        : "bg-emerald-100 hover:bg-emerald-200 border-emerald-400 text-emerald-900"
                    }`}
                  >
                    <Check className={`w-4 h-4 ${isDark ? "text-emerald-400" : "text-emerald-700"}`} />
                    <span>{t("btn_i_know", "Biliyorum / Doğru (✓)")}</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  data-theme-preserve="dark"
                  onClick={() => setIsFlipped(true)}
                  className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-rose-600 via-rose-500 to-orange-500 hover:from-rose-500 hover:to-orange-400 !text-white text-white font-bold text-xs sm:text-sm transition shadow-lg shadow-rose-600/30 active:scale-95 cursor-pointer"
                >
                  {t("btn_show_answer_space", "Cevabı Göster (Boşluk)")}
                </button>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
