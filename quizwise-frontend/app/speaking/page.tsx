"use client";

import React, { useState, useEffect, useRef, useCallback, useMemo, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import {
  Mic,
  Volume2,
  Loader2,
  Maximize2,
  Minimize2,
  History,
  Lightbulb,
  X,
  BookOpen,
  Sparkles,
  Check,
  AlertCircle,
  BookPlus,
  RotateCcw,
  RefreshCw,
  Radio,
  MessageSquareText,
  Headphones,
  ChevronDown,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { usePersona } from "../context/PersonaContext";
import { useProfile } from "../context/ProfileContext";
import { useAppTheme } from "../context/ThemeContext";
import { useLanguage } from "../context/LanguageContext";
import {
  rewardSpeakingSessionComplete,
  rewardSpeakingTargetWord,
} from "../utils/rewardEngine";
import {
  getActiveDeckId,
  getActiveDeckCards,
  subscribeToActiveDeck,
  fetchDecksList,
} from "../utils/activeDeckStore";
import {
  SpeakingTargetWordItem,
  getLevelWordPool,
  pickRandomTargetWords,
  shuffleArray,
} from "../data/speakingLevelWords";
import { saveSpeakingArchiveSession } from "../actions/speakingArchive";
import { API_BASE, resilientFetch } from "../config";
import { getScopedKey } from "../utils/userStorage";
import CheckoutModal from "../components/payments/CheckoutModal";
import {
  NEURAL_VOICES,
  buildNeuralTtsStreamUrl,
  getNeuralVoiceShortName,
  getStoredNeuralVoice,
  setStoredNeuralVoice,
} from "../utils/ttsVoices";

export interface DialogueTurn {
  role: "assistant" | "user";
  message: string;
  timestamp?: string;
}

export interface SessionArchiveTurn {
  speaker: "AI" | "Sen";
  text: string;
  timestamp: string;
}

export interface SpeakingSummaryData {
  session_title: string;
  fluency_score: number;
  coach_feedback: string;
  golden_sentence: {
    original: string;
    improved: string;
    reason_tr: string;
  };
  extracted_words: Array<{
    word: string;
    turkish_meaning: string;
    example_sentence: string;
  }>;
}

interface ActiveStoryContext {
  storyId?: string;
  title: string;
  level: string;
  snippet?: string;
  content?: string;
  target_vocabulary?: string[];
  target_words?: string[];
  targetWords?: string[];
  topic?: string;
}

const HINT_PAIRS: Array<[string, string]> = [
  ["Actually, I think...", "One reason I feel that way is..."],
  ["To be honest, I usually...", "What I like most about it is..."],
  ["That's a great question! For me...", "Another thing to consider is..."],
  ["In my daily life, I often...", "It really depends on..."],
  ["I've always wanted to...", "The main benefit for me is..."],
  ["If I had to choose, I would...", "On the other hand, sometimes..."],
  ["Lately, I've noticed that...", "Looking at it from another angle..."],
  ["When that happens, I tend to...", "What surprises me most is..."],
  ["For instance, just the other day...", "At the same time, I believe..."],
  ["The first thing that comes to mind is...", "Comparing that to before, I think..."],
  ["Whenever I get the chance, I love...", "What makes it special for me is..."],
  ["From my point of view...", "Looking ahead, I'm hoping to..."],
];

function isStaleStaticHint(text: string): boolean {
  const lower = (text || "").trim().toLowerCase();
  return (
    !lower ||
    lower.startsWith("personally, i") ||
    lower.includes("enjoyable part")
  );
}

function isSameHintPair(a: [string, string], b: [string, string]): boolean {
  return (
    a[0].trim().toLowerCase() === b[0].trim().toLowerCase() &&
    a[1].trim().toLowerCase() === b[1].trim().toLowerCase()
  );
}

function buildContextualHints(
  currentAiPrompt: string,
  storyTitle: string | null,
  level: string,
  turnCount: number = 0
): [string, string] {
  const lower = (currentAiPrompt || "").toLowerCase();
  if (storyTitle) {
    return turnCount % 2 === 0
      ? [
          `In "${storyTitle}", I think the turning point was...`,
          "If I were in that situation, I would probably...",
        ]
      : [
          `What surprised me most in "${storyTitle}" was...`,
          "I agree with the character's choice because...",
        ];
  }
  if (/(weather|sunny|rain|temperature)/.test(lower)) {
    return [
      "Today the weather feels...",
      "I usually enjoy this kind of weather because...",
    ];
  }
  if (/(animal|zoo|elephant|dog|cat)/.test(lower)) {
    return [
      "My favorite animal is...",
      "I really like them because...",
    ];
  }
  if (/(day|doing|weekend|plans|project|work)/.test(lower)) {
    return [
      "So far, my day has been...",
      "Later today, I am planning to...",
    ];
  }
  if (/(food|eat|movie|book|hobby)/.test(lower)) {
    return [
      "One of my absolute favorites is...",
      "I got into it recently because...",
    ];
  }
  if (/(think|future|prefer|why)/.test(lower)) {
    return [
      "From my point of view...",
      "The main reason I feel this way is...",
    ];
  }
  if (level === "A1" || level === "A2") {
    const pools: Array<[string, string]> = [
      ["Today I feel really good because...", "In my free time, I enjoy..."],
      ["For me, the nicest part is...", "I usually do that when I am..."],
      ["Yes, I really like it because...", "In my daily life, I often..."],
    ];
    return pools[turnCount % pools.length];
  }
  const pools: Array<[string, string]> = [
    ["Actually, my day has been...", "I would love to talk about..."],
    ["To be honest, what stands out most is...", "In my experience, it really depends on..."],
    ["What I find most interesting is...", "Usually in situations like that, I tend to..."],
  ];
  return pools[turnCount % pools.length];
}

function normalizeCefrLevel(raw?: string | null): string {
  const up = String(raw || "").toUpperCase().trim();
  if (!up) return "";
  if (up.includes("C2") || up.includes("C1")) return "C1";
  if (up.includes("B2")) return "B2";
  if (up.includes("B1")) return "B1";
  if (up.includes("A2")) return "A2";
  if (up.includes("A1")) return "A1";
  return "";
}

function downsampleTo16kInt16(input: Float32Array, inputSampleRate: number): Int16Array {
  const targetRate = 16000;
  if (!input || input.length === 0) return new Int16Array(0);
  if (inputSampleRate === targetRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputSampleRate / targetRate;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    const sample = Math.max(-1, Math.min(1, s0 + (s1 - s0) * frac));
    out[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return out;
}

function base64ToInt16Array(base64: string): Int16Array {
  const binary = atob(base64);
  const byteLen = binary.length;
  const bytes = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
}

function mergeStreamingTranscript(prev: string, incoming: string): string {
  if (!incoming) return prev;
  if (!prev) return incoming;
  const pTrim = prev.trim();
  const iTrim = incoming.trim();
  if (!iTrim) return prev;
  if (iTrim.startsWith(pTrim)) return incoming;
  if (pTrim.endsWith(iTrim) && iTrim.length > 4) return prev;
  return `${prev}${incoming}`;
}

function pickSupportedRecorderMime(): string {
  if (typeof window === "undefined" || typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {}
  }
  return "";
}

const PROPER_NOUN_AND_TITLE_EXCLUSIONS = new Set([
  "sarah", "jenny", "aria", "guy", "ryan", "ana", "oliver", "sparky", "chuck",
  "leo", "alex", "sandy", "harrison", "izmir", "prague", "istanbul", "ankara",
  "turkey", "turkiye", "london", "paris", "berlin", "english", "turkish",
  "vocaship", "monday", "tuesday", "wednesday", "thursday", "friday",
  "saturday", "sunday", "january", "february", "march", "april", "june",
  "july", "august", "september", "october", "november", "december",
  "mr", "mrs", "ms", "dr", "prof", "sir",
]);

const SPEAKING_VOCAB_STOP_WORDS = new Set([
  "about", "above", "actually", "after", "again", "against", "almost", "alone",
  "already", "also", "although", "always", "among", "another", "anything",
  "around", "away", "back", "because", "been", "before", "being", "below",
  "between", "both", "chat", "chats", "come", "could", "doing", "done",
  "down", "during", "each", "even", "ever", "every", "everyone", "everything",
  "feel", "feeling", "felt", "find", "first", "found", "friend", "friends",
  "from", "going", "good", "great", "have", "having", "hello", "here",
  "honestly", "however", "into", "just", "knew", "know", "like", "liked",
  "little", "look", "looked", "looking", "made", "make", "making", "many",
  "maybe", "might", "more", "most", "much", "must", "name", "near", "need",
  "never", "next", "nice", "nothing", "often", "okay", "only", "other",
  "others", "over", "people", "person", "place", "please", "practicing",
  "really", "right", "said", "same", "says", "should", "since", "small",
  "some", "someone", "something", "sometimes", "sorry", "speak", "speaking",
  "still", "such", "sure", "take", "talk", "talking", "tell", "than",
  "thank", "thanks", "that", "their", "them", "then", "there", "these",
  "they", "thing", "things", "think", "thinking", "this", "those", "though",
  "thought", "through", "time", "today", "together", "told", "tomorrow",
  "took", "under", "until", "using", "very", "want", "wanted", "water",
  "week", "well", "went", "were", "what", "when", "where", "which", "while",
  "will", "with", "word", "words", "work", "world", "would", "yeah", "year",
  "years", "yesterday", "your", "youre", "yours",
]);

function isMidSentenceCapitalized(text: string, startIndex: number): boolean {
  if (startIndex <= 0) return false;
  const prefix = text.slice(0, startIndex).trimEnd();
  if (!prefix) return false;
  const lastChar = prefix[prefix.length - 1];
  return ![".", "!", "?", "\"", "'", "“", "”", "‘", "’", "\n"].includes(lastChar);
}

function isPlaceholderTurkishMeaning(meaning: string | null | undefined, word: string): boolean {
  const clean = (meaning || "").trim();
  if (!clean) return true;
  const lower = clean.toLowerCase();
  if (lower.includes("çıkarılan kelime") || lower.includes("mymemory warning")) return true;
  if (lower === word.trim().toLowerCase()) return true;
  return false;
}

function extractCandidateSessionWords(
  turns: DialogueTurn[]
): Array<{ word: string; example_sentence: string }> {
  const midSentenceProperNouns = new Set<string>();
  for (const turn of turns) {
    const msg = (turn.message || "").trim();
    if (!msg) continue;
    const capMatches = msg.matchAll(/\b[A-Z][a-zA-Z]{2,}\b/g);
    for (const m of capMatches) {
      if (typeof m.index === "number" && isMidSentenceCapitalized(msg, m.index)) {
        midSentenceProperNouns.add(m[0].toLowerCase());
      }
    }
  }

  // Kullanıcının kendi mesajlarını öne al, ardından AI mesajlarını tara
  const orderedTurns = [
    ...[...turns].reverse().filter((t) => t.role === "user"),
    ...[...turns].reverse().filter((t) => t.role !== "user"),
  ];

  const seen = new Set<string>();
  const candidates: Array<{ word: string; example_sentence: string }> = [];

  for (const turn of orderedTurns) {
    const msg = (turn.message || "").trim();
    if (!msg) continue;
    const matches = msg.matchAll(/\b[a-zA-Z]{4,}\b/g);
    for (const m of matches) {
      const raw = m[0];
      const lower = raw.toLowerCase();
      if (
        PROPER_NOUN_AND_TITLE_EXCLUSIONS.has(lower) ||
        SPEAKING_VOCAB_STOP_WORDS.has(lower) ||
        midSentenceProperNouns.has(lower) ||
        seen.has(lower)
      ) {
        continue;
      }
      if (/^[A-Z]/.test(raw) && typeof m.index === "number" && isMidSentenceCapitalized(msg, m.index)) {
        continue;
      }
      seen.add(lower);
      candidates.push({ word: lower, example_sentence: msg });
      if (candidates.length >= 6) return candidates;
    }
  }
  return candidates;
}

async function fetchRealTurkishMeaning(
  word: string,
  apiBase: string,
  nativeLang: string = "tr"
): Promise<string | null> {
  const cleanWord = word.trim().toLowerCase();
  const activeNativeLang = (nativeLang || "tr").trim().toLowerCase().slice(0, 2);
  if (!cleanWord) return null;

  // 1. Önce backend /api/v1/ai/enrich endpoint'ini (dictionary_cache öncelikli) aktif arayüz dilinde dene
  try {
    const ctrl = new AbortController();
    const tId = setTimeout(() => ctrl.abort(), 6000);
    const enrichRes = await fetch(`${apiBase}/api/v1/ai/enrich`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: ctrl.signal,
      body: JSON.stringify({
        word: cleanWord,
        target_lang: "en",
        native_lang: activeNativeLang,
      }),
    });
    clearTimeout(tId);

    if (enrichRes.ok) {
      const data = await enrichRes.json();
      const candidate = String(
        data?.translation ||
          data?.turkish_meaning ||
          data?.meanings?.[0]?.translation ||
          ""
      ).trim();
      if (
        candidate &&
        (activeNativeLang === "en" ||
          !isPlaceholderTurkishMeaning(candidate, cleanWord))
      ) {
        return candidate;
      }
    }
  } catch {}

  // 2. Ücretsiz fallback: MyMemory Translate API (yalnızca target != native)
  if (activeNativeLang !== "en") {
    try {
      const ctrl = new AbortController();
      const tId = setTimeout(() => ctrl.abort(), 6000);
      const mmRes = await fetch(
        `https://api.mymemory.translated.net/get?q=${encodeURIComponent(cleanWord)}&langpair=en|${encodeURIComponent(activeNativeLang)}`,
        { signal: ctrl.signal }
      );
      clearTimeout(tId);

      if (mmRes.ok) {
        const mmData = await mmRes.json();
        const translated = String(mmData?.responseData?.translatedText || "").trim();
        if (!isPlaceholderTurkishMeaning(translated, cleanWord)) {
          return translated;
        }
      }
    } catch {}
  }

  return null;
}

function createMicWorkletBlobUrl(): string {
  const workletCode = `
    class VocaShipPcmProcessor extends AudioWorkletProcessor {
      process(inputs) {
        const input = inputs[0];
        if (input && input[0] && input[0].length > 0) {
          this.port.postMessage(new Float32Array(input[0]));
        }
        return true;
      }
    }
    registerProcessor("vocaship-pcm-processor", VocaShipPcmProcessor);
  `;
  const blob = new Blob([workletCode], { type: "application/javascript" });
  return URL.createObjectURL(blob);
}

function SpeakingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, token, isGuest, openRegistrationGate } = useAuth();
  const { activePersona, persona } = usePersona();
  const { userProfile } = useProfile();
  const { isDark } = useAppTheme();
  const { t, language } = useLanguage();

  // Aktif Nöral Seslendirici & Mentor Kimliği (Seçili Nöral Mentor: Jenny, Aria, Guy, Ryan, Ana, Oliver)
  const [activeVoiceId, setActiveVoiceId] = useState<string>(() => {
    const paramVoice = searchParams.get("voice");
    if (paramVoice && NEURAL_VOICES.some((v) => v.id === paramVoice)) {
      return paramVoice;
    }
    return getStoredNeuralVoice();
  });

  useEffect(() => {
    const paramVoice = searchParams.get("voice");
    if (paramVoice && NEURAL_VOICES.some((v) => v.id === paramVoice)) {
      setActiveVoiceId(paramVoice);
      setStoredNeuralVoice(paramVoice);
    } else if (typeof window !== "undefined") {
      try {
        const ssVoice = sessionStorage.getItem("vocaship_neural_voice");
        const lsVoice = localStorage.getItem("vocaship_neural_voice");
        const resolved =
          (lsVoice && NEURAL_VOICES.some((v) => v.id === lsVoice) ? lsVoice : null) ||
          (ssVoice && NEURAL_VOICES.some((v) => v.id === ssVoice) ? ssVoice : null);
        if (resolved) {
          setActiveVoiceId(resolved);
        }
      } catch {}
    }

    const syncVoice = () => {
      const next =
        (typeof window !== "undefined" ? localStorage.getItem("vocaship_neural_voice") : null) ||
        "en-US-JennyNeural";
      const valid = NEURAL_VOICES.some((v) => v.id === next) ? next : getStoredNeuralVoice();
      setActiveVoiceId(valid);
    };
    window.addEventListener("vocaship-voice-change", syncVoice);
    window.addEventListener("storage", syncVoice);
    return () => {
      window.removeEventListener("vocaship-voice-change", syncVoice);
      window.removeEventListener("storage", syncVoice);
    };
  }, [searchParams]);

  const activeVoiceOption = useMemo(
    () => NEURAL_VOICES.find((v) => v.id === activeVoiceId) || NEURAL_VOICES[0],
    [activeVoiceId]
  );
  const activeVoiceName = getNeuralVoiceShortName(activeVoiceOption.id);
  const activePersonaId = activeVoiceOption.id;
  const activePersonaName = activeVoiceName;
  const isCustomUserAvatar =
    (activePersona === "custom" || activePersona === "my_avatar") && Boolean(persona?.image);
  const activePersonaAvatar = isCustomUserAvatar ? persona?.image || "" : "";
  const activePersonaIcon = activeVoiceOption.avatar || "👩";
  const [personaImgFailed, setPersonaImgFailed] = useState<boolean>(false);

  useEffect(() => {
    setPersonaImgFailed(false);
  }, [activePersonaAvatar, activeVoiceId]);

  const isPro = Boolean(
    user &&
      (user.isPro ||
        user.planTier === "pro" ||
        user.role === "admin" ||
        userProfile?.is_pro ||
        userProfile?.planTier === "pro" ||
        userProfile?.plan_tier === "pro")
  );
  const [dailySpeakingUsed, setDailySpeakingUsed] = useState<number>(0);
  const [isProCheckoutOpen, setIsProCheckoutOpen] = useState<boolean>(false);
  const [proCheckoutReason, setProCheckoutReason] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const today = new Date().toISOString().slice(0, 10);
    try {
      const val = Number(localStorage.getItem(`vocaship_speaking_daily_${today}`) || "0");
      setDailySpeakingUsed(Number.isFinite(val) ? val : 0);
    } catch {
      setDailySpeakingUsed(0);
    }
  }, [user]);

  // Evrensel Profil Senkronizasyonu (Kullanıcı Rozeti)
  const [syncedProfile, setSyncedProfile] = useState<{
    displayName: string;
    avatarUrl: string;
  }>({
    displayName: userProfile?.username || user?.username || t("speak_speaker_fallback", "Konuşmacı"),
    avatarUrl: userProfile?.avatar_url || "🦊",
  });

  useEffect(() => {
    const refreshSyncedProfile = () => {
      let localProfile: { username?: string; avatar_url?: string } | null = null;
      if (typeof window !== "undefined") {
        try {
          const rawProfile =
            localStorage.getItem("vocaship_profile") ||
            localStorage.getItem("vocaship_user_profile") ||
            localStorage.getItem("auth_user");
          if (rawProfile) {
            localProfile = JSON.parse(rawProfile);
          }
        } catch {}
      }
      setSyncedProfile({
        displayName:
          userProfile?.username ||
          user?.username ||
          localProfile?.username ||
          t("speak_speaker_fallback", "Konuşmacı"),
        avatarUrl:
          userProfile?.avatar_url || localProfile?.avatar_url || "🦊",
      });
    };

    refreshSyncedProfile();
    window.addEventListener("vocaship-profile-updated", refreshSyncedProfile);
    window.addEventListener("vocaship_profile_updated", refreshSyncedProfile);
    return () => {
      window.removeEventListener("vocaship-profile-updated", refreshSyncedProfile);
      window.removeEventListener("vocaship_profile_updated", refreshSyncedProfile);
    };
  }, [userProfile, user, t]);

  // FAZ 2: Ayarlar CEFR Seviye Kilidi & vocaship-profile-updated Dinleyicisi
  const readSettingsLevel = useCallback((): string => {
    if (typeof window !== "undefined") {
      try {
        const directStored = normalizeCefrLevel(localStorage.getItem("vocaship_target_level"));
        if (directStored) return directStored;
      } catch {}
    }
    return (
      normalizeCefrLevel(userProfile?.target_level) ||
      normalizeCefrLevel(userProfile?.targetLevel) ||
      normalizeCefrLevel(userProfile?.study_level) ||
      normalizeCefrLevel(userProfile?.cefrLevel) ||
      normalizeCefrLevel(userProfile?.level) ||
      "B1"
    );
  }, [userProfile]);

  const [settingsLevel, setSettingsLevel] = useState<string>(() => readSettingsLevel());

  useEffect(() => {
    const syncLevel = () => {
      setSettingsLevel(readSettingsLevel());
    };
    syncLevel();
    window.addEventListener("vocaship-profile-updated", syncLevel);
    window.addEventListener("vocaship_profile_updated", syncLevel);
    window.addEventListener("storage", syncLevel);
    return () => {
      window.removeEventListener("vocaship-profile-updated", syncLevel);
      window.removeEventListener("vocaship_profile_updated", syncLevel);
      window.removeEventListener("storage", syncLevel);
    };
  }, [readSettingsLevel]);

  // Görünüm Modu (Akış • Metin • Odak), Tam Ekran, Geçmiş Çekmecesi ve Akıllı İpucu Durumları
  const [viewMode, setViewModeState] = useState<"flow" | "text" | "focus">("flow");
  const setViewMode = useCallback((mode: "flow" | "text" | "focus") => {
    setViewModeState(mode);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem("vocaship_speaking_view_mode", mode);
      } catch {}
    }
  }, []);
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = window.localStorage.getItem("vocaship_speaking_view_mode");
      if (saved === "flow" || saved === "text" || saved === "focus") {
        setViewModeState(saved);
      }
    } catch {}
  }, []);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState<boolean>(false);
  const [savedArchives, setSavedArchives] = useState<
    Array<{
      id: string;
      title: string;
      created_at: string;
      turns: SessionArchiveTurn[];
    }>
  >([]);
  const [isHintBoxOpen, setIsHintBoxOpen] = useState<boolean>(false);
  const [hintIndex, setHintIndex] = useState<number>(0);
  const [currentHints, setCurrentHints] = useState<[string, string]>(HINT_PAIRS[0]);
  const prevAiSpeakingRef = useRef<boolean>(false);
  const pendingBackendHintsRef = useRef<[string, string] | null>(null);
  const hintPairIndexRef = useRef<number>(0);
  const lastDisplayedHintsRef = useRef<[string, string]>(HINT_PAIRS[0]);

  const applyFreshHints = useCallback((candidate?: [string, string] | null) => {
    const prev = lastDisplayedHintsRef.current;
    if (
      candidate &&
      candidate[0]?.trim() &&
      candidate[1]?.trim() &&
      !isStaleStaticHint(candidate[0]) &&
      !isStaleStaticHint(candidate[1]) &&
      !isSameHintPair(candidate, prev)
    ) {
      const nextPair: [string, string] = [candidate[0].trim(), candidate[1].trim()];
      lastDisplayedHintsRef.current = nextPair;
      setCurrentHints(nextPair);
      return;
    }

    let nextIdx = (hintPairIndexRef.current + 1) % HINT_PAIRS.length;
    if (isSameHintPair(HINT_PAIRS[nextIdx], prev)) {
      nextIdx = (nextIdx + 1) % HINT_PAIRS.length;
    }
    hintPairIndexRef.current = nextIdx;
    setHintIndex(nextIdx);
    const rotated = HINT_PAIRS[nextIdx];
    lastDisplayedHintsRef.current = rotated;
    setCurrentHints(rotated);
  }, []);

  // Oturum Sonu Karnesi & Klasör/Desteye Kelime Kaydı
  const [isGeneratingSummary, setIsGeneratingSummary] = useState<boolean>(false);
  const [summaryModalData, setSummaryModalData] = useState<SpeakingSummaryData | null>(null);
  const [selectedSummaryWords, setSelectedSummaryWords] = useState<Record<string, boolean>>({});
  const [userFolders, setUserFolders] = useState<Array<{ id: string; name: string; color?: string }>>([]);
  const [userDecks, setUserDecks] = useState<Array<{ id: string; title: string; folder_id?: string | null }>>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string>("");
  const [selectedTargetDeckId, setSelectedTargetDeckId] = useState<string>("__new__");
  const [isSavingWords, setIsSavingWords] = useState<boolean>(false);
  const [wordsSavedStatus, setWordsSavedStatus] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const getBearerToken = useCallback((): string | null => {
    if (token) return token;
    if (typeof window === "undefined") return null;
    try {
      return (
        localStorage.getItem("vocaship_token") ||
        localStorage.getItem("access_token") ||
        localStorage.getItem("vorego_auth_token") ||
        localStorage.getItem("token") ||
        null
      );
    } catch {
      return null;
    }
  }, [token]);

  const loadFoldersAndDecks = useCallback(async () => {
    const authToken = getBearerToken();
    const headers: Record<string, string> = {};
    if (authToken) {
      headers.Authorization = `Bearer ${authToken}`;
    }
    const decksUrl = user?.id
      ? `${API_BASE}/api/v1/decks?user_id=${encodeURIComponent(user.id)}`
      : `${API_BASE}/api/v1/decks`;

    const [foldersRes, decksRes] = await Promise.all([
      resilientFetch(`${API_BASE}/api/v1/folders`, { headers, retries: 0 }).catch(() => null),
      resilientFetch(decksUrl, { headers, retries: 0 }).catch(() => null),
    ]);

    if (foldersRes && foldersRes.ok) {
      try {
        const foldersJson = await foldersRes.json();
        if (Array.isArray(foldersJson)) {
          setUserFolders(foldersJson);
        }
      } catch {}
    }

    if (decksRes && decksRes.ok) {
      try {
        const decksJson = await decksRes.json();
        if (Array.isArray(decksJson)) {
          setUserDecks(decksJson);
          setSelectedTargetDeckId((prev) => {
            if (prev && prev !== "__new__" && decksJson.some((d: { id: string }) => d.id === prev)) {
              return prev;
            }
            return decksJson.length > 0 ? decksJson[0].id : "__new__";
          });
        }
      } catch {}
    }
  }, [getBearerToken, user?.id]);

  const folderNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of userFolders) {
      if (f?.id) map.set(String(f.id), f.name);
    }
    return map;
  }, [userFolders]);

  const filteredDecksForFolder = useMemo(() => {
    if (!selectedFolderId) return userDecks;
    return userDecks.filter((d) => String(d.folder_id || "") === selectedFolderId);
  }, [userDecks, selectedFolderId]);

  useEffect(() => {
    if (
      selectedTargetDeckId !== "__new__" &&
      !filteredDecksForFolder.some((d) => d.id === selectedTargetDeckId)
    ) {
      setSelectedTargetDeckId(
        filteredDecksForFolder.length > 0 ? filteredDecksForFolder[0].id : "__new__"
      );
    }
  }, [filteredDecksForFolder, selectedTargetDeckId]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {}
  };

  const loadSavedArchives = useCallback(() => {
    if (typeof window === "undefined") return;
    try {
      const archiveKey = getScopedKey("vocaship_speaking_archives", user?.id);
      const raw = localStorage.getItem(archiveKey);
      const parsed = raw ? JSON.parse(raw) : [];
      setSavedArchives(Array.isArray(parsed) ? parsed : []);
    } catch {
      setSavedArchives([]);
    }
  }, [user?.id]);

  // Okuma Odasından Gelindiğinde Hikaye Bağlamı (?mode=story_debate veya ?mode=story)
  const urlMode = searchParams.get("mode");
  const isExplicitStoryMode = urlMode === "story_debate" || urlMode === "story";
  const urlTitle = isExplicitStoryMode
    ? searchParams.get("title") || searchParams.get("story_title") || searchParams.get("story")
    : null;
  const [storyContext, setStoryContext] = useState<ActiveStoryContext | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        const params = new URLSearchParams(window.location.search || "");
        const modeParam = params.get("mode");
        const hasStoryModeParam = modeParam === "story_debate" || modeParam === "story";

        if (!hasStoryModeParam) {
          sessionStorage.removeItem("vocaship_active_story_context");
          sessionStorage.removeItem("active_story_context");
          setStoryContext(null);
          return;
        }

        const stored =
          sessionStorage.getItem("vocaship_active_story_context") ||
          sessionStorage.getItem("active_story_context");
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed && parsed.title) {
            setStoryContext(parsed);
          }
        }
      } catch {
        setStoryContext(null);
      }
    }
  }, [urlMode]);

  const activeStoryTitle = isExplicitStoryMode
    ? storyContext?.title || urlTitle || null
    : null;
  const storyCefr = isExplicitStoryMode ? normalizeCefrLevel(storyContext?.level) : "";
  const isStoryLevelLocked = Boolean(isExplicitStoryMode && storyCefr);

  // FAZ 2 Öncelik Kuralı: ?mode=story_debate varsa hikaye seviyesi; doğrudan /speaking ise Ayarlar seviyesi
  const activeLevel = storyCefr || settingsLevel || "B1";

  // Oturum Durumu ('idle' | 'active')
  const [sessionState, setSessionState] = useState<"idle" | "active">("idle");
  const sessionStateRef = useRef<"idle" | "active">("idle");
  useEffect(() => {
    sessionStateRef.current = sessionState;
  }, [sessionState]);

  // Canlı Ses, Bağlantı ve Dinleme Durumları
  const [isAiSpeaking, setIsAiSpeaking] = useState<boolean>(false);
  const isAiSpeakingRef = useRef<boolean>(false);
  const [isListening, setIsListening] = useState<boolean>(false);
  const [isThinking, setIsThinking] = useState<boolean>(false);
  const [isConnecting, setIsConnecting] = useState<boolean>(false);
  const [micVolume, setMicVolume] = useState<number>(0);
  const [micError, setMicError] = useState<string | null>(null);

  const [storyOpeningQuestion, setStoryOpeningQuestion] = useState<string>("");

  // Canlı Mesajlar & Transkript
  const [aiMessage, setAiMessage] = useState<string>("");
  const [userTranscript, setUserTranscript] = useState<string>("");
  const liveUserTurnRef = useRef<string>("");
  const liveAiTurnRef = useRef<string>("");
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  // Diyalog Geçmişi & Arşiv
  const [dialogue, setDialogue] = useState<DialogueTurn[]>([]);
  const dialogueRef = useRef<DialogueTurn[]>([]);
  const updateDialogue = useCallback((nextDialogue: DialogueTurn[]) => {
    dialogueRef.current = nextDialogue;
    setDialogue(nextDialogue);
  }, []);
  const [sessionArchive, setSessionArchive] = useState<SessionArchiveTurn[]>([]);
  const sessionArchiveRef = useRef<SessionArchiveTurn[]>([]);
  const [sessionSeconds, setSessionSeconds] = useState<number>(0);
  const [targetWordPool, setTargetWordPool] = useState<SpeakingTargetWordItem[]>([]);
  const [targetWordsItems, setTargetWordsItems] = useState<SpeakingTargetWordItem[]>([]);
  const [targetWordsSource, setTargetWordsSource] = useState<"story" | "deck" | "level">("level");
  const [isRefreshingTargetWords, setIsRefreshingTargetWords] = useState<boolean>(false);
  const [targetResetSnapshot, setTargetResetSnapshot] = useState<{
    dialogueCount: number;
    transcript: string;
  }>({ dialogueCount: 0, transcript: "" });
  const [selectedTargetWord, setSelectedTargetWord] = useState<string | null>(null);
  const [wordMeaningCache, setWordMeaningCache] = useState<Record<string, string>>({});
  const [loadingWordMeaningKey, setLoadingWordMeaningKey] = useState<string | null>(null);
  const urlDeckId =
    searchParams.get("deck_id") ||
    searchParams.get("deckId") ||
    searchParams.get("deck") ||
    null;

  // Gemini Live WebSocket & Web Audio API + Hibrit Fallback Referansları
  const wsRef = useRef<WebSocket | null>(null);
  const connectionModeRef = useRef<"idle" | "live" | "hybrid">("idle");
  const liveWsConnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const captureCtxRef = useRef<AudioContext | null>(null);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const micSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const workletBlobUrlRef = useRef<string | null>(null);
  const activeAudioSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextPlayTimeRef = useRef<number>(0);
  const liveSessionIdRef = useRef<number>(0);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  // Zero-Error Hibrit Yedek Hat (MediaRecorder + /respond + /tts/stream) Referansları
  const hybridAudioRef = useRef<HTMLAudioElement | null>(null);
  const hybridRecorderRef = useRef<MediaRecorder | null>(null);
  const hybridVadIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const hybridAnalyserRef = useRef<AnalyserNode | null>(null);
  const hybridAbortRef = useRef<AbortController | null>(null);
  const hybridStartRecordingRef = useRef<() => void>(() => {});
  const hybridSpeakRef = useRef<(text: string) => void>(() => {});
  const hybridManualFlushRef = useRef<(() => void) | null>(null);

  // FAZ 3: Sayfa Açılışında Render Sunucusunu Arka Planda Uyandır (/health)
  useEffect(() => {
    fetch(`${API_BASE}/health`, { method: "GET" }).catch(() => {});
  }, []);

  // Okuma Odasından Gelindiğinde Hikayeye Özel Açılış Sorusu Çek
  useEffect(() => {
    if (!isExplicitStoryMode || !activeStoryTitle) {
      setStoryOpeningQuestion("");
      return;
    }

    let cancelled = false;
    const snippetToSend = (storyContext?.snippet || storyContext?.content || "").slice(0, 800);
    const firstSentence = snippetToSend
      ? snippetToSend
          .split(/[.!?]+/)
          .find((s) => s.trim().length > 15)
          ?.trim()
      : "";
    const fallbackQ = firstSentence
      ? `We just read "${activeStoryTitle}", where ${
          firstSentence[0].toLowerCase() + firstSentence.slice(1)
        }. What stood out to you the most in this story?`
      : `We just finished reading "${activeStoryTitle}"! What moment or character decision caught your attention the most?`;

    setStoryOpeningQuestion(fallbackQ);

    (async () => {
      try {
        const res = await resilientFetch(`${API_BASE}/api/v1/speaking/init-story`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            story_title: activeStoryTitle,
            story_snippet: snippetToSend,
            level: activeLevel,
            target_vocabulary:
              storyContext?.target_vocabulary || storyContext?.target_words || [],
          }),
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        const dynamicQ = (data.assistant_reply || data.initial_question || "").trim();
        if (dynamicQ && !cancelled) {
          setStoryOpeningQuestion(dynamicQ);
        }
      } catch {}
    })();

    return () => {
      cancelled = true;
    };
  }, [isExplicitStoryMode, activeStoryTitle, storyContext, activeLevel]);

  const openingGreeting = useMemo(() => {
    if (activeStoryTitle) {
      return (
        storyOpeningQuestion ||
        `We just finished reading "${activeStoryTitle}"! What moment or character decision caught your attention the most?`
      );
    }
    return `Hey there! I'm ${activeVoiceName}. Ready to chat naturally in English at ${activeLevel} level?`;
  }, [activeStoryTitle, storyOpeningQuestion, activeVoiceName, activeLevel]);

  // 🎯 Görünmez Kelime Avcısı (Dinamik: Hikâye / URL Deste -> Kullanıcının Desteleri -> CEFR Seviye Havuzu)
  const targetWordsList = useMemo<string[]>(
    () => targetWordsItems.map((item) => item.word),
    [targetWordsItems]
  );

  const huntedTargetWords = useMemo(() => {
    const startIdx = Math.min(targetResetSnapshot.dialogueCount, dialogue.length);
    const recentUserDialogue = dialogue
      .slice(startIdx)
      .filter((d) => d.role === "user")
      .map((d) => d.message);

    const activeTranscript =
      userTranscript.trim() !== targetResetSnapshot.transcript ? userTranscript : "";

    const combinedUserSpeech = [...recentUserDialogue, activeTranscript]
      .join(" ")
      .toLowerCase();

    const matched = new Set<string>();
    if (!combinedUserSpeech.trim()) return matched;

    for (const word of targetWordsList) {
      const cleanWord = word.toLowerCase().trim();
      if (!cleanWord) continue;
      const escaped = cleanWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`\\b${escaped}`, "i").test(combinedUserSpeech)) {
        matched.add(word);
      }
    }
    return matched;
  }, [targetWordsList, dialogue, userTranscript, targetResetSnapshot]);

  const rewardedSpeakingWordsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    huntedTargetWords.forEach((w) => {
      const key = w.toLowerCase().trim();
      if (key && !rewardedSpeakingWordsRef.current.has(key)) {
        rewardedSpeakingWordsRef.current.add(key);
        rewardSpeakingTargetWord(w);
      }
    });
  }, [huntedTargetWords]);

  const normalizeStoryTargetWords = useCallback(
    (ctx: ActiveStoryContext): SpeakingTargetWordItem[] => {
      const rawStoryWords =
        ctx.targetWords || ctx.target_words || ctx.target_vocabulary || [];
      return rawStoryWords
        .map((w: any): SpeakingTargetWordItem | null => {
          if (typeof w === "string") {
            const clean = w.trim();
            return clean ? { word: clean, source: "story" } : null;
          }
          const wordText = String(w?.word || "").trim();
          if (!wordText) return null;
          return {
            word: wordText,
            turkish_meaning: String(w?.turkish_meaning || "").trim() || undefined,
            definition_en: String(w?.definition_en || w?.definition || "").trim() || undefined,
            meaning: String(w?.meaning || w?.translation || "").trim() || undefined,
            meanings:
              w?.meanings && typeof w.meanings === "object" && !Array.isArray(w.meanings)
                ? w.meanings
                : undefined,
            source: "story",
          };
        })
        .filter((x): x is SpeakingTargetWordItem => Boolean(x));
    },
    []
  );

  const loadAllUserDeckCardsPool = useCallback(
    async (preferredDeckId?: string | null): Promise<SpeakingTargetWordItem[]> => {
      const combined: SpeakingTargetWordItem[] = [];
      const seenWords = new Set<string>();

      const pushCards = (cards: Array<{ word?: string; meaning?: string }>) => {
        for (const card of cards) {
          const w = String(card?.word || "").trim();
          const key = w.toLowerCase();
          if (!w || seenWords.has(key)) continue;
          seenWords.add(key);
          const m = String(card?.meaning || "").trim();
          combined.push({
            word: w,
            meaning: m || undefined,
            turkish_meaning: language === "tr" && m ? m : undefined,
            source: "deck",
          });
        }
      };

      const authToken = getBearerToken();
      let candidateDeckIds: string[] = [];

      if (preferredDeckId && !preferredDeckId.startsWith("preset_") && !preferredDeckId.startsWith("guest_")) {
        candidateDeckIds.push(preferredDeckId);
      }

      try {
        const headers: Record<string, string> = {};
        if (authToken) headers.Authorization = `Bearer ${authToken}`;
        const decksUrl = user?.id
          ? `${API_BASE}/api/v1/decks?user_id=${encodeURIComponent(user.id)}`
          : `${API_BASE}/api/v1/decks`;

        const res = authToken
          ? await resilientFetch(decksUrl, { headers, retries: 0 }).catch(() => null)
          : null;

        let decksList: Array<{ id?: string; card_count?: number }> = [];
        if (res && res.ok) {
          const json = await res.json().catch(() => []);
          if (Array.isArray(json)) decksList = json;
        } else {
          decksList = await fetchDecksList().catch(() => []);
        }

        const validIds = decksList
          .filter((d) => d?.id && !String(d.id).startsWith("preset_") && !String(d.id).startsWith("guest_"))
          .map((d) => String(d.id));

        const activeId = getActiveDeckId();
        const orderedIds = Array.from(
          new Set([
            ...(preferredDeckId ? [preferredDeckId] : []),
            ...(activeId && validIds.includes(activeId) ? [activeId] : []),
            ...shuffleArray(validIds),
          ])
        ).slice(0, 6);

        candidateDeckIds = orderedIds;
      } catch {
        const fallbackActiveId = getActiveDeckId();
        if (fallbackActiveId && !candidateDeckIds.includes(fallbackActiveId)) {
          candidateDeckIds.push(fallbackActiveId);
        }
      }

      if (candidateDeckIds.length === 0) return [];

      const cardResults = await Promise.allSettled(
        candidateDeckIds.map((id) => getActiveDeckCards(id, false))
      );
      for (const r of cardResults) {
        if (r.status === "fulfilled" && Array.isArray(r.value)) {
          pushCards(r.value);
        }
      }
      return combined;
    },
    [getBearerToken, user?.id, language]
  );

  // Öncelik sırası: 1) URL/state hikâye veya deste -> 2) Kullanıcının desteleri -> 3) Seviye havuzu
  const resolveDynamicTargetWords = useCallback(
    async (
      excludeCurrent: boolean = false,
      allowLevelFallbackOnSmallPool: boolean = false
    ) => {
      const currentExclude = excludeCurrent
        ? new Set(targetWordsItems.map((item) => item.word.toLowerCase()))
        : undefined;

      // 1a. Hikâye modu aktifse ve hikâyede hedef kelime varsa
      if (isExplicitStoryMode && storyContext) {
        const storyItems = normalizeStoryTargetWords(storyContext);
        if (storyItems.length > 0 && (!allowLevelFallbackOnSmallPool || storyItems.length > 6)) {
          setTargetWordPool(storyItems);
          setTargetWordsItems(pickRandomTargetWords(storyItems, 6, currentExclude));
          setTargetWordsSource("story");
          return;
        }
      }

      // 1b. URL'de özel deste parametresi (?deck= / ?deck_id= / ?deckId=) varsa
      if (urlDeckId && !allowLevelFallbackOnSmallPool) {
        try {
          const cards = await getActiveDeckCards(urlDeckId, false);
          if (cards.length > 0) {
            const deckItems: SpeakingTargetWordItem[] = cards.map((c) => ({
              word: c.word,
              meaning: c.meaning || undefined,
              turkish_meaning: language === "tr" && c.meaning ? c.meaning : undefined,
              source: "deck",
            }));
            setTargetWordPool(deckItems);
            setTargetWordsItems(pickRandomTargetWords(deckItems, 6, currentExclude));
            setTargetWordsSource("deck");
            return;
          }
        } catch {}
      }

      // 2. Seçili kaynak yoksa (veya yenilemede daha geniş havuz gerekiyorsa) kullanıcının destelerini tara
      const deckPool = await loadAllUserDeckCardsPool(urlDeckId);
      const uniqueDeckWords = new Set(deckPool.map((item) => item.word.toLowerCase()));
      if (deckPool.length > 0 && (!allowLevelFallbackOnSmallPool || uniqueDeckWords.size > 6)) {
        setTargetWordPool(deckPool);
        setTargetWordsItems(pickRandomTargetWords(deckPool, 6, currentExclude));
        setTargetWordsSource("deck");
        return;
      }

      // 3. Kullanıcının henüz destesi/kelimesi yoksa aktif CEFR seviyesine uygun havuzdan rastgele 6 kelime seç
      const storedRawLevel =
        (typeof window !== "undefined" ? localStorage.getItem("vocaship_target_level") : null) ||
        activeLevel ||
        "B1";
      const levelPool = getLevelWordPool(storedRawLevel);
      setTargetWordPool(levelPool);
      setTargetWordsItems(pickRandomTargetWords(levelPool, 6, currentExclude));
      setTargetWordsSource("level");
    },
    [
      isExplicitStoryMode,
      storyContext,
      urlDeckId,
      activeLevel,
      language,
      targetWordsItems,
      normalizeStoryTargetWords,
      loadAllUserDeckCardsPool,
    ]
  );

  // İlk açılışta (ve kaynak/kullanıcı/seviye değiştiğinde) hedef kelimeleri dinamik yükle
  const resolveDynamicRef = useRef(resolveDynamicTargetWords);
  useEffect(() => {
    resolveDynamicRef.current = resolveDynamicTargetWords;
  }, [resolveDynamicTargetWords]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (cancelled) return;
      await resolveDynamicRef.current(false, false);
    })();
    const unsubscribe = subscribeToActiveDeck(() => {
      if (!cancelled) {
        void resolveDynamicRef.current(false, false);
      }
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [isExplicitStoryMode, storyContext, urlDeckId, user?.id, settingsLevel]);

  const handleRefreshTargetWords = useCallback(async () => {
    if (isRefreshingTargetWords) return;
    setIsRefreshingTargetWords(true);
    setSelectedTargetWord(null);

    try {
      const currentExclude = new Set(targetWordsItems.map((i) => i.word.toLowerCase()));
      const uniquePoolCount = new Set(
        targetWordPool.map((i) => i.word.toLowerCase())
      ).size;

      if (uniquePoolCount > 6) {
        setTargetWordsItems(pickRandomTargetWords(targetWordPool, 6, currentExclude));
      } else {
        // Mevcut havuz 6 veya daha az kelime içeriyorsa kullanıcının diğer destelerine, o da yetmezse seviye havuzuna geç
        await resolveDynamicTargetWords(true, true);
      }

      // 0/6 sayacını anında sıfırla
      setTargetResetSnapshot({
        dialogueCount: dialogueRef.current.length,
        transcript: userTranscript.trim(),
      });
    } finally {
      setIsRefreshingTargetWords(false);
    }
  }, [
    isRefreshingTargetWords,
    targetWordsItems,
    targetWordPool,
    resolveDynamicTargetWords,
    userTranscript,
  ]);

  const getCachedWordMeaning = useCallback(
    (item: SpeakingTargetWordItem): string | null => {
      const activeUiLang = (language || "tr").trim().toLowerCase().slice(0, 2);
      const cacheKey = `${activeUiLang}:${item.word.toLowerCase()}`;
      if (wordMeaningCache[cacheKey]) return wordMeaningCache[cacheKey];

      if (activeUiLang === "tr") {
        const directTr = item.turkish_meaning || item.meanings?.tr || item.meaning || "";
        if (directTr && !isPlaceholderTurkishMeaning(directTr, item.word)) {
          return directTr;
        }
        return null;
      }

      if (activeUiLang === "en") {
        const directEn = item.definition_en || item.meanings?.en || "";
        if (directEn && directEn.toLowerCase() !== item.word.toLowerCase()) {
          return directEn;
        }
        return null;
      }

      // Diğer dillerde (de, es, fr, it, ru) Türkçe karşılık gösterme; yalnızca dile özel anlam varsa dön
      const localized = item.meanings?.[activeUiLang as "de" | "es" | "fr" | "it" | "ru"];
      if (localized && localized.toLowerCase() !== item.word.toLowerCase()) {
        return localized;
      }
      return null;
    },
    [language, wordMeaningCache]
  );

  const handleToggleTargetWordTooltip = useCallback(
    async (item: SpeakingTargetWordItem) => {
      const wordKey = item.word.toLowerCase();
      if (selectedTargetWord?.toLowerCase() === wordKey) {
        setSelectedTargetWord(null);
        return;
      }
      setSelectedTargetWord(item.word);

      const activeUiLang = (language || "tr").trim().toLowerCase().slice(0, 2);
      const cacheKey = `${activeUiLang}:${wordKey}`;
      const immediate = getCachedWordMeaning(item);
      if (immediate) return;

      setLoadingWordMeaningKey(cacheKey);
      try {
        const fetched = await fetchRealTurkishMeaning(item.word, API_BASE, activeUiLang);
        if (fetched) {
          setWordMeaningCache((prev) => ({ ...prev, [cacheKey]: fetched }));
        }
      } finally {
        setLoadingWordMeaningKey((prev) => (prev === cacheKey ? null : prev));
      }
    },
    [selectedTargetWord, language, getCachedWordMeaning]
  );

  const activeTooltipItem = useMemo(
    () =>
      selectedTargetWord
        ? targetWordsItems.find(
            (i) => i.word.toLowerCase() === selectedTargetWord.toLowerCase()
          ) || null
        : null,
    [selectedTargetWord, targetWordsItems]
  );

  // Metin görünümünde yeni mesaj geldiğinde en alta kaydır
  useEffect(() => {
    if (viewMode === "text") {
      transcriptEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [dialogue, aiMessage, userTranscript, viewMode]);

  const addToSessionArchive = useCallback((turn: SessionArchiveTurn) => {
    setSessionArchive((prev) => {
      const updated = [...prev, turn];
      sessionArchiveRef.current = updated;
      return updated;
    });
  }, []);

  const commitLiveUserTurn = useCallback(() => {
    const text = liveUserTurnRef.current.trim();
    if (!text) return;
    liveUserTurnRef.current = "";
    const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const nextDialogue: DialogueTurn[] = [
      ...dialogueRef.current,
      { role: "user", message: text, timestamp: now },
    ];
    updateDialogue(nextDialogue);
    addToSessionArchive({ speaker: "Sen", text, timestamp: now });
  }, [updateDialogue, addToSessionArchive]);

  const commitLiveAiTurn = useCallback(() => {
    const text = liveAiTurnRef.current.trim();
    if (!text) return;
    liveAiTurnRef.current = "";
    const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const nextDialogue: DialogueTurn[] = [
      ...dialogueRef.current,
      { role: "assistant", message: text, timestamp: now },
    ];
    updateDialogue(nextDialogue);
    addToSessionArchive({ speaker: "AI", text, timestamp: now });

    const freshHints = buildContextualHints(
      text,
      activeStoryTitle,
      activeLevel,
      nextDialogue.length
    );
    pendingBackendHintsRef.current = freshHints;
    applyFreshHints(freshHints);
  }, [updateDialogue, addToSessionArchive, activeStoryTitle, activeLevel, applyFreshHints]);

  // ---------------------------------------------------------------------------
  // 🔊 GEMINI LIVE NATIVE AUDIO OYNATMA & BARGE-IN YÖNETİMİ
  // ---------------------------------------------------------------------------

  const stopAiPlayback = useCallback(() => {
    activeAudioSourcesRef.current.forEach((src) => {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {}
    });
    activeAudioSourcesRef.current.clear();
    nextPlayTimeRef.current = 0;
    isAiSpeakingRef.current = false;
    setIsAiSpeaking(false);
  }, []);

  const schedulePcmPlayback = useCallback((base64Pcm: string, sampleRate: number = 24000) => {
    const ctx = playbackCtxRef.current;
    if (!ctx || ctx.state === "closed") return;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    try {
      const int16 = base64ToInt16Array(base64Pcm);
      if (int16.length === 0) return;

      const float32 = new Float32Array(int16.length);
      for (let i = 0; i < int16.length; i++) {
        float32[i] = int16[i] / 32768.0;
      }

      const audioBuffer = ctx.createBuffer(1, float32.length, sampleRate || 24000);
      audioBuffer.copyToChannel(float32, 0);

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);

      const now = ctx.currentTime;
      const startTime = Math.max(now + 0.015, nextPlayTimeRef.current);
      nextPlayTimeRef.current = startTime + audioBuffer.duration;

      activeAudioSourcesRef.current.add(source);
      isAiSpeakingRef.current = true;
      setIsAiSpeaking(true);
      setIsThinking(false);

      source.onended = () => {
        activeAudioSourcesRef.current.delete(source);
        if (activeAudioSourcesRef.current.size === 0) {
          isAiSpeakingRef.current = false;
          setIsAiSpeaking(false);
        }
      };

      source.start(startTime);
    } catch (err) {
      console.warn("Gemini Live PCM playback error:", err);
    }
  }, []);

  // Tüm WebSocket, Hibrit Kayıt, AudioContext ve Mikrofon İzlerini Derhal Kapat
  const cleanupLiveSession = useCallback(() => {
    liveSessionIdRef.current += 1;
    connectionModeRef.current = "idle";
    stopAiPlayback();

    if (liveWsConnectTimerRef.current) {
      clearTimeout(liveWsConnectTimerRef.current);
      liveWsConnectTimerRef.current = null;
    }

    if (hybridVadIntervalRef.current) {
      clearInterval(hybridVadIntervalRef.current);
      hybridVadIntervalRef.current = null;
    }

    if (hybridAbortRef.current) {
      try {
        hybridAbortRef.current.abort();
      } catch {}
      hybridAbortRef.current = null;
    }

    if (hybridRecorderRef.current) {
      try {
        hybridRecorderRef.current.onstop = null;
        hybridRecorderRef.current.ondataavailable = null;
        if (hybridRecorderRef.current.state !== "inactive") {
          hybridRecorderRef.current.stop();
        }
      } catch {}
      hybridRecorderRef.current = null;
    }
    hybridManualFlushRef.current = null;

    if (hybridAudioRef.current) {
      try {
        hybridAudioRef.current.onended = null;
        hybridAudioRef.current.onerror = null;
        hybridAudioRef.current.onplay = null;
        hybridAudioRef.current.pause();
        hybridAudioRef.current.src = "";
      } catch {}
      hybridAudioRef.current = null;
    }

    if (hybridAnalyserRef.current) {
      try {
        hybridAnalyserRef.current.disconnect();
      } catch {}
      hybridAnalyserRef.current = null;
    }

    if (wsRef.current) {
      try {
        wsRef.current.onopen = null;
        wsRef.current.onmessage = null;
        wsRef.current.onerror = null;
        wsRef.current.onclose = null;
        if (
          wsRef.current.readyState === WebSocket.OPEN ||
          wsRef.current.readyState === WebSocket.CONNECTING
        ) {
          wsRef.current.close();
        }
      } catch {}
      wsRef.current = null;
    }

    if (workletNodeRef.current) {
      try {
        workletNodeRef.current.port.onmessage = null;
        workletNodeRef.current.disconnect();
      } catch {}
      workletNodeRef.current = null;
    }

    if (scriptProcessorRef.current) {
      try {
        scriptProcessorRef.current.onaudioprocess = null;
        scriptProcessorRef.current.disconnect();
      } catch {}
      scriptProcessorRef.current = null;
    }

    if (micSourceRef.current) {
      try {
        micSourceRef.current.disconnect();
      } catch {}
      micSourceRef.current = null;
    }

    if (silentGainRef.current) {
      try {
        silentGainRef.current.disconnect();
      } catch {}
      silentGainRef.current = null;
    }

    if (workletBlobUrlRef.current) {
      try {
        URL.revokeObjectURL(workletBlobUrlRef.current);
      } catch {}
      workletBlobUrlRef.current = null;
    }

    if (mediaStreamRef.current) {
      try {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      } catch {}
      mediaStreamRef.current = null;
    }

    if (captureCtxRef.current) {
      try {
        if (captureCtxRef.current.state !== "closed") {
          void captureCtxRef.current.close();
        }
      } catch {}
      captureCtxRef.current = null;
    }

    if (playbackCtxRef.current) {
      try {
        if (playbackCtxRef.current.state !== "closed") {
          void playbackCtxRef.current.close();
        }
      } catch {}
      playbackCtxRef.current = null;
    }

    setIsListening(false);
    setIsThinking(false);
    setIsConnecting(false);
    setIsAiSpeaking(false);
    setMicVolume(0);
  }, [stopAiPlayback]);

  // Sayfadan çıkış, rota değişikliği veya sekme kapanışında tüm ses/mikrofon/WS kaynaklarını kapat
  useEffect(() => {
    const handleUnload = () => {
      cleanupLiveSession();
      if (previewAudioRef.current) {
        try {
          previewAudioRef.current.pause();
          previewAudioRef.current.src = "";
        } catch {}
      }
    };
    window.addEventListener("beforeunload", handleUnload);
    window.addEventListener("pagehide", handleUnload);
    return () => {
      window.removeEventListener("beforeunload", handleUnload);
      window.removeEventListener("pagehide", handleUnload);
      handleUnload();
    };
  }, [cleanupLiveSession]);

  // Oturum Süresi Sayacı (Ücretsiz üyeler için maks. 3 dakika = 180 sn)
  const endChatRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    if (sessionState !== "active") return;
    const timer = setInterval(() => {
      setSessionSeconds((prev) => {
        const next = prev + 1;
        if (user && !isPro && next >= 180) {
          setProCheckoutReason(
            t(
              "speak_free_3min_limit",
              "Ücretsiz planda Speaking Studio seansları maksimum 3 dakika ile sınırlıdır. PRO'ya geçerek sınırsız konuşma pratiği yapabilirsiniz."
            )
          );
          setIsProCheckoutOpen(true);
          setTimeout(() => {
            void endChatRef.current();
          }, 0);
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [sessionState, user, isPro, t]);

  const formatDuration = (totalSecs: number) => {
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  // Söz Kesme (Küreye Dokunarak Anlık Barge-In)
  const interruptAi = useCallback(() => {
    if (connectionModeRef.current === "hybrid") {
      if (hybridAbortRef.current) {
        try {
          hybridAbortRef.current.abort();
        } catch {}
        hybridAbortRef.current = null;
      }
      if (hybridAudioRef.current) {
        try {
          hybridAudioRef.current.onended = null;
          hybridAudioRef.current.onerror = null;
          hybridAudioRef.current.pause();
          hybridAudioRef.current.src = "";
        } catch {}
        hybridAudioRef.current = null;
      }
      isAiSpeakingRef.current = false;
      setIsAiSpeaking(false);
      setIsThinking(false);
      setTimeout(() => {
        if (connectionModeRef.current === "hybrid" && sessionStateRef.current === "active") {
          hybridStartRecordingRef.current();
        }
      }, 250);
      return;
    }

    stopAiPlayback();
    commitLiveAiTurn();
    setIsThinking(false);
  }, [stopAiPlayback, commitLiveAiTurn]);

  // Canlı Oturumda AI'dan Son Cümleyi Tekrar Etmesini İste
  const handleRepeatLastAi = useCallback(() => {
    if (connectionModeRef.current === "hybrid") {
      const textToReplay = (aiMessage || openingGreeting || "").trim();
      if (textToReplay) {
        hybridSpeakRef.current(textToReplay);
      }
      return;
    }
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    stopAiPlayback();
    setIsThinking(true);
    try {
      ws.send(
        JSON.stringify({
          type: "text",
          text: "Could you please repeat your last sentence slowly and clearly?",
        })
      );
    } catch {}
  }, [stopAiPlayback, aiMessage, openingGreeting]);

  // ---------------------------------------------------------------------------
  // 🎙️ TEK TIKLA GEMINI LIVE NATIVE AUDIO BAŞLAT & BİTİR
  // ---------------------------------------------------------------------------

  const handleStartChat = async () => {
    if (!user && isGuest) {
      openRegistrationGate(
        t(
          "speak_reg_gate_live",
          "AI Speaking Studio ile canlı konuşma pratiği yapmak için ücretsiz hesabını oluştur."
        )
      );
      return;
    }
    if (user && !isPro && dailySpeakingUsed >= 1) {
      setProCheckoutReason(
        t(
          "speak_free_1session_limit",
          "Ücretsiz planda günlük 1 Speaking Studio seansı hakkınızı kullandınız. PRO'ya geçerek sınırsız pratik yapabilirsiniz."
        )
      );
      setIsProCheckoutOpen(true);
      return;
    }

    cleanupLiveSession();
    const mySessionId = ++liveSessionIdRef.current;

    setMicError(null);
    setIsConnecting(true);
    setIsThinking(true);
    setUserTranscript("");
    setAiMessage("");
    liveUserTurnRef.current = "";
    liveAiTurnRef.current = "";

    const AudioContextClass =
      typeof window !== "undefined"
        ? window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
        : null;

    if (!AudioContextClass || !navigator?.mediaDevices?.getUserMedia) {
      setIsConnecting(false);
      setIsThinking(false);
      setMicError(
        t(
          "speak_browser_unsupported",
          "Tarayıcınız canlı mikrofon akışını desteklemiyor. Lütfen güncel Chrome, Edge veya Safari kullanın."
        )
      );
      return;
    }

    // FAZ 1: Mobil (iOS/Android) tarayıcı kilidini kullanıcı dokunuşu içinde hemen aç
    let captureCtx: AudioContext;
    let playbackCtx: AudioContext;
    try {
      captureCtx = new AudioContextClass();
      playbackCtx = new AudioContextClass();
      captureCtxRef.current = captureCtx;
      playbackCtxRef.current = playbackCtx;
      await Promise.all([captureCtx.resume(), playbackCtx.resume()]);
    } catch {
      cleanupLiveSession();
      setMicError(t("speak_audio_init_failed", "Ses motoru başlatılamadı, lütfen tekrar deneyin."));
      return;
    }

    // FAZ 3: Hoparlör yankısını donanımsal olarak bastıran mikrofon izni
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      if (liveSessionIdRef.current !== mySessionId) {
        stream.getTracks().forEach((tr) => tr.stop());
        return;
      }
      mediaStreamRef.current = stream;
    } catch {
      cleanupLiveSession();
      setMicError(
        t("speak_mic_denied", "Mikrofon erişimi engellendi, lütfen tarayıcı iznini açın.")
      );
      return;
    }

    if (user && !isPro) {
      const nextCount = dailySpeakingUsed + 1;
      setDailySpeakingUsed(nextCount);
      if (typeof window !== "undefined") {
        const today = new Date().toISOString().slice(0, 10);
        try {
          localStorage.setItem(`vocaship_speaking_daily_${today}`, String(nextCount));
        } catch {}
      }
    }

    setSessionState("active");
    sessionStateRef.current = "active";
    updateDialogue([]);
    setSessionArchive([]);
    sessionArchiveRef.current = [];
    setSessionSeconds(0);

    // Güvenli WS_BASE Oluşturma (https -> wss, http -> ws)
    const rawApi = (process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");
    const wsBase = rawApi.replace(/^https:\/\//, "wss://").replace(/^http:\/\//, "ws://");

    // WebSocket Query Parametreleri (Seçili Nöral Mentor + en-US Dil Kilidi + Seviye Kilidi + Story Context)
    const wsParams = new URLSearchParams();
    wsParams.set("voice_id", activeVoiceOption.id);
    wsParams.set("mentor_name", activeVoiceName);
    wsParams.set("language", "en-US");
    wsParams.set("persona_id", activeVoiceOption.id);
    wsParams.set("persona", activeVoiceOption.id);
    wsParams.set("level", activeLevel);
    if (isExplicitStoryMode && activeStoryTitle && storyContext) {
      const compactStory = {
        title: activeStoryTitle,
        level: activeLevel,
        snippet: (storyContext.snippet || storyContext.content || "").slice(0, 450),
        target_words: targetWordsList,
      };
      wsParams.set("story_context", JSON.stringify(compactStory));
    }

    // -------------------------------------------------------------------------
    // ZERO-ERROR HİBRİT YEDEK HAT (Live WS açılamazsa sessizce devreye girer)
    // -------------------------------------------------------------------------
    let hybridActivated = false;

    const activateHybridFallback = (reasonDetail: string) => {
      if (hybridActivated || liveSessionIdRef.current !== mySessionId) return;
      if (sessionStateRef.current !== "active") return;
      hybridActivated = true;
      connectionModeRef.current = "hybrid";

      console.warn("[Speaking Live WS] Switching seamlessly to hybrid voice pipeline. Detail:", reasonDetail);

      if (liveWsConnectTimerRef.current) {
        clearTimeout(liveWsConnectTimerRef.current);
        liveWsConnectTimerRef.current = null;
      }

      // Live WebSocket ve PCM worklet'i kapat; mevcut mikrofon stream'ini koru
      if (wsRef.current) {
        try {
          wsRef.current.onopen = null;
          wsRef.current.onmessage = null;
          wsRef.current.onerror = null;
          wsRef.current.onclose = null;
          wsRef.current.close();
        } catch {}
        wsRef.current = null;
      }
      if (workletNodeRef.current) {
        try {
          workletNodeRef.current.port.onmessage = null;
          workletNodeRef.current.disconnect();
        } catch {}
        workletNodeRef.current = null;
      }
      if (scriptProcessorRef.current) {
        try {
          scriptProcessorRef.current.onaudioprocess = null;
          scriptProcessorRef.current.disconnect();
        } catch {}
        scriptProcessorRef.current = null;
      }

      setMicError(null);
      setIsConnecting(false);
      stopAiPlayback();

      const hybridVoice = activeVoiceOption.id;

      // Ses seviyesi + doğal 2.2s sessizlik tespiti için AnalyserNode kur
      let analyser: AnalyserNode | null = null;
      try {
        if (captureCtx.state === "suspended") {
          void captureCtx.resume();
        }
        const srcNode = micSourceRef.current || captureCtx.createMediaStreamSource(stream);
        micSourceRef.current = srcNode;
        analyser = captureCtx.createAnalyser();
        analyser.fftSize = 1024;
        srcNode.connect(analyser);
        hybridAnalyserRef.current = analyser;
      } catch {}

      const stopHybridRecording = () => {
        if (hybridVadIntervalRef.current) {
          clearInterval(hybridVadIntervalRef.current);
          hybridVadIntervalRef.current = null;
        }
        hybridManualFlushRef.current = null;
        if (hybridRecorderRef.current) {
          try {
            hybridRecorderRef.current.onstop = null;
            hybridRecorderRef.current.ondataavailable = null;
            if (hybridRecorderRef.current.state !== "inactive") {
              hybridRecorderRef.current.stop();
            }
          } catch {}
          hybridRecorderRef.current = null;
        }
        setIsListening(false);
        setMicVolume(0);
      };

      const speakHybridTts = (textToSpeak: string) => {
        const cleanText = (textToSpeak || "").trim();
        if (!cleanText || liveSessionIdRef.current !== mySessionId) return;

        stopHybridRecording();
        isAiSpeakingRef.current = true;
        setIsAiSpeaking(true);
        setIsThinking(false);

        if (hybridAbortRef.current) {
          try {
            hybridAbortRef.current.abort();
          } catch {}
        }
        if (hybridAudioRef.current) {
          try {
            hybridAudioRef.current.onended = null;
            hybridAudioRef.current.onerror = null;
            hybridAudioRef.current.pause();
            hybridAudioRef.current.src = "";
          } catch {}
          hybridAudioRef.current = null;
        }

        const controller = new AbortController();
        hybridAbortRef.current = controller;
        const timeoutId = setTimeout(() => controller.abort(), 12000);
        const ttsUrl = buildNeuralTtsStreamUrl(rawApi, cleanText, hybridVoice);

        const resumeListeningAfterAudio = () => {
          if (liveSessionIdRef.current !== mySessionId) return;
          isAiSpeakingRef.current = false;
          setIsAiSpeaking(false);
          setTimeout(() => {
            if (
              liveSessionIdRef.current === mySessionId &&
              connectionModeRef.current === "hybrid" &&
              sessionStateRef.current === "active" &&
              !isAiSpeakingRef.current
            ) {
              startHybridRecording();
            }
          }, 350);
        };

        fetch(ttsUrl, { signal: controller.signal })
          .then(async (res) => {
            clearTimeout(timeoutId);
            if (liveSessionIdRef.current !== mySessionId) return;
            if (!res.ok) throw new Error(`TTS HTTP ${res.status}`);
            const blob = await res.blob();
            if (liveSessionIdRef.current !== mySessionId) return;
            if (!blob || blob.size === 0) throw new Error("Empty TTS audio");

            const objUrl = URL.createObjectURL(blob);
            const audio = new Audio(objUrl);
            hybridAudioRef.current = audio;

            audio.onended = () => {
              URL.revokeObjectURL(objUrl);
              resumeListeningAfterAudio();
            };
            audio.onerror = () => {
              URL.revokeObjectURL(objUrl);
              resumeListeningAfterAudio();
            };
            await audio.play();
          })
          .catch((ttsErr) => {
            clearTimeout(timeoutId);
            console.warn("[Speaking Hybrid TTS] Stream unavailable:", ttsErr);
            resumeListeningAfterAudio();
          });
      };

      const processHybridAudioTurn = async (audioBlob: Blob, mimeType: string) => {
        if (liveSessionIdRef.current !== mySessionId) return;
        setIsThinking(true);
        setIsListening(false);

        try {
          const ext = mimeType.includes("mp4") ? "m4a" : mimeType.includes("ogg") ? "ogg" : "webm";
          const formData = new FormData();
          formData.append("file", audioBlob, `clip.${ext}`);
          formData.append("language", "en-US");

          const txRes = await resilientFetch(`${rawApi}/api/v1/speaking/transcribe`, {
            method: "POST",
            body: formData,
            timeoutMs: 20000,
            retries: 0,
          });
          if (liveSessionIdRef.current !== mySessionId) return;

          let transcriptText = "";
          if (txRes.ok) {
            const txJson = await txRes.json();
            transcriptText = String(txJson?.transcript || "").trim();
          }

          if (!transcriptText) {
            setIsThinking(false);
            startHybridRecording();
            return;
          }

          setUserTranscript(transcriptText);
          const nowTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          const nextDialogue: DialogueTurn[] = [
            ...dialogueRef.current,
            { role: "user", message: transcriptText, timestamp: nowTime },
          ];
          updateDialogue(nextDialogue);
          addToSessionArchive({ speaker: "Sen", text: transcriptText, timestamp: nowTime });

          const formattedHistory = nextDialogue.map((d) => ({
            role: d.role,
            message: d.message,
            content: d.message,
          }));

          const respondRes = await resilientFetch(`${rawApi}/api/v1/speaking/respond`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            timeoutMs: 30000,
            retries: 1,
            body: JSON.stringify({
              user_message: transcriptText,
              message: transcriptText,
              transcript: transcriptText,
              user_transcript: transcriptText,
              scenario_id: activeStoryTitle ? "story_debate" : "casual_coffee",
              history: formattedHistory,
              conversation_history: formattedHistory,
              persona: activeVoiceOption.id,
              voice_id: activeVoiceOption.id,
              mentor_name: activeVoiceName,
              language: "en-US",
              target_level: activeLevel,
              level: activeLevel,
              story_context: activeStoryTitle
                ? {
                    title: activeStoryTitle,
                    level: activeLevel,
                    snippet: (storyContext?.snippet || storyContext?.content || "").slice(0, 600),
                    content: (storyContext?.content || storyContext?.snippet || "").slice(0, 600),
                    target_words: targetWordsList,
                    target_vocabulary: targetWordsList,
                  }
                : null,
              conversation_mode: activeStoryTitle ? "story_debate" : "casual",
            }),
          });

          if (liveSessionIdRef.current !== mySessionId) return;
          if (!respondRes.ok) {
            throw new Error(`Respond HTTP ${respondRes.status}`);
          }

          const respData = await respondRes.json();
          const replyText = String(
            respData.assistant_reply ||
              respData.reply_message ||
              respData.reply ||
              respData.response ||
              ""
          ).trim();

          const incomingHints =
            Array.isArray(respData.hints) && respData.hints.length >= 2
              ? ([String(respData.hints[0] || "").trim(), String(respData.hints[1] || "").trim()] as [string, string])
              : buildContextualHints(replyText, activeStoryTitle, activeLevel, nextDialogue.length + 1);
          pendingBackendHintsRef.current = incomingHints;
          applyFreshHints(incomingHints);

          if (replyText) {
            const replyTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
            const withAi: DialogueTurn[] = [
              ...nextDialogue,
              { role: "assistant", message: replyText, timestamp: replyTime },
            ];
            updateDialogue(withAi);
            setAiMessage(replyText);
            addToSessionArchive({ speaker: "AI", text: replyText, timestamp: replyTime });
            speakHybridTts(replyText);
          } else {
            setIsThinking(false);
            startHybridRecording();
          }
        } catch (turnErr) {
          console.warn("[Speaking Hybrid Turn] Error:", turnErr);
          if (liveSessionIdRef.current === mySessionId) {
            setIsThinking(false);
            startHybridRecording();
          }
        }
      };

      const startHybridRecording = () => {
        if (
          liveSessionIdRef.current !== mySessionId ||
          connectionModeRef.current !== "hybrid" ||
          sessionStateRef.current !== "active" ||
          isAiSpeakingRef.current
        ) {
          return;
        }
        if (typeof MediaRecorder === "undefined") {
          setIsListening(false);
          return;
        }

        stopHybridRecording();

        const mime = pickSupportedRecorderMime();
        let recorder: MediaRecorder;
        try {
          recorder = mime
            ? new MediaRecorder(stream, { mimeType: mime })
            : new MediaRecorder(stream);
        } catch {
          recorder = new MediaRecorder(stream);
        }

        const chunks: BlobPart[] = [];
        let hasSpoken = false;
        let speechStartedAt = 0;
        let lastSpeechAt = 0;
        const startedAt = Date.now();
        let flushed = false;

        const finishClip = () => {
          if (flushed) return;
          flushed = true;
          if (hybridVadIntervalRef.current) {
            clearInterval(hybridVadIntervalRef.current);
            hybridVadIntervalRef.current = null;
          }
          hybridManualFlushRef.current = null;
          if (recorder.state !== "inactive") {
            try {
              recorder.stop();
            } catch {}
          }
        };

        hybridManualFlushRef.current = () => {
          hasSpoken = true;
          finishClip();
        };

        recorder.ondataavailable = (ev: BlobEvent) => {
          if (ev.data && ev.data.size > 0) {
            chunks.push(ev.data);
          }
        };

        recorder.onstop = () => {
          if (liveSessionIdRef.current !== mySessionId || connectionModeRef.current !== "hybrid") {
            return;
          }
          setIsListening(false);
          setMicVolume(0);
          const actualMime = recorder.mimeType || mime || "audio/webm";
          const blob = new Blob(chunks, { type: actualMime });
          if (!hasSpoken || blob.size < 900) {
            startHybridRecording();
            return;
          }
          void processHybridAudioTurn(blob, actualMime);
        };

        hybridRecorderRef.current = recorder;
        recorder.start(250);
        setIsListening(true);

        const timeData = analyser ? new Uint8Array(analyser.fftSize) : null;
        hybridVadIntervalRef.current = setInterval(() => {
          if (liveSessionIdRef.current !== mySessionId || connectionModeRef.current !== "hybrid") {
            finishClip();
            return;
          }
          const now = Date.now();
          let rms = 0;
          if (analyser && timeData) {
            analyser.getByteTimeDomainData(timeData);
            let sum = 0;
            for (let i = 0; i < timeData.length; i++) {
              const v = (timeData[i] - 128) / 128;
              sum += v * v;
            }
            rms = Math.sqrt(sum / timeData.length);
            setMicVolume(Math.min(100, Math.round(rms * 420)));
          }

          if (rms > 0.022) {
            if (!hasSpoken) speechStartedAt = now;
            hasSpoken = true;
            lastSpeechAt = now;
          }

          // Cümle ortası 2-3sn duraksamalarda söz kesmeden doğal bitiş tespiti
          const speechDuration = hasSpoken ? now - speechStartedAt : 0;
          const silenceDuration = hasSpoken ? now - lastSpeechAt : 0;
          if (hasSpoken && speechDuration >= 500 && silenceDuration >= 2200) {
            finishClip();
          } else if (now - startedAt >= 25000) {
            finishClip();
          }
        }, 80);
      };

      hybridStartRecordingRef.current = startHybridRecording;
      hybridSpeakRef.current = speakHybridTts;

      // Oturumda henüz açılış yapılmadıysa karakter hemen karşılama cümlesiyle başlasın
      if (dialogueRef.current.length === 0) {
        const firstLine = openingGreeting;
        const nowTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        setAiMessage(firstLine);
        updateDialogue([{ role: "assistant", message: firstLine, timestamp: nowTime }]);
        addToSessionArchive({ speaker: "AI", text: firstLine, timestamp: nowTime });
        speakHybridTts(firstLine);
      } else {
        startHybridRecording();
      }
    };

    connectionModeRef.current = "live";
    let receivedConnected = false;
    const wsUrl = `${wsBase}/api/v1/speaking/ws/live-speaking?${wsParams.toString()}`;
    const ws = new WebSocket(wsUrl);
    ws.binaryType = "arraybuffer";
    wsRef.current = ws;

    // 8 saniye içinde Gemini Live el sıkışması tamamlanmazsa sessizce hibrit hatta geç
    liveWsConnectTimerRef.current = setTimeout(() => {
      if (!receivedConnected && liveSessionIdRef.current === mySessionId) {
        activateHybridFallback("Gemini Live handshake timed out (8s)");
      }
    }, 8000);

    const handleFloatAudioFrame = (floatData: Float32Array) => {
      if (liveSessionIdRef.current !== mySessionId || connectionModeRef.current !== "live") return;
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;

      // Canlı RMS ses seviyesi ölçümü
      let sumSq = 0;
      for (let i = 0; i < floatData.length; i++) {
        sumSq += floatData[i] * floatData[i];
      }
      const rms = Math.sqrt(sumSq / Math.max(1, floatData.length));
      const scaledVol = Math.min(100, Math.round(rms * 420));
      setMicVolume((prev) => (Math.abs(prev - scaledVol) > 2 ? scaledVol : prev));

      // Yankı izolasyonu: AI konuşurken çok zayıf hoparlör sızıntısını sessizle, gerçek insan sesinde (barge-in) anında aktar
      if (isAiSpeakingRef.current && rms < 0.015) {
        const silentOut = new Int16Array(Math.max(1, Math.floor((floatData.length * 16000) / captureCtx.sampleRate)));
        wsRef.current.send(silentOut.buffer);
        return;
      }

      const pcm16 = downsampleTo16kInt16(floatData, captureCtx.sampleRate);
      if (pcm16.length > 0) {
        wsRef.current.send(pcm16.buffer);
      }
    };

    const startMicPipeline = async () => {
      if (liveSessionIdRef.current !== mySessionId || connectionModeRef.current !== "live") return;
      const source = captureCtx.createMediaStreamSource(stream);
      micSourceRef.current = source;

      const silentGain = captureCtx.createGain();
      silentGain.gain.value = 0;
      silentGainRef.current = silentGain;

      if (captureCtx.audioWorklet) {
        try {
          const blobUrl = createMicWorkletBlobUrl();
          workletBlobUrlRef.current = blobUrl;
          await captureCtx.audioWorklet.addModule(blobUrl);
          if (liveSessionIdRef.current !== mySessionId || connectionModeRef.current !== "live") return;

          const workletNode = new AudioWorkletNode(captureCtx, "vocaship-pcm-processor");
          workletNodeRef.current = workletNode;
          workletNode.port.onmessage = (event: MessageEvent<Float32Array>) => {
            if (event.data instanceof Float32Array) {
              handleFloatAudioFrame(event.data);
            }
          };
          source.connect(workletNode);
          workletNode.connect(silentGain);
          silentGain.connect(captureCtx.destination);
          return;
        } catch {
          // Worklet desteklenmiyorsa ScriptProcessorNode yedek hattına geç
        }
      }

      const processor = captureCtx.createScriptProcessor(4096, 1, 1);
      scriptProcessorRef.current = processor;
      processor.onaudioprocess = (ev: AudioProcessingEvent) => {
        const inputData = ev.inputBuffer.getChannelData(0);
        handleFloatAudioFrame(inputData);
      };
      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(captureCtx.destination);
    };

    ws.onopen = () => {
      if (liveSessionIdRef.current !== mySessionId || connectionModeRef.current !== "live") {
        ws.close();
        return;
      }
      void startMicPipeline();
    };

    ws.onmessage = (event: MessageEvent) => {
      if (liveSessionIdRef.current !== mySessionId || connectionModeRef.current !== "live") return;
      if (typeof event.data !== "string") return;

      let msg: any;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      switch (msg.type) {
        case "connected": {
          receivedConnected = true;
          if (liveWsConnectTimerRef.current) {
            clearTimeout(liveWsConnectTimerRef.current);
            liveWsConnectTimerRef.current = null;
          }
          setIsConnecting(false);
          setIsListening(true);
          setIsThinking(true);
          setMicError(null);
          const startGreetingPrompt = activeStoryTitle
            ? `Your name is ${activeVoiceName}. Greet me warmly at ${activeLevel} English level and start discussing the story "${activeStoryTitle}" with this engaging opening question in English: ${openingGreeting}`
            : `Your name is ${activeVoiceName}. Greet me warmly in 1-2 short natural English sentences at ${activeLevel} level and ask an inviting question about my day, plans, or projects.`;
          try {
            ws.send(
              JSON.stringify({
                type: "start",
                language: "en-US",
                voice_id: activeVoiceOption.id,
                mentor_name: activeVoiceName,
                greeting: startGreetingPrompt,
              })
            );
          } catch {}
          break;
        }

        case "audio": {
          if (msg.data) {
            commitLiveUserTurn();
            schedulePcmPlayback(String(msg.data), Number(msg.sample_rate) || 24000);
          }
          break;
        }

        case "input_transcription": {
          const piece = String(msg.text || "");
          if (piece) {
            if (liveAiTurnRef.current.trim()) {
              commitLiveAiTurn();
            }
            liveUserTurnRef.current = mergeStreamingTranscript(liveUserTurnRef.current, piece);
            setUserTranscript(liveUserTurnRef.current.trim());
          }
          break;
        }

        case "output_transcription": {
          const piece = String(msg.text || "");
          if (piece) {
            commitLiveUserTurn();
            liveAiTurnRef.current = mergeStreamingTranscript(liveAiTurnRef.current, piece);
            setAiMessage(liveAiTurnRef.current.trim());
          }
          break;
        }

        case "interrupted": {
          stopAiPlayback();
          commitLiveAiTurn();
          setIsThinking(false);
          break;
        }

        case "turn_complete": {
          commitLiveAiTurn();
          setIsThinking(false);
          break;
        }

        case "error": {
          const detail = String(msg.detail || msg.message || "Gemini Live server error");
          activateHybridFallback(detail);
          break;
        }

        default:
          break;
      }
    };

    ws.onerror = (ev) => {
      if (liveSessionIdRef.current !== mySessionId) return;
      console.warn("[Speaking Live WS] Socket error event:", ev);
      activateHybridFallback("WebSocket connection error");
    };

    ws.onclose = (ev) => {
      if (liveSessionIdRef.current !== mySessionId) return;
      if (connectionModeRef.current === "live" && sessionStateRef.current === "active") {
        activateHybridFallback(`WebSocket closed (code=${ev.code}, reason=${ev.reason || "none"})`);
      }
    };
  };

  const handleEndChat = async () => {
    if (isGeneratingSummary) return;

    // Kapanmadan önce akıştaki son yarım tur metinlerini diyaloga ekle
    commitLiveUserTurn();
    commitLiveAiTurn();

    cleanupLiveSession();

    if (typeof window !== "undefined") {
      try {
        sessionStorage.removeItem("vocaship_active_story_context");
      } catch {}
    }

    const userTurnCount = dialogueRef.current.filter((d) => d.role === "user").length;
    if (userTurnCount >= 3) {
      rewardSpeakingSessionComplete(userTurnCount);
    }

    const turnsToSave: SessionArchiveTurn[] =
      sessionArchiveRef.current.length > 0
        ? sessionArchiveRef.current
        : dialogueRef.current.map((d) => ({
            speaker: d.role === "assistant" ? ("AI" as const) : ("Sen" as const),
            text: d.message,
            timestamp:
              d.timestamp ||
              new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          }));

    if (typeof window !== "undefined" && turnsToSave.length > 0) {
      try {
        const archiveKey = getScopedKey("vocaship_speaking_archives", user?.id);
        const existingRaw = localStorage.getItem(archiveKey);
        const existing = existingRaw ? JSON.parse(existingRaw) : [];
        const newEntry = {
          id: Date.now().toString(),
          title: activeStoryTitle
            ? t("speak_story_discussion_title", "Hikaye Tartışması: {title}", {
                title: activeStoryTitle,
              })
            : `${activeVoiceName} Speaking`,
          created_at: new Date().toISOString(),
          turns: turnsToSave,
        };
        localStorage.setItem(
          archiveKey,
          JSON.stringify([newEntry, ...(Array.isArray(existing) ? existing : [])])
        );
      } catch {}
    }

    saveSpeakingArchiveSession({
      user_id: user?.id,
      session_title: activeStoryTitle
        ? t("speak_story_discussion_title", "Hikaye Tartışması: {title}", {
            title: activeStoryTitle,
          })
        : `${activeVoiceName} Speaking`,
      transcript: dialogueRef.current.map((d) => ({
        sender: d.role === "assistant" ? ("ai" as const) : ("user" as const),
        text: d.message,
        timestamp: d.timestamp,
      })),
      metrics: {
        fluency: 92,
        vocabulary: 90,
        grammar: 90,
        overall_score: 91,
        level: activeLevel,
      },
    }).catch(() => {});

    setIsGeneratingSummary(true);
    setWordsSavedStatus(null);

    const userLines = dialogueRef.current
      .filter((d) => d.role === "user" && d.message.trim())
      .map((d) => d.message.trim());
    const longestUser =
      [...userLines].sort((a, b) => b.length - a.length)[0] ||
      "I enjoyed practicing English today.";

    const localFallbackSummary: SpeakingSummaryData = {
      session_title: activeStoryTitle
        ? `Discussing ${activeStoryTitle.slice(0, 24)}`
        : "Everyday English Chat",
      fluency_score: Math.min(94, Math.max(74, 75 + userLines.length * 4)),
      coach_feedback: t(
        "speak_coach_fallback",
        "Konuşma pratiğine aktif olarak katılman harika! Her oturumda cümlelerin daha akıcı ve doğal hale geliyor."
      ),
      golden_sentence: {
        original: longestUser,
        improved: `Honestly, ${longestUser.charAt(0).toLowerCase() + longestUser.slice(1)}`,
        reason_tr: t(
          "speak_golden_reason_fallback",
          "Cümleye 'Honestly' gibi doğal bir konuşma bağlacı eklemek akıcılığı artırır."
        ),
      },
      extracted_words: [],
    };

    try {
      const [summaryRes] = await Promise.all([
        resilientFetch(`${API_BASE}/api/v1/speaking/evaluate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: dialogueRef.current,
            target_level: activeLevel,
            story_title: activeStoryTitle,
            native_lang: language || "tr",
            ui_lang: language || "tr",
          }),
        }).catch(() => null),
        loadFoldersAndDecks(),
      ]);

      let finalSummary: SpeakingSummaryData = localFallbackSummary;
      let rawVocabList: Array<{
        word: string;
        turkish_meaning: string;
        example_sentence: string;
      }> = [];

      if (summaryRes && summaryRes.ok) {
        const data = await summaryRes.json();
        if (data && data.session_title) {
          finalSummary = data;
          const incoming = Array.isArray(data.extracted_words)
            ? data.extracted_words
            : Array.isArray(data.vocabulary)
            ? data.vocabulary
            : [];
          rawVocabList = incoming
            .map((w: Record<string, unknown>) => ({
              word: String(w?.word || "").trim().toLowerCase(),
              turkish_meaning: String(
                w?.turkish_meaning || w?.translation || w?.meaning || ""
              ).trim(),
              example_sentence: String(
                w?.example_sentence || w?.example || ""
              ).trim(),
            }))
            .filter(
              (w: { word: string }) =>
                w.word.length >= 4 &&
                !PROPER_NOUN_AND_TITLE_EXCLUSIONS.has(w.word) &&
                !SPEAKING_VOCAB_STOP_WORDS.has(w.word)
            );
        }
      }

      // Eksik/yer tutucu anlama sahip veya boş dönen kelimeleri paralel gerçek çeviriyle tamamla
      const candidateFallback =
        rawVocabList.length > 0
          ? rawVocabList
          : extractCandidateSessionWords(dialogueRef.current).map((c) => ({
              word: c.word,
              turkish_meaning: "",
              example_sentence: c.example_sentence,
            }));

      const activeUiLang = language || "tr";
      const resolvedWordsRaw = await Promise.all(
        candidateFallback.map(async (item) => {
          if (!isPlaceholderTurkishMeaning(item.turkish_meaning, item.word)) {
            return item;
          }
          const realMeaning = await fetchRealTurkishMeaning(
            item.word,
            API_BASE,
            activeUiLang
          );
          if (!realMeaning) return null;
          return {
            word: item.word,
            turkish_meaning: realMeaning,
            example_sentence: item.example_sentence,
          };
        })
      );

      const verifiedWords = resolvedWordsRaw
        .filter(
          (w): w is { word: string; turkish_meaning: string; example_sentence: string } =>
            Boolean(w && w.word && w.turkish_meaning)
        )
        .slice(0, 5);

      finalSummary = {
        ...finalSummary,
        extracted_words: verifiedWords,
      };

      const initialChecks: Record<string, boolean> = {};
      for (const w of finalSummary.extracted_words || []) {
        if (w.word) initialChecks[w.word] = true;
      }
      setSelectedSummaryWords(initialChecks);
      setSummaryModalData(finalSummary);
    } finally {
      setIsGeneratingSummary(false);
    }
  };

  useEffect(() => {
    endChatRef.current = handleEndChat;
  });

  // Altın Cümle önizlemesini saf nöral TTS (MP3) ile seslendir
  const speakSentencePreview = (text: string) => {
    const clean = (text || "").trim();
    if (!clean || typeof window === "undefined") return;
    if (previewAudioRef.current) {
      try {
        previewAudioRef.current.pause();
        previewAudioRef.current.src = "";
      } catch {}
    }
    const url = buildNeuralTtsStreamUrl(API_BASE, clean, activeVoiceId);
    const audio = new Audio(url);
    previewAudioRef.current = audio;
    audio.play().catch(() => {});
  };

  const handleSaveSessionWords = async () => {
    if (!summaryModalData || isSavingWords) return;
    const chosenWords = (summaryModalData.extracted_words || []).filter(
      (w) =>
        selectedSummaryWords[w.word] &&
        !isPlaceholderTurkishMeaning(w.turkish_meaning, w.word)
    );
    if (chosenWords.length === 0) {
      setWordsSavedStatus({
        type: "error",
        text: t("speak_pick_at_least_one", "Lütfen geçerli anlamı olan en az bir kelime seçin."),
      });
      return;
    }

    const authToken = getBearerToken();
    if (!authToken) {
      setWordsSavedStatus({
        type: "error",
        text: t(
          "speak_auth_required_save",
          "Kelimeleri desteye kaydetmek için oturum açmanız gerekiyor."
        ),
      });
      return;
    }

    const authHeaders: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${authToken}`,
    };

    setIsSavingWords(true);
    setWordsSavedStatus(null);
    try {
      let targetDeckId = selectedTargetDeckId;
      let targetDeckTitle = "";
      let targetDeckFolderId: string | null = selectedFolderId || null;

      if (!targetDeckId || targetDeckId === "__new__") {
        const createRes = await resilientFetch(`${API_BASE}/api/v1/decks`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({
            title: "Speaking Practice",
            description: "Speaking Lounge Vocabulary",
            folder_id: selectedFolderId || null,
          }),
        });
        if (!createRes.ok) {
          let errDetail = `HTTP ${createRes.status}`;
          try {
            const errJson = await createRes.json();
            if (errJson?.detail) errDetail = String(errJson.detail);
          } catch {}
          throw new Error(errDetail);
        }
        const createdDeck = await createRes.json();
        targetDeckId = createdDeck.id;
        targetDeckTitle = createdDeck.title || "Speaking Practice";
        targetDeckFolderId = createdDeck.folder_id || selectedFolderId || null;
        setUserDecks((prev) => [createdDeck, ...prev]);
        setSelectedTargetDeckId(createdDeck.id);
      } else {
        const matchedDeck = userDecks.find((d) => d.id === targetDeckId);
        targetDeckTitle = matchedDeck?.title || t("speak_default_deck", "Deste");
        targetDeckFolderId = matchedDeck?.folder_id || selectedFolderId || null;
      }

      let savedCount = 0;
      let lastCardError = "";
      for (const item of chosenWords) {
        const res = await resilientFetch(`${API_BASE}/api/v1/decks/cards`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({
            deck_id: targetDeckId,
            word: item.word,
            phonetic: null,
            meanings: [
              {
                part_of_speech: "",
                translation: item.turkish_meaning,
                definition: item.turkish_meaning,
              },
            ],
            example_sentences: item.example_sentence
              ? [{ en: item.example_sentence, tr: "" }]
              : [],
            collocations: [],
            target_lang: "en",
            native_lang: language || "tr",
          }),
        });
        if (res.ok) {
          savedCount++;
        } else {
          try {
            const errJson = await res.json();
            lastCardError = errJson?.detail
              ? String(errJson.detail)
              : `HTTP ${res.status}`;
          } catch {
            lastCardError = `HTTP ${res.status}`;
          }
        }
      }

      if (savedCount > 0) {
        const resolvedFolderName = targetDeckFolderId
          ? folderNameById.get(String(targetDeckFolderId)) || t("speak_default_folder", "Klasör")
          : t("speak_default_general", "Genel");
        setWordsSavedStatus({
          type: "success",
          text: t(
            "speak_words_saved_toast",
            "✓ {count} kelime [{folder} → {deck}] içine kaydedildi!"
          )
            .replace("{count}", String(savedCount))
            .replace("{folder}", resolvedFolderName)
            .replace("{deck}", targetDeckTitle),
        });
        if (typeof window !== "undefined") {
          window.dispatchEvent(new Event("vocaship-decks-updated"));
        }
      } else {
        setWordsSavedStatus({
          type: "error",
          text:
            lastCardError ||
            t("speak_words_save_failed", "Kelimeler kaydedilemedi, lütfen tekrar deneyin."),
        });
      }
    } catch (err) {
      const errMsg =
        err instanceof Error && err.message
          ? err.message
          : t("speak_deck_connect_error", "Desteye bağlanırken bir hata oluştu.");
      setWordsSavedStatus({
        type: "error",
        text: errMsg,
      });
    } finally {
      setIsSavingWords(false);
    }
  };

  const handleResetFromSummaryModal = () => {
    setSummaryModalData(null);
    setWordsSavedStatus(null);
    updateDialogue([]);
    setSessionArchive([]);
    sessionArchiveRef.current = [];
    setUserTranscript("");
    setAiMessage("");
    liveUserTurnRef.current = "";
    liveAiTurnRef.current = "";
    setSessionSeconds(0);
    setSessionState("idle");
    sessionStateRef.current = "idle";
  };

  const handleExitStoryMode = () => {
    if (typeof window !== "undefined") {
      sessionStorage.removeItem("vocaship_active_story_context");
      sessionStorage.removeItem("active_story_context");
    }
    setStoryContext(null);
    setStoryOpeningQuestion("");
    router.replace("/speaking");
  };

  // Sıra AI'ya geçtiğinde HINT 1 & HINT 2'yi yenile
  useEffect(() => {
    if (!prevAiSpeakingRef.current && isAiSpeaking) {
      const backendPair = pendingBackendHintsRef.current;
      pendingBackendHintsRef.current = null;
      applyFreshHints(backendPair);
    }
    prevAiSpeakingRef.current = isAiSpeaking;
  }, [isAiSpeaking, applyFreshHints]);

  const activeStarterPhrases = currentHints;
  void hintIndex;

  const isAvatarImageUrl =
    syncedProfile.avatarUrl.startsWith("http") ||
    syncedProfile.avatarUrl.startsWith("/");

  const renderMentorSelector = (inBanner = false) => (
    <div
      data-avatar-state={isAiSpeaking ? "speaking" : isListening ? "listening" : "idle"}
      title={t("speak_select_mentor", "Nöral Mentor Seç")}
      className={`relative flex items-center gap-1.5 pl-1.5 pr-2.5 py-1.5 sm:py-1 rounded-full border backdrop-blur-md transition-all duration-300 cursor-pointer shrink-0 whitespace-nowrap ${
        isAiSpeaking
          ? "bg-indigo-600/25 border-indigo-400/70 shadow-lg shadow-indigo-500/35 ring-2 ring-indigo-400/50 scale-[1.03]"
          : inBanner
          ? "bg-slate-800/85 hover:bg-slate-700 border-slate-700/80 text-slate-100"
          : isDark
          ? "bg-slate-900/90 hover:border-indigo-400/60 border-slate-700/80"
          : "bg-white/95 hover:border-indigo-400 border-slate-300"
      }`}
    >
      <div
        className={`relative w-6 h-6 rounded-full overflow-hidden flex items-center justify-center shrink-0 border ${
          isAiSpeaking
            ? "border-indigo-300 animate-pulse"
            : inBanner || isDark
            ? "border-slate-700 bg-slate-800"
            : "border-slate-300 bg-slate-100"
        }`}
      >
        {activePersonaAvatar && !personaImgFailed ? (
          <img
            src={activePersonaAvatar}
            alt={activeVoiceName}
            onError={() => setPersonaImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <span className="text-sm leading-none">{activePersonaIcon}</span>
        )}
        {isAiSpeaking && (
          <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-slate-900 animate-ping" />
        )}
      </div>

      <span
        className={`text-xs font-bold leading-none ${
          inBanner || isDark ? "text-slate-100" : "text-slate-900"
        }`}
      >
        {activeVoiceName}
      </span>

      {isAiSpeaking && (
        <span className="inline-flex items-end gap-0.5 h-3" aria-hidden="true">
          <span className="w-0.5 h-2 bg-indigo-400 rounded-full animate-bounce" />
          <span
            className="w-0.5 h-3 bg-emerald-400 rounded-full animate-bounce"
            style={{ animationDelay: "120ms" }}
          />
          <span
            className="w-0.5 h-1.5 bg-cyan-400 rounded-full animate-bounce"
            style={{ animationDelay: "240ms" }}
          />
        </span>
      )}

      <ChevronDown
        className={`w-3.5 h-3.5 shrink-0 ${
          inBanner || isDark ? "text-slate-300" : "text-slate-600"
        }`}
        aria-hidden="true"
      />

      <select
        value={activeVoiceOption.id}
        onChange={(e) => {
          const nextVoice = e.target.value;
          setActiveVoiceId(nextVoice);
          setStoredNeuralVoice(nextVoice);
        }}
        aria-label={t("speak_select_mentor", "Nöral Mentor Seç")}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
      >
        {NEURAL_VOICES.map((v) => (
          <option
            key={v.id}
            value={v.id}
            className="bg-slate-900 text-slate-100"
          >
            {v.avatar} {getNeuralVoiceShortName(v.id)}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <div
      data-ocean-speaking="root"
      className={`h-[calc(100dvh-76px)] max-h-[calc(100dvh-76px)] w-full max-w-full overflow-hidden flex flex-col justify-between relative px-3 sm:px-4 py-3 pb-16 md:pb-3 select-none transition-colors duration-200 ${
        isDark ? "bg-[#0B0F19] text-slate-100" : "bg-[#dce3ec] text-slate-900"
      }`}
    >
      {/* 🌟 Arka Plan Ambient Radyal Işık Parıltısı */}
      <div
        className={`absolute inset-0 pointer-events-none transition-all duration-700 blur-[130px] ${
          isDark ? "opacity-40" : "opacity-25"
        } ${
          isAiSpeaking
            ? "bg-gradient-to-b from-blue-600/40 via-indigo-800/30 to-transparent"
            : isListening
            ? "bg-gradient-to-b from-emerald-700/40 via-teal-900/30 to-transparent"
            : isThinking || isConnecting
            ? "bg-gradient-to-b from-amber-700/30 via-indigo-900/30 to-transparent"
            : isDark
            ? "bg-gradient-to-b from-slate-900/30 via-slate-950 to-transparent"
            : "bg-gradient-to-b from-indigo-300/40 to-transparent"
        }`}
      />

      {/* ========================================================================= */}
      {/* STANDART SAYFA ÜST BAŞLIK ŞERİDİ (MASAÜSTÜNDE ARAÇ ÇUBUĞU BANNER İÇİNDE)   */}
      {/* ========================================================================= */}
      <div
        data-theme-preserve="dark"
        className="relative z-30 w-full mb-3 sm:mb-4 shrink-0 bg-[#0B1222] dark:bg-slate-900 border border-slate-800/80 rounded-2xl px-4 py-2.5 sm:px-5 sm:py-3 text-white shadow-xl flex items-center justify-between gap-3"
      >
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 flex items-center gap-2.5 min-w-0">
          <span className="text-xl sm:text-2xl leading-none shrink-0">🎙️</span>
          <span className="truncate">{t("nav_speaking_studio", "Konuşma Stüdyosu")}</span>
        </h1>

        {/* Masaüstü (lg+): Tüm araç çubuğu tek satırda sağda */}
        <div className="hidden lg:flex items-center gap-2 shrink-0">
          {activeStoryTitle && (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-violet-400/40 bg-violet-500/15 text-violet-200 text-xs font-medium whitespace-nowrap max-w-[160px]">
              <BookOpen className="w-3.5 h-3.5 shrink-0 text-violet-300" />
              <span className="truncate">{activeStoryTitle}</span>
              {isStoryLevelLocked && (
                <span className="px-1 py-0.5 rounded-full bg-violet-500/25 border border-violet-400/40 text-[10px] font-bold shrink-0">
                  🔒 {activeLevel}
                </span>
              )}
              <button
                type="button"
                onClick={handleExitStoryMode}
                className="ml-0.5 text-[10px] font-bold text-slate-300 hover:text-rose-300 cursor-pointer shrink-0"
              >
                ✕
              </button>
            </div>
          )}

          {user && !isPro && (
            <span
              data-testid="speaking-quota-badge"
              className="hidden xl:inline-flex px-2.5 py-1.5 rounded-full border border-slate-700/80 bg-slate-800/85 text-slate-200 text-[11px] font-bold whitespace-nowrap items-center gap-1 shrink-0"
            >
              {t("speak_free_quota_badge", "🆓 {left}/1 Seans • Maks. 3 dk", {
                left: Math.max(0, 1 - dailySpeakingUsed),
              })}
            </span>
          )}

          {/* Akış • Metin • Odak */}
          <div
            role="tablist"
            aria-label={t("speak_view_mode_aria", "Görünüm Modu")}
            className="inline-flex items-center p-0.5 rounded-full border border-slate-700/80 bg-slate-800/85 text-xs font-bold shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "flow"}
              onClick={() => setViewMode("flow")}
              className={`px-2.5 py-1 rounded-full flex items-center gap-1 whitespace-nowrap shrink-0 transition cursor-pointer ${
                viewMode === "flow"
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              <Radio className="w-3 h-3 shrink-0" />
              <span>{t("speak_mode_flow", "Akış")}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "text"}
              onClick={() => setViewMode("text")}
              className={`px-2.5 py-1 rounded-full flex items-center gap-1 whitespace-nowrap shrink-0 transition cursor-pointer ${
                viewMode === "text"
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              <MessageSquareText className="w-3 h-3 shrink-0" />
              <span>{t("speak_mode_text", "Metin")}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "focus"}
              onClick={() => setViewMode("focus")}
              className={`px-2.5 py-1 rounded-full flex items-center gap-1 whitespace-nowrap shrink-0 transition cursor-pointer ${
                viewMode === "focus"
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              <Headphones className="w-3 h-3 shrink-0" />
              <span>{t("speak_mode_focus", "Odak")}</span>
            </button>
          </div>

          {/* Mentor Seçici */}
          {renderMentorSelector(true)}

          {/* History */}
          <button
            type="button"
            onClick={() => {
              loadSavedArchives();
              setIsHistoryOpen(true);
            }}
            className="px-3 py-1.5 rounded-full bg-slate-800/85 hover:bg-slate-700 border border-slate-700/80 text-slate-100 text-xs font-semibold flex items-center gap-1.5 transition active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
          >
            <History className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
            <span>{t("speak_history", "📜 Geçmiş")}</span>
          </button>

          {/* Live Chat with Mentor */}
          <span className="inline-flex px-3 py-1.5 rounded-full bg-indigo-500/20 border border-indigo-400/40 text-indigo-200 hover:bg-indigo-500/30 text-[11px] font-bold items-center gap-1.5 whitespace-nowrap shrink-0 transition">
            {activeStoryTitle
              ? `📖 ${t("speak_story_badge", "{name} ile Hikaye Tartışması", {
                  name: activeVoiceName,
                })}`
              : `✨ ${t("speak_live_badge", "{name} ile Canlı Sohbet", {
                  name: activeVoiceName,
                })}`}
          </span>

          {/* Fullscreen (xl altında sadece ikon, xl+ ikon + yazı) */}
          <button
            type="button"
            onClick={toggleFullscreen}
            title={isFullscreen ? t("speak_exit_fullscreen", "Küçült") : t("speak_fullscreen", "Tam Ekran")}
            aria-label={isFullscreen ? t("speak_exit_fullscreen", "Küçült") : t("speak_fullscreen", "Tam Ekran")}
            className="px-2.5 xl:px-3 py-1.5 rounded-full bg-slate-800/85 hover:bg-slate-700 border border-slate-700/80 text-slate-100 text-xs font-semibold flex items-center gap-1.5 transition active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                <span className="hidden xl:inline">{t("speak_exit_fullscreen", "🗗 Küçült")}</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                <span className="hidden xl:inline">{t("speak_fullscreen", "⛶ Tam Ekran")}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* MOBİL ARAÇ ÇUBUĞU (< lg): 2 SATIRLI DÜZEN KORUNUR, MASAÜSTÜNDE GİZLİ      */}
      {/* ========================================================================= */}
      <header
        data-ocean-speaking="toolbar"
        className="lg:hidden relative z-30 w-full max-w-full flex flex-col gap-2 shrink-0"
      >
        {/* 1. Satır: Sol History | Sağ Mentor + Tam Ekran İkonu */}
        <div className="flex items-center justify-between gap-2 w-full min-w-0">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <button
              type="button"
              onClick={() => {
                loadSavedArchives();
                setIsHistoryOpen(true);
              }}
              className={`px-3 py-1.5 rounded-full border shadow-sm text-xs font-semibold flex items-center gap-1.5 backdrop-blur-md transition-all active:scale-95 cursor-pointer shrink-0 ${
                isDark
                  ? "bg-slate-900/85 hover:bg-slate-800 text-slate-200 border-slate-700/70"
                  : "bg-white/90 hover:bg-white text-slate-900 border-slate-200/80"
              }`}
            >
              <History className={`w-3.5 h-3.5 ${isDark ? "text-indigo-400" : "text-indigo-700"}`} />
              <span>{t("speak_history", "📜 Geçmiş")}</span>
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {renderMentorSelector(false)}
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? t("speak_exit_fullscreen", "Küçült") : t("speak_fullscreen", "Tam Ekran")}
              className={`p-2 rounded-full border shadow-sm flex items-center justify-center backdrop-blur-md transition-all active:scale-95 cursor-pointer shrink-0 ${
                isDark
                  ? "bg-slate-900/85 hover:bg-slate-800 text-slate-200 border-slate-700/70"
                  : "bg-white/90 hover:bg-white text-slate-900 border-slate-200/80"
              }`}
            >
              {isFullscreen ? (
                <Minimize2 className={`w-3.5 h-3.5 ${isDark ? "text-cyan-400" : "text-cyan-700"}`} />
              ) : (
                <Maximize2 className={`w-3.5 h-3.5 ${isDark ? "text-cyan-400" : "text-cyan-700"}`} />
              )}
            </button>
          </div>
        </div>

        {/* 2. Satır: Tam Genişlik Flow | Text | Focus */}
        <div className="flex items-center justify-end gap-2 w-full">
          <div
            role="tablist"
            aria-label={t("speak_view_mode_aria", "Görünüm Modu")}
            className={`grid grid-cols-3 w-full items-center p-0.5 rounded-full border backdrop-blur-md shadow-sm text-xs font-bold ${
              isDark
                ? "bg-slate-900/90 border-slate-700/80"
                : "bg-white/90 border-slate-300"
            }`}
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "flow"}
              onClick={() => setViewMode("flow")}
              className={`px-2.5 py-1.5 rounded-full flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition cursor-pointer ${
                viewMode === "flow"
                  ? "bg-indigo-600 text-white shadow-sm"
                  : isDark
                  ? "text-slate-400 hover:text-slate-200"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Radio className="w-3 h-3 shrink-0" />
              <span>{t("speak_mode_flow", "Akış")}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "text"}
              onClick={() => setViewMode("text")}
              className={`px-2.5 py-1.5 rounded-full flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition cursor-pointer ${
                viewMode === "text"
                  ? "bg-indigo-600 text-white shadow-sm"
                  : isDark
                  ? "text-slate-400 hover:text-slate-200"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <MessageSquareText className="w-3 h-3 shrink-0" />
              <span>{t("speak_mode_text", "Metin")}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "focus"}
              onClick={() => setViewMode("focus")}
              className={`px-2.5 py-1.5 rounded-full flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition cursor-pointer ${
                viewMode === "focus"
                  ? "bg-indigo-600 text-white shadow-sm"
                  : isDark
                  ? "text-slate-400 hover:text-slate-200"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Headphones className="w-3 h-3 shrink-0" />
              <span>{t("speak_mode_focus", "Odak")}</span>
            </button>
          </div>
        </div>
      </header>

      {/* ========================================================================= */}
      {/* MERKEZ SAHNE: AKIŞ (FLOW), METİN (TEXT) veya ODAK (FOCUS) MODU             */}
      {/* ========================================================================= */}
      <main className="relative z-10 flex flex-col items-center justify-start pt-3 md:my-auto md:justify-center md:pt-0 gap-3 sm:gap-4 max-w-3xl mx-auto w-full max-w-full text-center min-h-0 flex-1 pb-2 px-1 overflow-x-hidden overflow-y-auto">
        {micError && (
          <div
            className={`px-4 py-2 rounded-2xl border text-xs font-medium shadow-xl max-w-md shrink-0 ${
              isDark
                ? "bg-rose-950/70 border-rose-800 text-rose-200"
                : "bg-rose-100 border-rose-300 text-rose-900"
            }`}
          >
            ⚠️ {micError}
          </div>
        )}

        {viewMode !== "text" ? (
          <>
            {/* KATMAN 1: ÜST-ORTA AKTİF DİYALOG (Odak modunda tamamen gizlenir) */}
            {viewMode === "flow" && (
              <div className="w-full flex flex-col items-center justify-center gap-2 shrink-0">
                <div className="flex flex-col items-center gap-2 max-w-2xl">
                  <p
                    data-ocean-speaking="bubble"
                    className={`max-w-2xl px-6 py-4 text-base sm:text-lg md:text-xl font-semibold text-center leading-relaxed tracking-tight rounded-3xl border ${
                      isDark
                        ? "bg-slate-900/90 border-slate-800 text-white shadow-lg"
                        : "bg-[#f8fafc] border-slate-300 text-slate-900 shadow-md"
                    }`}
                  >
                    <span
                      className={`text-xs font-bold uppercase tracking-wider mr-2 ${
                        isDark ? "text-indigo-400" : "text-indigo-700"
                      }`}
                    >
                      {activeVoiceName}:
                    </span>
                    &ldquo;{aiMessage || openingGreeting}&rdquo;
                  </p>
                  {sessionState === "active" && (
                    <button
                      type="button"
                      onClick={handleRepeatLastAi}
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-semibold transition active:scale-95 cursor-pointer shadow-sm ${
                        isDark
                          ? "bg-slate-900/80 hover:bg-slate-800 border-slate-700/80 text-indigo-300"
                          : "bg-[#f8fafc] hover:bg-indigo-50 border-slate-300 text-indigo-700"
                      }`}
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>{t("speak_listen_again", "Tekrar Dinle")}</span>
                    </button>
                  )}
                </div>

                {sessionState === "active" && (
                  <div
                    className={`w-full max-w-xl px-4 py-2 rounded-2xl border backdrop-blur-md shadow-sm ${
                      isDark
                        ? "bg-slate-900/90 border-indigo-500/25"
                        : "bg-[#f8fafc] border-slate-300"
                    }`}
                  >
                    {userTranscript ? (
                      <p
                        className={`text-sm font-medium ${
                          isDark ? "text-indigo-200" : "text-slate-800"
                        }`}
                      >
                        <span
                          className={`font-semibold mr-1.5 ${
                            isDark ? "text-emerald-400" : "text-emerald-700"
                          }`}
                        >
                          {t("speak_you_prefix", "🎙️ Sen:")}
                        </span>
                        <span className={isDark ? "text-slate-100" : "text-slate-900"}>
                          {userTranscript}
                        </span>
                      </p>
                    ) : (
                      <p
                        className={`text-xs italic ${
                          isDark ? "text-slate-400" : "text-slate-600"
                        }`}
                      >
                        {t(
                          "speak_listening_prompt",
                          "🎙️ Seni dinliyorum, İngilizce konuşmaya başlayabilirsin..."
                        )}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Odak Modu: Yalnızca Sesli Tekrar Dinle Kontrolü (Altyazısız) */}
            {viewMode === "focus" && sessionState === "active" && (
              <button
                type="button"
                onClick={handleRepeatLastAi}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-semibold transition active:scale-95 cursor-pointer shadow-sm shrink-0 ${
                  isDark
                    ? "bg-slate-900/80 hover:bg-slate-800 border-slate-700/80 text-indigo-300"
                    : "bg-[#f8fafc] hover:bg-indigo-50 border-slate-300 text-indigo-700"
                }`}
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>{t("speak_listen_again", "Tekrar Dinle")}</span>
              </button>
            )}

            {/* KATMAN 2: MERKEZ MİKROFON & AKILLI İPUCU KÖPRÜSÜ */}
            <div className="flex flex-col sm:flex-row items-center justify-center gap-5 shrink-0">
              {sessionState === "idle" ? (
                <button
                  type="button"
                  onClick={handleStartChat}
                  className="w-32 h-32 md:w-36 md:h-36 rounded-full transition-all duration-500 flex flex-col items-center justify-center relative cursor-pointer shadow-2xl active:scale-95 bg-gradient-to-tr from-indigo-900 via-indigo-600 to-violet-500 hover:scale-105 shadow-indigo-600/40 ring-4 ring-indigo-400/30"
                >
                  <Mic className="w-8 h-8 mb-1.5 text-white animate-bounce" />
                  <span className="text-xs sm:text-sm font-bold text-white tracking-wide px-3 text-center leading-tight">
                    {t("speak_start_chat_named", "{name} ile Konuşmaya Başla", {
                      name: activeVoiceName,
                    })}
                  </span>
                </button>
              ) : (
                <div className="relative flex items-center justify-center">
                  {isListening && !isAiSpeaking && (
                    <div
                      className="absolute rounded-full border border-emerald-400/40 transition-transform duration-75 pointer-events-none"
                      style={{
                        width: "168px",
                        height: "168px",
                        transform: `scale(${1 + micVolume * 0.005})`,
                        boxShadow: `0 0 ${22 + micVolume * 0.5}px rgba(16, 185, 129, 0.35)`,
                      }}
                    />
                  )}

                  {isAiSpeaking && (
                    <div
                      className="absolute rounded-full border border-indigo-400/35 pointer-events-none animate-ping"
                      style={{
                        width: "160px",
                        height: "160px",
                        animationDuration: "2.3s",
                      }}
                    />
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      if (isAiSpeaking) {
                        interruptAi();
                      } else if (isListening && connectionModeRef.current === "hybrid") {
                        hybridManualFlushRef.current?.();
                      }
                    }}
                    disabled={!isAiSpeaking && !(isListening && connectionModeRef.current === "hybrid")}
                    className={`w-32 h-32 md:w-36 md:h-36 rounded-full transition-all duration-500 flex flex-col items-center justify-center relative shadow-2xl select-none ${
                      isAiSpeaking
                        ? "cursor-pointer active:scale-95 bg-gradient-to-tr from-blue-600 via-indigo-600 to-violet-600 shadow-indigo-500/60 ring-4 ring-indigo-400/50 animate-pulse"
                        : isThinking || isConnecting
                        ? "bg-gradient-to-tr from-amber-600 via-indigo-600 to-purple-600 shadow-purple-500/50 ring-4 ring-purple-400/40"
                        : "cursor-pointer active:scale-95 bg-gradient-to-tr from-emerald-600 via-teal-600 to-cyan-500 shadow-emerald-500/50 ring-4 ring-emerald-400/40"
                    }`}
                  >
                    {isAiSpeaking ? (
                      <div className="flex flex-col items-center justify-center p-2">
                        <Volume2 className="w-7 h-7 mb-1 text-white animate-pulse" />
                        <span className="whitespace-normal text-center leading-tight px-2 text-xs font-semibold text-white">
                          🔊{" "}
                          {t("speak_ai_speaking_named", "{name} Konuşuyor...", {
                            name: activeVoiceName,
                          })}
                        </span>
                        <span className="text-[10px] text-indigo-200 mt-0.5">
                          {t("speak_tap_interrupt", "(Söz kesmek için dokun)")}
                        </span>
                      </div>
                    ) : isConnecting ? (
                      <div className="flex flex-col items-center justify-center p-2">
                        <Loader2 className="w-7 h-7 mb-1 text-white animate-spin" />
                        <span className="whitespace-normal text-center leading-tight px-2 text-xs font-semibold text-white">
                          {t("speak_connecting", "Bağlanıyor...")}
                        </span>
                      </div>
                    ) : isThinking ? (
                      <div className="flex flex-col items-center justify-center p-2">
                        <Loader2 className="w-7 h-7 mb-1 text-white animate-spin" />
                        <span className="whitespace-normal text-center leading-tight px-2 text-xs font-semibold text-white">
                          {t("speak_thinking", "Düşünüyor...")}
                        </span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center justify-center p-2">
                        <Mic className="w-7 h-7 mb-1 text-white" />
                        <span className="whitespace-normal text-center leading-tight px-2 text-xs font-semibold text-white">
                          {t("speak_listening", "🟢 Seni Dinliyorum...")}
                        </span>
                      </div>
                    )}
                  </button>
                </div>
              )}

              {/* Akıllı İpucu Köprüsü Butonu */}
              <button
                type="button"
                onClick={() => setIsHintBoxOpen((prev) => !prev)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-full border text-xs sm:text-sm font-semibold transition active:scale-95 cursor-pointer shadow-sm ${
                  isHintBoxOpen
                    ? "bg-amber-300 border-amber-400 text-amber-950"
                    : "bg-amber-300/90 hover:bg-amber-300 border-amber-500/40 text-amber-950"
                }`}
              >
                <Lightbulb className="w-4 h-4 text-amber-900" />
                <span>{t("speak_what_to_say", "Ne Diyebilirim?")}</span>
              </button>
            </div>
          </>
        ) : (
          /* METİN (TRANSCRIPT) MODU */
          <div className="w-full flex-1 min-h-0 flex flex-col gap-3">
            <div
              data-ocean-speaking="bubble"
              className={`flex-1 min-h-0 w-full rounded-3xl border p-4 overflow-y-auto text-left space-y-3 backdrop-blur-md shadow-inner ${
                isDark
                  ? "bg-slate-900/85 border-slate-800 text-slate-100"
                  : "bg-[#f8fafc] border-slate-300 text-slate-900"
              }`}
            >
              {dialogue.length === 0 && !aiMessage && !userTranscript ? (
                <div className="h-full flex flex-col items-center justify-center text-center gap-2 py-8">
                  <p className={`text-sm font-semibold ${isDark ? "text-slate-300" : "text-slate-700"}`}>
                    {activeVoiceName}: &ldquo;{openingGreeting}&rdquo;
                  </p>
                  <p className={`text-xs ${isDark ? "text-slate-500" : "text-slate-500"}`}>
                    {t("speak_text_mode_hint", "Canlı konuşma başladığında tüm diyalog burada anlık akacaktır.")}
                  </p>
                </div>
              ) : (
                <>
                  {dialogue.map((turn, idx) => (
                    <div
                      key={idx}
                      className={`flex ${turn.role === "user" ? "justify-end" : "justify-start"}`}
                    >
                      <div
                        className={`max-w-[85%] px-4 py-2.5 rounded-2xl text-sm leading-relaxed ${
                          turn.role === "user"
                            ? isDark
                              ? "bg-emerald-600/25 border border-emerald-500/40 text-emerald-100"
                              : "bg-emerald-100 border border-emerald-300 text-emerald-950"
                            : isDark
                            ? "bg-indigo-600/20 border border-indigo-500/35 text-slate-100"
                            : "bg-white border border-slate-300 text-slate-900"
                        }`}
                      >
                        <span
                          className={`block text-[10px] font-bold uppercase tracking-wider mb-0.5 ${
                            turn.role === "user"
                              ? isDark
                                ? "text-emerald-300"
                                : "text-emerald-700"
                              : isDark
                              ? "text-indigo-300"
                              : "text-indigo-700"
                          }`}
                        >
                          {turn.role === "user" ? t("speak_you_prefix", "🎙️ Sen") : activeVoiceName}
                        </span>
                        <span>{turn.message}</span>
                      </div>
                    </div>
                  ))}
                  {userTranscript &&
                    dialogue[dialogue.length - 1]?.message !== userTranscript && (
                      <div className="flex justify-end">
                        <div
                          className={`max-w-[85%] px-4 py-2 rounded-2xl text-sm border border-dashed ${
                            isDark
                              ? "bg-emerald-950/50 border-emerald-500/40 text-emerald-200"
                              : "bg-emerald-50 border-emerald-400 text-emerald-900"
                          }`}
                        >
                          <span className="font-semibold mr-1.5">
                            {t("speak_you_prefix", "🎙️ Sen:")}
                          </span>
                          <span>{userTranscript}</span>
                        </div>
                      </div>
                    )}
                  {aiMessage && dialogue[dialogue.length - 1]?.message !== aiMessage && (
                    <div className="flex justify-start">
                      <div
                        className={`max-w-[85%] px-4 py-2 rounded-2xl text-sm border border-dashed ${
                          isDark
                            ? "bg-indigo-950/50 border-indigo-500/40 text-indigo-100"
                            : "bg-indigo-50 border-indigo-300 text-indigo-950"
                        }`}
                      >
                        <span className="font-semibold mr-1.5">{activeVoiceName}:</span>
                        <span>{aiMessage}</span>
                      </div>
                    </div>
                  )}
                  <div ref={transcriptEndRef} />
                </>
              )}
            </div>

            {/* Metin Modu Kompakt Canlı Ses Kontrol Çubuğu */}
            <div className="flex items-center justify-center gap-3 flex-wrap shrink-0">
              {sessionState === "idle" ? (
                <button
                  type="button"
                  onClick={handleStartChat}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-xs sm:text-sm font-bold shadow-lg cursor-pointer active:scale-95 transition"
                >
                  <Mic className="w-4 h-4" />
                  <span>
                    {t("speak_start_chat_named", "{name} ile Konuşmaya Başla", {
                      name: activeVoiceName,
                    })}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (isAiSpeaking) interruptAi();
                  }}
                  disabled={!isAiSpeaking}
                  className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-xs sm:text-sm font-bold text-white shadow-lg transition ${
                    isAiSpeaking
                      ? "bg-indigo-600 hover:bg-indigo-500 cursor-pointer animate-pulse"
                      : isThinking || isConnecting
                      ? "bg-amber-600"
                      : "bg-emerald-600"
                  }`}
                >
                  {isAiSpeaking ? (
                    <>
                      <Volume2 className="w-4 h-4" />
                      <span>
                        {t("speak_ai_speaking_named", "{name} Konuşuyor...", {
                          name: activeVoiceName,
                        })}
                      </span>
                    </>
                  ) : isThinking || isConnecting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>
                        {isConnecting
                          ? t("speak_connecting", "Bağlanıyor...")
                          : t("speak_thinking", "Düşünüyor...")}
                      </span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-4 h-4" />
                      <span>{t("speak_listening", "🟢 Seni Dinliyorum...")}</span>
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => setIsHintBoxOpen((prev) => !prev)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-full border text-xs sm:text-sm font-semibold transition active:scale-95 cursor-pointer shadow-sm ${
                  isHintBoxOpen
                    ? "bg-amber-300 border-amber-400 text-amber-950"
                    : "bg-amber-300/90 hover:bg-amber-300 border-amber-500/40 text-amber-950"
                }`}
              >
                <Lightbulb className="w-4 h-4 text-amber-900" />
                <span>{t("speak_what_to_say", "Ne Diyebilirim?")}</span>
              </button>
            </div>
          </div>
        )}

        {/* Açılır Fısıltı İpucu Kutusu (2 Hazır Cümle Başlatıcı Kalıp) */}
        {isHintBoxOpen && (
          <div className="w-full max-w-xl grid grid-cols-1 sm:grid-cols-2 gap-2 text-left shrink-0">
            {activeStarterPhrases.map((phrase, idx) => (
              <div
                key={idx}
                className={`px-3.5 py-2 rounded-2xl border text-xs shadow-md ${
                  isDark
                    ? "bg-slate-900/90 border-amber-500/35 text-amber-100"
                    : "bg-[#f8fafc] border-amber-300 text-slate-900"
                }`}
              >
                <span
                  className={`block text-[10px] font-bold uppercase tracking-wider mb-0.5 ${
                    isDark ? "text-amber-400" : "text-amber-700"
                  }`}
                >
                  {idx === 0 ? t("speak_tip_1", "İpucu 1") : t("speak_tip_2", "İpucu 2")}
                </span>
                <span className="font-medium leading-snug">&ldquo;{phrase}&rdquo;</span>
              </div>
            ))}
          </div>
        )}

        {/* 🎯 Görünmez Kelime Avcısı (Kompakt Takip Şeridi + Anlam Tooltip + Yenile Butonu) */}
        {targetWordsItems.length > 0 && (
          <div className="relative w-full max-w-2xl shrink-0">
            {/* Tıklanan kelimenin anlam balonu */}
            {activeTooltipItem && (
              <div
                role="tooltip"
                data-testid="speaking-target-word-tooltip"
                className={`mb-2 mx-auto max-w-md px-3.5 py-2 rounded-2xl border shadow-lg flex items-center justify-between gap-2 text-left animate-in fade-in duration-150 ${
                  isDark
                    ? "bg-slate-900/95 border-indigo-500/45 text-slate-100"
                    : "bg-white border-indigo-300 text-slate-900"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-extrabold">{activeTooltipItem.word}</span>
                    <button
                      type="button"
                      onClick={() => speakSentencePreview(activeTooltipItem.word)}
                      className={`p-0.5 rounded-full transition cursor-pointer ${
                        isDark
                          ? "text-indigo-300 hover:bg-indigo-500/20"
                          : "text-indigo-700 hover:bg-indigo-100"
                      }`}
                      title={t("speak_listen_btn", "Dinle")}
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p
                    className={`text-xs mt-0.5 leading-snug ${
                      isDark ? "text-emerald-300" : "text-emerald-800"
                    }`}
                  >
                    {(() => {
                      const activeUiLang = (language || "tr").trim().toLowerCase().slice(0, 2);
                      const cacheKey = `${activeUiLang}:${activeTooltipItem.word.toLowerCase()}`;
                      const meaningText = getCachedWordMeaning(activeTooltipItem);
                      if (meaningText) return meaningText;
                      if (loadingWordMeaningKey === cacheKey) {
                        return (
                          <span className="inline-flex items-center gap-1 text-slate-400">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            {t("speak_target_meaning_loading", "Anlam yükleniyor...")}
                          </span>
                        );
                      }
                      return (
                        <span className={isDark ? "text-slate-400" : "text-slate-600"}>
                          {t("speak_target_meaning_unavailable", "Anlam bulunamadı.")}
                        </span>
                      );
                    })()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedTargetWord(null)}
                  className={`p-1 rounded-full shrink-0 cursor-pointer transition ${
                    isDark
                      ? "text-slate-400 hover:text-white hover:bg-slate-800"
                      : "text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                  }`}
                  aria-label={t("close", "Kapat")}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div
              data-testid="speaking-target-words-bar"
              className={`w-full px-3 py-1.5 rounded-2xl border flex items-center justify-between gap-2 shadow-sm ${
                isDark
                  ? "bg-slate-900/90 border-slate-800"
                  : "bg-[#f8fafc] border-slate-300"
              }`}
            >
              <div className="flex items-center flex-wrap gap-1.5 min-w-0 flex-1 justify-center">
                <span
                  data-testid="speaking-target-counter"
                  title={
                    targetWordsSource === "story"
                      ? t("speak_target_source_story", "Hikâye")
                      : targetWordsSource === "deck"
                      ? t("speak_target_source_deck", "Deste")
                      : `${t("speak_target_source_level", "Seviye")} ${activeLevel}`
                  }
                  className={`text-[11px] font-bold mr-1 shrink-0 ${
                    isDark ? "text-amber-300" : "text-amber-800"
                  }`}
                >
                  🎯 {huntedTargetWords.size}/{targetWordsItems.length}
                </span>
                {targetWordsItems.map((item) => {
                  const isHunted = huntedTargetWords.has(item.word);
                  const isSelected =
                    selectedTargetWord?.toLowerCase() === item.word.toLowerCase();
                  return (
                    <button
                      key={item.word}
                      type="button"
                      onClick={() => void handleToggleTargetWordTooltip(item)}
                      title={t("speak_target_word_tip", "Anlamını görmek için tıkla")}
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border transition-all cursor-pointer active:scale-95 ${
                        isHunted
                          ? isDark
                            ? "bg-emerald-500/20 border-emerald-400/60 text-emerald-200"
                            : "bg-emerald-100 border-emerald-400 text-emerald-900"
                          : isSelected
                          ? isDark
                            ? "bg-indigo-500/25 border-indigo-400 text-indigo-100 ring-1 ring-indigo-400/50"
                            : "bg-indigo-100 border-indigo-400 text-indigo-950 ring-1 ring-indigo-300"
                          : isDark
                          ? "bg-slate-950/80 border-slate-700/70 text-slate-300 hover:border-indigo-400/60 hover:text-white"
                          : "bg-slate-100 border-slate-300 text-slate-800 hover:border-indigo-400 hover:bg-indigo-50"
                      }`}
                    >
                      {isHunted ? `✓ ${item.word}` : item.word}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                data-testid="speaking-refresh-target-words-btn"
                onClick={() => void handleRefreshTargetWords()}
                disabled={isRefreshingTargetWords}
                title={t("speak_refresh_target_words", "Kelimeleri Yenile (Yeni 6 kelime)")}
                aria-label={t("speak_refresh_target_words", "Kelimeleri Yenile (Yeni 6 kelime)")}
                className={`p-1.5 rounded-full border shrink-0 transition active:scale-95 cursor-pointer disabled:opacity-50 ${
                  isDark
                    ? "bg-slate-950/80 border-slate-700/80 text-slate-300 hover:text-amber-300 hover:border-amber-400/50"
                    : "bg-white border-slate-300 text-slate-700 hover:text-amber-700 hover:border-amber-400"
                }`}
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isRefreshingTargetWords ? "animate-spin" : ""}`}
                />
              </button>
            </div>
          </div>
        )}

        {/* KATMAN 3: ALT KOMPAKT KONUŞMA AKIŞI (Yalnızca Akış Modunda) */}
        {viewMode === "flow" && dialogue.length > 0 && (
          <div
            className={`w-full max-w-xl px-3.5 py-2 rounded-2xl border text-xs max-h-20 overflow-y-auto text-left space-y-1 backdrop-blur-sm shadow-sm shrink-0 ${
              isDark
                ? "bg-slate-900/90 border-slate-800 text-slate-200"
                : "bg-[#f8fafc] border-slate-300 text-slate-900"
            }`}
          >
            {dialogue.slice(-6).map((turn, idx) => (
              <div key={idx} className="leading-relaxed">
                <span
                  className={`font-bold mr-1.5 ${
                    turn.role === "assistant"
                      ? isDark
                        ? "text-indigo-400"
                        : "text-indigo-700"
                      : isDark
                      ? "text-emerald-400"
                      : "text-emerald-700"
                  }`}
                >
                  {turn.role === "assistant" ? `${activeVoiceName}:` : "Sen:"}
                </span>
                <span>{turn.message}</span>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* ========================================================================= */}
      {/* EN ALT BAR: AKTİFKEN [ 🔴 Sohbeti Bitir ] & SÜRE                           */}
      {/* ========================================================================= */}
      {sessionState === "active" && (
        <footer
          className={`relative z-20 w-full px-4 pt-2 pb-1 flex items-center justify-center gap-3 border-t shrink-0 backdrop-blur-md ${
            isDark ? "border-slate-900/70" : "border-slate-300/80"
          }`}
        >
          <span
            className={`px-3 py-1 rounded-full text-xs font-mono font-bold border ${
              isDark
                ? "bg-slate-900/80 border-slate-800 text-slate-300"
                : "bg-white/90 border-slate-300 text-slate-700"
            }`}
          >
            ⏱ {formatDuration(sessionSeconds)}
          </span>
          <button
            type="button"
            onClick={handleEndChat}
            disabled={isGeneratingSummary}
            className={`inline-flex items-center gap-2 px-5 py-2 rounded-full border font-bold text-sm transition active:scale-95 cursor-pointer shadow-md disabled:opacity-70 ${
              isDark
                ? "bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border-rose-500/40 shadow-rose-950/40"
                : "bg-rose-600 hover:bg-rose-700 text-white border-rose-700"
            }`}
          >
            {isGeneratingSummary ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{t("speak_preparing_card", "Karne Hazırlanıyor...")}</span>
              </>
            ) : (
              <span>{t("speak_end_chat", "🔴 Sohbeti Bitir")}</span>
            )}
          </button>
        </footer>
      )}

      {/* ========================================================================= */}
      {/* GEÇMİŞ KONUŞMALARIM ARŞİV ÇEKMECESİ                                       */}
      {/* ========================================================================= */}
      {isHistoryOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-end bg-slate-950/75 backdrop-blur-sm">
          <div className="w-full max-w-md h-full bg-slate-900 border-l border-slate-800 p-5 flex flex-col shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-indigo-400" />
                <h2 className="text-sm font-bold text-white">
                  {t("speak_history_title", "Geçmiş Konuşmalarım")}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsHistoryOpen(false)}
                className="p-1.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-4 space-y-3 text-left">
              {savedArchives.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-10">
                  {t(
                    "speak_history_empty",
                    "Henüz kaydedilmiş bir konuşma oturumu bulunmuyor."
                  )}
                </p>
              ) : (
                savedArchives.map((item) => (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-indigo-300 truncate">
                        {item.title}
                      </span>
                      <span className="text-[10px] text-slate-500 shrink-0">
                        {new Date(item.created_at).toLocaleDateString(
                          language === "tr" ? "tr-TR" : language
                        )}
                      </span>
                    </div>
                    <div className="space-y-1 max-h-32 overflow-y-auto text-xs text-slate-300">
                      {(item.turns || []).map((turn, tIdx) => (
                        <p key={tIdx} className="leading-snug">
                          <span
                            className={`font-semibold mr-1 ${
                              turn.speaker === "AI" ? "text-indigo-400" : "text-emerald-400"
                            }`}
                          >
                            {turn.speaker === "AI"
                              ? `${activeVoiceName}:`
                              : t("speak_user_prefix", "Sen:")}
                          </span>
                          <span>{turn.text}</span>
                        </p>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* OTURUM SONU KARNESİ, ALTIN CÜMLE & DESTEYE KELİME KAYIT MODALI            */}
      {/* ========================================================================= */}
      {summaryModalData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md">
          <div className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl bg-white border border-slate-300 text-slate-900 dark:bg-slate-900/95 dark:border-slate-700/70 dark:text-slate-100 shadow-2xl p-6 text-left space-y-5">
            {/* Üst Başlık & Puan Rozeti */}
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-400">
                  {t("speak_scorecard_title", "Oturum Sonu Karnesi")}
                </span>
                <h2 className="text-xl font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {summaryModalData.session_title}
                </h2>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={handleResetFromSummaryModal}
                  className="p-2 rounded-full bg-slate-200 hover:bg-slate-300 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 cursor-pointer"
                  aria-label={t("close", "Kapat")}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Koç Yorumu */}
            <div className="p-4 rounded-2xl bg-slate-100 border border-slate-300 dark:bg-slate-800/70 dark:border-slate-800 space-y-1">
              <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300">
                {t("speak_coach_feedback", "Koç Yorumu")}
              </span>
              <p className="text-sm text-slate-800 font-medium dark:text-slate-200 leading-relaxed">
                {summaryModalData.coach_feedback}
              </p>
            </div>

            {/* ✨ Altın Cümle Kartı */}
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 dark:bg-gradient-to-br dark:from-amber-500/10 dark:via-slate-950/80 dark:to-emerald-500/10 dark:border-amber-400/35 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-900 dark:text-amber-300">
                  <Sparkles className="w-4 h-4" />
                  <span>{t("speak_golden_sentence", "Altın Cümle Önerisi")}</span>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    speakSentencePreview(summaryModalData.golden_sentence.improved)
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-200 hover:bg-amber-300 border border-amber-400 text-amber-950 dark:bg-amber-500/20 dark:hover:bg-amber-500/30 dark:border-amber-400/40 dark:text-amber-200 text-xs font-semibold transition cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>{t("speak_listen_btn", "Dinle")}</span>
                </button>
              </div>

              <p className="text-xs text-slate-800 dark:text-slate-300 line-through">
                &ldquo;{summaryModalData.golden_sentence.original}&rdquo;
              </p>
              <p className="text-sm sm:text-base font-semibold text-emerald-800 dark:text-emerald-300">
                &ldquo;{summaryModalData.golden_sentence.improved}&rdquo;
              </p>
              <p className="text-xs text-slate-900 dark:text-slate-200 leading-relaxed">
                {summaryModalData.golden_sentence.reason_tr}
              </p>
            </div>

            {/* 📚 Oturum Kelimeleri (Onay Kutulu Liste) & Hedef Deste Seçici */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900 dark:text-slate-200">
                  📚 {t("speak_session_words", "Oturum Kelimeleri").replace(/^📚\s*/, "")}
                </span>
                <span className="text-[11px] text-slate-600 dark:text-slate-400">
                  {t("speak_select_words_hint", "Desteye eklemek istediklerini seç")}
                </span>
              </div>

              <div className="space-y-2">
                {(summaryModalData.extracted_words || []).map((item) => {
                  const isChecked = Boolean(selectedSummaryWords[item.word]);
                  return (
                    <label
                      key={item.word}
                      className={`flex items-start gap-3 p-3 rounded-2xl border cursor-pointer transition ${
                        isChecked
                          ? "bg-slate-100 border-slate-300 dark:bg-indigo-950/40 dark:border-indigo-500/40"
                          : "bg-slate-50 border-slate-200 dark:bg-slate-950/50 dark:border-slate-800/80 opacity-70"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() =>
                          setSelectedSummaryWords((prev) => ({
                            ...prev,
                            [item.word]: !prev[item.word],
                          }))
                        }
                        className="mt-1 h-4 w-4 rounded border-slate-400 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-slate-900 dark:text-white">
                            {item.word}
                          </span>
                          <span className="text-xs text-emerald-700 font-semibold dark:text-emerald-300">
                            — {item.turkish_meaning}
                          </span>
                        </div>
                        {item.example_sentence && (
                          <p className="text-xs text-slate-700 dark:text-slate-400 mt-0.5 italic">
                            &ldquo;{item.example_sentence}&rdquo;
                          </p>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>

              {wordsSavedStatus && (
                <div
                  role="status"
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-semibold ${
                    wordsSavedStatus.type === "error"
                      ? "bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300"
                      : "bg-emerald-100 border-emerald-300 text-emerald-900 dark:bg-emerald-500/15 dark:border-emerald-500/35 dark:text-emerald-200"
                  }`}
                >
                  {wordsSavedStatus.type === "error" ? (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  ) : (
                    <Check className="w-4 h-4 shrink-0" />
                  )}
                  <span>{wordsSavedStatus.text}</span>
                </div>
              )}
            </div>

            {/* Sabit Alt Kaydetme (Klasör + Hedef Deste) & Yeni Sohbet Çubuğu */}
            <div className="sticky bottom-0 z-10 -mx-6 px-6 py-3.5 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                {/* 1. Klasör Seçici */}
                <select
                  value={selectedFolderId}
                  onChange={(e) => setSelectedFolderId(e.target.value)}
                  aria-label={t("speak_select_folder", "Klasör Seç")}
                  className="sm:w-48 px-3 py-2.5 rounded-xl bg-slate-100 border border-slate-300 text-slate-900 font-medium dark:bg-slate-950 dark:border-slate-700 dark:text-slate-200 text-xs sm:text-sm focus:outline-none focus:border-indigo-500"
                >
                  <option value="">
                    📁 {t("speak_all_folders_general", "Tüm Klasörler / Genel (Klasörsüz)")}
                  </option>
                  {userFolders.map((folder) => (
                    <option key={folder.id} value={folder.id}>
                      📁 {folder.name}
                    </option>
                  ))}
                </select>

                {/* 2. Hedef Deste Seçici */}
                <select
                  value={selectedTargetDeckId}
                  onChange={(e) => setSelectedTargetDeckId(e.target.value)}
                  aria-label={t("speak_select_deck", "Hedef Deste Seç")}
                  className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-slate-100 border border-slate-300 text-slate-900 font-medium dark:bg-slate-950 dark:border-slate-700 dark:text-slate-200 text-xs sm:text-sm focus:outline-none focus:border-indigo-500"
                >
                  <option value="__new__">
                    + {t("speak_new_practice_deck", "Yeni Deste: Speaking Practice")}
                  </option>
                  {filteredDecksForFolder.map((d) => {
                    const fName = d.folder_id ? folderNameById.get(String(d.folder_id)) : "";
                    return (
                      <option key={d.id} value={d.id}>
                        {fName ? `${d.title} (📁 ${fName})` : d.title}
                      </option>
                    );
                  })}
                </select>

                <button
                  type="button"
                  onClick={handleSaveSessionWords}
                  disabled={isSavingWords}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs sm:text-sm transition active:scale-95 cursor-pointer disabled:opacity-60 shrink-0"
                >
                  {isSavingWords ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <BookPlus className="w-4 h-4" />
                  )}
                  <span>{t("speak_add_words_btn", "Seçilenleri Desteye Kaydet")}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (typeof window !== "undefined") {
                      sessionStorage.setItem(
                        "vocaship_active_writing_context",
                        JSON.stringify({
                          sourceType: "speaking",
                          title: summaryModalData.session_title,
                          level: activeLevel || "B1",
                          snippet:
                            summaryModalData.golden_sentence?.improved ||
                            summaryModalData.coach_feedback,
                          full_vocabulary: summaryModalData.extracted_words || [],
                        })
                      );
                    }
                    router.push("/writing?source=speaking");
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs sm:text-sm transition active:scale-95 cursor-pointer"
                >
                  <span>✍️ {t("speak_write_summary_btn", "Bu Sohbeti Yazıya Dök")}</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetFromSummaryModal}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-gradient-to-r from-emerald-600 to-indigo-600 hover:from-emerald-500 hover:to-indigo-500 text-white font-bold text-xs sm:text-sm transition active:scale-95 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>{t("speak_new_chat_btn", "Yeni Sohbet Başlat")}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <CheckoutModal
        isOpen={isProCheckoutOpen}
        onClose={() => setIsProCheckoutOpen(false)}
        mode="pro_plan"
        reasonMessage={proCheckoutReason}
      />
    </div>
  );
}

export default function SpeakingPage() {
  return (
    <Suspense
      fallback={
        <div className="h-[calc(100vh-76px)] bg-[#0B0F19] text-white flex items-center justify-center">
          <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <SpeakingContent />
    </Suspense>
  );
}
