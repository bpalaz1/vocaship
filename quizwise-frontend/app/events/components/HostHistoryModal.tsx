"use client";

import React, { useEffect, useState } from "react";
import { X, Star, Calendar, Clock, Users, Loader2, CheckCircle2 } from "lucide-react";
import { API_BASE } from "../../config";
import { useLanguage } from "../../context/LanguageContext";
import { useAppTheme } from "../../context/ThemeContext";
import { normalizeAvatarUrl } from "../../utils/avatarHelper";
import { formatLocalEventDateTime } from "../types";

export interface HostHistoryModalProps {
  hostId: string | null;
  initialHostName?: string;
  initialHostAvatarUrl?: string | null;
  language: string;
  timeZone: string;
  onClose: () => void;
}

interface HostSummaryEvent {
  id: string;
  title: string;
  club_type: string;
  target_lang: string;
  cefr_level: string;
  scheduled_at: string;
  duration_minutes: number;
  speaker_count: number;
  listener_count: number;
  max_participants: number;
  avg_rating: number | null;
  rating_count: number;
}

interface HostSummaryData {
  host_id: string;
  host_name: string | null;
  host_initials: string;
  host_username: string | null;
  host_avatar_url: string | null;
  completed_events_count: number;
  avg_host_rating: number;
  host_rating_count: number;
  host_badge: string;
  recent_events: HostSummaryEvent[];
}

export default function HostHistoryModal({
  hostId,
  initialHostName,
  initialHostAvatarUrl,
  language,
  timeZone,
  onClose,
}: HostHistoryModalProps) {
  const { t } = useLanguage();
  const { isDark } = useAppTheme();
  const [data, setData] = useState<HostSummaryData | null>(null);
  const [loading, setLoading] = useState(false);
  const [avatarError, setAvatarError] = useState(false);

  useEffect(() => {
    if (!hostId) return;
    setAvatarError(false);
    setData(null);
    setLoading(true);
    const cleanBase = API_BASE.replace(/\/+$/, "");
    let cancelled = false;
    fetch(`${cleanBase}/api/v1/events/host/${encodeURIComponent(hostId)}/summary`, {
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!cancelled && json) setData(json);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [hostId]);

  useEffect(() => {
    if (!hostId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hostId, onClose]);

  if (!hostId) return null;

  const displayName = (
    data?.host_name ||
    data?.host_username ||
    initialHostName ||
    t("events_default_host", "Organizatör")
  ).trim();
  const nameParts = displayName.split(/\s+/).filter(Boolean);
  const initials = data?.host_initials
    ? data.host_initials.slice(0, 2).toUpperCase()
    : nameParts.length >= 2
    ? `${nameParts[0][0]}${nameParts[1][0]}`.toUpperCase()
    : displayName.slice(0, 2).toUpperCase();
  const avatarUrl = !avatarError
    ? normalizeAvatarUrl(data?.host_avatar_url || initialHostAvatarUrl)
    : null;
  const ratingCount = Number(data?.host_rating_count || 0);
  const ratingVal = Number(data?.avg_host_rating || 0);
  const completedCount = Number(data?.completed_events_count || 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-lg rounded-3xl border shadow-2xl overflow-hidden flex flex-col max-h-[85vh] ${
          isDark
            ? "bg-slate-900 border-slate-700/80 text-slate-100"
            : "bg-white border-slate-200 text-slate-900"
        }`}
      >
        <div
          className={`flex items-center justify-between gap-3 px-5 py-4 border-b shrink-0 ${
            isDark ? "border-slate-800 bg-slate-950/60" : "border-slate-200 bg-slate-50"
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-11 h-11 rounded-full overflow-hidden shrink-0 border flex items-center justify-center text-sm font-bold uppercase ${
                isDark
                  ? "bg-slate-800 border-slate-700 text-indigo-300"
                  : "bg-indigo-100 border-indigo-200 text-indigo-700"
              }`}
            >
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={displayName}
                  className="w-full h-full object-cover"
                  onError={() => setAvatarError(true)}
                />
              ) : (
                initials
              )}
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-500 dark:text-indigo-400">
                {t("events_host_history_title", "Organizatör Geçmişi")}
              </div>
              <h3 className="text-base font-bold truncate text-slate-900 dark:text-white">
                {displayName}
              </h3>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <span>
                  {completedCount} {t("events_hosted_count", "Oturum Yönetti")}
                </span>
                <span>•</span>
                {ratingCount >= 5 ? (
                  <span className="inline-flex items-center gap-1 font-mono font-semibold text-amber-600 dark:text-amber-300">
                    <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                    {ratingVal.toFixed(1)} ({ratingCount})
                  </span>
                ) : (
                  <span className="text-indigo-600 dark:text-indigo-300 font-medium">
                    {t("events_new_host_badge", "✨ Yeni Ev Sahibi")}
                  </span>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className={`p-2 rounded-xl transition cursor-pointer shrink-0 ${
              isDark
                ? "text-slate-400 hover:bg-slate-800 hover:text-white"
                : "text-slate-500 hover:bg-slate-200 hover:text-slate-900"
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2.5">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
            </div>
          ) : !data || data.recent_events.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              {t("events_past_empty", "Henüz tamamlanmış kulüp yok.")}
            </div>
          ) : (
            data.recent_events.map((ev) => (
              <div
                key={ev.id}
                className={`p-3 rounded-2xl border space-y-1.5 ${
                  isDark
                    ? "bg-slate-950/60 border-slate-800"
                    : "bg-slate-50 border-slate-200"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-semibold text-sm text-slate-900 dark:text-white line-clamp-1">
                    {ev.club_type === "reading"
                      ? "📖"
                      : ev.club_type === "writing"
                      ? "✍️"
                      : ev.club_type === "custom"
                      ? "🎯"
                      : "🎙️"}{" "}
                    {ev.title}
                  </div>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 shrink-0 whitespace-nowrap">
                    <CheckCircle2 className="w-3 h-3" />
                    {t("events_status_completed", "Tamamlandı")}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                    {ev.target_lang} • {ev.cefr_level}
                  </span>
                  <span>•</span>
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3 h-3" />
                    {formatLocalEventDateTime(ev.scheduled_at, language, timeZone)}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {ev.duration_minutes} {t("events_min_short", "dk")}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Users className="w-3 h-3" />
                    {ev.speaker_count}/{ev.max_participants}
                  </span>
                  {ev.avg_rating !== null && (
                    <span className="inline-flex items-center gap-0.5 font-mono font-semibold text-amber-600 dark:text-amber-300">
                      <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                      {ev.avg_rating.toFixed(1)} ({ev.rating_count})
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
