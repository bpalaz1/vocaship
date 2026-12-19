"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Bell,
  BellRing,
  CalendarPlus,
  ChevronDown,
  Download,
  ExternalLink,
} from "lucide-react";
import { useLanguage } from "../../context/LanguageContext";
import { useAppTheme } from "../../context/ThemeContext";
import {
  buildGoogleCalendarUrl,
  downloadSessionIcs,
  requestSessionNotificationPermission,
} from "../../utils/calendarUtils";

export interface AddToCalendarButtonProps {
  title: string;
  scheduledAtUtc?: string | null;
  durationMinutes?: number;
  joinUrl?: string;
  roleLabel?: string;
  description?: string;
  compact?: boolean;
  fullWidth?: boolean;
  align?: "left" | "right";
  className?: string;
  onAction?: () => void;
}

export default function AddToCalendarButton({
  title,
  scheduledAtUtc,
  durationMinutes = 60,
  joinUrl,
  roleLabel,
  description,
  compact = false,
  fullWidth = false,
  align = "right",
  className = "",
  onAction,
}: AddToCalendarButtonProps) {
  const { t } = useLanguage();
  const { isDark } = useAppTheme();
  const [open, setOpen] = useState(false);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | "unsupported">("default");
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      setNotifPerm(Notification.permission);
    } else {
      setNotifPerm("unsupported");
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const hasValidDate = Boolean(scheduledAtUtc && !isNaN(new Date(scheduledAtUtc).getTime()));
  if (!hasValidDate || !scheduledAtUtc) return null;

  const resolvedUrl =
    joinUrl || (typeof window !== "undefined" ? window.location.href : "https://vocaship.vercel.app");

  const handleToggle = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen && notifPerm === "default") {
      // İlk Takvime Ekle etkileşiminde nazikçe tarayıcı hatırlatma izni iste
      void requestSessionNotificationPermission(false).then((res) => setNotifPerm(res));
    }
  };

  const handleGoogleCalendar = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const url = buildGoogleCalendarUrl({
      title,
      scheduledAtUtc,
      durationMinutes,
      joinUrl: resolvedUrl,
      roleLabel,
      description,
    });
    window.open(url, "_blank", "noopener,noreferrer");
    onAction?.();
    setOpen(false);
  };

  const handleDownloadIcs = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    downloadSessionIcs({
      title,
      scheduledAtUtc,
      durationMinutes,
      joinUrl: resolvedUrl,
      roleLabel,
      description,
    });
    onAction?.();
    setOpen(false);
  };

  const handleEnableNotifs = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const res = await requestSessionNotificationPermission(true);
    setNotifPerm(res);
  };

  return (
    <div
      ref={containerRef}
      className={`relative ${fullWidth ? "w-full" : "inline-block"} ${className}`}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={open}
        title={t("cal_add_to_calendar", "Takvime Ekle")}
        className={`${fullWidth ? "w-full" : ""} inline-flex items-center justify-center gap-1.5 rounded-xl border font-bold transition cursor-pointer whitespace-nowrap ${
          compact ? "px-2.5 py-1.5 text-[11px]" : "px-3 py-2 text-xs"
        } ${
          isDark
            ? "bg-slate-800/90 hover:bg-slate-700 border-slate-700 text-indigo-300 hover:text-indigo-200"
            : "bg-white hover:bg-indigo-50 border-slate-300 text-indigo-700 hover:border-indigo-300"
        }`}
      >
        <CalendarPlus className="w-3.5 h-3.5 shrink-0" />
        <span>📅 {t("cal_add_to_calendar", "Takvime Ekle")}</span>
        <ChevronDown
          className={`w-3 h-3 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          className={`absolute ${align === "left" ? "left-0" : "right-0"} mt-1.5 z-40 w-60 rounded-2xl border p-1.5 shadow-2xl backdrop-blur-xl space-y-1 animate-in fade-in zoom-in-95 duration-150 ${
            isDark
              ? "bg-slate-900/95 border-slate-700/90 text-slate-100"
              : "bg-white border-slate-300 text-slate-900"
          }`}
        >
          <button
            type="button"
            onClick={handleGoogleCalendar}
            className={`w-full text-left px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2 transition cursor-pointer ${
              isDark
                ? "hover:bg-indigo-500/20 text-slate-100"
                : "hover:bg-indigo-50 text-slate-900"
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <span className="text-sm leading-none">📆</span>
              <span className="truncate">{t("cal_opt_google", "Google Calendar")}</span>
            </span>
            <ExternalLink className="w-3.5 h-3.5 opacity-60 shrink-0" />
          </button>

          <button
            type="button"
            onClick={handleDownloadIcs}
            className={`w-full text-left px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2 transition cursor-pointer ${
              isDark
                ? "hover:bg-indigo-500/20 text-slate-100"
                : "hover:bg-indigo-50 text-slate-900"
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Download className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span className="truncate">
                {t("cal_opt_ics", ".ics İndir (Apple & Outlook)")}
              </span>
            </span>
          </button>

          {notifPerm !== "unsupported" && (
            <div
              className={`pt-1 mt-1 border-t ${
                isDark ? "border-slate-800" : "border-slate-200"
              }`}
            >
              {notifPerm === "granted" ? (
                <div className="px-3 py-1.5 text-[10px] font-bold text-emerald-500 flex items-center gap-1.5">
                  <BellRing className="w-3 h-3 shrink-0" />
                  <span className="truncate">
                    {t("cal_browser_notifs_on", "Bildirimler Aktif (15 dk & 0 dk)")}
                  </span>
                </div>
              ) : notifPerm === "default" ? (
                <button
                  type="button"
                  onClick={(e) => void handleEnableNotifs(e)}
                  className={`w-full text-left px-3 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer ${
                    isDark
                      ? "text-amber-300 hover:bg-amber-500/15"
                      : "text-amber-700 hover:bg-amber-50"
                  }`}
                >
                  <Bell className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {t("cal_enable_browser_notifs", "Tarayıcı Bildirimlerini Aç")}
                  </span>
                </button>
              ) : null}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
