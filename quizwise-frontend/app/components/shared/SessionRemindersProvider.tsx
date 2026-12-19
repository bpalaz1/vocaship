"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, BellRing, X } from "lucide-react";
import { useSessionReminders } from "../../hooks/useSessionReminders";
import { useLanguage } from "../../context/LanguageContext";
import { useAppTheme } from "../../context/ThemeContext";

export default function SessionRemindersProvider() {
  const router = useRouter();
  const { t } = useLanguage();
  const { isDark } = useAppTheme();
  const { reminders, dismissReminder } = useSessionReminders();

  if (reminders.length === 0) return null;

  return (
    <div
      className="fixed top-20 right-3 sm:right-5 z-[60] flex flex-col gap-2.5 w-[340px] max-w-[calc(100vw-24px)] pointer-events-none"
      role="status"
      aria-live="polite"
    >
      {reminders.map((rem) => {
        const isStartingNow = rem.stage === "0m";
        return (
          <div
            key={rem.toastId}
            className={`pointer-events-auto rounded-2xl border p-3.5 shadow-2xl backdrop-blur-md space-y-2.5 animate-in fade-in slide-in-from-top-2 duration-200 ${
              isStartingNow
                ? isDark
                  ? "bg-rose-950/95 border-rose-500/70 text-rose-100 ring-2 ring-rose-500/30"
                  : "bg-rose-50 border-rose-400 text-rose-950 ring-2 ring-rose-300/50"
                : isDark
                ? "bg-slate-900/95 border-indigo-500/60 text-slate-100 ring-2 ring-indigo-500/25"
                : "bg-white border-indigo-400 text-slate-900 ring-2 ring-indigo-200"
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <div
                  className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                    isStartingNow
                      ? "bg-rose-500/20 text-rose-400"
                      : "bg-indigo-500/20 text-indigo-400"
                  }`}
                >
                  <BellRing className="w-4 h-4" />
                </div>
                <p className="text-xs font-bold leading-snug">{rem.message}</p>
              </div>
              <button
                type="button"
                onClick={() => dismissReminder(rem.toastId)}
                className="p-1 rounded-lg opacity-70 hover:opacity-100 transition cursor-pointer shrink-0"
                aria-label={t("close", "Kapat")}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  dismissReminder(rem.toastId);
                  router.push(rem.roomUrl);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition cursor-pointer shadow-sm ${
                  isStartingNow
                    ? "bg-rose-600 hover:bg-rose-500 text-white"
                    : "bg-indigo-600 hover:bg-indigo-500 text-white"
                }`}
              >
                <span>{t("rem_enter_room", "Odaya Gir")}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
