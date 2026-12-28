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
  turkish_meaning?: string;
  definition_en?: string;
  meanings?: Record<string, string>;
  example?: string;
  phonetic?: string;
}

const WR_TURKISH_CHARS_RE = /[ğüşöçıİĞÜŞÖÇ]/;

function isValidWritingMeaning(
  raw: string | undefined | null,
  word: string,
  lang: string
): boolean {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  const cleanWord = String(word || "").trim().toLowerCase();
  if (
    lower.includes("detay görmek için") ||
    lower.includes("detayları incelemek için") ||
    lower.includes("click to view") ||
    lower.includes("metinden seçilen hedef kelime") ||
    lower.includes("tekrar bekleyen kart") ||
    lower.includes("konuşma bağlamından çıkarılan kelime") ||
    lower.includes("mymemory warning") ||
    (cleanWord && lower === cleanWord)
  ) {
    return false;
  }
  if (lang !== "tr" && WR_TURKISH_CHARS_RE.test(trimmed)) {
    return false;
  }
  return true;
}

function getLocalizedTargetMeaning(
  item: TargetWordInfo | null | undefined,
  lang: string,
  cache: Record<string, string>
): string {
  if (!item || !item.word) return "";
  const activeLang = String(lang || "tr").trim().toLowerCase();
  const wKey = item.word.trim().toLowerCase();
  const cached = cache[`${wKey}:${activeLang}`];
  if (isValidWritingMeaning(cached, item.word, activeLang)) {
    return cached.trim();
  }

  if (activeLang === "tr") {
    const trCandidate = String(item.turkish_meaning || item.meaning || "").trim();
    return isValidWritingMeaning(trCandidate, item.word, "tr") ? trCandidate : "";
  }

  if (activeLang === "en") {
    const enCandidate = String(item.definition_en || item.meanings?.en || "").trim();
    return isValidWritingMeaning(enCandidate, item.word, "en") ? enCandidate : "";
  }

  const langMapCandidate = String(item.meanings?.[activeLang] || "").trim();
  return isValidWritingMeaning(langMapCandidate, item.word, activeLang)
    ? langMapCandidate
    : "";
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

interface WritingStarterCard {
  label: string;
  starter: string;
  hint?: string;
}

interface SectionPromptContext {
  storyTitle: string;
  topic: string;
  words: string[];
  deckTitle: string;
  contextSnippet?: string;
  level?: CEFRLevel;
}

type TranslateFn = (
  key: string,
  fallback?: string,
  params?: Record<string, string | number>
) => string;

interface SectionPromptItem {
  id: string;
  buildPrompt: (ctx: SectionPromptContext, t: TranslateFn) => string;
  buildStarters: (ctx: SectionPromptContext) => WritingStarterCard[];
  buildIdea: (ctx: SectionPromptContext) => string;
}

const SECTION_PROMPTS: Record<SourceType, SectionPromptItem[]> = {
  story: [
    {
      id: "story-plot-summary",
      buildPrompt: ({ storyTitle }, t) =>
        storyTitle
          ? t(
              "wr_p_story_plot_ref",
              '"{ref}" hikayesinin olay örgüsünü kendi cümlelerinle özetle.',
              { ref: storyTitle }
            )
          : t(
              "wr_p_story_plot_gen",
              "Seçili hikayenin olay örgüsünü giriş, gelişme ve sonuç sırasıyla özetle."
            ),
      buildStarters: ({ storyTitle, words, contextSnippet }) => {
        const ref = storyTitle ? `"${storyTitle}"` : "the story";
        return [
          {
            label: "1. OPENING SCENE",
            starter: words[0]
              ? `At the beginning of ${ref}, where "${words[0]}" comes into play, we see that `
              : `At the beginning of ${ref}, the opening situation shows that `,
            hint: contextSnippet ? `💡 ${contextSnippet}` : undefined,
          },
          {
            label: "2. TURNING POINT",
            starter: words[1]
              ? `As the plot unfolds and "${words[1]}" becomes central, the direction shifts because `
              : `As the plot unfolds in ${ref}, a key turning point occurs when `,
          },
          {
            label: "3. RESOLUTION",
            starter: words[2]
              ? `By the end of ${ref}, looking back at "${words[2]}", we understand that `
              : `By the end of ${ref}, the final outcome reveals that `,
          },
        ];
      },
      buildIdea: ({ storyTitle, words }) => {
        const ref = storyTitle ? `"${storyTitle}"` : "the story";
        return words[0] && words[1]
          ? `Summarize the beginning, turning point, and ending of ${ref} while weaving in "${words[0]}" and "${words[1]}".`
          : `Summarize what happened first, what changed in the middle, and how ${ref} ended in 3 clear sentences.`;
      },
    },
    {
      id: "story-character-critique",
      buildPrompt: ({ storyTitle }, t) =>
        storyTitle
          ? t(
              "wr_p_story_critique_ref",
              '"{ref}" hikayesindeki ana karakterin kararını eleştir ve kendi bakış açınla değerlendir.',
              { ref: storyTitle }
            )
          : t(
              "wr_p_story_critique_gen",
              "Hikayedeki ana karakterin verdiği kritik kararı eleştir ve farklı bir açıdan değerlendir."
            ),
      buildStarters: ({ storyTitle, words, contextSnippet }) => {
        const ref = storyTitle ? `"${storyTitle}"` : "the story";
        return [
          {
            label: "1. CHARACTER DECISION",
            starter: words[0]
              ? `Looking at how the main character handled "${words[0]}" in ${ref}, I think their decision was `
              : `Considering the main character's biggest choice in ${ref}, I think their decision was `,
            hint: contextSnippet ? `💡 ${contextSnippet}` : undefined,
          },
          {
            label: "2. CRITICAL REASONING",
            starter: words[1]
              ? `Even though "${words[1]}" influenced their actions, they could have reacted differently by `
              : `Even though they felt pressured at that moment, they could have acted more wisely by `,
          },
          {
            label: "3. PERSONAL VERDICT",
            starter: words[2]
              ? `If I faced a similar moment involving "${words[2]}", I would probably choose to `
              : `If I had been in their position during ${ref}, I would probably choose to `,
          },
        ];
      },
      buildIdea: ({ storyTitle, words }) => {
        const ref = storyTitle ? `"${storyTitle}"` : "the story";
        return words[0]
          ? `Agree or disagree with the main character's choice in ${ref}, using "${words[0]}" to explain your reasoning.`
          : `Explain one strength and one flaw in the main character's decision in ${ref}.`;
      },
    },
    {
      id: "story-alt-ending",
      buildPrompt: ({ storyTitle }, t) =>
        storyTitle
          ? t(
              "wr_p_story_alt_ref",
              '"{ref}" hikayesine sürpriz veya farklı bir atmosfer taşıyan alternatif bir son yaz.',
              { ref: storyTitle }
            )
          : t(
              "wr_p_story_alt_gen",
              "Okuduğun hikayeye sürpriz veya daha umutlu alternatif bir son kurgula."
            ),
      buildStarters: ({ storyTitle, words, contextSnippet }) => {
        const ref = storyTitle ? `"${storyTitle}"` : "the story";
        return [
          {
            label: "1. NEW TWIST",
            starter: words[0]
              ? `Instead of the original ending in ${ref}, imagine what would happen if "${words[0]}" suddenly led to `
              : `Instead of the original ending in ${ref}, imagine if the final scene suddenly turned into `,
            hint: contextSnippet ? `💡 ${contextSnippet}` : undefined,
          },
          {
            label: "2. CHARACTER REACTION",
            starter: words[1]
              ? `Right after that unexpected shift around "${words[1]}", the characters decided to `
              : `Right after that unexpected change, the main characters decided to `,
          },
          {
            label: "3. CLOSING IMAGE",
            starter: words[2]
              ? `In this alternative ending, "${words[2]}" finally leaves the reader with the feeling that `
              : `In this new closing scene, the story leaves the reader with the feeling that `,
          },
        ];
      },
      buildIdea: ({ storyTitle, words }) => {
        const ref = storyTitle ? `"${storyTitle}"` : "the story";
        return words[0]
          ? `Rewrite the final moments of ${ref} with a fresh twist that brings "${words[0]}" into the spotlight.`
          : `Change one key choice near the end of ${ref} and show how the outcome transforms.`;
      },
    },
    {
      id: "story-real-life-link",
      buildPrompt: ({ storyTitle }, t) =>
        storyTitle
          ? t(
              "wr_p_story_real_ref",
              '"{ref}" hikayesindeki ana mesajı günlük yaşamından gerçek bir durumla ilişkilendir.',
              { ref: storyTitle }
            )
          : t(
              "wr_p_story_real_gen",
              "Hikayedeki ana mesajı gerçek hayatından veya günümüz dünyasından bir örnekle ilişkilendir."
            ),
      buildStarters: ({ storyTitle, words, contextSnippet }) => {
        const ref = storyTitle ? `"${storyTitle}"` : "this story";
        return [
          {
            label: "1. CORE MESSAGE",
            starter: words[0]
              ? `The central lesson connected to "${words[0]}" in ${ref} reminds me of how people today `
              : `The central message of ${ref} reminds me closely of how people in real life `,
            hint: contextSnippet ? `💡 ${contextSnippet}` : undefined,
          },
          {
            label: "2. REAL-LIFE PARALLEL",
            starter: words[1]
              ? `In everyday life, a very similar situation involving "${words[1]}" appears when `
              : `In everyday life, we notice a very similar pattern whenever `,
          },
          {
            label: "3. PRACTICAL TAKEAWAY",
            starter: words[2]
              ? `Reflecting on "${words[2]}" makes it clear that in our own lives we should `
              : `Reflecting on this message makes it clear that in our own lives we should `,
          },
        ];
      },
      buildIdea: ({ storyTitle, words }) => {
        const ref = storyTitle ? `"${storyTitle}"` : "the story";
        return words[0]
          ? `Connect the theme of ${ref} to a real-world situation you have seen, using "${words[0]}" naturally.`
          : `Pick the main moral of ${ref} and give one real-life example that proves it true.`;
      },
    },
    {
      id: "story-memorable-scene",
      buildPrompt: ({ storyTitle }, t) =>
        storyTitle
          ? t(
              "wr_p_story_scene_ref",
              '"{ref}" hikayesindeki en çarpıcı sahneyi seç ve kendi cümlelerinle yeniden anlat.',
              { ref: storyTitle }
            )
          : t(
              "wr_p_story_scene_gen",
              "Hikayede seni en çok etkileyen veya atmosferi en güçlü sahneyi kendi cümlelerinle anlat."
            ),
      buildStarters: ({ storyTitle, words, contextSnippet }) => {
        const ref = storyTitle ? `"${storyTitle}"` : "the story";
        return [
          {
            label: "1. VIVID MOMENT",
            starter: words[0]
              ? `The most striking scene in ${ref} is when "${words[0]}" becomes impossible to ignore because `
              : `The most striking scene in ${ref} takes place at the moment when `,
            hint: contextSnippet ? `💡 ${contextSnippet}` : undefined,
          },
          {
            label: "2. SENSORY DETAIL",
            starter: words[1]
              ? `What makes that moment unforgettable is the tension around "${words[1]}", showing that `
              : `What makes that moment truly unforgettable is how clearly the scene shows `,
          },
          {
            label: "3. READER IMPACT",
            starter: words[2]
              ? `After seeing how "${words[2]}" shaped that scene, I came away thinking that `
              : `Looking back at that vivid scene, I came away thinking that `,
          },
        ];
      },
      buildIdea: ({ storyTitle, words }) => {
        const ref = storyTitle ? `"${storyTitle}"` : "the story";
        return words[0] && words[1]
          ? `Zoom in on one powerful scene from ${ref} and describe its mood with "${words[0]}" and "${words[1]}".`
          : `Describe the sights, feelings, and tension of the most memorable scene in ${ref}.`;
      },
    },
  ],
  speaking: [
    {
      id: "speaking-main-argument",
      buildPrompt: ({ topic }, t) =>
        topic
          ? t(
              "wr_p_spk_arg_ref",
              '"{ref}" sohbetinde savunduğun ana fikri düzenli ve akıcı bir paragrafa dök.',
              { ref: topic }
            )
          : t(
              "wr_p_spk_arg_gen",
              "Konuşma oturumunda savunduğun ana fikri düzenli ve ikna edici bir paragrafa dök."
            ),
      buildStarters: ({ topic, words }) => {
        const ref = topic ? `"${topic}"` : "our speaking topic";
        return [
          {
            label: "1. CLEAR STANCE",
            starter: words[0]
              ? `During our conversation about ${ref}, my main point regarding "${words[0]}" was that `
              : `During our conversation about ${ref}, my main argument was that `,
          },
          {
            label: "2. SUPPORTING REASON",
            starter: words[1]
              ? `To back up this view, especially when we consider "${words[1]}", I believe that `
              : `To support this point of view with a clear reason, I believe that `,
          },
          {
            label: "3. COHESIVE WRAP-UP",
            starter: words[2]
              ? `Bringing these points together, "${words[2]}" clearly explains why `
              : `Bringing these points together in one clear thought, it becomes obvious why `,
          },
        ];
      },
      buildIdea: ({ topic, words }) => {
        const ref = topic ? `"${topic}"` : "your speaking session";
        return words[0]
          ? `State your core opinion on ${ref} in your first sentence, then support it using "${words[0]}".`
          : `Turn the main point you defended during ${ref} into a structured 3-sentence paragraph.`;
      },
    },
    {
      id: "speaking-pros-cons",
      buildPrompt: ({ topic }, t) =>
        topic
          ? t(
              "wr_p_spk_pros_ref",
              '"{ref}" konusunun konuşmada geçen avantajlarını ve dezavantajlarını karşılaştır.',
              { ref: topic }
            )
          : t(
              "wr_p_spk_pros_gen",
              "Konuştuğunuz konunun güçlü yönlerini ve olası dezavantajlarını dengeli bir şekilde karşılaştır."
            ),
      buildStarters: ({ topic, words }) => {
        const ref = topic ? `"${topic}"` : "the discussion topic";
        return [
          {
            label: "1. ADVANTAGES",
            starter: words[0]
              ? `On the positive side of ${ref}, paying attention to "${words[0]}" brings real benefits such as `
              : `On the positive side of ${ref}, one clear advantage we discussed is that `,
          },
          {
            label: "2. DRAWBACKS",
            starter: words[1]
              ? `On the other hand, ignoring "${words[1]}" can easily lead to difficulties when `
              : `On the other hand, a serious drawback to keep in mind is that `,
          },
          {
            label: "3. BALANCED CONCLUSION",
            starter: words[2]
              ? `Weighing both sides, the smartest approach to "${words[2]}" is to balance `
              : `Weighing both sides carefully, the smartest approach is to balance `,
          },
        ];
      },
      buildIdea: ({ topic, words }) => {
        const ref = topic ? `"${topic}"` : "the topic";
        return words[0] && words[1]
          ? `Contrast one benefit ("${words[0]}") and one risk ("${words[1]}") from your chat on ${ref}.`
          : `Give one strong advantage, one drawback, and your balanced conclusion on ${ref}.`;
      },
    },
    {
      id: "speaking-personal-example",
      buildPrompt: ({ topic }, t) =>
        topic
          ? t(
              "wr_p_spk_ex_ref",
              'Mentorünle "{ref}" üzerine tartıştığın fikri kişisel bir örnekle destekle.',
              { ref: topic }
            )
          : t(
              "wr_p_spk_ex_gen",
              "Mentorünle tartıştığın konuya kendi yaşamından somut bir örnek ekle."
            ),
      buildStarters: ({ topic, words }) => {
        const ref = topic ? `"${topic}"` : "that topic";
        return [
          {
            label: "1. PERSONAL LINK",
            starter: words[0]
              ? `Talking about ${ref} and "${words[0]}" reminded me of a personal experience when `
              : `Talking with my mentor about ${ref} reminded me of a real moment when `,
          },
          {
            label: "2. REAL EXAMPLE",
            starter: words[1]
              ? `In that situation, dealing directly with "${words[1]}" showed me how `
              : `In that situation, seeing what happened firsthand taught me how `,
          },
          {
            label: "3. WHY IT MATTERS",
            starter: words[2]
              ? `That experience is exactly why "${words[2]}" feels so relevant whenever `
              : `That personal example shows why this idea matters so much whenever `,
          },
        ];
      },
      buildIdea: ({ topic, words }) => {
        const ref = topic ? `"${topic}"` : "the speaking topic";
        return words[0]
          ? `Share a short personal story that proves your point about ${ref}, naturally including "${words[0]}".`
          : `Add a real-life moment from your own experience to make your argument on ${ref} memorable.`;
      },
    },
    {
      id: "speaking-key-takeaway",
      buildPrompt: ({ topic }, t) =>
        topic
          ? t(
              "wr_p_spk_take_ref",
              '"{ref}" konuşması sırasında edindiğin en önemli çıkarımı kendi sözlerinle özetle.',
              { ref: topic }
            )
          : t(
              "wr_p_spk_take_gen",
              "Konuşma oturumunda fark ettiğin veya öğrendiğin en önemli çıkarımı özetle."
            ),
      buildStarters: ({ topic, words }) => {
        const ref = topic ? `"${topic}"` : "our session";
        return [
          {
            label: "1. MAIN TAKEAWAY",
            starter: words[0]
              ? `The most valuable takeaway from discussing ${ref} was seeing how "${words[0]}" shapes `
              : `The most valuable takeaway from discussing ${ref} was realizing that `,
          },
          {
            label: "2. SHIFT IN THINKING",
            starter: words[1]
              ? `Before exploring "${words[1]}" out loud, I had rarely noticed that `
              : `Before talking through that idea out loud, I had rarely noticed how `,
          },
          {
            label: "3. NEXT STEP",
            starter: words[2]
              ? `Going forward, keeping "${words[2]}" in mind will encourage me to `
              : `Going forward, I can put this insight into practice by `,
          },
        ];
      },
      buildIdea: ({ topic, words }) => {
        const ref = topic ? `"${topic}"` : "your conversation";
        return words[0]
          ? `Explain what changed in your perspective during ${ref} and highlight "${words[0]}".`
          : `Write down the single smartest insight you gained while speaking about ${ref}.`;
      },
    },
    {
      id: "speaking-future-outlook",
      buildPrompt: ({ topic }, t) =>
        topic
          ? t(
              "wr_p_spk_future_ref",
              '"{ref}" konusunda gelecekte nelerin değişebileceğini öngörülerinle yaz.',
              { ref: topic }
            )
          : t(
              "wr_p_spk_future_gen",
              "Konuştuğunuz konuda önümüzdeki yıllarda nelerin değişebileceğini tahmin ederek yaz."
            ),
      buildStarters: ({ topic, words }) => {
        const ref = topic ? `"${topic}"` : "this area";
        return [
          {
            label: "1. FUTURE PREDICTION",
            starter: words[0]
              ? `Looking ahead, our view of ${ref} and "${words[0]}" will probably transform as `
              : `Looking ahead over the coming years, ${ref} will probably transform as `,
          },
          {
            label: "2. DRIVING CHANGE",
            starter: words[1]
              ? `As new habits around "${words[1]}" spread, people are likely to `
              : `As new habits and tools spread in daily life, people are likely to `,
          },
          {
            label: "3. LONG-TERM OUTCOME",
            starter: words[2]
              ? `Ultimately, adapting wisely to "${words[2]}" could create a future where `
              : `Ultimately, adapting thoughtfully to these shifts could create a future where `,
          },
        ];
      },
      buildIdea: ({ topic, words, level }) => {
        const ref = topic ? `"${topic}"` : "the topic";
        return words[0]
          ? `Predict one realistic change about ${ref} in the next 5 years using "${words[0]}" at ${level || "B1"} level.`
          : `Imagine how ${ref} might look in five years and explain why.`;
      },
    },
  ],
  deck: [
    {
      id: "deck-daily-memory",
      buildPrompt: ({ deckTitle }, t) =>
        deckTitle
          ? t(
              "wr_p_deck_mem_ref",
              '"{ref}" destendeki hedef kelimeleri kullanarak günlük hayattan kısa bir anı yaz.',
              { ref: deckTitle }
            )
          : t(
              "wr_p_deck_mem_gen",
              "Seçili destedeki hedef kelimeleri kullanarak günlük hayattan kısa bir anı yaz."
            ),
      buildStarters: ({ words }) => [
        {
          label: "1. SETTING THE SCENE",
          starter: words[0]
            ? `Not long ago, an ordinary day became memorable when "${words[0]}" entered the picture because `
            : "Not long ago, an ordinary day turned into a memorable moment when ",
        },
        {
          label: "2. TURNING DETAIL",
          starter: words[1]
            ? `Right in the middle of that day, noticing "${words[1]}" made me realize that `
            : "Right in the middle of that moment, something small made me realize that ",
        },
        {
          label: "3. MEMORY REFLECTION",
          starter: words[2]
            ? `Whenever I think back on that memory, "${words[2]}" still reminds me to `
            : "Whenever I look back on that memory, it still reminds me to ",
        },
      ],
      buildIdea: ({ words }) =>
        words[0] && words[1]
          ? `Tell a brief true-to-life memory in 3 sentences that naturally connects "${words[0]}" and "${words[1]}".`
          : words[0]
          ? `Build a short everyday memory around the word "${words[0]}".`
          : "Select a deck above to pull real target words into a short everyday memory.",
    },
    {
      id: "deck-work-study-advice",
      buildPrompt: ({ deckTitle }, t) =>
        deckTitle
          ? t(
              "wr_p_deck_adv_ref",
              '"{ref}" kelimelerini iş veya eğitim hayatıyla ilgili bir öneri paragrafında birleştir.',
              { ref: deckTitle }
            )
          : t(
              "wr_p_deck_adv_gen",
              "Hedef kelimeleri iş veya eğitim hayatına yönelik pratik bir öneri paragrafında birleştir."
            ),
      buildStarters: ({ words }) => [
        {
          label: "1. PRACTICAL ADVICE",
          starter: words[0]
            ? `In work or study, paying consistent attention to "${words[0]}" makes a huge difference because `
            : "In work or study, one practical habit that improves performance is ",
        },
        {
          label: "2. ACTIONABLE STEP",
          starter: words[1]
            ? `For example, applying "${words[1]}" during a busy week helps teams and learners to `
            : "For example, organizing tasks early in the week helps learners and teams to ",
        },
        {
          label: "3. LONG-TERM PAYOFF",
          starter: words[2]
            ? `Over time, combining steady effort with "${words[2]}" leads to results such as `
            : "Over time, combining steady effort with clear priorities leads to results such as ",
        },
      ],
      buildIdea: ({ words }) =>
        words[0] && words[1]
          ? `Write a piece of advice for a colleague or classmate linking "${words[0]}" with "${words[1]}".`
          : words[0]
          ? `Give one practical study or career tip built around "${words[0]}".`
          : "Use your selected deck words to write one practical suggestion for work or study.",
    },
    {
      id: "deck-compare-situations",
      buildPrompt: ({ deckTitle }, t) =>
        deckTitle
          ? t(
              "wr_p_deck_cmp_ref",
              '"{ref}" kelimeleriyle iki farklı durumu karşılaştıran kısa bir değerlendirme yaz.',
              { ref: deckTitle }
            )
          : t(
              "wr_p_deck_cmp_gen",
              "Seçili kelimeleri kullanarak iki farklı durumu veya yaklaşımı karşılaştıran kısa bir değerlendirme yaz."
            ),
      buildStarters: ({ words }) => [
        {
          label: "1. FIRST SITUATION",
          starter: words[0]
            ? `When comparing two options, the first path involving "${words[0]}" works best when `
            : "When comparing two different situations, the first option works best when ",
        },
        {
          label: "2. CONTRASTING OPTION",
          starter: words[1]
            ? `By contrast, the alternative shaped by "${words[1]}" becomes more useful if `
            : "By contrast, the second approach becomes far more useful whenever ",
        },
        {
          label: "3. BALANCED VERDICT",
          starter: words[2]
            ? `All things considered, "${words[2]}" shows that the smarter choice depends on `
            : "All things considered, the wiser choice ultimately depends on ",
        },
      ],
      buildIdea: ({ words }) =>
        words[0] && words[1]
          ? `Compare two choices side by side using "${words[0]}" for option A and "${words[1]}" for option B.`
          : words[0]
          ? `Compare two everyday situations where "${words[0]}" plays a different role.`
          : "Compare two approaches cleanly using your deck vocabulary.",
    },
    {
      id: "deck-problem-solution",
      buildPrompt: ({ deckTitle }, t) =>
        deckTitle
          ? t(
              "wr_p_deck_prob_ref",
              '"{ref}" kelimelerini kullanarak bir problemi ve çözüm önerisini anlat.',
              { ref: deckTitle }
            )
          : t(
              "wr_p_deck_prob_gen",
              "Hedef kelimeleri kullanarak gerçek bir problemi ve uygulanabilir bir çözüm önerisini anlat."
            ),
      buildStarters: ({ words }) => [
        {
          label: "1. THE PROBLEM",
          starter: words[0]
            ? `A common challenge many people encounter involves "${words[0]}", which often causes `
            : "A common problem many people encounter in daily life is that ",
        },
        {
          label: "2. WHY IT HAPPENS",
          starter: words[1]
            ? `Part of why this issue persists is connected to "${words[1]}", especially when people forget to `
            : "Part of why this issue persists is that people often forget to ",
        },
        {
          label: "3. PRACTICAL SOLUTION",
          starter: words[2]
            ? `A realistic way to fix this begins with "${words[2]}", allowing everyone to `
            : "A realistic and lasting solution starts by choosing to ",
        },
      ],
      buildIdea: ({ words }) =>
        words[0] && words[1]
          ? `Describe a problem around "${words[0]}" and propose a practical fix involving "${words[1]}".`
          : words[0]
          ? `Explain an everyday problem and its solution while using "${words[0]}".`
          : "Outline a clear problem and a realistic solution using your deck words.",
    },
    {
      id: "deck-future-goals",
      buildPrompt: ({ deckTitle }, t) =>
        deckTitle
          ? t(
              "wr_p_deck_goal_ref",
              '"{ref}" kelimelerini kullanarak gelecek hedeflerini anlatan kısa bir paragraf kurgula.',
              { ref: deckTitle }
            )
          : t(
              "wr_p_deck_goal_gen",
              "Seçili kelimeleri kullanarak gelecek hedeflerini anlatan kısa bir paragraf kurgula."
            ),
      buildStarters: ({ words }) => [
        {
          label: "1. FUTURE AMBITION",
          starter: words[0]
            ? `Over the coming year, an important goal I want to connect with "${words[0]}" is to `
            : "Over the coming year, an important personal goal I want to achieve is to ",
        },
        {
          label: "2. STEP-BY-STEP PLAN",
          starter: words[1]
            ? `To make steady progress, I plan to focus on "${words[1]}" by taking small steps like `
            : "To make steady progress toward that goal, I plan to take daily steps like ",
        },
        {
          label: "3. FUTURE VISION",
          starter: words[2]
            ? `Reaching that milestone will make "${words[2]}" a natural part of how I `
            : "Reaching that milestone will give me the confidence to ",
        },
      ],
      buildIdea: ({ words, level }) =>
        words[0] && words[1]
          ? `Write about your upcoming goals at ${level || "B1"} level using "${words[0]}" and "${words[1]}".`
          : words[0]
          ? `Describe one future goal and how "${words[0]}" fits into your plan.`
          : "Write a short motivating paragraph about your goals using your deck words.",
    },
  ],
};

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
  const [hasMounted, setHasMounted] = useState<boolean>(false);
  // SSR ve ilk istemci render'ında birebir aynı değerle başla; gerçek seviye mount sonrası localStorage/profilden okunur
  const [activeLevel, setActiveLevel] = useState<CEFRLevel>("B1");

  useEffect(() => {
    setHasMounted(true);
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
  const [sourceContext, setSourceContext] = useState<string>("");
  const [targetWords, setTargetWords] = useState<TargetWordInfo[]>([]);
  const [selectedWordPopup, setSelectedWordPopup] = useState<TargetWordInfo | null>(null);
  const [meaningCache, setMeaningCache] = useState<Record<string, string>>({});
  const [isLoadingPopupMeaning, setIsLoadingPopupMeaning] = useState<boolean>(false);
  const [refreshIndexBySource, setRefreshIndexBySource] = useState<Record<SourceType, number>>({
    story: 0,
    speaking: 0,
    deck: 0,
  });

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
    const cacheScope = user?.id || userProfile?.id || "guest";
    const decksCacheKey = `vocaship_cache_${cacheScope}_decks`;
    if (typeof window !== "undefined") {
      try {
        const cached = localStorage.getItem(decksCacheKey);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setDecks(parsed);
            setSelectedDeckId((prev) =>
              prev && parsed.some((d: any) => d.id === prev) ? prev : parsed[0].id
            );
          }
        }
      } catch {}
    }

    const authToken = token || getAuthToken();
    try {
      let list: any[] = [];
      if (authToken) {
        const res = await fetch(`${API_BASE}/api/v1/decks`, {
          headers: { Authorization: `Bearer ${authToken}` },
          cache: "no-store",
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) list = data;
        }
      }
      if (list.length === 0) {
        list = await fetchDecksList().catch(() => []);
      }

      const realDecks = (Array.isArray(list) ? list : []).filter(
        (d: any) => d?.id && !String(d.id).startsWith("preset_") && !String(d.id).startsWith("guest_")
      );
      if (realDecks.length > 0) {
        setDecks(realDecks);
        try {
          localStorage.setItem(decksCacheKey, JSON.stringify(realDecks));
        } catch {}
        setSelectedDeckId((prev) =>
          prev && realDecks.some((d: any) => d.id === prev) ? prev : realDecks[0].id
        );
      }
      return realDecks;
    } catch {
      return [];
    }
  }, [token, user?.id, userProfile?.id]);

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
          turkish_meaning: typeof v === "string" ? "" : v.turkish_meaning || "",
          definition_en: typeof v === "string" ? "" : v.definition_en || v.definition || "",
          meanings: typeof v === "string" ? undefined : v.meanings,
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

    // 3. localStorage içindeki quizwise_progress_* (yalnızca mount sonrası okuyarak SSR hydration uyumunu koru)
    if (hasMounted && typeof window !== "undefined") {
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
  }, [userStories, t, hasMounted]);

  const handleSelectStory = useCallback(
    (storyId: string) => {
      setSelectedStoryId(storyId);
      setSelectedWordPopup(null);
      setIdeaSpark(null);
      if (!storyId) {
        setSourceTitle("");
        setSourceContext("");
        setSelectedStorySummary("");
        setSelectedStoryContent("");
        setTargetWords([]);
        return;
      }
      const found = storyOptions.find((s) => s.id === storyId);
      if (!found) return;
      setSourceTitle(found.title);
      setSourceContext(found.summary || found.content.slice(0, 450) || found.title);
      setSelectedStorySummary(found.summary);
      setSelectedStoryContent(found.content || found.summary || "");
      setTargetWords(found.targetWords.slice(0, 5));
    },
    [storyOptions]
  );

  const loadFromStory = useCallback(() => {
    setSourceType("story");
    setSelectedWordPopup(null);
    setIdeaSpark(null);
    if (selectedStoryId) {
      const existing = storyOptions.find((s) => s.id === selectedStoryId);
      if (existing) {
        setSourceTitle(existing.title);
        setSourceContext(existing.summary || existing.content.slice(0, 450) || existing.title);
        setSelectedStorySummary(existing.summary);
        setSelectedStoryContent(existing.content || existing.summary || "");
        setTargetWords(existing.targetWords.slice(0, 5));
        return;
      }
    }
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
          const fullVocab = Array.isArray(ctx.full_vocabulary) ? ctx.full_vocabulary : [];
          const list: TargetWordInfo[] = fullVocab.length > 0
            ? fullVocab.slice(0, 5).map((v: any) => ({
                word: v.word,
                meaning: v.turkish_meaning || v.meaning || "",
                turkish_meaning: v.turkish_meaning || "",
                definition_en: v.definition_en || v.definition || "",
                meanings: v.meanings,
                example: v.context_sentence || v.example || "",
              }))
            : (Array.isArray(ctx.target_vocabulary) ? ctx.target_vocabulary : []).slice(0, 5).map((w: any) => ({
                word: typeof w === "string" ? w : w.word,
                meaning: typeof w === "string" ? "" : w.turkish_meaning || w.meaning || "",
                turkish_meaning: typeof w === "string" ? "" : w.turkish_meaning || "",
                definition_en: typeof w === "string" ? "" : w.definition_en || w.definition || "",
                meanings: typeof w === "string" ? undefined : w.meanings,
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
    setTargetWords([]);
  }, [selectedStoryId, storyOptions, t]);

  const loadFromSpeaking = useCallback(() => {
    setSourceType("speaking");
    setSelectedWordPopup(null);
    setIdeaSpark(null);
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
          const list: TargetWordInfo[] = (Array.isArray(ctx.full_vocabulary) ? ctx.full_vocabulary : [])
            .slice(0, 5)
            .map((v: any) => ({
              word: v.word,
              meaning: v.turkish_meaning || v.meaning || "",
              turkish_meaning: v.turkish_meaning || "",
              definition_en: v.definition_en || v.definition || "",
              meanings: v.meanings,
              example: v.example_sentence || v.example || "",
            }));
          setTargetWords(list);
          return;
        }
      }
    } catch {}

    setSourceTitle("");
    setSourceContext("");
    setTargetWords([]);
  }, [t]);

  const loadDeckWords = useCallback(async (deckId: string) => {
    if (!deckId) return;
    try {
      const cards = await getActiveDeckCards(deckId);
      const mapped: TargetWordInfo[] = (cards || []).map((c: any) => ({
        word: c.word,
        meaning: c.meaning || "",
        turkish_meaning: c.turkish_meaning || (c.native_lang === "tr" ? c.meaning || "" : ""),
        definition_en: c.definition_en || c.definition || "",
        meanings: c.meanings && !Array.isArray(c.meanings) ? c.meanings : undefined,
        phonetic: c.phonetic || "",
      }));
      setDeckAllCards(mapped);
      setTargetWords(mapped.slice(0, 5));
    } catch {
      setTargetWords([]);
    }
  }, []);

  const resolvedPopupMeaning = useMemo(
    () => getLocalizedTargetMeaning(selectedWordPopup, language, meaningCache),
    [selectedWordPopup, language, meaningCache]
  );

  // Seçili hedef kelimenin anlamını aktif arayüz diline göre çözümle (TR sızıntısı yok)
  useEffect(() => {
    if (!selectedWordPopup?.word) {
      setIsLoadingPopupMeaning(false);
      return;
    }
    const activeLang = String(language || "tr").trim().toLowerCase();
    const cleanW = selectedWordPopup.word.trim();
    const cacheKey = `${cleanW.toLowerCase()}:${activeLang}`;

    const existing = getLocalizedTargetMeaning(selectedWordPopup, activeLang, meaningCache);
    if (existing) {
      setIsLoadingPopupMeaning(false);
      return;
    }

    let cancelled = false;
    setIsLoadingPopupMeaning(true);

    const fetchPopupMeaning = async () => {
      let resolved = "";
      const enrichUrl = `${API_BASE.replace(/\/+$/, "")}/api/v1/ai/enrich`;
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (token) headers["Authorization"] = `Bearer ${token}`;

      const tryFreeDictionaryEn = async (): Promise<string> => {
        try {
          const dictRes = await fetch(
            `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(cleanW.toLowerCase())}`
          );
          if (!dictRes.ok) return "";
          const arr = await dictRes.json().catch(() => []);
          const exact = Array.isArray(arr)
            ? arr.find(
                (e: any) =>
                  String(e?.word || "").trim().toLowerCase() === cleanW.toLowerCase()
              )
            : null;
          if (!exact) return "";
          const def = exact.meanings?.[0]?.definitions?.[0]?.definition || "";
          if (typeof def === "string" && def.trim()) return def.trim();
          const syn = exact.meanings?.[0]?.synonyms?.[0] || "";
          return typeof syn === "string" ? syn.trim() : "";
        } catch {
          return "";
        }
      };

      const tryBackendEnrich = async (): Promise<string> => {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 7000);
          try {
            const res = await fetch(enrichUrl, {
              method: "POST",
              headers,
              signal: controller.signal,
              body: JSON.stringify({
                word: cleanW,
                target_lang: "en",
                native_lang: activeLang,
              }),
            });
            if (!res.ok) return "";
            const json = await res.json().catch(() => ({}));
            const returnedWord = String(json?.word || "").trim().toLowerCase();
            if (returnedWord && returnedWord !== cleanW.toLowerCase()) return "";
            const firstMeaning = Array.isArray(json?.meanings) ? json.meanings[0] : null;
            const candidate =
              activeLang === "en"
                ? firstMeaning?.definition || json?.definition || json?.translation || json?.meaning || ""
                : json?.translation ||
                  json?.meaning ||
                  (typeof firstMeaning === "string"
                    ? firstMeaning
                    : firstMeaning?.translation || "") ||
                  "";
            const str = String(candidate || "").trim();
            return isValidWritingMeaning(str, cleanW, activeLang) ? str : "";
          } finally {
            clearTimeout(timer);
          }
        } catch {
          return "";
        }
      };

      const tryMyMemory = async (): Promise<string> => {
        try {
          const mmRes = await fetch(
            `https://api.mymemory.translated.net/get?q=${encodeURIComponent(cleanW)}&langpair=en|${encodeURIComponent(activeLang)}`
          );
          if (!mmRes.ok) return "";
          const mmJson = await mmRes.json().catch(() => ({}));
          const str = String(mmJson?.responseData?.translatedText || "").trim();
          return isValidWritingMeaning(str, cleanW, activeLang) ? str : "";
        } catch {
          return "";
        }
      };

      if (activeLang === "en") {
        resolved = await tryFreeDictionaryEn();
        if (!resolved) resolved = await tryBackendEnrich();
      } else {
        resolved = await tryBackendEnrich();
        if (!resolved) resolved = await tryMyMemory();
      }

      if (!cancelled) {
        if (resolved) {
          setMeaningCache((prev) => ({ ...prev, [cacheKey]: resolved }));
        }
        setIsLoadingPopupMeaning(false);
      }
    };

    void fetchPopupMeaning();
    return () => {
      cancelled = true;
    };
  }, [selectedWordPopup, language, meaningCache, token]);

  const loadFromDeck = useCallback(async () => {
    setSourceType("deck");
    setSelectedWordPopup(null);
    setIdeaSpark(null);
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
        setSourceTitle("");
        setSourceContext("");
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

  const activeRefreshIndex = refreshIndexBySource[sourceType] ?? 0;
  const activePromptPool = SECTION_PROMPTS[sourceType];
  const activePromptItem = activePromptPool[activeRefreshIndex % activePromptPool.length];

  const prioritizedWords = useMemo(() => {
    const unused = targetWords.filter((w) => !matchedWordsSet.has(w.word.toLowerCase()));
    const pool = unused.length > 0 ? unused : targetWords;
    if (pool.length <= 1) return pool.map((w) => w.word);
    const offset = activeRefreshIndex % pool.length;
    return [...pool.slice(offset), ...pool.slice(0, offset)].map((w) => w.word);
  }, [targetWords, matchedWordsSet, activeRefreshIndex]);

  const promptContext = useMemo<SectionPromptContext>(() => {
    const rawContent = (selectedStoryContent || sourceContext || "").replace(/\s+/g, " ").trim();
    const storySentences =
      sourceType === "story" && rawContent ? rawContent.match(/[^.!?]+[.!?]+/g) || [] : [];
    const contextSnippet =
      storySentences[activeRefreshIndex % Math.max(1, storySentences.length)]?.trim() || "";

    return {
      storyTitle: sourceType === "story" ? sourceTitle.trim() : "",
      topic: sourceType === "speaking" ? sourceTitle.trim() : "",
      words: prioritizedWords,
      deckTitle: sourceType === "deck" ? sourceTitle.trim() : "",
      contextSnippet,
      level: activeLevel,
    };
  }, [
    sourceType,
    sourceTitle,
    selectedStoryContent,
    sourceContext,
    prioritizedWords,
    activeRefreshIndex,
    activeLevel,
  ]);

  const taskPrompt = useMemo(
    () => activePromptItem.buildPrompt(promptContext, t),
    [activePromptItem, promptContext, t, language]
  );

  const sentenceStarters = useMemo(
    () => activePromptItem.buildStarters(promptContext),
    [activePromptItem, promptContext]
  );

  const handleRefreshSection = useCallback(() => {
    setSelectedWordPopup(null);
    let nextWordsList = targetWords;
    if (sourceType === "deck" && deckAllCards.length > 5) {
      nextWordsList = [...deckAllCards].sort(() => Math.random() - 0.5).slice(0, 5);
      setTargetWords(nextWordsList);
    } else if (targetWords.length > 1) {
      nextWordsList = [...targetWords.slice(1), targetWords[0]];
      setTargetWords(nextWordsList);
    }

    const pool = SECTION_PROMPTS[sourceType];
    const nextIndex = ((refreshIndexBySource[sourceType] ?? 0) + 1) % pool.length;
    setRefreshIndexBySource((prev) => ({
      ...prev,
      [sourceType]: nextIndex,
    }));

    const nextPromptItem = pool[nextIndex];
    const unused = nextWordsList.filter((w) => !matchedWordsSet.has(w.word.toLowerCase()));
    const wordPool = unused.length > 0 ? unused : nextWordsList;
    const ideaText = nextPromptItem.buildIdea({
      storyTitle: sourceType === "story" ? sourceTitle.trim() : "",
      topic: sourceType === "speaking" ? sourceTitle.trim() : "",
      words: wordPool.map((w) => w.word),
      deckTitle: sourceType === "deck" ? sourceTitle.trim() : "",
      level: activeLevel,
    });
    setIdeaSpark(ideaText);
  }, [
    sourceType,
    targetWords,
    deckAllCards,
    refreshIndexBySource,
    matchedWordsSet,
    sourceTitle,
    activeLevel,
  ]);

  const handleNeedIdeas = useCallback(() => {
    if (!showStarters) {
      setShowStarters(true);
      setIdeaSpark(activePromptItem.buildIdea(promptContext));
      return;
    }
    handleRefreshSection();
  }, [showStarters, activePromptItem, promptContext, handleRefreshSection]);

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
      const authToken = token || getAuthToken();
      const analyzeHeaders: Record<string, string> = { "Content-Type": "application/json" };
      if (authToken) analyzeHeaders["Authorization"] = `Bearer ${authToken}`;

      const extractErrorMessage = (payload: any, fallback: string): string => {
        if (!payload) return fallback;
        if (typeof payload === "string") return payload;
        if (typeof payload.message === "string") return payload.message;
        if (typeof payload.error === "string") return payload.error;
        if (typeof payload.detail === "string") return payload.detail;
        if (Array.isArray(payload.detail)) {
          return payload.detail
            .map((d: any) => d?.msg || (typeof d === "string" ? d : JSON.stringify(d)))
            .join(" • ");
        }
        if (payload.detail && typeof payload.detail === "object") {
          return (
            payload.detail.message ||
            payload.detail.error ||
            JSON.stringify(payload.detail)
          );
        }
        try {
          return JSON.stringify(payload);
        } catch {
          return fallback;
        }
      };

      const res = await fetch(`${API_BASE}/api/v1/writing/analyze`, {
        method: "POST",
        headers: analyzeHeaders,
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
        const errPayload = await res.json().catch(() => null);
        const fallbackMsg = t("wr_err_analyze_failed", "Metin analiz edilirken bir hata oluştu.");
        const errText = extractErrorMessage(errPayload, fallbackMsg);
        const isAuthErr =
          res.status === 401 ||
          errPayload?.error === "AUTH_REQUIRED" ||
          errPayload?.detail === "AUTH_REQUIRED" ||
          (typeof errPayload?.detail === "object" && errPayload?.detail?.error === "AUTH_REQUIRED");
        if (isAuthErr) {
          openRegistrationGate(
            t("read_auth_required_add_card", "Devam etmek için lütfen giriş yapın.")
          );
        }
        throw new Error(errText);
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

  const isSideBySide = splitMode === "side_by_side";

  return (
    <main
      className={`flex-1 w-full max-w-7xl mx-auto px-4 py-3 flex flex-col gap-3 bg-[#0B0F19] text-slate-100 ${
        isSideBySide
          ? "lg:h-[calc(100dvh-76px)] lg:max-h-[calc(100dvh-76px)] lg:overflow-hidden"
          : "pb-10"
      }`}
    >
      {/* 1. ÜST KONTROL ŞERİDİ (KOMPAKT TEK SATIR) */}
      <header
        data-theme-preserve="dark"
        className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 rounded-2xl bg-slate-900 border border-slate-800 shadow-lg text-white shrink-0"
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
            className={`px-2.5 py-1 rounded-lg flex items-center gap-1.5 transition cursor-pointer ${
              isSideBySide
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
            className={`px-2.5 py-1 rounded-lg flex items-center gap-1.5 transition cursor-pointer ${
              !isSideBySide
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
        className={
          isSideBySide
            ? "flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 gap-4"
            : "grid grid-cols-1 gap-4 items-start"
        }
      >
        {/* SOL / ÜST PANEL: YAZIM MASASI */}
        <section
          className={`min-w-0 rounded-2xl sm:rounded-3xl bg-slate-900/90 border border-slate-800 p-4 shadow-xl flex flex-col gap-2.5 ${
            isSideBySide ? "lg:h-full lg:min-h-0 lg:overflow-hidden" : ""
          }`}
        >
          {/* Hikaye Seçici & Referans Kartı (Yalnızca Hikayeden aktifken) */}
          {sourceType === "story" && (
            <div className="space-y-1.5 min-w-0 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-semibold text-slate-400 shrink-0">{t("wr_select_story", "Hikaye Seç:")}</span>
                <select
                  value={selectedStoryId}
                  onChange={(e) => handleSelectStory(e.target.value)}
                  className="flex-1 w-full max-w-full min-w-0 truncate bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500"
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
                <div className="px-3 py-2 rounded-xl bg-indigo-100/70 dark:bg-indigo-950/30 border border-indigo-300 dark:border-indigo-500/30 space-y-0.5">
                  <div className="text-xs font-bold text-indigo-900 dark:text-indigo-300 truncate">
                    📖 {sourceTitle}
                  </div>
                  <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-snug line-clamp-2">
                    {selectedStorySummary}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Deste Seçici (Yalnızca Destemden aktifken) */}
          {sourceType === "deck" && decks.length > 0 && (
            <div className="flex items-center gap-2 min-w-0 shrink-0">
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
                className="flex-1 w-full max-w-full min-w-0 truncate bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500"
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
          <div className="p-2.5 rounded-2xl bg-slate-950/70 border border-slate-800/80 space-y-2 shrink-0">
            <div className="flex items-start justify-between gap-2.5 px-3 py-2 rounded-xl bg-indigo-100/90 dark:bg-indigo-950/60 text-indigo-950 dark:text-indigo-100 border border-indigo-300 dark:border-indigo-500/40 font-semibold">
              <p className="text-xs leading-snug">
                {taskPrompt}
              </p>
              <button
                type="button"
                onClick={handleRefreshSection}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-900 dark:text-amber-200 border border-amber-500/40 font-bold text-[11px] transition cursor-pointer shrink-0 active:scale-95"
                title={t("wr_refresh_section_tip", "Soruyu ve cümle başlatıcıları yenile")}
              >
                <RefreshCw className="w-3 h-3" />
                <span>{t("wr_btn_refresh", "Yenile")}</span>
              </button>
            </div>

            {targetWords.length === 0 ? (
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-snug">
                {t("wr_no_target_words", "Hedef kelimelerle çalışmak için yukarıdan bir Hikaye, Konuşma veya Deste seçin (veya doğrudan serbest yazın).")}
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5 relative">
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
                      className={`px-2.5 py-0.5 rounded-full text-xs font-bold border transition cursor-pointer flex items-center gap-1 ${
                        isUsed
                          ? "bg-emerald-100 border-emerald-500 text-emerald-950 dark:bg-emerald-500/20 dark:border-emerald-400 dark:text-emerald-200 shadow-sm shadow-emerald-500/20"
                          : "bg-slate-200 border-slate-400 text-slate-900 dark:bg-slate-800 dark:border-slate-600 dark:text-slate-100 hover:border-indigo-500"
                      }`}
                    >
                      {isUsed && <Check className="w-3 h-3 text-emerald-700 dark:text-emerald-300" />}
                      <span>{item.word}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {selectedWordPopup && (
              <div className="px-2.5 py-1.5 rounded-xl bg-slate-100 border border-indigo-300 dark:bg-slate-900 dark:border-indigo-500/40 text-xs space-y-0.5 animate-in fade-in duration-150">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-indigo-800 dark:text-indigo-300 shrink-0">{selectedWordPopup.word}</span>
                  <span className="text-emerald-700 dark:text-emerald-400 font-semibold truncate inline-flex items-center gap-1 min-w-0">
                    {isLoadingPopupMeaning && !resolvedPopupMeaning ? (
                      <>
                        <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                        <span>...</span>
                      </>
                    ) : (
                      <span className="truncate">
                        {resolvedPopupMeaning || t("wr_meaning_hint_fallback", "Anlam için yazmaya devam edin")}
                      </span>
                    )}
                  </span>
                </div>
                {selectedWordPopup.example && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 italic line-clamp-1">
                    &ldquo;{selectedWordPopup.example}&rdquo;
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Esnek Yazım Editörü */}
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
            className={`w-full rounded-2xl bg-slate-950 border border-slate-800 focus:border-indigo-500 p-3.5 text-sm sm:text-base leading-relaxed text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 ${
              isSideBySide
                ? "flex-1 min-h-[110px] resize-none"
                : "min-h-[200px] resize-y"
            }`}
          />

          {/* Fısıltı Koçu Kalıpları */}
          {showStarters && (
            <div
              className={`p-2.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-2 animate-in fade-in duration-150 shrink-0 ${
                isSideBySide ? "lg:max-h-36 lg:overflow-y-auto" : ""
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-amber-900 dark:text-amber-300">
                  {t("wr_starters_hdr", "💡 Sentence Starters (Click to insert into editor):")}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleRefreshSection}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-900 dark:text-amber-200 border border-amber-500/40 font-bold text-[11px] transition cursor-pointer active:scale-95"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{t("wr_btn_refresh", "Yenile")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowStarters(false)}
                    aria-label={t("close", "Kapat")}
                    className="px-2 py-0.5 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-amber-500/15 dark:hover:bg-slate-800/70 text-[11px] font-bold transition cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {ideaSpark && (
                <div className="px-2.5 py-1.5 rounded-xl bg-indigo-100/90 dark:bg-indigo-500/15 border border-indigo-300 dark:border-indigo-400/30 text-xs font-medium text-indigo-950 dark:text-indigo-100 leading-snug">
                  ✨ {ideaSpark}
                </div>
              )}

              <div className="space-y-1.5">
                {sentenceStarters.map((item, idx) => (
                  <button
                    key={`${sourceType}-${activeRefreshIndex}-${idx}`}
                    type="button"
                    onClick={() => handleAppendStarter(item.starter)}
                    className="w-full text-left px-2.5 py-2 rounded-xl bg-white/90 dark:bg-slate-950/80 hover:bg-amber-50 dark:hover:bg-slate-900 border border-amber-300/70 dark:border-slate-800 space-y-0.5 transition cursor-pointer"
                  >
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300/90 block">
                      {item.label}
                    </span>
                    <span className="text-xs font-medium text-slate-900 dark:text-slate-100 block">{item.starter}</span>
                    {item.hint && (
                      <span className="text-[11px] text-slate-600 dark:text-slate-400 italic block line-clamp-1">
                        {item.hint}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          {analyzeError && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 font-medium shrink-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{analyzeError}</span>
            </div>
          )}

          {/* Alt Aksiyon Barı (Kartın Altında Her Zaman Görünür) */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-800/70 shrink-0">
            <button
              type="button"
              onClick={handleNeedIdeas}
              className="px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-900 dark:text-amber-300 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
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
                className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs sm:text-sm font-bold flex items-center gap-2 shadow-lg shadow-indigo-600/30 transition active:scale-95 cursor-pointer"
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
        <section
          className={`min-w-0 rounded-2xl sm:rounded-3xl bg-slate-900/90 border border-slate-800 p-4 shadow-xl flex flex-col gap-2.5 ${
            isSideBySide ? "lg:h-full lg:min-h-0 lg:overflow-hidden" : ""
          }`}
        >
          {!analysisResult ? (
            <div className="flex-1 min-h-[240px] flex flex-col items-center justify-center text-center p-6 space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
                <Sparkles className="w-6 h-6" />
              </div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">{t("wr_report_title", "Yazım Analizi & Karne")}</h2>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 max-w-md leading-relaxed">
                {t("wr_report_empty_prefix", "Metnini tamamlayıp")}{" "}
                <strong className="text-indigo-700 dark:text-indigo-300">{t("wr_btn_analyze", "Analiz Et")}</strong>{" "}
                {t(
                  "wr_report_empty_suffix",
                  "butonuna bastığında yazım, gramer ve {level} akıcılık karnen burada açılacak.",
                  { level: hasMounted ? activeLevel : "B1" }
                )}
              </p>
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex flex-col gap-2.5 animate-in fade-in duration-200">
              {/* 1. CEFR Seviye Rozeti & Doğru Kullanılan Hedef Kelimeler (Üstte Sabit) */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800 shrink-0">
                <div className="flex items-center gap-2">
                  <span className="px-3 py-1 rounded-full bg-indigo-100 dark:bg-indigo-500/20 border border-indigo-300 dark:border-indigo-500/40 text-indigo-800 dark:text-indigo-300 text-xs font-black">
                    {t("wr_level_badge", "Yazının Seviyesi: {level}", { level: analysisResult.cefr_level })}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(analysisResult.used_target_words || []).map((w) => (
                    <span
                      key={w}
                      className="px-2 py-0.5 rounded-full bg-emerald-100 border border-emerald-500 text-emerald-950 dark:bg-emerald-500/20 dark:border-emerald-400 dark:text-emerald-200 text-[11px] font-bold"
                    >
                      ✓ {w}
                    </span>
                  ))}
                </div>
              </div>

              {/* Kaydırılabilir Kompakt Geri Bildirim Gövdesi */}
              <div
                className={`space-y-2.5 ${
                  isSideBySide ? "flex-1 min-h-0 overflow-y-auto pr-1" : ""
                }`}
              >
                {/* 2. Yazım & Gramer Düzeltmeleri (Diff View) */}
                <div className="space-y-1.5">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                    {t("wr_corrections_hdr", "Yazım & Gramer Düzeltmeleri")}
                  </h3>
                  {analysisResult.corrections.length === 0 ? (
                    <div className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-300 dark:border-emerald-500/30 text-xs text-emerald-800 dark:text-emerald-300 font-semibold">
                      {t("wr_no_errors", "Harika! Kritik bir yazım veya gramer hatası bulunmadı.")}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {analysisResult.corrections.map((corr, idx) => (
                        <div
                          key={idx}
                          className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-1"
                        >
                          <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                            <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300 line-through">
                              {corr.original}
                            </span>
                            <span className="text-slate-500">→</span>
                            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                              {corr.corrected}
                            </span>
                          </div>
                          <p className="text-xs text-slate-700 dark:text-slate-300 leading-snug">{corr.explanation}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 3. Altın Versiyon (Dinamik Seviye Doğal Akış) & Önerilen Kelimeler */}
                <div className="px-3 py-2.5 rounded-xl bg-gradient-to-br from-indigo-50 via-white to-emerald-50 dark:from-indigo-950/50 dark:via-slate-950/80 dark:to-emerald-950/30 border border-indigo-200 dark:border-indigo-500/35 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-amber-800 dark:text-amber-300">
                      ✨ {t("wr_gold_version", "Altın Versiyon (Hedef: {level})", { level: activeLevel })}
                    </span>
                    <button
                      type="button"
                      onClick={() => speakPreview(analysisResult.c1_natural_version)}
                      className="px-2.5 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200 flex items-center gap-1 cursor-pointer"
                    >
                      <Volume2 className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                      <span>{t("wr_listen", "Dinle")}</span>
                    </button>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-900 dark:text-slate-100 leading-relaxed">
                    {analysisResult.c1_natural_version}
                  </p>

                  {analysisResult.suggested_words.length > 0 && (
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800/80 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                          {t("wr_suggested_words_hdr", "Desteye Eklenebilecek Yeni Kelimeler:")}
                        </span>
                        {decks.length > 0 ? (
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] text-slate-600 dark:text-slate-400">{t("wr_target_deck_lbl", "Hedef Deste:")}</span>
                            <select
                              value={selectedDeckId}
                              onChange={(e) => setSelectedDeckId(e.target.value)}
                              className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-0.5 text-[11px] text-white focus:outline-none focus:border-indigo-500"
                            >
                              {decks.map((d) => (
                                <option key={d.id} value={d.id}>
                                  {d.title}
                                </option>
                              ))}
                            </select>
                          </div>
                        ) : (
                          <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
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
                              className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 text-xs"
                            >
                              <div className="min-w-0">
                                <span className="font-bold text-slate-900 dark:text-white">{sw.word}</span>
                                {sw.phonetic && (
                                  <span className="ml-1.5 text-[10px] font-mono text-indigo-700 dark:text-indigo-300">
                                    {sw.phonetic}
                                  </span>
                                )}
                                <span className="ml-2 text-emerald-700 dark:text-emerald-300">— {sw.meaning}</span>
                              </div>
                              <button
                                type="button"
                                disabled={isSaved || savingWordKey === sw.word || decks.length === 0}
                                onClick={() => handleSaveSuggestedWord(sw)}
                                className={`px-2.5 py-1 rounded-lg font-bold text-[11px] shrink-0 flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                                  isSaved
                                    ? "bg-emerald-100 text-emerald-900 border border-emerald-400 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/40"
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
                    className="w-full py-2 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer"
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
            </div>
          )}
        </section>
      </div>

      {/* 3. AÇILIR/KAPANIR YAZIM ARŞİVİM ÇEKMECESİ */}
      <section className="rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 overflow-hidden shrink-0">
        <button
          type="button"
          onClick={() => setArchiveOpen((prev) => !prev)}
          className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-bold text-slate-900 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/50 transition cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Archive className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>🗂️ {t("wr_archive_title", "Yazım Arşivim ({count})", { count: archiveList.length })}</span>
          </span>
          {archiveOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {archiveOpen && (
          <div
            className={`p-3 pt-2 space-y-2 border-t border-slate-200 dark:border-slate-800/80 ${
              isSideBySide ? "lg:max-h-40 lg:overflow-y-auto" : ""
            }`}
          >
            {archiveList.length === 0 ? (
              <p className="text-xs text-slate-600 dark:text-slate-400 py-2 text-center">
                {t("wr_archive_empty", "Henüz kaydedilmiş bir yazım çalışmanız bulunmuyor.")}
              </p>
            ) : (
              archiveList.map((entry) => (
                <div
                  key={entry.id}
                  className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-indigo-700 dark:text-indigo-300">{entry.sourceTitle}</span>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-500/15 text-indigo-800 dark:text-indigo-300 font-mono font-bold">
                      {entry.cefrLevel}
                    </span>
                  </div>
                  <p className="text-xs text-slate-900 dark:text-slate-200 line-clamp-2">{entry.text}</p>
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-300/90 italic line-clamp-2">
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
        <div className="min-h-[calc(100vh-4rem)] bg-[#0B0F19] text-white p-4 sm:p-6 max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="h-[460px] rounded-3xl border border-slate-800 bg-slate-900/70 animate-pulse" />
          <div className="h-[460px] rounded-3xl border border-slate-800 bg-slate-900/70 animate-pulse" />
        </div>
      }
    >
      <WritingStudioContent />
    </Suspense>
  );
}
