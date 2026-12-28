"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { API_BASE } from "../../config";
import { useLanguage } from "../../context/LanguageContext";
import { getLocalizedWordPreviewMeaning } from "./storyCardI18n";
import { useAuth, getAuthToken } from "../../context/AuthContext";
import { useProfile } from "../../context/ProfileContext";
import { extractErrorMessage } from "../../utils/errorMessage";
import { autoAssignCover, autoAssignCategoryLabel } from "../../utils/autoCover";
import { addPendingGold } from "../../utils/pendingGold";
import {
  getActiveDeckId,
  setActiveDeckId,
  fetchDecksList,
  getActiveDeckCards,
  subscribeToActiveDeck,
} from "../../utils/activeDeckStore";
import {
  Sparkles,
  X,
  Layers,
  Brain,
  Edit3,
  Check,
  CheckCheck,
  Loader2,
  BookOpen,
  ArrowRight,
  AlertCircle,
  HelpCircle,
  RotateCcw,
} from "lucide-react";

interface DeckItem {
  id: string;
  title: string;
  card_count?: number;
}

interface CardItem {
  id: string;
  word: string;
  phonetic?: string;
  turkish_meaning?: string;
}

interface StoryGeneratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStoryGenerated: (story: any) => void;
  onBrowsePresetStories?: () => void;
  decks?: DeckItem[];
}

type SourceTab = "decks" | "spaced_repetition" | "manual";

const TOPIC_PRESETS = [
  { id: "business", labelKey: "read_gen_preset_business", label: "🏢 İş, Proje & Sözleşme Müzakeresi", title: "Project & Contract Negotiations" },
  { id: "space", labelKey: "read_gen_preset_space", label: "🚀 Uzay & Geleceğin Teknolojileri", title: "Space Exploration & Deep Tech" },
  { id: "adventure", labelKey: "read_gen_preset_adventure", label: "🏔️ Gizemli Keşif & Doğa Serüveni", title: "Mystery & Alpine Expedition" },
  { id: "cafe", labelKey: "read_gen_preset_cafe", label: "☕ Günlük Yaşam & Kültürel Sohbet", title: "Daily Life & Urban Conversations" },
  { id: "medical", labelKey: "read_gen_preset_medical", label: "🩺 Tıp, Sağlık & Klinik Vaka", title: "Clinical Case & Healthcare Diagnostics" },
  { id: "finance", labelKey: "read_gen_preset_finance", label: "📈 Kurumsal Finans & Girişimcilik", title: "Corporate Finance & Capital Strategy" },
];

export default function StoryGeneratorModal({
  isOpen,
  onClose,
  onStoryGenerated,
  onBrowsePresetStories,
  decks = [],
}: StoryGeneratorModalProps) {
  const { t, language } = useLanguage();
  const { user, handleQuotaErrorResponse } = useAuth();
  const { userProfile } = useProfile();

  const planTier: "free" | "pro" =
    user?.isPro ||
    user?.planTier === "pro" ||
    user?.role === "admin" ||
    userProfile?.is_pro ||
    userProfile?.planTier === "pro" ||
    userProfile?.plan_tier === "pro"
      ? "pro"
      : "free";

  // 1. Kelime Kaynağı Sekmesi
  const [sourceTab, setSourceTab] = useState<SourceTab>("decks");

  // Deste State'leri
  const [availableDecks, setAvailableDecks] = useState<DeckItem[]>(decks);
  const [selectedDeckId, setSelectedDeckId] = useState<string>("");
  const [deckCards, setDeckCards] = useState<CardItem[]>([]);
  const [loadingDeckCards, setLoadingDeckCards] = useState<boolean>(false);

  // Hatırlama Eğrisi State'leri
  const [dueCards, setDueCards] = useState<CardItem[]>([]);
  const [loadingDueCards, setLoadingDueCards] = useState<boolean>(false);

  // Manuel Yazım State'i
  const [manualInput, setManualInput] = useState<string>("");

  // Seçilen Kelimeler Havuzu (Tüm sekmelerden seçilen ortak kelimeler)
  const [selectedWords, setSelectedWords] = useState<string[]>([]);

  // Hikaye Ayarları
  const [level, setLevel] = useState<"Elementary" | "Intermediate" | "Advanced">("Intermediate");
  const [selectedTopicPreset, setSelectedTopicPreset] = useState<string>("business");
  const [customTopic, setCustomTopic] = useState<string>("");
  const [lengthWords, setLengthWords] = useState<number>(250);

  // Üretim Yükleniyor Durumu
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [loadingStepText, setLoadingStepText] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Desteleri Yükle ve Aktif Desteyi Seç (yalnızca kullanıcının gerçek desteleri)
  useEffect(() => {
    if (isOpen) {
      const activeId = getActiveDeckId();
      const filterReal = (list: DeckItem[]) =>
        list.filter(
          (d) =>
            d &&
            d.id &&
            !String(d.id).startsWith("preset_") &&
            !String(d.id).startsWith("guest_")
        );
      const realPropsDecks = filterReal(decks);
      if (realPropsDecks.length > 0) {
        setAvailableDecks(realPropsDecks);
        const match =
          activeId && realPropsDecks.some((d) => d.id === activeId)
            ? activeId
            : realPropsDecks[0].id;
        setSelectedDeckId(match);
      } else {
        fetchDecksList().then((data) => {
          const realFetched = filterReal(data);
          setAvailableDecks(realFetched);
          const match =
            activeId && realFetched.some((d) => d.id === activeId)
              ? activeId
              : realFetched[0]?.id || "";
          setSelectedDeckId(match);
          if (realFetched.length === 0) {
            setDeckCards([]);
          }
        });
      }
    }
  }, [isOpen, decks]);

  // Global deste senkronizasyonu dinleyicisi
  useEffect(() => {
    const unsubscribe = subscribeToActiveDeck((newDeckId) => {
      setSelectedDeckId(newDeckId);
    });
    return () => unsubscribe();
  }, []);

  // Seçili Destedeki Kartları Çek ve Otomatik İlk 6'sını Hedef Olarak Seç
  useEffect(() => {
    if (!selectedDeckId) return;
    setLoadingDeckCards(true);
    getActiveDeckCards(selectedDeckId)
      .then((cards) => {
        if (Array.isArray(cards) && cards.length > 0) {
          const parsedCards: CardItem[] = cards.map((c) => ({
            id: c.id || c.word,
            word: c.word,
            phonetic: c.phonetic,
            turkish_meaning: c.meaning || "",
          }));
          setDeckCards(parsedCards);
          if (sourceTab === "decks") {
            setSelectedWords(parsedCards.slice(0, 6).map((c) => c.word));
          }
        } else {
          setDeckCards([]);
          if (sourceTab === "decks") {
            setSelectedWords([]);
          }
        }
      })
      .catch(() => {
        setDeckCards([]);
      })
      .finally(() => {
        setLoadingDeckCards(false);
      });
  }, [selectedDeckId, sourceTab]);

  // Hatırlama Eğrisi: Yalnızca kullanıcının kendi destelerinde yanlış bildiği / zorlandığı kartları çek
  const fetchDueCards = useCallback(async () => {
    const uid = user?.id || userProfile?.id || "";
    setLoadingDueCards(true);
    try {
      let rawList: any[] = [];
      if (uid) {
        const weakRes = await fetch(
          `${API_BASE}/api/v1/study/weak-spots?user_id=${encodeURIComponent(uid)}&limit=30`
        ).catch(() => null);
        if (weakRes && weakRes.ok) {
          const data = await weakRes.json();
          if (Array.isArray(data?.cards) && data.cards.length > 0) {
            rawList = data.cards;
          }
        }

        if (rawList.length === 0) {
          const dueRes = await fetch(
            `${API_BASE}/api/v1/study/due-cards?user_id=${encodeURIComponent(uid)}&limit=30`
          ).catch(() => null);
          if (dueRes && dueRes.ok) {
            const data = await dueRes.json();
            const allDue = Array.isArray(data?.cards) ? data.cards : [];
            rawList = allDue.filter(
              (c: any) =>
                c?.needs_review === true ||
                c?.rating === 1 ||
                c?.rating === 3 ||
                c?.last_rating === 1 ||
                c?.last_rating === 3 ||
                Number(c?.lapses || 0) > 0
            );
          }
        }
      }

      if (rawList.length > 0) {
        const list: CardItem[] = rawList.slice(0, 16).map((c: any) => ({
          id: c.id || c.word,
          word: c.word,
          phonetic: c.phonetic,
          turkish_meaning:
            c.meanings && c.meanings[0]
              ? typeof c.meanings[0] === "string"
                ? c.meanings[0]
                : c.meanings[0].translation || c.meanings[0].meaning || c.meanings[0].definition
              : "",
        }));
        setDueCards(list);
        setSelectedWords(list.slice(0, 6).map((w) => w.word));
      } else {
        loadFallbackDueWords();
      }
    } catch {
      loadFallbackDueWords();
    } finally {
      setLoadingDueCards(false);
    }
  }, [user?.id, userProfile?.id]);

  const loadFallbackDueWords = () => {
    try {
      const uid = user?.id || userProfile?.id;
      const scopedKey = uid ? `vocaship_due_words_user_${uid}` : "vocaship_due_words_guest";
      const rawScoped = localStorage.getItem(scopedKey);
      if (rawScoped) {
        const parsed = JSON.parse(rawScoped);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const list: CardItem[] = parsed
            .filter((item: any) =>
              typeof item === "string"
                ? true
                : item?.needs_review === true ||
                  item?.rating === 1 ||
                  item?.rating === 3 ||
                  Number(item?.lapses || 0) > 0
            )
            .map((item: any, idx: number) => ({
              id: typeof item === "string" ? `local-weak-${idx}` : item.id || `local-weak-${idx}`,
              word: typeof item === "string" ? item : item.word,
              turkish_meaning: typeof item === "string" ? "" : item.meaning || "",
            }));
          if (list.length > 0) {
            setDueCards(list);
            setSelectedWords(list.slice(0, 6).map((item) => item.word));
            return;
          }
        }
      }
    } catch {}
    // Dışarıdan rastgele kelime kesinlikle ekleme; boş bırak
    setDueCards([]);
    setSelectedWords([]);
  };

  useEffect(() => {
    if (isOpen && sourceTab === "spaced_repetition") {
      fetchDueCards();
    }
  }, [isOpen, sourceTab, fetchDueCards]);

  // Kelime Seçme / Çıkarma
  const toggleWord = (word: string) => {
    const clean = word.trim().toLowerCase();
    if (!clean) return;

    setSelectedWords((prev) => {
      const exists = prev.some((w) => w.toLowerCase() === clean);
      if (exists) {
        return prev.filter((w) => w.toLowerCase() !== clean);
      } else {
        return [...prev, word.trim()];
      }
    });
  };

  // Manuel Girdiyi Parse Et ve Ekle
  const handleAddManualWords = () => {
    if (!manualInput.trim()) return;
    const tokens = manualInput
      .split(/[,;\n]+/)
      .map((w) => w.trim())
      .filter((w) => w.length > 1);

    setSelectedWords((prev) => {
      const merged = new Set(prev.map((w) => w.toLowerCase()));
      tokens.forEach((t) => merged.add(t.toLowerCase()));
      return Array.from(merged);
    });
    setManualInput("");
  };

  // Tümünü Seç / Temizle
  const handleToggleSelectAll = (cards: CardItem[]) => {
    const allWords = cards.map((c) => c.word.trim());
    const allSelected = allWords.every((w) =>
      selectedWords.some((sw) => sw.toLowerCase() === w.toLowerCase())
    );

    if (allSelected) {
      // Çıkar
      setSelectedWords((prev) =>
        prev.filter((sw) => !allWords.some((aw) => aw.toLowerCase() === sw.toLowerCase()))
      );
    } else {
      // Ekle
      setSelectedWords((prev) => {
        const set = new Set(prev.map((w) => w.toLowerCase()));
        allWords.forEach((w) => set.add(w.toLowerCase()));
        return Array.from(set);
      });
    }
  };

  // Yapay Zekâ ile Hikaye Üretme Fonksiyonu
  const handleGenerateStory = async () => {
    if (selectedWords.length === 0) {
      setErrorMessage(t("read_gen_min_words", "Lütfen hikayede yer almasını istediğiniz en az 3-4 hedef kelime seçin."));
      return;
    }

    setErrorMessage(null);
    setIsGenerating(true);
    setLoadingStepText(t("read_gen_step_1_txt", "1/3 Hedef kelimeler ve anlamsal bağlam kurgulanıyor..."));

    const topicObj = TOPIC_PRESETS.find((p) => p.id === selectedTopicPreset);
    const finalTopic = customTopic.trim() || topicObj?.title || "Curated Knowledge Narrative";

    try {
      // 1. Backend API'ye asenkron istek at
      setLoadingStepText(t("read_gen_step_2_txt", "2/3 Yapay zekâ özgün olay örgüsü ve metni oluşturuyor..."));

      const payload = {
        level,
        topic: finalTopic,
        target_words: selectedWords,
        length_words: lengthWords,
      };

      let storyData: any = null;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30000);
      const authToken = getAuthToken();
      let res: Response;
      try {
        res = await fetch(`${API_BASE}/api/v1/reading/generate`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeoutId);
      }

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        handleQuotaErrorResponse(res.status, errData);
        throw new Error(
          extractErrorMessage(
            errData,
            t("read_gen_err_api", "Hikaye üretilemedi. Lütfen tekrar deneyin.")
          )
        );
      }

      storyData = await res.json();

      setLoadingStepText(t("read_gen_step_3_txt", "3/3 Kapak görseli ve anlama soruları atanıyor..."));

      if (!storyData || !storyData.content) {
        storyData = generateSmartFallbackStory(level, finalTopic, selectedWords);
      }

      // Otomatik kapak görseli atama
      const coverImage = autoAssignCover({
        title: storyData.title,
        topic: finalTopic,
        content: storyData.content,
      });

      const fullStory = {
        id: `user_story_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
        title: storyData.title || `The Art of ${selectedWords[0] || "Exploration"}`,
        level,
        cefr: level === "Elementary" ? "A2" : level === "Intermediate" ? "B1-B2" : "C1",
        topic: finalTopic,
        source: storyData.source || "ai",
        content: storyData.content,
        coverImage,
        desc: storyData.content.slice(0, 130) + "...",
        wordCount: storyData.content.split(/\s+/).filter(Boolean).length,
        readTime: `${Math.max(1, Math.ceil(storyData.content.split(/\s+/).length / 100))} dk`,
        target_words: selectedWords,
        target_vocabulary:
          storyData.target_vocabulary && storyData.target_vocabulary.length > 0
            ? storyData.target_vocabulary
            : selectedWords.map((w) => ({
                word: w,
                phonetic: "",
                turkish_meaning: "",
                context_sentence: `This example showcases how ${w} is applied in authentic dialogue.`,
              })),
        comprehension_questions:
          storyData.comprehension_questions && storyData.comprehension_questions.length > 0
            ? storyData.comprehension_questions
            : [
                {
                  question: `What is the core emphasis regarding ${selectedWords[0] || "this topic"} in the text?`,
                  options: [
                    "A) Proactive adaptation and rigorous strategic alignment",
                    "B) Total passivity and avoiding any structural decisions",
                    "C) Discontinuing documentation and operational reviews",
                    "D) Postponing collaborative discussions indefinitely",
                  ],
                  correct_answer_index: 0,
                },
                {
                  question: "Which conclusion is strongly supported by the passage?",
                  options: [
                    "A) Clear communication and deliberate practice yield superior outcomes",
                    "B) Unplanned initiatives succeed without feedback loops",
                    "C) Complex obstacles cannot be mitigated systematically",
                    "D) Individual intuition supersedes all collaborative frameworks",
                  ],
                  correct_answer_index: 0,
                },
              ],
        isUserStory: true,
        createdAt: Date.now(),
      };

      // Sessiz Altın Köprüsü: AI Hikaye üretimi ödülü (+30)
      addPendingGold(30, "ai_story");

      onStoryGenerated(fullStory);
      onClose();
    } catch (err: any) {
      console.error("Story generation error:", err);
      const isTimeout = err?.name === "AbortError";
      setErrorMessage(
        isTimeout
          ? t(
              "read_gen_err_timeout",
              "Hikaye servisi 30 saniyede yanıt veremedi (sunucu uyanıyor veya yoğun olabilir). Tekrar deneyebilir ya da aşağıdaki butonla hazır hikayelere geçebilirsiniz."
            )
          : extractErrorMessage(
              err,
              t(
                "read_gen_err_generic",
                "Hikaye servisine şu anda ulaşılamıyor. Tekrar deneyebilir veya hazır hikayelere geçebilirsiniz."
              )
            )
      );
    } finally {
      setIsGenerating(false);
      setLoadingStepText("");
    }
  };

  // Çevrimdışı / Hata durumunda tutarlı ve doğal İngilizce hikaye motoru
  const generateSmartFallbackStory = (
    lvl: string,
    topicStr: string,
    words: string[]
  ) => {
    const w1 = words[0] || "resilience";
    const w2 = words[1] || "mitigation";
    const w3 = words[2] || "trajectory";
    const w4 = words[3] || "contingency";
    const w5 = words[4] || "arbitration";

    let title = `Strategic Horizons: Navigating ${w1.charAt(0).toUpperCase() + w1.slice(1)}`;
    let content = "";

    if (lvl === "Elementary") {
      title = `A Meaningful Day in the City: Discovering ${w1}`;
      content = `Last week, Alex started an inspiring new project. He realized that cultivating true ${w1} requires patience and focus every morning. When sudden obstacles arose, he quickly prepared a practical ${w2} plan to keep everyone moving forward. Step by step, the positive ${w3} of the team began to show remarkable improvement. By having a clear ${w4} in place, they completed each milestone happily and celebrated together.`;
    } else if (lvl === "Advanced") {
      title = `The Architecture of Synthesis: Operationalizing ${w1.charAt(0).toUpperCase() + w1.slice(1)}`;
      content = `In complex institutional ecosystems, sustaining operational momentum demands far more than nominal compliance; it necessitates deep-rooted ${w1}. During our cross-functional alignment review, emerging variances along the critical path mandated an immediate ${w2} protocol to safeguard our quarterly schedule baseline. By scrutinizing every subtle inflection in our performance ${w3}, leadership successfully recalibrated stakeholder expectations. Rather than relying on speculative forecasts, the steering committee established a proactive ${w4} framework, thereby mitigating downstream contractual liabilities and obviating the necessity for contentious ${w5}. Ultimately, this integrated approach illustrates how terminological clarity and disciplined execution drive organizational longevity.`;
    } else {
      title = `Navigating New Horizons: The Impact of ${w1.charAt(0).toUpperCase() + w1.slice(1)}`;
      content = `Across modern collaborative ventures, success frequently depends on how early teams foster genuine ${w1}. When unforeseen delays threatened our timeline, the lead coordinator formulated a decisive ${w2} strategy to address the root causes directly. Tracking our progressive ${w3} provided actionable clarity across departments, reassuring key decision-makers. Furthermore, introducing a structured ${w4} plan prevented minor friction from escalating into wider operational disputes. Through rigorous follow-through and transparent communication, the team achieved its intended targets smoothly.`;
    }

    return {
      title,
      level: lvl,
      topic: topicStr,
      content,
      target_vocabulary: words.map((w) => ({
        word: w,
        phonetic: "",
        turkish_meaning: "",
        context_sentence: `In this narrative, ${w} highlights purposeful action.`,
      })),
      comprehension_questions: [
        {
          question: `What strategic role does ${w1} play in the narrative?`,
          options: [
            `A) It serves as a foundational pillar for overcoming uncertainty`,
            `B) It creates unnecessary overhead and delays execution`,
            `C) It is disregarded in favor of hasty shortcuts`,
            `D) It prevents team members from communicating effectively`,
          ],
          correct_answer_index: 0,
        },
        {
          question: "How did the leadership team safeguard project milestones?",
          options: [
            "A) By deploying a structured mitigation protocol and tracking progress",
            "B) By abandoning the schedule baseline completely",
            "C) By refusing to acknowledge variances",
            "D) By deferring decisions until after the deadline",
          ],
          correct_answer_index: 0,
        },
      ],
    };
  };

  if (!isOpen) return null;

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/85 backdrop-blur-md animate-in fade-in duration-200"
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-3xl bg-slate-900 border border-indigo-500/40 p-5 sm:p-7 shadow-2xl shadow-indigo-950/70 space-y-6 animate-in zoom-in-95 duration-200 focus:outline-none"
      >
        {/* Üst Başlık & Kapatma Butonu */}
        <div className="flex items-start justify-between pb-4 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-indigo-600 via-indigo-500 to-violet-500 text-white flex items-center justify-center shadow-lg shadow-indigo-600/30">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg sm:text-xl font-black text-white">
                  {t("read_gen_title", "Yapay Zekâ ile Özgün Hikaye Üret")}
                </h3>
                {planTier === "pro" && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[11px] font-black tracking-wide flex items-center gap-1 shadow-sm">
                    👑 {t("read_plan_pro", "PRO • Sınırsız")}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {t("read_gen_sub", "Kelime destelerinizden veya aralıklı tekrar eğrinizden beslenen kişiselleştirilmiş okuma metni")}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* ========================================================================= */}
        {/* 1. HEDEF KELİME KAYNAĞI SEÇİCİ (3 SEKME)                                  */}
        {/* ========================================================================= */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
              <span>{t("read_gen_step1", "1. Hedef Kelime Kaynağı")}</span>
              <span className="text-[10px] text-indigo-400 font-mono">
                {t("read_gen_selected_count", "({count} Kelime Seçildi)", { count: selectedWords.length })}
              </span>
            </label>

            {selectedWords.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedWords([])}
                className="text-[11px] text-slate-400 hover:text-rose-400 font-medium transition cursor-pointer"
              >
                {t("read_gen_clear", "Seçimleri Temizle")}
              </button>
            )}
          </div>

          {/* Sekme Butonları */}
          <div className="grid grid-cols-3 gap-2 p-1.5 rounded-2xl bg-slate-950 border border-slate-800">
            <button
              type="button"
              onClick={() => setSourceTab("decks")}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-bold transition cursor-pointer ${
                sourceTab === "decks"
                  ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                  : "text-slate-400 hover:text-white hover:bg-slate-900"
              }`}
            >
              <Layers className="w-4 h-4" />
              <span>{t("read_gen_tab_decks", "Destelerimden Seç")}</span>
            </button>

            <button
              type="button"
              onClick={() => setSourceTab("spaced_repetition")}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-bold transition cursor-pointer ${
                sourceTab === "spaced_repetition"
                  ? "bg-amber-500 text-slate-950 font-bold shadow-md shadow-amber-500/30"
                  : "text-slate-400 hover:text-white hover:bg-slate-900"
              }`}
            >
              <Brain className="w-4 h-4" />
              <span>{t("read_gen_tab_sr", "Hatırlama Eğrisi")}</span>
            </button>

            <button
              type="button"
              onClick={() => setSourceTab("manual")}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-bold transition cursor-pointer ${
                sourceTab === "manual"
                  ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                  : "text-slate-400 hover:text-white hover:bg-slate-900"
              }`}
            >
              <Edit3 className="w-4 h-4" />
              <span>{t("read_gen_tab_manual", "Serbest Yazım")}</span>
            </button>
          </div>

          {/* SEKME 1: DESTELERİMDEN SEÇ */}
          {sourceTab === "decks" && (
            <div className="space-y-3 p-4 rounded-2xl bg-slate-950/70 border border-slate-800">
              {availableDecks.length === 0 ? (
                <div className="py-6 px-3 text-center space-y-3">
                  <p className="text-xs sm:text-sm text-slate-300 font-medium">
                    {t(
                      "read_gen_no_decks",
                      "Henüz oluşturulmuş desteniz yok — önce Kelime Havuzu'ndan bir deste oluşturun."
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={() => setSourceTab("spaced_repetition")}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-300 text-xs font-bold transition cursor-pointer"
                  >
                    <Brain className="w-3.5 h-3.5" />
                    <span>{t("read_gen_tab_sr", "Hatırlama Eğrisi")}</span>
                  </button>
                </div>
              ) : (
                <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400">{t("read_gen_active_deck", "Aktif Deste:")}</span>
                  <select
                    value={selectedDeckId}
                    onChange={(e) => {
                      const newId = e.target.value;
                      setSelectedDeckId(newId);
                      setActiveDeckId(newId);
                    }}
                    className="bg-slate-900 border border-slate-700 text-xs font-semibold text-white rounded-xl px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  >
                    {availableDecks.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title} {d.card_count ? `(${d.card_count} Kart)` : ""}
                      </option>
                    ))}
                  </select>
                </div>

                {deckCards.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleToggleSelectAll(deckCards)}
                    className="text-xs font-semibold text-indigo-400 hover:text-indigo-300 flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>{t("read_gen_toggle_all", "Destedeki Tümünü Seç / Kaldır")}</span>
                  </button>
                )}
              </div>

              {loadingDeckCards ? (
                <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
                  <span>{t("read_gen_loading_deck", "Destedeki kelimeler yükleniyor...")}</span>
                </div>
              ) : deckCards.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  {t("read_gen_empty_deck", "Bu destede henüz kayıtlı kelime kartı bulunmuyor.")}
                </div>
              ) : (
                <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto p-1 no-scrollbar">
                  {deckCards.map((c) => {
                    const isSelected = selectedWords.some(
                      (w) => w.toLowerCase() === c.word.trim().toLowerCase()
                    );
                    const previewMeaning = getLocalizedWordPreviewMeaning(c, language);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => toggleWord(c.word)}
                        title={previewMeaning || c.word}
                        className={`text-xs font-mono px-3 py-1.5 rounded-xl border transition-all cursor-pointer flex items-center gap-1.5 ${
                          isSelected
                            ? "bg-indigo-600 text-white border-indigo-500 shadow-sm shadow-indigo-600/30 scale-102"
                            : "bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700 hover:bg-slate-850"
                        }`}
                      >
                        {isSelected && <Check className="w-3 h-3 text-indigo-200" />}
                        <span>{c.word}</span>
                        {previewMeaning && (
                          <span
                            className={`text-[10px] font-sans ${
                              isSelected ? "text-indigo-200" : "text-slate-500"
                            }`}
                          >
                            • {previewMeaning}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
                </>
              )}
            </div>
          )}

          {/* SEKME 2: HATIRLAMA EĞRİSİNDEN SEÇ (ZAYIF / TEKRARI GELENLER) */}
          {sourceTab === "spaced_repetition" && (
            <div className="space-y-3 p-4 rounded-2xl bg-amber-950/20 border border-amber-500/30">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
                  <Brain className="w-4 h-4 text-amber-400" />
                  <span>
                    {t("read_gen_sr_found", "Bugün hafızanı tazeleyeceğin {count} kelime bulundu", { count: dueCards.length })}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleSelectAll(dueCards)}
                  className="text-xs font-semibold text-amber-400 hover:text-amber-300 cursor-pointer"
                >
                  {t("read_gen_mark_all", "Tümünü İşaretle")}
                </button>
              </div>

              <p className="text-[11px] text-slate-400">
                {t("read_gen_sr_desc", "Aralıklı tekrar algoritması tarafından unutulma riski tespit edilen kelimeler otomatik olarak hikaye kurgusuna yerleştirilir.")}
              </p>

              {loadingDueCards ? (
                <div className="py-6 flex items-center justify-center gap-2 text-xs text-amber-300">
                  <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                  <span>{t("read_gen_sr_loading", "Hatırlama eğrisi analiz ediliyor...")}</span>
                </div>
              ) : dueCards.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">
                  {t(
                    "read_gen_sr_empty",
                    "Henüz yanlış cevapladığınız veya tekrar bekleyen kart bulunmuyor."
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto p-1 no-scrollbar">
                  {dueCards.map((c) => {
                    const isSelected = selectedWords.some(
                      (w) => w.toLowerCase() === c.word.trim().toLowerCase()
                    );
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => toggleWord(c.word)}
                        className={`text-xs font-mono px-3 py-1.5 rounded-xl border transition-all cursor-pointer flex items-center gap-1.5 ${
                          isSelected
                            ? "bg-amber-500 text-slate-950 font-bold border-amber-400 shadow-sm shadow-amber-500/20"
                            : "bg-slate-900 text-amber-200 border-amber-500/30 hover:border-amber-500/60"
                        }`}
                      >
                        {isSelected && <Check className="w-3 h-3 text-slate-950 stroke-[3]" />}
                        <span>{c.word}</span>
                        {(() => {
                          const previewMeaning = getLocalizedWordPreviewMeaning(c, language);
                          return previewMeaning ? (
                            <span
                              className={`text-[10px] font-sans ${
                                isSelected ? "text-slate-800" : "text-amber-400/70"
                              }`}
                            >
                              • {previewMeaning}
                            </span>
                          ) : null;
                        })()}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* SEKME 3: SERBEST MANUEL YAZIM */}
          {sourceTab === "manual" && (
            <div className="space-y-3 p-4 rounded-2xl bg-slate-950/70 border border-slate-800">
              <p className="text-xs text-slate-400">
                {t("read_gen_manual_hint", "Hikayede geçmesini istediğiniz kelimeleri virgülle ayırarak yazın (örn:")}{" "}
                <span className="text-indigo-300 font-mono">
                  critical path, resilience, milestone, trajectory
                </span>
                ):
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddManualWords();
                    }
                  }}
                  placeholder={t("read_gen_manual_ph", "Kelimeleri virgülle ayırarak ekleyin...")}
                  className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-4 py-2 text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
                <button
                  type="button"
                  onClick={handleAddManualWords}
                  disabled={!manualInput.trim()}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-bold text-xs shadow-md transition cursor-pointer"
                >
                  {t("add", "Ekle")}
                </button>
              </div>

              {/* Seçilen Manuel Kelimeler */}
              {selectedWords.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-2">
                  {selectedWords.map((w) => (
                    <span
                      key={w}
                      className="text-xs font-mono px-2.5 py-1 rounded-lg bg-indigo-600/20 text-indigo-300 border border-indigo-500/40 flex items-center gap-1.5"
                    >
                      <span>{w}</span>
                      <button
                        type="button"
                        onClick={() => toggleWord(w)}
                        className="text-indigo-400 hover:text-white"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* ========================================================================= */}
        {/* 2. HİKAYE AYARLARI (SEVİYE, KONU VE UZUNLUK)                               */}
        {/* ========================================================================= */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          {/* Seviye Seçimi */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">
              {t("read_gen_step2", "2. İngilizce Seviyesi")}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(["Elementary", "Intermediate", "Advanced"] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setLevel(lvl)}
                  className={`py-2 px-2 rounded-xl text-xs font-bold transition border cursor-pointer ${
                    level === lvl
                      ? "bg-indigo-600 text-white border-indigo-500 shadow-md shadow-indigo-600/30"
                      : "bg-slate-950 text-slate-400 border-slate-800 hover:text-white"
                  }`}
                >
                  {lvl === "Elementary" ? "A1-A2" : lvl === "Intermediate" ? "B1-B2" : "C1-C2"}
                  <span className="block text-[10px] font-normal opacity-80">{lvl}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Uzunluk Seçimi */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">
              {t("read_gen_step3", "3. Metin Uzunluğu")}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { count: 150, label: t("read_gen_len_short", "Kısa (~150k)") },
                { count: 250, label: t("read_gen_len_std", "Standart (~250k)") },
                { count: 350, label: t("read_gen_len_long", "Detaylı (~350k)") },
              ].map((item) => (
                <button
                  key={item.count}
                  type="button"
                  onClick={() => setLengthWords(item.count)}
                  className={`py-2 px-2 rounded-xl text-xs font-bold transition border cursor-pointer ${
                    lengthWords === item.count
                      ? "bg-indigo-600 text-white border-indigo-500 shadow-md shadow-indigo-600/30"
                      : "bg-slate-950 text-slate-400 border-slate-800 hover:text-white"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Konu ve Tema Seçimi */}
        <div className="space-y-2">
          <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">
            {t("read_gen_step4", "4. Hikaye Teması / Senaryo")}
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {TOPIC_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setSelectedTopicPreset(p.id);
                  setCustomTopic("");
                }}
                className={`text-left p-2.5 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                  selectedTopicPreset === p.id && !customTopic
                    ? "bg-indigo-100 dark:bg-indigo-600/20 text-indigo-900 dark:text-indigo-300 border-indigo-500 ring-1 ring-indigo-500/40"
                    : "bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-400 border-slate-300 dark:border-slate-800 hover:text-slate-900 dark:hover:text-white hover:border-slate-400 dark:hover:border-slate-700"
                }`}
              >
                {t(p.labelKey, p.label)}
              </button>
            ))}
          </div>

          <input
            type="text"
            value={customTopic}
            onChange={(e) => setCustomTopic(e.target.value)}
            placeholder={t("read_gen_custom_topic_ph", "Veya dilediğiniz özel bir konu yazın (örn: Mars üssünde fırtına, antik saatçi)...")}
            className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl px-4 py-2 text-xs text-slate-900 dark:text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </div>

        {/* Hata Mesajı (Light & Dark Mode Yüksek Kontrast) */}
        {errorMessage && (
          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-500/40 text-rose-900 dark:text-rose-100 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
              <span className="leading-relaxed font-semibold text-rose-900 dark:text-rose-100 break-words">
                {errorMessage}
              </span>
            </div>
            {onBrowsePresetStories && (
              <button
                type="button"
                onClick={onBrowsePresetStories}
                className="shrink-0 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-500/25 dark:hover:bg-indigo-500/35 border border-indigo-600 dark:border-indigo-400/50 text-white dark:text-indigo-100 font-bold transition-colors cursor-pointer whitespace-nowrap shadow-sm"
              >
                {t("read_gen_switch_presets", "Hazır Hikayelere Geç")}
              </button>
            )}
          </div>
        )}

        {/* Alt Aksiyon Butonları */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 border-t border-slate-800">
          <div className="text-xs text-slate-400">
            {selectedWords.length > 0 ? (
              <span className="text-emerald-400 font-medium">
                {t("read_gen_selected_note", "✓ {count} hedef kelime hikayede amber parıltıyla vurgulanacak.", { count: selectedWords.length })}
              </span>
            ) : (
              <span>{t("read_gen_min_words", "Lütfen en az 3-4 kelime seçin.")}</span>
            )}
          </div>

          <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={isGenerating}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white transition cursor-pointer"
            >
              {t("cancel", "İptal")}
            </button>

            <button
              type="button"
              onClick={handleGenerateStory}
              disabled={isGenerating || selectedWords.length === 0}
              className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-40 text-white font-bold text-xs sm:text-sm shadow-xl shadow-indigo-600/30 transition hover:scale-[1.02] active:scale-95 cursor-pointer"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{loadingStepText || t("read_gen_generating", "Hikaye Üretiliyor...")}</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  <span>{t("read_gen_submit", "Özgün Hikayeyi Üret ➔")}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
