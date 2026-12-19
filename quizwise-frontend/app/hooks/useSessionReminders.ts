"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { API_BASE } from "../config";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../context/LanguageContext";

export interface SessionReminderItem {
  id: string;
  title: string;
  scheduledAtUtc: string;
  roomUrl: string;
  kind: "classroom" | "event";
}

export interface ActiveReminderToast {
  toastId: string;
  sessionId: string;
  stage: "15m" | "0m";
  title: string;
  message: string;
  roomUrl: string;
  createdAt: number;
}

const REMINDED_STORAGE_KEY = "vocaship_reminded_sessions_v1";
const REMINDER_POLL_MS = 30 * 1000; // 30 sn aralıkla kontrol
const SCHEDULE_REFRESH_MS = 5 * 60 * 1000; // 5 dk'da bir arka plan yenileme

function loadRemindedMap(): Record<string, number> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(REMINDED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const now = Date.now();
    const cleaned: Record<string, number> = {};
    for (const [k, ts] of Object.entries(parsed)) {
      if (typeof ts === "number" && now - ts < 24 * 60 * 60 * 1000) {
        cleaned[k] = ts;
      }
    }
    return cleaned;
  } catch {
    return {};
  }
}

function saveRemindedKey(key: string): void {
  if (typeof window === "undefined") return;
  try {
    const map = loadRemindedMap();
    map[key] = Date.now();
    window.localStorage.setItem(REMINDED_STORAGE_KEY, JSON.stringify(map));
  } catch {}
}

function extractRemindersFromTimelinePayload(data: any): SessionReminderItem[] {
  if (!data || typeof data !== "object") return [];
  const items: SessionReminderItem[] = [];
  const seen = new Set<string>();

  const pushClassroom = (s: any, role: "teacher" | "student") => {
    if (s?.in_calendar === false) return;
    const sid = String(s?.session_id || "").trim();
    const cid = String(s?.class_id || "").trim();
    const dt = String(s?.session_date_utc || "").trim();
    const st = String(s?.status || "scheduled").toLowerCase();
    if (!sid || !cid || !dt || st === "completed" || st === "expired" || st === "cancelled" || st === "no_show") return;
    const key = `cls-${sid}`;
    if (seen.has(key)) return;
    seen.add(key);
    const title = String(s?.class_name || "Canlı Ders");
    const roomUrl = `/classroom/board?classId=${encodeURIComponent(cid)}&sessionId=${encodeURIComponent(
      sid
    )}&role=${role}&className=${encodeURIComponent(title)}`;
    items.push({ id: key, title, scheduledAtUtc: dt, roomUrl, kind: "classroom" });
  };

  const tActive = Array.isArray(data.teaching_active) ? data.teaching_active : [];
  const aActive = Array.isArray(data.attending_active) ? data.attending_active : [];
  tActive.forEach((s: any) => pushClassroom(s, "teacher"));
  aActive.forEach((s: any) => pushClassroom(s, "student"));

  const myEvents = Array.isArray(data.my_events) ? data.my_events : [];
  for (const ev of myEvents) {
    if (ev?.in_calendar === false) continue;
    const eid = String(ev?.id || "").trim();
    const dt = String(ev?.scheduled_at || "").trim();
    const vis = String(ev?.visibility_status || "").toLowerCase();
    if (!eid || !dt || vis === "completed" || vis === "expired" || vis === "cancelled" || vis === "no_show") continue;
    const key = `ev-${eid}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const slug = String(ev?.invite_slug || eid);
    items.push({
      id: key,
      title: String(ev?.title || "Dil Kulübü"),
      scheduledAtUtc: dt,
      roomUrl: `/events/${encodeURIComponent(slug)}`,
      kind: "event",
    });
  }

  return items;
}

export function useSessionReminders() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const userId = String(user?.id || "").trim();

  const [reminders, setReminders] = useState<ActiveReminderToast[]>([]);
  const upcomingRef = useRef<SessionReminderItem[]>([]);
  const tRef = useRef(t);
  tRef.current = t;

  const dismissReminder = useCallback((toastId: string) => {
    setReminders((prev) => prev.filter((r) => r.toastId !== toastId));
  }, []);

  const fetchUpcoming = useCallback(async () => {
    if (!userId) {
      upcomingRef.current = [];
      return;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort("Reminder sync timed out"), 15000);
    try {
      const res = await fetch(
        `${API_BASE}/api/v1/classroom/timeline?user_id=${encodeURIComponent(userId)}&archive_limit=10`,
        { signal: controller.signal }
      );
      if (!res.ok) return;
      const data = await res.json();
      upcomingRef.current = extractRemindersFromTimelinePayload(data);
    } catch {
      // Arka plan hatırlatıcı sessizce yok sayar
    } finally {
      clearTimeout(timeoutId);
    }
  }, [userId]);

  const checkUpcomingWindows = useCallback(() => {
    if (!userId || upcomingRef.current.length === 0) return;
    const now = Date.now();
    const reminded = loadRemindedMap();

    for (const item of upcomingRef.current) {
      const startMs = Date.parse(item.scheduledAtUtc);
      if (isNaN(startMs)) continue;
      const diffMs = startMs - now;

      // 1) Tam başlangıç anı (0 dk: başlangıca <= 60 sn kala ile başladıktan sonraki 2 dk arası)
      if (diffMs <= 60 * 1000 && diffMs >= -2 * 60 * 1000) {
        const key0 = `${item.id}:0m`;
        if (!reminded[key0]) {
          saveRemindedKey(key0);
          const msg = `🔴 ${item.title} ${tRef.current("rem_0m_title", "şimdi başlıyor!")}`;
          setReminders((prev) => [
            ...prev.filter((r) => r.toastId !== key0),
            {
              toastId: key0,
              sessionId: item.id,
              stage: "0m",
              title: item.title,
              message: msg,
              roomUrl: item.roomUrl,
              createdAt: now,
            },
          ]);
          if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
            try {
              const notif = new Notification(`VocaShip — ${item.title}`, {
                body: msg,
                icon: "/icon-192.png",
                tag: key0,
              });
              notif.onclick = () => {
                window.focus();
                window.location.href = item.roomUrl;
                notif.close();
              };
            } catch {}
          }
        }
        continue;
      }

      // 2) 15 dakika öncesi penceresi (1 dk ile 15 dk arası)
      if (diffMs > 60 * 1000 && diffMs <= 15 * 60 * 1000) {
        const key15 = `${item.id}:15m`;
        if (!reminded[key15]) {
          saveRemindedKey(key15);
          const msg = `🔔 ${item.title} ${tRef.current(
            "rem_15m_title",
            "15 dakika içinde başlıyor — Odaya şimdi girebilirsiniz."
          )}`;
          setReminders((prev) => [
            ...prev.filter((r) => r.toastId !== key15),
            {
              toastId: key15,
              sessionId: item.id,
              stage: "15m",
              title: item.title,
              message: msg,
              roomUrl: item.roomUrl,
              createdAt: now,
            },
          ]);
          if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
            try {
              const notif = new Notification(`VocaShip — ${item.title}`, {
                body: msg,
                icon: "/icon-192.png",
                tag: key15,
              });
              notif.onclick = () => {
                window.focus();
                window.location.href = item.roomUrl;
                notif.close();
              };
            } catch {}
          }
        }
      }
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      upcomingRef.current = [];
      setReminders([]);
      return;
    }

    let active = true;
    const boot = async () => {
      await fetchUpcoming();
      if (active) checkUpcomingWindows();
    };
    void boot();

    const checkTimer = setInterval(() => {
      checkUpcomingWindows();
    }, REMINDER_POLL_MS);

    const refreshTimer = setInterval(() => {
      void fetchUpcoming().then(() => {
        if (active) checkUpcomingWindows();
      });
    }, SCHEDULE_REFRESH_MS);

    const onScheduleUpdated = () => {
      void fetchUpcoming().then(() => {
        if (active) checkUpcomingWindows();
      });
    };
    window.addEventListener("vocaship-schedule-updated", onScheduleUpdated);

    return () => {
      active = false;
      clearInterval(checkTimer);
      clearInterval(refreshTimer);
      window.removeEventListener("vocaship-schedule-updated", onScheduleUpdated);
    };
  }, [userId, fetchUpcoming, checkUpcomingWindows]);

  return { reminders, dismissReminder };
}
