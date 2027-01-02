export type EventClubLanguageCode = "TR" | "EN" | "DE" | "ES" | "FR" | "IT" | "RU";

export interface EventClubLanguageOption {
  code: EventClubLanguageCode;
  flag: string;
  label: string;
}

export const EVENT_CLUB_LANGUAGES: EventClubLanguageOption[] = [
  { code: "TR", flag: "🇹🇷", label: "Türkçe" },
  { code: "EN", flag: "🇬🇧", label: "English" },
  { code: "DE", flag: "🇩🇪", label: "Deutsch" },
  { code: "ES", flag: "🇪🇸", label: "Español" },
  { code: "FR", flag: "🇫🇷", label: "Français" },
  { code: "IT", flag: "🇮🇹", label: "Italiano" },
  { code: "RU", flag: "🇷🇺", label: "Русский" },
];

export type EventAgeGroup = "all" | "kids" | "teens" | "adults";

export type EventTopicTag =
  | "general"
  | "gaming"
  | "stories"
  | "art"
  | "music"
  | "sports"
  | "movies"
  | "travel"
  | "cooking"
  | "nature"
  | "science"
  | "exam";

export interface EventAgeGroupOption {
  value: EventAgeGroup;
  emoji: string;
  shortBadge: string;
  labelKey: string;
  fallback: string;
}

export interface EventTopicTagOption {
  value: EventTopicTag;
  emoji: string;
  labelKey: string;
  fallback: string;
}

export const EVENT_AGE_GROUPS: EventAgeGroupOption[] = [
  { value: "all", emoji: "🌍", shortBadge: "", labelKey: "age_all", fallback: "Tüm Yaşlar" },
  { value: "kids", emoji: "🧒", shortBadge: "7–12", labelKey: "age_kids", fallback: "Çocuklar 7–12" },
  { value: "teens", emoji: "🎧", shortBadge: "13–17", labelKey: "age_teens", fallback: "Gençler 13–17" },
  { value: "adults", emoji: "🧑", shortBadge: "18+", labelKey: "age_adults", fallback: "Yetişkinler 18+" },
];

export const EVENT_TOPIC_TAGS: EventTopicTagOption[] = [
  { value: "general", emoji: "✨", labelKey: "topic_general", fallback: "Tüm Konular" },
  { value: "gaming", emoji: "🎮", labelKey: "topic_gaming", fallback: "Oyun" },
  { value: "stories", emoji: "📚", labelKey: "topic_stories", fallback: "Hikaye & Kitap" },
  { value: "art", emoji: "🎨", labelKey: "topic_art", fallback: "Çizim & Sanat" },
  { value: "music", emoji: "🎵", labelKey: "topic_music", fallback: "Müzik" },
  { value: "sports", emoji: "⚽", labelKey: "topic_sports", fallback: "Spor" },
  { value: "movies", emoji: "🎬", labelKey: "topic_movies", fallback: "Film & Dizi" },
  { value: "travel", emoji: "✈️", labelKey: "topic_travel", fallback: "Seyahat" },
  { value: "cooking", emoji: "🍳", labelKey: "topic_cooking", fallback: "Mutfak" },
  { value: "nature", emoji: "🐾", labelKey: "topic_nature", fallback: "Doğa & Hayvanlar" },
  { value: "science", emoji: "🔬", labelKey: "topic_science", fallback: "Bilim" },
  { value: "exam", emoji: "📝", labelKey: "topic_exam", fallback: "Sınav" },
];

export const EVENT_TOPIC_TAG_MAP: Record<string, EventTopicTagOption> = EVENT_TOPIC_TAGS.reduce(
  (acc, item) => {
    acc[item.value] = item;
    return acc;
  },
  {} as Record<string, EventTopicTagOption>
);

const LEGACY_TOPIC_ALIASES: Record<string, EventTopicTag> = {
  all: "general",
  games: "gaming",
  books: "stories",
  exams: "exam",
};

export function normalizeAgeGroup(raw: unknown): EventAgeGroup {
  const clean = String(raw || "all").trim().toLowerCase();
  if (clean === "kids" || clean === "teens" || clean === "adults") {
    return clean;
  }
  return "all";
}

export function normalizeTopicTag(raw: unknown): EventTopicTag {
  const clean = String(raw || "general").trim().toLowerCase();
  const mapped = LEGACY_TOPIC_ALIASES[clean] || clean;
  if (mapped in EVENT_TOPIC_TAG_MAP) {
    return mapped as EventTopicTag;
  }
  return "general";
}

export type SubjectCategory =
  | "mathematics"
  | "physics"
  | "chemistry_biology"
  | "tech_coding"
  | "exam_prep"
  | "social_sciences"
  | "literature_language"
  | "business_finance"
  | "health_medicine"
  | "arts_music"
  | "study_group"
  | "other";

export interface SubjectCategoryOption {
  value: SubjectCategory;
  emoji: string;
  labelKey: string;
  fallback: string;
}

export const SUBJECT_CATEGORIES: SubjectCategoryOption[] = [
  { value: "mathematics", emoji: "📐", labelKey: "cat_mathematics", fallback: "Matematik & Geometri" },
  { value: "physics", emoji: "⚛️", labelKey: "cat_physics", fallback: "Fizik" },
  { value: "chemistry_biology", emoji: "🧪", labelKey: "cat_chemistry_biology", fallback: "Kimya & Biyoloji" },
  { value: "tech_coding", emoji: "💻", labelKey: "cat_tech_coding", fallback: "Yazılım & Teknoloji" },
  { value: "exam_prep", emoji: "📝", labelKey: "cat_exam_prep", fallback: "Sınav Hazırlık" },
  { value: "social_sciences", emoji: "🏛️", labelKey: "cat_social_sciences", fallback: "Tarih & Sosyal Bilimler" },
  { value: "literature_language", emoji: "📚", labelKey: "cat_literature_language", fallback: "Edebiyat & Yabancı Dil" },
  { value: "business_finance", emoji: "💼", labelKey: "cat_business_finance", fallback: "İş Dünyası & Finans" },
  { value: "health_medicine", emoji: "🩺", labelKey: "cat_health_medicine", fallback: "Sağlık & Tıp" },
  { value: "arts_music", emoji: "🎨", labelKey: "cat_arts_music", fallback: "Sanat, Tasarım & Müzik" },
  { value: "study_group", emoji: "👥", labelKey: "cat_study_group", fallback: "Çalışma & Ödev Grubu" },
  { value: "other", emoji: "✨", labelKey: "cat_other", fallback: "Diğer" },
];

export const SUBJECT_CATEGORY_MAP: Record<string, SubjectCategoryOption> = SUBJECT_CATEGORIES.reduce(
  (acc, item) => {
    acc[item.value] = item;
    return acc;
  },
  {} as Record<string, SubjectCategoryOption>
);

const LEGACY_SUBJECT_CATEGORY_ALIASES: Record<string, SubjectCategory> = {
  "math & science": "mathematics",
  "math and science": "mathematics",
  "exam prep": "exam_prep",
  "tech & coding": "tech_coding",
  "tech and coding": "tech_coding",
  "arts & culture": "arts_music",
  "arts and culture": "arts_music",
  "study group": "study_group",
  other: "other",
};

export function resolveSubjectCategory(raw: unknown): SubjectCategoryOption | null {
  const clean = String(raw || "").trim().toLowerCase();
  if (!clean) return null;
  const mapped = LEGACY_SUBJECT_CATEGORY_ALIASES[clean] || clean;
  return SUBJECT_CATEGORY_MAP[mapped] || null;
}
