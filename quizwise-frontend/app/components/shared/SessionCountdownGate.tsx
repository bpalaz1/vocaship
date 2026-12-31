"use client";

import React, { useMemo, useSyncExternalStore } from "react";
import { Lock, Radio, Timer } from "lucide-react";
import { useAppTheme } from "../../context/ThemeContext";
import { useLanguage } from "../../context/LanguageContext";

export const STUDENT_ENTRY_WINDOW_MS = 15 * 60 * 1000; // 15 dakika kala öğrenci/katılımcı girişi açılır
export const HOST_PREP_WINDOW_MS = 60 * 60 * 1000; // 60 dakika kala eğitmen/organizatör hazırlık girişi açılır

// Tüm kartlar ve sayfalar için tek ortak 1 saniyelik zamanlayıcı (her kartta ayrı setInterval açılmaz)
let sharedNowMs = Date.now();
let sharedTimerId: number | null = null;
const sharedListeners = new Set<() => void>();

function subscribeSharedSecondClock(listener: () => void): () => void {
  sharedListeners.add(listener);
  if (typeof window !== "undefined" && sharedTimerId === null) {
    sharedNowMs = Date.now();
    sharedTimerId = window.setInterval(() => {
      sharedNowMs = Date.now();
      sharedListeners.forEach((cb) => cb());
    }, 1000);
  }
  return () => {
    sharedListeners.delete(listener);
    if (sharedListeners.size === 0 && sharedTimerId !== null && typeof window !== "undefined") {
      window.clearInterval(sharedTimerId);
      sharedTimerId = null;
    }
  };
}

function subscribeNoop(): () => void {
  return () => {};
}

function getSharedNowSnapshot(): number {
  return sharedNowMs;
}

function getSharedNowServerSnapshot(): number {
  return sharedNowMs;
}

export type CountdownPhase = "none" | "far" | "soon" | "active" | "ended";

export interface UseSessionCountdownOptions {
  scheduledAt?: string | null;
  durationMinutes?: number;
  isHost?: boolean;
  isLive?: boolean;
  lockWhenNoSchedule?: boolean;
  unified15mWindow?: boolean;
}

export interface SessionCountdownResult {
  hasSchedule: boolean;
  phase: CountdownPhase;
  diffMs: number;
  countdownText: string;
  isLocked: boolean;
  lockLabel: string;
  isHostPrepWindow: boolean;
}

export function useSessionCountdown({
  scheduledAt,
  durationMinutes = 60,
  isHost = false,
  isLive = false,
  lockWhenNoSchedule = false,
  unified15mWindow = false,
}: UseSessionCountdownOptions): SessionCountdownResult {
  const { t } = useLanguage();

  const scheduledMs = useMemo(() => {
    if (!scheduledAt) return NaN;
    const parsed = new Date(scheduledAt).getTime();
    return Number.isNaN(parsed) ? NaN : parsed;
  }, [scheduledAt]);

  const hasValidSchedule = !Number.isNaN(scheduledMs);
  const shouldTick = hasValidSchedule || isLive;

  const nowMs = useSyncExternalStore(
    shouldTick ? subscribeSharedSecondClock : subscribeNoop,
    getSharedNowSnapshot,
    getSharedNowServerSnapshot
  );

  const dUnit = t("cd_unit_d", "g");
  const hUnit = t("cd_unit_h", "s");
  const mUnit = t("cd_unit_m", "dk");
  const sUnit = t("cd_unit_s", "sn");
  const startsInLabel = t("session_cd_starts_in", "Başlamasına:");
  const liveActiveLabel = t("session_cd_live_active", "Oturum Aktif (Canlı)");
  const lock15mLabel = t("session_lock_15m", "Derse 15 dk kala açılır");
  const lockHost60mLabel = t(
    "session_lock_host_60m",
    "Hazırlık girişi 60 dk kala açılır"
  );
  const noActiveLessonLabel = t("session_no_active_lesson", "Aktif ders yok");

  if (!hasValidSchedule) {
    if (isLive) {
      return {
        hasSchedule: false,
        phase: "active",
        diffMs: 0,
        countdownText: `🟢 ${liveActiveLabel}`,
        isLocked: false,
        lockLabel: "",
        isHostPrepWindow: false,
      };
    }
    if (lockWhenNoSchedule) {
      return {
        hasSchedule: false,
        phase: "none",
        diffMs: 0,
        countdownText: "",
        isLocked: true,
        lockLabel: noActiveLessonLabel,
        isHostPrepWindow: false,
      };
    }
    return {
      hasSchedule: false,
      phase: "none",
      diffMs: 0,
      countdownText: "",
      isLocked: false,
      lockLabel: "",
      isHostPrepWindow: false,
    };
  }

  const diffMs = scheduledMs - nowMs;
  const safeDurationMin = Math.max(15, Number(durationMinutes || 60));
  const endMs = scheduledMs + safeDurationMin * 60 * 1000;

  let phase: CountdownPhase = "none";
  let countdownText = "";

  if (isLive || (diffMs <= 0 && nowMs <= endMs)) {
    phase = "active";
    countdownText = `🟢 ${liveActiveLabel}`;
  } else if (diffMs > 60 * 60 * 1000) {
    phase = "far";
    const totalSec = Math.max(0, Math.ceil(diffMs / 1000));
    const days = Math.floor(totalSec / 86400);
    const hours = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const hh = String(hours).padStart(2, "0");
    const mm = String(mins).padStart(2, "0");
    const timeStr =
      days > 0
        ? `${days} ${dUnit} ${hh} ${hUnit} ${mm} ${mUnit}`
        : `${hh} ${hUnit} ${mm} ${mUnit}`;
    countdownText = `⏳ ${startsInLabel} ${timeStr}`;
  } else if (diffMs > 0) {
    phase = "soon";
    const totalSec = Math.max(0, Math.ceil(diffMs / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    const mm = String(mins).padStart(2, "0");
    const ss = String(secs).padStart(2, "0");
    countdownText = `⏳ ${startsInLabel} ${mm} ${mUnit} ${ss} ${sUnit}`;
  } else {
    phase = "ended";
    countdownText = "";
  }

  let isLocked = false;
  let lockLabel = "";

  if (!isLive) {
    if (diffMs < -safeDurationMin * 60 * 1000) {
      if (lockWhenNoSchedule) {
        isLocked = true;
        lockLabel = noActiveLessonLabel;
      }
    } else if (unified15mWindow || !isHost) {
      if (diffMs > STUDENT_ENTRY_WINDOW_MS) {
        isLocked = true;
        lockLabel = lock15mLabel;
      }
    } else if (isHost && diffMs > HOST_PREP_WINDOW_MS) {
      isLocked = true;
      lockLabel = `🔒 ${lockHost60mLabel}`;
    }
  }

  const isHostPrepWindow = Boolean(
    !unified15mWindow &&
      isHost &&
      !isLive &&
      diffMs > STUDENT_ENTRY_WINDOW_MS &&
      diffMs <= HOST_PREP_WINDOW_MS
  );

  return {
    hasSchedule: true,
    phase,
    diffMs,
    countdownText,
    isLocked,
    lockLabel,
    isHostPrepWindow,
  };
}

export interface SessionCountdownBadgeProps {
  countdown: SessionCountdownResult;
  compact?: boolean;
  className?: string;
}

export function SessionCountdownBadge({
  countdown,
  compact = false,
  className = "",
}: SessionCountdownBadgeProps) {
  const { isDark } = useAppTheme();
  const { t } = useLanguage();

  if (!countdown.countdownText || countdown.phase === "none" || countdown.phase === "ended") {
    return null;
  }

  const isActive = countdown.phase === "active";
  const isSoon = countdown.phase === "soon";

  const toneClass = isActive
    ? isDark
      ? "bg-emerald-500/15 border-emerald-500/45 text-emerald-300"
      : "bg-emerald-50 border-emerald-300 text-emerald-800"
    : isSoon
    ? isDark
      ? "bg-indigo-500/20 border-indigo-400/50 text-indigo-200"
      : "bg-indigo-50 border-indigo-300 text-indigo-900"
    : isDark
    ? "bg-slate-950/80 border-slate-700/80 text-slate-200"
    : "bg-slate-100 border-slate-300 text-slate-800";

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-1.5 rounded-xl border font-bold tabular-nums ${
        compact ? "px-2.5 py-1 text-[10px]" : "px-3 py-1.5 text-[11px]"
      } ${toneClass} ${className}`}
    >
      <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
        {isActive ? (
          <Radio className="w-3.5 h-3.5 text-emerald-400 animate-pulse shrink-0" />
        ) : (
          <Timer
            className={`w-3.5 h-3.5 shrink-0 ${
              isSoon
                ? isDark
                  ? "text-indigo-300"
                  : "text-indigo-600"
                : isDark
                ? "text-slate-400"
                : "text-slate-600"
            }`}
          />
        )}
        <span className="truncate">{countdown.countdownText}</span>
      </span>

      {countdown.isHostPrepWindow && (
        <span
          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-extrabold shrink-0 ${
            isDark
              ? "bg-emerald-500/20 text-emerald-200"
              : "bg-emerald-100 text-emerald-800"
          }`}
        >
          <span>🛠️ {t("session_host_prep_open", "Hazırlık girişi açık")}</span>
        </span>
      )}

      {countdown.isLocked && (
        <Lock
          className={`w-3 h-3 shrink-0 opacity-75 ${
            isDark ? "text-slate-400" : "text-slate-600"
          }`}
        />
      )}
    </div>
  );
}
