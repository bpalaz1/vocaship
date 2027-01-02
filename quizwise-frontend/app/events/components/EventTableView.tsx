"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Loader2, Lock, Star } from "lucide-react";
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
  ClubType,
  EventItem,
  formatLocalEventDateTime,
  isEventTrulyLive,
} from "../types";
import { getEffectiveTimezone } from "../../utils/countries";

export interface EventTableViewProps {
  events: EventItem[];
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

function EventTableRow({
  event,
  onCalendarToggle,
  onCalendarError,
  onHostClick,
}: {
  event: EventItem;
  onCalendarToggle?: (eventId: string, nextInCalendar: boolean, event: EventItem) => void;
  onCalendarError?: (message: string) => void;
  onHostClick?: (hostId: string, hostName?: string, hostAvatarUrl?: string | null) => void;
}) {
  const { user, isGuest, openRegistrationGate } = useAuth();
  const { userProfile } = useProfile();
  const { t, language } = useLanguage();
  const { isDark } = useAppTheme();

  const [addingCalendar, setAddingCalendar] = useState(false);
  const [addedToCalendar, setAddedToCalendar] = useState(
    Boolean(event.in_calendar ?? event.is_favorite ?? event.is_registered)
  );
  const [liveSpeakerCount, setLiveSpeakerCount] = useState<number>(
    Math.max(0, Number(event.speaker_count || 0))
  );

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
  const formattedLocalTime = formatLocalEventDateTime(event.scheduled_at, language, effectiveTimezone);
  const maxSpeakers = Math.max(1, Number(event.max_participants || 12));
  const maxListeners = Math.max(1, Number(event.max_listeners ?? 30));
  const fillPercent = Math.min(100, Math.round((liveSpeakerCount / maxSpeakers) * 100));
  const isRoomFull = Boolean(
    event.is_room_full ||
      (liveSpeakerCount >= maxSpeakers && Number(event.listener_count || 0) >= maxListeners)
  );
  const ratingVal = Number(event.host_rating || 0);
  const hostDisplayName =
    event.host_name || event.host_username || t("events_default_host", "Organizatör");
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

  return (
    <tr
      className={`border-t transition-colors ${
        isDark
          ? "border-slate-800/80 hover:bg-slate-900/70"
          : "border-slate-200 hover:bg-slate-50"
      }`}
    >
      {/* Kulüp */}
      <td className="px-3.5 py-2.5 min-w-[210px] max-w-[300px]">
        <div className="flex flex-col gap-1">
          <Link
            href={detailHref}
            className={`text-sm font-bold leading-snug line-clamp-1 transition ${
              isDark
                ? "text-white hover:text-indigo-300"
                : "text-slate-900 hover:text-indigo-700"
            }`}
          >
            {event.title}
          </Link>
          <div className="flex flex-wrap items-center gap-1.5">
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
            {isLive && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-black animate-pulse ${
                  isDark
                    ? "bg-rose-500/20 border-rose-500/50 text-rose-300"
                    : "bg-rose-100 border-rose-300 text-rose-700"
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                {t("events_time_live", "Şu An Canlı").toUpperCase()}
              </span>
            )}
          </div>
        </div>
      </td>

      {/* Dil / Seviye */}
      <td className="px-3 py-2.5 whitespace-nowrap">
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-mono font-bold ${
            isDark
              ? "bg-slate-800/90 border-slate-700 text-slate-200"
              : "bg-slate-100 border-slate-300 text-slate-800"
          }`}
        >
          <span>{event.target_lang}</span>
          <span className={isDark ? "text-slate-500" : "text-slate-400"}>•</span>
          <span>{event.cefr_level}</span>
        </span>
      </td>

      {/* Tarih & Saat */}
      <td className="px-3 py-2.5 whitespace-nowrap">
        <div className="flex flex-col gap-1">
          <div
            className={`text-xs font-medium ${
              isDark ? "text-slate-200" : "text-slate-800"
            }`}
          >
            {formattedLocalTime || t("events_soon", "Yakında")}
            <span className={`ml-1.5 text-[11px] ${isDark ? "text-slate-400" : "text-slate-500"}`}>
              • {event.duration_minutes} {t("events_min_short", "dk")}
            </span>
          </div>
          {!isClosed && countdown.countdownText && (
            <div className="w-fit">
              <SessionCountdownBadge countdown={countdown} compact />
            </div>
          )}
        </div>
      </td>

      {/* Organizatör */}
      <td className="px-3 py-2.5 whitespace-nowrap">
        <div className="flex items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (event.host_id) {
                onHostClick?.(event.host_id, hostDisplayName, event.host_avatar_url);
              }
            }}
            className={`font-semibold max-w-[140px] truncate text-left ${
              onHostClick ? "cursor-pointer hover:underline" : ""
            } ${isDark ? "text-slate-200" : "text-slate-800"}`}
            title={hostDisplayName}
          >
            {hostDisplayName}
          </button>
          <span
            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md border font-mono text-[10px] font-bold shrink-0 ${
              isDark
                ? "bg-amber-500/10 border-amber-500/30 text-amber-300"
                : "bg-amber-50 border-amber-300 text-amber-800"
            }`}
          >
            ★ {ratingVal.toFixed(1)}
          </span>
        </div>
      </td>

      {/* Kontenjan */}
      <td className="px-3 py-2.5 whitespace-nowrap min-w-[100px]">
        <div className="flex flex-col gap-1">
          <span
            className={`text-xs font-mono font-bold ${
              isDark ? "text-slate-200" : "text-slate-800"
            }`}
          >
            {liveSpeakerCount}/{maxSpeakers}
          </span>
          <div
            className={`w-20 h-1.5 rounded-full overflow-hidden ${
              isDark ? "bg-slate-800" : "bg-slate-200"
            }`}
          >
            <div
              className={`h-full rounded-full bg-gradient-to-r ${meta.progressClass}`}
              style={{ width: `${Math.max(4, fillPercent)}%` }}
            />
          </div>
        </div>
      </td>

      {/* Ücret */}
      <td className="px-3 py-2.5 whitespace-nowrap">
        <span
          className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-extrabold ${
            hasActiveTicketOrRegistration
              ? isDark
                ? "bg-emerald-500/20 border-emerald-400/55 text-emerald-200"
                : "bg-emerald-100 border-emerald-400 text-emerald-900"
              : isPaid
              ? isDark
                ? "bg-amber-500/20 border-amber-400/55 text-amber-200"
                : "bg-amber-100 border-amber-400 text-amber-900"
              : isDark
              ? "bg-emerald-500/15 border-emerald-400/50 text-emerald-200"
              : "bg-emerald-100 border-emerald-400 text-emerald-900"
          }`}
        >
          {hasActiveTicketOrRegistration
            ? t("event_ticket_active_badge", "✓ Biletin Aktif")
            : isPaid
            ? `${event.price} ${event.currency}`
            : t("events_badge_free", "Ücretsiz")}
        </span>
      </td>

      {/* İşlem */}
      <td className="px-3.5 py-2.5 whitespace-nowrap text-right">
        <div className="inline-flex items-center justify-end gap-1.5">
          {!isClosed && !isEventHost && !hasActiveTicketOrRegistration && isRoomFull ? (
            <button
              type="button"
              disabled
              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-not-allowed opacity-80 ${
                isDark
                  ? "bg-rose-950/40 border-rose-500/40 text-rose-300"
                  : "bg-rose-100 border-rose-300 text-rose-700"
              }`}
            >
              <Lock className="w-3 h-3" />
              <span>{t("events_room_full_btn", "Oda Dolu")}</span>
            </button>
          ) : (
            <Link
              href={detailHref}
              className={`px-3 py-1.5 rounded-lg text-white text-[11px] font-bold inline-flex items-center gap-1 transition active:scale-[0.98] ${
                hasActiveTicketOrRegistration
                  ? "bg-emerald-600 hover:bg-emerald-500"
                  : "bg-indigo-600 hover:bg-indigo-500"
              }`}
            >
              <span>
                {isEventHost
                  ? isLive
                    ? t("event_return_room_btn", "Odaya Dön")
                    : t("event_start_btn", "Başlat")
                  : hasActiveTicketOrRegistration
                  ? t("event_rejoin_room_btn", "Kulübe Dön")
                  : t("event_join_btn", "Katıl")}
              </span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          )}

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
                  ? t("event_fav_remove", "Favori & Takvimden Çıkar")
                  : t("event_fav_add", "Favoriye & Takvime Ekle")
              }
              className={`inline-flex items-center justify-center gap-0.5 h-7 px-2 rounded-lg border transition cursor-pointer disabled:opacity-60 ${
                addedToCalendar
                  ? isDark
                    ? "bg-amber-500/20 border-amber-400 text-amber-300"
                    : "bg-amber-100 border-amber-400 text-amber-800"
                  : isDark
                  ? "bg-slate-800 hover:bg-amber-500/15 border-slate-700 hover:border-amber-400/60 text-slate-400 hover:text-amber-300"
                  : "bg-white hover:bg-amber-50 border-slate-300 hover:border-amber-400 text-slate-500 hover:text-amber-700"
              }`}
            >
              {addingCalendar ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : addedToCalendar ? (
                <>
                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                  <Check className="w-2.5 h-2.5 stroke-[3]" />
                </>
              ) : (
                <Star className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}

export default function EventTableView({
  events,
  onCalendarToggle,
  onCalendarError,
  onHostClick,
}: EventTableViewProps) {
  const { t } = useLanguage();
  const { isDark } = useAppTheme();

  return (
    <div
      className={`overflow-x-auto rounded-2xl border shadow-sm ${
        isDark
          ? "border-slate-800 bg-slate-900/60"
          : "border-slate-200 bg-white"
      }`}
    >
      <table className="w-full text-left border-collapse">
        <thead>
          <tr
            className={`text-[11px] font-extrabold uppercase tracking-wider ${
              isDark
                ? "bg-slate-950/70 text-slate-400"
                : "bg-slate-50 text-slate-600"
            }`}
          >
            <th className="px-3.5 py-2.5">{t("events_col_club", "Kulüp")}</th>
            <th className="px-3 py-2.5 whitespace-nowrap">
              {t("events_col_level", "Dil / Seviye")}
            </th>
            <th className="px-3 py-2.5 whitespace-nowrap">
              {t("events_col_time", "Tarih & Saat")}
            </th>
            <th className="px-3 py-2.5 whitespace-nowrap">
              {t("events_col_host", "Organizatör")}
            </th>
            <th className="px-3 py-2.5 whitespace-nowrap">
              {t("events_col_spots", "Kontenjan")}
            </th>
            <th className="px-3 py-2.5 whitespace-nowrap">
              {t("events_col_price", "Ücret")}
            </th>
            <th className="px-3.5 py-2.5 text-right whitespace-nowrap">
              {t("events_col_action", "İşlem")}
            </th>
          </tr>
        </thead>
        <tbody>
          {events.map((ev) => (
            <EventTableRow
              key={`row-${ev.id}`}
              event={ev}
              onCalendarToggle={onCalendarToggle}
              onCalendarError={onCalendarError}
              onHostClick={onHostClick}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}
