"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  Volume2,
  X,
  Eye,
  RotateCcw,
  Check,
  BookOpen,
  Sparkles,
  Folder,
  Loader2,
} from "lucide-react";
import { API_BASE } from "../../config";
import { useAuth, getAuthToken } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";

const SESSION_SHOWN_KEY = "vocaship_open_word_shown";
const MUTE_DATE_KEY = "vocaship_open_word_muted_date";
const FOLDER_PREF_KEY = "vocaship_open_word_folder_id";

interface RawFlashcard {
  id: string;
  deck_id?: string | null;
  deck_title?: string | null;
  word: string;
  phonetic?: string | null;
  meanings?: unknown;
  example_sentences?: unknown;
  language?: string | null;
  needs_review?: boolean | number | null;
}

interface RawDeck {
  id: string;
  title?: string;
  folder_id?: string | null;
  card_count?: number;
}

interface FolderOption {
  id: string;
  name: string;
  color?: string | null;
  deck_count?: number;
}

interface ParsedCard {
  id: string;
  word: string;
  phonetic: string;
  meaning: string;
  example: string;
  deckTitle: string;
  langCode: string;
}

function getTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isBlockedRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  if (pathname.startsWith("/classroom/board")) return true;
  if (pathname.startsWith("/classroom/live")) return true;
  if (pathname.startsWith("/classroom/host")) return true;
  if (pathname.startsWith("/classroom/duel")) return true;
  if (pathname.startsWith("/speaking")) return true;
  if (pathname.startsWith("/join/")) return true;
  if (pathname.startsWith("/events/") && pathname !== "/events") return true;
  return false;
}

function safeJsonParse(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

function extractMeaning(raw: unknown): string {
  const parsed = safeJsonParse(raw);
  if (!parsed) return "";
  if (typeof parsed === "string") return parsed.trim();
  if (Array.isArray(parsed)) {
    const parts: string[] = [];
    for (const item of parsed) {
      if (typeof item === "string" && item.trim()) {
        parts.push(item.trim());
      } else if (item && typeof item === "object") {
        const obj = item as Record<string, unknown>;
        const text =
          (typeof obj.translation === "string" && obj.translation.trim()) ||
          (typeof obj.definition === "string" && obj.definition.trim()) ||
          (typeof obj.meaning === "string" && obj.meaning.trim()) ||
          (typeof obj.text === "string" && obj.text.trim()) ||
          "";
        if (text) parts.push(text);
      }
      if (parts.length >= 2) break;
    }
    return parts.join(" · ");
  }
  if (typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    return (
      (typeof obj.translation === "string" && obj.translation.trim()) ||
      (typeof obj.definition === "string" && obj.definition.trim()) ||
      (typeof obj.meaning === "string" && obj.meaning.trim()) ||
      ""
    );
  }
  return "";
}

function extractExample(raw: unknown): string {
  const parsed = safeJsonParse(raw);
  if (!parsed) return "";
  if (typeof parsed === "string") return parsed.trim();
  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      if (typeof item === "string" && item.trim()) return item.trim();
      if (item && typeof item === "object") {
        const obj = item as Record<string, unknown>;
        const sentence =
          (typeof obj.sentence === "string" && obj.sentence.trim()) ||
          (typeof obj.example === "string" && obj.example.trim()) ||
          (typeof obj.text === "string" && obj.text.trim()) ||
          (typeof obj.en === "string" && obj.en.trim()) ||
          "";
        if (sentence) return sentence;
      }
    }
  }
  if (typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    return (
      (typeof obj.sentence === "string" && obj.sentence.trim()) ||
      (typeof obj.example === "string" && obj.example.trim()) ||
      (typeof obj.text === "string" && obj.text.trim()) ||
      ""
    );
  }
  return "";
}

function detectSpeechLang(langCode: string): string {
  const clean = (langCode || "").trim().toLowerCase();
  if (clean.startsWith("de")) return "de-DE";
  if (clean.startsWith("es")) return "es-ES";
  if (clean.startsWith("fr")) return "fr-FR";
  if (clean.startsWith("it")) return "it-IT";
  if (clean.startsWith("ru")) return "ru-RU";
  if (clean.startsWith("tr")) return "tr-TR";
  return "en-US";
}

function normalizeCard(
  raw: RawFlashcard,
  deckMap: Record<string, string>,
  fallbackDeckTitle: string
): ParsedCard | null {
  const word = String(raw.word || "").trim();
  if (!word) return null;
  const meaning = extractMeaning(raw.meanings);
  if (!meaning) return null;
  const deckId = raw.deck_id ? String(raw.deck_id).trim() : "";
  const deckTitle =
    (deckId && deckMap[deckId]) ||
    (raw.deck_title && String(raw.deck_title).trim()) ||
    fallbackDeckTitle;

  return {
    id: String(raw.id || word),
    word,
    phonetic: raw.phonetic ? String(raw.phonetic).trim() : "",
    meaning,
    example: extractExample(raw.example_sentences),
    deckTitle,
    langCode: raw.language ? String(raw.language).trim() : "en",
  };
}

function rotateRandomFromTop(list: ParsedCard[]): ParsedCard[] {
  if (list.length <= 1) return list;
  const poolSize = Math.min(list.length, 5);
  const startIdx = Math.floor(Math.random() * poolSize);
  return [...list.slice(startIdx), ...list.slice(0, startIdx)];
}

export default function AppOpenWordModal() {
  const pathname = usePathname();
  const { user, isGuest, isLoading: authLoading } = useAuth();
  const { t } = useLanguage();

  const [isOpen, setIsOpen] = useState(false);
  const [folders, setFolders] = useState<FolderOption[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string>("all");
  const [isLoadingFolder, setIsLoadingFolder] = useState(false);
  const [cards, setCards] = useState<ParsedCard[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isRevealed, setIsRevealed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const hasCheckedRef = useRef(false);
  const fallbackDeckTitleRef = useRef("");
  fallbackDeckTitleRef.current = t("open_word_general_deck", "Kelime Havuzu");

  // Önbelleğe alınan kullanıcı verileri (klasör değişimlerinde hızlı filtreleme)
  const decksRef = useRef<RawDeck[]>([]);
  const deckMapRef = useRef<Record<string, string>>({});
  const dueCardsRef = useRef<RawFlashcard[]>([]);
  const deckCardsCacheRef = useRef<Record<string, RawFlashcard[]>>({});

  const stopSpeech = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    setIsSpeaking(false);
  }, []);

  const closeModal = useCallback(() => {
    stopSpeech();
    setIsOpen(false);
  }, [stopSpeech]);

  const handleMuteToday = useCallback(() => {
    try {
      localStorage.setItem(MUTE_DATE_KEY, getTodayDateKey());
      sessionStorage.setItem(SESSION_SHOWN_KEY, "1");
    } catch {}
    closeModal();
  }, [closeModal]);

  const fetchDeckCardsCached = useCallback(async (deckId: string): Promise<RawFlashcard[]> => {
    const cleanId = String(deckId || "").trim();
    if (!cleanId) return [];
    if (deckCardsCacheRef.current[cleanId]) {
      return deckCardsCacheRef.current[cleanId];
    }
    try {
      const token = getAuthToken();
      const headers: Record<string, string> = {};
      if (token) headers["Authorization"] = `Bearer ${token}`;
      const cRes = await fetch(
        `${API_BASE}/api/v1/decks/${encodeURIComponent(cleanId)}/cards`,
        { headers, cache: "no-store" }
      );
      if (!cRes.ok) return [];
      const cJson = await cRes.json().catch(() => []);
      const list = Array.isArray(cJson) ? cJson : [];
      deckCardsCacheRef.current[cleanId] = list;
      return list;
    } catch {
      return [];
    }
  }, []);

  const loadNormalizedCardsForFolder = useCallback(
    async (folderId: string): Promise<ParsedCard[]> => {
      const decksList = decksRef.current.filter(
        (d) => d?.id && !String(d.id).startsWith("preset_")
      );
      const deckMap = deckMapRef.current;
      const dueCards = dueCardsRef.current;

      const isAll = !folderId || folderId === "all";
      const folderDeckIds = new Set(
        isAll
          ? decksList.map((d) => String(d.id).trim())
          : decksList
              .filter((d) => String(d.folder_id || "").trim() === folderId)
              .map((d) => String(d.id).trim())
      );

      // 1. Önce vadesi gelen (due) kartları filtrele
      let rawCards: RawFlashcard[] = isAll
        ? dueCards
        : dueCards.filter((c) => c.deck_id && folderDeckIds.has(String(c.deck_id).trim()));

      // 2. Seçili klasörde due kart yoksa, o klasördeki destelerden yedek çek
      if (rawCards.length === 0 && folderDeckIds.size > 0) {
        const candidateDecks = decksList
          .filter((d) => folderDeckIds.has(String(d.id).trim()))
          .sort((a, b) => (b.card_count || 0) - (a.card_count || 0))
          .slice(0, 3);

        for (const d of candidateDecks) {
          const deckCards = await fetchDeckCardsCached(String(d.id));
          if (deckCards.length > 0) {
            rawCards = deckCards;
            break;
          }
        }
      }

      return rawCards
        .map((c) => normalizeCard(c, deckMap, fallbackDeckTitleRef.current))
        .filter((c): c is ParsedCard => c !== null);
    },
    [fetchDeckCardsCached]
  );

  const handleFolderChange = useCallback(
    async (nextFolderId: string) => {
      const cleanId = nextFolderId || "all";
      stopSpeech();
      setSelectedFolderId(cleanId);
      setIsRevealed(false);
      setCurrentIndex(0);
      setIsLoadingFolder(true);

      try {
        localStorage.setItem(FOLDER_PREF_KEY, cleanId);
      } catch {}

      try {
        const nextCards = await loadNormalizedCardsForFolder(cleanId);
        setCards(rotateRandomFromTop(nextCards));
      } finally {
        setIsLoadingFolder(false);
      }
    },
    [loadNormalizedCardsForFolder, stopSpeech]
  );

  // Esc tuşu ile kapatma
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeModal();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, closeModal]);

  useEffect(() => {
    return () => stopSpeech();
  }, [stopSpeech]);

  // Uygulama / sekme ilk açıldığında 1 kez tetikle
  useEffect(() => {
    if (authLoading || hasCheckedRef.current) return;
    if (!user?.id || isGuest) return;
    if (typeof window === "undefined") return;

    // Canlı/odak rotalarında açılmasın
    if (isBlockedRoute(pathname)) return;

    // Sekme içinde zaten gösterildiyse veya bugün susturulduysa açılmasın
    try {
      if (sessionStorage.getItem(SESSION_SHOWN_KEY) === "1") {
        hasCheckedRef.current = true;
        return;
      }
      if (localStorage.getItem(MUTE_DATE_KEY) === getTodayDateKey()) {
        hasCheckedRef.current = true;
        return;
      }
    } catch {}

    hasCheckedRef.current = true;
    let cancelled = false;

    const timer = window.setTimeout(async () => {
      if (cancelled) return;
      try {
        const token = getAuthToken();
        const headers: Record<string, string> = {};
        if (token) headers["Authorization"] = `Bearer ${token}`;

        const userIdParam = encodeURIComponent(user.id);
        const [dueRes, decksRes, foldersRes] = await Promise.all([
          fetch(`${API_BASE}/api/v1/study/due-cards?user_id=${userIdParam}&limit=50`, {
            headers,
            cache: "no-store",
          }).catch(() => null),
          fetch(`${API_BASE}/api/v1/decks?user_id=${userIdParam}`, {
            headers,
            cache: "no-store",
          }).catch(() => null),
          fetch(`${API_BASE}/api/v1/folders`, {
            headers,
            cache: "no-store",
          }).catch(() => null),
        ]);

        if (cancelled) return;

        const deckMap: Record<string, string> = {};
        let decksList: RawDeck[] = [];
        if (decksRes && decksRes.ok) {
          const decksJson = await decksRes.json().catch(() => []);
          if (Array.isArray(decksJson)) {
            decksList = decksJson;
            for (const d of decksJson) {
              if (d?.id && d?.title) {
                deckMap[String(d.id).trim()] = String(d.title).trim();
              }
            }
          }
        }

        let folderList: FolderOption[] = [];
        if (foldersRes && foldersRes.ok) {
          const foldersJson = await foldersRes.json().catch(() => []);
          if (Array.isArray(foldersJson)) {
            folderList = foldersJson
              .filter((f: any) => f && f.id && f.name)
              .map((f: any) => ({
                id: String(f.id).trim(),
                name: String(f.name).trim(),
                color: f.color || null,
                deck_count: typeof f.deck_count === "number" ? f.deck_count : 0,
              }));
          }
        }

        let dueList: RawFlashcard[] = [];
        if (dueRes && dueRes.ok) {
          const dueJson = await dueRes.json().catch(() => null);
          if (Array.isArray(dueJson)) {
            dueList = dueJson;
          } else if (dueJson && Array.isArray(dueJson.cards)) {
            dueList = dueJson.cards;
          }
        }

        decksRef.current = decksList;
        deckMapRef.current = deckMap;
        dueCardsRef.current = dueList;
        setFolders(folderList);

        // Kayıtlı klasör tercihini kontrol et; klasör silindiyse otomatik "all" yap
        let savedFolderId = "all";
        try {
          const rawSaved = localStorage.getItem(FOLDER_PREF_KEY);
          if (rawSaved && rawSaved.trim() && rawSaved !== "all") {
            const exists = folderList.some((f) => f.id === rawSaved.trim());
            if (exists) {
              savedFolderId = rawSaved.trim();
            } else {
              localStorage.setItem(FOLDER_PREF_KEY, "all");
            }
          }
        } catch {}

        setSelectedFolderId(savedFolderId);

        const normalizedForFolder = await loadNormalizedCardsForFolder(savedFolderId);

        // Kullanıcının genel olarak hiç kartı var mı kontrol et (yeni boş hesapta modal açılmasın)
        let hasAnyCardInAccount = normalizedForFolder.length > 0;
        if (!hasAnyCardInAccount && savedFolderId !== "all") {
          const allCards = await loadNormalizedCardsForFolder("all");
          hasAnyCardInAccount = allCards.length > 0;
        }

        // Oturum kontrol bayrağını işaretle ki sayfa içi geçişlerde tekrar sorgulanmasın
        try {
          sessionStorage.setItem(SESSION_SHOWN_KEY, "1");
        } catch {}

        if (cancelled || !hasAnyCardInAccount) return;

        setCards(rotateRandomFromTop(normalizedForFolder));
        setCurrentIndex(0);
        setIsRevealed(false);
        setIsOpen(true);
      } catch {
        // Sessiz fallback: uygulama açılışını asla etkileme
      }
    }, 800);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [authLoading, user?.id, isGuest, pathname, loadNormalizedCardsForFolder]);

  const currentCard = cards[currentIndex] || null;

  const handleSpeak = useCallback(() => {
    if (!currentCard || typeof window === "undefined" || !("speechSynthesis" in window)) {
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(currentCard.word);
      utterance.lang = detectSpeechLang(currentCard.langCode);
      utterance.rate = 0.92;
      utterance.onstart = () => setIsSpeaking(true);
      utterance.onend = () => setIsSpeaking(false);
      utterance.onerror = () => setIsSpeaking(false);
      window.speechSynthesis.speak(utterance);
    } catch {
      setIsSpeaking(false);
    }
  }, [currentCard]);

  const sendReviewRating = useCallback(async (cardId: string, rating: number, isCorrect: boolean) => {
    if (!cardId || cardId.startsWith("card_") || cardId.startsWith("mistake_")) return;
    try {
      const token = getAuthToken();
      await fetch(`${API_BASE}/api/v1/study/review`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          card_id: cardId,
          rating,
          is_correct: isCorrect,
        }),
      });
    } catch {
      // Hafif rating isteği başarısız olursa kullanıcı deneyimini bozma
    }
  }, []);

  const handleReviewAgain = useCallback(async () => {
    if (!currentCard || isSubmitting) return;
    setIsSubmitting(true);
    stopSpeech();
    void sendReviewRating(currentCard.id, 2, false);

    if (currentIndex + 1 < cards.length) {
      setIsRevealed(false);
      setCurrentIndex((prev) => prev + 1);
      setIsSubmitting(false);
    } else {
      setIsSubmitting(false);
      closeModal();
    }
  }, [currentCard, isSubmitting, stopSpeech, sendReviewRating, currentIndex, cards.length, closeModal]);

  const handleKnowIt = useCallback(async () => {
    if (!currentCard || isSubmitting) return;
    setIsSubmitting(true);
    stopSpeech();
    void sendReviewRating(currentCard.id, 4, true);
    setIsSubmitting(false);
    closeModal();
  }, [currentCard, isSubmitting, stopSpeech, sendReviewRating, closeModal]);

  if (!isOpen) return null;

  return (
    <div
      data-theme-preserve="dark"
      className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={closeModal}
      role="dialog"
      aria-modal="true"
      aria-label={t("open_word_badge", "Günün Tekrarı")}
    >
      <div
        className="relative w-full max-w-sm rounded-2xl bg-slate-900 border border-slate-700/80 shadow-2xl shadow-black/50 p-5 sm:p-6 text-slate-100 animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sağ Üst Kapat Butonu */}
        <button
          type="button"
          onClick={closeModal}
          aria-label={t("close", "Kapat")}
          title={t("close", "Kapat")}
          className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 border border-transparent hover:border-slate-700 transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Üst Rozet: Günün Tekrarı & Deste Adı */}
        <div className="flex flex-wrap items-center gap-2 pr-8 mb-3">
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-400/30">
            <Sparkles className="w-3 h-3" />
            <span>{t("open_word_badge", "Günün Tekrarı")}</span>
          </span>
          {currentCard?.deckTitle && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-800 text-slate-300 border border-slate-700/80 max-w-[165px] truncate">
              <BookOpen className="w-3 h-3 shrink-0 text-slate-400" />
              <span className="truncate">{currentCard.deckTitle}</span>
            </span>
          )}
        </div>

        {/* Klasör Filtresi */}
        {folders.length > 0 && (
          <div className="flex items-center gap-2 mb-3.5">
            <label
              htmlFor="app-open-word-folder"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 shrink-0"
            >
              <Folder className="w-3.5 h-3.5 text-indigo-400" />
              <span>{t("open_word_folder_label", "Klasör:")}</span>
            </label>
            <select
              id="app-open-word-folder"
              value={selectedFolderId}
              onChange={(e) => void handleFolderChange(e.target.value)}
              className="flex-1 min-w-0 min-h-[36px] text-xs bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-slate-100 focus:outline-none focus:border-indigo-500 cursor-pointer"
            >
              <option value="all">{t("open_word_all_folders", "Tüm Klasörler")}</option>
              {folders.map((folder) => (
                <option key={folder.id} value={folder.id}>
                  {folder.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* İçerik: Yükleniyor / Boş Klasör / Aktif Hatırlama Kartı */}
        {isLoadingFolder ? (
          <div className="w-full rounded-2xl border border-slate-800 bg-slate-950/60 py-14 flex items-center justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
          </div>
        ) : !currentCard ? (
          <div className="w-full rounded-2xl border border-slate-800 bg-slate-950/60 px-4 py-8 text-center space-y-3">
            <Folder className="w-7 h-7 text-slate-500 mx-auto" />
            <p className="text-xs font-medium text-slate-300">
              {t("open_word_empty_folder", "Bu klasörde henüz kart yok.")}
            </p>
            {selectedFolderId !== "all" && (
              <button
                type="button"
                onClick={() => void handleFolderChange("all")}
                className="inline-flex items-center justify-center px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition cursor-pointer"
              >
                {t("open_word_switch_all", "Tüm Klasörleri Göster")}
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Kart Gövdesi: Dokunulabilir Aktif Hatırlama Alanı */}
            <button
              type="button"
              onClick={() => {
                if (!isRevealed) setIsRevealed(true);
              }}
              className={`w-full text-center rounded-2xl border px-4 py-7 transition cursor-pointer ${
                isRevealed
                  ? "bg-slate-800/70 border-indigo-500/40"
                  : "bg-slate-950/60 border-slate-800 hover:border-indigo-500/40 hover:bg-slate-800/50"
              }`}
            >
              <div className="text-3xl font-black tracking-tight text-white break-words">
                {currentCard.word}
              </div>

              {currentCard.phonetic && (
                <div className="mt-1.5 text-sm font-mono text-indigo-300/90">
                  {currentCard.phonetic}
                </div>
              )}

              {/* Anlam Açıldığında */}
              {isRevealed ? (
                <div className="mt-5 pt-4 border-t border-slate-700/80 space-y-2.5 animate-in fade-in slide-in-from-bottom-2 duration-200">
                  <div className="text-lg font-bold text-emerald-300 leading-snug">
                    {currentCard.meaning}
                  </div>
                  {currentCard.example && (
                    <p className="text-xs italic text-slate-300/90 leading-relaxed bg-slate-900/60 rounded-xl px-3 py-2 border border-slate-700/60">
                      “{currentCard.example}”
                    </p>
                  )}
                </div>
              ) : (
                <div className="mt-5 text-[11px] font-medium text-slate-400">
                  {t("open_word_tap_hint", "Anlamı görmek için karta dokun")}
                </div>
              )}
            </button>

            {/* Sesli Okuma Butonu */}
            <div className="mt-3 flex justify-center">
              <button
                type="button"
                onClick={handleSpeak}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
                  isSpeaking
                    ? "bg-indigo-600/25 border-indigo-400/50 text-indigo-200"
                    : "bg-slate-800/80 border-slate-700 text-slate-200 hover:bg-slate-800 hover:text-white"
                }`}
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>{t("open_word_listen", "Dinle")}</span>
              </button>
            </div>

            {/* Alt Aksiyon Butonları */}
            <div className="mt-4">
              {!isRevealed ? (
                <button
                  type="button"
                  onClick={() => setIsRevealed(true)}
                  className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/25 active:scale-[0.98] transition cursor-pointer"
                >
                  <Eye className="w-4 h-4" />
                  <span>{t("open_word_show_meaning", "Anlamı Göster")}</span>
                </button>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={handleReviewAgain}
                    disabled={isSubmitting}
                    className="py-3 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-amber-200 text-sm font-bold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>{t("open_word_review_again", "Tekrar Et")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleKnowIt}
                    disabled={isSubmitting}
                    className="py-3 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-600/25 active:scale-[0.98] transition cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-4 h-4" />
                    <span>{t("open_word_know_it", "Biliyorum")}</span>
                  </button>
                </div>
              )}
            </div>
          </>
        )}

        {/* Alt Susturma Seçeneği */}
        <div className="mt-4 pt-3 border-t border-slate-800/80 flex items-center justify-center">
          <button
            type="button"
            onClick={handleMuteToday}
            className="text-xs text-slate-400 hover:text-slate-200 underline underline-offset-4 decoration-slate-600 hover:decoration-slate-400 transition cursor-pointer"
          >
            {t("open_word_mute_today", "Bugün bir daha gösterme")}
          </button>
        </div>
      </div>
    </div>
  );
}
