"use client";

import React, { useState, useEffect, useMemo, useCallback, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import {
  PenTool,
  Columns2,
  Rows2,
  RefreshCw,
  Lightbulb,
  Sparkles,
  Check,
  Plus,
  Send,
  ChevronDown,
  ChevronUp,
  Archive,
  Loader2,
  AlertCircle,
  Volume2,
} from "lucide-react";
import { API_BASE } from "../config";
import { useAuth, getAuthToken } from "../context/AuthContext";
import { useProfile } from "../context/ProfileContext";
import { useLanguage } from "../context/LanguageContext";
import { useUserStories } from "../context/UserStoriesContext";
import { CURATED_STORIES_CATALOG } from "../data/stories";
import { fetchDecksList, getActiveDeckCards } from "../utils/activeDeckStore";

type SourceType = "story" | "speaking" | "deck";
type SplitMode = "side_by_side" | "top_bottom";
type CEFRLevel = "A1" | "A2" | "B1" | "B2" | "C1";

function normalizeCefrLevel(raw?: string | null): CEFRLevel {
  const upper = String(raw || "").trim().toUpperCase();
  if (upper.includes("A1")) return "A1";
  if (upper.includes("A2")) return "A2";
  if (upper.includes("B2")) return "B2";
  if (upper.includes("C1")) return "C1";
  return "B1";
}

function readProfileTargetLevel(
  profile?: {
    targetLevel?: string;
    cefrLevel?: string;
    level?: string;
    target_level?: string;
    study_level?: string;
  } | null
): CEFRLevel {
  const fromContext =
    profile?.targetLevel ||
    profile?.cefrLevel ||
    profile?.level ||
    profile?.target_level;
  if (fromContext) {
    return normalizeCefrLevel(fromContext);
  }

  if (typeof window !== "undefined") {
    try {
      const storedLevel = localStorage.getItem("vocaship_target_level");
      if (storedLevel) return normalizeCefrLevel(storedLevel);

      for (const key of ["vocaship_profile", "quizwise_user_profile"]) {
        const rawProfile = localStorage.getItem(key);
        if (rawProfile) {
          const parsed = JSON.parse(rawProfile);
          const lvl =
            parsed?.targetLevel ||
            parsed?.cefrLevel ||
            parsed?.level ||
            parsed?.target_level ||
            parsed?.study_level;
          if (lvl) return normalizeCefrLevel(lvl);
        }
      }
    } catch {}
  }

  return normalizeCefrLevel(profile?.study_level || "B1");
}

interface TargetWordInfo {
  word: string;
  meaning?: string;
  example?: string;
  phonetic?: string;
}

interface WritingCorrection {
  original: string;
  corrected: string;
  type: "spelling" | "grammar" | "style" | string;
  explanation: string;
}

interface SuggestedWord {
  word: string;
  meaning: string;
  phonetic?: string;
}

interface WritingAnalysisResult {
  cefr_level: string;
  corrected_text: string;
  corrections: WritingCorrection[];
  used_target_words: string[];
  c1_natural_version: string;
  suggested_words: SuggestedWord[];
}

interface StoryOptionItem {
  id: string;
  title: string;
  level: string;
  content: string;
  summary: string;
  targetWords: TargetWordInfo[];
  badge?: string;
}

function buildShortSummary(content?: string, fallback?: string): string {
  const raw = (content || fallback || "").replace(/\s+/g, " ").trim();
  if (!raw) return "";
  const sentences = raw.match(/[^.!?]+[.!?]+/g) || [raw];
  return sentences.slice(0, 3).join(" ").trim();
}
interface WritingArchiveEntry {
  id: string;
  createdAt: string;
  sourceType: SourceType;
  sourceTitle: string;
  text: string;
  cefrLevel: string;
  c1Version: string;
  usedWords: string[];
}

const ARCHIVE_STORAGE_KEY = "vocaship_writing_archive";
const FREE_DAILY_LIMIT = 2;

function isWordUsedInText(text: string, word: string): boolean {
  const clean = (word || "").trim().toLowerCase();
  if (!clean || !text) return false;
  const stem = clean.endsWith("e") && clean.length > 4 ? clean.slice(0, -1) : clean;
  const escaped = stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`\\b${escaped}[a-z]*\\b`, "i");
  return regex.test(text);
}

function WritingStudioContent() {
  const searchParams = useSearchParams();
  const { user, token, isGuest, openRegistrationGate } = useAuth();
  const { userProfile } = useProfile();
  const { t, language } = useLanguage();
  const { userStories } = useUserStories();

  const isPro = Boolean(
    user &&
      (user.isPro ||
        user.planTier === "pro" ||
        user.role === "admin" ||
        userProfile?.is_pro ||
        userProfile?.planTier === "pro" ||
        userProfile?.plan_tier === "pro")
  );

  const paramSource = searchParams.get("source");
  const initialSource: SourceType =
    paramSource === "speaking" || paramSource === "deck" || paramSource === "story"
      ? paramSource
      : "story";

  const [sourceType, setSourceType] = useState<SourceType>(initialSource);
  const [splitMode, setSplitMode] = useState<SplitMode>("side_by_side");
  const [activeLevel, setActiveLevel] = useState<CEFRLevel>(() =>
    readProfileTargetLevel(userProfile)
  );

  useEffect(() => {
    const syncLevel = () => {
      setActiveLevel(readProfileTargetLevel(userProfile));
    };
    syncLevel();
    if (typeof window === "undefined") return;
    window.addEventListener("vocaship-profile-updated", syncLevel);
    window.addEventListener("vocaship_profile_updated", syncLevel);
    window.addEventListener("storage", syncLevel);
    return () => {
      window.removeEventListener("vocaship-profile-updated", syncLevel);
      window.removeEventListener("vocaship_profile_updated", syncLevel);
      window.removeEventListener("storage", syncLevel);
    };
  }, [userProfile]);

  // Kaynak & Hedef Kelime Havuzu (Maksimum 5 Kelime)
  const [sourceTitle, setSourceTitle] = useState<string>("");
  const [promptKind, setPromptKind] = useState<
    "story_default" | "story_named" | "free" | "speaking_named" | "speaking_default" | "deck"
  >("story_default");
  const [sourceContext, setSourceContext] = useState<string>("");
  const [targetWords, setTargetWords] = useState<TargetWordInfo[]>([]);
  const [selectedWordPopup, setSelectedWordPopup] = useState<TargetWordInfo | null>(null);

  const taskPrompt = useMemo(() => {
    switch (promptKind) {
      case "story_named":
        return t(
          "wr_prompt_story_named",
          `"${sourceTitle}" hikayesinin sonunu kendi cümlelerinle yeniden yaz veya ana fikrini özetle.`,
          { title: sourceTitle }
        );
      case "free":
        return t("wr_prompt_free", "Seçtiğin kaynak veya serbest bir konu üzerine İngilizce yaz.");
      case "speaking_named":
        return t(
          "wr_prompt_speaking_named",
          `"${sourceTitle}" sohbetinde paylaştığın fikirleri kısa ve akıcı bir paragrafa dönüştür.`,
          { title: sourceTitle }
        );
      case "speaking_default":
        return t(
          "wr_prompt_speaking_default",
          "Son konuşma oturumundaki düşüncelerini kendi cümlelerinle yazıya dök."
        );
      case "deck":
        return t("wr_prompt_deck", "Destendeki seçili kelimeleri doğal bir paragraf içinde kullan.");
      default:
        return t(
          "wr_prompt_story_default",
          "Hikayenin sonunu veya ana fikrini kendi cümlelerinle yeniden kurgula."
        );
    }
  }, [promptKind, sourceTitle, t]);

  // Hikaye Kaynağı State'i
  const [selectedStoryId, setSelectedStoryId] = useState<string>("");
  const [selectedStorySummary, setSelectedStorySummary] = useState<string>("");
  const [selectedStoryContent, setSelectedStoryContent] = useState<string>("");

  // Deste Kaynağı State'i
  const [decks, setDecks] = useState<Array<{ id: string; title: string }>>([]);
  const [selectedDeckId, setSelectedDeckId] = useState<string>("");
  const [deckAllCards, setDeckAllCards] = useState<TargetWordInfo[]>([]);

  // Yazım Editörü & Koç
  const [text, setText] = useState<string>("");
  const [showStarters, setShowStarters] = useState<boolean>(false);
  const [starterSetIndex, setStarterSetIndex] = useState<number>(0);
  const [ideaSpark, setIdeaSpark] = useState<string | null>(null);
  const [lastStarterText, setLastStarterText] = useState<string>("");
  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);

  // Analiz & Karne
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [analysisResult, setAnalysisResult] = useState<WritingAnalysisResult | null>(null);
  const [dailyUsed, setDailyUsed] = useState<number>(0);

  // Önerilen Kelimeyi Desteye Ekleme
  const [savedSuggestedWords, setSavedSuggestedWords] = useState<Record<string, boolean>>({});
  const [savingWordKey, setSavingWordKey] = useState<string | null>(null);

  // Aktif Sınıf Ödev Teslimi
  const [activeClass, setActiveClass] = useState<{ classId: string; className: string } | null>(null);
  const [homeworkSent, setHomeworkSent] = useState<boolean>(false);
  const [sendingHomework, setSendingHomework] = useState<boolean>(false);

  // Yazım Arşivi
  const [archiveOpen, setArchiveOpen] = useState<boolean>(false);
  const [archiveList, setArchiveList] = useState<WritingArchiveEntry[]>([]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const today = new Date().toISOString().slice(0, 10);
    try {
      const used = Number(localStorage.getItem(`vocaship_writing_daily_${today}`) || "0");
      setDailyUsed(Number.isFinite(used) ? used : 0);
    } catch {}
    try {
      const rawArch = localStorage.getItem(ARCHIVE_STORAGE_KEY);
      if (rawArch) {
        const parsed = JSON.parse(rawArch);
        if (Array.isArray(parsed)) setArchiveList(parsed);
      }
    } catch {}
    try {
      const rawClass = localStorage.getItem("vocaship_active_class");
      if (rawClass) {
        const parsed = JSON.parse(rawClass);
        if (parsed?.classId) {
          setActiveClass({
            classId: parsed.classId,
            className: parsed.className || t("wr_default_class_name", "Aktif Sınıf"),
          });
        }
      }
    } catch {}
  }, []);

  const loadUserDecks = useCallback(async () => {
    const authToken = token || getAuthToken();
    if (!authToken) {
      setDecks([]);
      return [];
    }
    try {
      const res = await fetch(`${API_BASE}/api/v1/decks`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!res.ok) return [];
      const list = await res.json();
      const realDecks = (Array.isArray(list) ? list : []).filter(
        (d: any) => d?.id && !String(d.id).startsWith("preset_") && !String(d.id).startsWith("guest_")
      );
      setDecks(realDecks);
      setSelectedDeckId((prev) => {
        if (prev && realDecks.some((d: any) => d.id === prev)) return prev;
        return realDecks[0]?.id || "";
      });
      return realDecks;
    } catch {
      return [];
    }
  }, [token]);

  useEffect(() => {
    loadUserDecks();
  }, [loadUserDecks]);

  const storyOptions = useMemo<StoryOptionItem[]>(() => {
    const map = new Map<string, StoryOptionItem>();

    const mapVocab = (rawVocab: any, rawWords?: any): TargetWordInfo[] => {
      if (Array.isArray(rawVocab) && rawVocab.length > 0) {
        return rawVocab.slice(0, 5).map((v: any) => ({
          word: typeof v === "string" ? v : v.word,
          meaning: typeof v === "string" ? "" : v.turkish_meaning || v.meaning || "",
          example: typeof v === "string" ? "" : v.context_sentence || v.example || "",
        })).filter((v) => v.word);
      }
      if (Array.isArray(rawWords) && rawWords.length > 0) {
        return rawWords.slice(0, 5).map((w: any) => ({
          word: String(w),
          meaning: "",
        })).filter((v) => v.word);
      }
      return [];
    };

    // 1. Kullanıcı hikayeleri (UserStoriesContext + vocaship_user_stories)
    for (const s of userStories || []) {
      if (!s?.id || !s?.title) continue;
      map.set(s.id, {
        id: s.id,
        title: s.title,
        level: s.cefr || s.level || "B1",
        content: s.content || "",
        summary: buildShortSummary(s.content, s.desc),
        targetWords: mapVocab(s.target_vocabulary, s.target_words),
        badge: t("wr_badge_my_story", "Özel Hikayem"),
      });
    }

    // 2. Kütüphane hikayeleri
    for (const s of CURATED_STORIES_CATALOG) {
      if (!s?.id || !s?.title) continue;
      if (!map.has(s.id)) {
        map.set(s.id, {
          id: s.id,
          title: s.title,
          level: s.cefr || s.level || "B1",
          content: s.content || "",
          summary: buildShortSummary(s.content, s.desc),
          targetWords: mapVocab(s.target_vocabulary, s.target_words),
          badge: s.cefr || s.level || t("wr_badge_library", "Kütüphane"),
        });
      }
    }

    // 3. localStorage içindeki quizwise_progress_* (devam eden / tamamlanan hikayeler)
    if (typeof window !== "undefined") {
      try {
        const progressIds = new Set<string>();
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (!k || !k.startsWith("quizwise_progress_")) continue;
          const raw = localStorage.getItem(k);
          if (!raw) continue;
          const parsed = JSON.parse(raw);
          const completed = Array.isArray(parsed?.completedStoryIds) ? parsed.completedStoryIds : [];
          for (const cid of completed) {
            if (cid) progressIds.add(String(cid));
          }
          if (parsed?.storyId) progressIds.add(String(parsed.storyId));
        }
        for (const pid of progressIds) {
          const existing = map.get(pid);
          if (existing) {
            existing.badge = t("wr_badge_read", "Okunan");
          }
        }
      } catch {}
    }

    return Array.from(map.values());
  }, [userStories, t]);

  const handleSelectStory = useCallback(
    (storyId: string) => {
      setSelectedStoryId(storyId);
      setSelectedWordPopup(null);
      if (!storyId) {
        setSourceTitle("");
        setSourceContext("");
        setSelectedStorySummary("");
        setSelectedStoryContent("");
        setPromptKind("free");
        setTargetWords([]);
        return;
      }
      const found = storyOptions.find((s) => s.id === storyId);
      if (!found) return;
      setSourceTitle(found.title);
      setSourceContext(found.summary || found.content.slice(0, 450) || found.title);
      setSelectedStorySummary(found.summary);
      setSelectedStoryContent(found.content || found.summary || "");
      setPromptKind("story_named");
      setTargetWords(found.targetWords.slice(0, 5));
    },
    [storyOptions]
  );

  const loadFromStory = useCallback(() => {
    setSourceType("story");
    setSelectedWordPopup(null);
    if (typeof window === "undefined") {
      setTargetWords([]);
      return;
    }
    try {
      const raw =
        sessionStorage.getItem("vocaship_active_writing_context") ||
        sessionStorage.getItem("vocaship_active_story_context");
      if (raw) {
        const ctx = JSON.parse(raw);
        if (!ctx?.sourceType || ctx.sourceType === "story") {
          const ctxId = String(ctx.storyId || ctx.id || "");
          const summary = buildShortSummary(ctx.content || ctx.snippet, ctx.title);
          setSelectedStoryId(ctxId);
          setSourceTitle(ctx.title || t("wr_default_story_title", "Okuma Hikayesi"));
          setSourceContext(ctx.snippet || ctx.content || ctx.title || "");
          setSelectedStorySummary(summary);
          setSelectedStoryContent(ctx.content || ctx.snippet || "");
          setPromptKind(ctx.title ? "story_named" : "story_default");
          const fullVocab = Array.isArray(ctx.full_vocabulary) ? ctx.full_vocabulary : [];
          const list: TargetWordInfo[] = fullVocab.length > 0
            ? fullVocab.slice(0, 5).map((v: any) => ({
                word: v.word,
                meaning: v.turkish_meaning || v.meaning || "",
                example: v.context_sentence || v.example || "",
              }))
            : (Array.isArray(ctx.target_vocabulary) ? ctx.target_vocabulary : []).slice(0, 5).map((w: any) => ({
                word: typeof w === "string" ? w : w.word,
                meaning: typeof w === "string" ? "" : w.turkish_meaning || w.meaning || "",
              }));
          setTargetWords(list);
          return;
        }
      }
    } catch {}

    setSelectedStoryId("");
    setSourceTitle("");
    setSourceContext("");
    setSelectedStorySummary("");
    setSelectedStoryContent("");
    setPromptKind("free");
    setTargetWords([]);
  }, [t]);

  const loadFromSpeaking = useCallback(() => {
    setSourceType("speaking");
    setSelectedWordPopup(null);
    if (typeof window === "undefined") {
      setTargetWords([]);
      return;
    }
    try {
      const raw = sessionStorage.getItem("vocaship_active_writing_context");
      if (raw) {
        const ctx = JSON.parse(raw);
        if (ctx?.sourceType === "speaking") {
          setSourceTitle(ctx.title || t("wr_default_speaking_title", "Konuşma Oturumu"));
          setSourceContext(ctx.snippet || ctx.title || "");
          setPromptKind(ctx.title ? "speaking_named" : "speaking_default");
          const list: TargetWordInfo[] = (Array.isArray(ctx.full_vocabulary) ? ctx.full_vocabulary : [])
            .slice(0, 5)
            .map((v: any) => ({
              word: v.word,
              meaning: v.turkish_meaning || v.meaning || "",
              example: v.example_sentence || v.example || "",
            }));
          setTargetWords(list);
          return;
        }
      }
    } catch {}

    setSourceTitle("");
    setSourceContext("");
    setPromptKind("free");
    setTargetWords([]);
  }, [t]);

  const loadDeckWords = useCallback(async (deckId: string) => {
    if (!deckId) return;
    try {
      const cards = await getActiveDeckCards(deckId);
      const mapped: TargetWordInfo[] = (cards || []).map((c: any) => ({
        word: c.word,
        meaning: c.meaning || "",
        phonetic: c.phonetic || "",
      }));
      setDeckAllCards(mapped);
      setTargetWords(mapped.slice(0, 5));
    } catch {
      setTargetWords([]);
    }
  }, []);

  const loadFromDeck = useCallback(async () => {
    setSourceType("deck");
    setSelectedWordPopup(null);
    setPromptKind("deck");
    try {
      let realDecks = decks;
      if (realDecks.length === 0) {
        realDecks = await loadUserDecks();
      }
      if (realDecks.length === 0) {
        const list = await fetchDecksList();
        realDecks = (list || []).filter(
          (d: any) => d?.id && !String(d.id).startsWith("preset_") && !String(d.id).startsWith("guest_")
        );
        setDecks(realDecks);
      }
      if (realDecks.length > 0) {
        const targetId = selectedDeckId && realDecks.some((d: any) => d.id === selectedDeckId)
          ? selectedDeckId
          : realDecks[0].id;
        setSelectedDeckId(targetId);
        const found = realDecks.find((d: any) => d.id === targetId);
        setSourceTitle(found?.title || t("wr_default_deck_title", "Kelime Destesi"));
        setSourceContext(`Writing paragraph using vocabulary from deck: ${found?.title || "My Deck"}`);
        await loadDeckWords(targetId);
      } else {
        setTargetWords([]);
      }
    } catch {
      setTargetWords([]);
    }
  }, [decks, selectedDeckId, loadDeckWords, loadUserDecks, t]);

  useEffect(() => {
    if (initialSource === "speaking") {
      loadFromSpeaking();
    } else if (initialSource === "deck") {
      loadFromDeck();
    } else {
      loadFromStory();
    }
  }, [initialSource, loadFromStory, loadFromSpeaking, loadFromDeck]);

  const handleRefreshWords = () => {
    setSelectedWordPopup(null);
    if (sourceType === "deck" && deckAllCards.length > 5) {
      const shuffled = [...deckAllCards].sort(() => Math.random() - 0.5).slice(0, 5);
      setTargetWords(shuffled);
    } else {
      setTargetWords((prev) => [...prev].sort(() => Math.random() - 0.5));
    }
  };

  // Canlı yeşil kelime takibi
  const matchedWordsSet = useMemo(() => {
    const set = new Set<string>();
    for (const item of targetWords) {
      if (isWordUsedInText(text, item.word)) {
        set.add(item.word.toLowerCase());
      }
    }
    return set;
  }, [text, targetWords]);

  // Fısıltı Koçu: 6 farklı set (18 dilbilgisi uyumlu kalıp) + aktif konu/kelime bağlamına göre dinamik cümle başlatıcılar
  interface WritingStarterCard {
    label: string;
    starter: string;
    hint?: string;
  }

  const buildDynamicWritingStarters = useCallback((): WritingStarterCard[] => {
    const unused = targetWords.filter((w) => !matchedWordsSet.has(w.word.toLowerCase()));
    const wordPool = unused.length > 0 ? unused : targetWords;
    const rotatedWord =
      wordPool.length > 0 ? wordPool[starterSetIndex % wordPool.length]?.word || "" : "";
    const secondWord =
      wordPool.length > 1 ? wordPool[(starterSetIndex + 1) % wordPool.length]?.word || rotatedWord : rotatedWord;
    const thirdWord =
      wordPool.length > 2 ? wordPool[(starterSetIndex + 2) % wordPool.length]?.word || rotatedWord : rotatedWord;

    const cleanStoryTopic = sourceTitle ? `'${sourceTitle.trim()}'` : "";
    const topicA = rotatedWord || cleanStoryTopic || "this topic";
    const topicB = secondWord || cleanStoryTopic || topicA;
    const topicC = thirdWord || cleanStoryTopic || topicA;

    const rawContent = (selectedStoryContent || sourceContext || "").replace(/\s+/g, " ").trim();
    const storySentences =
      sourceType === "story" && rawContent ? rawContent.match(/[^.!?]+[.!?]+/g) || [] : [];
    const contextSnippet = storySentences[starterSetIndex % Math.max(1, storySentences.length)]?.trim() || "";

    const starterSets: WritingStarterCard[][] = [
      // Set 1: OPENING THOUGHT / PERSONAL VIEW / CORE IDEA
      [
        {
          label: "1. OPENING THOUGHT",
          starter: `When it comes to ${topicA}, one important point is that `,
          hint: contextSnippet ? `💡 ${contextSnippet}` : undefined,
        },
        {
          label: "2. PERSONAL VIEW",
          starter: `Looking closely at ${topicB}, we can see that `,
        },
        {
          label: "3. CORE IDEA",
          starter: `What stands out most about ${topicC} is `,
        },
      ],
      // Set 2: CAUSE & EFFECT / REAL-LIFE EXAMPLE / TAKEAWAY
      [
        {
          label: "1. CAUSE & EFFECT",
          starter: `Because of ${topicA}, people often notice that `,
          hint: contextSnippet ? `💡 ${contextSnippet}` : undefined,
        },
        {
          label: "2. REAL-LIFE EXAMPLE",
          starter: `In everyday life, a clear situation involving ${topicB} is when `,
        },
        {
          label: "3. TAKEAWAY",
          starter: `The main lesson to keep in mind about ${topicC} is `,
        },
      ],
      // Set 3: CONTRAST / BALANCED ARGUMENT / INSIGHT
      [
        {
          label: "1. CONTRAST",
          starter: `While some people overlook ${topicA}, others realize that `,
          hint: contextSnippet ? `💡 ${contextSnippet}` : undefined,
        },
        {
          label: "2. BALANCED ARGUMENT",
          starter: `On the one hand, ${topicB} can bring benefits; on the other hand, `,
        },
        {
          label: "3. INSIGHT",
          starter: `A deeper look at ${topicC} reveals why `,
        },
      ],
      // Set 4: EXPERIENCE / FUTURE OUTLOOK / REFLECTION
      [
        {
          label: "1. EXPERIENCE",
          starter: `In my own experience with ${topicA}, I have learned that `,
          hint: contextSnippet ? `💡 ${contextSnippet}` : undefined,
        },
        {
          label: "2. FUTURE OUTLOOK",
          starter: `Moving forward, thinking about ${topicB} will help us `,
        },
        {
          label: "3. REFLECTION",
          starter: `Reflecting on ${topicC}, it becomes clear that `,
        },
      ],
      // Set 5: PROBLEM & SOLUTION / KEY FACTOR / CONCLUSION
      [
        {
          label: "1. PROBLEM & SOLUTION",
          starter: `One common issue linked to ${topicA} is much easier to handle when `,
          hint: contextSnippet ? `💡 ${contextSnippet}` : undefined,
        },
        {
          label: "2. KEY FACTOR",
          starter: `An essential aspect of ${topicB} to consider is how `,
        },
        {
          label: "3. CONCLUSION",
          starter: `Taking everything into account, the real value of ${topicC} is that `,
        },
      ],
      // Set 6: CRITICAL ANGLE / PRACTICAL IMPACT / WRAP-UP
      [
        {
          label: "1. CRITICAL ANGLE",
          starter: `If we question common assumptions about ${topicA}, we notice that `,
          hint: contextSnippet ? `💡 ${contextSnippet}` : undefined,
        },
        {
          label: "2. PRACTICAL IMPACT",
          starter: `In practical terms, paying attention to ${topicB} leads to `,
        },
        {
          label: "3. WRAP-UP",
          starter: `All things considered, my main takeaway regarding ${topicC} is `,
        },
      ],
    ];

    return starterSets[starterSetIndex % starterSets.length];
  }, [sourceType, sourceTitle, selectedStoryContent, sourceContext, targetWords, matchedWordsSet, starterSetIndex]);

  const sentenceStarters = useMemo(
    () => buildDynamicWritingStarters(),
    [buildDynamicWritingStarters]
  );

  const generateIdeaSparkText = useCallback(
    (nextSetIndex: number): string => {
      const unused = targetWords.filter((w) => !matchedWordsSet.has(w.word.toLowerCase()));
      const pool = unused.length > 0 ? unused : targetWords;
      const w1 = pool[nextSetIndex % Math.max(1, pool.length)]?.word;
      const w2 = pool[(nextSetIndex + 1) % Math.max(1, pool.length)]?.word;
      const topicLabel =
        sourceTitle?.trim() ||
        (sourceType === "speaking" ? "your recent speaking chat" : "everyday life");

      const ideaTemplates = [
        w1 && w2 && w1 !== w2
          ? `Try connecting "${w1}" and "${w2}" in a short 2-sentence reflection about ${topicLabel}.`
          : w1
          ? `Describe a real moment from ${topicLabel} using "${w1}" naturally in your own words.`
          : `Share one surprising detail and one personal opinion about ${topicLabel}.`,
        w1
          ? `Explain why "${w1}" matters in ${topicLabel}, then add a quick concrete example.`
          : `Compare two sides of ${topicLabel}: what works well and what could be improved?`,
        w1 && w2 && w1 !== w2
          ? `Write a cause-and-effect thought linking "${w1}" with "${w2}" at ${activeLevel} level.`
          : `Wrap up your thoughts on ${topicLabel} with one practical takeaway for tomorrow.`,
      ];
      return ideaTemplates[nextSetIndex % ideaTemplates.length];
    },
    [targetWords, matchedWordsSet, sourceTitle, sourceType, activeLevel]
  );

  const handleRefreshStarters = useCallback(() => {
    setStarterSetIndex((prev) => {
      const next = (prev + 1) % 6;
      setIdeaSpark(generateIdeaSparkText(next));
      return next;
    });
  }, [generateIdeaSparkText]);

  const handleNeedIdeas = useCallback(() => {
    setShowStarters(true);
    setStarterSetIndex((prev) => {
      const next = (prev + 1) % 6;
      setIdeaSpark(generateIdeaSparkText(next));
      return next;
    });
  }, [generateIdeaSparkText]);

  const handleAppendStarter = (starter: string) => {
    const cleanStarter = starter.replace(/\.{2,}\s*$/, "").trimEnd();
    setLastStarterText(cleanStarter);
    setAnalyzeError(null);
    setText((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return cleanStarter + " ";
      return `${trimmed}\n${cleanStarter} `;
    });
    setShowStarters(false);
    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        const len = textareaRef.current.value.length;
        textareaRef.current.setSelectionRange(len, len);
      }
    }, 0);
  };

  const handleAnalyze = async () => {
    const trimmedText = text.trim();
    if (!trimmedText || isAnalyzing) return;

    const wordCount = trimmedText.split(/\s+/).filter(Boolean).length;
    const isJustStarter =
      (lastStarterText && trimmedText === lastStarterText) ||
      sentenceStarters.some(
        (s) => trimmedText === s.starter.replace(/\.{2,}\s*$/, "").trimEnd()
      );
    if (trimmedText.endsWith("...") || wordCount < 4 || isJustStarter) {
      setAnalyzeError(
        t("wr_err_complete_first", "Önce cümlenin devamını kendi kelimelerinle tamamla, ardından Analiz Et'e bas.")
      );
      return;
    }

    if (!isPro && dailyUsed >= FREE_DAILY_LIMIT) {
      setAnalyzeError(
        t("wr_err_daily_limit", "Ücretsiz planda günlük 2 yazım analizi hakkınız doldu. Sınırsız analiz için PRO plana geçebilirsiniz.")
      );
      return;
    }

    setIsAnalyzing(true);
    setAnalyzeError(null);
    setHomeworkSent(false);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);

    try {
      const res = await fetch(`${API_BASE}/api/v1/writing/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          text: text.trim(),
          source_type: sourceType,
          source_context: sourceContext || sourceTitle,
          target_words: targetWords.map((w) => w.word),
          native_lang: language || "tr",
          level: activeLevel,
        }),
      });

      clearTimeout(timer);

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.detail || t("wr_err_analyze_failed", "Metin analiz edilirken bir hata oluştu."));
      }

      const data: WritingAnalysisResult = await res.json();
      setAnalysisResult(data);

      // Günlük sayaç güncelle
      if (!isPro && typeof window !== "undefined") {
        const today = new Date().toISOString().slice(0, 10);
        const next = dailyUsed + 1;
        setDailyUsed(next);
        try {
          localStorage.setItem(`vocaship_writing_daily_${today}`, String(next));
        } catch {}
      }

      // Yazım Arşivime kaydet
      const entry: WritingArchiveEntry = {
        id: `wr-${Date.now()}`,
        createdAt: new Date().toISOString(),
        sourceType,
        sourceTitle: sourceTitle || "Writing Practice",
        text: text.trim(),
        cefrLevel: data.cefr_level,
        c1Version: data.c1_natural_version,
        usedWords: data.used_target_words || [],
      };
      setArchiveList((prev) => {
        const updated = [entry, ...prev].slice(0, 30);
        try {
          localStorage.setItem(ARCHIVE_STORAGE_KEY, JSON.stringify(updated));
        } catch {}
        return updated;
      });
    } catch (err: any) {
      if (err?.name === "AbortError") {
        setAnalyzeError(t("wr_err_timeout", "Analiz isteği zaman aşımına uğradı (10s). Lütfen tekrar deneyin."));
      } else {
        setAnalyzeError(err?.message || t("wr_err_unexpected", "Analiz sırasında beklenmeyen bir hata oluştu."));
      }
    } finally {
      clearTimeout(timer);
      setIsAnalyzing(false);
    }
  };

  const handleSaveSuggestedWord = async (item: SuggestedWord) => {
    const authToken = token || getAuthToken();
    if (!authToken || (!user && isGuest)) {
      openRegistrationGate(t("wr_reg_gate_save", "Yeni kelimeleri destene kaydetmek için ücretsiz hesabını oluştur."));
      return;
    }
    const targetDeck = selectedDeckId || decks[0]?.id;
    if (!targetDeck) return;

    setSavingWordKey(item.word);
    try {
      const res = await fetch(`${API_BASE}/api/v1/decks/cards`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          deck_id: targetDeck,
          word: item.word,
          phonetic: item.phonetic || "",
          meanings: [
            {
              part_of_speech: "word",
              translation: item.meaning,
              definition: item.meaning,
            },
          ],
          example_sentences: analysisResult?.c1_natural_version
            ? [{ target: analysisResult.c1_natural_version, native: "" }]
            : [],
        }),
      });
      if (res.ok) {
        setSavedSuggestedWords((prev) => ({ ...prev, [item.word]: true }));
      }
    } catch {} finally {
      setSavingWordKey(null);
    }
  };

  const handleSendHomeworkToClass = async () => {
    if (!activeClass || !analysisResult || sendingHomework) return;
    setSendingHomework(true);
    try {
      await fetch(`${API_BASE}/api/v1/classroom/send-material`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          teacher_id: user?.id || userProfile?.id || "student",
          class_id: activeClass.classId,
          subject: `Writing Ödevi (${analysisResult.cefr_level}): ${sourceTitle}`,
          message_body: `Öğrenci Metni:\n${text.trim()}\n\nC1 Doğal Versiyon:\n${analysisResult.c1_natural_version}`,
        }),
      });
      setHomeworkSent(true);
    } catch {} finally {
      setSendingHomework(false);
    }
  };

  const speakPreview = (sentence: string) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(sentence);
      u.lang = "en-US";
      u.rate = 0.95;
      window.speechSynthesis.speak(u);
    } catch {}
  };

  return (
    <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 space-y-5 bg-[#0B0F19] text-slate-100">
      {/* 1. ÜST KONTROL ŞERİDİ (TEK SATIR) */}
      <header
        data-theme-preserve="dark"
        className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-slate-900 border border-slate-800 shadow-lg text-white"
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 pr-2 mr-1 border-r border-slate-700/80">
            <PenTool className="w-4 h-4 text-indigo-400 shrink-0" />
            <h1 className="text-sm sm:text-base font-bold text-white tracking-tight">
              {t("nav_writing", "Writing Studio")}
            </h1>
          </div>

          <button
            type="button"
            onClick={loadFromStory}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
              sourceType === "story"
                ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                : "bg-slate-950/70 text-slate-300 border border-slate-800 hover:text-white"
            }`}
          >
            <span>📖 {t("wr_tab_story", "Hikayeden")}</span>
          </button>

          <button
            type="button"
            onClick={loadFromSpeaking}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
              sourceType === "speaking"
                ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                : "bg-slate-950/70 text-slate-300 border border-slate-800 hover:text-white"
            }`}
          >
            <span>🎙️ {t("wr_tab_speaking", "Konuşmamdan")}</span>
          </button>

          <button
            type="button"
            onClick={loadFromDeck}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
              sourceType === "deck"
                ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                : "bg-slate-950/70 text-slate-300 border border-slate-800 hover:text-white"
            }`}
          >
            <span>🃏 {t("wr_tab_deck", "Destemden")}</span>
          </button>
        </div>

        {/* Sağ: Bölünme Yönü Anahtarı */}
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-950 border border-slate-800 text-xs font-bold">
          <button
            type="button"
            onClick={() => setSplitMode("side_by_side")}
            className={`px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 transition cursor-pointer ${
              splitMode === "side_by_side"
                ? "bg-indigo-600 text-white shadow-sm"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            <span>◫ {t("wr_view_side", "Yan Yana")}</span>
          </button>
          <button
            type="button"
            onClick={() => setSplitMode("top_bottom")}
            className={`px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 transition cursor-pointer ${
              splitMode === "top_bottom"
                ? "bg-indigo-600 text-white shadow-sm"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <Rows2 className="w-3.5 h-3.5" />
            <span>⊟ {t("wr_view_stack", "Üst-Alt")}</span>
          </button>
        </div>
      </header>

      {/* 2. BÖLÜNEBİLİR ÇALIŞMA ALANI */}
      <div
        className={`grid gap-5 items-start ${
          splitMode === "side_by_side" ? "grid-cols-1 lg:grid-cols-2" : "grid-cols-1"
        }`}
      >
        {/* SOL / ÜST PANEL: YAZIM MASASI */}
        <section className="rounded-3xl bg-slate-900/90 border border-slate-800 p-5 shadow-xl space-y-4">
          {/* Hikaye Seçici & Referans Kartı (Yalnızca Hikayeden aktifken) */}
          {sourceType === "story" && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-400 shrink-0">{t("wr_select_story", "Hikaye Seç:")}</span>
                <select
                  value={selectedStoryId}
                  onChange={(e) => handleSelectStory(e.target.value)}
                  className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500"
                >
                  <option value="">{t("wr_select_story_ph", "-- Bir hikaye seçin --")}</option>
                  {storyOptions.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.title} ({st.badge || st.level})
                    </option>
                  ))}
                </select>
              </div>
              {selectedStorySummary && (
                <div className="p-3 rounded-2xl bg-indigo-950/30 border border-indigo-500/30 space-y-1">
                  <div className="text-xs font-bold text-indigo-300">
                    📖 {sourceTitle}
                  </div>
                  <p className="text-[11px] sm:text-xs text-slate-300 leading-relaxed">
                    {selectedStorySummary}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Deste Seçici (Yalnızca Destemden aktifken) */}
          {sourceType === "deck" && decks.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-400 shrink-0">{t("wr_select_deck", "Deste:")}</span>
              <select
                value={selectedDeckId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedDeckId(id);
                  const found = decks.find((d) => d.id === id);
                  setSourceTitle(found?.title || t("wr_default_deck_title", "Kelime Destesi"));
                  loadDeckWords(id);
                }}
                className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500"
              >
                {decks.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Görev & Canlı Yeşil Kelime Havuzu */}
          <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800/80 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs sm:text-sm font-semibold text-slate-200 leading-snug">
                {taskPrompt}
              </p>
              {targetWords.length > 0 && (
                <button
                  type="button"
                  onClick={handleRefreshWords}
                  className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-white transition cursor-pointer shrink-0"
                  title={t("wr_refresh_words_tip", "Hedef kelimeleri yenile")}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {targetWords.length === 0 ? (
              <p className="text-xs text-slate-400 leading-relaxed">
                {t("wr_no_target_words", "Hedef kelimelerle çalışmak için yukarıdan bir Hikaye, Konuşma veya Deste seçin (veya doğrudan serbest yazın).")}
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-2 relative">
                {targetWords.slice(0, 5).map((item) => {
                  const isUsed = matchedWordsSet.has(item.word.toLowerCase());
                  return (
                    <button
                      key={item.word}
                      type="button"
                      onClick={() =>
                        setSelectedWordPopup((prev) =>
                          prev?.word === item.word ? null : item
                        )
                      }
                      className={`px-3 py-1 rounded-full text-xs font-bold border transition cursor-pointer flex items-center gap-1 ${
                        isUsed
                          ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300 shadow-sm shadow-emerald-500/20"
                          : "bg-slate-900 border-slate-700 text-slate-300 hover:border-indigo-500/50"
                      }`}
                    >
                      {isUsed && <Check className="w-3 h-3 text-emerald-400" />}
                      <span>{item.word}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {selectedWordPopup && (
              <div className="p-2.5 rounded-xl bg-slate-900 border border-indigo-500/40 text-xs space-y-1 animate-in fade-in duration-150">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-indigo-300">{selectedWordPopup.word}</span>
                  <span className="text-emerald-400 font-semibold">
                    {selectedWordPopup.meaning || t("wr_meaning_hint_fallback", "Anlam için yazmaya devam edin")}
                  </span>
                </div>
                {selectedWordPopup.example && (
                  <p className="text-[11px] text-slate-400 italic">
                    &ldquo;{selectedWordPopup.example}&rdquo;
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Ferah Editör */}
          <textarea
            ref={textareaRef}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (analyzeError) setAnalyzeError(null);
            }}
            placeholder={t(
              "wr_editor_placeholder",
              "Cümlelerini buraya yaz... Hedef kelimeleri kullandıkça yukarıdaki etiketler yeşile dönecek."
            )}
            className="w-full min-h-[220px] rounded-2xl bg-slate-950 border border-slate-800 focus:border-indigo-500 p-4 text-base sm:text-lg leading-relaxed text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 resize-y"
          />

          {/* Fısıltı Koçu Kalıpları */}
          {showStarters && (
            <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-2.5 animate-in fade-in duration-150">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-amber-300">
                  {t("wr_starters_hdr", "💡 Sentence Starters (Click to insert into editor):")}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleRefreshStarters}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-[11px] font-bold transition cursor-pointer active:scale-95"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{t("wr_btn_refresh", "Yenile")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowStarters(false)}
                    aria-label={t("close", "Kapat")}
                    className="px-2 py-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/70 text-[11px] font-bold transition cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {ideaSpark && (
                <div className="px-3 py-2 rounded-xl bg-indigo-500/15 border border-indigo-400/30 text-xs text-indigo-100 leading-relaxed">
                  ✨ {ideaSpark}
                </div>
              )}

              <div className="space-y-2">
                {sentenceStarters.map((item, idx) => (
                  <button
                    key={`${starterSetIndex}-${idx}`}
                    type="button"
                    onClick={() => handleAppendStarter(item.starter)}
                    className="w-full text-left px-3 py-2.5 rounded-xl bg-slate-950/80 hover:bg-slate-900 border border-slate-800 space-y-1 transition cursor-pointer"
                  >
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300/90 block">
                      {item.label}
                    </span>
                    <span className="text-xs text-slate-100 block">{item.starter}</span>
                    {item.hint && (
                      <span className="text-[11px] text-slate-400 italic block line-clamp-1">
                        {item.hint}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          {analyzeError && (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300 font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{analyzeError}</span>
            </div>
          )}

          {/* Alt Aksiyon Barı */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={handleNeedIdeas}
              className="px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <Lightbulb className="w-3.5 h-3.5" />
              <span>💡 {t("wr_btn_ideas", "Need Ideas?")}</span>
            </button>

            <div className="flex items-center gap-3">
              {!isPro && (
                <span className="text-[11px] font-mono text-slate-400">
                  {t("wr_daily_quota", "Günlük: {used}/{limit}", { used: dailyUsed, limit: FREE_DAILY_LIMIT })}
                </span>
              )}
              <button
                type="button"
                disabled={!text.trim() || isAnalyzing}
                onClick={handleAnalyze}
                className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs sm:text-sm font-bold flex items-center gap-2 shadow-lg shadow-indigo-600/30 transition active:scale-95 cursor-pointer"
              >
                {isAnalyzing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{t("wr_analyzing", "Analiz Ediliyor...")}</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4 text-amber-300" />
                    <span>✨ {t("wr_btn_analyze", "Analiz Et")}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </section>

        {/* SAĞ / ALT PANEL: ANALİZ & KARNE */}
        <section className="rounded-3xl bg-slate-900/90 border border-slate-800 p-5 shadow-xl space-y-4">
          {!analysisResult ? (
            <div className="min-h-[300px] flex flex-col items-center justify-center text-center p-6 space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
                <Sparkles className="w-7 h-7" />
              </div>
              <h2 className="text-base font-bold text-white">{t("wr_report_title", "Yazım Analizi & Karne")}</h2>
              <p className="text-xs sm:text-sm text-slate-400 max-w-md leading-relaxed">
                {t("wr_report_empty_prefix", "Metnini tamamlayıp")}{" "}
                <strong className="text-indigo-300">{t("wr_btn_analyze", "Analiz Et")}</strong>{" "}
                {t(
                  "wr_report_empty_suffix",
                  "butonuna bastığında yazım, gramer ve {level} akıcılık karnen burada açılacak.",
                  { level: activeLevel }
                )}
              </p>
            </div>
          ) : (
            <div className="space-y-4 animate-in fade-in duration-200">
              {/* 1. CEFR Seviye Rozeti & Doğru Kullanılan Hedef Kelimeler */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800">
                <div className="flex items-center gap-2">
                  <span className="px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-500/40 text-indigo-300 text-xs font-black">
                    {t("wr_level_badge", "Yazının Seviyesi: {level}", { level: analysisResult.cefr_level })}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(analysisResult.used_target_words || []).map((w) => (
                    <span
                      key={w}
                      className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[11px] font-bold"
                    >
                      ✓ {w}
                    </span>
                  ))}
                </div>
              </div>

              {/* 2. Yazım & Gramer Düzeltmeleri (Diff View) */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  {t("wr_corrections_hdr", "Yazım & Gramer Düzeltmeleri")}
                </h3>
                {analysisResult.corrections.length === 0 ? (
                  <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 font-semibold">
                    {t("wr_no_errors", "Harika! Kritik bir yazım veya gramer hatası bulunmadı.")}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {analysisResult.corrections.map((corr, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-1"
                      >
                        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                          <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 line-through">
                            {corr.original}
                          </span>
                          <span className="text-slate-500">→</span>
                          <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                            {corr.corrected}
                          </span>
                        </div>
                        <p className="text-xs text-slate-300">{corr.explanation}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 3. Altın Versiyon (Dinamik Seviye Doğal Akış) & Önerilen Kelimeler */}
              <div className="p-4 rounded-2xl bg-gradient-to-br from-indigo-950/50 via-slate-950/80 to-emerald-950/30 border border-indigo-500/35 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-amber-300">
                    ✨ {t("wr_gold_version", "Altın Versiyon (Hedef: {level})", { level: activeLevel })}
                  </span>
                  <button
                    type="button"
                    onClick={() => speakPreview(analysisResult.c1_natural_version)}
                    className="px-2.5 py-1 rounded-full bg-slate-900 border border-slate-700 text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5 text-indigo-400" />
                    <span>{t("wr_listen", "Dinle")}</span>
                  </button>
                </div>
                <p className="text-sm text-slate-100 leading-relaxed">
                  {analysisResult.c1_natural_version}
                </p>

                {analysisResult.suggested_words.length > 0 && (
                  <div className="pt-2 border-t border-slate-800/80 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-400">
                        {t("wr_suggested_words_hdr", "Desteye Eklenebilecek Yeni Kelimeler:")}
                      </span>
                      {decks.length > 0 ? (
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] text-slate-400">{t("wr_target_deck_lbl", "Hedef Deste:")}</span>
                          <select
                            value={selectedDeckId}
                            onChange={(e) => setSelectedDeckId(e.target.value)}
                            className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-white focus:outline-none focus:border-indigo-500"
                          >
                            {decks.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.title}
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : (
                        <span className="text-[11px] font-semibold text-amber-300">
                          {t("wr_create_deck_first", "Önce Kelime Havuzu'ndan bir deste oluşturun")}
                        </span>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      {analysisResult.suggested_words.map((sw) => {
                        const isSaved = Boolean(savedSuggestedWords[sw.word]);
                        return (
                          <div
                            key={sw.word}
                            className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-950/80 border border-slate-800 text-xs"
                          >
                            <div className="min-w-0">
                              <span className="font-bold text-white">{sw.word}</span>
                              {sw.phonetic && (
                                <span className="ml-1.5 text-[10px] font-mono text-indigo-300">
                                  {sw.phonetic}
                                </span>
                              )}
                              <span className="ml-2 text-emerald-300">— {sw.meaning}</span>
                            </div>
                            <button
                              type="button"
                              disabled={isSaved || savingWordKey === sw.word || decks.length === 0}
                              onClick={() => handleSaveSuggestedWord(sw)}
                              className={`px-2.5 py-1 rounded-lg font-bold text-[11px] shrink-0 flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                                isSaved
                                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                                  : "bg-indigo-600 hover:bg-indigo-500 text-white"
                              }`}
                            >
                              {isSaved ? (
                                <>
                                  <Check className="w-3 h-3" />
                                  <span>{t("wr_added", "Eklendi")}</span>
                                </>
                              ) : (
                                <>
                                  <Plus className="w-3 h-3" />
                                  <span>{t("wr_add_to_deck", "Desteye Ekle")}</span>
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* 4. Opsiyonel Sınıf Ödevi Teslimi */}
              {activeClass && (
                <button
                  type="button"
                  disabled={homeworkSent || sendingHomework}
                  onClick={handleSendHomeworkToClass}
                  className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {homeworkSent
                      ? t("wr_hw_sent", "✓ Ödev {className} Sınıfına Gönderildi", { className: activeClass.className })
                      : t("wr_hw_send", "📤 Ödevi Sınıfa Gönder ({className})", { className: activeClass.className })}
                  </span>
                </button>
              )}
            </div>
          )}
        </section>
      </div>

      {/* 3. AÇILIR/KAPANIR YAZIM ARŞİVİM ÇEKMECESİ */}
      <section className="rounded-2xl bg-slate-900/80 border border-slate-800 overflow-hidden">
        <button
          type="button"
          onClick={() => setArchiveOpen((prev) => !prev)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-xs sm:text-sm font-bold text-slate-200 hover:bg-slate-800/50 transition cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Archive className="w-4 h-4 text-indigo-400" />
            <span>🗂️ {t("wr_archive_title", "Yazım Arşivim ({count})", { count: archiveList.length })}</span>
          </span>
          {archiveOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {archiveOpen && (
          <div className="p-4 pt-0 space-y-2.5 border-t border-slate-800/80">
            {archiveList.length === 0 ? (
              <p className="text-xs text-slate-400 py-3 text-center">
                {t("wr_archive_empty", "Henüz kaydedilmiş bir yazım çalışmanız bulunmuyor.")}
              </p>
            ) : (
              archiveList.map((entry) => (
                <div
                  key={entry.id}
                  className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-indigo-300">{entry.sourceTitle}</span>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 font-mono font-bold">
                      {entry.cefrLevel}
                    </span>
                  </div>
                  <p className="text-xs text-slate-200 line-clamp-2">{entry.text}</p>
                  <p className="text-[11px] text-emerald-300/90 italic line-clamp-2">
                    {t("wr_natural_flow", "{level} Doğal Akış:", { level: entry.cefrLevel })} {entry.c1Version}
                  </p>
                </div>
              ))
            )}
          </div>
        )}
      </section>
    </main>
  );
}

export default function WritingStudioPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#0B0F19] text-white flex items-center justify-center">
          <div className="w-6 h-6 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <WritingStudioContent />
    </Suspense>
  );
}
