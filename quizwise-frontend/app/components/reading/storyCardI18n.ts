type TranslateFn = (key: string, fallback?: string) => string;

const TOPIC_TO_KEY_MAP: Record<string, string> = {
  "günlük yaşam": "story_cat_daily",
  "daily life": "story_cat_daily",
  "macera & kültür": "story_cat_adventure",
  "adventure & culture": "story_cat_adventure",
  "felsefe & ileri düşünce": "story_cat_philosophy",
  "philosophy & ideas": "story_cat_philosophy",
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

export function localizeStoryLevelBadge(
  story: any,
  tierFallback: string,
  t: TranslateFn
): string {
  const raw = String(story?.cefr || story?.level || tierFallback || "").trim();
  if (!raw) return tierFallback;

  // Replace hardcoded Turkish proficiency suffixes with localized labels
  const cefrMatch = raw.match(/^(A1-A2|B1-B2|C1-C2|A1|A2|B1|B2|C1|C2)\s+(.+)$/i);
  if (cefrMatch) {
    const code = cefrMatch[1].toUpperCase();
    const rest = cefrMatch[2].trim().toLowerCase();
    if (rest.includes("başlangıç") || rest.includes("beginner")) {
      return `${code} ${t("level_beginner", "Başlangıç")}`;
    }
    if (rest.includes("orta") || rest.includes("intermediate")) {
      return `${code} ${t("level_intermediate", "Orta")}`;
    }
    if (rest.includes("ileri") || rest.includes("advanced")) {
      return `${code} ${t("level_advanced", "İleri")}`;
    }
  }

  const lower = raw.toLowerCase();
  if (lower === "başlangıç" || lower === "beginner") {
    return t("level_beginner", "Başlangıç");
  }
  if (lower === "orta" || lower === "intermediate") {
    return t("level_intermediate", "Orta");
  }
  if (lower === "ileri" || lower === "advanced") {
    return t("level_advanced", "İleri");
  }

  return raw;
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

export function localizeStoryCategoryLabel(
  story: any,
  isUserStory: boolean | undefined,
  t: TranslateFn,
  language?: string
): string {
  const rawTopic = String(story?.topic || "").trim();
  const lowerTopic = rawTopic.toLowerCase();

  // Exact topic match (e.g. "Günlük Yaşam", "Macera & Kültür", "Felsefe & İleri Düşünce")
  if (lowerTopic && TOPIC_TO_KEY_MAP[lowerTopic]) {
    const key = TOPIC_TO_KEY_MAP[lowerTopic];
    return t(key, rawTopic);
  }

  const rawCat = String(story?.category || "").trim().toLowerCase();
  if (rawCat && CATEGORY_TO_KEY_MAP[rawCat]) {
    // Non-Turkish UI: show localized category label instead of untranslated Turkish topic
    if (language && language !== "tr" && rawTopic && /[ğüşöçıİĞÜŞÖÇ]/.test(rawTopic)) {
      return t(CATEGORY_TO_KEY_MAP[rawCat], rawTopic);
    }
    if (!rawTopic) {
      return t(CATEGORY_TO_KEY_MAP[rawCat], rawCat);
    }
  }

  if (rawTopic) return rawTopic;
  if (story?.categoryName) return String(story.categoryName);
  return isUserStory
    ? t("custom_story_label", "Özel Hikaye")
    : t("general_story_label", "Genel Okuma");
}
