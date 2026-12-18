"use client";

import React, { useState, useEffect, useMemo } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Calendar,
  Clock,
  Users,
  Video,
  Tv,
  CheckCircle2,
  AlertTriangle,
  X,
  Plus,
  Loader2,
  Globe2,
  GraduationCap,
} from "lucide-react";
import {
  getUserTimeZone,
  formatLocalDateTime,
  downloadSessionIcs,
} from "../../utils/calendarUtils";
import { useLanguage } from "../../context/LanguageContext";
import { useProfile } from "../../context/ProfileContext";
import { getEffectiveTimezone } from "../../utils/countries";
import type { TimelineSessionItem } from "./ClassroomTimelineView";

const LANG_TO_LOCALE: Record<string, string> = {
  tr: "tr-TR",
  en: "en-US",
  de: "de-DE",
  es: "es-ES",
  fr: "fr-FR",
  it: "it-IT",
  ru: "ru-RU",
};

export type GridRoleFilter = "all" | "teacher" | "student" | "event";

export type GridRoleTaggedSession = TimelineSessionItem & {
  role: "teacher" | "student" | "event";
  actual_duration_minutes?: number | null;
  club_type?: string | null;
  visibility_status?: string | null;
  is_host?: boolean;
};

export interface WeeklyScheduleGridProps {
  activeSessions: GridRoleTaggedSession[];
  archiveSessions: GridRoleTaggedSession[];
  roleFilter: GridRoleFilter;
  onRoleFilterChange: (filter: GridRoleFilter) => void;
  onTeacherStartOrEnter: (session: GridRoleTaggedSession) => void;
  onStudentJoin: (session: GridRoleTaggedSession) => void;
  onOpenEvent?: (session: GridRoleTaggedSession) => void;
  onSelectEmptySlot: (isoUtcString: string) => void;
  onCreateEventFromSlot?: (isoUtcString: string) => void;
  startingSessionId?: string | null;
}

const GRID_START_HOUR = 8;
const GRID_END_HOUR = 23;
const ROW_HEIGHT_PX = 64; // h-16 = 64px

function startOfIsoWeekMonday(ref: Date): Date {
  const d = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
  const day = d.getDay(); // 0 = Pazar, 1 = Pzt
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMonday);
  d.setHours(0, 0, 0, 0);
  return d;
}

function toLocalDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatGmtOffset(timeZone?: string): string {
  try {
    if (timeZone) {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        timeZoneName: "shortOffset",
      }).formatToParts(new Date());
      const tzName = parts.find((p) => p.type === "timeZoneName")?.value;
      if (tzName) {
        return tzName.replace(/^GMT([+-])/, "GMT $1");
      }
    }
  } catch {}
  const offsetMinutes = -new Date().getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `GMT ${sign}${h}:${String(m).padStart(2, "0")}`;
}

function getDateKeyAndHourInTz(
  d: Date,
  timeZone: string
): { dateKey: string; hour: number } {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    }).formatToParts(d);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || "";
    const y = get("year");
    const m = get("month");
    const day = get("day");
    const hr = parseInt(get("hour"), 10);
    if (y && m && day && Number.isFinite(hr)) {
      return { dateKey: `${y}-${m}-${day}`, hour: hr === 24 ? 0 : hr };
    }
  } catch {}
  return { dateKey: toLocalDateKey(d), hour: d.getHours() };
}

function formatHourRange(
  startIso?: string | null,
  endedIso?: string | null,
  durationMin: number = 60,
  locale: string = "tr-TR",
  timeZone?: string
): string {
  if (!startIso) return "--:--";
  const sDate = new Date(startIso);
  if (isNaN(sDate.getTime())) return "--:--";
  const eDate =
    endedIso && !isNaN(new Date(endedIso).getTime())
      ? new Date(endedIso)
      : new Date(sDate.getTime() + durationMin * 60 * 1000);
  const fmt = (d: Date) =>
    d.toLocaleTimeString(locale, {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      ...(timeZone ? { timeZone } : {}),
    });
  return `${fmt(sDate)} – ${fmt(eDate)}`;
}

export default function WeeklyScheduleGrid({
  activeSessions,
  archiveSessions,
  roleFilter,
  onRoleFilterChange,
  onTeacherStartOrEnter,
  onStudentJoin,
  onOpenEvent,
  onSelectEmptySlot,
  onCreateEventFromSlot,
  startingSessionId = null,
}: WeeklyScheduleGridProps) {
  const { t, language } = useLanguage();
  const { userProfile } = useProfile();
  const activeLocale = LANG_TO_LOCALE[language] || "en-US";
  const [weekAnchorDate, setWeekAnchorDate] = useState<Date>(() => new Date());
  const [showCompleted, setShowCompleted] = useState<boolean>(true);
  const [nowTick, setNowTick] = useState<Date>(() => new Date());
  const [selectedSession, setSelectedSession] = useState<GridRoleTaggedSession | null>(null);
  const [pendingSlotChoice, setPendingSlotChoice] = useState<{
    slotIso: string;
    slotLabel: string;
  } | null>(null);
  const [conflictWarning, setConflictWarning] = useState<{
    slotIso: string;
    slotLabel: string;
    conflictingTitle: string;
    conflictingTime: string;
  } | null>(null);

  const userTimezone = useMemo(
    () => getEffectiveTimezone(userProfile?.country_code) || getUserTimeZone(),
    [userProfile?.country_code]
  );
  const gmtLabel = useMemo(() => formatGmtOffset(userTimezone), [userTimezone]);

  // Canlı pembe zaman çizgisini dakikada bir güncelle
  useEffect(() => {
    const timer = setInterval(() => {
      setNowTick(new Date());
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  const weekDays = useMemo(() => {
    const monday = startOfIsoWeekMonday(weekAnchorDate);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      return d;
    });
  }, [weekAnchorDate]);

  const weekRangeLabel = useMemo(() => {
    const first = weekDays[0];
    const last = weekDays[6];
    const sameMonth = first.getMonth() === last.getMonth();
    const sameYear = first.getFullYear() === last.getFullYear();
    const firstPart = first.toLocaleDateString(activeLocale, {
      day: "numeric",
      month: sameMonth ? undefined : "short",
    });
    const lastPart = last.toLocaleDateString(activeLocale, {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    if (!sameYear) {
      const fy = first.toLocaleDateString(activeLocale, {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
      return `${fy} – ${lastPart}`;
    }
    return `${firstPart} – ${lastPart}`;
  }, [weekDays, activeLocale]);

  const hours = useMemo(
    () =>
      Array.from(
        { length: GRID_END_HOUR - GRID_START_HOUR + 1 },
        (_, idx) => GRID_START_HOUR + idx
      ),
    []
  );

  const todayKey = toLocalDateKey(nowTick);
  const nowHour = nowTick.getHours();
  const nowMin = nowTick.getMinutes();
  const showLiveLine = nowHour >= GRID_START_HOUR && nowHour <= GRID_END_HOUR;
  const liveLineTopPx =
    ((nowHour - GRID_START_HOUR) * 60 + nowMin) * (ROW_HEIGHT_PX / 60);

  // Izgarada gösterilecek oturumları rol ve "Tamamlananları Göster" anahtarına göre filtrele
  const visibleSessionsByCell = useMemo(() => {
    const map = new Map<string, GridRoleTaggedSession[]>();
    const combined: GridRoleTaggedSession[] = [
      ...activeSessions,
      ...(showCompleted ? archiveSessions : []),
    ];

    for (const sess of combined) {
      if (roleFilter !== "all" && sess.role !== roleFilter) continue;
      const iso = sess.session_date_utc || sess.ended_at;
      if (!iso) continue;
      const d = new Date(iso);
      if (isNaN(d.getTime())) continue;
      const { dateKey, hour: rawHr } = getDateKeyAndHourInTz(d, userTimezone);
      const hr = Math.min(GRID_END_HOUR, Math.max(GRID_START_HOUR, rawHr));
      const cellKey = `${dateKey}_${hr}`;
      const existing = map.get(cellKey) || [];
      existing.push(sess);
      map.set(cellKey, existing);
    }
    return map;
  }, [activeSessions, archiveSessions, showCompleted, roleFilter, userTimezone]);

  const handleCellClick = (day: Date, hour: number) => {
    const slotStart = new Date(
      day.getFullYear(),
      day.getMonth(),
      day.getDate(),
      hour,
      0,
      0,
      0
    );
    const slotEnd = new Date(slotStart.getTime() + 60 * 60 * 1000);
    const slotIso = slotStart.toISOString();

    // NEW 13: Seçilen saat diliminde kullanıcının aktif başka bir dersi varsa çakışma kontrolü yap
    const conflicting = activeSessions.find((sess) => {
      if (!sess.session_date_utc) return false;
      const sStart = new Date(sess.session_date_utc);
      if (isNaN(sStart.getTime())) return false;
      const dur = Math.max(15, Number(sess.duration_minutes) || 60);
      const sEnd = new Date(sStart.getTime() + dur * 60 * 1000);
      return sStart < slotEnd && sEnd > slotStart;
    });

    const slotDayStr = slotStart.toLocaleDateString(activeLocale, {
      day: "numeric",
      month: "short",
      weekday: "short",
    });
    const slotLabel = `${slotDayStr} • ${String(hour).padStart(2, "0")}:00`;

    if (conflicting) {
      setConflictWarning({
        slotIso,
        slotLabel,
        conflictingTitle: conflicting.class_name,
        conflictingTime: formatHourRange(
          conflicting.session_date_utc,
          null,
          conflicting.duration_minutes || 60,
          activeLocale,
          userTimezone
        ),
      });
      return;
    }

    if (onCreateEventFromSlot) {
      setPendingSlotChoice({ slotIso, slotLabel });
    } else {
      onSelectEmptySlot(slotIso);
    }
  };

  return (
    <div className="space-y-3">
      {/* ÜST KONTROL ŞERİDİ */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-2xl bg-slate-100 dark:bg-slate-950/70 border border-slate-300 dark:border-slate-800/80">
        {/* Sol: Bugün + Oklar + Hafta Aralığı */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setWeekAnchorDate(new Date())}
            className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white transition cursor-pointer"
          >
            {t("cal_today", "Bugün")}
          </button>

          <div className="flex items-center rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 overflow-hidden">
            <button
              type="button"
              onClick={() =>
                setWeekAnchorDate((prev) => {
                  const d = new Date(prev);
                  d.setDate(d.getDate() - 7);
                  return d;
                })
              }
              className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition cursor-pointer"
              title={t("cal_prev_week", "Önceki Hafta")}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                setWeekAnchorDate((prev) => {
                  const d = new Date(prev);
                  d.setDate(d.getDate() + 7);
                  return d;
                })
              }
              className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition cursor-pointer border-l border-slate-300 dark:border-slate-800"
              title={t("cal_next_week", "Sonraki Hafta")}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <h3 className="text-sm font-black text-slate-900 dark:text-white px-1 tracking-tight">
            {weekRangeLabel}
          </h3>
        </div>

        {/* Sağ: Rol Filtreleri + Tamamlananları Göster */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            {[
              { id: "all" as const, label: t("cal_filter_all", "Tümü") },
              { id: "teacher" as const, label: `🔵 ${t("cal_filter_teacher_short", "Verdiğim")}` },
              { id: "student" as const, label: `🟢 ${t("cal_filter_student_short", "Aldığım")}` },
              { id: "event" as const, label: `🟣 ${t("cal_filter_events", "Kulüpler / Etkinlikler")}` },
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => onRoleFilterChange(pill.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                  roleFilter === pill.id
                    ? pill.id === "event"
                      ? "bg-violet-600 border-violet-500 text-white shadow-sm"
                      : "bg-indigo-600 border-indigo-500 text-white shadow-sm"
                    : "bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-800 text-slate-800 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-700"
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowCompleted((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
              showCompleted
                ? "bg-slate-800 border-slate-600 text-white"
                : "bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-800 text-slate-700 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            <span>{showCompleted ? "☑️" : "⬜"}</span>
            <span>{t("cal_show_completed", "Tamamlananları Göster")}</span>
          </button>
        </div>
      </div>

      {/* ÇAKIŞMA KİLİDİ UYARISI */}
      {conflictWarning && (
        <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-xs flex flex-wrap items-center justify-between gap-3 animate-in fade-in duration-150">
          <div className="flex items-start gap-2.5 text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-extrabold text-amber-100">
                {t("cal_conflict_title", "Saat Çakışması Tespit Edildi")} ({conflictWarning.slotLabel})
              </p>
              <p className="text-[11px] text-amber-200/85">
                &ldquo;{conflictWarning.conflictingTitle}&rdquo; ({conflictWarning.conflictingTime}) —{" "}
                {t("cal_conflict_desc", "Bu saat aralığında aktif bir dersiniz bulunuyor. Başka bir saat seçebilir veya yine de devam edebilirsiniz.")}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConflictWarning(null)}
              className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-200 hover:text-white text-[11px] font-bold cursor-pointer"
            >
              {t("cal_choose_other_time", "Başka Saat Seç")}
            </button>
            <button
              type="button"
              onClick={() => {
                const targetIso = conflictWarning.slotIso;
                const targetLabel = conflictWarning.slotLabel;
                setConflictWarning(null);
                if (onCreateEventFromSlot) {
                  setPendingSlotChoice({ slotIso: targetIso, slotLabel: targetLabel });
                } else {
                  onSelectEmptySlot(targetIso);
                }
              }}
              className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-black cursor-pointer"
            >
              {t("cal_create_anyway", "Yine de Oluştur")}
            </button>
          </div>
        </div>
      )}

      {/* 7 GÜNLÜK SAAT IZGARASI */}
      <div className="rounded-2xl border border-slate-300 dark:border-slate-800 bg-white dark:bg-[#0B0F19] overflow-x-auto">
        <div className="min-w-[820px]">
          {/* Gün Sütunu Başlıkları */}
          <div className="grid grid-cols-[76px_repeat(7,minmax(0,1fr))] border-b border-slate-300 dark:border-slate-800 bg-slate-100 dark:bg-slate-950/90 sticky top-0 z-10">
            <div className="p-2 border-r border-slate-300 dark:border-slate-800/80 flex flex-col justify-center items-center text-center">
              <span className="text-[10px] font-black text-indigo-700 dark:text-indigo-300">{gmtLabel}</span>
              <span className="text-[9px] text-slate-600 dark:text-slate-400 truncate max-w-[68px]" title={userTimezone}>
                {userTimezone}
              </span>
            </div>

            {weekDays.map((day) => {
              const key = toLocalDateKey(day);
              const isToday = key === todayKey;
              const datePart = day.toLocaleDateString(activeLocale, {
                day: "numeric",
                month: "short",
              });
              const weekdayPart = day.toLocaleDateString(activeLocale, {
                weekday: "short",
              });
              return (
                <div
                  key={key}
                  className={`py-2.5 px-2 text-center border-r last:border-r-0 border-slate-300 dark:border-slate-800/80 transition ${
                    isToday
                      ? "bg-indigo-100/70 dark:bg-indigo-600/15 border-b-2 border-b-indigo-500"
                      : ""
                  }`}
                >
                  <div
                    className={`text-xs font-extrabold ${
                      isToday ? "text-indigo-700 dark:text-indigo-300" : "text-slate-900 dark:text-slate-200"
                    }`}
                  >
                    {datePart} {weekdayPart}
                  </div>
                  {isToday && (
                    <span className="inline-block mt-0.5 px-1.5 py-0.2 rounded-full bg-indigo-200 dark:bg-indigo-500/25 text-[9px] font-bold text-indigo-900 dark:text-indigo-200">
                      {t("cal_today", "Bugün")}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* Saat Satırları (08:00 - 23:00) */}
          <div className="max-h-[58vh] overflow-y-auto relative">
            <div className="grid grid-cols-[76px_repeat(7,minmax(0,1fr))] relative">
              {/* Saat Ekseni Kolonu */}
              <div className="border-r border-slate-300 dark:border-slate-800/80 bg-slate-50 dark:bg-slate-950/50">
                {hours.map((hour) => (
                  <div
                    key={`axis-${hour}`}
                    className="h-16 border-b border-slate-200 dark:border-slate-800/60 px-2 flex items-start justify-end pt-1"
                  >
                    <span className="text-[11px] font-mono font-semibold text-slate-600 dark:text-slate-400">
                      {String(hour).padStart(2, "0")}:00
                    </span>
                  </div>
                ))}
              </div>

              {/* 7 Gün Sütunları */}
              {weekDays.map((day) => {
                const dayKey = toLocalDateKey(day);
                const isToday = dayKey === todayKey;
                return (
                  <div
                    key={`col-${dayKey}`}
                    className={`relative border-r last:border-r-0 border-slate-800/70 ${
                      isToday ? "bg-indigo-950/15" : ""
                    }`}
                  >
                    {/* Canlı Pembe Zaman Çizgisi */}
                    {isToday && showLiveLine && (
                      <div
                        className="absolute left-0 right-0 z-20 pointer-events-none flex items-center"
                        style={{ top: `${liveLineTopPx}px` }}
                      >
                        <span className="w-2.5 h-2.5 -ml-1 rounded-full bg-pink-500 shadow-[0_0_8px_rgba(236,72,153,0.9)] shrink-0" />
                        <div className="h-[2px] w-full bg-pink-500 shadow-[0_0_6px_rgba(236,72,153,0.75)]" />
                      </div>
                    )}

                    {hours.map((hour) => {
                      const cellKey = `${dayKey}_${hour}`;
                      const cellSessions = visibleSessionsByCell.get(cellKey) || [];

                      return (
                        <div
                          key={cellKey}
                          onClick={() => handleCellClick(day, hour)}
                          title={`${day.toLocaleDateString(activeLocale)} ${String(hour).padStart(
                            2,
                            "0"
                          )}:00 • ${t("cal_click_to_schedule", "Ders veya kulüp planlamak için tıklayın")}`}
                          className="h-16 border-b border-slate-800/60 p-1 relative group/cell hover:bg-indigo-500/10 transition cursor-pointer overflow-y-auto"
                        >
                          {cellSessions.length === 0 ? (
                            <div className="opacity-0 group-hover/cell:opacity-100 transition flex items-center justify-center h-full text-[10px] font-bold text-indigo-300/80 gap-1 pointer-events-none">
                              <Plus className="w-3 h-3" />
                              <span>{String(hour).padStart(2, "0")}:00</span>
                            </div>
                          ) : (
                            <div className="space-y-1">
                              {cellSessions.map((sess) => {
                                const isCompleted = sess.status === "completed";
                                const isTeacher = sess.role === "teacher";
                                const isEvent = sess.role === "event";
                                const isLive = sess.status === "live";
                                const localTimeStr = sess.session_date_utc
                                  ? new Date(sess.session_date_utc).toLocaleTimeString(activeLocale, {
                                      hour: "2-digit",
                                      minute: "2-digit",
                                      hour12: false,
                                      timeZone: userTimezone,
                                    })
                                  : `${String(hour).padStart(2, "0")}:00`;

                                const blockStyle = isCompleted
                                  ? "bg-slate-200/80 border-l-4 border-slate-500 text-slate-700 opacity-75 hover:opacity-100 dark:bg-slate-800/50 dark:border-slate-500 dark:text-slate-400 dark:opacity-65 dark:hover:opacity-90"
                                  : isEvent
                                  ? "bg-violet-100 border-l-4 border-violet-600 text-violet-950 hover:bg-violet-200/80 dark:bg-violet-500/20 dark:border-violet-500 dark:text-violet-100 dark:hover:bg-violet-500/30"
                                  : isTeacher
                                  ? "bg-sky-100 border-l-4 border-sky-600 text-sky-950 hover:bg-sky-200/80 dark:bg-sky-500/20 dark:border-sky-500 dark:text-sky-100 dark:hover:bg-sky-500/30"
                                  : "bg-emerald-100 border-l-4 border-emerald-600 text-emerald-950 hover:bg-emerald-200/80 dark:bg-emerald-500/20 dark:border-emerald-500 dark:text-emerald-100 dark:hover:bg-emerald-500/30";

                                return (
                                  <button
                                    key={`grid-${sess.role}-${sess.session_id}`}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedSession(sess);
                                    }}
                                    className={`w-full text-left px-1.5 py-1 rounded-r-lg text-[10px] leading-tight transition cursor-pointer ${blockStyle}`}
                                  >
                                    <div className="flex items-center justify-between gap-1 font-bold truncate">
                                      <span className="font-mono shrink-0">
                                        {isCompleted ? "✅" : isLive ? "🔴" : isEvent ? "🟣" : ""} {localTimeStr}
                                      </span>
                                      {!isCompleted && (
                                        <span className="truncate opacity-80">
                                          {isEvent
                                            ? sess.is_host
                                              ? t("cal_my_club", "Kulübüm")
                                              : t("cal_club_short", "Kulüp")
                                            : isTeacher
                                            ? `${sess.attendees_count ?? sess.attendee_names?.length ?? 0} ${t("cal_student_abbr", "öğr")}`
                                            : t("cal_lesson_short", "Ders")}
                                        </span>
                                      )}
                                    </div>
                                    <div className="font-extrabold truncate mt-0.5">
                                      {sess.class_name}
                                    </div>
                                    {isCompleted && (
                                      <div className="text-[9px] text-slate-400 truncate">
                                        {t("cal_completed_dur", "Tamamlandı")} ({sess.actual_duration_minutes ?? sess.duration_minutes ?? 60} {t("events_min_short", "dk")})
                                      </div>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* HÜCRE BLOĞU TIKLANINCA AÇILAN AKSİYON / SALT OKUNUR ÖZET POPOVER MODALI */}
      {selectedSession && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSelectedSession(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in duration-150"
        >
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700/80 p-5 shadow-2xl space-y-4 text-slate-900 dark:text-slate-100"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                      selectedSession.role === "event"
                        ? "bg-violet-100 border-violet-300 text-violet-900 dark:bg-violet-500/15 dark:border-violet-500/35 dark:text-violet-300"
                        : selectedSession.role === "teacher"
                        ? "bg-sky-100 border-sky-300 text-sky-900 dark:bg-sky-500/15 dark:border-sky-500/30 dark:text-sky-300"
                        : "bg-emerald-100 border-emerald-300 text-emerald-900 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-300"
                    }`}
                  >
                    {selectedSession.role === "event"
                      ? selectedSession.is_host
                        ? `🟣 ${t("cal_badge_my_club", "Kulübüm (Organizatör)")}`
                        : `🟣 ${t("cal_badge_global_club", "Küresel Kulüp / Etkinlik")}`
                      : selectedSession.role === "teacher"
                      ? `🔵 ${t("cal_badge_teaching", "Verdiğim Ders")}`
                      : `🟢 ${t("cal_badge_attending", "Aldığım Ders")}`}
                  </span>

                  {selectedSession.status === "completed" ? (
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-300 text-slate-800 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300 text-[10px] font-bold inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                      <span>{t("cal_badge_completed_ro", "Tamamlandı (Salt Okunur)")}</span>
                    </span>
                  ) : selectedSession.status === "live" ? (
                    <span className="px-2 py-0.5 rounded-full bg-rose-100 border border-rose-300 text-rose-800 dark:bg-rose-500/20 dark:border-rose-500/40 dark:text-rose-300 text-[10px] font-black animate-pulse">
                      🔴 {t("ev_room_live_badge", "CANLI")}
                    </span>
                  ) : null}
                </div>

                <h4 className="text-base font-black text-slate-900 dark:text-white truncate">
                  {selectedSession.class_name}
                </h4>
              </div>

              <button
                type="button"
                onClick={() => setSelectedSession(null)}
                className="p-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div className="flex items-center gap-2 text-indigo-700 dark:text-indigo-300 font-semibold">
                <Calendar className="w-4 h-4 shrink-0" />
                <span>{formatLocalDateTime(selectedSession.session_date_utc)}</span>
              </div>

              <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                <Clock className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                <span>
                  {t("cal_time_label", "Saat")}:{" "}
                  {formatHourRange(
                    selectedSession.session_date_utc,
                    selectedSession.ended_at,
                    selectedSession.duration_minutes || 60,
                    activeLocale,
                    userTimezone
                  )}{" "}
                  •{" "}
                  <strong>
                    {selectedSession.status === "completed"
                      ? `${selectedSession.actual_duration_minutes ?? selectedSession.duration_minutes ?? 60} ${t("cal_lasted_min", "dk sürdü")}`
                      : `${selectedSession.duration_minutes || 60} ${t("cal_planned_min", "dk planlı")}`}
                  </strong>
                </span>
              </div>

              <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                <Users className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                {selectedSession.role === "event" ? (
                  <span>
                    {selectedSession.is_host
                      ? t("cal_you_are_host", "Organizatör sensin")
                      : t("cal_global_club_attendee", "Küresel Dil Kulübü Katılımcısı")}
                    {selectedSession.invite_slug
                      ? ` • ${t("cal_code_label", "Kod")}: ${selectedSession.invite_slug}`
                      : ""}
                  </span>
                ) : selectedSession.role === "teacher" ? (
                  <span>
                    {t("cal_participants_label", "Katılımcılar")}:{" "}
                    {selectedSession.attendee_names && selectedSession.attendee_names.length > 0
                      ? selectedSession.attendee_names.join(", ")
                      : `${selectedSession.attendees_count ?? 0} ${t("cal_students_unit", "Öğrenci")}`}
                  </span>
                ) : (
                  <span>
                    {t("cal_teacher_label", "Eğitmen")}:{" "}
                    {selectedSession.teacher_name || t("cal_teacher_label", "Eğitmen")}
                  </span>
                )}
              </div>
            </div>

            {selectedSession.status !== "completed" && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {selectedSession.role === "event" ? (
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedSession;
                      setSelectedSession(null);
                      if (onOpenEvent) {
                        onOpenEvent(target);
                      } else if (typeof window !== "undefined" && target.invite_slug) {
                        window.location.href = `/events/${encodeURIComponent(target.invite_slug)}`;
                      }
                    }}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Globe2 className="w-3.5 h-3.5" />
                    <span>
                      {selectedSession.status === "live"
                        ? `🔴 ${t("cal_enter_live_club", "Canlı Kulüp Odasına Gir")}`
                        : `🌍 ${t("cal_go_club_room", "Kulüp Odasına Git")}`}
                    </span>
                  </button>
                ) : selectedSession.role === "teacher" ? (
                  <button
                    type="button"
                    disabled={startingSessionId === selectedSession.session_id}
                    onClick={() => {
                      const target = selectedSession;
                      setSelectedSession(null);
                      onTeacherStartOrEnter(target);
                    }}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {startingSessionId === selectedSession.session_id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Video className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {selectedSession.status === "live"
                        ? `🔴 ${t("cal_enter_live_room", "Odaya Gir (Canlı)")}`
                        : t("cal_start_enter_lesson", "Dersi Başlat / Odaya Gir")}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedSession;
                      setSelectedSession(null);
                      onStudentJoin(target);
                    }}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Tv className="w-3.5 h-3.5" />
                    <span>
                      {selectedSession.status === "live"
                        ? `🔴 ${t("cal_join_live_lesson", "Canlı Derse Katıl")}`
                        : t("cal_join_lesson", "Derse Katıl")}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    const joinUrl =
                      typeof window !== "undefined"
                        ? selectedSession.role === "event" && selectedSession.invite_slug
                          ? `${window.location.origin}/events/${encodeURIComponent(
                              selectedSession.invite_slug
                            )}`
                          : `${window.location.origin}/classroom/board?classId=${encodeURIComponent(
                              selectedSession.class_id
                            )}&sessionId=${encodeURIComponent(selectedSession.session_id)}`
                        : "";
                    downloadSessionIcs({
                      title: selectedSession.class_name,
                      scheduledAtUtc:
                        selectedSession.session_date_utc || new Date().toISOString(),
                      durationMinutes: selectedSession.duration_minutes || 60,
                      joinUrl,
                      roleLabel:
                        selectedSession.role === "event"
                          ? t("events_page_title", "Küresel Dil Kulübü")
                          : selectedSession.role === "teacher"
                          ? t("cal_badge_teaching", "Verdiğim Ders")
                          : t("cal_badge_attending", "Aldığım Ders"),
                    });
                  }}
                  className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-indigo-300 text-xs font-bold cursor-pointer"
                >
                  📅 {t("cal_download_ics", ".ics İndir")}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* BOŞ SAAT HÜCRESİNDEN HIZLI SEÇİM POPOVER'I (YENİ SINIF vs YENİ KULÜP / EVENT) */}
      {pendingSlotChoice && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPendingSlotChoice(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in duration-150"
        >
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700/80 p-5 shadow-2xl space-y-4 text-slate-900 dark:text-slate-100"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h4 className="text-sm font-black text-slate-900 dark:text-white">
                  {t("cal_slot_choice_title", "Bu Saat İçin Ne Oluşturmak İstersiniz?")}
                </h4>
                <p className="text-xs text-indigo-600 dark:text-indigo-300 font-mono font-semibold mt-0.5">
                  📅 {pendingSlotChoice.slotLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingSlotChoice(null)}
                className="p-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 cursor-pointer"
                aria-label={t("ev_close", "Kapat")}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  const iso = pendingSlotChoice.slotIso;
                  setPendingSlotChoice(null);
                  onSelectEmptySlot(iso);
                }}
                className="w-full p-3.5 rounded-2xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-500/15 dark:hover:bg-sky-500/25 border border-sky-300 dark:border-sky-500/40 text-left flex items-center gap-3 transition cursor-pointer"
              >
                <div className="w-10 h-10 rounded-xl bg-sky-500/20 border border-sky-500/35 flex items-center justify-center text-sky-600 dark:text-sky-300 shrink-0">
                  <GraduationCap className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs font-black text-slate-900 dark:text-white">
                    🏫 {t("cal_slot_new_class", "Yeni Sınıf Aç")}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400">
                    {t("cal_slot_new_class_desc", "Özel veya grup sınıfı planla")}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  const iso = pendingSlotChoice.slotIso;
                  setPendingSlotChoice(null);
                  onCreateEventFromSlot?.(iso);
                }}
                className="w-full p-3.5 rounded-2xl bg-violet-50 hover:bg-violet-100 dark:bg-violet-500/15 dark:hover:bg-violet-500/25 border border-violet-300 dark:border-violet-500/40 text-left flex items-center gap-3 transition cursor-pointer"
              >
                <div className="w-10 h-10 rounded-xl bg-violet-500/20 border border-violet-500/35 flex items-center justify-center text-violet-600 dark:text-violet-300 shrink-0">
                  <Globe2 className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs font-black text-slate-900 dark:text-white">
                    🌍 {t("cal_slot_new_club", "Yeni Kulüp / Etkinlik Aç")}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400">
                    {t("cal_slot_new_club_desc", "Küresel konuşma, okuma veya yazma kulübü başlat")}
                  </div>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
