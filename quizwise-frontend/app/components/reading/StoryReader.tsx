"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import dynamic from "next/dynamic";
const WordCardModal = dynamic(() => import("./WordCardModal"), { ssr: false });
const SentenceShadowingWidget = dynamic(() => import("./SentenceShadowingWidget"), { ssr: false });
const SentenceXRayModal = dynamic(() => import("./SentenceXRayModal"), { ssr: false });
import TargetVocabularyFlashcards from "./TargetVocabularyFlashcards";
import {
    getCompactCefrBadge,
    localizeStoryReadTime,
    localizeStoryCategoryLabel,
} from "./storyCardI18n";
import { useLanguage } from "../../context/LanguageContext";
import { useAuth } from "../../context/AuthContext";
import { useUserStories } from "../../context/UserStoriesContext";
import { getReadingProgressKey } from "../../utils/readingStorage";
import { useAppTheme } from "../../context/ThemeContext";
import { useRouter } from "next/navigation";
import {
    Sparkles,
    CheckCircle,
    ArrowLeft,
    Bookmark,
    BookmarkCheck,
    Share2,
    HelpCircle,
    Check,
    X,
    Trophy,
    BookOpen,
    ChevronLeft,
    ChevronRight,
    Play,
    Pause,
    SkipBack,
    SkipForward,
    Moon,
    Coffee,
    Sun,
    Mic,
    Lightbulb,
    Loader2,
    Clock,
} from "lucide-react";
import { API_BASE } from "../../config";
import {
    DEFAULT_NEURAL_VOICE,
    NEURAL_VOICES,
    buildNeuralTtsStreamUrl,
    getNeuralVoiceShortName,
    getStoredNeuralVoice,
    setStoredNeuralVoice,
    warmUpNeuralTtsBackend,
} from "../../utils/ttsVoices";
import {
    rewardReadingStoryComplete,
    rewardReadingQuestionCorrect,
} from "../../utils/rewardEngine";

export type ReaderViewMode = "book" | "focus";
export type ReaderTheme = "dark" | "sepia" | "light";
export type ReaderFontFamily = "sans" | "serif";
export type ReaderFontSize = "base" | "lg" | "xl";

interface StoryData {
    id?: string;
    title: string;
    level: string;
    cefr?: string;
    category?: string;
    readTime?: string;
    topic?: string;
    content: string;
    target_vocabulary?: Array<{
        word: string;
        phonetic?: string;
        turkish_meaning: string;
        context_sentence?: string;
    }>;
    comprehension_questions?: Array<{
        question: string;
        options: string[];
        correct_answer_index: number;
        explanation?: string;
        distractor_reasons?: Record<number, string>;
    }>;
    coverImage?: string;
    wordCount?: number | string;
    isUserStory?: boolean;
}

interface StoryReaderProps {
    story: StoryData;
    decks: Array<{ id: string; title: string }>;
    selectedDeckId: string;
    onBackToLibrary?: () => void;
    onCompleteStory?: (storyId: string) => void;
    onShareStory?: (story: StoryData) => void;
}

interface SentenceItem {
    globalIndex: number;
    text: string;
    paragraphIndex: number;
    tokens: string[];
}

interface BookPage {
    pageIndex: number;
    sentences: SentenceItem[];
    wordCount: number;
}

interface CleanQuestion {
    question: string;
    options: string[];
    correct_answer_index: number;
    explanation?: string;
    distractor_reasons?: Record<number, string>;
}

// Web Audio API ile sıfır gecikmeli, yerel ve tok şık tıklama sesi (Synthesized Click SFX)
let sharedAudioContext: AudioContext | null = null;

const playClickSound = () => {
    if (typeof window === "undefined") return;
    try {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioContextClass) return;

        if (!sharedAudioContext || sharedAudioContext.state === "closed") {
            sharedAudioContext = new AudioContextClass();
        }

        // Mobil tarayıcılardaki AudioContext kilidini kaldırmak için resume() kontrolü
        if (sharedAudioContext.state === "suspended") {
            sharedAudioContext.resume().catch(() => {});
        }

        const ctx = sharedAudioContext;
        const now = ctx.currentTime;
        const duration = 0.035; // 35ms anlık click süresi

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        // Hafif, modern ve tok bir tıklama efekti için sinüs dalgası (400Hz -> 150Hz)
        osc.type = "sine";
        osc.frequency.setValueAtTime(400, now);
        osc.frequency.exponentialRampToValueAtTime(150, now + duration);

        // Kulak tırmalamayacak şekilde sönümleme (%18 seviyesinden 0'a)
        gain.gain.setValueAtTime(0.18, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(now);
        osc.stop(now + duration);
    } catch {
        // Tarayıcı ses kısıtlaması durumunda sessizce yut
    }
};

// Web Audio API ile doğru / yanlış yanıt ses efektleri
const playAnswerSound = (isCorrect: boolean) => {
    if (typeof window === "undefined") return;
    try {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioContextClass) return;

        if (!sharedAudioContext || sharedAudioContext.state === "closed") {
            sharedAudioContext = new AudioContextClass();
        }

        if (sharedAudioContext.state === "suspended") {
            sharedAudioContext.resume().catch(() => {});
        }

        const ctx = sharedAudioContext;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        if (isCorrect) {
            // İki tonlu pozitif başarı zili (Do - Sol / 523Hz -> 784Hz)
            osc.type = "sine";
            osc.frequency.setValueAtTime(523.25, now);
            osc.frequency.setValueAtTime(783.99, now + 0.08);
            gain.gain.setValueAtTime(0.14, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.24);
        } else {
            // Yumuşak, kırmayan hata uyarısı (300Hz -> 180Hz)
            osc.type = "triangle";
            osc.frequency.setValueAtTime(300, now);
            osc.frequency.exponentialRampToValueAtTime(180, now + 0.2);
            gain.gain.setValueAtTime(0.16, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.2);
        }
    } catch {
        // Tarayıcı ses kısıtlamasında sessizce yut
    }
};

export default function StoryReader({
    story,
    decks,
    selectedDeckId,
    onBackToLibrary,
    onCompleteStory,
    onShareStory,
}: StoryReaderProps) {
    const { t, language } = useLanguage();
    const router = useRouter();

    // Kullanıcı Hikayeleri Kaydetme & Toast
    const { userStories, saveUserStory, deleteUserStory, isStorySaved } = useUserStories();
    const [showSaveToast, setShowSaveToast] = useState(false);
    const isSaved = isStorySaved(story.id || story.title);
    const rootRef = useRef<HTMLDivElement>(null);
    const [coverImgError, setCoverImgError] = useState(false);

    // Hikâye açıldığında veya değiştiğinde sayfayı anında en üste (kapak fotoğrafına) kaydır
    useEffect(() => {
        setCoverImgError(false);
        if (typeof window !== "undefined") {
            window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
        }
        let parent: HTMLElement | null = rootRef.current?.parentElement || null;
        while (parent) {
            if (parent.scrollTop > 0) {
                parent.scrollTop = 0;
            }
            parent = parent.parentElement;
        }
    }, [story.id, story.title]);

    const handleToggleBookmark = () => {
        const targetId = (story.id || "").trim().toLowerCase();
        const targetTitle = (story.title || "").trim().toLowerCase();
        const existing = userStories.find(
            (s) =>
                (targetId && s.id.toLowerCase() === targetId) ||
                (targetTitle && s.title.toLowerCase() === targetTitle)
        );
        if (existing) {
            deleteUserStory(existing.id);
            setShowSaveToast(false);
            return;
        }
        saveUserStory({
            id: story.id,
            title: story.title,
            level: story.level,
            topic: story.topic || "Özel Okuma",
            content: story.content,
            coverImage: story.coverImage,
            wordCount: story.wordCount,
            target_vocabulary: story.target_vocabulary,
            comprehension_questions: story.comprehension_questions,
            isUserStory: true,
        });
        setShowSaveToast(true);
        setTimeout(() => {
            setShowSaveToast(false);
        }, 3200);
    };

    // 1. DUAL-READER GÖRÜNÜM STATE'İ VE ANAHTARI ('book' | 'focus')
    const [readerMode, setReaderMode] = useState<ReaderViewMode>(() => {
        if (typeof window !== "undefined") {
            const saved = localStorage.getItem("vocaship_reader_mode") || localStorage.getItem("vocaship_reader_view");
            if (saved === "book" || saved === "focus") return saved;
        }
        return "book";
    });
    const readerView = readerMode;
    const setReaderView = setReaderMode;

    // 2. Apple Books Tipografi & Tema State'leri
    const [readerTheme, setReaderTheme] = useState<ReaderTheme>(() => {
        if (typeof window !== "undefined") {
            const saved = localStorage.getItem("vocaship_reader_theme");
            if (saved === "dark" || saved === "sepia" || saved === "light") return saved;
        }
        return "dark";
    });

    const [fontFamily, setFontFamily] = useState<ReaderFontFamily>(() => {
        if (typeof window !== "undefined") {
            const saved = localStorage.getItem("vocaship_reader_font");
            if (saved === "sans" || saved === "serif") return saved;
        }
        return "sans";
    });

    const [fontSize, setFontSize] = useState<ReaderFontSize>(() => {
        if (typeof window !== "undefined") {
            const saved = localStorage.getItem("vocaship_reader_size");
            if (saved === "base" || saved === "lg" || saved === "xl") return saved;
        }
        return "lg";
    });

    const [isTypoMenuOpen, setIsTypoMenuOpen] = useState(false);
    const typoMenuRef = useRef<HTMLDivElement>(null);

    // Küresel Tema Değişimini Dinle ve Reader ile Senkronize Et
    const { theme: appTheme, isDark } = useAppTheme();

    useEffect(() => {
        setReaderTheme(appTheme);
    }, [appTheme]);

    // 3. Kitap Sayfalama & Cümle Bazlı Ses Takibi (Read-Along) State'leri
    const [currentPage, setCurrentPage] = useState<number>(0);
    const [activeSentenceIdx, setActiveSentenceIdx] = useState<number>(0);
    const [playbackRate, setPlaybackRate] = useState<number>(1.0);
    const [isPlaying, setIsPlaying] = useState<boolean>(false);
    const [isAudioLoading, setIsAudioLoading] = useState<boolean>(false);
    const [activeVoiceId, setActiveVoiceId] = useState<string>(() => {
        if (typeof window !== "undefined") {
            return localStorage.getItem("vocaship_neural_voice") || DEFAULT_NEURAL_VOICE;
        }
        return DEFAULT_NEURAL_VOICE;
    });
    const activeVoiceName = getNeuralVoiceShortName(activeVoiceId);

    // Refs for safe async callbacks and HTML5 neural audio
    const isPlayingRef = useRef<boolean>(false);
    isPlayingRef.current = isPlaying;

    const activeSentenceIdxRef = useRef<number>(activeSentenceIdx);
    activeSentenceIdxRef.current = activeSentenceIdx;

    const playbackRateRef = useRef<number>(playbackRate);
    playbackRateRef.current = playbackRate;

    const activeVoiceIdRef = useRef<string>(activeVoiceId);
    activeVoiceIdRef.current = activeVoiceId;

    useEffect(() => {
        const syncVoice = () => {
            if (typeof window !== "undefined") {
                const stored = localStorage.getItem("vocaship_neural_voice") || DEFAULT_NEURAL_VOICE;
                setActiveVoiceId(stored);
                activeVoiceIdRef.current = stored;
            }
        };
        syncVoice();
        window.addEventListener("vocaship-voice-change", syncVoice);
        window.addEventListener("storage", syncVoice);
        return () => {
            window.removeEventListener("vocaship-voice-change", syncVoice);
            window.removeEventListener("storage", syncVoice);
        };
    }, []);

    const activeAudioRef = useRef<HTMLAudioElement | null>(null);
    const audioRef = activeAudioRef;
    const chainTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const wordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const ttsAbortControllerRef = useRef<AbortController | null>(null);
    const prefetchAbortControllerRef = useRef<AbortController | null>(null);
    const audioBlobCacheRef = useRef<Map<string, Blob>>(new Map());
    const prefetchPromiseMapRef = useRef<Map<string, Promise<Blob | null>>>(new Map());
    const playbackSessionRef = useRef<number>(0);
    const [activeWordIndex, setActiveWordIndex] = useState<number | null>(null);

    // Etkileşim & İlerleme State'leri
    const [selectedWord, setSelectedWord] = useState<string | null>(null);
    const [activeSentence, setActiveSentence] = useState<string>("");
    const [savedWords, setSavedWords] = useState<Set<string>>(new Set());
    const [lastReadParagraph, setLastReadParagraph] = useState<number>(0);
    const [isCompleted, setIsCompleted] = useState<boolean>(false);
    const [userAnswers, setUserAnswers] = useState<Record<number, number>>({});
    const [isShadowingOpen, setIsShadowingOpen] = useState<boolean>(false);
    const [shadowingSentenceIdx, setShadowingSentenceIdx] = useState<number>(0);
    const [isXRayOpen, setIsXRayOpen] = useState<boolean>(false);
    const [xRaySentenceIdx, setXRaySentenceIdx] = useState<number>(0);

    // Mikro Telaffuz & Gölgeleme (Shadowing) tetikleyicisi
    const handleOpenShadowing = useCallback((sentenceIdx?: number) => {
        playClickSound();
        const targetIdx = typeof sentenceIdx === "number" ? sentenceIdx : activeSentenceIdx;
        setShadowingSentenceIdx(targetIdx);
        setActiveSentenceIdx(targetIdx);
        setIsShadowingOpen(true);
    }, [activeSentenceIdx]);

    // X-Ray Cümle Röntgeni tetikleyicisi
    const handleOpenXRay = useCallback((sentenceIdx?: number) => {
        playClickSound();
        const targetIdx = typeof sentenceIdx === "number" ? sentenceIdx : activeSentenceIdx;
        setXRaySentenceIdx(targetIdx);
        setActiveSentenceIdx(targetIdx);
        setIsXRayOpen(true);
    }, [activeSentenceIdx]);

    // Paragraf referansları (kaldığı yere scroll yapmak için)
    const paragraphRefs = useRef<(HTMLParagraphElement | null)[]>([]);

    const storyKey = story.id || `story_${story.title.toLowerCase().replace(/\s+/g, "_")}`;

    const paragraphs = useMemo(() => {
        return story.content.split("\n").filter((p) => p.trim().length > 0);
    }, [story.content]);

    // Tüm hikayeyi sıralı cümle havuzuna dönüştür (Kısaltma ve tırnak korumalı ses-metin uyumu)
    const allSentences = useMemo<SentenceItem[]>(() => {
        const list: SentenceItem[] = [];
        let globalCounter = 0;

        paragraphs.forEach((para, pIdx) => {
            // Noktalamadan sonra gelen tırnak ve parantezleri de cümlenin içine alan korumalı ayırma
            const abbreviations = /\b(Mr|Mrs|Ms|Dr|Prof|Sr|Jr|vs|etc|e\.g|i\.e)\./gi;
            const protectedText = para.replace(abbreviations, (match) => match.replace(".", "§DOT§"));

            const raw = protectedText
                .split(/(?<=[.!?…]["'”’\)\]]*)\s+/)
                .map((s) => s.replace(/§DOT§/g, ".").trim())
                .filter((s) => s.length > 0);

            raw.forEach((st) => {
                const tokens = st.split(/\s+/).filter((t) => t.length > 0);
                list.push({
                    globalIndex: globalCounter++,
                    text: st,
                    paragraphIndex: pIdx,
                    tokens,
                });
            });
        });

        return list;
    }, [paragraphs]);

    // Kitap Modu: Metni anlamlı 55-95 kelimelik sayfalara böl
    const pages = useMemo<BookPage[]>(() => {
        if (allSentences.length === 0) return [];
        const result: BookPage[] = [];
        let curSentences: SentenceItem[] = [];
        let curWordCount = 0;

        for (const sent of allSentences) {
            const sWords = sent.tokens.length;
            if (curSentences.length > 0 && curWordCount >= 55 && (curWordCount + sWords > 95 || curSentences.length >= 4)) {
                result.push({
                    pageIndex: result.length,
                    sentences: curSentences,
                    wordCount: curWordCount,
                });
                curSentences = [sent];
                curWordCount = sWords;
            } else {
                curSentences.push(sent);
                curWordCount += sWords;
            }
        }

        if (curSentences.length > 0) {
            result.push({
                pageIndex: result.length,
                sentences: curSentences,
                wordCount: curWordCount,
            });
        }

        return result;
    }, [allSentences]);

    const totalPages = Math.max(1, pages.length);

    // Güvenli ve Kesintisiz Sayfa Değiştirme
    const goToPage = useCallback(
        (targetPage: number) => {
            const nextP = Math.max(0, Math.min(totalPages - 1, targetPage));
            setCurrentPage(nextP);
            const firstSentence = pages[nextP]?.sentences?.[0];
            if (firstSentence) {
                setActiveSentenceIdx(firstSentence.globalIndex);
                activeSentenceIdxRef.current = firstSentence.globalIndex;
            }
        },
        [totalPages, pages]
    );

    // Tipografi Dış Tıklama Dinleyicisi
    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (typoMenuRef.current && !typoMenuRef.current.contains(e.target as Node)) {
                setIsTypoMenuOpen(false);
            }
        };
        if (isTypoMenuOpen) {
            document.addEventListener("mousedown", handleClickOutside);
        }
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, [isTypoMenuOpen]);

    // YALNIZCA sesli okuma oynatılırken (isPlaying) cümle diğer sayfaya geçtiğinde sayfayı otomatik çevir
    useEffect(() => {
        if (isPlaying && readerView === "book" && pages.length > 0) {
            const targetPage = pages.findIndex((p) =>
                p.sentences.some((s) => s.globalIndex === activeSentenceIdx)
            );
            if (targetPage !== -1 && targetPage !== currentPage) {
                setCurrentPage(targetPage);
            }
        }
    }, [isPlaying, activeSentenceIdx, readerView, pages, currentPage]);

    // Klavye ile sayfa çevirme (< ve > okları)
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (["INPUT", "TEXTAREA"].includes((e.target as HTMLElement)?.tagName)) return;

            if (e.key === "ArrowLeft") {
                if (readerView === "book") {
                    goToPage(currentPage - 1);
                }
            } else if (e.key === "ArrowRight") {
                if (readerView === "book") {
                    goToPage(currentPage + 1);
                }
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [readerView, currentPage, goToPage]);

    // Ses akışını ve zamanlayıcıları sıfır gecikmeyle durdurma (Session Invalidation)
    const stopAudio = useCallback(() => {
        playbackSessionRef.current += 1;
        if (ttsAbortControllerRef.current) {
            try {
                ttsAbortControllerRef.current.abort();
            } catch {}
            ttsAbortControllerRef.current = null;
        }
        if (chainTimerRef.current) {
            clearTimeout(chainTimerRef.current);
            chainTimerRef.current = null;
        }
        if (wordTimerRef.current) {
            clearInterval(wordTimerRef.current);
            wordTimerRef.current = null;
        }
        if (activeAudioRef.current) {
            const aud = activeAudioRef.current;
            activeAudioRef.current = null;
            try {
                aud.onplay = null;
                aud.onended = null;
                aud.onerror = null;
                aud.ontimeupdate = null;
                aud.pause();
                aud.currentTime = 0;
                aud.src = "";
            } catch {}
        }
        setIsAudioLoading(false);
        setActiveWordIndex(null);
    }, []);

    const getAudioCacheKey = useCallback((text: string, voice: string) => `${voice}::${text}`, []);

    // Cümle sesini arka planda Blob olarak ön belleğe alan yardımcı (mükerrer istek önlemeli)
    const prefetchSentenceBlob = useCallback(
        (sentenceText: string, voice: string, signal?: AbortSignal): Promise<Blob | null> => {
            const clean = sentenceText.trim();
            if (!clean || typeof window === "undefined") return Promise.resolve(null);
            const resolvedVoice = voice || DEFAULT_NEURAL_VOICE;
            const cacheKey = getAudioCacheKey(clean, resolvedVoice);

            const cached = audioBlobCacheRef.current.get(cacheKey);
            if (cached && cached.size > 0) {
                return Promise.resolve(cached);
            }

            const inFlight = prefetchPromiseMapRef.current.get(cacheKey);
            if (inFlight) return inFlight;

            const streamUrl = buildNeuralTtsStreamUrl(API_BASE, clean, resolvedVoice);
            const localController = new AbortController();
            const timeoutId = setTimeout(() => localController.abort(), 12000);

            const onExternalAbort = () => localController.abort();
            if (signal) {
                if (signal.aborted) {
                    clearTimeout(timeoutId);
                    return Promise.resolve(null);
                }
                signal.addEventListener("abort", onExternalAbort, { once: true });
            }

            const promise = (async (): Promise<Blob | null> => {
                try {
                    const res = await fetch(streamUrl, { signal: localController.signal });
                    clearTimeout(timeoutId);
                    if (!res.ok) return null;
                    const blob = await res.blob();
                    if (!blob || blob.size === 0) return null;

                    if (audioBlobCacheRef.current.size >= 24) {
                        const oldestKey = audioBlobCacheRef.current.keys().next().value;
                        if (oldestKey) audioBlobCacheRef.current.delete(oldestKey);
                    }
                    audioBlobCacheRef.current.set(cacheKey, blob);
                    return blob;
                } catch {
                    clearTimeout(timeoutId);
                    return null;
                } finally {
                    if (signal) {
                        signal.removeEventListener("abort", onExternalAbort);
                    }
                    prefetchPromiseMapRef.current.delete(cacheKey);
                }
            })();

            prefetchPromiseMapRef.current.set(cacheKey, promise);
            return promise;
        },
        [getAudioCacheKey]
    );

    // Hikaye ekrana yüklendiği an backend'i uyandır (/health) ve ilk cümlenin nöral MP3 sesini ön belleğe al
    useEffect(() => {
        if (typeof window === "undefined") return;

        // 1. Backend sunucusunu arka planda uyandır (Render cold-start ön ısıtma)
        warmUpNeuralTtsBackend(API_BASE);

        // 2. İlk cümlenin TTS sesini seçili nöral karakterle arka planda Blob olarak ön belleğe al
        const firstSentenceText = allSentences[0]?.text?.trim();
        if (!firstSentenceText) return;

        if (prefetchAbortControllerRef.current) {
            try {
                prefetchAbortControllerRef.current.abort();
            } catch {}
        }
        const controller = new AbortController();
        prefetchAbortControllerRef.current = controller;

        const voice = activeVoiceIdRef.current || activeVoiceId || DEFAULT_NEURAL_VOICE;
        prefetchSentenceBlob(firstSentenceText, voice, controller.signal);

        return () => {
            try {
                controller.abort();
            } catch {}
        };
    }, [storyKey, allSentences, activeVoiceId, prefetchSentenceBlob]);

    const handleDebateStory = useCallback(() => {
        stopAudio();
        if (typeof window !== "undefined") {
            const vocabList = Array.isArray(story.target_vocabulary)
                ? story.target_vocabulary.map((v: any) =>
                    typeof v === "string" ? v : v.word
                )
                : [];

            const storyLevel = (story as any).cefr || story.level || "B1";
            const storySnippet = (story.content || "").slice(0, 450);

            const resolvedVoiceId = activeVoiceIdRef.current || activeVoiceId || getStoredNeuralVoice();

            const storyContext = {
                storyId: story.id,
                title: story.title,
                level: storyLevel,
                snippet: storySnippet,
                content: storySnippet,
                target_vocabulary: vocabList,
                targetWords: vocabList,
                topic: story.topic || "",
                full_vocabulary: story.target_vocabulary || [],
                voiceId: resolvedVoiceId,
            };

            sessionStorage.setItem("vocaship_active_story_context", JSON.stringify(storyContext));
            sessionStorage.setItem("active_story_context", JSON.stringify(storyContext));
            sessionStorage.setItem("vocaship_neural_voice", resolvedVoiceId);
            router.push(
                `/speaking?mode=story_debate&storyId=${encodeURIComponent(story.id || "")}&voice=${encodeURIComponent(resolvedVoiceId)}`
            );
        }
    }, [stopAudio, story, router, activeVoiceId]);

    const handleWriteAboutStory = useCallback(() => {
        stopAudio();
        if (typeof window !== "undefined") {
            const rawTargetWords = (story as any).target_words;
            const vocabList = Array.isArray(story.target_vocabulary)
                ? story.target_vocabulary.map((v: any) => v.word || v).filter(Boolean)
                : Array.isArray(rawTargetWords)
                ? rawTargetWords
                : [];
            const payload = {
                sourceType: "story",
                id: story.id,
                storyId: story.id,
                title: story.title,
                level: (story as any).cefr || story.level || "B1",
                topic: story.topic || "",
                content: story.content || "",
                snippet: (story.content || "").slice(0, 450),
                target_vocabulary: story.target_vocabulary || vocabList,
                full_vocabulary: story.target_vocabulary || [],
            };
            const serialized = JSON.stringify(payload);
            sessionStorage.setItem("vocaship_active_writing_context", serialized);
            sessionStorage.setItem("vocaship_active_story_context", serialized);
            router.push("/writing?source=story");
        }
    }, [stopAudio, story, router]);

    const playSentenceAudioRef = useRef<(index: number) => void>(() => {});

    // Kesintisiz Saf Nöral TTS Oynatma (12s Timeout + Ön Bellek + Canlı Karaoke Kelime Takibi, Robotik Fallback Yok)
    const handlePlayAudio = useCallback(
        (index: number) => {
            if (typeof window === "undefined") return;
            if (index < 0 || index >= allSentences.length) {
                setIsPlaying(false);
                setIsAudioLoading(false);
                setActiveSentenceIdx(0);
                activeSentenceIdxRef.current = 0;
                setActiveWordIndex(null);
                stopAudio();
                return;
            }

            // Yeni cümle başlatmadan önce önceki tüm ses ve bekleyen istekleri temizle
            const sessionId = ++playbackSessionRef.current;
            if (ttsAbortControllerRef.current) {
                try {
                    ttsAbortControllerRef.current.abort();
                } catch {}
                ttsAbortControllerRef.current = null;
            }
            if (chainTimerRef.current) {
                clearTimeout(chainTimerRef.current);
                chainTimerRef.current = null;
            }
            if (wordTimerRef.current) {
                clearInterval(wordTimerRef.current);
                wordTimerRef.current = null;
            }
            if (audioRef.current) {
                try {
                    audioRef.current.onplay = null;
                    audioRef.current.onended = null;
                    audioRef.current.onerror = null;
                    audioRef.current.ontimeupdate = null;
                    audioRef.current.pause();
                    audioRef.current.src = "";
                } catch {}
                audioRef.current = null;
            }

            const sentenceItem = allSentences[index];
            const sentenceText = sentenceItem?.text?.trim();
            const tokens = sentenceItem?.tokens || [];

            if (!sentenceText) {
                if (index < allSentences.length - 1) {
                    const nextIdx = index + 1;
                    setActiveSentenceIdx(nextIdx);
                    activeSentenceIdxRef.current = nextIdx;
                    playSentenceAudioRef.current(nextIdx);
                } else {
                    setIsPlaying(false);
                    setIsAudioLoading(false);
                    setActiveSentenceIdx(0);
                    activeSentenceIdxRef.current = 0;
                    setActiveWordIndex(null);
                }
                return;
            }

            // İndeksi ve ilk kelime vurgusunu senkron güncelle
            setActiveSentenceIdx(index);
            activeSentenceIdxRef.current = index;
            setActiveWordIndex(0);
            setIsPlaying(true);

            // Kitap Modu aktifse okunan cümlenin olduğu sayfayı anında aç
            if (readerView === "book" && pages.length > 0) {
                const targetPage = pages.findIndex((p) =>
                    p.sentences.some((s) => s.globalIndex === index)
                );
                if (targetPage !== -1 && targetPage !== currentPage) {
                    setCurrentPage(targetPage);
                }
            }

            // DOM güncellendikten sonra yumuşak kaydır
            setTimeout(() => {
                try {
                    const el = document.querySelector(`[data-sentence-index="${index}"]`);
                    if (el) {
                        el.scrollIntoView({ behavior: "smooth", block: "nearest" });
                    }
                } catch {}
            }, 60);

            const voice =
                activeVoiceIdRef.current ||
                localStorage.getItem("vocaship_neural_voice") ||
                DEFAULT_NEURAL_VOICE;
            const speed = playbackRateRef.current || 1.0;

            // Sıradaki cümleye geçiş yardımcı fonksiyonu
            const advanceToNextSentence = () => {
                if (playbackSessionRef.current !== sessionId) return;
                if (wordTimerRef.current) {
                    clearInterval(wordTimerRef.current);
                    wordTimerRef.current = null;
                }
                if (index < allSentences.length - 1) {
                    const nextIdx = index + 1;
                    setActiveSentenceIdx(nextIdx);
                    activeSentenceIdxRef.current = nextIdx;
                    playSentenceAudioRef.current(nextIdx);
                } else {
                    setIsPlaying(false);
                    setIsAudioLoading(false);
                    setActiveSentenceIdx(0);
                    activeSentenceIdxRef.current = 0;
                    setActiveWordIndex(null);
                }
            };

            const playNeuralBlob = async (audioBlob: Blob) => {
                if (playbackSessionRef.current !== sessionId) return;
                const objectUrl = URL.createObjectURL(audioBlob);
                const audio = new Audio(objectUrl);
                audio.playbackRate = speed;
                audioRef.current = audio;

                audio.onplay = () => {
                    if (playbackSessionRef.current !== sessionId) return;
                    setIsAudioLoading(false);
                    setIsPlaying(true);
                    setActiveWordIndex(0);
                    // Bir sonraki cümleyi kesintisiz akış için arka planda ön belleğe al
                    const nextSentenceText = allSentences[index + 1]?.text?.trim();
                    if (nextSentenceText) {
                        prefetchSentenceBlob(nextSentenceText, voice);
                    }
                };

                // Nöral seste kelime takibini ses süresine göre eşzamanlı ilerlet
                audio.ontimeupdate = () => {
                    if (playbackSessionRef.current !== sessionId || tokens.length === 0) return;
                    const dur = audio.duration;
                    if (dur && isFinite(dur) && dur > 0) {
                        const ratio = Math.min(0.999, Math.max(0, audio.currentTime / dur));
                        const wIdx = Math.floor(ratio * tokens.length);
                        setActiveWordIndex(wIdx);
                    }
                };

                audio.onended = () => {
                    URL.revokeObjectURL(objectUrl);
                    advanceToNextSentence();
                };

                audio.onerror = () => {
                    URL.revokeObjectURL(objectUrl);
                    if (playbackSessionRef.current !== sessionId) return;
                    console.warn("Nöral TTS ses akışı oynatılamadı (robotik fallback kapalı).");
                    setIsAudioLoading(false);
                    setIsPlaying(false);
                    setActiveWordIndex(null);
                };

                await audio.play();
            };

            // 1. Ön bellekte hazır Blob varsa milisaniyede çal
            const cacheKey = getAudioCacheKey(sentenceText, voice);
            const cachedBlob = audioBlobCacheRef.current.get(cacheKey);
            if (cachedBlob && cachedBlob.size > 0) {
                setIsAudioLoading(false);
                playNeuralBlob(cachedBlob).catch((err) => {
                    if (playbackSessionRef.current !== sessionId) return;
                    console.warn("Ön bellekten nöral ses çalınamadı:", err);
                    setIsAudioLoading(false);
                    setIsPlaying(false);
                    setActiveWordIndex(null);
                });
                return;
            }

            // 2. Backend Edge-TTS (/api/v1/tts/stream) isteğini 12 saniyelik timeout ile bekle (asla robotik sese düşme)
            setIsAudioLoading(true);
            const streamUrl = buildNeuralTtsStreamUrl(API_BASE, sentenceText, voice);
            const controller = new AbortController();
            ttsAbortControllerRef.current = controller;
            const timeoutId = setTimeout(() => controller.abort(), 12000);

            (async () => {
                try {
                    // Arka planda aynı cümle için devam eden prefetch varsa önce onu bekle
                    const inFlight = prefetchPromiseMapRef.current.get(cacheKey);
                    if (inFlight) {
                        const prefetchedBlob = await inFlight;
                        if (playbackSessionRef.current !== sessionId) {
                            clearTimeout(timeoutId);
                            return;
                        }
                        if (prefetchedBlob && prefetchedBlob.size > 0) {
                            clearTimeout(timeoutId);
                            await playNeuralBlob(prefetchedBlob);
                            return;
                        }
                    }

                    const res = await fetch(streamUrl, { signal: controller.signal });
                    clearTimeout(timeoutId);
                    if (playbackSessionRef.current !== sessionId) return;

                    if (!res.ok) {
                        throw new Error(`TTS HTTP ${res.status}`);
                    }

                    const audioBlob = await res.blob();
                    if (playbackSessionRef.current !== sessionId) return;
                    if (!audioBlob || audioBlob.size === 0) {
                        throw new Error("Empty TTS audio blob");
                    }

                    if (audioBlobCacheRef.current.size >= 24) {
                        const oldestKey = audioBlobCacheRef.current.keys().next().value;
                        if (oldestKey) audioBlobCacheRef.current.delete(oldestKey);
                    }
                    audioBlobCacheRef.current.set(cacheKey, audioBlob);

                    await playNeuralBlob(audioBlob);
                } catch (err) {
                    clearTimeout(timeoutId);
                    if (playbackSessionRef.current !== sessionId) return;
                    console.warn("Nöral TTS akışı alınamadı (mekanik tarayıcı sesi devre dışı):", err);
                    setIsAudioLoading(false);
                    setIsPlaying(false);
                    setActiveWordIndex(null);
                }
            })();
        },
        [allSentences, stopAudio, readerView, pages, currentPage, getAudioCacheKey, prefetchSentenceBlob]
    );

    const playSentenceAudio = handlePlayAudio;
    playSentenceAudioRef.current = handlePlayAudio;
    const speakSentence = handlePlayAudio;

    const togglePlayPause = () => {
        if (typeof window === "undefined") return;
        if (isPlaying || isAudioLoading) {
            setIsPlaying(false);
            setIsAudioLoading(false);
            setActiveWordIndex(null);
            stopAudio();
        } else {
            handlePlayAudio(activeSentenceIdx);
        }
    };

    const handlePrevSentence = () => {
        const nextIdx = Math.max(0, activeSentenceIdx - 1);
        setActiveSentenceIdx(nextIdx);
        activeSentenceIdxRef.current = nextIdx;
        if (isPlaying) {
            playSentenceAudio(nextIdx);
        } else {
            stopAudio();
        }
    };

    const handleNextSentence = () => {
        const nextIdx = Math.min(allSentences.length - 1, activeSentenceIdx + 1);
        setActiveSentenceIdx(nextIdx);
        activeSentenceIdxRef.current = nextIdx;
        if (isPlaying) {
            playSentenceAudio(nextIdx);
        } else {
            stopAudio();
        }
    };

    const handleSeekSentence = (targetIdx: number) => {
        const clamped = Math.max(0, Math.min(allSentences.length - 1, targetIdx));
        setActiveSentenceIdx(clamped);
        activeSentenceIdxRef.current = clamped;
        if (isPlaying) {
            playSentenceAudio(clamped);
        } else {
            stopAudio();
        }
    };

    const handleSpeedChange = (speed: number) => {
        setPlaybackRate(speed);
        playbackRateRef.current = speed;
        if (activeAudioRef.current) {
            activeAudioRef.current.playbackRate = speed;
        }
    };

    // Sayfadan çıkıldığında, sekme kapatıldığında veya unmount anında sesi anında sustur
    useEffect(() => {
        const handleSilence = () => {
            stopAudio();
            if (audioRef.current) {
                try {
                    audioRef.current.pause();
                    audioRef.current.src = "";
                } catch {}
            }
            if (prefetchAbortControllerRef.current) {
                try {
                    prefetchAbortControllerRef.current.abort();
                } catch {}
                prefetchAbortControllerRef.current = null;
            }
        };

        window.addEventListener("beforeunload", handleSilence);
        window.addEventListener("pagehide", handleSilence);

        return () => {
            window.removeEventListener("beforeunload", handleSilence);
            window.removeEventListener("pagehide", handleSilence);
            handleSilence();
        };
    }, [stopAudio]);

    // Şık ve soru temizleme algoritmaları
    const cleanOptionText = (text: string): string => {
        if (!text) return "";
        let cleaned = text
            // SADECE arkasında nokta, parantez veya iki nokta olan şık harflerini sil (Örn: "A) ", "B. ", "1: ")
            .replace(/^(?:(?:[A-D]|[1-4])\s*[\.\)\:\-]|option\s*[A-D1-4][\.\)\:\-]?)\s+/i, "")
            .replace(
                /\s*[\(\[\{](?:true statement|false statement|true|false|correct answer|correct|incorrect|right|wrong|distractor|accurate|inaccurate|doğru cevap|dogru cevap|doğru ifade|dogru ifade|doğru|dogru|yanlış|yanlis|key|answer)[^\)\]\}]*[\)\]\}]/gi,
                ""
            )
            .replace(
                /\s*[\*\-_~:]+\s*(?:correct answer|correct|doğru cevap|dogru cevap|doğru|dogru|true|yanlış|yanlis|false)[^\)]*/gi,
                ""
            )
            .trim();

        // Daha önceden belleğe/veritabanına ilk harfi eksik kaydedilmiş kelimeleri kurtarma sözlüğü
        const fixMap: Record<string, string> = {
            "erries": "Berries",
            "erry": "Berry",
            "pples": "Apples",
            "pple": "Apple",
            "eer": "Deer",
            "utterfly": "Butterfly",
            "utterflies": "Butterflies",
            "ird": "Bird",
            "irds": "Birds",
            "ear": "Bear",
            "ears": "Bears",
            "at": "Cat",
            "ats": "Cats",
            "og": "Dog",
            "ogs": "Dogs",
        };

        const lowerCleaned = cleaned.toLowerCase();
        if (fixMap[lowerCleaned]) {
            cleaned = fixMap[lowerCleaned];
        }

        return cleaned;
    };

    const cleanQuestionText = (text: string): string => {
        if (!text) return "";
        return text
            .replace(
                /\s*[\(\[\{](?:true statement|false statement|true|false|correct answer|correct|doğru|dogru|yanlış|yanlis)[^\)\]\}]*[\)\]\}]/gi,
                ""
            )
            .trim();
    };

    const buildCleanQuestions = (rawQuestions: any[]): CleanQuestion[] => {
        if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
            return [];
        }

        return rawQuestions.map((q) => {
            let origCorrectIdx = 0;
            if (typeof q.correct_answer_index === "number") {
                origCorrectIdx = q.correct_answer_index;
            } else if (typeof q.correct_answer_index === "string") {
                const num = parseInt(q.correct_answer_index, 10);
                if (!isNaN(num)) {
                    origCorrectIdx = num;
                } else {
                    const letter = q.correct_answer_index.trim().toUpperCase();
                    if (letter === "A") origCorrectIdx = 0;
                    else if (letter === "B") origCorrectIdx = 1;
                    else if (letter === "C") origCorrectIdx = 2;
                    else if (letter === "D") origCorrectIdx = 3;
                }
            } else {
                const foundIdx = (q.options || []).findIndex((opt: string) =>
                    /\b(?:correct|doğru|dogru|true statement)\b/i.test(opt)
                );
                if (foundIdx >= 0) origCorrectIdx = foundIdx;
            }

            const mapped = (q.options || []).map((opt: string, idx: number) => ({
                text: cleanOptionText(opt),
                isCorrect: idx === origCorrectIdx,
                originalIdx: idx,
            }));

            const shuffled = [...mapped];
            for (let i = shuffled.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
            }

            const newCorrectIdx = shuffled.findIndex((item) => item.isCorrect);

            // Shuffled pozisyonlarına göre distractor_reasons haritasını yeniden eşleştir
            const newDistractorReasons: Record<number, string> = {};
            if (q.distractor_reasons && typeof q.distractor_reasons === "object") {
                shuffled.forEach((item, newIdx) => {
                    const reason = q.distractor_reasons[item.originalIdx];
                    if (reason) {
                        newDistractorReasons[newIdx] = reason;
                    }
                });
            }

            return {
                question: cleanQuestionText(q.question || ""),
                options: shuffled.map((item) => item.text),
                correct_answer_index: newCorrectIdx >= 0 ? newCorrectIdx : 0,
                explanation: q.explanation,
                distractor_reasons:
                    Object.keys(newDistractorReasons).length > 0 ? newDistractorReasons : q.distractor_reasons,
            };
        });
    };

    const [cleanQuestions, setCleanQuestions] = useState<CleanQuestion[]>(() =>
        buildCleanQuestions(story.comprehension_questions || [])
    );

    // Kaldığı Yeri ve İlerlemeyi Yükle (kullanıcıya özel anahtar)
    const { user } = useAuth();
    const scopedProgressKey = getReadingProgressKey(storyKey, user?.id);

    useEffect(() => {
        setUserAnswers({});
        setIsCompleted(false);
        setCleanQuestions(buildCleanQuestions(story.comprehension_questions || []));
        try {
            const savedProgress = localStorage.getItem(scopedProgressKey);
            if (savedProgress) {
                const parsed = JSON.parse(savedProgress);
                if (typeof parsed.lastParagraph === "number") {
                    setLastReadParagraph(parsed.lastParagraph);
                }
                if (typeof parsed.lastPage === "number") {
                    setCurrentPage(parsed.lastPage);
                }
                if (parsed.status === "completed") {
                    setIsCompleted(true);
                }
            }
        } catch (e) {
            console.error(e);
        }
    }, [scopedProgressKey, story.title, story.content]);

    // Sayfa değiştiğinde sayfa bazlı ilerlemeyi otomatik kaydet
    useEffect(() => {
        if (totalPages > 0) {
            try {
                const existing = localStorage.getItem(scopedProgressKey);
                const data = existing ? JSON.parse(existing) : {};
                localStorage.setItem(
                    scopedProgressKey,
                    JSON.stringify({
                        ...data,
                        storyKey,
                        title: story.title,
                        level: story.level,
                        topic: story.topic || "Genel",
                        lastPage: currentPage,
                        totalPages: totalPages,
                        lastParagraph: lastReadParagraph,
                        status: data.status === "completed" ? "completed" : "in_progress",
                        updatedAt: Date.now(),
                    })
                );
            } catch (e) {
                console.error(e);
            }
        }
    }, [currentPage, totalPages, scopedProgressKey, storyKey, story.title, story.level, story.topic, lastReadParagraph]);

    const handleParagraphClick = (pIdx: number) => {
        setLastReadParagraph(pIdx);
        try {
            const existing = localStorage.getItem(scopedProgressKey);
            const data = existing ? JSON.parse(existing) : {};
            localStorage.setItem(
                scopedProgressKey,
                JSON.stringify({
                    ...data,
                    storyKey,
                    title: story.title,
                    level: story.level,
                    topic: story.topic || "Genel",
                    lastParagraph: pIdx,
                    lastPage: currentPage,
                    totalPages: totalPages,
                    status: data.status === "completed" ? "completed" : "in_progress",
                    updatedAt: Date.now(),
                })
            );
        } catch (e) {
            console.error(e);
        }
    };

    const handleFinishStory = async () => {
        setIsCompleted(true);
        // Sessiz Altın Köprüsü: Okuma Odası tamamlama ödülü (+40)
        rewardReadingStoryComplete(storyKey);
        try {
            const existing = localStorage.getItem(scopedProgressKey);
            const data = existing ? JSON.parse(existing) : {};
            localStorage.setItem(
                scopedProgressKey,
                JSON.stringify({
                    ...data,
                    storyKey,
                    title: story.title,
                    level: story.level,
                    topic: story.topic || "Genel",
                    status: "completed",
                    updatedAt: Date.now(),
                })
            );
        } catch (e) {
            console.error(e);
        }

        if (onCompleteStory) {
            onCompleteStory(storyKey);
        }
    };

    const handleAnswerQuestion = async (qIdx: number, optIdx: number, correctIdx: number) => {
        if (userAnswers[qIdx] !== undefined) return;

        const isCorrect = optIdx === correctIdx;
        playAnswerSound(isCorrect);
        setUserAnswers((prev) => ({
            ...prev,
            [qIdx]: optIdx,
        }));

        if (isCorrect) {
            // Sessiz Altın Köprüsü: Doğru soru cevabı (+10)
            rewardReadingQuestionCorrect();
        } else {
            try {
                const curQ = cleanQuestions[qIdx];
                const qText = (curQ?.question || "").toLowerCase();
                const optText = (curQ?.options?.[optIdx] || "").toLowerCase();
                const correctOptText = (curQ?.options?.[correctIdx] || "").toLowerCase();

                const wordsToReport: string[] = [];
                if (Array.isArray(story.target_vocabulary) && story.target_vocabulary.length > 0) {
                    for (const tv of story.target_vocabulary) {
                        const w = tv.word.trim();
                        const wLower = w.toLowerCase();
                        if (
                            qText.includes(wLower) ||
                            optText.includes(wLower) ||
                            correctOptText.includes(wLower)
                        ) {
                            wordsToReport.push(w);
                        }
                    }
                    if (wordsToReport.length === 0 && story.target_vocabulary[qIdx]) {
                        wordsToReport.push(story.target_vocabulary[qIdx].word.trim());
                    } else if (wordsToReport.length === 0 && story.target_vocabulary[0]) {
                        wordsToReport.push(story.target_vocabulary[0].word.trim());
                    }
                }

                for (const word of wordsToReport) {
                    await fetch(`${API_BASE}/cards/${encodeURIComponent(word)}/review-result`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ is_correct: false }),
                    });
                }
            } catch (e) {
                console.error("Zayıf nokta havuzuna aktarılamadı:", e);
            }
        }
    };

    const cleanWord = (w: string) =>
        w.replace(/^[.,/#!$%^&*;:{}=\-_`~()'"“”]+|[.,/#!$%^&*;:{}=\-_`~()'"“”]+$/g, "");

    const handleWordClick = (rawWord: string, sentenceText: string, pIdx: number) => {
        handleParagraphClick(pIdx);
        const cleaned = cleanWord(rawWord);
        if (!cleaned || cleaned.length < 2) return;
        setSelectedWord(cleaned);
        setActiveSentence(sentenceText);
    };

    // Tema Renk Paletleri (Dark, Sepia, Light)
    const themeStyles = useMemo(() => {
        switch (readerTheme) {
            case "sepia":
                return {
                    cardBg: "bg-[#f4ecd8] border-[#d6c6a5] text-[#3b2f1e] shadow-2xl shadow-amber-900/10",
                    subText: "text-[#6b5a42]",
                    divider: "border-[#d6c6a5]",
                    activeSentenceHighlight: "bg-amber-300/40 text-[#3b2f1e] rounded-lg px-1.5 py-0.5 transition-colors duration-200",
                    hoverSentence: "hover:bg-[#eadfc4]/70 rounded px-1",
                    wordSaved: "bg-emerald-200/70 text-emerald-950 border-b-2 border-emerald-600/70 font-semibold rounded px-1 transition-colors duration-200",
                    wordTarget:
                        "bg-amber-200/70 text-amber-950 border-b-2 border-amber-600/70 hover:bg-amber-300/70 font-medium rounded px-1 transition-colors duration-200",
                    wordHover: "hover:bg-amber-200/40 rounded px-0.5 cursor-pointer",
                    navBtn: "bg-[#e8dcc0] text-[#3b2f1e] hover:bg-[#ddd0b0] border-[#d6c6a5]",
                    counterBadge: "bg-[#ebe1c9] text-[#5c4a32] border-[#d6c6a5]",
                };
            case "light":
                return {
                    cardBg: "bg-white border-slate-200 text-slate-900 shadow-2xl shadow-slate-200/60",
                    subText: "text-slate-600",
                    divider: "border-slate-200",
                    activeSentenceHighlight: "bg-sky-100/90 text-slate-900 rounded-lg px-1.5 py-0.5 transition-colors duration-200",
                    hoverSentence: "hover:bg-slate-50 rounded px-1",
                    wordSaved: "bg-emerald-100 text-emerald-950 border-b-2 border-emerald-500 font-semibold rounded px-1 transition-colors duration-200",
                    wordTarget:
                        "bg-indigo-100 text-indigo-950 border-b-2 border-indigo-400 hover:bg-indigo-200 font-medium rounded px-1 transition-colors duration-200",
                    wordHover: "hover:bg-slate-200/70 rounded px-0.5 cursor-pointer",
                    navBtn: "bg-slate-100 text-slate-700 hover:bg-slate-200 border-slate-300",
                    counterBadge: "bg-slate-100 text-slate-700 border-slate-200",
                };
            case "dark":
            default:
                return {
                    cardBg: "bg-slate-900 border-slate-700 text-slate-100 shadow-2xl",
                    subText: "text-slate-400",
                    divider: "border-slate-700/80",
                    activeSentenceHighlight: "bg-sky-500/20 text-sky-100 rounded-lg px-1.5 py-0.5 transition-colors duration-200",
                    hoverSentence: "hover:bg-slate-800/50 rounded px-1",
                    wordSaved: "bg-emerald-500/25 text-emerald-200 border-b-2 border-emerald-400 font-semibold rounded px-1 transition-colors duration-200",
                    wordTarget:
                        "bg-indigo-500/25 text-indigo-200 border-b-2 border-indigo-400 hover:bg-indigo-500/35 font-medium rounded px-1 transition-colors duration-200",
                    wordHover: "hover:bg-slate-800 rounded px-0.5 cursor-pointer",
                    navBtn: "bg-slate-800 text-slate-200 hover:bg-slate-700 border-slate-700",
                    counterBadge: "bg-slate-800 text-slate-200 border-slate-700",
                };
        }
    }, [readerTheme]);

    // Boyut ve Font Sınıfları
    const fontSizeClass = useMemo(() => {
        switch (fontSize) {
            case "base":
                return "text-base sm:text-base leading-relaxed";
            case "xl":
                return "text-xl sm:text-2xl leading-loose";
            case "lg":
            default:
                return "text-lg sm:text-xl leading-relaxed";
        }
    }, [fontSize]);

    const fontFamilyClass = fontFamily === "serif" ? "font-serif" : "font-sans";

    const progressPercent =
        allSentences.length > 0
            ? Math.round(((activeSentenceIdx + 1) / allSentences.length) * 100)
            : 0;

    const heroFallbackGradient = useMemo(() => {
        const cat = String(story.category || "").toLowerCase();
        if (cat === "kids") return "from-amber-600 via-orange-600 to-slate-950";
        if (cat === "adult_basic") return "from-sky-700 via-blue-800 to-slate-950";
        if (cat === "adult_intermediate") return "from-emerald-700 via-teal-800 to-slate-950";
        if (cat === "adult_advanced") return "from-violet-700 via-indigo-800 to-slate-950";
        if (cat === "mythology") return "from-amber-700 via-red-900 to-slate-950";
        if (cat === "archaeology") return "from-yellow-800 via-stone-800 to-slate-950";
        if (cat === "nature_miracles") return "from-emerald-700 via-cyan-900 to-slate-950";
        if (cat === "human_culture") return "from-rose-700 via-amber-800 to-slate-950";
        if (cat === "project_controls") return "from-sky-800 via-slate-800 to-slate-950";
        if (cat === "legal_contracts") return "from-slate-700 via-indigo-950 to-slate-950";
        if (cat === "medical_clinical") return "from-cyan-800 via-teal-900 to-slate-950";
        if (cat === "finance_accounting") return "from-emerald-800 via-slate-900 to-slate-950";
        return "from-indigo-800 via-slate-900 to-slate-950";
    }, [story.category]);

    const heroLevelTier: "A" | "B" | "C" = useMemo(() => {
        const raw = String(story.cefr || story.level || "B").toUpperCase();
        if (raw.startsWith("A")) return "A";
        if (raw.startsWith("C")) return "C";
        return "B";
    }, [story.cefr, story.level]);

    const heroWordCount = useMemo(() => {
        if (typeof story.wordCount === "number" && story.wordCount > 0) return story.wordCount;
        const text = String(story.content || "").trim();
        return text ? text.split(/\s+/).length : 0;
    }, [story.wordCount, story.content]);

    return (
        <div
            ref={rootRef}
            className="w-full max-w-4xl mx-auto space-y-5 pb-36 animate-in fade-in duration-200 relative"
        >
            {/* Yeşil Bildirim (Toast) */}
            {showSaveToast && (
                <div className="fixed top-20 right-6 z-50 flex items-center gap-2.5 px-5 py-3 rounded-2xl bg-emerald-600 text-white shadow-2xl shadow-emerald-950/60 border border-emerald-400/40 animate-in fade-in slide-in-from-top-4 duration-300 font-bold text-xs sm:text-sm">
                    <CheckCircle className="w-5 h-5 text-emerald-100 animate-pulse" />
                    <span>{t("story_added_lib", "Hikaye Kütüphanenize Eklendi!")}</span>
                </div>
            )}

            {/* SİNEMATİK HERO KAPAK FOTOĞRAFI */}
            <div
                data-testid="story-reader-hero-cover"
                data-theme-preserve="dark"
                className="h-56 sm:h-72 md:h-80 w-full relative overflow-hidden rounded-3xl shadow-2xl border border-slate-800/80 bg-slate-950"
            >
                {story.coverImage && !coverImgError ? (
                    <img
                        src={story.coverImage}
                        alt={story.title}
                        className="w-full h-full object-cover"
                        onError={() => setCoverImgError(true)}
                    />
                ) : (
                    <div
                        className={`w-full h-full bg-gradient-to-br ${heroFallbackGradient}`}
                        aria-hidden="true"
                    />
                )}

                {/* Okunabilirlik Gradyanı */}
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-slate-950/45 to-slate-950/15 pointer-events-none" />

                {/* Üst Satır: Sol Üstte Geri Dön Butonu, Sağ Üstte Okundu Rozeti */}
                <div className="absolute top-3.5 inset-x-3.5 sm:top-4 sm:inset-x-4 flex items-center justify-between gap-2 z-10">
                    {onBackToLibrary ? (
                        <button
                            type="button"
                            onClick={() => {
                                stopAudio();
                                onBackToLibrary();
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-950/65 hover:bg-slate-900/85 text-white border border-white/20 backdrop-blur-md text-xs font-bold shadow-lg transition cursor-pointer active:scale-95 whitespace-nowrap shrink-0"
                        >
                            <ArrowLeft className="w-3.5 h-3.5 text-white" />
                            <span className="text-white">{t("btn_back_to_library", "Kütüphaneye Dön")}</span>
                        </button>
                    ) : (
                        <span />
                    )}

                    {isCompleted && (
                        <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/90 text-slate-950 shadow-md flex items-center gap-1 backdrop-blur-md whitespace-nowrap shrink-0">
                            <BookmarkCheck className="w-3.5 h-3.5" />
                            <span>{t("reading_completed_badge", "Okundu")}</span>
                        </span>
                    )}
                </div>

                {/* Alt Kısım: Kompakt Seviye, Süre, Kelime Sayısı & Hikâye Başlığı */}
                <div className="absolute bottom-0 inset-x-0 p-4 sm:p-6 z-10 space-y-2">
                    <div className="flex items-center flex-wrap gap-2">
                        <span className="px-2.5 py-0.5 rounded-md text-[11px] font-mono font-bold bg-indigo-600/90 text-white border border-indigo-400/40 backdrop-blur-md shadow-sm whitespace-nowrap shrink-0">
                            {getCompactCefrBadge(story, "B1-B2")}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-slate-950/65 backdrop-blur-md text-white/95 border border-white/20 whitespace-nowrap shrink-0">
                            {localizeStoryCategoryLabel(story, story.isUserStory, t, language)}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-slate-950/65 backdrop-blur-md text-white border border-white/20 whitespace-nowrap shrink-0">
                            <Clock className="w-3 h-3 text-amber-400 shrink-0" />
                            <span className="text-white">{localizeStoryReadTime(story.readTime, heroLevelTier, t)}</span>
                            {heroWordCount > 0 && (
                                <span className="text-white font-mono">
                                    • {heroWordCount} {t("unit_words_short", "k")}
                                </span>
                            )}
                        </span>
                    </div>
                    <h1 className="text-xl sm:text-3xl font-black !text-white text-white tracking-tight leading-tight drop-shadow-md">
                        {story.title}
                    </h1>
                </div>
            </div>

            {/* ÜST ARAÇ ÇUBUĞU (Segment Kontrolü & Apple [Aa] Menüsü) */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 px-5 py-3.5 bg-slate-900/80 border border-slate-800 rounded-2xl backdrop-blur-md shadow-xl overflow-visible relative z-40">
                <div className="text-xs text-slate-400 flex items-center flex-wrap gap-2">
                    <span className="font-semibold text-slate-200">
                        {readerView === "book"
                            ? t("page_counter", "Sayfa {cur} / {total}", {
                                cur: currentPage + 1,
                                total: totalPages,
                            })
                            : `${t("reading_paragraph", "Paragraf")}: ${lastReadParagraph + 1} / ${paragraphs.length}`}
                    </span>
                    <span>•</span>
                    <span className="text-indigo-400 font-medium">
                        {t("label_auto_saved", "İlerleme otomatik kaydediliyor")}
                    </span>
                </div>

                {/* Sağ Taraf: Dual-Reader Segment Butonları & [Aa] Menüsü & Paylaşım */}
                <div className="flex items-center gap-2.5 w-full sm:w-auto justify-between sm:justify-end overflow-visible relative z-40">
                    {/* 1. DUAL-READER GEÇİŞ ANAHTARI (Kitap Modu vs Odak Modu) */}
                    <div data-theme-preserve="dark" className="flex items-center p-1 rounded-2xl bg-slate-800/90 border border-slate-700 shadow-inner">
                        <button
                            type="button"
                            onClick={() => {
                                setReaderView("book");
                                localStorage.setItem("vocaship_reader_view", "book");
                            }}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${readerView === "book"
                                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                                    : "text-slate-200 hover:text-white"
                                }`}
                        >
                            <span>📖</span>
                            <span className="hidden sm:inline">{t("mode_book", "Kitap Modu")}</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setReaderView("focus");
                                localStorage.setItem("vocaship_reader_view", "focus");
                            }}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${readerView === "focus"
                                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                                    : "text-slate-200 hover:text-white"
                                }`}
                        >
                            <span>🎯</span>
                            <span className="hidden sm:inline">{t("mode_focus", "Odak Modu")}</span>
                        </button>
                    </div>

                    {/* 2. [🔤 Yazı Boyutu] TİPOGRAFİ VE TEMA MENÜSÜ */}
                    <div className="relative" ref={typoMenuRef}>
                        <button
                            type="button"
                            onClick={() => setIsTypoMenuOpen(!isTypoMenuOpen)}
                            title={t("read_font_size_title", "Yazı Boyutu ve Okuma Teması")}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition shadow-sm cursor-pointer ${isTypoMenuOpen
                                    ? "bg-indigo-600 text-white border-indigo-500 shadow-indigo-600/30"
                                    : "bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700"
                                }`}
                        >
                            <span>🔤</span>
                            <span className="font-sans">{t("read_font_size_btn", "Yazı Boyutu")}</span>
                        </button>

                        {isTypoMenuOpen && (
                            <>
                                {/* Şeffaf arka plan tıklama katmanı: Menü dışına basınca güvenle kapatır, arkadaki metni tetiklemez */}
                                <div
                                    className="fixed inset-0 z-[9998] bg-transparent"
                                    onClick={() => setIsTypoMenuOpen(false)}
                                />
                                <div
                                    onClick={(e) => e.stopPropagation()}
                                    className="absolute right-0 sm:left-0 top-full mt-2 z-[9999] shadow-2xl w-72 rounded-2xl p-4 bg-slate-900/95 border border-slate-700 backdrop-blur-xl space-y-4 animate-in fade-in slide-in-from-top-2 duration-150 pointer-events-auto"
                                >
                                    {/* Tema Seçimi (Dark, Sepia, Light) */}
                                    <div className="space-y-1.5">
                                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                                            {t("theme_label", "Tema")}
                                        </span>
                                        <div className="grid grid-cols-3 gap-2">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setReaderTheme("dark");
                                                    localStorage.setItem("vocaship_reader_theme", "dark");
                                                }}
                                                className={`flex flex-col items-center justify-center gap-1 p-2.5 rounded-xl border transition text-xs font-semibold cursor-pointer ${readerTheme === "dark"
                                                        ? "bg-slate-950 text-white border-indigo-500 ring-2 ring-indigo-500/40"
                                                        : "bg-slate-800 text-slate-400 border-slate-700 hover:text-white"
                                                    }`}
                                            >
                                                <Moon className="w-4 h-4" />
                                                <span>{t("theme_dark", "Koyu")}</span>
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setReaderTheme("sepia");
                                                    localStorage.setItem("vocaship_reader_theme", "sepia");
                                                }}
                                                className={`flex flex-col items-center justify-center gap-1 p-2.5 rounded-xl border transition text-xs font-semibold cursor-pointer ${readerTheme === "sepia"
                                                        ? "bg-[#fbf0d9] text-[#382e25] border-amber-600 ring-2 ring-amber-500/40 shadow-sm"
                                                        : "bg-[#fbf0d9]/80 text-[#382e25]/70 border-[#ecdcc0] hover:text-[#382e25]"
                                                    }`}
                                            >
                                                <Coffee className="w-4 h-4 text-amber-800" />
                                                <span>{t("theme_sepia", "Krem / Sepia")}</span>
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setReaderTheme("light");
                                                    localStorage.setItem("vocaship_reader_theme", "light");
                                                }}
                                                className={`flex flex-col items-center justify-center gap-1 p-2.5 rounded-xl border transition text-xs font-semibold cursor-pointer ${readerTheme === "light"
                                                        ? "bg-white text-slate-900 border-indigo-500 ring-2 ring-indigo-500/40 shadow-sm"
                                                        : "bg-white/80 text-slate-700 border-slate-300 hover:text-slate-950"
                                                    }`}
                                            >
                                                <Sun className="w-4 h-4 text-amber-500" />
                                                <span>{t("theme_light", "Açık")}</span>
                                            </button>
                                        </div>
                                    </div>

                                    {/* Yazı Tipi (Font: Sans-Serif vs Serif) */}
                                    <div className="space-y-1.5">
                                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                                            {t("font_family_label", "Yazı Tipi")}
                                        </span>
                                        <div className="grid grid-cols-2 gap-2">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setFontFamily("sans");
                                                    localStorage.setItem("vocaship_reader_font", "sans");
                                                }}
                                                className={`py-2 px-3 rounded-xl border text-xs font-sans font-semibold transition cursor-pointer ${fontFamily === "sans"
                                                        ? "bg-indigo-600 text-white border-indigo-500 shadow-md"
                                                        : "bg-slate-800 text-slate-400 border-slate-700 hover:text-white"
                                                    }`}
                                            >
                                                {t("font_sans", "Sans-Serif")}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setFontFamily("serif");
                                                    localStorage.setItem("vocaship_reader_font", "serif");
                                                }}
                                                className={`py-2 px-3 rounded-xl border text-xs font-serif font-semibold transition cursor-pointer ${fontFamily === "serif"
                                                        ? "bg-indigo-600 text-white border-indigo-500 shadow-md"
                                                        : "bg-slate-800 text-slate-400 border-slate-700 hover:text-white"
                                                    }`}
                                            >
                                                {t("font_serif", "Serif")}
                                            </button>
                                        </div>
                                    </div>

                                    {/* Yazı Boyutu (A- Küçült, Yüzde, A+ Büyüt - Geniş Hitbox) */}
                                    <div className="space-y-1.5">
                                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                                            {t("font_size_label", "Yazı Boyutu")}
                                        </span>
                                        <div className="flex items-center justify-between gap-2 p-1.5 bg-slate-800/80 rounded-xl border border-slate-700">
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    const next = fontSize === "xl" ? "lg" : "base";
                                                    setFontSize(next);
                                                    localStorage.setItem("vocaship_reader_size", next);
                                                }}
                                                disabled={fontSize === "base"}
                                                className="flex-1 py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-xs font-bold text-slate-200 transition-all flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                                                title={t("read_shrink_a", "Küçült (A-)")}
                                            >
                                                {t("read_shrink_a", "A- Küçült")}
                                            </button>

                                            <div className="px-2.5 py-1 rounded-lg bg-slate-900/90 border border-slate-700/80 font-mono font-bold text-xs text-indigo-300 min-w-[50px] text-center select-none">
                                                {fontSize === "base" ? "100%" : fontSize === "lg" ? "115%" : "130%"}
                                            </div>

                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    const next = fontSize === "base" ? "lg" : "xl";
                                                    setFontSize(next);
                                                    localStorage.setItem("vocaship_reader_size", next);
                                                }}
                                                disabled={fontSize === "xl"}
                                                className="flex-1 py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-xs font-bold text-slate-200 transition-all flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                                                title={t("read_enlarge_a", "Büyüt (A+)")}
                                            >
                                                {t("read_enlarge_a", "A+ Büyüt")}
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </>
                        )}
                    </div>

                    {/* Bu Hikayeyi Aktif Nöral Konuşmacı ile Tartış (Hızlı Erişim) */}
                    <button
                        type="button"
                        onClick={handleDebateStory}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white shadow-sm shadow-indigo-600/30 transition cursor-pointer"
                        title={t("read_debate_title", "Bu metni {name} ile sesli tartış", { name: activeVoiceName })}
                    >
                        <Mic className="w-3.5 h-3.5 text-violet-200" />
                        <span className="hidden sm:inline">🎙️ {t("read_debate_btn", "{name} ile Tartış", { name: activeVoiceName })}</span>
                    </button>

                    {/* Yer İmi (Bookmark) Butonu */}
                    <button
                        type="button"
                        onClick={handleToggleBookmark}
                        aria-pressed={isSaved}
                        className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition shadow-sm cursor-pointer active:scale-95 whitespace-nowrap shrink-0 ${isSaved
                                ? "bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/50 hover:bg-amber-500/30"
                                : "bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white border border-slate-700 hover:border-amber-400/40"
                            }`}
                        title={isSaved ? t("read_saved_tip", "Kayıtlı hikayelerden kaldırmak için tıklayın") : t("read_save_tip", "Bu hikayeyi kayıtlı hikayelerinize ekleyin")}
                    >
                        <Bookmark
                            className={`w-3.5 h-3.5 shrink-0 ${isSaved ? "text-amber-600 dark:text-amber-400 fill-current" : "text-slate-300"}`}
                        />
                        <span>{isSaved ? t("read_saved_badge", "Kaydedildi") : t("read_save_btn", "Yer İmi")}</span>
                    </button>

                    {/* Paylaş Butonu (Minimalist İkon) */}
                    {onShareStory && (
                        <button
                            onClick={() => onShareStory(story)}
                            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 hover:border-indigo-500/40 transition shadow-sm cursor-pointer"
                            title={t("btn_share", "Paylaş")}
                        >
                            <Share2 className="w-3.5 h-3.5 text-indigo-400" />
                        </button>
                    )}
                </div>
            </div>

            {/* OKUMA ALANI: KİTAP MODU VEYA ODAK MODU */}
            {readerView === "book" ? (
                /* ==================== 1. KİTAP MODU (BOOK VIEW) ==================== */
                <div className="space-y-4">
                    <div className="relative flex items-stretch gap-2 sm:gap-4">
                        {/* Sol Sayfa Çevirme Butonu (<) */}
                        <button
                            type="button"
                            onClick={() => goToPage(currentPage - 1)}
                            disabled={currentPage === 0}
                            aria-label={t("btn_prev_page", "Önceki Sayfa")}
                            title={t("btn_prev_page", "Önceki Sayfa")}
                            className={`hidden sm:flex items-center justify-center w-12 shrink-0 rounded-2xl border transition-all ${currentPage === 0
                                    ? "opacity-20 cursor-not-allowed border-transparent text-slate-500"
                                    : `${themeStyles.navBtn} shadow-md active:scale-95 cursor-pointer`
                                }`}
                        >
                            <ChevronLeft className="w-6 h-6" />
                        </button>

                        {/* Kitap Sayfası Kartı */}
                        <div
                            data-reader-theme={readerTheme}
                            data-theme-preserve={readerTheme === "dark" ? "dark" : undefined}
                            className={`flex-1 rounded-3xl p-6 sm:p-10 border transition-all duration-300 min-h-[420px] flex flex-col justify-between ${themeStyles.cardBg} ${fontFamilyClass}`}
                        >
                            {/* Sayfa İçi İçerik */}
                            <div className="space-y-5">
                                <div className={`flex items-center justify-between text-xs pb-3 border-b ${themeStyles.divider} ${themeStyles.subText}`}>
                                    <span className="font-semibold truncate max-w-[200px] sm:max-w-md">
                                        {story.title}
                                    </span>
                                    <span className="flex items-center gap-1 font-mono text-[11px]">
                                        <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                                        <span>{story.level}</span>
                                    </span>
                                </div>

                                <div className={`${fontSizeClass} space-y-4`}>
                                    {pages[currentPage]?.sentences.map((sent) => {
                                        const isSpeaking = isPlaying && activeSentenceIdx === sent.globalIndex;

                                        return (
                                            <span
                                                key={sent.globalIndex}
                                                data-sentence-index={sent.globalIndex}
                                                className={`transition-colors duration-200 inline mr-1.5 ${
                                                    isSpeaking ? themeStyles.activeSentenceHighlight : ""
                                                }`}
                                            >
                                                {sent.tokens.map((token, wIdx) => {
                                                    const cleaned = cleanWord(token).toLowerCase();
                                                    const isSavedWord = savedWords.has(cleaned);
                                                    const isTargetVocab =
                                                        story.target_vocabulary?.some(
                                                            (v) => (typeof v === "string" ? v : v.word).toLowerCase() === cleaned
                                                        ) ||
                                                        (story as any).target_words?.some(
                                                            (tw: any) => (typeof tw === "string" ? tw : tw.word).toLowerCase() === cleaned
                                                        );

                                                    const isClickableWord = /[a-zA-ZÀ-ÿ'-]+/.test(token);
                                                    return (
                                                        <span
                                                            key={wIdx}
                                                            role={isClickableWord ? "button" : undefined}
                                                            tabIndex={isClickableWord ? 0 : undefined}
                                                            onClick={(e) => {
                                                                if (!isClickableWord) return;
                                                                e.stopPropagation();
                                                                handleWordClick(token, sent.text, sent.paragraphIndex);
                                                            }}
                                                            onKeyDown={(e) => {
                                                                if (!isClickableWord) return;
                                                                if (e.key === "Enter" || e.key === " ") {
                                                                    e.preventDefault();
                                                                    e.stopPropagation();
                                                                    handleWordClick(token, sent.text, sent.paragraphIndex);
                                                                }
                                                            }}
                                                            className={`inline rounded px-0.5 transition-colors ${
                                                                isClickableWord ? "cursor-pointer " : ""
                                                            }${
                                                                isSavedWord
                                                                    ? themeStyles.wordSaved
                                                                    : isTargetVocab
                                                                    ? themeStyles.wordTarget
                                                                    : isClickableWord
                                                                    ? themeStyles.wordHover
                                                                    : ""
                                                            }`}
                                                        >
                                                            {token}{" "}
                                                        </span>
                                                    );
                                                })}
                                            </span>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Sayfa Alt Göstergesi: Sayfa {cur} / {total} */}
                            <div
                                className={`pt-6 mt-6 border-t flex items-center justify-between text-xs font-semibold ${themeStyles.divider} ${themeStyles.subText}`}
                            >
                                <span className="flex items-center gap-1.5">
                                    <BookOpen className="w-3.5 h-3.5" />
                                    <span>{t("mode_book", "Kitap Modu")}</span>
                                </span>

                                {/* Ortada Sayaç */}
                                <div
                                    className={`px-3 py-1 rounded-full font-mono text-xs border ${themeStyles.counterBadge}`}
                                >
                                    {t("page_indicator", t("page_counter", "Sayfa {cur} / {total}", { cur: currentPage + 1, total: totalPages }), {
                                        cur: currentPage + 1,
                                        total: totalPages,
                                    })}
                                </div>

                                {/* Mobildeki mini < ve > okları */}
                                <div className="flex sm:hidden items-center gap-1">
                                    <button
                                        onClick={() => goToPage(currentPage - 1)}
                                        disabled={currentPage === 0}
                                        className="p-1.5 rounded-lg border disabled:opacity-30"
                                        aria-label={t("btn_prev_page", "Önceki Sayfa")}
                                    >
                                        <ChevronLeft className="w-4 h-4" />
                                    </button>
                                    <button
                                        onClick={() => goToPage(currentPage + 1)}
                                        disabled={currentPage >= totalPages - 1}
                                        className="p-1.5 rounded-lg border disabled:opacity-30"
                                        aria-label={t("btn_next_page", "Sonraki Sayfa")}
                                    >
                                        <ChevronRight className="w-4 h-4" />
                                    </button>
                                </div>

                                <span className="hidden sm:inline-block">
                                    ~{pages[currentPage]?.wordCount || 0} {t("word_cards_count", "Kelime")}
                                </span>
                            </div>
                        </div>

                        {/* Sağ Sayfa Çevirme Butonu (>) */}
                        <button
                            type="button"
                            onClick={() => goToPage(currentPage + 1)}
                            disabled={currentPage >= totalPages - 1}
                            aria-label={t("btn_next_page", "Sonraki Sayfa")}
                            title={t("btn_next_page", "Sonraki Sayfa")}
                            className={`hidden sm:flex items-center justify-center w-12 shrink-0 rounded-2xl border transition-all ${currentPage >= totalPages - 1
                                    ? "opacity-20 cursor-not-allowed border-transparent text-slate-500"
                                    : `${themeStyles.navBtn} shadow-md active:scale-95 cursor-pointer`
                                }`}
                        >
                            <ChevronRight className="w-6 h-6" />
                        </button>
                    </div>
                </div>
            ) : (
                /* ==================== 2. ODAK MODU (FOCUS VIEW) ==================== */
                <div
                    data-reader-theme={readerTheme}
                    data-theme-preserve={readerTheme === "dark" ? "dark" : undefined}
                    className={`rounded-3xl p-6 sm:p-10 border transition-all duration-300 ${themeStyles.cardBg} ${fontFamilyClass}`}
                >
                    <div className="max-w-2xl mx-auto space-y-6">
                        <div className="space-y-6">
                            {paragraphs.map((para, pIdx) => {
                                const paraSentences = allSentences.filter((s) => s.paragraphIndex === pIdx);

                                return (
                                    <p
                                        key={pIdx}
                                        ref={(el) => {
                                            paragraphRefs.current[pIdx] = el;
                                        }}
                                        onClick={() => handleParagraphClick(pIdx)}
                                        className={`${fontSizeClass} transition-all p-3 rounded-2xl cursor-pointer`}
                                    >
                                        {paraSentences.map((sent) => {
                                            const isSpeaking = isPlaying && activeSentenceIdx === sent.globalIndex;

                                            return (
                                                <span
                                                    key={sent.globalIndex}
                                                    data-sentence-index={sent.globalIndex}
                                                    className={`transition-colors duration-200 inline mr-1.5 ${
                                                        isSpeaking ? themeStyles.activeSentenceHighlight : ""
                                                    }`}
                                                >
                                                    {sent.tokens.map((token, wIdx) => {
                                                        const cleaned = cleanWord(token).toLowerCase();
                                                        const isSavedWord = savedWords.has(cleaned);
                                                        const isTargetVocab =
                                                            story.target_vocabulary?.some(
                                                                (v) => (typeof v === "string" ? v : v.word).toLowerCase() === cleaned
                                                            ) ||
                                                            (story as any).target_words?.some(
                                                                (tw: any) => (typeof tw === "string" ? tw : tw.word).toLowerCase() === cleaned
                                                            );

                                                        const isClickableWord = /[a-zA-ZÀ-ÿ'-]+/.test(token);
                                                        return (
                                                            <span
                                                                key={wIdx}
                                                                role={isClickableWord ? "button" : undefined}
                                                                tabIndex={isClickableWord ? 0 : undefined}
                                                                onClick={(e) => {
                                                                    if (!isClickableWord) return;
                                                                    e.stopPropagation();
                                                                    handleWordClick(token, sent.text, pIdx);
                                                                }}
                                                                onKeyDown={(e) => {
                                                                    if (!isClickableWord) return;
                                                                    if (e.key === "Enter" || e.key === " ") {
                                                                        e.preventDefault();
                                                                        e.stopPropagation();
                                                                        handleWordClick(token, sent.text, pIdx);
                                                                    }
                                                                }}
                                                                className={`inline rounded px-0.5 transition-colors ${
                                                                    isClickableWord ? "cursor-pointer " : ""
                                                                }${
                                                                    isSavedWord
                                                                        ? themeStyles.wordSaved
                                                                        : isTargetVocab
                                                                        ? themeStyles.wordTarget
                                                                        : isClickableWord
                                                                        ? themeStyles.wordHover
                                                                        : ""
                                                                }`}
                                                            >
                                                                {token}{" "}
                                                            </span>
                                                        );
                                                    })}
                                                </span>
                                            );
                                        })}
                                    </p>
                                );
                            })}
                        </div>
                    </div>
                </div>
            )}

            {/* Çıkartılan Hedef Kelimeler (İnteraktif Flashcardlar) */}
            {Array.isArray(story.target_vocabulary) && story.target_vocabulary.length > 0 && (
                <div className="pt-6 border-t border-slate-800">
                    <TargetVocabularyFlashcards
                        vocabulary={story.target_vocabulary}
                        decks={decks}
                        selectedDeckId={selectedDeckId}
                        onCardSaved={(savedWord) => {
                            setSavedWords((prev) => new Set(prev).add(savedWord.toLowerCase()));
                        }}
                    />
                </div>
            )}

            {/* Hikaye Anlama Soruları (Comprehension Quiz) */}
            {cleanQuestions.length > 0 && (() => {
                const totalQuestions = cleanQuestions.length;
                const answeredCount = Object.keys(userAnswers).length;
                const correctCount = cleanQuestions.filter(
                    (q, idx) => userAnswers[idx] === q.correct_answer_index
                ).length;
                const isQuizComplete = totalQuestions > 0 && answeredCount === totalQuestions;
                const earnedXP = correctCount * 10;

                return (
                    <div className={`pt-8 border-t space-y-5 ${isDark ? "border-slate-800" : "border-slate-300"}`}>
                        <div className="flex items-center justify-between flex-wrap gap-2">
                            <div className="flex items-center gap-2.5">
                                <div className={`p-2 rounded-xl border ${isDark ? "bg-amber-500/15 text-amber-400 border-amber-500/25" : "bg-amber-100 text-amber-700 border-amber-300"}`}>
                                    <HelpCircle className="w-4 h-4" />
                                </div>
                                <div>
                                    <h3 className={`text-sm sm:text-base font-bold flex items-center gap-2 ${isDark ? "text-white" : "text-slate-900"}`}>
                                        <span>{t("comprehension_questions_title", "Okuma Anlama Soruları")}</span>
                                    </h3>
                                    <p className={`text-xs ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                                        {t(
                                            "questions_instruction_hint",
                                            "Metni ne kadar anladığınızı test edin. Şıklardan birine tıklayarak cevabınızı verin."
                                        )}
                                    </p>
                                </div>
                            </div>
                            <div className={`text-xs font-mono px-3 py-1.5 rounded-xl border flex items-center gap-1.5 ${isDark ? "bg-slate-800/80 text-slate-300 border-slate-700/80" : "bg-[#f8fafc] text-slate-800 border-slate-300"}`}>
                                <span
                                    className={`w-2 h-2 rounded-full ${answeredCount > 0 ? "bg-emerald-500 animate-pulse" : isDark ? "bg-slate-500" : "bg-slate-400"
                                        }`}
                                ></span>
                                <span>
                                    {t(
                                        "questions_progress_counter",
                                        "{answered} / {total} Cevaplandı ({correct} Doğru)",
                                        {
                                            answered: answeredCount,
                                            total: totalQuestions,
                                            correct: correctCount,
                                        }
                                    )}
                                </span>
                            </div>
                        </div>

                        {/* Sorular Listesi */}
                        <div className="space-y-4">
                            {cleanQuestions.map((q, qIdx) => {
                                const selectedOpt = userAnswers[qIdx];
                                const isAnswered = selectedOpt !== undefined;
                                const correctIndex = q.correct_answer_index;
                                const isQuestionCorrect = isAnswered && selectedOpt === correctIndex;

                                return (
                                    <div
                                        key={qIdx}
                                        className={`p-4 sm:p-5 rounded-2xl border space-y-3.5 ${isDark ? "bg-slate-900/90 border-slate-800 shadow-inner" : "bg-[#f8fafc] border-slate-300 shadow-sm"}`}
                                    >
                                        <div className="flex items-start justify-between gap-3">
                                            <h4 className={`text-sm sm:text-base font-semibold flex items-start gap-2 ${isDark ? "text-slate-100" : "text-slate-900"}`}>
                                                <span className={`font-bold font-mono shrink-0 ${isDark ? "text-indigo-400" : "text-indigo-700"}`}>
                                                    {qIdx + 1}.
                                                </span>
                                                <span>{q.question}</span>
                                            </h4>
                                            {isAnswered && (
                                                <span
                                                    className={`text-xs px-2.5 py-0.5 rounded-full font-bold flex items-center gap-1 shrink-0 border ${isQuestionCorrect
                                                            ? isDark ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/30" : "bg-emerald-100 text-emerald-800 border-emerald-300"
                                                            : isDark ? "bg-rose-500/20 text-rose-300 border-rose-500/30" : "bg-rose-100 text-rose-800 border-rose-300"
                                                        }`}
                                                >
                                                    {isQuestionCorrect ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />}
                                                    {isQuestionCorrect ? t("badge_correct", "Doğru") : t("badge_incorrect", "Yanlış")}
                                                </span>
                                            )}
                                        </div>

                                        <div
                                            className={`grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 ${isAnswered ? "pointer-events-none" : ""
                                                }`}
                                        >
                                            {q.options.map((opt, optIdx) => {
                                                const isSelected = isAnswered && selectedOpt === optIdx;
                                                const isCorrectChoice = optIdx === correctIndex;

                                                let containerStyle = "";
                                                if (!isAnswered) {
                                                    containerStyle = isDark
                                                        ? "bg-slate-800/80 border-slate-700/60 text-slate-100 hover:border-blue-500 hover:bg-blue-500/15 hover:text-white cursor-pointer active:ring-2 active:ring-emerald-400 transition-colors"
                                                        : "bg-slate-100 border-slate-300 text-slate-900 hover:border-indigo-500 hover:bg-indigo-50 cursor-pointer active:ring-2 active:ring-emerald-400 transition-colors";
                                                } else {
                                                    if (isCorrectChoice) {
                                                        if (isSelected) {
                                                            containerStyle = isDark
                                                                ? "border-emerald-500 bg-emerald-500/20 text-emerald-300 shadow-sm pointer-events-none ring-1 ring-emerald-500/40"
                                                                : "border-emerald-500 bg-emerald-100 text-emerald-900 shadow-sm pointer-events-none ring-1 ring-emerald-500/40";
                                                        } else {
                                                            containerStyle = isDark
                                                                ? "border-emerald-500/60 bg-emerald-500/10 text-emerald-300 shadow-sm pointer-events-none ring-1 ring-emerald-500/30"
                                                                : "border-emerald-400 bg-emerald-50 text-emerald-800 shadow-sm pointer-events-none ring-1 ring-emerald-500/30";
                                                        }
                                                    } else if (isSelected) {
                                                        containerStyle = isDark
                                                            ? "border-rose-600/60 bg-rose-950/40 text-rose-200 shadow-sm pointer-events-none"
                                                            : "border-rose-400 bg-rose-100 text-rose-900 shadow-sm pointer-events-none";
                                                    } else {
                                                        containerStyle = isDark
                                                            ? "border-slate-800/60 bg-slate-900/40 text-slate-500 opacity-60 pointer-events-none"
                                                            : "border-slate-200 bg-slate-100/60 text-slate-500 opacity-60 pointer-events-none";
                                                    }
                                                }

                                                const letterBadge = (
                                                    <span
                                                        className={`w-5 h-5 rounded-md text-[11px] font-mono font-bold flex items-center justify-center shrink-0 transition-colors ${!isAnswered
                                                                ? isDark
                                                                    ? "bg-slate-800 text-slate-300 border border-slate-700 group-hover:bg-blue-500/20 group-hover:text-blue-300"
                                                                    : "bg-white text-slate-800 border border-slate-300 group-hover:bg-indigo-100 group-hover:text-indigo-800"
                                                                : isCorrectChoice && isSelected
                                                                    ? "bg-emerald-500 text-slate-950 font-bold"
                                                                    : isCorrectChoice
                                                                        ? isDark ? "bg-emerald-500/30 text-emerald-300 font-bold" : "bg-emerald-200 text-emerald-900 font-bold"
                                                                        : isSelected
                                                                            ? "bg-rose-500 text-white font-bold"
                                                                            : isDark ? "bg-slate-800/50 text-slate-600" : "bg-slate-200 text-slate-500"
                                                            }`}
                                                    >
                                                        {String.fromCharCode(65 + optIdx)}
                                                    </span>
                                                );

                                                return (
                                                    <button
                                                        key={optIdx}
                                                        type="button"
                                                        disabled={isAnswered}
                                                        onClick={() => {
                                                            playClickSound();
                                                            handleAnswerQuestion(qIdx, optIdx, correctIndex);
                                                        }}
                                                        className={`group p-3 sm:p-3.5 rounded-xl border text-xs sm:text-sm font-medium transition-all text-left flex items-center justify-between gap-3 shadow-sm ${containerStyle}`}
                                                    >
                                                        <div className="flex items-center gap-2.5 min-w-0">
                                                            <input
                                                                type="radio"
                                                                name={`reading_q_${qIdx}`}
                                                                checked={userAnswers[qIdx] === optIdx}
                                                                onChange={() => { }}
                                                                disabled={isAnswered}
                                                                className="accent-emerald-500 cursor-pointer shrink-0 pointer-events-none"
                                                            />
                                                            {letterBadge}
                                                            <span className="leading-snug break-words">{opt}</span>
                                                        </div>

                                                        {isAnswered && isCorrectChoice && (
                                                            <span className={`flex items-center gap-1 shrink-0 font-bold text-xs px-2 py-0.5 rounded-md border ${isDark ? "text-emerald-300 bg-emerald-500/20 border-emerald-500/30" : "text-emerald-800 bg-emerald-100 border-emerald-300"}`}>
                                                                <Check className="w-3 h-3" />
                                                                <span className="hidden sm:inline">
                                                                    {isSelected ? t("badge_correct", "Doğru") : t("badge_correct_answer", "Doğru Cevap")}
                                                                </span>
                                                            </span>
                                                        )}
                                                        {isAnswered && isSelected && !isCorrectChoice && (
                                                            <span className={`flex items-center gap-1 shrink-0 font-bold text-xs px-2 py-0.5 rounded-md border ${isDark ? "text-rose-300 bg-rose-500/20 border-rose-500/30" : "text-rose-800 bg-rose-100 border-rose-300"}`}>
                                                                <X className="w-3 h-3" />
                                                                <span className="hidden sm:inline">{t("badge_incorrect", "Yanlış")}</span>
                                                            </span>
                                                        )}
                                                    </button>
                                                );
                                            })}
                                        </div>

                                        {/* Akıllı Hata Dedektörü (Neden Yanlış Yaptım?) Geri Bildirim Kutusu */}
                                        {isAnswered && !isQuestionCorrect && (
                                            <div className={`mt-3.5 p-3.5 rounded-xl border text-xs flex items-start gap-2.5 animate-in fade-in slide-in-from-top-1 duration-200 shadow-sm ${isDark ? "bg-amber-500/10 border-amber-500/30 text-amber-200" : "bg-amber-50 border-amber-300 text-amber-950"}`}>
                                                <Lightbulb className={`w-4 h-4 shrink-0 mt-0.5 ${isDark ? "text-amber-400" : "text-amber-600"}`} />
                                                <div className="space-y-0.5 min-w-0">
                                                    <p className={`font-semibold flex items-center gap-1.5 ${isDark ? "text-amber-300" : "text-amber-900"}`}>
                                                        <span>{t("why_wrong_title", "Neden Yanıldın?")}</span>
                                                        <span className={`text-[10px] font-normal px-1.5 py-0.5 rounded font-mono ${isDark ? "bg-amber-400/20 text-amber-300" : "bg-amber-200 text-amber-900"}`}>
                                                            {t("smart_error_detector", "Akıllı Hata Dedektörü")}
                                                        </span>
                                                    </p>
                                                    <p className={`mt-0.5 leading-relaxed ${isDark ? "text-slate-300" : "text-slate-800"}`}>
                                                        {q.distractor_reasons?.[selectedOpt] ||
                                                            q.explanation ||
                                                            t(
                                                                "default_distractor_reason",
                                                                "Metindeki anahtar fiilin özneyle olan bağlamına ve cümledeki zaman belirteçlerine dikkat et."
                                                            )}
                                                    </p>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>

                        {/* Skor ve Ödül Kartı */}
                        {isQuizComplete && (
                            <div
                                data-theme-preserve="dark"
                                className="p-5 sm:p-6 rounded-2xl bg-gradient-to-r from-emerald-900 via-indigo-950 to-slate-900 border-2 border-emerald-500/40 shadow-xl shadow-emerald-500/10 space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-500"
                            >
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                    <div className="flex items-center gap-3.5">
                                        <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-amber-400 to-yellow-300 flex items-center justify-center text-slate-950 shadow-lg shadow-amber-400/30 shrink-0">
                                            <Trophy className="w-6 h-6" />
                                        </div>
                                        <div>
                                            <h4 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                                                {correctCount === totalQuestions
                                                    ? t("read_quiz_perfect_title", "Tebrikler! {c}/{t} Doğru (+{xp} XP Kazandınız 🏆)", { c: totalQuestions, t: totalQuestions, xp: earnedXP })
                                                    : t("read_quiz_done_title", "Test Tamamlandı: {c}/{t} Doğru (+{xp} XP Kazandınız 🏆)", { c: correctCount, t: totalQuestions, xp: earnedXP })}
                                            </h4>
                                            <p className="text-xs sm:text-sm text-slate-300">
                                                {correctCount === totalQuestions
                                                    ? t("read_quiz_perfect_desc", "Harika bir okuma performansı! Tüm anlama sorularını doğru yanıtladınız.")
                                                    : t("read_quiz_done_desc", "{t} anlama sorusundan {c} tanesini doğru bildiniz.", { t: totalQuestions, c: correctCount })}
                                            </p>
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={handleDebateStory}
                                            className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl font-bold text-xs sm:text-sm bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white shadow-lg shadow-indigo-600/25 transition active:scale-95 cursor-pointer"
                                            title={t("read_debate_title", "Bu metni {name} ile sesli tartış", { name: activeVoiceName })}
                                        >
                                            <Mic className="w-4 h-4 text-violet-200" />
                                            <span>🎙️ {t("read_quiz_debate_story", "Bu Hikayeyi {name} ile Tartış", { name: activeVoiceName })}</span>
                                        </button>

                                        <button
                                            type="button"
                                            onClick={handleWriteAboutStory}
                                            className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl font-bold text-xs sm:text-sm bg-slate-800 hover:bg-slate-700 border border-indigo-500/40 text-indigo-200 hover:text-white shadow-lg transition active:scale-95 cursor-pointer"
                                        >
                                            <span>✍️ {t("read_write_about_story", "Hikaye Üzerine Yaz")}</span>
                                        </button>

                                        <button
                                            onClick={handleFinishStory}
                                            disabled={isCompleted}
                                            className={`flex items-center justify-center gap-2 px-5 py-3 rounded-xl font-bold text-xs sm:text-sm shadow-lg transition active:scale-95 shrink-0 ${isCompleted
                                                    ? "bg-slate-800 text-slate-400 border border-slate-700 cursor-not-allowed"
                                                    : "bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-emerald-500/25 cursor-pointer"
                                                }`}
                                        >
                                            <CheckCircle className="w-4 h-4" />
                                            <span>{isCompleted ? t("read_quiz_completed_btn", "Okuma Tamamlandı ✓") : t("read_quiz_complete_btn", "Okumayı Tamamla")}</span>
                                        </button>
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    <div className="flex justify-between text-[11px] font-semibold text-slate-400">
                                        <span>{t("read_quiz_success_rate", "Başarı Oranı: %{rate}", { rate: Math.round((correctCount / totalQuestions) * 100) })}</span>
                                        <span className="text-amber-400 font-bold">+{earnedXP} XP</span>
                                    </div>
                                    <div className="h-2 w-full bg-slate-900 rounded-full overflow-hidden border border-slate-800">
                                        <div
                                            className="h-full bg-gradient-to-r from-emerald-500 to-amber-400 rounded-full transition-all duration-700"
                                            style={{ width: `${(correctCount / totalQuestions) * 100}%` }}
                                        />
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                );
            })()}

            {/* Hikaye Sonu Aksiyon Butonu */}
            <div className="pt-6 border-t border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="text-xs text-slate-400">
                    {isCompleted ? (
                        <span className="text-emerald-400 font-medium flex items-center gap-1.5">
                            <CheckCircle className="w-4 h-4" /> {t("read_story_saved_notice", "Bu hikayeyi tamamladınız ve kitaplığınıza kaydedildi.")}
                        </span>
                    ) : (
                        <span>
                            {t(
                                "finish_story_notice",
                                "Metni bitirdiğinizde 'Hikayeyi Bitirdim' butonuna basarak arşive kaldırabilirsiniz."
                            )}
                        </span>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    {/* [ 🎙️ Bu Hikayeyi Aktif Konuşmacı ile Tartış ] */}
                    <button
                        type="button"
                        onClick={handleDebateStory}
                        className="flex items-center space-x-2 px-5 py-2.5 rounded-2xl bg-gradient-to-r from-violet-600 via-indigo-600 to-indigo-700 hover:from-violet-500 hover:to-indigo-600 text-white font-bold text-xs shadow-lg shadow-indigo-600/30 transition hover:scale-[1.02] active:scale-95 cursor-pointer ring-1 ring-violet-400/40"
                        title={t("read_debate_title", "Bu metni {name} ile sesli tartış", { name: activeVoiceName })}
                    >
                        <Mic className="w-4 h-4 text-violet-200" />
                        <span>🎙️ {t("read_quiz_debate_story", "Bu Hikayeyi {name} ile Tartış", { name: activeVoiceName })}</span>
                    </button>

                    {!isCompleted ? (
                        <button
                            onClick={handleFinishStory}
                            className="flex items-center space-x-2 px-5 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-lg shadow-emerald-600/30 transition active:scale-95 cursor-pointer"
                        >
                            <CheckCircle className="w-4 h-4" />
                            <span>{t("btn_finish_story", "Hikayeyi Bitirdim (Tamamla)")}</span>
                        </button>
                    ) : (
                        <button
                            onClick={() => {
                                stopAudio();
                                if (onBackToLibrary) onBackToLibrary();
                            }}
                            className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
                        >
                            {t("btn_back_to_library", "Kitaplığa Dön")}
                        </button>
                    )}
                </div>
            </div>

            {/* ==================== 3. ALT SABİT SES OYNATICI (STICKY AUDIO PLAYER BAR) ==================== */}
            <div className="fixed bottom-16 md:bottom-0 left-0 right-0 z-40 bg-slate-900/95 backdrop-blur-md border-t border-slate-800 px-4 py-2.5 shadow-2xl transition-all">
                <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3 min-w-0">
                    {/* Sol: Cümle Navigasyon & Oynat/Durdur */}
                    <div className="flex items-center gap-2 shrink-0">
                        <div className="flex items-center gap-1.5">
                            {/* Önceki Cümle / Geri 5s (⏮) */}
                            <button
                                type="button"
                                onClick={handlePrevSentence}
                                disabled={activeSentenceIdx <= 0}
                                title={t("read_back_5s_tip", "Geri 5s (Önceki Cümle)")}
                                aria-label={t("read_back_5s_tip", "Geri 5s")}
                                className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer flex items-center gap-1 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0"
                            >
                                <SkipBack className="w-4 h-4 shrink-0" />
                                <span className="hidden sm:inline">5s</span>
                            </button>

                            {/* Dinle / Ses Hazırlanıyor / Durdur (⏯) */}
                            <button
                                type="button"
                                onClick={togglePlayPause}
                                title={
                                    isAudioLoading
                                        ? t("audio_loading", "Ses hazırlanıyor...")
                                        : isPlaying
                                        ? t("audio_pause", "Durdur")
                                        : t("audio_play", "Dinle")
                                }
                                aria-label={
                                    isAudioLoading
                                        ? t("audio_loading", "Ses hazırlanıyor...")
                                        : isPlaying
                                        ? t("audio_pause", "Durdur")
                                        : t("audio_play", "Dinle")
                                }
                                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-bold transition shadow-md cursor-pointer whitespace-nowrap shrink-0 ${
                                    isAudioLoading
                                        ? "bg-amber-600 hover:bg-amber-500 text-white shadow-amber-600/30"
                                        : isPlaying
                                        ? "bg-rose-600 hover:bg-rose-500 text-white shadow-rose-600/30"
                                        : "bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-600/30"
                                }`}
                            >
                                {isAudioLoading ? (
                                    <>
                                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                                        <span>{t("audio_loading", "Ses hazırlanıyor...")}</span>
                                    </>
                                ) : isPlaying ? (
                                    <>
                                        <Pause className="w-4 h-4 fill-current shrink-0" />
                                        <span>{t("audio_pause", "Durdur")}</span>
                                    </>
                                ) : (
                                    <>
                                        <Play className="w-4 h-4 fill-current shrink-0" />
                                        <span>{t("audio_play", "Dinle")}</span>
                                    </>
                                )}
                            </button>

                            {/* Sonraki Cümle / İleri 5s (⏭) */}
                            <button
                                type="button"
                                onClick={handleNextSentence}
                                disabled={activeSentenceIdx >= allSentences.length - 1}
                                title={t("read_fwd_5s_tip", "İleri 5s (Sonraki Cümle)")}
                                aria-label={t("read_fwd_5s_tip", "İleri 5s")}
                                className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer flex items-center gap-1 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0"
                            >
                                <span className="hidden sm:inline">5s</span>
                                <SkipForward className="w-4 h-4 shrink-0" />
                            </button>

                            {/* Gölgele & Oku (Shadowing) Butonu */}
                            <button
                                type="button"
                                onClick={() => handleOpenShadowing(activeSentenceIdx)}
                                title={t("read_shadow_tip", "Aktif Cümleyi Gölgele & Sesli Oku (Shadowing)")}
                                className="px-3 py-2 rounded-xl bg-gradient-to-r from-indigo-600 via-indigo-500 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-bold text-xs sm:text-sm shadow-md shadow-indigo-600/25 transition flex items-center gap-1.5 cursor-pointer active:scale-95 whitespace-nowrap shrink-0"
                            >
                                <Mic className="w-3.5 h-3.5 text-white shrink-0" />
                                <span className="hidden sm:inline">{t("read_shadow_btn", "Gölgele")}</span>
                            </button>

                            {/* X-Ray Cümle Röntgeni Butonu */}
                            <button
                                type="button"
                                onClick={() => handleOpenXRay(activeSentenceIdx)}
                                title={t("read_xray_btn_tip", "Aktif Cümlenin Gramer İskeletini Aç (X-Ray Röntgeni)")}
                                className="px-3 py-2 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-bold text-xs sm:text-sm shadow-md shadow-cyan-600/25 transition flex items-center gap-1.5 cursor-pointer active:scale-95 whitespace-nowrap shrink-0"
                            >
                                <span>🔬</span>
                                <span className="hidden sm:inline">X-Ray</span>
                            </button>
                        </div>
                    </div>

                    {/* Masaüstü Dikey Ayırıcı */}
                    <div className="hidden md:block h-7 w-px bg-slate-700/70 shrink-0" aria-hidden="true" />

                    {/* Orta: Tıklanabilir İlerleme Kaydırıcısı (Slider) ve Cümle Sayacı */}
                    <div className="flex flex-col gap-1 min-w-[140px] max-w-[220px] flex-1">
                        <div className="flex items-center justify-between gap-2 text-[11px] leading-none whitespace-nowrap">
                            <span className="text-slate-300 font-medium">
                                {t("audio_sentence_progress", "Cümle {cur} / {total}", {
                                    cur: allSentences.length > 0 ? activeSentenceIdx + 1 : 0,
                                    total: allSentences.length,
                                })}
                            </span>
                            <span className="font-mono text-indigo-400 font-bold tabular-nums">
                                %{progressPercent}
                            </span>
                        </div>
                        <input
                            type="range"
                            min={0}
                            max={Math.max(0, allSentences.length - 1)}
                            value={activeSentenceIdx}
                            onChange={(e) => handleSeekSentence(Number(e.target.value))}
                            className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500 hover:accent-indigo-400 transition"
                        />
                    </div>

                    {/* Sağ: Oynatma Hızı ve Nöral Ses Modeli Seçimi */}
                    <div className="flex items-center gap-2 shrink-0">
                        {/* Hız Butonları (0.75x | 1.0x | 1.25x) */}
                        <div className="flex items-center gap-1 bg-slate-800/80 p-1 rounded-xl border border-slate-700/60 shrink-0">
                            {[0.75, 1.0, 1.25].map((spd) => (
                                <button
                                    key={spd}
                                    type="button"
                                    onClick={() => handleSpeedChange(spd)}
                                    title={t("playback_speed", "Hız: {rate}x", { rate: spd })}
                                    className={`px-2 py-1 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${playbackRate === spd
                                            ? "bg-indigo-600 text-white shadow-sm"
                                            : "text-slate-400 hover:text-slate-200"
                                        }`}
                                >
                                    {spd}x
                                </button>
                            ))}
                        </div>

                        {/* Edge-TTS Nöral Ses Seçici */}
                        <div className="flex items-center gap-1.5 bg-slate-800/80 p-1 rounded-xl border border-slate-700/60 shrink-0">
                            <span className="hidden lg:inline-flex items-center gap-1 text-[11px] text-indigo-400 font-semibold px-1.5 select-none whitespace-nowrap">
                                <Sparkles className="w-3 h-3 text-indigo-400 shrink-0" />
                                <span>{t("read_neural_voice_label", "Nöral Ses")}</span>
                            </span>
                            <select
                                value={activeVoiceId}
                                onChange={(e) => {
                                    const val = e.target.value;
                                    setActiveVoiceId(val);
                                    activeVoiceIdRef.current = val;
                                    setStoredNeuralVoice(val);
                                    if (isPlaying) {
                                        speakSentence(activeSentenceIdx);
                                    }
                                }}
                                title={t("read_neural_voice_tip", "Edge-TTS Nöral Ses Modeli")}
                                aria-label={t("read_neural_voice_tip", "Nöral Ses Modeli")}
                                className="bg-slate-900 text-slate-200 text-xs font-semibold px-2 py-1 rounded-lg border border-slate-700 focus:border-indigo-500 outline-none cursor-pointer"
                            >
                                {NEURAL_VOICES.map((v) => (
                                    <option key={v.id} value={v.id}>
                                        {v.avatar} {v.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>
                </div>
            </div>

            {/* Kelime Detay / Kart Popup Modalı */}
            {selectedWord && (
                <WordCardModal
                    word={selectedWord}
                    contextSentence={activeSentence}
                    decks={decks}
                    selectedDeckId={selectedDeckId}
                    initialTranslation={(() => {
                        const matched: any = story.target_vocabulary?.find(
                            (v) => cleanWord(v.word).toLowerCase() === cleanWord(selectedWord).toLowerCase()
                        );
                        if (!matched) return undefined;
                        if (language === "tr") {
                            const rawTr = (matched.turkish_meaning || "").trim();
                            const hasValidTrMeaning =
                                rawTr.length > 0 &&
                                !rawTr.toLowerCase().includes("detay görmek için") &&
                                !rawTr.toLowerCase().includes("detayları incelemek için") &&
                                !rawTr.toLowerCase().includes("click to view") &&
                                rawTr.toLowerCase() !== (matched.word || "").trim().toLowerCase();
                            return hasValidTrMeaning ? rawTr : undefined;
                        }
                        return (
                            matched.meanings?.[language] ||
                            matched.translations?.[language] ||
                            undefined
                        );
                    })()}
                    onClose={() => setSelectedWord(null)}
                    onCardSaved={(saved) => {
                        setSavedWords((prev) => new Set(prev).add(saved));
                    }}
                />
            )}

            {/* Mikro Telaffuz & Gölgeleme (Shadowing) Modalı */}
            {isShadowingOpen && (
                <SentenceShadowingWidget
                    sentence={allSentences[shadowingSentenceIdx]?.text || story.content.slice(0, 100)}
                    sentenceIndex={shadowingSentenceIdx}
                    totalSentences={allSentences.length}
                    isOpen={isShadowingOpen}
                    onClose={() => setIsShadowingOpen(false)}
                    onNextSentence={() => {
                        if (shadowingSentenceIdx < allSentences.length - 1) {
                            const nextIdx = shadowingSentenceIdx + 1;
                            setShadowingSentenceIdx(nextIdx);
                            setActiveSentenceIdx(nextIdx);
                        }
                    }}
                />
            )}

            {/* X-Ray Cümle Röntgeni Modalı */}
            {isXRayOpen && (
                <SentenceXRayModal
                    sentence={allSentences[xRaySentenceIdx]?.text || story.content.slice(0, 100)}
                    isOpen={isXRayOpen}
                    onClose={() => setIsXRayOpen(false)}
                    onOpenShadowing={() => {
                        handleOpenShadowing(xRaySentenceIdx);
                    }}
                />
            )}
        </div>
    );
}