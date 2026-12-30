"use client";

import React, { useState } from "react";
import {
  Volume2,
  PlusCircle,
  Check,
  Eye,
  EyeOff,
  Sparkles,
  BookOpen,
  Loader2,
  Layers,
} from "lucide-react";
import { useTranslation } from "../../context/LanguageContext";
import { API_BASE } from "../../config";
import { playNeuralTTS } from "../../utils/tts";
import PronunciationCoach from "../PronunciationCoach";
import AddWordToDeckModal, { WordToDeckPayload } from "./AddWordToDeckModal";

export interface TargetVocabularyItem {
  word: string;
  phonetic?: string;
  meaning?: string;
  turkish_meaning?: string;
  meanings?: Record<string, string>;
  translations?: Record<string, string>;
  definition?: string;
  context_sentence?: string;
  example?: string;
}

const TURKISH_CHARS_RE = /[ğüşöçıİĞÜŞÖÇ]/;
const MEANING_CACHE = new Map<string, string>();
const MEANING_INFLIGHT = new Map<string, Promise<string>>();

function isValidTrMeaning(raw: string | undefined | null, word: string): boolean {
  const rawTr = String(raw || "").trim();
  if (rawTr.length === 0) return false;
  const lower = rawTr.toLowerCase();
  const cleanWord = String(word || "").trim().toLowerCase();
  return (
    !lower.includes("detay görmek için") &&
    !lower.includes("detayları incelemek için") &&
    !lower.includes("click to view") &&
    !lower.includes("metinden seçilen hedef kelime") &&
    !lower.includes("tekrar bekleyen kart") &&
    !lower.includes("konuşma bağlamından çıkarılan kelime") &&
    !lower.includes("mymemory warning") &&
    lower !== cleanWord
  );
}

async function fetchLocalizedMeaning(word: string, targetUiLang: string): Promise<string> {
  const cleanW = word.trim();
  const lang = targetUiLang.trim().toLowerCase();
  if (!cleanW || !lang) return "";

  const cacheKey = `${lang}:${cleanW.toLowerCase()}`;
  const cached = MEANING_CACHE.get(cacheKey);
  if (cached) return cached;

  const existing = MEANING_INFLIGHT.get(cacheKey);
  if (existing) return existing;

  const isValidCandidate = (str: string): boolean => {
    const trimmed = str.trim();
    if (!trimmed) return false;
    if (trimmed.toLowerCase() === cleanW.toLowerCase()) return false;
    if (lang === "tr") return isValidTrMeaning(trimmed, cleanW);
    return !TURKISH_CHARS_RE.test(trimmed);
  };

  const task = (async () => {
    let resolved = "";

    // 1. Primary: Backend /api/v1/ai/enrich
    try {
      const cleanBase = (API_BASE || "").replace(/\/+$/, "");
      const enrichUrl = cleanBase.endsWith("/api/v1")
        ? `${cleanBase}/ai/enrich`
        : `${cleanBase}/api/v1/ai/enrich`;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 7000);
      try {
        const res = await fetch(enrichUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            word: cleanW,
            target_lang: "en",
            native_lang: lang,
          }),
          signal: controller.signal,
        });
        if (res.ok) {
          const json = await res.json().catch(() => ({}));
          const returnedWord = String(json?.word || "").trim().toLowerCase();
          if (returnedWord && returnedWord !== cleanW.toLowerCase()) {
            // Reject mismatched word responses (e.g. president -> precedent)
          } else {
            const firstMeaning = Array.isArray(json?.meanings) ? json.meanings[0] : null;
            const candidate =
              json?.translation ||
              json?.meaning ||
              (typeof firstMeaning === "string"
                ? firstMeaning
                : firstMeaning?.translation || (lang === "en" ? firstMeaning?.definition : "")) ||
              "";
            const str = String(candidate || "").trim();
            if (isValidCandidate(str)) {
              resolved = str;
            }
          }
        }
      } finally {
        clearTimeout(timeoutId);
      }
    } catch {}

    // 2. Free Fallback: DictionaryAPI (for EN) or MyMemory (for TR/DE/ES/FR/IT/RU)
    if (!resolved) {
      if (lang === "en") {
        try {
          const dictRes = await fetch(
            `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(cleanW)}`
          );
          if (dictRes.ok) {
            const arr = await dictRes.json().catch(() => []);
            const exactEntry = Array.isArray(arr)
              ? arr.find(
                  (e: any) =>
                    String(e?.word || "").trim().toLowerCase() === cleanW.toLowerCase()
                )
              : null;
            const def = exactEntry?.meanings?.[0]?.definitions?.[0]?.definition;
            if (typeof def === "string" && def.trim()) {
              resolved = def.trim();
            }
          }
        } catch {}
      } else {
        try {
          const mmRes = await fetch(
            `https://api.mymemory.translated.net/get?q=${encodeURIComponent(cleanW)}&langpair=en|${encodeURIComponent(lang)}`
          );
          if (mmRes.ok) {
            const mmJson = await mmRes.json().catch(() => ({}));
            const translated = String(mmJson?.responseData?.translatedText || "").trim();
            if (
              translated &&
              !translated.toLowerCase().includes("mymemory warning") &&
              isValidCandidate(translated)
            ) {
              resolved = translated;
            }
          }
        } catch {}
      }
    }

    if (resolved) {
      MEANING_CACHE.set(cacheKey, resolved);
    }
    return resolved;
  })().finally(() => {
    MEANING_INFLIGHT.delete(cacheKey);
  });

  MEANING_INFLIGHT.set(cacheKey, task);
  return task;
}

interface TargetVocabularyFlashcardsProps {
  vocabulary: TargetVocabularyItem[];
  decks?: Array<{ id: string; title: string }>;
  selectedDeckId?: string;
  onCardSaved?: (word: string) => void;
  className?: string;
}

interface SingleFlashcardProps {
  item: TargetVocabularyItem;
  forceRevealed?: boolean | null;
  isSaved?: boolean;
  onOpenAddModal: (payload: WordToDeckPayload) => void;
}

function SingleFlashcard({
  item,
  forceRevealed = null,
  isSaved = false,
  onOpenAddModal,
}: SingleFlashcardProps) {
  const { t, currentLang } = useTranslation();
  const [isRevealed, setIsRevealed] = useState<boolean>(false);
  const [translatedMeaning, setTranslatedMeaning] = useState<string>("");
  const [isTranslating, setIsTranslating] = useState<boolean>(false);

  // Parent "Reveal All / Hide All" override
  const displayedRevealed = forceRevealed !== null ? forceRevealed : isRevealed;

  const isTurkishUi = currentLang === "tr";
  const cacheKey = `${currentLang}:${item.word.toLowerCase().trim()}`;

  const rawTr = (item.turkish_meaning || item.meaning || "").trim();
  const hasValidTrMeaning = isValidTrMeaning(rawTr, item.word);

  const preloadedLocalized = isTurkishUi
    ? hasValidTrMeaning
      ? rawTr
      : MEANING_CACHE.get(cacheKey) || ""
    : (item.meanings && item.meanings[currentLang]) ||
      (item.translations && item.translations[currentLang]) ||
      MEANING_CACHE.get(cacheKey) ||
      (currentLang === "en" && item.definition ? item.definition : "") ||
      "";

  const meaningText = isTurkishUi
    ? preloadedLocalized || translatedMeaning || ""
    : preloadedLocalized ||
      translatedMeaning ||
      (!TURKISH_CHARS_RE.test(String(item.meaning || "")) ? String(item.meaning || "") : "");
  const exampleSentence = item.context_sentence || item.example || "";

  React.useEffect(() => {
    if (!displayedRevealed) return;
    if (preloadedLocalized || translatedMeaning) return;

    let cancelled = false;
    setIsTranslating(true);
    fetchLocalizedMeaning(item.word, currentLang)
      .then((res) => {
        if (!cancelled && res) {
          setTranslatedMeaning(res);
        }
      })
      .finally(() => {
        if (!cancelled) setIsTranslating(false);
      });

    return () => {
      cancelled = true;
    };
  }, [displayedRevealed, preloadedLocalized, translatedMeaning, item.word, currentLang]);

  // Dil değiştiğinde önceki dilin state'ini sıfırla
  React.useEffect(() => {
    setTranslatedMeaning("");
  }, [currentLang, item.word]);

  // Seçilen arayüz diline göre renkli anlam metni
  const getLanguageColorClass = () => {
    switch (currentLang) {
      case "en":
        return "text-sky-300 bg-sky-500/15 border-sky-500/30";
      case "de":
        return "text-amber-300 bg-amber-500/15 border-amber-500/30";
      case "es":
        return "text-rose-300 bg-rose-500/15 border-rose-500/30";
      case "fr":
        return "text-violet-300 bg-violet-500/15 border-violet-500/30";
      case "it":
        return "text-teal-300 bg-teal-500/15 border-teal-500/30";
      case "ru":
        return "text-cyan-300 bg-cyan-500/15 border-cyan-500/30";
      case "tr":
      default:
        return "text-emerald-300 bg-emerald-500/15 border-emerald-500/30";
    }
  };

  // 1. Telaffuz Çalma (Edge-TTS Nöral Ses) - Kartın açılmasını engeller (e.stopPropagation)
  const handleSpeak = (e: React.MouseEvent) => {
    e.stopPropagation();
    playNeuralTTS(item.word, { rate: 0.95 });
  };

  // 2. Klasör & Deste Seçim Modalını Aç
  const handleAddToDeck = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isSaved) return;
    onOpenAddModal({
      word: item.word,
      phonetic: item.phonetic,
      translation: meaningText,
      exampleSentence,
    });
  };

  const toggleReveal = () => {
    setIsRevealed((prev) => !prev);
  };

  return (
    <div
      onClick={toggleReveal}
      className={`group relative rounded-2xl p-4 sm:p-5 border transition-all duration-200 cursor-pointer flex flex-col justify-between shadow-lg select-none ${
        displayedRevealed
          ? "bg-slate-900/95 border-emerald-500/40 hover:border-emerald-500/60 shadow-emerald-500/5 ring-1 ring-emerald-500/20"
          : "bg-slate-900/80 border-slate-800 hover:border-indigo-500/50 hover:bg-slate-900/95 hover:-translate-y-0.5"
      }`}
    >
      {/* Üst Kısım: Düzenli 2 Satırlı Yapı (Uzun kelimeler asla kesilmez) */}
      <div className="flex flex-col gap-2 mb-3">
        {/* Satır 1: Kelime & Ses İkonu (Tam genişlik, kırpma yok) */}
        <div className="flex items-start gap-1.5 min-w-0">
          <h4 className="text-base sm:text-[17px] font-bold text-white group-hover:text-indigo-200 transition tracking-wide break-words leading-snug min-w-0 flex-1">
            {item.word}
          </h4>

          <button
            type="button"
            onClick={handleSpeak}
            title={t("listen_pronunciation", "Telaffuzu Dinle")}
            className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-300 hover:bg-indigo-600/20 transition cursor-pointer active:scale-95 shrink-0"
          >
            <Volume2 className="w-4 h-4" />
          </button>
        </div>

        {/* Satır 2: Fonetik Rozeti + Kompakt Desteye Ekle Butonu */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {item.phonetic ? (
            <span className="w-fit text-xs text-indigo-300 font-mono bg-indigo-500/15 px-2.5 py-0.5 rounded-md border border-indigo-500/25">
              {item.phonetic}
            </span>
          ) : (
            <span />
          )}

          <button
            type="button"
            onClick={handleAddToDeck}
            disabled={isSaved}
            className={`px-2.5 py-1 rounded-xl text-[11px] font-bold flex items-center gap-1 transition shrink-0 whitespace-nowrap cursor-pointer active:scale-95 ${
              isSaved
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 cursor-default"
                : "bg-slate-800/90 hover:bg-indigo-600 text-slate-200 hover:text-white border border-slate-700 hover:border-indigo-500/50 shadow-sm"
            }`}
            title={isSaved ? t("added_to_deck_badge", "Desteye Eklendi") : t("add_to_deck", "+ Desteme Ekle")}
          >
            {isSaved ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>{t("added_short_badge", "Eklendi")}</span>
              </>
            ) : (
              <>
                <PlusCircle className="w-3.5 h-3.5 text-indigo-400 group-hover:text-white shrink-0" />
                <span>{t("add_to_deck", "+ Desteme Ekle").replace(/^\+\s*/, "")}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Alt Kısım: Gizli / Açılır Anlam & Örnek Cümle */}
      <div className="pt-2 border-t border-slate-800/80">
        {!displayedRevealed ? (
          /* GİZLİ CEVAP / ANLAMI GÖR BUTONU */
          <div className="w-full py-2.5 px-3 rounded-xl bg-slate-950/70 hover:bg-indigo-950/40 border border-indigo-500/25 hover:border-indigo-500/50 text-indigo-300 hover:text-indigo-200 text-xs font-semibold flex items-center justify-center gap-2 transition duration-200 shadow-inner group/btn">
            <Eye className="w-3.5 h-3.5 text-indigo-400 group-hover/btn:scale-110 transition shrink-0" />
            <span>{t("reveal_meaning", "Anlamı Gör").replace(/^\[\s*|\s*\]$/g, "").replace(/^👁️\s*/, "")}</span>
          </div>
        ) : (
          /* AÇILMIŞ CEVAP: Renkli Anlam Metni & Örnek Cümle */
          <div className="space-y-2 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-start justify-between gap-2">
              <span className={`text-xs sm:text-sm font-bold border px-2.5 py-1 rounded-lg flex items-center gap-1.5 ${getLanguageColorClass()}`}>
                {isTranslating && !meaningText ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    <span>{t("loading", "Yükleniyor...")}</span>
                  </>
                ) : (
                  <span>{meaningText || t("no_meaning", "Anlamı bulunamadı")}</span>
                )}
              </span>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsRevealed(false);
                }}
                className="text-[11px] text-slate-500 hover:text-slate-300 flex items-center gap-1 transition px-1.5 py-0.5 rounded hover:bg-slate-800 whitespace-nowrap shrink-0"
                title={t("hide_meaning", "Anlamı Gizle")}
              >
                <EyeOff className="w-3 h-3 shrink-0" />
                <span>{t("hide_meaning", "Gizle")}</span>
              </button>
            </div>

            {exampleSentence && (
              <div className="pt-2 border-t border-slate-800/60 space-y-2">
                <p className="text-[11px] sm:text-xs text-slate-400 italic line-clamp-2 leading-relaxed">
                  &ldquo;{exampleSentence}&rdquo;
                </p>
                <div onClick={(e) => e.stopPropagation()}>
                  <PronunciationCoach targetSentence={exampleSentence} compact className="w-full" />
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function TargetVocabularyFlashcards({
  vocabulary,
  selectedDeckId,
  onCardSaved,
  className = "",
}: TargetVocabularyFlashcardsProps) {
  const { t } = useTranslation();
  const [globalReveal, setGlobalReveal] = useState<boolean | null>(null);
  const [savedWordsSet, setSavedWordsSet] = useState<Set<string>>(() => new Set());
  const [activeModalWord, setActiveModalWord] = useState<WordToDeckPayload | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  if (!vocabulary || vocabulary.length === 0) return null;

  const handleToggleAll = () => {
    setGlobalReveal((prev) => (prev === true ? false : true));
  };

  return (
    <div className={`space-y-4 ${className}`}>
      {/* Başlık ve Eylem Barı */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-800">
        <div className="flex items-center space-x-2.5">
          <div className="p-2 rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/25">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
              <span>{t("extracted_target_words", "Çıkartılan Hedef Kelimeler")}</span>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                {vocabulary.length} {t("words_label", "Kelime")}
              </span>
            </h3>
            <p className="text-xs text-slate-400">
              {t(
                "flashcard_interactive_hint",
                "Kartlara tıklayarak anlamları test edin veya destenize kaydedin"
              )}
            </p>
          </div>
        </div>

        {/* Tümünü Aç / Gizle Butonu */}
        <button
          type="button"
          onClick={handleToggleAll}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 text-slate-300 hover:text-white text-xs font-semibold transition cursor-pointer self-start sm:self-auto"
        >
          {globalReveal ? (
            <>
              <EyeOff className="w-3.5 h-3.5 text-slate-400" />
              <span>{t("hide_meaning", "Tümünü Gizle")}</span>
            </>
          ) : (
            <>
              <Eye className="w-3.5 h-3.5 text-indigo-400" />
              <span>{t("reveal_meaning", "Tümünü Göster")}</span>
            </>
          )}
        </button>
      </div>

      {/* Başarı Bildirimi (Toast) */}
      {toastMessage && (
        <div className="px-4 py-2.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center gap-2 animate-in fade-in duration-150">
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Flashcard Kartları Grid Yapısı */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {vocabulary.map((item, idx) => (
          <SingleFlashcard
            key={`${item.word}-${idx}`}
            item={item}
            forceRevealed={globalReveal}
            isSaved={savedWordsSet.has(item.word.toLowerCase().trim())}
            onOpenAddModal={(payload) => setActiveModalWord(payload)}
          />
        ))}
      </div>

      {/* Klasör & Deste Seçim Modalı */}
      <AddWordToDeckModal
        isOpen={Boolean(activeModalWord)}
        wordItem={activeModalWord}
        initialDeckId={selectedDeckId}
        onClose={() => setActiveModalWord(null)}
        onSuccess={(savedWord) => {
          setSavedWordsSet((prev) => new Set(prev).add(savedWord.toLowerCase().trim()));
          setActiveModalWord(null);
          if (onCardSaved) onCardSaved(savedWord);
          setToastMessage(t("read_word_added_toast", "Kelime seçilen desteye eklendi!"));
          setTimeout(() => setToastMessage(null), 3000);
        }}
      />
    </div>
  );
}
