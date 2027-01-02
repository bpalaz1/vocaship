"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Clock,
  Star,
  Users,
  Link2,
  Check,
  Headphones,
  ArrowRight,
  Calendar,
  CalendarPlus,
  Loader2,
  Lock,
  ChevronDown,
  ChevronUp,
  MessageSquareText,
} from "lucide-react";
import { useAuth, getAuthToken } from "../../context/AuthContext";
import { useProfile } from "../../context/ProfileContext";
import { useLanguage } from "../../context/LanguageContext";
import { useAppTheme } from "../../context/ThemeContext";
import { API_BASE } from "../../config";
import { requestSessionNotificationPermission } from "../../utils/calendarUtils";
import {
  useSessionCountdown,
  SessionCountdownBadge,
} from "../../components/shared/SessionCountdownGate";
import {
  EventItem,
  ClubType,
  EVENT_AGE_GROUPS,
  EVENT_TOPIC_TAG_MAP,
  resolveSubjectCategory,
  formatLocalEventDateTime,
  formatLocalEventClock,
  isEventTrulyLive,
} from "../types";
import { getEffectiveTimezone } from "../../utils/countries";
import { normalizeAvatarUrl } from "../../utils/avatarHelper";

export interface EventCardProps {
  event: EventItem;
  featured?: boolean;
  onCalendarToggle?: (eventId: string, nextInCalendar: boolean, event: EventItem) => void;
  onCalendarError?: (message: string) => void;
  onHostClick?: (hostId: string, hostName?: string, hostAvatarUrl?: string | null) => void;
}

const CLUB_TYPE_META: Record<
  ClubType,
  {
    emoji: string;
    labelKey: string;
    fallback: string;
    badgeDark: string;
    badgeLight: string;
    progressClass: string;
  }
> = {
  speaking: {
    emoji: "🎙️",
    labelKey: "events_type_speaking",
    fallback: "Konuşma Kulübü",
    badgeDark: "bg-indigo-500/20 border-indigo-400/50 text-indigo-200",
    badgeLight: "bg-indigo-100 border-indigo-300 text-indigo-900",
    progressClass: "from-indigo-500 to-violet-500",
  },
  reading: {
    emoji: "📖",
    labelKey: "events_type_reading",
    fallback: "Okuma Kulübü",
    badgeDark: "bg-emerald-500/20 border-emerald-400/50 text-emerald-200",
    badgeLight: "bg-emerald-100 border-emerald-300 text-emerald-900",
    progressClass: "from-emerald-500 to-teal-400",
  },
  writing: {
    emoji: "✍️",
    labelKey: "events_type_writing",
    fallback: "Yazma Kulübü",
    badgeDark: "bg-amber-500/20 border-amber-400/50 text-amber-200",
    badgeLight: "bg-amber-100 border-amber-300 text-amber-900",
    progressClass: "from-amber-500 to-orange-400",
  },
  custom: {
    emoji: "🎯",
    labelKey: "events_type_custom",
    fallback: "Özel Kulüp",
    badgeDark: "bg-fuchsia-500/20 border-fuchsia-400/50 text-fuchsia-200",
    badgeLight: "bg-fuchsia-100 border-fuchsia-300 text-fuchsia-900",
    progressClass: "from-fuchsia-500 to-pink-400",
  },
};

export default function EventCard({
  event,
  featured = false,
  onCalendarToggle,
  onCalendarError,
  onHostClick,
}: EventCardProps) {
  const { user, isGuest, openRegistrationGate } = useAuth();
  const { userProfile } = useProfile();
  const { t, language } = useLanguage();
  const { isDark } = useAppTheme();

  const [copied, setCopied] = useState(false);
  const [addingCalendar, setAddingCalendar] = useState(false);
  const [showAgenda, setShowAgenda] = useState(false);
  const [hostAvatarError, setHostAvatarError] = useState(false);

  useEffect(() => {
    setHostAvatarError(false);
  }, [event.host_avatar_url, userProfile?.avatar_url]);
  const [addedToCalendar, setAddedToCalendar] = useState(
    Boolean(event.in_calendar ?? event.is_favorite ?? event.is_registered)
  );
  const [liveSpeakerCount, setLiveSpeakerCount] = useState<number>(
    Math.max(0, Number(event.speaker_count || 0))
  );

  // Dışarıdan (prop veya başka kart / takvim modalı üzerinden) gelen Favori ↔ Takvim değişikliklerini anında yansıt
  useEffect(() => {
    setAddedToCalendar(Boolean(event.in_calendar ?? event.is_favorite ?? event.is_registered));
  }, [event.in_calendar, event.is_favorite, event.is_registered]);

  useEffect(() => {
    const onToggled = (ev: Event) => {
      const detail = (ev as CustomEvent<{ eventId?: string; inCalendar?: boolean }>).detail;
      if (detail?.eventId === event.id && typeof detail.inCalendar === "boolean") {
        setAddedToCalendar(detail.inCalendar);
      }
    };
    window.addEventListener("vocaship-event-calendar-toggled", onToggled);
    return () => window.removeEventListener("vocaship-event-calendar-toggled", onToggled);
  }, [event.id]);

  const currentUserId = String(user?.id || userProfile?.id || "").trim();
  const isEventHost = Boolean(
    currentUserId && event.host_id && currentUserId.toLowerCase() === event.host_id.toLowerCase()
  );

  const meta = CLUB_TYPE_META[event.club_type] || CLUB_TYPE_META.speaking;
  const isLive = isEventTrulyLive(event);
  const isClosed =
    event.visibility_status === "completed" ||
    event.visibility_status === "expired" ||
    event.visibility_status === "cancelled" ||
    event.visibility_status === "no_show";
  const isPaid = Number(event.price || 0) > 0;
  const hasActiveTicketOrRegistration = Boolean(
    !isEventHost &&
      (event.is_registered ||
        event.payment_status === "paid" ||
        event.payment_status === "subscription_active" ||
        (isPaid && event.user_has_paid))
  );
  const countdown = useSessionCountdown({
    scheduledAt: isClosed ? null : event.scheduled_at,
    durationMinutes: event.duration_minutes || 45,
    isHost: isEventHost,
    isLive,
  });
  const effectiveTimezone = getEffectiveTimezone(userProfile?.country_code);
  const localClock = formatLocalEventClock(event.scheduled_at, language, effectiveTimezone);
  const maxSpeakers = Math.max(1, Number(event.max_participants || 12));
  const maxListeners = Math.max(1, Number(event.max_listeners ?? 30));
  const speakers = liveSpeakerCount;
  const listeners = Math.max(0, Number(event.listener_count || 0));
  const fillPercent = Math.min(100, Math.round((speakers / maxSpeakers) * 100));
  const isSpeakerFull = speakers >= maxSpeakers;
  const isRoomFull = Boolean(
    event.is_room_full || (isSpeakerFull && listeners >= maxListeners)
  );
  const rawRating = Number(event.host_rating);
  const ratingVal = Number.isFinite(rawRating) && rawRating > 0 ? rawRating : 0;
  const rawCount = Number(event.host_rating_count);
  const ratingCount = Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 0;
  const hostBadge: "new" | "trusted" | "super" =
    event.host_badge === "super" || event.host_badge === "trusted" || event.host_badge === "new"
      ? event.host_badge
      : ratingCount < 5
      ? "new"
      : ratingCount >= 20 && ratingVal >= 4.7
      ? "super"
      : "trusted";
  const formattedLocalTime = formatLocalEventDateTime(event.scheduled_at, language, effectiveTimezone);
  const priceLabel = hasActiveTicketOrRegistration
    ? t("event_ticket_active_badge", "✓ Biletin Aktif")
    : isPaid
    ? `💰 ${event.price} ${event.currency} • ${t("events_badge_paid", "Ücretli")}`
    : `🟢 ${t("events_badge_free", "Ücretsiz")}`;
  const priceBadgeClass = hasActiveTicketOrRegistration
    ? isDark
      ? "bg-emerald-500/20 border-emerald-400/55 text-emerald-200"
      : "bg-emerald-100 border-emerald-400 text-emerald-900"
    : isPaid
    ? isDark
      ? "bg-amber-500/20 border-amber-400/55 text-amber-200"
      : "bg-amber-100 border-amber-400 text-amber-900"
    : isDark
    ? "bg-emerald-500/15 border-emerald-400/50 text-emerald-200"
    : "bg-emerald-100 border-emerald-400 text-emerald-900";

  const detailHref = `/events/${encodeURIComponent(event.invite_slug || event.id)}`;

  const handleToggleCalendar = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (addingCalendar || isEventHost) return;

    if (!user && isGuest) {
      openRegistrationGate(
        t(
          "events_reg_gate_calendar",
          "Kulüp etkinliklerini haftalık takvimine eklemek için ücretsiz hesabını oluştur."
        )
      );
      return;
    }
    if (!currentUserId) {
      const msg = t(
        "ev_create_err_no_user",
        "Oturum kimliği bulunamadı. Lütfen yeniden giriş yapın."
      );
      onCalendarError?.(msg);
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("vocaship-event-calendar-error", { detail: { message: msg } })
        );
      }
      return;
    }

    const prevAdded = addedToCalendar;
    const nextAdded = !prevAdded;
    const optimisticEvent: EventItem = {
      ...event,
      in_calendar: nextAdded,
      is_favorite: nextAdded,
    };

    // 1. Optimistic update — hem kart, hem Önerilenler/Tüm Kulüpler, hem Favorilerim sayacı anında güncellensin
    setAddedToCalendar(nextAdded);
    onCalendarToggle?.(event.id, nextAdded, optimisticEvent);
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("vocaship-event-calendar-toggled", {
          detail: { eventId: event.id, inCalendar: nextAdded, event: optimisticEvent },
        })
      );
    }

    setAddingCalendar(true);
    try {
      const cleanBase = API_BASE.replace(/\/+$/, "");
      const token = getAuthToken();
      let res: Response;
      if (prevAdded) {
        res = await fetch(
          `${cleanBase}/api/v1/events/${encodeURIComponent(
            event.id
          )}/calendar?user_id=${encodeURIComponent(currentUserId)}`,
          {
            method: "DELETE",
            headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          }
        );
      } else {
        // İlk Favori & Takvime Ekle tıklamasında nazikçe tarayıcı hatırlatma izni iste
        void requestSessionNotificationPermission(false);
        res = await fetch(
          `${cleanBase}/api/v1/events/${encodeURIComponent(event.id)}/calendar`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({ user_id: currentUserId }),
          }
        );
      }

      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        const detail =
          (typeof errBody?.detail === "string" && errBody.detail) ||
          t(
            "events_fav_sync_error",
            "Favori ve takvim güncellenemedi. Lütfen tekrar deneyin."
          );
        throw new Error(detail);
      }

      const data = await res.json().catch(() => null);
      if (data && typeof data.speaker_count === "number") {
        setLiveSpeakerCount(data.speaker_count);
      }
      if (typeof window !== "undefined") {
        try {
          window.sessionStorage.removeItem(`vocaship_timeline_cache_v1_${currentUserId}`);
        } catch {}
        window.dispatchEvent(new Event("vocaship-schedule-updated"));
      }
    } catch (err) {
      // Hata durumunda optimistic state'i geri al ve kullanıcıya net toast göster
      const rolledBackEvent: EventItem = {
        ...event,
        in_calendar: prevAdded,
        is_favorite: prevAdded,
      };
      setAddedToCalendar(prevAdded);
      onCalendarToggle?.(event.id, prevAdded, rolledBackEvent);
      const errMsg =
        err instanceof Error && err.message
          ? err.message
          : t(
              "events_fav_sync_error",
              "Favori ve takvim güncellenemedi. Lütfen tekrar deneyin."
            );
      onCalendarError?.(errMsg);
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("vocaship-event-calendar-toggled", {
            detail: { eventId: event.id, inCalendar: prevAdded, event: rolledBackEvent },
          })
        );
        window.dispatchEvent(
          new CustomEvent("vocaship-event-calendar-error", { detail: { message: errMsg } })
        );
      }
    } finally {
      setAddingCalendar(false);
    }
  };

  const handleCopyInviteLink = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (typeof window === "undefined") return;
    const shareUrl = `${window.location.origin}${detailHref}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className={`group relative rounded-2xl p-3.5 flex flex-col justify-between gap-3 transition-all duration-200 border ${
        isDark
          ? featured
            ? "bg-gradient-to-b from-indigo-950/60 via-slate-900/90 to-slate-900/90 border-indigo-500/45 hover:border-indigo-400 text-slate-100 shadow-xl shadow-indigo-950/40"
            : "bg-slate-900/90 border-slate-800 hover:border-indigo-500/50 text-slate-100 shadow-lg hover:shadow-xl"
          : featured
          ? "bg-[#f8fafc] border-indigo-400 hover:border-indigo-500 text-slate-900 shadow-md ring-1 ring-indigo-200"
          : "bg-[#f8fafc] border-slate-300 hover:border-indigo-400 text-slate-900 shadow-sm hover:shadow-md"
      }`}
    >
      {/* 1. Üst Kurucu Satırı + 2. Rozetler + 3. Başlık & Açıklama + 4. Tarih/Saat */}
      <div className="space-y-2.5">
        {(() => {
          const resolvedHostName = (
            event.host_name ||
            event.host_username ||
            (isEventHost
              ? userProfile?.full_name ||
                userProfile?.username ||
                (userProfile?.email ? userProfile.email.split("@")[0] : "")
              : "") ||
            t("events_default_host", "Organizatör")
          ).trim();
          const hostParts = resolvedHostName.split(/\s+/).filter(Boolean);
          const resolvedInitials = event.host_initials
            ? event.host_initials.slice(0, 2).toUpperCase()
            : hostParts.length >= 2
            ? `${hostParts[0][0]}${hostParts[1][0]}`.toUpperCase()
            : resolvedHostName.slice(0, 2).toUpperCase();
          const resolvedAvatarUrl = !hostAvatarError
            ? normalizeAvatarUrl(
                event.host_avatar_url || (isEventHost ? userProfile?.avatar_url : null)
              )
            : null;

          return (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (event.host_id) {
                    onHostClick?.(event.host_id, resolvedHostName, resolvedAvatarUrl);
                  }
                }}
                className={`flex items-center gap-2 min-w-0 flex-1 text-left ${
                  onHostClick ? "cursor-pointer hover:opacity-85 transition" : ""
                }`}
              >
                <div
                  className={`w-7 h-7 rounded-full overflow-hidden shrink-0 border flex items-center justify-center text-[10px] font-semibold uppercase ${
                    isDark
                      ? "bg-slate-800 border-slate-700 text-indigo-300"
                      : "bg-indigo-100 border-indigo-200 text-indigo-700"
                  }`}
                >
                  {resolvedAvatarUrl ? (
                    <img
                      src={resolvedAvatarUrl}
                      alt={resolvedHostName}
                      className="w-full h-full object-cover"
                      onError={() => {
                        console.warn("[EventCard] Avatar load failed:", {
                          eventId: event.id,
                          hostName: resolvedHostName,
                          url: resolvedAvatarUrl,
                        });
                        setHostAvatarError(true);
                      }}
                    />
                  ) : (
                    resolvedInitials
                  )}
                </div>
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white truncate hover:underline">
                    {resolvedHostName}
                  </span>
                  <span className="text-slate-400 dark:text-slate-600 text-[10px] shrink-0">•</span>
                  {hostBadge === "super" ? (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300 shrink-0 whitespace-nowrap">
                      <span>{t("events_super_host_chip", "🏆 Süper")}</span>
                      <span className="font-mono">{ratingVal.toFixed(1)}</span>
                    </span>
                  ) : hostBadge === "new" ? (
                    <span className="text-[10px] font-medium text-indigo-600 dark:text-indigo-300 shrink-0 whitespace-nowrap">
                      {t("events_new_host_badge", "✨ Yeni Ev Sahibi")}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-mono font-medium text-amber-700 dark:text-amber-300 shrink-0 whitespace-nowrap">
                      <Star className="w-2.5 h-2.5 fill-amber-500 text-amber-500 shrink-0" />
                      <span>{ratingVal.toFixed(1)}</span>
                    </span>
                  )}
                </div>
              </button>

              {/* SAĞ ÜST AYRI FAVORİ YILDIZ / TİK BUTONU (Başkalarının aktif kulüpleri için) */}
              {!isClosed && !isEventHost && (
                <button
                  type="button"
                  disabled={addingCalendar}
                  onClick={(e) => void handleToggleCalendar(e)}
                  aria-pressed={addedToCalendar}
                  aria-label={
                    addedToCalendar
                      ? t("event_fav_added", "Favoride • Takvimde")
                      : t("event_fav_add", "Favoriye & Takvime Ekle")
                  }
                  title={
                    addedToCalendar
                      ? t("event_fav_added", "Favoride ve Takvimde")
                      : t("event_fav_add", "Favoriye ve Takvime Ekle")
                  }
                  className={`inline-flex items-center justify-center gap-0.5 h-7 px-2 rounded-full border transition-all cursor-pointer active:scale-95 disabled:opacity-60 shrink-0 ${
                    addedToCalendar
                      ? isDark
                        ? "bg-amber-500/20 border-amber-400 text-amber-300 shadow-sm shadow-amber-500/20"
                        : "bg-amber-100 border-amber-400 text-amber-800 shadow-xs"
                      : isDark
                      ? "bg-slate-950/75 hover:bg-amber-500/15 border-slate-700 hover:border-amber-400/60 text-slate-400 hover:text-amber-300"
                      : "bg-white hover:bg-amber-50 border-slate-300 hover:border-amber-400 text-slate-500 hover:text-amber-700"
                  }`}
                >
                  {addingCalendar ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : addedToCalendar ? (
                    <>
                      <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                      <Check className="w-3 h-3 stroke-[3]" />
                    </>
                  ) : (
                    <Star className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
            </div>
          );
        })()}

        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1">
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                isDark ? meta.badgeDark : meta.badgeLight
              }`}
            >
              {meta.emoji}{" "}
              {event.club_type === "custom"
                ? event.custom_club_type?.trim() || t("events_type_custom", "Özel Kulüp")
                : t(meta.labelKey, meta.fallback)}
            </span>

            {event.subject_category && (() => {
              const catMeta = resolveSubjectCategory(event.subject_category);
              if (!catMeta) return null;
              return (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    isDark
                      ? "bg-purple-500/15 border-purple-400/40 text-purple-200"
                      : "bg-purple-100 border-purple-300 text-purple-900"
                  }`}
                >
                  {catMeta.emoji} {t(catMeta.labelKey, catMeta.fallback)}
                </span>
              );
            })()}

            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${priceBadgeClass}`}
            >
              {priceLabel}
            </span>

            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                isDark
                  ? "bg-slate-800/90 border-slate-700 text-slate-200"
                  : "bg-slate-200/80 border-slate-300 text-slate-800"
              }`}
            >
              {event.cefr_level}
            </span>

            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                isDark
                  ? "bg-slate-950/90 border-slate-800 text-slate-300"
                  : "bg-white border-slate-300 text-slate-700"
              }`}
            >
              {event.target_lang}
            </span>

            {event.age_group && event.age_group !== "all" && (() => {
              const agMeta = EVENT_AGE_GROUPS.find((a) => a.value === event.age_group);
              if (!agMeta) return null;
              return (
                <span
                  title={t(agMeta.labelKey, agMeta.fallback)}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                    isDark
                      ? "bg-sky-500/15 border-sky-400/45 text-sky-200"
                      : "bg-sky-100 border-sky-300 text-sky-900"
                  }`}
                >
                  {agMeta.emoji} {agMeta.shortBadge}
                </span>
              );
            })()}

            {(() => {
              const activeTopic =
                event.topic_tag && event.topic_tag !== "general"
                  ? event.topic_tag
                  : Array.isArray(event.topic_tags) && event.topic_tags.length > 0
                  ? event.topic_tags[0]
                  : null;
              if (!activeTopic || activeTopic === "general") return null;
              const tagMeta = EVENT_TOPIC_TAG_MAP[activeTopic];
              return (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                    isDark
                      ? "bg-violet-500/15 border-violet-400/45 text-violet-200"
                      : "bg-violet-100 border-violet-300 text-violet-900"
                  }`}
                >
                  {tagMeta ? (
                    <>
                      <span>{tagMeta.emoji}</span>
                      <span>{t(tagMeta.labelKey, tagMeta.fallback)}</span>
                    </>
                  ) : (
                    <span>#{activeTopic}</span>
                  )}
                </span>
              );
            })()}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isLive ? (
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[10px] font-black tracking-wide animate-pulse ${
                  isDark
                    ? "bg-rose-500/20 border-rose-500/50 text-rose-300"
                    : "bg-rose-100 border-rose-300 text-rose-700"
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                <span>🔴 {t("events_time_live", "Şu An Canlı").toUpperCase()}</span>
              </span>
            ) : event.visibility_status !== "completed" && event.visibility_status !== "expired" ? (
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[10px] font-bold ${
                  isDark
                    ? "bg-slate-800/90 border-slate-700 text-slate-300"
                    : "bg-slate-100 border-slate-300 text-slate-700"
                }`}
              >
                <span>
                  📅 {t("events_badge_scheduled", "Planlandı")}
                  {localClock ? ` • ${localClock}` : ""}
                </span>
              </span>
            ) : null}
          </div>
        </div>

        {/* Başlık — Katman 1: Kalın Odak */}
        <h3
          className={`text-base font-bold transition line-clamp-2 leading-snug ${
            isDark
              ? "text-white group-hover:text-indigo-200"
              : "text-slate-900 group-hover:text-indigo-700"
          }`}
        >
          {event.title}
        </h3>

        {/* Kısa Açıklama — Katman 3: Sade Destek */}
        {event.description && (
          <p
            className="text-xs font-normal text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed"
          >
            {event.description}
          </p>
        )}

        {/* Yerel Tarih / Saat & Süre */}
        <div
          className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
        >
          <span
            className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white"
          >
            <Calendar
              className={`w-3.5 h-3.5 shrink-0 ${isDark ? "text-indigo-400" : "text-indigo-600"}`}
            />
            <span>{formattedLocalTime || t("events_soon", "Yakında")}</span>
          </span>
          <span className="text-slate-400 dark:text-slate-600">•</span>
          <span
            className="inline-flex items-center gap-1 font-normal text-slate-600 dark:text-slate-400"
          >
            <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span>
              {event.duration_minutes} {t("events_min_short", "dk")}
            </span>
          </span>
          {event.is_recurring && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-extrabold ${
                isDark
                  ? "bg-violet-500/20 border-violet-400/45 text-violet-200"
                  : "bg-violet-100 border-violet-300 text-violet-900"
              }`}
            >
              🔁 {t("events_badge_weekly", "Haftalık")}
            </span>
          )}
        </div>

        {/* Canlı Geri Sayım Sayacı */}
        {!isClosed && countdown.countdownText && (
          <SessionCountdownBadge countdown={countdown} compact />
        )}
      </div>

      {/* Orta: Doluluk Çubuğu + Fiyat */}
      <div className="space-y-3 pt-1">
        {/* Doluluk İlerleme Çubuğu */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span
              className={`inline-flex items-center gap-1 font-bold ${
                isDark ? "text-slate-300" : "text-slate-700"
              }`}
            >
              <Users className={`w-3.5 h-3.5 ${isDark ? "text-slate-400" : "text-slate-500"}`} />
              <span>
                {speakers}/{maxSpeakers} {t("events_speakers_label", "Konuşmacı")}
              </span>
            </span>

            {isRoomFull ? (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                  isDark
                    ? "bg-rose-500/15 border-rose-500/40 text-rose-300"
                    : "bg-rose-100 border-rose-300 text-rose-800"
                }`}
              >
                <Lock className="w-3 h-3" />
                <span>{t("events_room_full_btn", "Oda Dolu")}</span>
              </span>
            ) : isSpeakerFull ? (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                  isDark
                    ? "bg-cyan-500/15 border-cyan-500/35 text-cyan-300"
                    : "bg-cyan-100 border-cyan-300 text-cyan-800"
                }`}
              >
                <Headphones className="w-3 h-3" />
                <span>🎧 {t("events_listener_mode_open", "Dinleyici Modu Açık")}</span>
              </span>
            ) : null}
          </div>

          <div
            className={`w-full h-1.5 rounded-full overflow-hidden ${
              isDark ? "bg-slate-800" : "bg-slate-200"
            }`}
          >
            <div
              className={`h-full rounded-full bg-gradient-to-r ${meta.progressClass} transition-all duration-300`}
              style={{ width: `${Math.max(4, fillPercent)}%` }}
            />
          </div>
        </div>
      </div>

      {/* Alt Eylem Butonları: [ Detay / Katıl ] + [ 📅 Takvimime Ekle / .ics ] + [ 🔗 ] */}
      <div
        className={`space-y-2 pt-2 border-t ${
          isDark ? "border-slate-800/80" : "border-slate-200"
        }`}
      >
        {Array.isArray(event.discussion_prompts) && event.discussion_prompts.length > 0 && (
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => setShowAgenda((prev) => !prev)}
              className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition cursor-pointer ${
                isDark
                  ? "bg-slate-950/60 border-slate-800 text-slate-300 hover:border-indigo-500/40 hover:text-white"
                  : "bg-slate-50 border-slate-200 text-slate-700 hover:border-indigo-300 hover:text-slate-900"
              }`}
            >
              <span className="inline-flex items-center gap-1.5 truncate">
                <MessageSquareText className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <span className="truncate">
                  {showAgenda
                    ? t("events_agenda_hide", "Gündemi Gizle")
                    : t("events_agenda_toggle", "Konuşma Gündemini Gör")}
                </span>
              </span>
              {showAgenda ? (
                <ChevronUp className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 shrink-0" />
              )}
            </button>
            {showAgenda && (
              <ol
                className={`space-y-1 px-3 py-2 rounded-xl border text-[11px] list-decimal list-inside ${
                  isDark
                    ? "bg-slate-950/80 border-slate-800 text-slate-300"
                    : "bg-slate-50 border-slate-200 text-slate-700"
                }`}
              >
                {event.discussion_prompts.slice(0, 3).map((prompt, idx) => (
                  <li key={`${event.id}-p-${idx}`} className="leading-snug">
                    {prompt}
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}

        <div className="flex items-center gap-2">
          {!isClosed && !isEventHost && !hasActiveTicketOrRegistration && isRoomFull ? (
            <button
              type="button"
              disabled
              className={`flex-1 py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-not-allowed opacity-80 ${
                isDark
                  ? "bg-rose-950/40 border-rose-500/40 text-rose-300"
                  : "bg-rose-100 border-rose-300 text-rose-700"
              }`}
            >
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>{t("events_room_full_btn", "Oda Dolu")}</span>
            </button>
          ) : !isClosed && countdown.isLocked ? (
            hasActiveTicketOrRegistration ? (
              <Link
                href={detailHref}
                className={`flex-1 py-2 px-2.5 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 transition ${
                  isDark
                    ? "bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/45 text-emerald-200"
                    : "bg-emerald-100 hover:bg-emerald-200 border-emerald-400 text-emerald-900"
                }`}
              >
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {t("event_registered_wait_btn", "Kayıtlısın • Başlamasını Bekle")}
                </span>
              </Link>
            ) : (
              <button
                type="button"
                disabled
                className={`flex-1 py-2 px-2.5 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 cursor-not-allowed opacity-85 ${
                  isDark
                    ? "bg-slate-800/80 border-slate-700 text-slate-400"
                    : "bg-slate-200 border-slate-300 text-slate-500"
                }`}
              >
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{countdown.lockLabel}</span>
              </button>
            )
          ) : (
            <Link
              href={detailHref}
              className={`flex-1 py-2 px-3 rounded-xl text-white text-[11px] font-bold flex items-center justify-center gap-1 shadow-md transition active:scale-[0.98] min-w-0 ${
                hasActiveTicketOrRegistration
                  ? "bg-emerald-600 hover:bg-emerald-500 shadow-emerald-600/25"
                  : "bg-indigo-600 hover:bg-indigo-500 shadow-indigo-600/20"
              }`}
            >
              <span>
                {isEventHost
                  ? `🚀 ${
                      isLive
                        ? t("event_return_room_btn", "Odaya Dön")
                        : t("event_start_btn", "Etkinliği Başlat")
                    }`
                  : hasActiveTicketOrRegistration
                  ? `🚀 ${t("event_rejoin_room_btn", "Kulübe Dön")}`
                  : `🎙️ ${t("event_join_btn", "Kulübe Katıl")}`}
              </span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          )}

          <button
            type="button"
            onClick={handleCopyInviteLink}
            title={
              copied
                ? t("events_invite_copied", "Davet linki kopyalandı!")
                : t("events_copy_invite_link", "Davet linkini kopyala")
            }
            aria-label={t("events_copy_invite_link", "Davet linkini kopyala")}
            className={`p-2.5 rounded-xl border text-xs font-bold transition cursor-pointer shrink-0 flex items-center justify-center ${
              copied
                ? isDark
                  ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300"
                  : "bg-emerald-100 border-emerald-400 text-emerald-800"
                : isDark
                ? "bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200"
                : "bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-900"
            }`}
          >
            {copied ? <Check className="w-4 h-4" /> : <Link2 className="w-4 h-4" />}
          </button>
        </div>

        {!isClosed && (
          <div className="flex items-center gap-2">
            {isEventHost ? (
              <div
                className={`flex-1 py-2 px-3 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 min-w-0 ${
                  isDark
                    ? "bg-emerald-500/15 border-emerald-500/45 text-emerald-300"
                    : "bg-emerald-50 border-emerald-300 text-emerald-800"
                }`}
              >
                <Check className={`w-3.5 h-3.5 shrink-0 ${isDark ? "text-emerald-400" : "text-emerald-600"}`} />
                <span className="truncate">
                  {t("cal_in_my_calendar_badge", "✓ Takviminde")}
                </span>
              </div>
            ) : (
              <button
                type="button"
                disabled={addingCalendar}
                onClick={(e) => void handleToggleCalendar(e)}
                title={
                  addedToCalendar
                    ? t("event_fav_remove", "Favori & Takvimden Çıkar")
                    : t("event_fav_add", "Favoriye & Takvime Ekle")
                }
                className={`flex-1 py-2 px-3 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-60 min-w-0 ${
                  addedToCalendar
                    ? isDark
                      ? "bg-amber-500/15 hover:bg-rose-500/15 border-amber-400/50 hover:border-rose-500/45 text-amber-200 hover:text-rose-200"
                      : "bg-amber-50 hover:bg-rose-50 border-amber-400 hover:border-rose-400 text-amber-900 hover:text-rose-800"
                    : isDark
                    ? "bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200"
                    : "bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-900"
                }`}
              >
                {addingCalendar ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : addedToCalendar ? (
                  <Star className="w-3.5 h-3.5 shrink-0 fill-amber-400 text-amber-400" />
                ) : (
                  <span className="inline-flex items-center gap-0.5 shrink-0">
                    <Star className={`w-3.5 h-3.5 ${isDark ? "text-amber-400" : "text-amber-500"}`} />
                    <CalendarPlus className={`w-3.5 h-3.5 ${isDark ? "text-violet-400" : "text-violet-600"}`} />
                  </span>
                )}
                <span className="truncate">
                  {addedToCalendar
                    ? `✓ ${t("event_fav_added", "Favoride • Takvimde")}`
                    : t("event_fav_add", "Favoriye & Takvime Ekle")}
                </span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
