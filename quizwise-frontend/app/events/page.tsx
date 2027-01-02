"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  Plus,
  Search,
  Sparkles,
  Clock,
  X,
  RefreshCw,
  Compass,
  Crown,
  Lock,
  Globe2,
  Copy,
  Check,
  Trash2,
  Rocket,
  Calendar,
  Loader2,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Star,
  LayoutGrid,
  List,
  ChevronLeft,
  ChevronRight,
  Users,
  MessageSquareText,
} from "lucide-react";
import { API_BASE } from "../config";
import { useAuth, getAuthToken } from "../context/AuthContext";
import { useProfile } from "../context/ProfileContext";
import { useLanguage } from "../context/LanguageContext";
import { useAppTheme } from "../context/ThemeContext";
import EventCard from "./components/EventCard";
import EventTableView from "./components/EventTableView";
import HostHistoryModal from "./components/HostHistoryModal";
import CreateEventModal from "./components/CreateEventModal";
import CreateClassModal from "../components/classroom/CreateClassModal";
import PayoutSetupModal from "../components/classroom/PayoutSetupModal";
import ProUpgradeModal from "../components/classroom/ProUpgradeModal";

// Takvim & Arşiv (32+ geçmiş kayıt ve 7 günlük ızgara) yalnızca sekme tıklandığında lazy-load edilir
const ClassroomTimelineView = dynamic(
  () => import("../components/classroom/ClassroomTimelineView"),
  {
    ssr: false,
    loading: () => (
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 py-4">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-44 rounded-3xl border border-slate-800/70 bg-slate-900/50 animate-pulse p-5 space-y-3"
          >
            <div className="h-4 w-28 rounded-full bg-slate-800" />
            <div className="h-5 w-3/4 rounded-lg bg-slate-800" />
            <div className="h-10 w-full rounded-xl bg-slate-800 mt-6" />
          </div>
        ))}
      </div>
    ),
  }
);
import {
  CefrBand,
  EVENT_AGE_GROUPS,
  EVENT_CLUB_LANGUAGES,
  EVENT_TOPIC_TAGS,
  EVENT_TOPIC_TAG_MAP,
  SUBJECT_CATEGORIES,
  resolveSubjectCategory,
  EventAgeGroup,
  EventItem,
  EventTimeFilter,
  EventTopicTag,
  cancelManagedEvent,
  fetchDiscoverEvents,
  fetchMyManagedEvents,
  formatLocalEventDateTime,
  formatLocalEventClock,
  isEventTrulyLive,
} from "./types";
import { getEffectiveTimezone } from "../utils/countries";
import { normalizeAvatarUrl } from "../utils/avatarHelper";
import {
  useSessionCountdown,
  SessionCountdownBadge,
} from "../components/shared/SessionCountdownGate";

interface ManagedClubCardProps {
  ev: EventItem;
  isDark: boolean;
  language: string;
  timeZone: string;
  currentUserId?: string;
  currentUserName?: string;
  currentUserAvatarUrl?: string | null;
  isCopied: boolean;
  isCancelling: boolean;
  onCopyInvite: (ev: EventItem) => void;
  onCancelClub: (ev: EventItem) => void;
  t: (key: string, fallback?: string) => string;
}

function ManagedClubCard({
  ev,
  isDark,
  language,
  timeZone,
  currentUserId,
  currentUserName,
  currentUserAvatarUrl,
  isCopied,
  isCancelling,
  onCopyInvite,
  onCancelClub,
  t,
}: ManagedClubCardProps) {
  const isDraft = ev.visibility_status === "draft_invite_only";
  const isLive = isEventTrulyLive(ev);
  const [showAgenda, setShowAgenda] = useState(false);
  const [hostAvatarError, setHostAvatarError] = useState(false);

  useEffect(() => {
    setHostAvatarError(false);
  }, [ev.host_avatar_url, currentUserAvatarUrl]);
  const speakerCount = Number(ev.speaker_count || 0);
  const maxParticipants = Number(ev.max_participants || 12);
  const listenerCount = Number(ev.listener_count || 0);
  const localClock = formatLocalEventClock(ev.scheduled_at, language, timeZone);
  const totalReg = Number(
    ev.total_attendees ??
      (Number(ev.speaker_count || 0) + Number(ev.listener_count || 0))
  );
  const localTime = formatLocalEventDateTime(ev.scheduled_at, language, timeZone);
  const roomHref = `/events/${encodeURIComponent(ev.invite_slug || ev.id)}`;
  const isPaid = Number(ev.price || 0) > 0;

  const countdown = useSessionCountdown({
    scheduledAt: ev.scheduled_at,
    durationMinutes: ev.duration_minutes || 45,
    isHost: true,
    isLive,
  });

  const clubBadgeMeta =
    ev.club_type === "reading"
      ? {
          emoji: "📖",
          label: t("events_type_reading", "Okuma Kulübü"),
          cls: isDark
            ? "bg-emerald-500/15 border-emerald-400/45 text-emerald-300"
            : "bg-emerald-100 border-emerald-300 text-emerald-900",
        }
      : ev.club_type === "writing"
      ? {
          emoji: "✍️",
          label: t("events_type_writing", "Yazma Kulübü"),
          cls: isDark
            ? "bg-amber-500/15 border-amber-400/45 text-amber-300"
            : "bg-amber-100 border-amber-300 text-amber-900",
        }
      : ev.club_type === "custom"
      ? {
          emoji: "🎯",
          label: ev.custom_club_type?.trim() || t("events_type_custom", "Özel Kulüp"),
          cls: isDark
            ? "bg-fuchsia-500/15 border-fuchsia-400/45 text-fuchsia-300"
            : "bg-fuchsia-100 border-fuchsia-300 text-fuchsia-900",
        }
      : {
          emoji: "🎙️",
          label: t("events_type_speaking", "Konuşma Kulübü"),
          cls: isDark
            ? "bg-indigo-500/15 border-indigo-400/45 text-indigo-300"
            : "bg-indigo-100 border-indigo-300 text-indigo-900",
        };

  return (
    <div
      className={`p-4 rounded-2xl border transition flex flex-col justify-between gap-3 ${
        isDark
          ? "bg-slate-900/90 border-slate-800 hover:border-indigo-500/50 text-slate-100 shadow-md"
          : "bg-white border-slate-300 hover:border-indigo-400 text-slate-900 shadow-xs"
      }`}
    >
      <div className="space-y-2">
        {/* Üst Rozet Satırı: Durum + Dil/CEFR */}
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          {isLive ? (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-black animate-pulse ${
                isDark
                  ? "bg-rose-500/20 border-rose-500/50 text-rose-300"
                  : "bg-rose-100 border-rose-300 text-rose-700"
              }`}
            >
              🔴 {t("events_time_live", "Şu An Canlı")}
            </span>
          ) : isDraft ? (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                isDark
                  ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
                  : "bg-amber-100 border-amber-300 text-amber-800"
              }`}
            >
              <Lock className="w-3 h-3" />
              <span>
                {t("events_status_draft", "Davete Özel")} • {Math.min(totalReg, 2)}/2{" "}
                {t("events_status_registered_short", "Kayıt")}
              </span>
            </span>
          ) : (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                isDark
                  ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                  : "bg-emerald-100 border-emerald-300 text-emerald-800"
              }`}
            >
              <Globe2 className="w-3 h-3" />
              <span>
                📅 {t("events_badge_scheduled", "Planlandı")}
                {localClock ? ` • ${localClock}` : ""}
              </span>
            </span>
          )}

          <span
            className={`px-2 py-0.5 rounded-full border text-[10px] font-mono font-bold ${
              isDark
                ? "bg-slate-950 border-slate-800 text-slate-300"
                : "bg-slate-100 border-slate-300 text-slate-700"
            }`}
          >
            {ev.target_lang} • {ev.cefr_level}
          </span>
        </div>

        {/* Kulüp Türü & Ücret Durumu Rozetleri */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[10px] font-extrabold ${clubBadgeMeta.cls}`}
          >
            <span>{clubBadgeMeta.emoji}</span>
            <span>{clubBadgeMeta.label}</span>
          </span>

          {isPaid ? (
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[10px] font-extrabold ${
                isDark
                  ? "bg-amber-500/20 border-amber-400/55 text-amber-200"
                  : "bg-amber-100 border-amber-400 text-amber-900"
              }`}
            >
              <span>
                💰 {ev.price} {ev.currency} • {t("events_badge_paid", "Ücretli")}
              </span>
            </span>
          ) : (
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[10px] font-extrabold ${
                isDark
                  ? "bg-emerald-500/15 border-emerald-400/50 text-emerald-200"
                  : "bg-emerald-100 border-emerald-400 text-emerald-900"
              }`}
            >
              <span>🟢 {t("events_badge_free", "Ücretsiz")}</span>
            </span>
          )}

          <span
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[10px] font-extrabold ${
              isDark
                ? "bg-emerald-500/15 border-emerald-500/45 text-emerald-300"
                : "bg-emerald-50 border-emerald-300 text-emerald-800"
            }`}
          >
            <span>{t("cal_in_my_calendar_badge", "✓ Takviminde")}</span>
          </span>

          {ev.age_group && ev.age_group !== "all" && (() => {
            const agMeta = EVENT_AGE_GROUPS.find((a) => a.value === ev.age_group);
            if (!agMeta) return null;
            return (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-extrabold ${
                  isDark
                    ? "bg-sky-500/15 border-sky-400/45 text-sky-200"
                    : "bg-sky-100 border-sky-300 text-sky-900"
                }`}
              >
                {agMeta.emoji} {agMeta.shortBadge}
              </span>
            );
          })()}

          {ev.topic_tag && ev.topic_tag !== "general" && (() => {
            const tagMeta = EVENT_TOPIC_TAG_MAP[ev.topic_tag];
            if (!tagMeta) return null;
            return (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-extrabold ${
                  isDark
                    ? "bg-violet-500/15 border-violet-400/45 text-violet-200"
                    : "bg-violet-100 border-violet-300 text-violet-900"
                }`}
              >
                {tagMeta.emoji} {t(tagMeta.labelKey, tagMeta.fallback)}
              </span>
            );
          })()}
        </div>

        <h3
          className={`text-sm font-bold line-clamp-1 ${
            isDark ? "text-white" : "text-slate-900"
          }`}
        >
          {ev.title}
        </h3>

        {ev.description && (
          <p
            className={`text-xs line-clamp-2 leading-relaxed ${
              isDark ? "text-slate-300" : "text-slate-600"
            }`}
          >
            {ev.description}
          </p>
        )}

        <div
          className={`flex flex-wrap items-center gap-2 text-[11px] ${
            isDark ? "text-slate-400" : "text-slate-600"
          }`}
        >
          <Calendar
            className={`w-3.5 h-3.5 shrink-0 ${
              isDark ? "text-indigo-400" : "text-indigo-600"
            }`}
          />
          <span>{localTime || t("events_soon", "Yakında")}</span>
          <span>•</span>
          <span>
            {ev.duration_minutes} {t("events_min_short", "dk")}
          </span>
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold whitespace-nowrap ${
              speakerCount >= maxParticipants
                ? isDark
                  ? "bg-rose-500/15 border-rose-500/35 text-rose-300"
                  : "bg-rose-50 border-rose-300 text-rose-800"
                : isDark
                ? "bg-slate-800/80 border-slate-700 text-slate-200"
                : "bg-slate-100 border-slate-300 text-slate-800"
            }`}
          >
            <Users className="w-3 h-3 shrink-0" />
            <span>
              {speakerCount} / {maxParticipants}
              {(speakerCount >= maxParticipants || listenerCount > 0) && listenerCount > 0
                ? ` (+${listenerCount} ${t("events_listeners_short", "dinleyici")})`
                : ""}
            </span>
          </span>
          {ev.is_recurring && (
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

        {(() => {
          const isSelfManaged = Boolean(
            !currentUserId ||
              !ev.host_id ||
              ev.host_id.toLowerCase() === currentUserId.toLowerCase()
          );
          const resolvedHostName = (
            ev.host_name ||
            ev.host_username ||
            (isSelfManaged ? currentUserName : "") ||
            t("events_default_host", "Organizatör")
          ).trim();
          const nameParts = resolvedHostName.split(/\s+/).filter(Boolean);
          const hostInitials = ev.host_initials
            ? ev.host_initials.slice(0, 2).toUpperCase()
            : nameParts.length >= 2
            ? `${nameParts[0][0]}${nameParts[1][0]}`.toUpperCase()
            : resolvedHostName.slice(0, 2).toUpperCase();
          const resolvedAvatarUrl = !hostAvatarError
            ? normalizeAvatarUrl(
                ev.host_avatar_url || (isSelfManaged ? currentUserAvatarUrl : null)
              )
            : null;
          const hostedCount = Number(ev.host_completed_events_count || 0);

          return (
            <div className="flex items-center gap-2 min-w-0">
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
                      console.warn("[ManagedClubCard] Avatar load failed:", {
                        eventId: ev.id,
                        hostName: resolvedHostName,
                        url: resolvedAvatarUrl,
                      });
                      setHostAvatarError(true);
                    }}
                  />
                ) : (
                  hostInitials
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0 text-xs">
                <span className="font-semibold text-slate-900 dark:text-white truncate">
                  {resolvedHostName}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  {hostedCount > 0
                    ? `• ${hostedCount} ${t("events_hosted_count", "Oturum Yönetti")}`
                    : `• ${t("events_new_host_badge", "✨ Yeni Ev Sahibi")}`}
                </span>
              </div>
            </div>
          );
        })()}

        {Array.isArray(ev.discussion_prompts) && ev.discussion_prompts.length > 0 && (
          <div className="space-y-1.5 pt-0.5">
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
                {ev.discussion_prompts.slice(0, 3).map((prompt, idx) => (
                  <li key={`${ev.id}-mp-${idx}`} className="leading-snug">
                    {prompt}
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}

        {countdown.countdownText && (
          <SessionCountdownBadge countdown={countdown} compact />
        )}
      </div>

      {/* 3 Hızlı Aksiyon Butonu: Odaya Gir (60 dk hazırlık kilidi) / Davet Linki / İptal Et */}
      <div
        className={`flex flex-wrap items-center gap-1.5 pt-2 border-t ${
          isDark ? "border-slate-800/80" : "border-slate-200"
        }`}
      >
        {countdown.isLocked ? (
          <button
            type="button"
            disabled
            className={`flex-1 py-2 px-2.5 rounded-xl border text-[10px] font-bold flex items-center justify-center gap-1 cursor-not-allowed opacity-85 min-w-0 ${
              isDark
                ? "bg-slate-800/80 border-slate-700 text-slate-400"
                : "bg-slate-200 border-slate-300 text-slate-500"
            }`}
          >
            <Lock className="w-3 h-3 shrink-0" />
            <span className="truncate">{countdown.lockLabel}</span>
          </button>
        ) : (
          <Link
            href={roomHref}
            className="flex-1 py-2 px-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-black flex items-center justify-center gap-1 transition whitespace-nowrap"
          >
            <Rocket className="w-3.5 h-3.5" />
            <span>
              🚀{" "}
              {isLive
                ? t("event_return_room_btn", "Odaya Dön")
                : t("event_start_btn", "Etkinliği Başlat")}
            </span>
          </Link>
        )}

        <button
          type="button"
          onClick={() => onCopyInvite(ev)}
          className={`py-2 px-2.5 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap ${
            isCopied
              ? isDark
                ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300"
                : "bg-emerald-100 border-emerald-400 text-emerald-800"
              : isDark
              ? "bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200"
              : "bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-900"
          }`}
        >
          {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          <span>
            {isCopied
              ? t("ev_lobby_copied_short", "Kopyalandı!")
              : t("events_btn_invite_link", "Davet Linki")}
          </span>
        </button>

        <button
          type="button"
          disabled={isCancelling}
          onClick={() => onCancelClub(ev)}
          title={t("events_btn_cancel_club", "İptal Et")}
          className={`py-2 px-2.5 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 transition cursor-pointer disabled:opacity-50 whitespace-nowrap ${
            isDark
              ? "bg-rose-500/10 hover:bg-rose-500/25 border-rose-500/35 text-rose-300"
              : "bg-rose-50 hover:bg-rose-100 border-rose-300 text-rose-700"
          }`}
        >
          {isCancelling ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Trash2 className="w-3.5 h-3.5" />
          )}
          <span>
            {isCancelling
              ? t("events_cancelling", "İptal ediliyor...")
              : t("events_btn_cancel_club", "İptal Et")}
          </span>
        </button>
      </div>
    </div>
  );
}

export default function EventsDiscoverPage() {
  const { user, tier, isGuest, openRegistrationGate, openProUpgradeModal, refreshQuotaProfile } = useAuth();
  const { userProfile } = useProfile();
  const { t, language } = useLanguage();
  const { isDark } = useAppTheme();
  const currentUserId = String(user?.id || userProfile?.id || "").trim();

  useEffect(() => {
    if (user && !isGuest) {
      void refreshQuotaProfile();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, isGuest]);

  const monthlyClubsLimit = user?.monthlyClubsLimit ?? 1;
  const monthlyClubsUsed = Math.max(0, Number(user?.monthlyClubsJoined ?? 0));
  const monthlyClubsRemaining = Math.max(0, monthlyClubsLimit - monthlyClubsUsed);

  const clubTypeOptions: Array<{ value: "all" | "speaking" | "reading" | "writing" | "custom"; label: string }> = [
    { value: "all", label: t("events_filter_all", "Tümü") },
    { value: "speaking", label: `🎙️ ${t("events_type_speaking_short", "Konuşma")}` },
    { value: "reading", label: `📖 ${t("events_type_reading_short", "Okuma")}` },
    { value: "writing", label: `✍️ ${t("events_type_writing_short", "Yazma")}` },
    { value: "custom", label: `🎯 ${t("events_type_custom_short", "Özel / Diğer")}` },
  ];

  const targetLangOptions = [
    { value: "ALL", label: `🌐 ${t("events_filter_all_club_langs", "Kulüp Dili: Tümü")}` },
    ...EVENT_CLUB_LANGUAGES.map((l) => ({
      value: l.code,
      label: `${l.flag} ${l.label} (${l.code})`,
    })),
  ];

  const cefrOptions: Array<{ value: CefrBand; label: string }> = [
    { value: "ALL", label: t("events_all_levels", "Tüm Seviyeler") },
    { value: "A1-A2", label: "A1-A2" },
    { value: "B1-B2", label: "B1-B2" },
    { value: "C1-C2", label: "C1-C2" },
  ];

  const timeFilterOptions: Array<{ value: EventTimeFilter; label: string }> = [
    { value: "all", label: t("events_filter_all", "Tümü") },
    { value: "live", label: `🔴 ${t("events_time_live", "Şu An Canlı")}` },
    { value: "today", label: `🔥 ${t("events_time_today", "Bugün")}` },
    { value: "week", label: t("events_time_week", "Bu Hafta") },
  ];

  // Kullanıcının profil ülkesine bağlı etkin saat dilimi (seçili değilse tarayıcı saat dilimi)
  const effectiveTimezone = useMemo(
    () => getEffectiveTimezone(userProfile?.country_code),
    [userProfile?.country_code]
  );
  const [userTimeZone, setUserTimeZone] = useState<string>("UTC");
  useEffect(() => {
    setUserTimeZone(effectiveTimezone);
  }, [effectiveTimezone]);

  // Akıllı Filtre Durumları (CEFR varsayılan olarak her zaman ALL / Tüm Seviyeler başlar)
  const [clubType, setClubType] = useState<"all" | "speaking" | "reading" | "writing" | "custom">("all");
  const [subjectCategoryFilter, setSubjectCategoryFilter] = useState<string>("all");
  const [targetLang, setTargetLang] = useState<string>("ALL");
  const [cefrLevel, setCefrLevel] = useState<CefrBand>("ALL");
  const [ageGroupFilter, setAgeGroupFilter] = useState<EventAgeGroup>("all");
  const [topicTagFilter, setTopicTagFilter] = useState<EventTopicTag>("general");
  const paidSessionsEnabled = process.env.NEXT_PUBLIC_PAID_SESSIONS_ENABLED === "true";
  const [onlyFree, setOnlyFree] = useState<boolean>(false);
  const [onlyPaid, setOnlyPaid] = useState<boolean>(false);
  const [hasSpots, setHasSpots] = useState<boolean>(false);
  const [maxDuration, setMaxDuration] = useState<number | null>(null);
  const [timeFilter, setTimeFilter] = useState<EventTimeFilter>("all");
  const [searchInput, setSearchInput] = useState<string>("");
  const [debouncedSearch, setDebouncedSearch] = useState<string>("");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);
  const ITEMS_PER_PAGE = 10;
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Görünüm tercihini mount sonrası localStorage'dan yükle (SSR hydration güvenli)
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("vocaship_events_view");
      if (saved === "grid" || saved === "list") {
        setViewMode(saved);
      }
    } catch {}
  }, []);

  const handleSetViewMode = useCallback((mode: "grid" | "list") => {
    setViewMode(mode);
    try {
      window.localStorage.setItem("vocaship_events_view", mode);
    } catch {}
  }, []);

  const handleSetClubScope = useCallback((scope: "discover" | "favorites" | "managed" | "past") => {
    setClubScope(scope);
    setCurrentPage(1);
  }, []);

  // Filtre veya arama değiştiğinde sayfalama 1. sayfaya dönsün
  useEffect(() => {
    setCurrentPage(1);
  }, [
    clubType,
    targetLang,
    cefrLevel,
    ageGroupFilter,
    topicTagFilter,
    onlyFree,
    onlyPaid,
    hasSpots,
    maxDuration,
    timeFilter,
    debouncedSearch,
  ]);

  // Arama girdisi debounce (250ms)
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Vitrin Verileri & Yönettiğim Kulüpler
  const [myEvents, setMyEvents] = useState<EventItem[]>([]);
  const [maxManagedQuota, setMaxManagedQuota] = useState<number>(3);
  const [copiedManagedId, setCopiedManagedId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const [recommended, setRecommended] = useState<EventItem[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [favoriteEvents, setFavoriteEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [calendarToast, setCalendarToast] = useState<{
    type: "error" | "success";
    message: string;
  } | null>(null);

  // Ana Görünüm Sekmesi: 'clubs' (Kulüpler Vitrini) | 'calendar' (Takvim & Arşiv)
  const [activeTab, setActiveTab] = useState<"clubs" | "calendar">("clubs");
  // Kulüp Kapsam Sekmesi: 'discover' | 'favorites' | 'managed' | 'past'
  const [clubScope, setClubScope] = useState<"discover" | "favorites" | "managed" | "past">("discover");
  const [pastEvents, setPastEvents] = useState<any[]>([]);
  const [pastTotal, setPastTotal] = useState<number>(0);
  const [pastLoading, setPastLoading] = useState<boolean>(false);
  const [hostHistoryTarget, setHostHistoryTarget] = useState<{
    hostId: string;
    hostName?: string;
    hostAvatarUrl?: string | null;
  } | null>(null);
  const openHostHistory = useCallback(
    (hostId: string, hostName?: string, hostAvatarUrl?: string | null) => {
      if (!hostId) return;
      setHostHistoryTarget({ hostId, hostName, hostAvatarUrl });
    },
    []
  );
  const [timelineRefreshKey, setTimelineRefreshKey] = useState<number>(0);
  const [timelineTotalCount, setTimelineTotalCount] = useState<number | null>(null);

  // PRO Yetki Kontrolü (Takvim boş saatinden Yeni Sınıf açarken kullanılır)
  const isUserPro =
    user?.role === "admin" ||
    user?.planTier === "pro" ||
    userProfile?.planTier === "pro" ||
    userProfile?.plan_tier === "pro" ||
    Boolean(user?.isPro) ||
    (Boolean(userProfile?.is_pro) &&
      userProfile?.plan_tier !== "free" &&
      userProfile?.planTier !== "free");

  // Geçmiş / Tamamlanan Kulüpler (GET /api/v1/events/past)
  useEffect(() => {
    if (clubScope !== "past") return;
    const controller = new AbortController();
    setPastLoading(true);
    const params = new URLSearchParams();
    if (targetLang && targetLang !== "ALL") params.set("target_lang", targetLang);
    if (cefrLevel && cefrLevel !== "ALL") params.set("cefr_level", cefrLevel);
    if (clubType && clubType !== "all") params.set("club_type", clubType);
    if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
    params.set("limit", "40");
    params.set("offset", "0");

    const cleanBase = API_BASE.replace(/\/+$/, "");
    fetch(`${cleanBase}/api/v1/events/past?${params.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (controller.signal.aborted) return;
        setPastEvents(Array.isArray(data?.events) ? data.events : []);
        setPastTotal(Number(data?.total || 0));
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setPastLoading(false);
      });
    return () => controller.abort();
  }, [clubScope, targetLang, cefrLevel, clubType, debouncedSearch]);

  // Modal Durumları (Kulüp Oluşturma & Takvimden Yeni Sınıf Oluşturma)
  const [isCreateModalOpen, setIsCreateModalOpen] = useState<boolean>(false);
  const [prefilledEventSlotIso, setPrefilledEventSlotIso] = useState<string | null>(null);
  const [showCreateClassModal, setShowCreateClassModal] = useState<boolean>(false);
  const [prefilledClassSlotIso, setPrefilledClassSlotIso] = useState<string | null>(null);
  const [showPayoutModal, setShowPayoutModal] = useState<boolean>(false);
  const [payoutRefreshKey, setPayoutRefreshKey] = useState<number>(0);
  const [showProClassModal, setShowProClassModal] = useState<boolean>(false);

  const activeAbortRef = useRef<AbortController | null>(null);
  const fetchSeqRef = useRef<number>(0);

  // Stale-while-revalidate: sayfa açılışında son önbelleğe alınan kulüp listesini anında göster
  const eventsCacheKey = useMemo(
    () => `vocaship_events_cache_v1_${currentUserId || "anon"}`,
    [currentUserId]
  );

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(eventsCacheKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        ts?: number;
        events?: EventItem[];
        recommended?: EventItem[];
        favorite_events?: EventItem[];
        my_events?: EventItem[];
        max_active?: number;
      };
      // 10 dakikadan taze önbellek varsa kartları hemen göster (arka planda tazelenecek)
      if (parsed?.ts && Date.now() - parsed.ts < 10 * 60 * 1000 && Array.isArray(parsed.events)) {
        setEvents(parsed.events);
        if (Array.isArray(parsed.recommended)) setRecommended(parsed.recommended);
        if (Array.isArray(parsed.favorite_events)) setFavoriteEvents(parsed.favorite_events);
        if (Array.isArray(parsed.my_events)) setMyEvents(parsed.my_events);
        if (typeof parsed.max_active === "number") setMaxManagedQuota(parsed.max_active);
        setLoading(false);
      }
    } catch {}
  }, [eventsCacheKey]);

  const loadClubsData = useCallback(async () => {
    // Önceki devam eden isteği iptal et
    if (activeAbortRef.current) {
      activeAbortRef.current.abort();
    }
    const controller = new AbortController();
    activeAbortRef.current = controller;
    const mySeq = ++fetchSeqRef.current;
    const timeoutHandle = setTimeout(() => controller.abort(), 10000);

    const hasFiltersActive =
      clubType !== "all" ||
      targetLang !== "ALL" ||
      cefrLevel !== "ALL" ||
      ageGroupFilter !== "all" ||
      topicTagFilter !== "general" ||
      onlyFree ||
      onlyPaid ||
      hasSpots ||
      maxDuration !== null ||
      timeFilter !== "all" ||
      Boolean(debouncedSearch);

    // İlk yüklemede önbellek yoksa skeleton göster; varsa arka planda sessizce tazele
    setErrorMsg(null);
    setLoading((prev) => (prev ? true : false));

    const discoverPromise = fetchDiscoverEvents(
      {
        target_lang: targetLang,
        cefr_level: cefrLevel,
        club_type: clubType,
        time_filter: timeFilter,
        age_group: ageGroupFilter,
        topic_tag: topicTagFilter,
        only_free: onlyFree,
        price_filter: onlyFree ? "free" : onlyPaid ? "paid" : "all",
        has_spots: hasSpots,
        max_duration: maxDuration,
        search: debouncedSearch,
        user_id: currentUserId || undefined,
      },
      controller.signal
    ).then((discoverResult) => {
      if (fetchSeqRef.current !== mySeq) return discoverResult;
      const nextRec = discoverResult.recommended.slice(0, 5);
      const nextEvents = discoverResult.events;
      const nextFavs = Array.isArray(discoverResult.favorite_events)
        ? discoverResult.favorite_events
        : discoverResult.events.filter(
            (ev) =>
              Boolean(ev.in_calendar ?? ev.is_favorite) &&
              (!currentUserId || ev.host_id.toLowerCase() !== currentUserId.toLowerCase())
          );

      setRecommended(nextRec);
      setEvents(nextEvents);
      setFavoriteEvents(nextFavs);
      if (currentUserId && Array.isArray(discoverResult.my_events)) {
        setMyEvents((prev) => (prev.length > 0 ? prev : discoverResult.my_events || []));
      } else if (!currentUserId) {
        setMyEvents([]);
      }
      // Ana kulüp listesi gelir gelmez skeleton'ı hemen kapat (ikincil veriler bloklamasın)
      setLoading(false);

      if (!hasFiltersActive) {
        try {
          window.localStorage.setItem(
            eventsCacheKey,
            JSON.stringify({
              ts: Date.now(),
              events: nextEvents,
              recommended: nextRec,
              favorite_events: nextFavs,
              my_events: discoverResult.my_events || [],
            })
          );
        } catch {}
      }
      return discoverResult;
    });

    const managedPromise = currentUserId
      ? fetchMyManagedEvents(currentUserId, controller.signal).then((managedResult) => {
          if (fetchSeqRef.current !== mySeq) return managedResult;
          setMyEvents(managedResult.events);
          setMaxManagedQuota(managedResult.max_active || 3);
          return managedResult;
        })
      : Promise.resolve(null);

    try {
      const results = await Promise.allSettled([discoverPromise, managedPromise]);
      if (fetchSeqRef.current !== mySeq) return;

      const discoverOutcome = results[0];
      if (discoverOutcome.status === "rejected") {
        const err = discoverOutcome.reason;
        const isAbort = err?.name === "AbortError";
        console.warn("[EventsPage] Keşif verisi alınamadı:", err);
        setEvents((prev) => {
          if (prev.length === 0) {
            setErrorMsg(
              isAbort
                ? t("events_timeout_error", "Sunucu yanıtı zaman aşımına uğradı. Lütfen tekrar deneyin.")
                : t("events_load_error", "Kulüpler şu an yüklenemedi. Lütfen birazdan tekrar deneyin.")
            );
          }
          return prev;
        });
      }
    } finally {
      clearTimeout(timeoutHandle);
      if (fetchSeqRef.current === mySeq) {
        setLoading(false);
      }
    }
  }, [targetLang, cefrLevel, clubType, timeFilter, ageGroupFilter, topicTagFilter, onlyFree, onlyPaid, hasSpots, maxDuration, debouncedSearch, currentUserId, eventsCacheKey, t]);

  useEffect(() => {
    void loadClubsData();
    return () => {
      if (activeAbortRef.current) {
        activeAbortRef.current.abort();
      }
    };
  }, [loadClubsData]);

  const handleCopyManagedInvite = async (ev: EventItem) => {
    if (typeof window === "undefined") return;
    const shareUrl = `${window.location.origin}/events/${encodeURIComponent(
      ev.invite_slug || ev.id
    )}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedManagedId(ev.id);
      setTimeout(() => {
        setCopiedManagedId((prev) => (prev === ev.id ? null : prev));
      }, 2200);
    } catch {}
  };

  const handleCancelManagedClub = async (ev: EventItem) => {
    if (!currentUserId || cancellingId) return;
    if (typeof window !== "undefined") {
      const confirmed = window.confirm(
        t(
          "events_cancel_confirm",
          "Bu kulübü iptal edip aktif kotanızdan düşürmek istiyor musunuz?"
        )
      );
      if (!confirmed) return;
    }
    setCancellingId(ev.id);
    try {
      const token = getAuthToken();
      const ok = await cancelManagedEvent(ev.id, currentUserId, token);
      if (ok) {
        await loadClubsData();
        setTimelineRefreshKey((k) => k + 1);
      }
    } finally {
      setCancellingId(null);
    }
  };

  const handleTimelineLoaded = useCallback(
    ({ activeCount, archiveCount }: { activeCount: number; archiveCount: number }) => {
      setTimelineTotalCount(activeCount + archiveCount);
    },
    []
  );

  const handleEventCalendarToggle = useCallback(
    (eventId: string, nextInCalendar: boolean, toggledEvent?: EventItem) => {
      const updateList = (list: EventItem[]) =>
        list.map((item) =>
          item.id === eventId
            ? { ...item, in_calendar: nextInCalendar, is_favorite: nextInCalendar }
            : item
        );
      setEvents((prev) => updateList(prev));
      setRecommended((prev) => updateList(prev));
      setFavoriteEvents((prev) => {
        if (!nextInCalendar) {
          return prev.filter((item) => item.id !== eventId);
        }
        const existing = prev.find((item) => item.id === eventId);
        if (existing) {
          return prev.map((item) =>
            item.id === eventId ? { ...item, in_calendar: true, is_favorite: true } : item
          );
        }
        if (toggledEvent) {
          return [{ ...toggledEvent, in_calendar: true, is_favorite: true }, ...prev];
        }
        return prev;
      });
      setTimelineRefreshKey((k) => k + 1);
    },
    []
  );

  const showCalendarError = useCallback((message: string) => {
    setCalendarToast({ type: "error", message });
  }, []);

  useEffect(() => {
    if (!calendarToast) return;
    const timer = setTimeout(() => setCalendarToast(null), 4500);
    return () => clearTimeout(timer);
  }, [calendarToast]);

  // Kartlardan veya Takvim & Arşiv modalından Favori/Takvim değiştiğinde her iki görünümü anında senkronize et
  useEffect(() => {
    const onScheduleUpdated = () => {
      setTimelineRefreshKey((k) => k + 1);
    };
    const onCalendarToggled = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{ eventId?: string; inCalendar?: boolean; event?: EventItem }>
      ).detail;
      if (detail?.eventId && typeof detail.inCalendar === "boolean") {
        handleEventCalendarToggle(detail.eventId, detail.inCalendar, detail.event);
      }
    };
    const onCalendarError = (ev: Event) => {
      const detail = (ev as CustomEvent<{ message?: string }>).detail;
      if (detail?.message) {
        setCalendarToast({ type: "error", message: detail.message });
      }
    };
    window.addEventListener("vocaship-schedule-updated", onScheduleUpdated);
    window.addEventListener("vocaship-event-calendar-toggled", onCalendarToggled);
    window.addEventListener("vocaship-event-calendar-error", onCalendarError);
    return () => {
      window.removeEventListener("vocaship-schedule-updated", onScheduleUpdated);
      window.removeEventListener("vocaship-event-calendar-toggled", onCalendarToggled);
      window.removeEventListener("vocaship-event-calendar-error", onCalendarError);
    };
  }, [handleEventCalendarToggle]);

  const handleOpenCreateClub = () => {
    if (!user && isGuest) {
      openRegistrationGate(
        t(
          "events_reg_gate_create",
          "Yeni bir kulüp açmak için ücretsiz hesabını oluşturup PRO'ya geçebilirsin."
        )
      );
      return;
    }
    setPrefilledEventSlotIso(null);
    setIsCreateModalOpen(true);
  };

  const activePillFilterCount =
    (clubType !== "all" ? 1 : 0) +
    (subjectCategoryFilter !== "all" ? 1 : 0) +
    (targetLang !== "ALL" ? 1 : 0) +
    (cefrLevel !== "ALL" ? 1 : 0) +
    (ageGroupFilter !== "all" ? 1 : 0) +
    (topicTagFilter !== "general" ? 1 : 0) +
    (onlyFree ? 1 : 0) +
    (onlyPaid ? 1 : 0) +
    (hasSpots ? 1 : 0) +
    (maxDuration !== null ? 1 : 0) +
    (timeFilter !== "all" ? 1 : 0);

  const hasActiveFilters = activePillFilterCount > 0 || Boolean(debouncedSearch);

  const resetFilters = () => {
    setClubType("all");
    setSubjectCategoryFilter("all");
    setTargetLang("ALL");
    setCefrLevel("ALL");
    setAgeGroupFilter("all");
    setTopicTagFilter("general");
    setOnlyFree(false);
    setOnlyPaid(false);
    setHasSpots(false);
    setMaxDuration(null);
    setTimeFilter("all");
    setSearchInput("");
    setDebouncedSearch("");
  };

  // Kullanıcının kendi aktif/taslak kulüplerini (My Managed Clubs) birleştir ve kapalıları dışla
  const closedStatuses = new Set(["completed", "cancelled", "expired", "no_show"]);
  const managedHostEvents = useMemo(() => {
    if (!currentUserId) return [];
    const uidLower = currentUserId.toLowerCase();
    const map = new Map<string, EventItem>();
    for (const ev of myEvents) {
      const st = String(ev.visibility_status || "").toLowerCase();
      if (!closedStatuses.has(st)) {
        map.set(ev.id, ev);
      }
    }
    for (const ev of events) {
      const st = String(ev.visibility_status || "").toLowerCase();
      if (ev.host_id?.toLowerCase() === uidLower && !closedStatuses.has(st) && !map.has(ev.id)) {
        map.set(ev.id, ev);
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      String(b.created_at || b.scheduled_at || "").localeCompare(
        String(a.created_at || a.scheduled_at || "")
      )
    );
  }, [myEvents, events, currentUserId]);

  // Aktif Favori kulüpler (host_id != user_id && in_calendar && kapalı olmayanlar)
  const favoriteActiveEvents = useMemo(() => {
    const uidLower = currentUserId.toLowerCase();
    const map = new Map<string, EventItem>();
    for (const ev of favoriteEvents) {
      const st = String(ev.visibility_status || "").toLowerCase();
      if (closedStatuses.has(st)) continue;
      if (uidLower && ev.host_id?.toLowerCase() === uidLower) continue;
      if (ev.in_calendar === false && ev.is_favorite === false) continue;
      map.set(ev.id, { ...ev, in_calendar: true, is_favorite: true });
    }
    for (const ev of events) {
      const st = String(ev.visibility_status || "").toLowerCase();
      if (closedStatuses.has(st)) continue;
      if (uidLower && ev.host_id?.toLowerCase() === uidLower) continue;
      if (ev.in_calendar || ev.is_favorite) {
        if (!map.has(ev.id)) {
          map.set(ev.id, { ...ev, in_calendar: true, is_favorite: true });
        }
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      String(a.scheduled_at || "").localeCompare(String(b.scheduled_at || ""))
    );
  }, [favoriteEvents, events, currentUserId]);

  // Organizatörün kendi kulüpleri sadece "Yönettiğim Kulüpler" panelinde görünsün;
  // All Active Clubs sayacı ve vitrini yalnızca halka açık (draft olmayan) diğer kulüpleri göstersin
  const filteredRecommended = recommended.filter((ev) => {
    const st = String(ev.visibility_status || "").toLowerCase();
    if (st === "draft_invite_only" || closedStatuses.has(st)) return false;
    return !currentUserId || ev.host_id.toLowerCase() !== currentUserId.toLowerCase();
  });
  const filteredEvents = useMemo(() => {
    const closed = new Set(["completed", "cancelled", "expired", "no_show"]);
    return events.filter((ev) => {
      const st = String(ev.visibility_status || "").toLowerCase();
      if (st === "draft_invite_only" || closed.has(st)) return false;
      if (currentUserId && ev.host_id.toLowerCase() === currentUserId.toLowerCase()) return false;
      if (subjectCategoryFilter !== "all") {
        const resolved = resolveSubjectCategory(ev.subject_category);
        if (!resolved || resolved.value !== subjectCategoryFilter) return false;
      }
      return true;
    });
  }, [events, currentUserId, subjectCategoryFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredEvents.length / ITEMS_PER_PAGE));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedEvents = useMemo(() => {
    const start = (safeCurrentPage - 1) * ITEMS_PER_PAGE;
    return filteredEvents.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredEvents, safeCurrentPage]);

  return (
    <div
      className={`min-h-screen transition-colors pt-3 pb-10 px-4 sm:px-6 lg:px-8 selection:bg-indigo-500 selection:text-white ${
        isDark ? "bg-[#0B0F19] text-slate-100" : "bg-[#dce3ec] text-slate-900"
      }`}
    >
      <div className="max-w-[1440px] mx-auto space-y-3">
        {/* =================================================================== */}
        {/* SATIR 1-2: MOBİLDE KOMPAKT 2 SATIR • MASAÜSTÜNDE TEK SATIR          */}
        {/* =================================================================== */}
        <div className="flex flex-col gap-2.5 md:flex-row md:flex-wrap md:items-center md:justify-between py-1">
          {/* Mobil Satır 1: Başlık + Saat Dilimi Alt Metni | Sağda Kompakt + Oluştur */}
          <div className="flex items-center justify-between gap-2 w-full md:w-auto min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-8 h-8 rounded-xl border flex items-center justify-center text-base shadow-inner shrink-0 ${
                  isDark
                    ? "bg-indigo-600/20 border-indigo-500/35"
                    : "bg-indigo-100 border-indigo-300"
                }`}
              >
                🌍
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <h1
                    className={`text-lg sm:text-xl font-black tracking-tight whitespace-nowrap truncate ${
                      isDark ? "text-white" : "text-slate-900"
                    }`}
                  >
                    {t("events_page_title", "Küresel Kulüpler")}
                  </h1>

                  <span
                    className={`hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-mono font-semibold whitespace-nowrap shrink-0 ${
                      isDark
                        ? "bg-slate-900 border-slate-800 text-slate-300"
                        : "bg-[#f8fafc] border-slate-300 text-slate-700 shadow-xs"
                    }`}
                  >
                    <Clock className={`w-3 h-3 ${isDark ? "text-emerald-400" : "text-emerald-600"}`} />
                    <span>{userTimeZone}</span>
                  </span>

                  {user && tier === "free" && (
                    <button
                      type="button"
                      onClick={() => {
                        if (monthlyClubsRemaining <= 0) {
                          openProUpgradeModal(
                            t(
                              "events_monthly_quota_exhausted_msg",
                              "Bu ayki ücretsiz kulüp hakkınızı (1/1) kullandınız. Sınırsız kulüp katılımı için PRO'ya geçin."
                            )
                          );
                        }
                      }}
                      title={t(
                        "events_monthly_quota_tooltip",
                        "Ücretsiz planda ayda 1 ücretsiz kulübe katılabilirsiniz. PRO ile sınırsızdır."
                      )}
                      className={`hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-bold transition whitespace-nowrap shrink-0 ${
                        monthlyClubsRemaining > 0
                          ? isDark
                            ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                            : "bg-emerald-100 border-emerald-300 text-emerald-800"
                          : isDark
                          ? "bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/45 text-amber-300 cursor-pointer"
                          : "bg-amber-100 hover:bg-amber-200 border-amber-400 text-amber-900 cursor-pointer"
                      }`}
                    >
                      <span>
                        🎟️ {monthlyClubsRemaining}/{monthlyClubsLimit}
                      </span>
                    </button>
                  )}
                </div>

                {/* Mobil Saat Dilimi Alt Metni */}
                <p className="md:hidden text-[11px] font-mono text-slate-500 leading-tight truncate flex items-center gap-1.5">
                  <span>{userTimeZone}</span>
                  {user && tier === "free" && (
                    <span className="font-sans font-bold text-emerald-600 dark:text-emerald-400">
                      • 🎟️ {monthlyClubsRemaining}/{monthlyClubsLimit}
                    </span>
                  )}
                </p>
              </div>
            </div>

            {/* Mobil Kompakt + Create Butonu */}
            <button
              type="button"
              onClick={handleOpenCreateClub}
              className="md:hidden px-3 py-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-xs font-bold flex items-center justify-center gap-1 shadow-md shadow-indigo-600/25 transition active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>{t("events_btn_create_short", "Oluştur")}</span>
            </button>
          </div>

          {/* Mobil Satır 2: [ Kulüpler | Takvim & Arşiv ] (flex-1) + Yenile (↻) */}
          <div className="flex items-center gap-2 w-full md:w-auto shrink-0">
            <div
              className={`grid grid-cols-2 flex-1 md:flex-none md:inline-flex items-center p-0.5 rounded-xl border text-xs font-bold ${
                isDark
                  ? "bg-slate-900/90 border-slate-800"
                  : "bg-[#f8fafc] border-slate-300 shadow-xs"
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setActiveTab("clubs");
                  void loadClubsData();
                }}
                className={`px-2.5 md:px-3 py-1.5 rounded-lg transition cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
                  activeTab === "clubs"
                    ? "bg-indigo-600 text-white shadow-sm shadow-indigo-600/30"
                    : isDark
                    ? "text-slate-400 hover:text-white"
                    : "text-slate-600 hover:text-slate-950"
                }`}
              >
                <span>🌍 {t("nav_clubs", "Kulüpler")}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono leading-none ${
                    activeTab === "clubs"
                      ? "bg-white/20 text-white"
                      : isDark
                      ? "bg-slate-800 text-slate-300"
                      : "bg-slate-200 text-slate-700"
                  }`}
                >
                  {myEvents.length + filteredEvents.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab("calendar");
                  setTimelineRefreshKey((k) => k + 1);
                }}
                className={`px-2.5 md:px-3 py-1.5 rounded-lg transition cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
                  activeTab === "calendar"
                    ? "bg-indigo-600 text-white shadow-sm shadow-indigo-600/30"
                    : isDark
                    ? "text-slate-400 hover:text-white"
                    : "text-slate-600 hover:text-slate-950"
                }`}
              >
                <span>📅 {t("classroom_tab_calendar", "Takvim & Arşiv")}</span>
                {timelineTotalCount !== null && (
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono leading-none ${
                      activeTab === "calendar"
                        ? "bg-white/20 text-white"
                        : isDark
                        ? "bg-slate-800 text-slate-300"
                        : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {timelineTotalCount}
                  </span>
                )}
              </button>
            </div>

            {/* Mobil Yenile Butonu */}
            <button
              type="button"
              onClick={() => {
                if (activeTab === "calendar") {
                  setTimelineRefreshKey((k) => k + 1);
                } else {
                  void loadClubsData();
                }
              }}
              disabled={loading}
              title={t("events_refresh_list", "Listeyi Yenile")}
              className={`md:hidden p-2 rounded-xl border transition cursor-pointer disabled:opacity-50 shrink-0 ${
                isDark
                  ? "bg-slate-900 hover:bg-slate-800 border-slate-800 text-slate-300 hover:text-white"
                  : "bg-[#f8fafc] hover:bg-white border-slate-300 text-slate-700 hover:text-slate-900 shadow-xs"
              }`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-indigo-500" : ""}`} />
            </button>
          </div>

          {/* Masaüstü Sağ: Yenile + Yeni Kulüp Aç */}
          <div className="hidden md:flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (activeTab === "calendar") {
                  setTimelineRefreshKey((k) => k + 1);
                } else {
                  void loadClubsData();
                }
              }}
              disabled={loading}
              title={t("events_refresh_list", "Listeyi Yenile")}
              className={`p-2 rounded-xl border transition cursor-pointer disabled:opacity-50 ${
                isDark
                  ? "bg-slate-900 hover:bg-slate-800 border-slate-800 text-slate-300 hover:text-white"
                  : "bg-[#f8fafc] hover:bg-white border-slate-300 text-slate-700 hover:text-slate-900 shadow-xs"
              }`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-indigo-500" : ""}`} />
            </button>

            <button
              type="button"
              onClick={handleOpenCreateClub}
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-md shadow-indigo-600/25 transition active:scale-95 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>{t("events_btn_create", "Yeni Kulüp Aç").replace(/^\+\s*/, "")}</span>
            </button>
          </div>
        </div>

        {activeTab === "calendar" ? (
          <div className="animate-in fade-in duration-200">
            <ClassroomTimelineView
              userId={currentUserId}
              refreshTrigger={timelineRefreshKey}
              onTimelineLoaded={handleTimelineLoaded}
              onCreateFromSlot={(isoUtcString) => {
                if (!user && isGuest) {
                  openRegistrationGate(
                    t(
                      "cls_reg_gate",
                      "Sınıfa katılmak veya kendi sınıfını oluşturmak için ücretsiz hesabını oluştur."
                    )
                  );
                  return;
                }
                setPrefilledClassSlotIso(isoUtcString);
                if (!isUserPro) {
                  setShowProClassModal(true);
                } else {
                  setShowCreateClassModal(true);
                }
              }}
              onCreateEventFromSlot={(isoUtcString) => {
                if (!user && isGuest) {
                  openRegistrationGate(
                    t(
                      "events_reg_gate_create",
                      "Yeni bir kulüp açmak için ücretsiz hesabını oluşturup PRO'ya geçebilirsin."
                    )
                  );
                  return;
                }
                setPrefilledEventSlotIso(isoUtcString);
                setIsCreateModalOpen(true);
              }}
            />
          </div>
        ) : (
        <>

        {/* =================================================================== */}
        {/* SATIR 3-4: KAPSAM SEKMELERİ + ARAMA ÇUBUĞU + (MASAÜSTÜ) KART/LİSTE    */}
        {/* =================================================================== */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2">
          <div
            className={`flex items-center w-full md:w-auto md:inline-flex gap-1 p-0.5 rounded-xl border max-w-full shrink-0 ${
              isDark
                ? "bg-slate-900/90 border-slate-800"
                : "bg-[#f8fafc] border-slate-300 shadow-xs"
            }`}
          >
            <button
              type="button"
              onClick={() => handleSetClubScope("discover")}
              className={`flex-auto md:flex-none px-2 md:px-3 py-1.5 rounded-lg text-[11px] md:text-xs font-bold inline-flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap ${
                clubScope === "discover"
                  ? "bg-indigo-600 text-white shadow-sm shadow-indigo-600/30"
                  : isDark
                  ? "text-slate-300 hover:text-white hover:bg-slate-800/70"
                  : "text-slate-700 hover:text-slate-950 hover:bg-slate-100"
              }`}
            >
              <span className="hidden sm:inline">✨</span>
              <span>{t("events_tab_discover", "Keşfet")}</span>
            </button>

            <button
              type="button"
              onClick={() => handleSetClubScope("favorites")}
              className={`flex-auto md:flex-none px-2 md:px-3 py-1.5 rounded-lg text-[11px] md:text-xs font-bold inline-flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap ${
                clubScope === "favorites"
                  ? "bg-amber-500 text-slate-950 shadow-sm shadow-amber-500/30"
                  : isDark
                  ? "text-slate-300 hover:text-white hover:bg-slate-800/70"
                  : "text-slate-700 hover:text-slate-950 hover:bg-slate-100"
              }`}
            >
              <span className="hidden sm:inline">⭐</span>
              <span>
                {t("events_tab_favorites", "Favorilerim")} ({favoriteActiveEvents.length})
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleSetClubScope("managed")}
              className={`flex-auto md:flex-none px-2 md:px-3 py-1.5 rounded-lg text-[11px] md:text-xs font-bold inline-flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap ${
                clubScope === "managed"
                  ? "bg-violet-600 text-white shadow-sm shadow-violet-600/30"
                  : isDark
                  ? "text-slate-300 hover:text-white hover:bg-slate-800/70"
                  : "text-slate-700 hover:text-slate-950 hover:bg-slate-100"
              }`}
            >
              <span className="hidden sm:inline">👑</span>
              <span>
                {t("events_tab_managed", "Yönettiğim")} ({managedHostEvents.length}/{maxManagedQuota})
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleSetClubScope("past")}
              className={`flex-auto md:flex-none px-2 md:px-3 py-1.5 rounded-lg text-[11px] md:text-xs font-bold inline-flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap ${
                clubScope === "past"
                  ? "bg-emerald-600 text-white shadow-sm shadow-emerald-600/30"
                  : isDark
                  ? "text-slate-300 hover:text-white hover:bg-slate-800/70"
                  : "text-slate-700 hover:text-slate-950 hover:bg-slate-100"
              }`}
            >
              <span className="hidden sm:inline">🕒</span>
              <span>{t("events_tab_past", "Geçmiş")}</span>
            </button>
          </div>

          {(clubScope === "discover" || clubScope === "past") && (
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <div className="relative flex-1 min-w-0">
                <Search
                  className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${
                    isDark ? "text-slate-400" : "text-slate-500"
                  }`}
                />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder={t("events_search_placeholder", "Konu, başlık veya organizatör ara...")}
                  className={`w-full pl-8 pr-8 py-1.5 rounded-xl border focus:border-indigo-500 text-xs focus:outline-none transition ${
                    isDark
                      ? "bg-slate-950 border-slate-800 text-slate-100 placeholder-slate-500"
                      : "bg-white border-slate-300 text-slate-900 placeholder-slate-400"
                  }`}
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => setSearchInput("")}
                    className={`absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer ${
                      isDark ? "text-slate-500 hover:text-white" : "text-slate-400 hover:text-slate-900"
                    }`}
                    aria-label={t("events_clear_search", "Aramayı temizle")}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setMobileFiltersOpen((prev) => !prev)}
                aria-expanded={mobileFiltersOpen}
                className={`md:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold shrink-0 transition cursor-pointer ${
                  mobileFiltersOpen || activePillFilterCount > 0
                    ? "bg-indigo-600 border-indigo-500 text-white shadow-sm"
                    : isDark
                    ? "bg-slate-950 border-slate-800 text-slate-200 hover:bg-slate-900"
                    : "bg-white border-slate-300 text-slate-800 hover:bg-slate-50"
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                <span>{t("events_filter_toggle", "Filtrele")}</span>
                {activePillFilterCount > 0 && (
                  <span className="px-1.5 rounded-full bg-white/20 text-[10px] font-mono font-black">
                    {activePillFilterCount}
                  </span>
                )}
              </button>
            </div>
          )}

          {(clubScope === "discover" ||
            (clubScope === "favorites" && favoriteActiveEvents.length > 0)) && (
            <div
              className={`hidden md:inline-flex items-center rounded-xl border p-0.5 shrink-0 self-end lg:self-auto ml-auto lg:ml-0 ${
                isDark
                  ? "bg-slate-950/80 border-slate-800"
                  : "bg-slate-100 border-slate-300"
              }`}
            >
              <button
                type="button"
                onClick={() => handleSetViewMode("grid")}
                aria-pressed={viewMode === "grid"}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap ${
                  viewMode === "grid"
                    ? isDark
                      ? "bg-indigo-600 text-white shadow-xs"
                      : "bg-white text-indigo-700 shadow-xs"
                    : isDark
                    ? "text-slate-400 hover:text-slate-200"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>{t("events_view_grid", "Kartlar")}</span>
              </button>
              <button
                type="button"
                onClick={() => handleSetViewMode("list")}
                aria-pressed={viewMode === "list"}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap ${
                  viewMode === "list"
                    ? isDark
                      ? "bg-indigo-600 text-white shadow-xs"
                      : "bg-white text-indigo-700 shadow-xs"
                    : isDark
                    ? "text-slate-400 hover:text-slate-200"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>{t("events_view_list", "Liste")}</span>
              </button>
            </div>
          )}
        </div>

        {/* =================================================================== */}
        {/* FAVORİLERİM SEKMESİ                                                 */}
        {/* =================================================================== */}
        {clubScope === "favorites" ? (
          <section className="space-y-4 animate-in fade-in duration-200">
            {favoriteActiveEvents.length === 0 ? (
              <div
                className={`py-14 px-6 rounded-3xl border text-center space-y-4 ${
                  isDark
                    ? "bg-slate-900/90 border-slate-800 shadow-xl"
                    : "bg-[#f8fafc] border-slate-300 shadow-sm"
                }`}
              >
                <div
                  className={`w-16 h-16 mx-auto rounded-3xl border flex items-center justify-center ${
                    isDark
                      ? "bg-amber-500/15 border-amber-500/35 text-amber-300"
                      : "bg-amber-100 border-amber-300 text-amber-600"
                  }`}
                >
                  <Star className="w-8 h-8" />
                </div>
                <p
                  className={`max-w-md mx-auto text-xs sm:text-sm leading-relaxed ${
                    isDark ? "text-slate-300" : "text-slate-700"
                  }`}
                >
                  {t(
                    "events_favorites_empty",
                    "Henüz favori kulübün yok. Vitrindeki kulüplerde 'Favoriye & Takvime Ekle'ye tıklayarak buraya ve takvimine ekleyebilirsin."
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => handleSetClubScope("discover")}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-bold transition cursor-pointer shadow-md shadow-indigo-600/25"
                >
                  ✨ {t("events_favorites_browse_btn", "Kulüpleri Keşfet")}
                </button>
              </div>
            ) : viewMode === "list" ? (
              <EventTableView
                events={favoriteActiveEvents}
                onCalendarToggle={handleEventCalendarToggle}
                onCalendarError={showCalendarError}
                onHostClick={openHostHistory}
              />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
                {favoriteActiveEvents.map((ev) => (
                  <EventCard
                    key={`fav-tab-${ev.id}`}
                    event={ev}
                    onCalendarToggle={handleEventCalendarToggle}
                    onCalendarError={showCalendarError}
                    onHostClick={openHostHistory}
                  />
                ))}
              </div>
            )}
          </section>
        ) : clubScope === "past" ? (
          /* ================================================================= */
          /* HERKESE AÇIK GEÇMİŞ / TAMAMLANAN KULÜPLER SEKMESİ                 */
          /* ================================================================= */
          <section className="space-y-3 animate-in fade-in duration-200">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={clubType}
                  onChange={(e) => setClubType(e.target.value as any)}
                  className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold ${
                    isDark ? "bg-slate-950 border-slate-800 text-slate-200" : "bg-white border-slate-300 text-slate-800"
                  }`}
                >
                  <option value="all">{t("events_type_all", "Tüm Türler")}</option>
                  <option value="speaking">🎙️ {t("events_type_speaking", "Konuşma Kulübü")}</option>
                  <option value="reading">📖 {t("events_type_reading", "Okuma Kulübü")}</option>
                  <option value="writing">✍️ {t("events_type_writing", "Yazma Kulübü")}</option>
                  <option value="custom">🎯 {t("events_type_custom_short", "Özel / Diğer")}</option>
                </select>
                <select
                  value={targetLang}
                  onChange={(e) => setTargetLang(e.target.value)}
                  className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold ${
                    isDark ? "bg-slate-950 border-slate-800 text-slate-200" : "bg-white border-slate-300 text-slate-800"
                  }`}
                >
                  <option value="ALL">{t("events_lang_all", "Tüm Diller")}</option>
                  {["EN", "TR", "DE", "ES", "FR", "IT", "RU"].map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
                <select
                  value={cefrLevel}
                  onChange={(e) => setCefrLevel(e.target.value as any)}
                  className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold ${
                    isDark ? "bg-slate-950 border-slate-800 text-slate-200" : "bg-white border-slate-300 text-slate-800"
                  }`}
                >
                  <option value="ALL">{t("events_level_all", "Tüm Seviyeler")}</option>
                  {["A1-A2", "B1-B2", "C1-C2"].map((lv) => (
                    <option key={lv} value={lv}>
                      {lv}
                    </option>
                  ))}
                </select>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                {pastTotal} {t("events_status_completed", "Tamamlandı")}
              </span>
            </div>

            {pastLoading ? (
              <div className="py-12 flex justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
              </div>
            ) : pastEvents.length === 0 ? (
              <div
                className={`py-14 px-6 rounded-3xl border text-center text-xs sm:text-sm ${
                  isDark
                    ? "bg-slate-900/90 border-slate-800 text-slate-400"
                    : "bg-white border-slate-300 text-slate-600"
                }`}
              >
                {t("events_past_empty", "Henüz tamamlanmış kulüp yok.")}
              </div>
            ) : (
              <div
                className={`overflow-x-auto rounded-2xl border shadow-sm ${
                  isDark ? "border-slate-800 bg-slate-900/70" : "border-slate-200 bg-white"
                }`}
              >
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr
                      className={`text-[11px] font-extrabold uppercase tracking-wider ${
                        isDark ? "bg-slate-950/70 text-slate-400" : "bg-slate-50 text-slate-600"
                      }`}
                    >
                      <th className="px-3.5 py-2.5">{t("events_col_club", "Kulüp")}</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">{t("events_col_level", "Dil / Seviye")}</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">{t("events_col_time", "Tarih & Süre")}</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">{t("events_col_host", "Organizatör")}</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">{t("events_participants_count", "Katılım")}</th>
                      <th className="px-3.5 py-2.5 text-right whitespace-nowrap">{t("events_col_status", "Durum")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/40 dark:divide-slate-800/60">
                    {pastEvents.map((ev) => {
                      const hName =
                        ev.host_name || ev.host_username || t("events_default_host", "Organizatör");
                      const hParts = String(hName).trim().split(/\s+/).filter(Boolean);
                      const hInitials = ev.host_initials
                        ? String(ev.host_initials).slice(0, 2).toUpperCase()
                        : hParts.length >= 2
                        ? `${hParts[0][0]}${hParts[1][0]}`.toUpperCase()
                        : String(hName).slice(0, 2).toUpperCase();
                      const hAvatar = normalizeAvatarUrl(ev.host_avatar_url);
                      const typeEmoji =
                        ev.club_type === "reading"
                          ? "📖"
                          : ev.club_type === "writing"
                          ? "✍️"
                          : ev.club_type === "custom"
                          ? "🎯"
                          : "🎙️";
                      return (
                        <tr
                          key={`past-${ev.id}`}
                          className={isDark ? "hover:bg-slate-800/40" : "hover:bg-slate-50"}
                        >
                          <td className="px-3.5 py-2.5 font-semibold text-slate-900 dark:text-white max-w-[260px]">
                            <div className="truncate">
                              {typeEmoji} {ev.title}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[11px]">
                            {ev.target_lang} • {ev.cefr_level}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap text-slate-600 dark:text-slate-300">
                            {formatLocalEventDateTime(ev.scheduled_at, language, userTimeZone)} •{" "}
                            {ev.duration_minutes} {t("events_min_short", "dk")}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openHostHistory(ev.host_id, hName, hAvatar)}
                              className="inline-flex items-center gap-2 cursor-pointer hover:underline"
                            >
                              <span
                                className={`w-6 h-6 rounded-full overflow-hidden shrink-0 border flex items-center justify-center text-[9px] font-bold uppercase ${
                                  isDark
                                    ? "bg-slate-800 border-slate-700 text-indigo-300"
                                    : "bg-indigo-100 border-indigo-200 text-indigo-700"
                                }`}
                              >
                                {hAvatar ? (
                                  <img
                                    src={hAvatar}
                                    alt={hName}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  hInitials
                                )}
                              </span>
                              <span className="font-semibold text-slate-900 dark:text-white truncate max-w-[140px]">
                                {hName}
                              </span>
                              {ev.avg_rating !== null && ev.avg_rating !== undefined && (
                                <span className="font-mono text-[10px] text-amber-600 dark:text-amber-300">
                                  ★ {Number(ev.avg_rating).toFixed(1)}
                                </span>
                              )}
                            </button>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[11px]">
                            {ev.speaker_count}/{ev.max_participants}
                          </td>
                          <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                              {t("events_status_completed", "Tamamlandı")}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ) : clubScope === "managed" ? (
          /* ================================================================= */
          /* YÖNETTİĞİM KULÜPLER SEKMESİ                                       */
          /* ================================================================= */
          <section className="space-y-4 animate-in fade-in duration-200">
            {/* Organizatör İtibarı Özet Kartı (5 oy eşiği + Süper Organizatör ilerleme çubuğu) */}
            {currentUserId && (() => {
              const hostSample = managedHostEvents[0];
              const rawAvg = Number(hostSample?.host_rating);
              const hostAvg = Number.isFinite(rawAvg) && rawAvg > 0 ? rawAvg : 0;
              const rawCount = Number(hostSample?.host_rating_count);
              const hostCount = Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 0;
              const isNewHost = hostCount < 5;
              const isSuperHost = hostCount >= 20 && hostAvg >= 4.7;
              const remainingToStar = Math.max(0, 5 - hostCount);
              const remainingToSuper = Math.max(0, 20 - hostCount);
              const progressPct = isNewHost
                ? Math.min(100, Math.round((hostCount / 5) * 100))
                : isSuperHost
                ? 100
                : Math.min(100, Math.round((hostCount / 20) * 100));

              return (
                <div
                  className={`p-4 rounded-2xl border space-y-2.5 ${
                    isDark
                      ? isSuperHost
                        ? "bg-amber-950/30 border-amber-400/45 text-amber-100"
                        : isNewHost
                        ? "bg-indigo-950/35 border-indigo-400/30 text-indigo-100"
                        : "bg-emerald-950/25 border-emerald-500/35 text-emerald-100"
                      : isSuperHost
                      ? "bg-amber-50 border-amber-300 text-amber-950"
                      : isNewHost
                      ? "bg-indigo-50 border-indigo-300 text-indigo-950"
                      : "bg-emerald-50 border-emerald-300 text-emerald-950"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-[10px] font-black uppercase tracking-wider opacity-75">
                        {t("events_host_reputation_title", "Organizatör İtibarı")}
                      </div>
                      <div className="text-xs sm:text-sm font-black flex items-center gap-1.5 flex-wrap">
                        <Crown className="w-4 h-4 shrink-0 text-amber-400" />
                        <span>
                          {isSuperHost
                            ? t(
                                "events_managed_super_host",
                                "🏆 {avg} • Süper Organizatör ({count} değerlendirme)"
                              )
                                .replace("{avg}", hostAvg.toFixed(1))
                                .replace("{count}", String(hostCount))
                            : isNewHost
                            ? t(
                                "events_managed_new_host",
                                "Yeni Ev Sahibi • {count}/5 değerlendirme"
                              ).replace("{count}", String(hostCount))
                            : t(
                                "events_managed_trusted_host",
                                "⭐ {avg} • Güvenilir Ev Sahibi ({count} değerlendirme)"
                              )
                                .replace("{avg}", hostAvg.toFixed(1))
                                .replace("{count}", String(hostCount))}
                        </span>
                      </div>
                    </div>

                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-black bg-slate-950/40 border border-white/10 shrink-0">
                      {isNewHost ? `${hostCount}/5` : isSuperHost ? "20+ ★" : `${hostCount}/20`}
                    </span>
                  </div>

                  {/* İlerleme Çubuğu */}
                  <div className="w-full h-1.5 rounded-full bg-slate-950/40 dark:bg-slate-800/80 overflow-hidden">
                    <div
                      style={{ width: `${progressPct}%` }}
                      className={`h-full rounded-full transition-all duration-300 ${
                        isSuperHost
                          ? "bg-gradient-to-r from-amber-400 to-yellow-300"
                          : isNewHost
                          ? "bg-gradient-to-r from-indigo-500 to-violet-400"
                          : "bg-gradient-to-r from-emerald-400 to-amber-400"
                      }`}
                    />
                  </div>

                  {isNewHost && (
                    <p className="text-[11px] opacity-85 leading-snug">
                      {t(
                        "events_managed_new_host_hint",
                        "Vitrinde yıldızınızın açılması için {remaining} geçerli katılımcı oyu kaldı."
                      ).replace("{remaining}", String(remainingToStar))}
                    </p>
                  )}
                  {!isNewHost && !isSuperHost && (
                    <p className="text-[11px] opacity-85 leading-snug">
                      {t(
                        "events_managed_super_goal",
                        "Süper Organizatör hedefine {remaining} oy kaldı (20+ oy, 4.7+ puan)."
                      ).replace("{remaining}", String(remainingToSuper))}
                    </p>
                  )}

                  <p className="text-[10px] opacity-70 leading-snug">
                    {t(
                      "events_managed_rolling_note",
                      "Puanınız güncel performansınızı yansıtması için son 20 oturumdaki geçerli katılımcı oyları üzerinden hesaplanır."
                    )}
                  </p>

                  {/* En Çok Alınan İlk 3 Pozitif Etiket */}
                  {(() => {
                    const tagMap = hostSample?.host_rating_tags || {};
                    const tagLabels: Record<string, string> = {
                      on_time: t("ev_tag_on_time", "⏰ Zamanında başladı"),
                      welcoming: t("ev_tag_welcoming", "🤝 Sıcak ortam"),
                      engaging_topic: t("ev_tag_engaging_topic", "💡 İlgi çekici konu"),
                      balanced_turns: t("ev_tag_balanced_turns", "🎙️ Dengeli söz hakkı"),
                      helpful_feedback: t("ev_tag_helpful_feedback", "🎯 Faydalı geri bildirim"),
                    };
                    const topThree = Object.entries(tagMap)
                      .filter(([k, v]) => k in tagLabels && Number(v) > 0)
                      .sort((a, b) => Number(b[1]) - Number(a[1]))
                      .slice(0, 3);
                    if (topThree.length === 0) return null;
                    return (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {topThree.map(([key, count]) => (
                          <span
                            key={key}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              isDark
                                ? "bg-slate-950/60 border-white/15 text-slate-100"
                                : "bg-white/80 border-slate-300 text-slate-800"
                            }`}
                          >
                            {tagLabels[key]} ({Number(count)})
                          </span>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              );
            })()}
            {loading && managedHostEvents.length === 0 && currentUserId ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 animate-pulse">
                {[1, 2].map((sk) => (
                  <div
                    key={sk}
                    className={`h-40 rounded-2xl border p-4 flex flex-col justify-between ${
                      isDark ? "bg-slate-900/70 border-slate-800" : "bg-white border-slate-200"
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className={`h-4 w-28 rounded-full ${isDark ? "bg-slate-800" : "bg-slate-200"}`} />
                      <div className={`h-5 w-3/4 rounded-lg ${isDark ? "bg-slate-800" : "bg-slate-200"}`} />
                      <div className={`h-3.5 w-1/2 rounded ${isDark ? "bg-slate-800" : "bg-slate-200"}`} />
                    </div>
                    <div className="flex gap-2">
                      <div className={`h-8 flex-1 rounded-xl ${isDark ? "bg-slate-800" : "bg-slate-200"}`} />
                      <div className={`h-8 w-20 rounded-xl ${isDark ? "bg-slate-800" : "bg-slate-200"}`} />
                    </div>
                  </div>
                ))}
              </div>
            ) : managedHostEvents.length === 0 ? (
              <div
                className={`py-14 px-6 rounded-3xl border text-center space-y-4 ${
                  isDark
                    ? "bg-slate-900/90 border-slate-800 shadow-xl"
                    : "bg-[#f8fafc] border-slate-300 shadow-sm"
                }`}
              >
                <div
                  className={`w-16 h-16 mx-auto rounded-3xl border flex items-center justify-center ${
                    isDark
                      ? "bg-violet-500/15 border-violet-500/35 text-violet-300"
                      : "bg-violet-100 border-violet-300 text-violet-600"
                  }`}
                >
                  <Crown className="w-8 h-8" />
                </div>
                <p
                  className={`max-w-md mx-auto text-xs sm:text-sm leading-relaxed ${
                    isDark ? "text-slate-300" : "text-slate-700"
                  }`}
                >
                  {t(
                    "events_managed_empty",
                    "Henüz açtığın aktif bir kulüp yok. Kendi kulübünü oluşturup topluluğu yönetmeye başlayabilirsin."
                  )}
                </p>
                <button
                  type="button"
                  onClick={handleOpenCreateClub}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-xs sm:text-sm font-black inline-flex items-center gap-2 shadow-lg shadow-indigo-600/30 transition active:scale-95 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{t("events_btn_create", "Yeni Kulüp Aç").replace(/^\+\s*/, "")}</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {managedHostEvents.map((ev) => (
                  <ManagedClubCard
                    key={`managed-${ev.id}`}
                    ev={ev}
                    isDark={isDark}
                    language={language}
                    timeZone={userTimeZone}
                    currentUserId={currentUserId}
                    currentUserName={
                      userProfile?.full_name ||
                      userProfile?.username ||
                      (userProfile?.email ? userProfile.email.split("@")[0] : "") ||
                      ""
                    }
                    currentUserAvatarUrl={userProfile?.avatar_url || null}
                    isCopied={copiedManagedId === ev.id}
                    isCancelling={cancellingId === ev.id}
                    onCopyInvite={(item) => void handleCopyManagedInvite(item)}
                    onCancelClub={(item) => void handleCancelManagedClub(item)}
                    t={t}
                  />
                ))}
              </div>
            )}
          </section>
        ) : (
        <>

        {/* =================================================================== */}
        {/* SATIR 3: TEK SATIRLIK KOMPAKT FİLTRE ŞERİDİ (p-2 rounded-2xl)       */}
        {/* =================================================================== */}
        <div
          className={`${
            mobileFiltersOpen ? "block" : "hidden md:block"
          } sticky top-16 z-20 border rounded-2xl p-2 transition-colors backdrop-blur-md ${
            isDark
              ? "bg-[#0B0F19]/90 border-slate-800/80 text-slate-200 shadow-lg"
              : "bg-[#f8fafc]/95 border-slate-300 text-slate-800 shadow-xs"
          }`}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Kulüp Türü Hapları */}
            <div
              className={`flex items-center gap-0.5 p-0.5 rounded-xl border overflow-x-auto max-w-full ${
                isDark
                  ? "bg-slate-950/90 border-slate-800"
                  : "bg-slate-200/70 border-slate-300"
              }`}
            >
              {clubTypeOptions.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setClubType(opt.value);
                    if (opt.value !== "custom" && opt.value !== "all") {
                      setSubjectCategoryFilter("all");
                    }
                  }}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition cursor-pointer ${
                    clubType === opt.value
                      ? "bg-indigo-600 text-white shadow-xs"
                      : isDark
                      ? "text-slate-400 hover:text-white hover:bg-slate-800/60"
                      : "text-slate-700 hover:text-slate-950 hover:bg-white/80"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {clubType === "custom" && (
              <select
                aria-label={t("ev_create_subject_category_label", "Kategori")}
                value={subjectCategoryFilter}
                onChange={(e) => setSubjectCategoryFilter(e.target.value)}
                className={`px-2 py-1 rounded-lg border text-xs font-bold focus:outline-none focus:border-indigo-500 cursor-pointer max-w-[175px] ${
                  subjectCategoryFilter !== "all"
                    ? isDark
                      ? "bg-fuchsia-950/70 border-fuchsia-500/60 text-fuchsia-200"
                      : "bg-fuchsia-50 border-fuchsia-400 text-fuchsia-950"
                    : isDark
                    ? "bg-slate-950 border-slate-800 text-slate-200"
                    : "bg-white border-slate-300 text-slate-900"
                }`}
              >
                <option value="all">{t("cat_filter_all", "Branş: Tümü")}</option>
                {SUBJECT_CATEGORIES.map((cat) => (
                  <option key={cat.value} value={cat.value}>
                    {cat.emoji} {t(cat.labelKey, cat.fallback)}
                  </option>
                ))}
              </select>
            )}

            {/* Hedef Dil, CEFR, Yaş Grubu & Konu Seçicileri */}
            <select
              aria-label={t("events_club_lang_label", "Kulüp Dili")}
              value={targetLang}
              onChange={(e) => setTargetLang(e.target.value)}
              className={`px-2 py-1 rounded-lg border text-xs font-bold focus:outline-none focus:border-indigo-500 cursor-pointer ${
                targetLang !== "ALL"
                  ? isDark
                    ? "bg-indigo-950/70 border-indigo-500/60 text-indigo-200"
                    : "bg-indigo-50 border-indigo-400 text-indigo-950"
                  : isDark
                  ? "bg-slate-950 border-slate-800 text-slate-200"
                  : "bg-white border-slate-300 text-slate-900"
              }`}
            >
              {targetLangOptions.map((lang) => (
                <option key={lang.value} value={lang.value}>
                  {lang.label}
                </option>
              ))}
            </select>

            <select
              aria-label={t("events_cefr_label", "CEFR Seviyesi")}
              value={cefrLevel}
              onChange={(e) => setCefrLevel(e.target.value as CefrBand)}
              className={`px-2 py-1 rounded-lg border text-xs font-bold focus:outline-none focus:border-indigo-500 cursor-pointer ${
                isDark
                  ? "bg-slate-950 border-slate-800 text-slate-200"
                  : "bg-white border-slate-300 text-slate-900"
              }`}
            >
              {cefrOptions.map((lvl) => (
                <option key={lvl.value} value={lvl.value}>
                  {lvl.label}
                </option>
              ))}
            </select>

            <select
              aria-label={t("age_group_label", "Yaş Grubu")}
              value={ageGroupFilter}
              onChange={(e) => setAgeGroupFilter(e.target.value as EventAgeGroup)}
              className={`px-2 py-1 rounded-lg border text-xs font-bold focus:outline-none focus:border-indigo-500 cursor-pointer ${
                ageGroupFilter !== "all"
                  ? isDark
                    ? "bg-indigo-950/70 border-indigo-500/60 text-indigo-200"
                    : "bg-indigo-50 border-indigo-400 text-indigo-950"
                  : isDark
                  ? "bg-slate-950 border-slate-800 text-slate-200"
                  : "bg-white border-slate-300 text-slate-900"
              }`}
            >
              {EVENT_AGE_GROUPS.map((ag) => (
                <option key={ag.value} value={ag.value}>
                  {ag.value === "all"
                    ? t(ag.labelKey, ag.fallback)
                    : `${ag.emoji} ${t(ag.labelKey, ag.fallback)}`}
                </option>
              ))}
            </select>

            <select
              aria-label={t("topic_tag_label", "Konu / Hobi")}
              value={topicTagFilter}
              onChange={(e) => setTopicTagFilter(e.target.value as EventTopicTag)}
              className={`px-2 py-1 rounded-lg border text-xs font-bold focus:outline-none focus:border-indigo-500 cursor-pointer max-w-[155px] ${
                topicTagFilter !== "general"
                  ? isDark
                    ? "bg-violet-950/70 border-violet-500/60 text-violet-200"
                    : "bg-violet-50 border-violet-400 text-violet-950"
                  : isDark
                  ? "bg-slate-950 border-slate-800 text-slate-200"
                  : "bg-white border-slate-300 text-slate-900"
              }`}
            >
              {EVENT_TOPIC_TAGS.map((tag) => (
                <option key={tag.value} value={tag.value}>
                  {tag.value === "general"
                    ? t(tag.labelKey, tag.fallback)
                    : `${tag.emoji} ${t(tag.labelKey, tag.fallback)}`}
                </option>
              ))}
            </select>

            {/* Zaman Filtre Hapları */}
            <div
              className={`flex items-center gap-0.5 p-0.5 rounded-xl border overflow-x-auto max-w-full ${
                isDark
                  ? "bg-slate-950/90 border-slate-800"
                  : "bg-slate-200/70 border-slate-300"
              }`}
            >
              {timeFilterOptions.map((tf) => (
                <button
                  key={tf.value}
                  type="button"
                  onClick={() => setTimeFilter(tf.value)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition cursor-pointer ${
                    timeFilter === tf.value
                      ? tf.value === "live"
                        ? "bg-rose-600 text-white shadow-xs"
                        : "bg-indigo-600 text-white shadow-xs"
                      : isDark
                      ? "text-slate-400 hover:text-white hover:bg-slate-800/60"
                      : "text-slate-700 hover:text-slate-950 hover:bg-white/80"
                  }`}
                >
                  {tf.label}
                </button>
              ))}
            </div>

            {/* Hızlı Karar Çipleri */}
            <button
              type="button"
              onClick={() => {
                setOnlyFree((prev) => {
                  const next = !prev;
                  if (next) setOnlyPaid(false);
                  return next;
                });
              }}
              className={`px-2.5 py-1 rounded-full border text-xs font-bold transition cursor-pointer inline-flex items-center gap-1 whitespace-nowrap ${
                onlyFree
                  ? "bg-emerald-600 border-emerald-400 text-white shadow-xs"
                  : isDark
                  ? "bg-slate-950/75 border-slate-800 text-slate-300 hover:border-emerald-500/50 hover:text-white"
                  : "bg-white border-slate-300 text-slate-700 hover:border-emerald-400 hover:text-slate-950"
              }`}
            >
              <span>🟢</span>
              <span>{t("quick_filter_free", "Ücretsiz")}</span>
            </button>

            {paidSessionsEnabled && (
              <button
                type="button"
                onClick={() => {
                  setOnlyPaid((prev) => {
                    const next = !prev;
                    if (next) setOnlyFree(false);
                    return next;
                  });
                }}
                className={`px-2.5 py-1 rounded-full border text-xs font-bold transition cursor-pointer inline-flex items-center gap-1 whitespace-nowrap ${
                  onlyPaid
                    ? "bg-amber-500 border-amber-400 text-slate-950 shadow-xs"
                    : isDark
                    ? "bg-slate-950/75 border-slate-800 text-slate-300 hover:border-amber-500/50 hover:text-white"
                    : "bg-white border-slate-300 text-slate-700 hover:border-amber-400 hover:text-slate-950"
                }`}
              >
                <span>💳</span>
                <span>{t("events_badge_paid", "Ücretli")}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setHasSpots((prev) => !prev)}
              className={`px-2.5 py-1 rounded-full border text-xs font-bold transition cursor-pointer inline-flex items-center gap-1 whitespace-nowrap ${
                hasSpots
                  ? "bg-indigo-600 border-indigo-400 text-white shadow-xs"
                  : isDark
                  ? "bg-slate-950/75 border-slate-800 text-slate-300 hover:border-indigo-500/50 hover:text-white"
                  : "bg-white border-slate-300 text-slate-700 hover:border-indigo-400 hover:text-slate-950"
              }`}
            >
              <span>🪑</span>
              <span>{t("quick_filter_spots", "Yeri Olanlar")}</span>
            </button>

            <button
              type="button"
              onClick={() => setMaxDuration((prev) => (prev === 30 ? null : 30))}
              className={`px-2.5 py-1 rounded-full border text-xs font-bold transition cursor-pointer inline-flex items-center gap-1 whitespace-nowrap ${
                maxDuration === 30
                  ? "bg-amber-500 border-amber-400 text-slate-950 shadow-xs"
                  : isDark
                  ? "bg-slate-950/75 border-slate-800 text-slate-300 hover:border-amber-500/50 hover:text-white"
                  : "bg-white border-slate-300 text-slate-700 hover:border-amber-400 hover:text-slate-950"
              }`}
            >
              <span>⏱️</span>
              <span>{t("quick_filter_short", "20–30 dk")}</span>
            </button>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className={`ml-auto px-2.5 py-1 rounded-full border text-xs font-bold transition cursor-pointer inline-flex items-center gap-1 whitespace-nowrap ${
                  isDark
                    ? "bg-slate-900 border-slate-700 text-slate-400 hover:text-white hover:border-slate-500"
                    : "bg-slate-100 border-slate-300 text-slate-600 hover:text-slate-950 hover:border-slate-400"
                }`}
              >
                <X className="w-3 h-3" />
                <span>{t("events_btn_clear_filters", "Temizle")}</span>
              </button>
            )}
          </div>
        </div>

        {/* Hata Bildirimi */}
        {errorMsg && (
          <div
            className={`p-3.5 rounded-2xl border text-xs sm:text-sm font-semibold flex items-center justify-between gap-3 ${
              isDark
                ? "bg-rose-500/15 border-rose-500/40 text-rose-200"
                : "bg-rose-50 border-rose-300 text-rose-800"
            }`}
          >
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => void loadClubsData()}
              className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer shrink-0 ${
                isDark
                  ? "bg-rose-500/20 hover:bg-rose-500/30 text-rose-100"
                  : "bg-rose-200 hover:bg-rose-300 text-rose-900"
              }`}
            >
              {t("events_retry", "Tekrar Dene")}
            </button>
          </div>
        )}

        {/* =================================================================== */}
        {/* 3. İKİ BÖLÜMLÜ VİTRİN YERLEŞİMİ                                     */}
        {/* =================================================================== */}
        {loading && filteredEvents.length === 0 ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {[1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className={`h-64 rounded-3xl border animate-pulse p-5 flex flex-col justify-between ${
                    isDark ? "bg-slate-900/80 border-slate-800" : "bg-[#f8fafc] border-slate-300"
                  }`}
                >
                  <div className="space-y-3">
                    <div className={`h-5 w-32 rounded-full ${isDark ? "bg-slate-800" : "bg-slate-200"}`} />
                    <div className={`h-6 w-3/4 rounded-xl ${isDark ? "bg-slate-800" : "bg-slate-200"}`} />
                    <div className={`h-4 w-1/2 rounded-lg ${isDark ? "bg-slate-800" : "bg-slate-200"}`} />
                  </div>
                  <div className={`h-10 w-full rounded-xl ${isDark ? "bg-slate-800" : "bg-slate-200"}`} />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-8">
            {/* BÖLÜM 1: ✨ SANA ÖZEL ÖNERİLENLER (Yalnızca filtre/arama boşsa ve en fazla 1 satır) */}
            {!hasActiveFilters && filteredRecommended.length > 0 && (
              <section className="space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div
                      className={`w-7 h-7 rounded-xl border flex items-center justify-center ${
                        isDark
                          ? "bg-amber-500/15 border-amber-500/35 text-amber-300"
                          : "bg-amber-100 border-amber-300 text-amber-700"
                      }`}
                    >
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <h2
                      className={`text-base sm:text-lg font-black tracking-tight ${
                        isDark ? "text-white" : "text-slate-900"
                      }`}
                    >
                      ✨ {t("events_recommended_title", "Sana Özel Önerilenler")}
                    </h2>
                  </div>
                  <span className={`text-[11px] font-mono ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                    {t("events_recommended_badge", "Kalite & Seviye Eşleşmesi")}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
                  {filteredRecommended.slice(0, 5).map((ev) => (
                    <EventCard
                      key={`rec-${ev.id}`}
                      event={ev}
                      featured
                      onCalendarToggle={handleEventCalendarToggle}
                      onCalendarError={showCalendarError}
                      onHostClick={openHostHistory}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* BÖLÜM 2: 📋 TÜM AKTİF KULÜPLER */}
            <section className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <h2
                    className={`text-base sm:text-lg font-black tracking-tight truncate ${
                      isDark ? "text-white" : "text-slate-900"
                    }`}
                  >
                    📋 {t("events_all_active_title", "Tüm Aktif Kulüpler")}
                  </h2>
                  <span
                    className={`px-2 py-0.5 rounded-full border text-[11px] font-mono font-bold shrink-0 ${
                      isDark
                        ? "bg-slate-800 border-slate-700 text-slate-300"
                        : "bg-white border-slate-300 text-slate-700"
                    }`}
                  >
                    {filteredEvents.length}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className={`text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                        isDark ? "text-indigo-400 hover:text-indigo-300" : "text-indigo-700 hover:text-indigo-900"
                      }`}
                    >
                      {t("events_clear_filters", "Filtreleri Temizle")}
                    </button>
                  )}

                  {/* Mobilde Grid | List anahtarı ayrı satır kaplamasın */}
                  <div
                    className={`inline-flex md:hidden items-center rounded-xl border p-0.5 shrink-0 ${
                      isDark
                        ? "bg-slate-950/80 border-slate-800"
                        : "bg-slate-100 border-slate-300"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSetViewMode("grid")}
                      aria-pressed={viewMode === "grid"}
                      aria-label={t("events_view_grid", "Kartlar")}
                      className={`p-1.5 rounded-lg text-[11px] font-bold inline-flex items-center transition cursor-pointer ${
                        viewMode === "grid"
                          ? isDark
                            ? "bg-indigo-600 text-white shadow-xs"
                            : "bg-white text-indigo-700 shadow-xs"
                          : isDark
                          ? "text-slate-400 hover:text-slate-200"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetViewMode("list")}
                      aria-pressed={viewMode === "list"}
                      aria-label={t("events_view_list", "Liste")}
                      className={`p-1.5 rounded-lg text-[11px] font-bold inline-flex items-center transition cursor-pointer ${
                        viewMode === "list"
                          ? isDark
                            ? "bg-indigo-600 text-white shadow-xs"
                            : "bg-white text-indigo-700 shadow-xs"
                          : isDark
                          ? "text-slate-400 hover:text-slate-200"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <List className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {filteredEvents.length === 0 ? (
                <div
                  className={`py-8 px-4 md:py-12 md:px-6 rounded-3xl border text-center space-y-3.5 md:space-y-4 ${
                    isDark
                      ? "bg-slate-900/90 border-slate-800 shadow-xl"
                      : "bg-[#f8fafc] border-slate-300 shadow-sm"
                  }`}
                >
                  <div
                    className={`w-16 h-16 mx-auto rounded-3xl border flex items-center justify-center ${
                      isDark
                        ? "bg-indigo-500/15 border-indigo-500/30 text-indigo-400"
                        : "bg-indigo-100 border-indigo-300 text-indigo-600"
                    }`}
                  >
                    <Compass className="w-8 h-8" />
                  </div>

                  <div className="max-w-md mx-auto space-y-1.5">
                    <h3 className={`text-lg font-black ${isDark ? "text-white" : "text-slate-900"}`}>
                      {hasActiveFilters
                        ? t("events_empty_filtered_title", "Seçilen filtrelere uygun aktif kulüp bulunamadı")
                        : t("events_empty_title", "Henüz vitrinde aktif bir kulüp yok")}
                    </h3>
                    <p
                      className={`text-xs sm:text-sm leading-relaxed ${
                        isDark ? "text-slate-400" : "text-slate-600"
                      }`}
                    >
                      {hasActiveFilters
                        ? t(
                            "events_empty_filtered_desc",
                            "Farklı bir seviye, dil veya zaman filtresi deneyebilir ya da kendi kulübünü hemen başlatabilirsin."
                          )
                        : t(
                            "events_empty_desc",
                            "Topluluğa öncülük et — 3 tartışma sorusu belirleyip davet linkini paylaş, 2 katılımcıya ulaştığında kulübün vitrinde yerini alsın!"
                          )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={resetFilters}
                        className={`px-4 py-2.5 rounded-xl border text-xs font-bold transition cursor-pointer ${
                          isDark
                            ? "bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200"
                            : "bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-900"
                        }`}
                      >
                        {t("events_show_all_btn", "Tüm Kulüpleri Göster")}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleOpenCreateClub}
                      className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-xs sm:text-sm font-black inline-flex items-center gap-2 shadow-lg shadow-indigo-600/30 transition active:scale-95 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>{t("events_create_first_btn", "İlk kulübü sen aç")}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-5">
                  {viewMode === "list" ? (
                    <EventTableView
                      events={paginatedEvents}
                      onCalendarToggle={handleEventCalendarToggle}
                      onCalendarError={showCalendarError}
                      onHostClick={openHostHistory}
                    />
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
                      {paginatedEvents.map((ev) => (
                        <EventCard
                          key={ev.id}
                          event={ev}
                          onCalendarToggle={handleEventCalendarToggle}
                          onCalendarError={showCalendarError}
                          onHostClick={openHostHistory}
                        />
                      ))}
                    </div>
                  )}

                  {totalPages > 1 && (
                    <div className="flex items-center justify-center gap-3 pt-2">
                      <button
                        type="button"
                        disabled={safeCurrentPage <= 1}
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        className={`px-3.5 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                          isDark
                            ? "bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800 hover:border-indigo-500/50"
                            : "bg-white border-slate-300 text-slate-800 hover:bg-slate-50 hover:border-indigo-400"
                        }`}
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span>{t("events_prev_page", "Önceki")}</span>
                      </button>

                      <span
                        className={`px-3.5 py-2 rounded-xl border text-xs font-mono font-bold ${
                          isDark
                            ? "bg-slate-950/80 border-slate-800 text-indigo-300"
                            : "bg-slate-50 border-slate-300 text-indigo-700"
                        }`}
                      >
                        {safeCurrentPage} / {totalPages}
                      </span>

                      <button
                        type="button"
                        disabled={safeCurrentPage >= totalPages}
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        className={`px-3.5 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                          isDark
                            ? "bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800 hover:border-indigo-500/50"
                            : "bg-white border-slate-300 text-slate-800 hover:bg-slate-50 hover:border-indigo-400"
                        }`}
                      >
                        <span>{t("events_next_page", "Sonraki")}</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}
        </>
        )}
        </>
        )}
      </div>

      {/* 3 Adımlı PRO Kulüp Oluşturma Sihirbazı (PRO değilse otomatik CheckoutModal açar) */}
      <CreateEventModal
        isOpen={isCreateModalOpen}
        initialDateTime={prefilledEventSlotIso}
        onClose={() => {
          setIsCreateModalOpen(false);
          setPrefilledEventSlotIso(null);
        }}
        onEventCreated={(created) => {
          if (created && created.id) {
            setMyEvents((prev) => [created, ...prev.filter((item) => item.id !== created.id)]);
          }
          if (currentUserId && typeof window !== "undefined") {
            try {
              window.sessionStorage.removeItem(`vocaship_timeline_cache_v1_${currentUserId}`);
            } catch {}
            window.dispatchEvent(new Event("vocaship-schedule-updated"));
          }
          void loadClubsData();
          if (activeTab === "calendar") {
            setTimelineRefreshKey((k) => k + 1);
          }
        }}
      />

      {/* Takvim Boş Saatinden Yeni Sınıf Açıldığında PRO Yükseltme Kapısı */}
      <ProUpgradeModal
        isOpen={showProClassModal}
        onClose={() => {
          setShowProClassModal(false);
          setPrefilledClassSlotIso(null);
        }}
        reasonMessage={t(
          "cls_pro_create_reason",
          "Kendi sınıfınızı oluşturmak ve canlı ders başlatmak için PRO üyeliğe geçin."
        )}
        onUpgraded={() => {
          setShowProClassModal(false);
          setShowCreateClassModal(true);
        }}
      />

      {/* Takvim Boş Saatinden Yeni Sınıf Oluşturma Modalı */}
      <CreateClassModal
        isOpen={showCreateClassModal}
        onClose={() => {
          setShowCreateClassModal(false);
          setShowPayoutModal(false);
          setPrefilledClassSlotIso(null);
        }}
        initialDateTime={prefilledClassSlotIso}
        payoutRefreshKey={payoutRefreshKey}
        onClassCreated={() => {
          if (currentUserId && typeof window !== "undefined") {
            try {
              localStorage.removeItem(`vocaship_cache_${currentUserId}_classes`);
              localStorage.removeItem(`vocaship_cache_${currentUserId}_timeline`);
              window.sessionStorage.removeItem(`vocaship_timeline_cache_v1_${currentUserId}`);
            } catch {}
            window.dispatchEvent(new Event("vocaship-schedule-updated"));
          }
          setTimelineRefreshKey((k) => k + 1);
        }}
        onOpenPayoutModal={() => {
          setShowPayoutModal(true);
        }}
      />

      {/* Favori / Takvim Hata veya Bilgi Toast'u */}
      {calendarToast && (
        <div
          role="alert"
          className={`fixed bottom-20 sm:bottom-6 right-4 sm:right-6 z-50 max-w-sm px-4 py-3 rounded-2xl border shadow-2xl flex items-center gap-3 text-xs font-bold animate-in fade-in slide-in-from-bottom-2 duration-200 ${
            calendarToast.type === "error"
              ? "bg-rose-950/95 border-rose-500/60 text-rose-100"
              : "bg-emerald-950/95 border-emerald-500/60 text-emerald-100"
          }`}
        >
          <span className="flex-1 leading-snug">{calendarToast.message}</span>
          <button
            type="button"
            onClick={() => setCalendarToast(null)}
            className="p-1 rounded-lg hover:bg-white/10 text-current cursor-pointer shrink-0"
            aria-label={t("close", "Kapat")}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Ücretli Sınıf Açılışı İçin Hakediş / IBAN Penceresi */}
      <PayoutSetupModal
        isOpen={showCreateClassModal && showPayoutModal}
        onClose={() => setShowPayoutModal(false)}
        onSaved={() => {
          setPayoutRefreshKey((k) => k + 1);
        }}
      />

      {/* Organizatör Geçmişi Modalı */}
      <HostHistoryModal
        hostId={hostHistoryTarget?.hostId || null}
        initialHostName={hostHistoryTarget?.hostName}
        initialHostAvatarUrl={hostHistoryTarget?.hostAvatarUrl}
        language={language}
        timeZone={userTimeZone}
        onClose={() => setHostHistoryTarget(null)}
      />
    </div>
  );
}
