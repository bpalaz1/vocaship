import { API_BASE, resilientFetch } from "../config";
import {
  EVENT_AGE_GROUPS,
  EVENT_CLUB_LANGUAGES,
  EVENT_TOPIC_TAGS,
  EVENT_TOPIC_TAG_MAP,
  SUBJECT_CATEGORIES,
  SUBJECT_CATEGORY_MAP,
  EventAgeGroup,
  EventClubLanguageCode,
  EventTopicTag,
  SubjectCategory,
  SubjectCategoryOption,
  normalizeAgeGroup,
  normalizeTopicTag,
  resolveSubjectCategory,
} from "./constants";

export {
  EVENT_AGE_GROUPS,
  EVENT_CLUB_LANGUAGES,
  EVENT_TOPIC_TAGS,
  EVENT_TOPIC_TAG_MAP,
  SUBJECT_CATEGORIES,
  SUBJECT_CATEGORY_MAP,
  normalizeAgeGroup,
  normalizeTopicTag,
  resolveSubjectCategory,
};
export type {
  EventAgeGroup,
  EventClubLanguageCode,
  EventTopicTag,
  SubjectCategory,
  SubjectCategoryOption,
};

export type ClubType = "speaking" | "reading" | "writing" | "custom";
export type CefrBand =
  | "A1-A2"
  | "B1-B2"
  | "C1-C2"
  | "ALL"
  | "All Levels"
  | "Beginner"
  | "Intermediate"
  | "Advanced"
  | "K-12"
  | "University";
export type EventPricingFilter = "all" | "free" | "paid";
export type EventVisibilityStatus =
  | "draft_invite_only"
  | "public_listed"
  | "scheduled"
  | "live"
  | "completed"
  | "expired"
  | "cancelled"
  | "no_show";
export type EventTimeFilter = "all" | "live" | "today" | "week";

export interface EventItem {
  id: string;
  host_id: string;
  host_name?: string;
  host_initials?: string;
  host_avatar_url?: string | null;
  host_username?: string;
  host_rating?: number;
  host_rating_count?: number;
  host_badge?: "new" | "trusted" | "super";
  host_completed_events_count?: number;
  host_rating_tags?: Record<string, number>;
  event_avg_rating?: number | null;
  event_rating_count?: number;
  top_tags?: Array<{ tag: string; count: number }>;
  title: string;
  description?: string | null;
  topic?: string | null;
  club_type: ClubType;
  custom_club_type?: string | null;
  subject_category?: string | null;
  target_lang: string;
  cefr_level: CefrBand;
  age_group?: EventAgeGroup;
  topic_tag?: EventTopicTag;
  topic_tags?: string[];
  scheduled_at: string; // ISO UTC
  duration_minutes: number;
  is_recurring?: boolean;
  max_participants: number;
  max_listeners?: number;
  speaker_count: number;
  listener_count: number;
  is_room_full?: boolean;
  invite_slug: string;
  discussion_prompts?: string[];
  reading_text?: string | null;
  target_vocabulary?: Array<{ word: string; meaning?: string } | string>;
  price: number;
  currency: "TRY" | "USD" | "EUR";
  visibility_status: EventVisibilityStatus;
  linked_class_id?: string | null;
  linked_class_title?: string | null;
  linked_class_slug?: string | null;
  total_attendees?: number;
  user_has_paid?: boolean;
  is_registered?: boolean;
  in_calendar?: boolean;
  is_favorite?: boolean;
  payment_status?: string | null;
  user_role?: "speaker" | "listener" | string | null;
  created_at?: string | null;
}

export interface DiscoverEventsParams {
  target_lang?: string;
  cefr_level?: string;
  club_type?: string;
  time_filter?: EventTimeFilter;
  age_group?: EventAgeGroup;
  topic_tag?: EventTopicTag;
  only_free?: boolean;
  has_spots?: boolean;
  max_duration?: number | null;
  price_filter?: EventPricingFilter;
  pricing?: EventPricingFilter;
  topic?: string;
  search?: string;
  user_id?: string;
}

export interface DiscoverEventsResponse {
  recommended: EventItem[];
  events: EventItem[];
  my_events?: EventItem[];
  favorite_events?: EventItem[];
  total: number;
}

export function normalizeEventItem(raw: any): EventItem {
  const hostObj = raw?.host || {};
  const clubTypeRaw = String(raw?.club_type || "speaking").toLowerCase();
  const club_type: ClubType =
    clubTypeRaw === "reading" || clubTypeRaw === "writing" || clubTypeRaw === "custom"
      ? clubTypeRaw
      : "speaking";

  const cefrRawOriginal = String(raw?.cefr_level || "ALL").trim();
  const cefrRawUpper = cefrRawOriginal.toUpperCase();
  const cefr_level: CefrBand =
    cefrRawUpper === "A1-A2" || cefrRawUpper === "B1-B2" || cefrRawUpper === "C1-C2"
      ? cefrRawUpper
      : cefrRawOriginal.toLowerCase() === "all levels"
      ? "All Levels"
      : cefrRawOriginal.toLowerCase() === "beginner"
      ? "Beginner"
      : cefrRawOriginal.toLowerCase() === "intermediate"
      ? "Intermediate"
      : cefrRawOriginal.toLowerCase() === "advanced"
      ? "Advanced"
      : cefrRawOriginal.toLowerCase() === "k-12"
      ? "K-12"
      : cefrRawOriginal.toLowerCase() === "university"
      ? "University"
      : "ALL";

  const currencyRaw = String(raw?.currency || "TRY").toUpperCase();
  const currency: "TRY" | "USD" | "EUR" =
    currencyRaw === "USD" ? "USD" : currencyRaw === "EUR" ? "EUR" : "TRY";

  const statusRaw = String(raw?.visibility_status || "public_listed").toLowerCase();
  const visibility_status: EventVisibilityStatus =
    statusRaw === "draft_invite_only" ||
    statusRaw === "public_listed" ||
    statusRaw === "scheduled" ||
    statusRaw === "live" ||
    statusRaw === "completed" ||
    statusRaw === "expired" ||
    statusRaw === "cancelled" ||
    statusRaw === "no_show"
      ? statusRaw
      : "public_listed";

  return {
    id: String(raw?.id || ""),
    host_id: String(raw?.host_id || hostObj?.id || ""),
    host_name: (() => {
      const candidate = String(
        raw?.host_name || hostObj?.full_name || hostObj?.username || ""
      ).trim();
      if (
        !candidate ||
        candidate === "VocaShip Organizatörü" ||
        candidate === "VocaShip Organizer" ||
        candidate === "VocaShip Host"
      ) {
        return "";
      }
      return candidate;
    })(),
    host_initials: String(raw?.host_initials || hostObj?.initials || "").trim(),
    host_avatar_url: raw?.host_avatar_url || hostObj?.avatar_url || null,
    host_username: raw?.host_username || hostObj?.username || "",
    host_rating: Number(raw?.host_rating ?? hostObj?.avg_host_rating ?? 0),
    host_rating_count: Number(raw?.host_rating_count ?? hostObj?.host_rating_count ?? 0),
    host_badge:
      raw?.host_badge === "super" || raw?.host_badge === "trusted" || raw?.host_badge === "new"
        ? raw.host_badge
        : undefined,
    host_completed_events_count: Number(
      raw?.host_completed_events_count ?? hostObj?.completed_events_count ?? 0
    ),
    title: String(raw?.title || "Dil Kulübü"),
    description: raw?.description ?? null,
    topic: raw?.topic ?? null,
    club_type,
    custom_club_type:
      typeof raw?.custom_club_type === "string" && raw.custom_club_type.trim()
        ? raw.custom_club_type.trim()
        : null,
    subject_category:
      typeof raw?.subject_category === "string" && raw.subject_category.trim()
        ? raw.subject_category.trim()
        : null,
    target_lang: String(raw?.target_lang || "EN").toUpperCase(),
    cefr_level,
    age_group: normalizeAgeGroup(raw?.age_group),
    topic_tag: (() => {
      const direct = normalizeTopicTag(raw?.topic_tag);
      if (direct !== "general") return direct;
      if (Array.isArray(raw?.topic_tags) && raw.topic_tags.length > 0) {
        return normalizeTopicTag(raw.topic_tags[0]);
      }
      return "general";
    })(),
    topic_tags: Array.isArray(raw?.topic_tags)
      ? Array.from(
          new Set<string>(
            (raw.topic_tags as unknown[])
              .map((item: unknown) => normalizeTopicTag(item))
              .filter((tag: EventTopicTag) => tag !== "general")
          )
        ).slice(0, 3)
      : [],
    scheduled_at: String(raw?.scheduled_at || new Date().toISOString()),
    duration_minutes: Number(raw?.duration_minutes ?? 45),
    is_recurring: Boolean(raw?.is_recurring),
    max_participants: Number(raw?.max_participants ?? 12),
    max_listeners: Number(raw?.max_listeners ?? 30),
    speaker_count: Number(raw?.speaker_count ?? 0),
    listener_count: Number(raw?.listener_count ?? 0),
    is_room_full:
      typeof raw?.is_room_full === "boolean"
        ? raw.is_room_full
        : Number(raw?.speaker_count ?? 0) >= Number(raw?.max_participants ?? 12) &&
          Number(raw?.listener_count ?? 0) >= Number(raw?.max_listeners ?? 30),
    invite_slug: String(raw?.invite_slug || ""),
    discussion_prompts: Array.isArray(raw?.discussion_prompts) ? raw.discussion_prompts : [],
    reading_text: raw?.reading_text ?? null,
    target_vocabulary: Array.isArray(raw?.target_vocabulary) ? raw.target_vocabulary : [],
    price: Number(raw?.price ?? 0),
    currency,
    visibility_status,
    linked_class_id: raw?.linked_class_id ?? null,
    linked_class_title: raw?.linked_class_title ?? raw?.linked_class?.name ?? null,
    linked_class_slug: raw?.linked_class_slug ?? raw?.linked_class?.invite_slug ?? null,
    total_attendees: Number(
      raw?.total_attendees ??
        (Number(raw?.speaker_count ?? 0) + Number(raw?.listener_count ?? 0))
    ),
    user_has_paid: typeof raw?.user_has_paid === "boolean" ? raw.user_has_paid : undefined,
    is_registered: typeof raw?.is_registered === "boolean" ? raw.is_registered : undefined,
    in_calendar:
      typeof raw?.in_calendar === "boolean"
        ? raw.in_calendar
        : typeof raw?.is_favorite === "boolean"
        ? raw.is_favorite
        : undefined,
    is_favorite:
      typeof raw?.is_favorite === "boolean"
        ? raw.is_favorite
        : typeof raw?.in_calendar === "boolean"
        ? raw.in_calendar
        : undefined,
    payment_status: typeof raw?.payment_status === "string" ? raw.payment_status : null,
    user_role: typeof raw?.user_role === "string" ? raw.user_role : null,
    created_at: typeof raw?.created_at === "string" ? raw.created_at : null,
  };
}

import { getEffectiveTimezone } from "../utils/countries";

const UI_LANG_TO_LOCALE: Record<string, string> = {
  tr: "tr-TR",
  en: "en-US",
  de: "de-DE",
  es: "es-ES",
  fr: "fr-FR",
  it: "it-IT",
  ru: "ru-RU",
};

/**
 * UTC ISO tarihini kullanıcının profilindeki ülke saat dilimine (veya tarayıcı saat dilimine) ve seçili arayüz diline çevirir.
 */
export function formatLocalEventDateTime(
  isoUtc?: string | null,
  lang: string = "tr",
  timeZone?: string
): string {
  if (!isoUtc) return "";
  try {
    const dt = new Date(isoUtc);
    if (isNaN(dt.getTime())) return "";
    const tz = timeZone || getEffectiveTimezone();
    const locale = UI_LANG_TO_LOCALE[lang] || "en-US";
    const datePart = new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "short",
      timeZone: tz,
    }).format(dt);
    const timePart = new Intl.DateTimeFormat(locale, {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: tz,
    }).format(dt);
    return `${datePart} • ${timePart}`;
  } catch {
    return "";
  }
}

/**
 * Etkinlik gerçekten canlı mı kontrol eder:
 * Yalnızca visibility_status === "live" VE başlangıç saatine en fazla 15 dakika kalmışsa true döner.
 */
export function isEventTrulyLive(
  event: Pick<EventItem, "visibility_status" | "scheduled_at">
): boolean {
  if (event.visibility_status !== "live") return false;
  const schedMs = Date.parse(event.scheduled_at || "");
  if (!Number.isFinite(schedMs)) return true;
  return schedMs - Date.now() <= 15 * 60 * 1000;
}

/**
 * UTC ISO tarihinden kullanıcının profil/yerel saatini HH:mm formatında döner (ör: "20:00").
 */
export function formatLocalEventClock(
  isoUtc?: string | null,
  lang: string = "tr",
  timeZone?: string
): string {
  if (!isoUtc) return "";
  try {
    const dt = new Date(isoUtc);
    if (isNaN(dt.getTime())) return "";
    const tz = timeZone || getEffectiveTimezone();
    const locale = UI_LANG_TO_LOCALE[lang] || "en-US";
    return new Intl.DateTimeFormat(locale, {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: tz,
    }).format(dt);
  } catch {
    return "";
  }
}

/**
 * Kullanıcı profilindeki CEFR seviyesini (A1..C2) kulüp seviye bandına eşler.
 */
export function mapProfileLevelToCefrBand(rawLevel?: string | null): CefrBand {
  const clean = String(rawLevel || "").trim().toUpperCase();
  if (clean === "A1" || clean === "A2" || clean === "A1-A2") return "A1-A2";
  if (clean === "B1" || clean === "B2" || clean === "B1-B2") return "B1-B2";
  if (clean === "C1" || clean === "C2" || clean === "C1-C2") return "C1-C2";
  return "ALL";
}

/**
 * Küresel kulüp vitrini keşif API çağrısı (GET /api/v1/events/discover).
 */
export async function fetchDiscoverEvents(
  params: DiscoverEventsParams = {},
  signal?: AbortSignal
): Promise<DiscoverEventsResponse> {
  const query = new URLSearchParams();
  if (params.target_lang && params.target_lang !== "ALL") {
    query.set("target_lang", params.target_lang);
  }
  if (params.cefr_level && params.cefr_level !== "ALL") {
    query.set("cefr_level", params.cefr_level);
  }
  if (params.club_type && params.club_type !== "all") {
    query.set("club_type", params.club_type);
  }
  if (params.time_filter && params.time_filter !== "all") {
    query.set("time_filter", params.time_filter);
  }
  if (params.age_group && params.age_group !== "all") {
    query.set("age_group", params.age_group);
  }
  if (params.topic_tag && params.topic_tag !== "general") {
    query.set("topic_tag", params.topic_tag);
  } else if (params.topic && params.topic !== "all" && params.topic !== "general") {
    query.set("topic_tag", params.topic);
  }
  if (params.only_free) {
    query.set("only_free", "true");
    query.set("price_filter", "free");
  } else if (params.price_filter && params.price_filter !== "all") {
    query.set("price_filter", params.price_filter);
  } else if (params.pricing && params.pricing !== "all") {
    query.set("pricing", params.pricing);
    query.set("price_filter", params.pricing);
  }
  if (params.has_spots) {
    query.set("has_spots", "true");
  }
  if (typeof params.max_duration === "number" && params.max_duration > 0) {
    query.set("max_duration", String(params.max_duration));
  }
  if (params.search && params.search.trim()) {
    query.set("search", params.search.trim());
  }
  if (params.user_id && params.user_id.trim()) {
    query.set("user_id", params.user_id.trim());
  }

  const base = API_BASE.replace(/\/+$/, "");
  const qs = query.toString();
  const url = `${base}/api/v1/events/discover${qs ? `?${qs}` : ""}`;

  const res = await resilientFetch(url, {
    method: "GET",
    timeoutMs: 10000,
    retries: 0,
    signal,
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }

  const data = await res.json();
  const recommended = Array.isArray(data?.recommended)
    ? data.recommended.map(normalizeEventItem)
    : [];
  const events = Array.isArray(data?.events)
    ? data.events.map(normalizeEventItem)
    : [];
  const my_events = Array.isArray(data?.my_events)
    ? data.my_events.map(normalizeEventItem)
    : [];
  const favorite_events = Array.isArray(data?.favorite_events)
    ? data.favorite_events.map(normalizeEventItem)
    : [];

  return {
    recommended,
    events,
    my_events,
    favorite_events,
    total: Number(data?.total ?? events.length),
  };
}

/**
 * Organizatörün yönettiği aktif kulüpleri getirir (GET /api/v1/events/my-events).
 */
export async function fetchMyManagedEvents(
  userId: string,
  signal?: AbortSignal
): Promise<{
  events: EventItem[];
  count: number;
  max_active: number;
}> {
  const cleanUid = String(userId || "").trim();
  if (!cleanUid) {
    return { events: [], count: 0, max_active: 3 };
  }
  const base = API_BASE.replace(/\/+$/, "");
  const url = `${base}/api/v1/events/my-events?user_id=${encodeURIComponent(cleanUid)}`;
  const res = await resilientFetch(url, {
    method: "GET",
    timeoutMs: 10000,
    retries: 0,
    signal,
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const data = await res.json();
  const rawList = Array.isArray(data) ? data : Array.isArray(data?.events) ? data.events : [];
  const normalized = rawList.map(normalizeEventItem);
  return {
    events: normalized,
    count: Number(data?.count ?? normalized.length),
    max_active: Number(data?.max_active ?? 3),
  };
}

/**
 * Organizatörün kendi kulübünü iptal edip kotadan düşürür (POST /api/v1/events/{id}/cancel).
 */
export async function cancelManagedEvent(
  eventId: string,
  userId: string,
  authToken?: string | null
): Promise<boolean> {
  const base = API_BASE.replace(/\/+$/, "");
  const res = await fetch(
    `${base}/api/v1/events/${encodeURIComponent(eventId)}/cancel`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({ user_id: userId }),
    }
  );
  return res.ok;
}
