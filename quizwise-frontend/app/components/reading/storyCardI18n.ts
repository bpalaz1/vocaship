type TranslateFn = (key: string, fallback?: string) => string;

function normalizeTr(value: string): string {
  return String(value || "")
    .trim()
    .toLocaleLowerCase("tr-TR")
    .replace(/\u0307/g, "");
}

const TOPIC_TO_KEY_MAP: Record<string, string> = {
  "günlük yaşam": "story_cat_daily",
  "daily life": "story_cat_daily",
  "günlük yaşam & ulaşım": "story_cat_daily_transport",
  "kafe kültürü": "story_cat_cafe_culture",
  "macera & kültür": "story_cat_adventure",
  "adventure & culture": "story_cat_adventure",
  "macera & dostluk": "story_cat_adventure_friendship",
  "adventure & friendship": "story_cat_adventure_friendship",
  "mekanik ejderha & dostluk": "story_cat_mech_dragon_friendship",
  "felsefe & ileri düşünce": "story_cat_philosophy",
  "philosophy & ideas": "story_cat_philosophy",
  "kuantum felsefesi": "story_cat_quantum_philosophy",
  "zaman felsefesi": "story_cat_time_philosophy",
  "felsefe & yapay zekâ": "story_cat_ai_philosophy",
  "felsefe & yapay zeka": "story_cat_ai_philosophy",
  "siyaset felsefesi & yapay zekâ": "story_cat_political_ai_philosophy",
  "siyaset felsefesi & yapay zeka": "story_cat_political_ai_philosophy",
  "sanat & kültür": "story_cat_art_culture",
  "tarih & el yazmaları": "story_cat_history_manuscripts",
  "tarih & zanaat": "story_cat_history_craft",
  "spor & doğa": "story_cat_sports_nature",
  "meteoroloji & doğa": "story_cat_weather_nature",
  "bilişsel bilim & teknoloji": "story_cat_cognitive_science",
  "dilbilim & antropoloji": "story_cat_linguistics_anthro",
  "kids & masallar": "read_cat_kids",
  "mitoloji & efsaneler": "read_cat_mythology",
  "arkeoloji & bilim tarihi": "read_cat_archaeology",
  "doğa & biyoloji mucizeleri": "read_cat_nature",
  "kültür & sıradışı insanlar": "read_cat_human",
  "proje kontrol & planlama": "read_cat_project",
  "hukuk & sözleşmeler": "read_cat_legal",
  "tıp & sağlık bilimleri": "read_cat_medical",
  "kurumsal finans & ekonomi": "read_cat_finance",
};

const CATEGORY_TO_KEY_MAP: Record<string, string> = {
  adult_basic: "story_cat_daily",
  adult_intermediate: "story_cat_adventure",
  adult_advanced: "story_cat_philosophy",
  kids: "read_cat_kids",
  mythology: "read_cat_mythology",
  archaeology: "read_cat_archaeology",
  nature_miracles: "read_cat_nature",
  human_culture: "read_cat_human",
  project_controls: "read_cat_project",
  projectcontrols: "read_cat_project",
  legal_contracts: "read_cat_legal",
  legal: "read_cat_legal",
  medical_clinical: "read_cat_medical",
  medical: "read_cat_medical",
  finance_accounting: "read_cat_finance",
  corporate_finance: "read_cat_finance",
  finance: "read_cat_finance",
};

function resolveCefrBandKey(rawValue: string): "level_beginner" | "level_intermediate" | "level_advanced" | null {
  const upper = String(rawValue || "").trim().toUpperCase();
  const norm = normalizeTr(rawValue);

  if (
    upper === "A1" ||
    upper === "A2" ||
    upper === "A1-A2" ||
    upper.startsWith("A1 ") ||
    upper.startsWith("A2 ") ||
    upper.startsWith("A1-A2") ||
    norm.includes("başlangıç") ||
    norm.includes("baslangic") ||
    norm.includes("beginner") ||
    norm.includes("elementary")
  ) {
    return "level_beginner";
  }

  if (
    upper === "B1" ||
    upper === "B2" ||
    upper === "B1-B2" ||
    upper.startsWith("B1 ") ||
    upper.startsWith("B2 ") ||
    upper.startsWith("B1-B2") ||
    norm.includes("orta") ||
    norm.includes("intermediate")
  ) {
    return "level_intermediate";
  }

  if (
    upper === "C1" ||
    upper === "C2" ||
    upper === "C1-C2" ||
    upper.startsWith("C1 ") ||
    upper.startsWith("C2 ") ||
    upper.startsWith("C1-C2") ||
    norm.includes("ileri") ||
    norm.includes("advanced")
  ) {
    return "level_advanced";
  }

  return null;
}

export function localizeStoryLevelBadge(
  story: any,
  tierFallback: string,
  t: TranslateFn
): string {
  const raw = String(story?.cefr || story?.level || tierFallback || "").trim();
  if (!raw) return tierFallback;

  const codeMatch = raw.match(/^(A1-A2|B1-B2|C1-C2|A1|A2|B1|B2|C1|C2)\b/i);
  const bandKey = resolveCefrBandKey(raw);

  if (codeMatch && bandKey) {
    const code = codeMatch[1].toUpperCase();
    const fallbackLabel =
      bandKey === "level_beginner"
        ? "Başlangıç"
        : bandKey === "level_intermediate"
        ? "Orta"
        : "İleri";
    return `${code} ${t(bandKey, fallbackLabel)}`;
  }

  if (bandKey) {
    const fallbackLabel =
      bandKey === "level_beginner"
        ? "Başlangıç"
        : bandKey === "level_intermediate"
        ? "Orta"
        : "İleri";
    return t(bandKey, fallbackLabel);
  }

  return raw;
}

export function getCompactCefrBadge(
  story: { cefr?: string | null; level?: string | null } | null | undefined,
  fallback = "B1"
): string {
  const raw = String(story?.cefr || story?.level || "").trim().toUpperCase();
  if (!raw) return fallback;
  const codeMatch = raw.match(/^(A1-A2|B1-B2|C1-C2|A1|A2|B1|B2|C1|C2)\b/i);
  if (codeMatch) return codeMatch[1].toUpperCase();
  if (raw === "A") return "A1-A2";
  if (raw === "B") return "B1-B2";
  if (raw === "C") return "C1-C2";
  return raw.slice(0, 8);
}

export function localizeStoryReadTime(
  rawReadTime: string | undefined | null,
  tier: "A" | "B" | "C",
  t: TranslateFn
): string {
  const minUnit = t("unit_min_short", "dk");
  const fallbackNum = tier === "A" ? "2-3" : tier === "B" ? "4-5" : "5-6";
  if (!rawReadTime || typeof rawReadTime !== "string") {
    return `${fallbackNum} ${minUnit}`;
  }

  const trimmed = rawReadTime.trim();
  const numMatch = trimmed.match(/(\d+(?:\s*[-–]\s*\d+)?)/);
  if (numMatch) {
    const normalizedRange = numMatch[1].replace(/\s+/g, "");
    return `${normalizedRange} ${minUnit}`;
  }
  return trimmed;
}

export function getLocalizedCategoryLabel(
  catOrTopic: string | undefined | null,
  t: TranslateFn
): string {
  const raw = String(catOrTopic || "").trim();
  if (!raw) return "";
  const norm = normalizeTr(raw);
  if (TOPIC_TO_KEY_MAP[norm]) {
    return t(TOPIC_TO_KEY_MAP[norm], raw);
  }
  if (CATEGORY_TO_KEY_MAP[norm]) {
    return t(CATEGORY_TO_KEY_MAP[norm], raw);
  }
  return raw;
}

export function localizeStoryCategoryLabel(
  story: any,
  isUserStory: boolean | undefined,
  t: TranslateFn,
  language?: string
): string {
  const rawTopic = String(story?.topic || "").trim();
  const normTopic = normalizeTr(rawTopic);

  if (normTopic && TOPIC_TO_KEY_MAP[normTopic]) {
    return t(TOPIC_TO_KEY_MAP[normTopic], rawTopic);
  }

  const rawCat = normalizeTr(String(story?.category || ""));
  if (rawCat && CATEGORY_TO_KEY_MAP[rawCat]) {
    // Non-Turkish UI: NEVER leak raw Turkish topics (even ASCII-only ones like "Kritik Yol Gecikme Analizi");
    // always show the localized parent category label unless topic itself matched TOPIC_TO_KEY_MAP above.
    if (language && language !== "tr") {
      return t(CATEGORY_TO_KEY_MAP[rawCat], rawTopic);
    }
    if (!rawTopic) {
      return t(CATEGORY_TO_KEY_MAP[rawCat], rawCat);
    }
  }

  if (rawTopic) return rawTopic;
  if (story?.categoryName) {
    return getLocalizedCategoryLabel(String(story.categoryName), t);
  }
  return isUserStory
    ? t("custom_story_label", "Özel Hikaye")
    : t("general_story_label", "Genel Okuma");
}

const TURKISH_CHARS_RE = /[ğüşöçıİĞÜŞÖÇ]/;

export function getLocalizedWordPreviewMeaning(
  vocabItem: any,
  language?: string
): string {
  if (!vocabItem || typeof vocabItem !== "object") return "";
  const lang = String(language || "tr").trim().toLowerCase();

  if (lang === "tr") {
    return String(vocabItem.turkish_meaning || vocabItem.meaning || "").trim();
  }

  // Non-TR languages: prefer language-specific meaning or English definition; NEVER leak Turkish meaning
  const langSpecific =
    vocabItem.meanings && typeof vocabItem.meanings === "object"
      ? String(vocabItem.meanings[lang] || "").trim()
      : "";
  if (langSpecific && !TURKISH_CHARS_RE.test(langSpecific)) {
    return langSpecific;
  }

  const def = String(vocabItem.definition || "").trim();
  if (def && !TURKISH_CHARS_RE.test(def)) {
    return def;
  }

  return "";
}

export function localizeStorySummary(story: any, language?: string): string {
  const lang = String(language || "tr").trim().toLowerCase();
  const rawDesc = String(story?.desc || story?.summary || story?.description || "").trim();
  const rawContent = String(story?.content || "").trim();

  if (lang === "tr") {
    return rawDesc || (rawContent ? rawContent.slice(0, 110) + "..." : "");
  }

  // Non-TR UI: check localized summary maps first
  const localizedMapDesc =
    story?.descriptions && typeof story.descriptions === "object"
      ? String(story.descriptions[lang] || story.descriptions.en || "").trim()
      : "";
  if (localizedMapDesc && !TURKISH_CHARS_RE.test(localizedMapDesc)) {
    return localizedMapDesc;
  }

  const enDesc = String(story?.desc_en || story?.summary_en || "").trim();
  if (enDesc && !TURKISH_CHARS_RE.test(enDesc)) {
    return enDesc;
  }

  // If existing desc has no Turkish diacritics, use it directly
  if (rawDesc && !TURKISH_CHARS_RE.test(rawDesc)) {
    return rawDesc;
  }

  // Fallback to English opening excerpt of story.content so Turkish summaries never leak on non-TR UI
  if (rawContent) {
    const firstPara = rawContent.split(/\r?\n/)[0]?.trim() || rawContent;
    return firstPara.length > 125 ? firstPara.slice(0, 122).trimEnd() + "..." : firstPara;
  }

  return rawDesc;
}

