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
