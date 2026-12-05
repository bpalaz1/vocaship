"use client";

import React, { useState, useEffect, useCallback } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Tv, ArrowRight, LogOut } from "lucide-react";
import { useLanguage } from "../../context/LanguageContext";
import { API_BASE } from "../../config";

export interface ActiveClassSession {
  classId: string;
  sessionId?: string;
  className: string;
  status?: string;
  role?: "teacher" | "student" | "attendee";
  userId?: string;
  startedAt?: string | number;
}

export default function ActiveClassBanner() {
  const { t } = useLanguage();
  const pathname = usePathname();
  const router = useRouter();
  const [activeSession, setActiveSession] = useState<ActiveClassSession | null>(null);

  const clearStoredActiveClass = useCallback(() => {
    try {
      localStorage.removeItem("vocaship_active_class");
      sessionStorage.removeItem("vocaship_active_class");
      localStorage.removeItem("vocaship_live_session");
    } catch {}
    setActiveSession(null);
  }, []);

  const checkActiveSession = useCallback(() => {
    if (typeof window === "undefined") return;
    try {
      const stored = localStorage.getItem("vocaship_active_class");
      if (stored) {
        const parsed = JSON.parse(stored);
        const cid = String(parsed?.classId || "").trim();
        const storedStatus = String(parsed?.status || "live").trim().toLowerCase();
        // Yalnızca status === "live" olan oturumları aktif kabul et; completed/ended olanları anında temizle
        if (!cid || cid === "undefined" || cid === "null" || storedStatus !== "live") {
          clearStoredActiveClass();
          return;
        }
        setActiveSession({ ...parsed, classId: cid, status: "live" });
        return;
      }
      setActiveSession(null);
    } catch {
      clearStoredActiveClass();
    }
  }, [clearStoredActiveClass]);

  useEffect(() => {
    checkActiveSession();

    const handleStorageChange = () => checkActiveSession();
    window.addEventListener("storage", handleStorageChange);
    window.addEventListener("vocaship_active_class_change", handleStorageChange);

    return () => {
      window.removeEventListener("storage", handleStorageChange);
      window.removeEventListener("vocaship_active_class_change", handleStorageChange);
    };
  }, [checkActiveSession]);

  // Sayfa yönlendirmelerinde de oturumu denetle
  useEffect(() => {
    checkActiveSession();
  }, [pathname, checkActiveSession]);

  // Sunucu tarafında oturumun hâlâ status === "live" olduğunu doğrula; completed ise şeridi temizle
  useEffect(() => {
    if (!activeSession?.classId || pathname?.startsWith("/classroom/board")) return;
    let cancelled = false;
    const apiUrl = API_BASE.replace(/\/+$/, "");

    const verifyLiveStatus = async () => {
      try {
        const res = await fetch(
          `${apiUrl}/api/v1/classroom/classes/${encodeURIComponent(activeSession.classId)}/active-session`,
          { cache: "no-store" }
        );
        if (!res.ok || cancelled) return;
        const data = await res.json();
        const backendStatus = String(data?.status || "").trim().toLowerCase();
        const isStillLive =
          backendStatus === "live" ||
          data?.active === true ||
          data?.has_active_session === true;

        if (!isStillLive) {
          clearStoredActiveClass();
          window.dispatchEvent(new Event("vocaship_active_class_change"));
        }
      } catch {}
    };

    void verifyLiveStatus();
    return () => {
      cancelled = true;
    };
  }, [activeSession?.classId, pathname, clearStoredActiveClass]);

  // Kullanıcı zaten akıllı tahtadaysa, aktif oturum yoksa veya status !== "live" ise şeridi gösterme
  if (
    !activeSession ||
    (activeSession.status && activeSession.status !== "live") ||
    pathname?.startsWith("/classroom/board")
  ) {
    return null;
  }

  const boardUrl = `/classroom/board?classId=${encodeURIComponent(
    activeSession.classId
  )}&live=1${
    activeSession.sessionId
      ? `&sessionId=${encodeURIComponent(activeSession.sessionId)}`
      : ""
  }${
    activeSession.role
      ? `&role=${encodeURIComponent(activeSession.role)}`
      : ""
  }${
    activeSession.className
      ? `&className=${encodeURIComponent(activeSession.className)}`
      : ""
  }`;

  const isStudent = activeSession.role === "student" || activeSession.role === "attendee";

  const handleReturnToClass = () => {
    router.push(boardUrl);
  };

  const handleStudentLeaveClass = () => {
    try {
      localStorage.removeItem("vocaship_active_class");
      localStorage.removeItem("vocaship_live_session");
      window.dispatchEvent(new Event("vocaship_active_class_change"));
    } catch {}
    setActiveSession(null);
  };

  return (
    <aside
      aria-label="Aktif Ders Bildirimi"
      className="sticky top-16 z-40 w-full bg-gradient-to-r from-emerald-950 via-teal-900 to-indigo-950 border-b border-emerald-500/50 shadow-md px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 text-white backdrop-blur-md animate-in slide-in-from-top-2 duration-200"
    >
      <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
        <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse shrink-0 shadow-sm shadow-emerald-400" />
        <span className="text-xs sm:text-sm font-bold text-emerald-300 shrink-0">
          {t("cls_banner_active", "🟢 Aktif Dersiniz Devam Ediyor:")}
        </span>
        <span className="text-xs sm:text-sm font-black text-white truncate font-mono">
          {activeSession.className}
        </span>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={handleReturnToClass}
          className="shrink-0 flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs sm:text-sm transition-all shadow-md shadow-emerald-500/30 active:scale-95 cursor-pointer group"
        >
          <Tv className="w-4 h-4 text-slate-950 group-hover:scale-110 transition-transform" />
          <span>{t("cls_banner_return", "🖥️ Sınıfa Geri Dön")}</span>
          <ArrowRight className="w-3.5 h-3.5 text-slate-950 group-hover:translate-x-0.5 transition-transform" />
        </button>

        {isStudent && (
          <button
            type="button"
            onClick={handleStudentLeaveClass}
            className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/50 text-rose-100 font-bold text-xs sm:text-sm transition-all active:scale-95 cursor-pointer"
            title={t("cls_banner_leave_tip", "Eğitmenin dersini etkilemeden aktif ders şeridinden ayrıl")}
          >
            <LogOut className="w-3.5 h-3.5 text-rose-300" />
            <span>{t("cls_banner_leave", "🚪 Dersten Ayrıl")}</span>
          </button>
        )}
      </div>
    </aside>
  );
}

