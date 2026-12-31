"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Calendar,
  Archive,
  Clock,
  Users,
  Video,
  Tv,
  Search,
  Globe,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  AlertTriangle,
  Trash2,
} from "lucide-react";
import { API_BASE } from "../../config";
import { getAuthToken } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { useProfile } from "../../context/ProfileContext";
import WeeklyScheduleGrid, {
  GridRoleFilter,
  GridRoleTaggedSession,
} from "./WeeklyScheduleGrid";
import {
  getUserTimeZone,
  formatLocalDateTime,
} from "../../utils/calendarUtils";

export interface TimelineSessionItem {
  session_id: string;
  class_id: string;
  class_name: string;
  session_date_utc?: string | null;
  duration_minutes?: number;
  actual_duration_minutes?: number | null;
  status: string;
  started_at?: string | null;
  ended_at?: string | null;
  join_code?: string | null;
  price?: number;
  monthly_price?: number;
  currency?: string;
  billing_model?: string;
  attendee_names?: string[];
  attendees_count?: number;
  invite_slug?: string | null;
  teacher_id?: string | null;
  teacher_name?: string | null;
  payment_type?: string;
  payment_status?: string;
  material_url?: string | null;
  attachment_url?: string | null;
}

type RoleTaggedSession = GridRoleTaggedSession;

export interface ClassroomTimelineViewProps {
  userId?: string | null;
  refreshTrigger?: number;
  onCreateFromSlot?: (isoUtcString: string) => void;
  onCreateEventFromSlot?: (isoUtcString: string) => void;
  onTimelineLoaded?: (counts: {
    activeCount: number;
    archiveCount: number;
  }) => void;
}

function getPaymentModelLabel(
  session: TimelineSessionItem,
  t: (k: string, fb?: string) => string
): string {
  const bm = String(session.billing_model || "").toLowerCase();
  const price = Number(session.price || 0);
  const mp = Number(session.monthly_price || 0);
  if (bm === "both" || (price > 0 && mp > 0)) return t("cal_pay_both", "Ders Başı & Aylık");
  if (bm === "monthly" || mp > 0) return t("cal_pay_monthly", "Aylık Paket");
  if (bm === "per_session" || price > 0) return t("cal_pay_per_session", "Ders Başı");
  return t("ev_free_badge", "Ücretsiz");
}

function getTicketStatusLabel(
  session: TimelineSessionItem,
  t: (k: string, fb?: string) => string
): string {
  const pType = String(session.payment_type || "").toLowerCase();
  const pStatus = String(session.payment_status || "").toLowerCase();
  if (pType === "monthly" || pStatus === "subscription_active") return t("cal_ticket_monthly_active", "Aylık Paket (Aktif)");
  if (pType === "per_session" || pStatus === "paid") return t("cal_ticket_paid", "Bilet Onaylı");
  return t("cal_ticket_free", "Ücretsiz Kayıt");
}

function formatArchiveDateTimeRange(
  startIso?: string | null,
  endedIso?: string | null,
  fallbackDuration: number = 60
): string {
  const baseIso = startIso || endedIso;
  if (!baseIso) return "Tarih belirtilmedi";
  const startDate = new Date(baseIso);
  if (isNaN(startDate.getTime())) return "Geçersiz Tarih";
  const endDate =
    endedIso && !isNaN(new Date(endedIso).getTime())
      ? new Date(endedIso)
      : new Date(startDate.getTime() + Math.max(1, fallbackDuration) * 60 * 1000);

  const tz = getUserTimeZone();
  const datePart = new Intl.DateTimeFormat("tr-TR", {
    day: "numeric",
    month: "short",
    year: "numeric",
    weekday: "short",
    timeZone: tz,
  }).format(startDate);
  const sTime = new Intl.DateTimeFormat("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: tz,
  }).format(startDate);
  const eTime = new Intl.DateTimeFormat("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: tz,
  }).format(endDate);

  return `${datePart} • ${sTime} – ${eTime}`;
}

interface ParsedTimelineSnapshot {
  teachingActive: TimelineSessionItem[];
  attendingActive: TimelineSessionItem[];
  teachingArchive: TimelineSessionItem[];
  attendingArchive: TimelineSessionItem[];
  eventActive: GridRoleTaggedSession[];
  eventArchive: GridRoleTaggedSession[];
}

const TIMELINE_CACHE_PREFIX = "vocaship_timeline_cache_v1_";
const TIMELINE_CACHE_TTL_MS = 5 * 60 * 1000; // 5 dk stale-while-revalidate önbellek
const TIMELINE_FETCH_TIMEOUT_MS = 18000; // 18 sn zaman aşımı koruması
const memoryTimelineCache = new Map<string, { ts: number; data: ParsedTimelineSnapshot }>();

function readTimelineCache(userId: string): ParsedTimelineSnapshot | null {
  const mem = memoryTimelineCache.get(userId);
  if (mem && Date.now() - mem.ts < TIMELINE_CACHE_TTL_MS) {
    return mem.data;
  }
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(`${TIMELINE_CACHE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts?: number; data?: ParsedTimelineSnapshot };
    if (parsed?.data && typeof parsed.ts === "number" && Date.now() - parsed.ts < TIMELINE_CACHE_TTL_MS) {
      memoryTimelineCache.set(userId, { ts: parsed.ts, data: parsed.data });
      return parsed.data;
    }
  } catch {}
  return null;
}

function writeTimelineCache(userId: string, data: ParsedTimelineSnapshot): void {
  const entry = { ts: Date.now(), data };
  memoryTimelineCache.set(userId, entry);
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(`${TIMELINE_CACHE_PREFIX}${userId}`, JSON.stringify(entry));
  } catch {}
}

function parseTimelinePayload(data: any): ParsedTimelineSnapshot {
  const tActive: TimelineSessionItem[] = Array.isArray(data?.teaching_active)
    ? data.teaching_active
    : (data?.teaching_sessions || []).filter(
        (s: any) => s.status !== "completed" && s.status !== "expired"
      );
  const aActive: TimelineSessionItem[] = Array.isArray(data?.attending_active)
    ? data.attending_active
    : (data?.attending_sessions || []).filter(
        (s: any) => s.status !== "completed" && s.status !== "expired"
      );
  const tArch: TimelineSessionItem[] = Array.isArray(data?.teaching_archive)
    ? data.teaching_archive
    : (data?.teaching_sessions || []).filter(
        (s: any) => s.status === "completed" || s.status === "expired"
      );
  const aArch: TimelineSessionItem[] = Array.isArray(data?.attending_archive)
    ? data.attending_archive
    : (data?.attending_sessions || []).filter(
        (s: any) => s.status === "completed" || s.status === "expired"
      );

  const rawMyEvents: any[] = Array.isArray(data?.my_events) ? data.my_events : [];
  const closedEventStatuses = new Set(["completed", "expired", "cancelled", "no_show"]);
  const mappedEvents: GridRoleTaggedSession[] = rawMyEvents
    .filter((ev: any) => ev && ev.id)
    .map((ev: any) => {
      const vis = String(ev.visibility_status || "draft_invite_only").toLowerCase();
      const isHostEvent = ev.user_role === "host" || Boolean(ev.is_host);
      return {
        session_id: `event-${ev.id}`,
        class_id: String(ev.id),
        class_name: String(ev.title || "Dil Kulübü"),
        session_date_utc: ev.scheduled_at || null,
        ended_at: ev.ended_at || null,
        duration_minutes: Number(ev.duration_minutes || 45),
        status:
          vis === "live"
            ? "live"
            : vis === "completed"
            ? "completed"
            : closedEventStatuses.has(vis)
            ? "expired"
            : "scheduled",
        invite_slug: ev.invite_slug || null,
        price: Number(ev.price || 0),
        currency: ev.currency || "TRY",
        role: "event" as const,
        club_type: ev.club_type || "speaking",
        visibility_status: vis,
        is_host: isHostEvent,
        user_role: isHostEvent ? ("host" as const) : ("participant" as const),
        event_avg_rating:
          typeof ev.event_avg_rating === "number" ? ev.event_avg_rating : null,
        event_rating_count: Math.max(0, Number(ev.event_rating_count || 0)),
        top_tags: Array.isArray(ev.top_tags) ? ev.top_tags : [],
      };
    });

  return {
    teachingActive: tActive,
    attendingActive: aActive,
    teachingArchive: tArch,
    attendingArchive: aArch,
    eventActive: mappedEvents.filter((e) => e.status !== "completed" && e.status !== "expired"),
    eventArchive: mappedEvents.filter((e) => e.status === "completed" || e.status === "expired"),
  };
}

export default function ClassroomTimelineView({
  userId,
  refreshTrigger = 0,
  onCreateFromSlot,
  onCreateEventFromSlot,
  onTimelineLoaded,
}: ClassroomTimelineViewProps) {
  const router = useRouter();
  const { t } = useLanguage();
  const { userProfile } = useProfile();
  const [subView, setSubView] = useState<"active" | "archive">("active");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [roleFilter, setRoleFilter] = useState<GridRoleFilter>("all");
  const [archiveRoleFilter, setArchiveRoleFilter] = useState<"all" | "host" | "participant">("all");
  const [searchQuery, setSearchQuery] = useState("");

  const [teachingActive, setTeachingActive] = useState<TimelineSessionItem[]>([]);
  const [attendingActive, setAttendingActive] = useState<TimelineSessionItem[]>([]);
  const [teachingArchive, setTeachingArchive] = useState<TimelineSessionItem[]>([]);
  const [attendingArchive, setAttendingArchive] = useState<TimelineSessionItem[]>([]);
  const [eventActive, setEventActive] = useState<GridRoleTaggedSession[]>([]);
  const [eventArchive, setEventArchive] = useState<GridRoleTaggedSession[]>([]);

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [startingSessionId, setStartingSessionId] = useState<string | null>(null);
  const [removingCalendarSessionId, setRemovingCalendarSessionId] = useState<string | null>(null);

  const onTimelineLoadedRef = useRef(onTimelineLoaded);
  onTimelineLoadedRef.current = onTimelineLoaded;
  const tRef = useRef(t);
  tRef.current = t;
  const activeAbortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef<number>(0);

  const userTimezone = useMemo(
    () => getUserTimeZone(userProfile?.country_code),
    [userProfile?.country_code]
  );

  const applySnapshot = useCallback((snap: ParsedTimelineSnapshot) => {
    setTeachingActive(snap.teachingActive);
    setAttendingActive(snap.attendingActive);
    setTeachingArchive(snap.teachingArchive);
    setAttendingArchive(snap.attendingArchive);
    setEventActive(snap.eventActive);
    setEventArchive(snap.eventArchive);
    onTimelineLoadedRef.current?.({
      activeCount:
        snap.teachingActive.length + snap.attendingActive.length + snap.eventActive.length,
      archiveCount:
        snap.teachingArchive.length + snap.attendingArchive.length + snap.eventArchive.length,
    });
  }, []);

  const loadTimeline = useCallback(
    async (options?: { forceFresh?: boolean }) => {
      const forceFresh = Boolean(options?.forceFresh);
      if (!userId) {
        setLoadError(null);
        setIsLoading(false);
        applySnapshot({
          teachingActive: [],
          attendingActive: [],
          teachingArchive: [],
          attendingArchive: [],
          eventActive: [],
          eventArchive: [],
        });
        return;
      }

      // 1) Stale-while-revalidate: Önbellekte veri varsa anında ekrana bas, güncel veriyi sessizce çek
      const cached = !forceFresh ? readTimelineCache(userId) : null;
      if (cached) {
        applySnapshot(cached);
      }

      // Önceki devam eden isteği temizle
      if (activeAbortRef.current) {
        try {
          activeAbortRef.current.abort("Replaced by newer request");
        } catch {}
      }

      const controller = new AbortController();
      activeAbortRef.current = controller;
      const mySeq = ++requestSeqRef.current;
      let timedOut = false;
      const timeoutId = setTimeout(() => {
        timedOut = true;
        controller.abort("Timeline request timed out");
      }, TIMELINE_FETCH_TIMEOUT_MS);

      setIsLoading(true);
      setLoadError(null);

      try {
        const [timelineResult] = await Promise.allSettled([
          fetch(
            `${API_BASE}/api/v1/classroom/timeline?user_id=${encodeURIComponent(userId)}&archive_limit=50`,
            {
              signal: controller.signal,
              cache: forceFresh ? "no-store" : "default",
            }
          ).then(async (res) => {
            if (!res.ok) {
              throw new Error(`HTTP_${res.status}`);
            }
            return res.json();
          }),
        ]);

        if (mySeq !== requestSeqRef.current) return;

        if (timelineResult.status === "fulfilled") {
          const snapshot = parseTimelinePayload(timelineResult.value);
          writeTimelineCache(userId, snapshot);
          applySnapshot(snapshot);
          setLoadError(null);
        } else {
          const reason: any = timelineResult.reason;
          const isReplaced =
            reason === "Replaced by newer request" ||
            String(reason?.message || reason || "").includes("Replaced by newer request");
          if (isReplaced) return;

          if (timedOut || reason === "Timeline request timed out" || reason?.name === "AbortError") {
            setLoadError(
              tRef.current(
                "cal_load_timeout_err",
                "Takvim sunucusu geç yanıt verdi (zaman aşımı). Lütfen tekrar deneyin."
              )
            );
          } else {
            setLoadError(
              tRef.current(
                "cal_load_failed_err",
                "Ders takvimi şu an yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin."
              )
            );
          }
          console.warn("[ClassroomTimelineView] Timeline yüklenemedi:", reason);
        }
      } catch (err: any) {
        if (mySeq !== requestSeqRef.current) return;
        const isReplaced =
          err === "Replaced by newer request" ||
          String(err?.message || err || "").includes("Replaced by newer request");
        if (!isReplaced) {
          setLoadError(
            timedOut
              ? tRef.current(
                  "cal_load_timeout_err",
                  "Takvim sunucusu geç yanıt verdi (zaman aşımı). Lütfen tekrar deneyin."
                )
              : tRef.current(
                  "cal_load_failed_err",
                  "Ders takvimi şu an yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin."
                )
          );
          console.warn("[ClassroomTimelineView] Timeline istisnası:", err);
        }
      } finally {
        clearTimeout(timeoutId);
        if (activeAbortRef.current === controller) {
          activeAbortRef.current = null;
        }
        if (mySeq === requestSeqRef.current) {
          setIsLoading(false);
        }
      }
    },
    [userId, applySnapshot]
  );

  // Yalnızca userId veya açık refreshTrigger değiştiğinde tetiklenir (asla parent re-render döngüsüne girmez)
  useEffect(() => {
    void loadTimeline({ forceFresh: refreshTrigger > 0 });
    return () => {
      if (activeAbortRef.current) {
        try {
          activeAbortRef.current.abort("Replaced by newer request");
        } catch {}
        activeAbortRef.current = null;
      }
    };
  }, [loadTimeline, refreshTrigger]);

  // Başka bir bileşenden kulüp takvime eklendiğinde/çıkarıldığında bu görünümü anında güncelle
  useEffect(() => {
    const onScheduleUpdated = () => {
      void loadTimeline({ forceFresh: true });
    };
    window.addEventListener("vocaship-schedule-updated", onScheduleUpdated);
    return () => window.removeEventListener("vocaship-schedule-updated", onScheduleUpdated);
  }, [loadTimeline]);

  const handleRemoveEventFromCalendar = useCallback(
    async (session: GridRoleTaggedSession) => {
      if (!userId || session.role !== "event" || session.is_host) return;
      const eventId = String(session.class_id || "").trim();
      if (!eventId) return;
      setRemovingCalendarSessionId(session.session_id);
      try {
        const token = getAuthToken();
        const res = await fetch(
          `${API_BASE}/api/v1/events/${encodeURIComponent(
            eventId
          )}/calendar?user_id=${encodeURIComponent(userId)}`,
          {
            method: "DELETE",
            headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          }
        );
        if (res.ok) {
          const nextEvActive = eventActive.filter((e) => e.class_id !== eventId);
          const nextEvArch = eventArchive.filter((e) => e.class_id !== eventId);
          const nextSnap: ParsedTimelineSnapshot = {
            teachingActive,
            attendingActive,
            teachingArchive,
            attendingArchive,
            eventActive: nextEvActive,
            eventArchive: nextEvArch,
          };
          writeTimelineCache(userId, nextSnap);
          applySnapshot(nextSnap);
          if (typeof window !== "undefined") {
            window.dispatchEvent(
              new CustomEvent("vocaship-event-calendar-toggled", {
                detail: { eventId, inCalendar: false },
              })
            );
            window.dispatchEvent(new Event("vocaship-schedule-updated"));
          }
        }
      } catch (err) {
        console.warn("[ClassroomTimelineView] Takvimden çıkarma hatası:", err);
      } finally {
        setRemovingCalendarSessionId(null);
      }
    },
    [
      userId,
      teachingActive,
      attendingActive,
      teachingArchive,
      attendingArchive,
      eventActive,
      eventArchive,
      applySnapshot,
    ]
  );

  const allActiveForGrid = useMemo<GridRoleTaggedSession[]>(() => {
    const merged: GridRoleTaggedSession[] = [
      ...teachingActive.map((s) => ({ ...s, role: "teacher" as const })),
      ...attendingActive.map((s) => ({ ...s, role: "student" as const })),
      ...eventActive,
    ];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return merged;
    return merged.filter(
      (item) =>
        item.class_name?.toLowerCase().includes(q) ||
        item.teacher_name?.toLowerCase().includes(q) ||
        item.attendee_names?.some((n) => n.toLowerCase().includes(q))
    );
  }, [teachingActive, attendingActive, eventActive, searchQuery]);

  const activeItems = useMemo<RoleTaggedSession[]>(() => {
    const merged: RoleTaggedSession[] = [
      ...teachingActive.map((s) => ({ ...s, role: "teacher" as const })),
      ...attendingActive.map((s) => ({ ...s, role: "student" as const })),
      ...eventActive,
    ];

    const q = searchQuery.trim().toLowerCase();
    const filtered = merged.filter((item) => {
      if (roleFilter !== "all" && item.role !== roleFilter) return false;
      if (!q) return true;
      return (
        item.class_name?.toLowerCase().includes(q) ||
        item.teacher_name?.toLowerCase().includes(q) ||
        item.attendee_names?.some((n) => n.toLowerCase().includes(q))
      );
    });

    return filtered.sort((a, b) => {
      if (a.status === "live" && b.status !== "live") return -1;
      if (b.status === "live" && a.status !== "live") return 1;
      return String(a.session_date_utc || "").localeCompare(String(b.session_date_utc || ""));
    });
  }, [teachingActive, attendingActive, eventActive, roleFilter, searchQuery]);

  const allArchiveSearched = useMemo<RoleTaggedSession[]>(() => {
    const merged: RoleTaggedSession[] = [
      ...teachingArchive.map((s) => ({ ...s, role: "teacher" as const, user_role: "host" as const })),
      ...attendingArchive.map((s) => ({ ...s, role: "student" as const, user_role: "participant" as const })),
      ...eventArchive,
    ];

    const q = searchQuery.trim().toLowerCase();
    const filtered = merged.filter((item) => {
      if (!q) return true;
      return (
        item.class_name?.toLowerCase().includes(q) ||
        item.teacher_name?.toLowerCase().includes(q) ||
        item.attendee_names?.some((n) => n.toLowerCase().includes(q))
      );
    });

    return filtered.sort((a, b) =>
      String(b.ended_at || b.session_date_utc || "").localeCompare(
        String(a.ended_at || a.session_date_utc || "")
      )
    );
  }, [teachingArchive, attendingArchive, eventArchive, searchQuery]);

  const archiveRoleCounts = useMemo(() => {
    let hostCount = 0;
    let participantCount = 0;
    for (const item of allArchiveSearched) {
      const isHostItem =
        item.role === "event"
          ? item.user_role === "host" || Boolean(item.is_host)
          : item.role === "teacher";
      if (isHostItem) hostCount += 1;
      else participantCount += 1;
    }
    return {
      all: allArchiveSearched.length,
      host: hostCount,
      participant: participantCount,
    };
  }, [allArchiveSearched]);

  const archiveItems = useMemo<RoleTaggedSession[]>(() => {
    if (archiveRoleFilter === "all") return allArchiveSearched;
    return allArchiveSearched.filter((item) => {
      const isHostItem =
        item.role === "event"
          ? item.user_role === "host" || Boolean(item.is_host)
          : item.role === "teacher";
      return archiveRoleFilter === "host" ? isHostItem : !isHostItem;
    });
  }, [allArchiveSearched, archiveRoleFilter]);

  const handleTeacherStartOrEnter = async (session: RoleTaggedSession) => {
    const boardUrl = `/classroom/board?classId=${encodeURIComponent(
      session.class_id
    )}&sessionId=${encodeURIComponent(session.session_id)}&live=1&role=teacher&className=${encodeURIComponent(
      session.class_name
    )}`;

    if (session.status === "live") {
      router.push(boardUrl);
      return;
    }

    setStartingSessionId(session.session_id);
    try {
      await fetch(
        `${API_BASE}/api/v1/classroom/sessions/${encodeURIComponent(session.session_id)}/start`,
        { method: "POST" }
      );
    } catch {
      // Ağ hatasında dahi canlı odaya geçişi bloklama
    } finally {
      setStartingSessionId(null);
      router.push(boardUrl);
    }
  };

  const totalActiveCount = teachingActive.length + attendingActive.length + eventActive.length;
  const totalArchiveCount = teachingArchive.length + attendingArchive.length + eventArchive.length;

  return (
    <div className="rounded-3xl bg-white dark:bg-[#111827]/95 border border-slate-200 dark:border-slate-800/80 p-4 sm:p-5 shadow-xl space-y-4 text-slate-900 dark:text-slate-100">
      {/* ÜST ALT-GÖRÜNÜM SEKMELERİ + ARAMA / SAAT DİLİMİ */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800/80">
        <div className="flex items-center p-1 rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold">
          <button
            type="button"
            onClick={() => setSubView("active")}
            className={`px-3.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5 ${
              subView === "active"
                ? "bg-indigo-600 text-white shadow-sm"
                : "text-slate-700 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            <span>📅 {t("cal_tab_active_timeline", "Aktif Ders Takvimi")}</span>
            <span
              className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full ${
                subView === "active"
                  ? "bg-white/20 text-white"
                  : "bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
              }`}
            >
              {totalActiveCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSubView("archive")}
            className={`px-3.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5 ${
              subView === "archive"
                ? "bg-indigo-600 text-white shadow-sm"
                : "text-slate-700 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            <span>🗂️ {t("cal_tab_passive_archive", "Pasif Ders Arşivi")}</span>
            <span
              className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full ${
                subView === "archive"
                  ? "bg-white/20 text-white"
                  : "bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
              }`}
            >
              {totalArchiveCount}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-300">
            <Globe className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>{userTimezone}</span>
          </span>

          <div className="relative w-48 sm:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder={t("cal_search_placeholder", "Ders, kulüp veya eğitmen ara...")}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <button
            type="button"
            onClick={() => void loadTimeline({ forceFresh: true })}
            disabled={isLoading}
            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-950 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            title={t("cal_refresh_title", "Takvimi Yenile")}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin text-indigo-500" : ""}`} />
          </button>
        </div>
      </div>

      {/* AKTİF TAKVİM GÖRÜNÜM ANAHTARI & LİSTE FİLTRE HAPLARI */}
      {subView === "active" && (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {viewMode === "list" ? (
            <div className="flex flex-wrap items-center gap-2">
              {[
                { id: "all" as const, label: `${t("cal_filter_all", "Tümü")} (${totalActiveCount})` },
                { id: "teacher" as const, label: `🔵 ${t("cal_filter_teacher_full", "Verdiğim Dersler")} (${teachingActive.length})` },
                { id: "student" as const, label: `🟢 ${t("cal_filter_student_full", "Aldığım Dersler")} (${attendingActive.length})` },
                { id: "event" as const, label: `🟣 ${t("cal_filter_events", "Kulüpler / Etkinlikler")} (${eventActive.length})` },
              ].map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setRoleFilter(pill.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold border transition cursor-pointer ${
                    roleFilter === pill.id
                      ? "bg-indigo-600 text-white border-indigo-500 shadow-sm"
                      : "bg-slate-100 dark:bg-slate-950 border-slate-300 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          ) : (
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {t("cal_slot_hint", "Boş bir saat hücresine tıklayarak o tarih ve saatle hemen yeni ders veya kulüp planlayabilirsiniz.")}
            </div>
          )}

          {/* Görünüm Anahtarı: Haftalık Izgara (Varsayılan) vs Liste */}
          <div className="flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-bold shrink-0">
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                viewMode === "grid"
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              📅 {t("cal_view_weekly_grid", "Haftalık Izgara")}
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                viewMode === "list"
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              📋 {t("cal_view_list", "Liste")}
            </button>
          </div>
        </div>
      )}

      {/* PASİF ARŞİV 3'LÜ ROL FİLTRE HAPI (Tümü | 👑 Yönettiğim | 🎙️ Katıldığım) */}
      {subView === "archive" && (
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              {
                id: "all" as const,
                label: `${t("archive_role_all", "Tümü")} (${archiveRoleCounts.all})`,
              },
              {
                id: "host" as const,
                label: `👑 ${t("archive_role_host", "Yönettiğim")} (${archiveRoleCounts.host})`,
              },
              {
                id: "participant" as const,
                label: `🎙️ ${t("archive_role_participant", "Katıldığım")} (${archiveRoleCounts.participant})`,
              },
            ]
          ).map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setArchiveRoleFilter(pill.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-bold border transition cursor-pointer ${
                archiveRoleFilter === pill.id
                  ? pill.id === "host"
                    ? "bg-amber-500 text-slate-950 border-amber-400 shadow-sm"
                    : pill.id === "participant"
                    ? "bg-violet-600 text-white border-violet-500 shadow-sm"
                    : "bg-indigo-600 text-white border-indigo-500 shadow-sm"
                  : "bg-slate-100 dark:bg-slate-950 border-slate-300 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>
      )}

      {/* HATA BİLDİRİM ŞERİDİ (Önbellekten veri varken arka plan yenileme başarısız olursa) */}
      {loadError && (totalActiveCount > 0 || totalArchiveCount > 0) && (
        <div className="px-3.5 py-2.5 rounded-2xl border border-amber-400/40 bg-amber-500/10 text-amber-800 dark:text-amber-200 text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            disabled={isLoading}
            onClick={() => void loadTimeline({ forceFresh: true })}
            className="px-3 py-1 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-black text-xs flex items-center gap-1.5 transition cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-3 h-3 ${isLoading ? "animate-spin" : ""}`} />
            <span>{t("cal_retry_btn", "Tekrar Dene")}</span>
          </button>
        </div>
      )}

      {/* GÖVDE İÇERİĞİ */}
      {loadError && totalActiveCount === 0 && totalArchiveCount === 0 ? (
        <div className="p-8 rounded-2xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/20 flex flex-col items-center justify-center text-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-rose-500/15 border border-rose-500/35 flex items-center justify-center text-rose-500">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <p className="text-sm font-bold text-slate-900 dark:text-white max-w-md">
            {loadError}
          </p>
          <button
            type="button"
            disabled={isLoading}
            onClick={() => void loadTimeline({ forceFresh: true })}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-black flex items-center gap-2 shadow-md transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
            <span>🔄 {t("cal_retry_btn", "Tekrar Dene")}</span>
          </button>
        </div>
      ) : isLoading && totalActiveCount === 0 && totalArchiveCount === 0 ? (
        <div className="p-10 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-center gap-3 text-sm text-slate-600 dark:text-slate-300">
          <Loader2 className="w-5 h-5 animate-spin text-indigo-600 dark:text-indigo-400" />
          <span>{t("cal_syncing", "Ders takvimi senkronize ediliyor...")}</span>
        </div>
      ) : subView === "active" ? (
        viewMode === "grid" ? (
          <WeeklyScheduleGrid
            activeSessions={allActiveForGrid}
            archiveSessions={archiveItems}
            roleFilter={roleFilter}
            onRoleFilterChange={setRoleFilter}
            onTeacherStartOrEnter={handleTeacherStartOrEnter}
            onStudentJoin={(session) => {
              router.push(
                `/classroom/board?classId=${encodeURIComponent(
                  session.class_id
                )}&sessionId=${encodeURIComponent(session.session_id)}&role=student&className=${encodeURIComponent(
                  session.class_name
                )}`
              );
            }}
            onOpenEvent={(session) => {
              router.push(
                `/events/${encodeURIComponent(session.invite_slug || session.class_id)}`
              );
            }}
            onRemoveEventFromCalendar={handleRemoveEventFromCalendar}
            onSelectEmptySlot={(iso) => onCreateFromSlot?.(iso)}
            onCreateEventFromSlot={(iso) => onCreateEventFromSlot?.(iso)}
            startingSessionId={startingSessionId}
            removingCalendarSessionId={removingCalendarSessionId}
          />
        ) : activeItems.length === 0 ? (
          <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-center space-y-2">
            <Clock className="w-7 h-7 mx-auto text-slate-400 dark:text-slate-500" />
            <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
              {t("cal_empty_active_title", "Aktif Takvimde Planlı Ders Bulunmuyor")}
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {t("cal_empty_active_desc", "Yeni bir ders veya kulüp oluşturduğunuzda ya da bir etkinliğe katıldığınızda burada yerel saatinizle görünecektir.")}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-h-[62vh] overflow-y-auto pr-1">
            {activeItems.map((session) => {
              const isTeacher = session.role === "teacher";
              const isEvent = session.role === "event";
              const isLive = session.status === "live";
              const eventSlug = session.invite_slug || session.class_id;
              const joinUrl =
                typeof window !== "undefined"
                  ? isEvent
                    ? `${window.location.origin}/events/${encodeURIComponent(eventSlug)}`
                    : `${window.location.origin}/classroom/board?classId=${encodeURIComponent(
                        session.class_id
                      )}&sessionId=${encodeURIComponent(session.session_id)}&className=${encodeURIComponent(
                        session.class_name
                      )}`
                  : "";

              return (
                <div
                  key={`${session.role}-${session.session_id}`}
                  className={`p-4 rounded-2xl border bg-slate-50 dark:bg-slate-950/80 border-slate-200 dark:border-slate-800 hover:shadow-md transition space-y-3 ${
                    isEvent
                      ? "border-l-4 border-l-violet-500"
                      : isTeacher
                      ? "border-l-4 border-l-sky-500"
                      : "border-l-4 border-l-emerald-500"
                  }`}
                >
                  {/* Üst Rozetler ve .ics Butonu */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isEvent ? (
                          <span className="px-2 py-0.5 rounded-full bg-violet-500/15 border border-violet-500/30 text-violet-800 dark:text-violet-300 text-[10px] font-bold">
                            🟣 {session.is_host ? t("cal_badge_my_club", "Kulübüm (Organizatör)") : t("cal_badge_global_club", "Küresel Kulüp / Etkinlik")}
                          </span>
                        ) : isTeacher ? (
                          <span className="px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/30 text-sky-800 dark:text-sky-300 text-[10px] font-bold">
                            🔵 {t("cal_badge_teaching", "Verdiğim Ders")}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold">
                            🟢 {t("cal_badge_attending", "Aldığım Ders")}
                          </span>
                        )}

                        <span className="px-2 py-0.5 rounded-full bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-semibold">
                          {isEvent
                            ? Number(session.price || 0) > 0
                              ? `💰 ${session.price} ${session.currency || "TRY"}`
                              : `🟢 ${t("cal_free_pro", "Ücretsiz (PRO)")}`
                            : isTeacher
                            ? getPaymentModelLabel(session, t)
                            : getTicketStatusLabel(session, t)}
                        </span>

                        {isLive && (
                          <span className="px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/40 text-rose-700 dark:text-rose-300 text-[10px] font-black animate-pulse">
                            🔴 {t("ev_room_live_badge", "CANLI")}
                          </span>
                        )}
                      </div>

                      <h4 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                        {session.class_name}
                      </h4>
                    </div>

                    {isEvent && !session.is_host && (
                      <button
                        type="button"
                        disabled={removingCalendarSessionId === session.session_id}
                        onClick={() => void handleRemoveEventFromCalendar(session)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 text-rose-700 dark:text-rose-300 text-[11px] font-bold transition cursor-pointer shrink-0 disabled:opacity-50"
                        title={t("event_fav_remove", "Favori & Takvimden Çıkar")}
                      >
                        {removingCalendarSessionId === session.session_id ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Trash2 className="w-3 h-3" />
                        )}
                        <span>{t("event_fav_remove", "Favori & Takvimden Çıkar")}</span>
                      </button>
                    )}
                  </div>

                  {/* Yerel Saat & Katılımcı / Eğitmen Bilgisi */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-indigo-700 dark:text-indigo-300 font-semibold">
                      <Calendar className="w-3.5 h-3.5 shrink-0" />
                      <span>{formatLocalDateTime(session.session_date_utc)}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-400">
                      <Users className="w-3.5 h-3.5 shrink-0" />
                      {isEvent ? (
                        <span>
                          {session.club_type === "reading"
                            ? `📖 ${t("events_type_reading", "Okuma Kulübü")}`
                            : session.club_type === "writing"
                            ? `✍️ ${t("events_type_writing", "Yazma Kulübü")}`
                            : `🎙️ ${t("events_type_speaking", "Konuşma Kulübü")}`}
                        </span>
                      ) : isTeacher ? (
                        <span>
                          {session.attendees_count ?? session.attendee_names?.length ?? 0}{" "}
                          {t("cal_registered_students", "Kayıtlı Öğrenci")}
                        </span>
                      ) : (
                        <span>
                          {t("cal_teacher_label", "Eğitmen")}:{" "}
                          {session.teacher_name || t("cal_teacher_label", "Eğitmen")}
                        </span>
                      )}
                    </span>
                  </div>

                  {/* Aksiyon Butonu */}
                  <div>
                    {isEvent ? (
                      <Link
                        href={`/events/${encodeURIComponent(eventSlug)}`}
                        className={`w-full py-2.5 px-3 rounded-xl text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-md transition active:scale-95 ${
                          isLive
                            ? "bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500"
                            : "bg-gradient-to-r from-violet-600 to-purple-600 hover:from-violet-500 hover:to-purple-500"
                        }`}
                      >
                        <Video className="w-3.5 h-3.5" />
                        <span>
                          {isLive
                            ? `🔴 ${t("cal_enter_live_club", "Canlı Kulüp Odasına Gir")}`
                            : `🌍 ${t("cal_go_club_room", "Kulüp Odasına Git")}`}
                        </span>
                      </Link>
                    ) : isTeacher ? (
                      <button
                        type="button"
                        onClick={() => handleTeacherStartOrEnter(session)}
                        disabled={startingSessionId === session.session_id}
                        className={`w-full py-2.5 px-3 rounded-xl text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-md transition active:scale-95 cursor-pointer disabled:opacity-60 ${
                          isLive
                            ? "bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500"
                            : "bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500"
                        }`}
                      >
                        {startingSessionId === session.session_id ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>{t("cal_starting_room", "Oda Başlatılıyor...")}</span>
                          </>
                        ) : (
                          <>
                            <Video className="w-3.5 h-3.5" />
                            <span>
                              {isLive
                                ? `🔴 ${t("cal_enter_live_room", "Odaya Gir (Canlı)")}`
                                : `🔴 ${t("cal_start_enter_lesson", "Dersi Başlat / Odaya Gir")}`}
                            </span>
                          </>
                        )}
                      </button>
                    ) : (
                      <Link
                        href={`/classroom/board?classId=${encodeURIComponent(
                          session.class_id
                        )}&sessionId=${encodeURIComponent(session.session_id)}&role=student&className=${encodeURIComponent(
                          session.class_name
                        )}`}
                        className={`w-full py-2.5 px-3 rounded-xl text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-md transition active:scale-95 ${
                          isLive
                            ? "bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500"
                            : "bg-emerald-600 hover:bg-emerald-500"
                        }`}
                      >
                        <Tv className="w-3.5 h-3.5" />
                        <span>
                          {isLive
                            ? `🔴 ${t("cal_join_live_lesson", "Canlı Derse Katıl")}`
                            : `🖥️ ${t("cal_join_lesson", "Derse Katıl")}`}
                        </span>
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : /* PASİF DERS ARŞİVİ (Salt Okunur Geçmiş Kayıtlar) */
      archiveItems.length === 0 ? (
        <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-center space-y-2">
          <Archive className="w-7 h-7 mx-auto text-slate-400 dark:text-slate-500" />
          <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
            {t("cal_empty_archive_title", "Pasif Ders Arşiviniz Henüz Boş")}
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {t("cal_empty_archive_desc", "Tamamlanan ders ve kulüp oturumlarınız otomatik olarak salt okunur kayıt biçiminde buraya aktarılır.")}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 max-h-[62vh] overflow-y-auto pr-1">
          {archiveItems.map((session) => {
            const isTeacher = session.role === "teacher";
            const isEvent = session.role === "event";
            const isEventHost = isEvent && (session.user_role === "host" || Boolean(session.is_host));
            const isExpired = String(session.status || "").trim().toLowerCase() === "expired";
            const materialLink = session.material_url || session.attachment_url;
            const eventDetailHref = `/events/${encodeURIComponent(
              session.invite_slug || session.class_id
            )}`;

            const cardBody = (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-mono font-semibold text-slate-700 dark:text-slate-300">
                      {formatArchiveDateTimeRange(
                        session.session_date_utc,
                        session.ended_at,
                        session.duration_minutes || (isEvent ? 45 : 60)
                      )}
                    </span>
                    {!isExpired && (
                      <span className="px-2 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-indigo-800 dark:text-indigo-300 text-[10px] font-bold">
                        ⏱️ {session.actual_duration_minutes ?? session.duration_minutes ?? (isEvent ? 45 : 60)}{" "}
                        {t("cal_lasted_min", "dk sürdü")}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {isEvent ? (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          isEventHost
                            ? "bg-amber-500/15 border-amber-500/35 text-amber-800 dark:text-amber-300"
                            : "bg-violet-500/15 border-violet-500/35 text-violet-800 dark:text-violet-300"
                        }`}
                      >
                        {isEventHost
                          ? `👑 ${t("archive_role_host", "Yönettiğim")}`
                          : `🎙️ ${t("archive_role_participant", "Katıldığım")}`}
                      </span>
                    ) : (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          isTeacher
                            ? "bg-sky-500/15 border-sky-500/30 text-sky-800 dark:text-sky-300"
                            : "bg-emerald-500/15 border-emerald-500/30 text-emerald-800 dark:text-emerald-300"
                        }`}
                      >
                        {isTeacher
                          ? `🔵 ${t("cal_badge_teaching", "Verdiğim Ders")}`
                          : `🟢 ${t("cal_badge_attending", "Aldığım Ders")}`}
                      </span>
                    )}
                    {isExpired ? (
                      <span className="px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-[10px] font-bold inline-flex items-center gap-1">
                        <span>⌛ {t("cal_expired_status", "Süresi Geçti (Yapılmadı)")}</span>
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-semibold inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                        <span>✅ {t("cal_completed_status", "Tamamlandı")}</span>
                      </span>
                    )}
                    {isEventHost && (
                      Number(session.event_rating_count || 0) > 0 &&
                      typeof session.event_avg_rating === "number" ? (
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-800 dark:text-amber-300 text-[10px] font-mono font-bold inline-flex items-center gap-1">
                          <span>
                            ⭐ {session.event_avg_rating.toFixed(1)} • {Number(session.event_rating_count)}{" "}
                            {t("ev_archive_votes_short", "oy")}
                          </span>
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-slate-200/80 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 text-[10px] font-semibold">
                          {t("ev_archive_awaiting_rating", "Değerlendirme bekleniyor")}
                        </span>
                      )
                    )}
                  </div>
                </div>

                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-300 transition-colors">
                  {session.class_name}
                </h4>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
                  <p>
                    {isEvent ? (
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {isEventHost
                          ? t("cal_global_club_role_host", "Küresel Dil Kulübü • Organizatör")
                          : t("cal_global_club_role_attendee", "Küresel Dil Kulübü • Katılımcı")}
                      </span>
                    ) : isTeacher ? (
                      <span>
                        {t("cal_participants_label", "Katılımcılar")}:{" "}
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {session.attendee_names && session.attendee_names.length > 0
                            ? session.attendee_names.join(", ")
                            : `${session.attendees_count || 0} ${t("cal_students_unit", "Öğrenci")}`}
                        </span>
                      </span>
                    ) : (
                      <span>
                        {t("cal_teacher_label", "Eğitmen")}:{" "}
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {session.teacher_name || t("cal_teacher_label", "Eğitmen")}
                        </span>
                      </span>
                    )}
                  </p>

                  {isEvent && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-300">
                      <span>{t("archive_view_club_detail", "Kulüp Özeti")}</span>
                      <ExternalLink className="w-3 h-3" />
                    </span>
                  )}
                </div>

                {!isEvent && materialLink && (
                  <a
                    href={materialLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-700 dark:text-indigo-300 hover:underline pt-1"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>{t("cal_teacher_material_link", "Eğitmen Materyal Bağlantısı")}</span>
                  </a>
                )}
              </>
            );

            const cardClassName = `group block p-4 rounded-2xl border bg-slate-50/90 dark:bg-slate-950/75 border-slate-200 dark:border-slate-800 space-y-2 transition ${
              isExpired
                ? "opacity-75 grayscale border-l-4 border-l-slate-500/70"
                : isEvent
                ? "opacity-90 border-l-4 border-l-slate-400 dark:border-l-slate-600 hover:opacity-100 hover:border-indigo-400/70 dark:hover:border-indigo-500/60"
                : isTeacher
                ? "border-l-4 border-l-sky-500/70"
                : "border-l-4 border-l-emerald-500/70"
            }`;

            if (isEvent) {
              return (
                <Link
                  key={`arch-${session.role}-${session.session_id}`}
                  href={eventDetailHref}
                  className={cardClassName}
                >
                  {cardBody}
                </Link>
              );
            }

            return (
              <div
                key={`arch-${session.role}-${session.session_id}`}
                className={cardClassName}
              >
                {cardBody}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
