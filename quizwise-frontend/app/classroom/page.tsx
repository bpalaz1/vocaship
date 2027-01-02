"use client";

import React, { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  GraduationCap,
  Plus,
  Tv,
  KeyRound,
  Archive,
  Calendar,
  X,
  Trash2,
  Search,
  ClipboardList,
  Sparkles,
  Download,
  Users,
  Clock,
  CheckCircle2,
  Send,
  Video,
  ExternalLink,
  Globe,
  ArrowRight,
  Info,
} from "lucide-react";
import confetti from "canvas-confetti";
import { API_BASE } from "../config";
import ClassCard, { ClassroomItem } from "../components/classroom/ClassCard";
import ClassPinModal from "../components/classroom/ClassPinModal";
import CreateClassModal from "../components/classroom/CreateClassModal";
import CreateEventModal from "../events/components/CreateEventModal";
import ClassroomTimelineView from "../components/classroom/ClassroomTimelineView";
import PayoutSetupModal from "../components/classroom/PayoutSetupModal";
import SendMaterialModal from "../components/classroom/SendMaterialModal";
import ProUpgradeModal from "../components/classroom/ProUpgradeModal";
import JoinClassModal from "../components/classroom/JoinClassModal";
import { normalizePinCode, parsePinPrefix } from "../utils/pinCodes";
import { useProfile } from "../context/ProfileContext";
import { useAuth, getAuthToken } from "../context/AuthContext";
import { useAppTheme } from "../context/ThemeContext";
import { useLanguage } from "../context/LanguageContext";
import { formatLocalSessionTime, downloadSessionIcs } from "../utils/calendarUtils";

export interface TimelineSession {
  session_id: string;
  class_id: string;
  class_name: string;
  session_date_utc?: string;
  duration_minutes?: number;
  status: string;
  role: "teacher" | "attendee";
  price?: number;
  currency?: string;
  teacher_name?: string;
  attendee_names?: string[];
  attendees_count?: number;
  invite_slug?: string;
}

export default function ClassroomPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[calc(100vh-4rem)] bg-[#0B0F19] text-white flex flex-col">
          <div className="border-b border-slate-800/80 px-4 sm:px-6 lg:px-8 py-4">
            <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
              <div className="h-9 w-56 rounded-2xl bg-slate-800 animate-pulse" />
              <div className="h-9 w-36 rounded-xl bg-slate-800 animate-pulse" />
            </div>
          </div>
          <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-56 rounded-3xl border border-slate-800 bg-slate-900/70 animate-pulse" />
            ))}
          </div>
        </div>
      }
    >
      <ClassroomContent />
    </Suspense>
  );
}

function ClassroomContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { userProfile } = useProfile();
  const { user, isGuest, isLoading: authLoading, openRegistrationGate } = useAuth();
  const { isDark } = useAppTheme();

  const currentUserId = user?.id || userProfile?.id || "";
  const apiUrl = API_BASE.replace(/\/+$/, "");
  const [classScope, setClassScope] = useState<"all" | "attending" | "teaching" | "past">("all");

  const fetchWithRetry = async (url: string, retries = 2, delayMs = 2000): Promise<Response | null> => {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (res.ok || (res.status >= 400 && res.status < 500)) {
          return res;
        }
      } catch { }
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
    return null;
  };

  // PRO Yetki Kontrolü (Yalnızca ücretli PRO üyeler veya admin sınıf oluşturabilir)
  const isUserPro =
    user?.role === "admin" ||
    user?.planTier === "pro" ||
    userProfile?.planTier === "pro" ||
    userProfile?.plan_tier === "pro" ||
    Boolean(user?.isPro) ||
    (Boolean(userProfile?.is_pro) &&
      userProfile?.plan_tier !== "free" &&
      userProfile?.planTier !== "free");

  const [showProModal, setShowProModal] = useState(false);
  const [showPayoutModal, setShowPayoutModal] = useState(false);
  const [payoutRefreshKey, setPayoutRefreshKey] = useState(0);
  const [timelineRefreshKey, setTimelineRefreshKey] = useState(0);
  const [prefilledSlotIso, setPrefilledSlotIso] = useState<string | null>(null);
  const [showCreateEventModal, setShowCreateEventModal] = useState(false);
  const [prefilledEventSlotIso, setPrefilledEventSlotIso] = useState<string | null>(null);

  const handleOpenCreateClass = () => {
    if (!user && isGuest) {
      openRegistrationGate(t("cls_reg_gate", "Sınıfa katılmak veya kendi sınıfını oluşturmak için ücretsiz hesabını oluştur."));
      return;
    }
    if (!isUserPro) {
      setShowProModal(true);
    } else {
      setShowCreateClassModal(true);
    }
  };

  const handleOpenJoinPin = () => {
    if (!user && isGuest) {
      openRegistrationGate(t("cls_reg_gate", "Sınıfa katılmak veya kendi sınıfını oluşturmak için ücretsiz hesabını oluştur."));
      return;
    }
    setShowJoinPinModal(true);
  };

  // Aktif Sekme: 'classes' | 'calendar'
  const paramTab = searchParams.get("tab");
  const initialTab: "classes" | "calendar" =
    paramTab === "calendar" || paramTab === "archive" ? "calendar" : "classes";
  const [activeTab, setActiveTab] = useState<"classes" | "calendar">(initialTab);

  // Sınıf Listesi
  const [classrooms, setClassrooms] = useState<ClassroomItem[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [archivingClassId, setArchivingClassId] = useState<string | null>(null);

  // Zaman Tüneli & Oturumlar
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [teachingSessions, setTeachingSessions] = useState<any[]>([]);
  const [attendingSessions, setAttendingSessions] = useState<any[]>([]);
  const [timelineSearch, setTimelineSearch] = useState("");

  // Modallar
  const [pinModalClass, setPinModalClass] = useState<ClassroomItem | null>(null);
  const [showCreateClassModal, setShowCreateClassModal] = useState(false);
  const [sendMaterialClass, setSendMaterialClass] = useState<ClassroomItem | null>(null);
  const [showFeaturesModal, setShowFeaturesModal] = useState(false);

  // Ödevler Modalı
  const { t } = useLanguage();
  const [assignmentModalClass, setAssignmentModalClass] = useState<ClassroomItem | null>(null);
  const [assignments, setAssignments] = useState<{ id: string; title: string; dueDate: string }[]>([
    { id: "as-1", title: t("cls_default_assign_title", "Haftalık Kelime Analizi"), dueDate: t("cls_default_assign_due", "Cuma 17:00") },
  ]);
  const [newAssignmentTitle, setNewAssignmentTitle] = useState("");

  // Hızlı Öğrenci PIN Girişi
  const [showJoinPinModal, setShowJoinPinModal] = useState(false);
  const [studentPin, setStudentPin] = useState("");

  // Devam Eden Aktif Oturum (Yalnızca status === "live" olan oturumlar)
  const [activeSession, setActiveSession] = useState<{
    classId: string;
    sessionId?: string;
    className: string;
    status?: string;
  } | null>(null);

  useEffect(() => {
    const checkActiveSession = () => {
      try {
        const stored = localStorage.getItem("vocaship_active_class");
        if (stored) {
          const parsed = JSON.parse(stored);
          const storedStatus = String(parsed?.status || "live").trim().toLowerCase();
          if (
            parsed?.classId &&
            parsed.classId !== "undefined" &&
            parsed.classId !== "null" &&
            storedStatus === "live"
          ) {
            setActiveSession({ ...parsed, status: "live" });
            return;
          }
          localStorage.removeItem("vocaship_active_class");
          sessionStorage.removeItem("vocaship_active_class");
        }
      } catch { }
      setActiveSession(null);
    };

    checkActiveSession();
    window.addEventListener("storage", checkActiveSession);
    window.addEventListener("vocaship_active_class_change", checkActiveSession);
    return () => {
      window.removeEventListener("storage", checkActiveSession);
      window.removeEventListener("vocaship_active_class_change", checkActiveSession);
    };
  }, []);

  // Backend zaman tüneli verisi geldiğinde, completed olmuş eski localStorage kaydını otomatik temizle
  useEffect(() => {
    if (!activeSession?.classId) return;
    const allSessions = [...teachingSessions, ...attendingSessions];
    const matchingClassSessions = allSessions.filter((s) => s.class_id === activeSession.classId);
    if (matchingClassSessions.length === 0) return;
    const hasLiveSession = matchingClassSessions.some(
      (s) => String(s.status || "").trim().toLowerCase() === "live"
    );
    if (!hasLiveSession) {
      try {
        localStorage.removeItem("vocaship_active_class");
        sessionStorage.removeItem("vocaship_active_class");
        window.dispatchEvent(new Event("vocaship_active_class_change"));
      } catch { }
      setActiveSession(null);
    }
  }, [activeSession?.classId, teachingSessions, attendingSessions]);

  // Ön Isıtma (Pre-Warm): Kullanıcı /classroom sayfasına girdiği anda sunucuyu sessizce uyandır
  useEffect(() => {
    const cleanBase = API_BASE.replace(/\/+$/, "");
    fetch(`${cleanBase}/health`, { method: "GET", cache: "no-store" }).catch(() => { });
  }, []);

  // 1. Stale-While-Revalidate Önbellek + Paralel (Promise.allSettled) Sınıf & Takvim Çekimi
  const mapRemoteClasses = (remoteList: any[], userId: string): ClassroomItem[] => {
    const out: ClassroomItem[] = [];
    const seenIds = new Set<string>();
    for (const rc of remoteList) {
      if (rc && rc.id && !seenIds.has(rc.id)) {
        const canonicalSlug = rc.invite_slug || rc.pin || rc.code || "";
        out.push({
          id: rc.id,
          name: rc.name,
          code: canonicalSlug,
          invite_slug: canonicalSlug || null,
          student_count: rc.student_count ?? 0,
          teacher_id: rc.teacher_id ?? null,
          teacher_name: rc.teacher_name ?? null,
          created_at: rc.created_at,
          price: Number(rc.price ?? 0),
          monthly_price: Number(rc.monthly_price ?? 0),
          currency: rc.currency || "TRY",
          billing_model: rc.billing_model || "free",
          schedule_type: rc.schedule_type || "one_time",
          duration_minutes: Number(rc.duration_minutes ?? 60),
          total_sessions: Number(rc.total_sessions ?? 0),
          completed_sessions: Number(rc.completed_sessions ?? 0),
          attended_sessions: Number(rc.attended_sessions ?? rc.completed_sessions ?? 0),
          missed_sessions: Number(rc.missed_sessions ?? rc.expired_sessions ?? 0),
          expired_sessions: Number(rc.expired_sessions ?? 0),
          overdue_sessions: Number(rc.overdue_sessions ?? 0),
          active_sessions: Number(rc.active_sessions ?? 0),
          next_session_at: rc.next_session_at ?? null,
          next_session_status: rc.next_session_status ?? null,
          is_overdue: Boolean(rc.is_overdue),
          is_live: Boolean(rc.is_live),
          is_archived: Boolean(rc.is_archived),
          is_fully_completed:
            Boolean(rc.is_archived) ||
            Boolean(rc.is_fully_completed) ||
            (Number(rc.total_sessions ?? 0) > 0 &&
              Number(rc.completed_sessions ?? 0) >= Number(rc.total_sessions ?? 0)) ||
            (Number(rc.total_sessions ?? 0) > 0 &&
              Number(rc.active_sessions ?? 0) === 0 &&
              !rc.next_session_at &&
              !rc.is_live),
          archive_status: rc.archive_status ?? null,
          user_role:
            rc.user_role ||
            (rc.teacher_id === userId ? "teacher" : "student"),
        });
        seenIds.add(rc.id);
      }
    }
    return out;
  };

  const syncAllClassroomData = async () => {
    if (authLoading) return;
    const userId = (user?.id || userProfile?.id || "").trim();
    if (!user || isGuest || !userId) {
      setClassrooms([]);
      setTeachingSessions([]);
      setAttendingSessions([]);
      setIsLoaded(true);
      setTimelineLoading(false);
      return;
    }

    const classesCacheKey = `vocaship_cache_${userId}_classes`;
    const timelineCacheKey = `vocaship_cache_${userId}_timeline`;
    let hasCachedClasses = false;

    if (typeof window !== "undefined") {
      try {
        const rawCls = localStorage.getItem(classesCacheKey);
        if (rawCls) {
          const parsedCls = JSON.parse(rawCls);
          if (Array.isArray(parsedCls) && parsedCls.length > 0) {
            setClassrooms(parsedCls);
            setIsLoaded(true);
            hasCachedClasses = true;
          }
        }
        const rawTl = localStorage.getItem(timelineCacheKey);
        if (rawTl) {
          const parsedTl = JSON.parse(rawTl);
          if (parsedTl && (Array.isArray(parsedTl.teaching_sessions) || Array.isArray(parsedTl.attending_sessions))) {
            setTeachingSessions(parsedTl.teaching_sessions || []);
            setAttendingSessions(parsedTl.attending_sessions || []);
          }
        }
      } catch { }
    }

    if (!hasCachedClasses) {
      setTimelineLoading(true);
    }

    const [classesResult, timelineResult] = await Promise.allSettled([
      fetchWithRetry(
        `${apiUrl}/api/v1/classroom/classes?user_id=${encodeURIComponent(userId)}`,
        2,
        2000
      ),
      fetchWithRetry(
        `${apiUrl}/api/v1/classroom/timeline?user_id=${encodeURIComponent(userId)}`,
        2,
        2000
      ),
    ]);

    if (classesResult.status === "fulfilled" && classesResult.value && classesResult.value.ok) {
      try {
        const remoteList = await classesResult.value.json();
        if (Array.isArray(remoteList)) {
          const mapped = mapRemoteClasses(remoteList, userId);
          setClassrooms(mapped);
          try {
            localStorage.setItem(classesCacheKey, JSON.stringify(mapped));
          } catch { }
        }
      } catch { }
    }

    if (timelineResult.status === "fulfilled" && timelineResult.value && timelineResult.value.ok) {
      try {
        const tlData = await timelineResult.value.json();
        const tSessions = tlData.teaching_sessions || [];
        const aSessions = tlData.attending_sessions || [];
        setTeachingSessions(tSessions);
        setAttendingSessions(aSessions);
        try {
          localStorage.setItem(
            timelineCacheKey,
            JSON.stringify({ teaching_sessions: tSessions, attending_sessions: aSessions })
          );
        } catch { }
      } catch { }
    }

    setIsLoaded(true);
    setTimelineLoading(false);
  };

  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem("vocaship_classes");
        localStorage.removeItem("quizwise_classes");
        localStorage.removeItem("classroom_mock_data");
      } catch { }
    }

    syncAllClassroomData();
    const handleRefreshClasses = () => {
      syncAllClassroomData();
    };
    window.addEventListener("vocaship_active_class_change", handleRefreshClasses);
    return () => {
      window.removeEventListener("vocaship_active_class_change", handleRefreshClasses);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiUrl, currentUserId, user, isGuest, authLoading]);

  const fetchClasses = async (forceFresh = true) => {
    if (authLoading) return;
    const userId = (user?.id || userProfile?.id || "").trim();
    if (!user || isGuest || !userId) return;

    const classesCacheKey = `vocaship_cache_${userId}_classes`;
    if (forceFresh && typeof window !== "undefined") {
      try {
        localStorage.removeItem(classesCacheKey);
      } catch { }
    }

    try {
      const res = await fetchWithRetry(
        `${apiUrl}/api/v1/classroom/classes?user_id=${encodeURIComponent(userId)}`,
        2,
        2000
      );
      if (res && res.ok) {
        const remoteList = await res.json();
        if (Array.isArray(remoteList)) {
          const mapped = mapRemoteClasses(remoteList, userId);
          setClassrooms(mapped);
          setIsLoaded(true);
          try {
            localStorage.setItem(classesCacheKey, JSON.stringify(mapped));
          } catch { }
        }
      }
    } catch (e) {
      console.warn("Classes fetch error:", e);
    }
  };

  const fetchTimeline = async () => {
    if (authLoading) return;
    const userId = (user?.id || userProfile?.id || "").trim();
    if (!user || isGuest || !userId) return;
    setTimelineLoading(true);
    try {
      const res = await fetchWithRetry(
        `${apiUrl}/api/v1/classroom/timeline?user_id=${encodeURIComponent(userId)}`,
        2,
        2000
      );
      if (res && res.ok) {
        const data = await res.json();
        const tSessions = data.teaching_sessions || [];
        const aSessions = data.attending_sessions || [];
        setTeachingSessions(tSessions);
        setAttendingSessions(aSessions);
        try {
          localStorage.setItem(
            `vocaship_cache_${userId}_timeline`,
            JSON.stringify({ teaching_sessions: tSessions, attending_sessions: aSessions })
          );
        } catch { }
      }
    } catch (e) {
      console.warn("Timeline fetch error:", e);
    } finally {
      setTimelineLoading(false);
    }
  };

  // 2. Sınıf Kalıcı Silme (CORS/preflight dayanıklı POST .../delete + soğuk başlangıç 2.5s retry + vocaship_cache_* temizliği)
  const handleDeleteClass = async (id: string) => {
    const cleanId = String(id || "").trim();
    if (!cleanId) return;
    setDeleteError(null);

    try {
      const token = getAuthToken();
      const authHeaders: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
      const qs = currentUserId ? `?user_id=${encodeURIComponent(currentUserId)}` : "";
      const postDeleteUrl = `${apiUrl}/api/v1/classroom/classes/${encodeURIComponent(cleanId)}/delete${qs}`;
      const sameOriginDeleteUrl = `/api/v1/classroom/classes/${encodeURIComponent(cleanId)}/delete${qs}`;

      const executeDeleteRequest = (targetUrl: string) =>
        fetch(targetUrl, {
          method: "POST",
          headers: authHeaders,
          cache: "no-store",
        });

      let res: Response;
      try {
        res = await executeDeleteRequest(postDeleteUrl);
      } catch {
        // Render sunucusu uyanırken Failed to fetch alınırsa 2.5 saniye bekleyip 1 kez daha dene
        await new Promise((resolve) => setTimeout(resolve, 2500));
        try {
          res = await executeDeleteRequest(postDeleteUrl);
        } catch {
          // Cross-origin CORS/ağ engeli sürerse Next.js same-origin /api rewrite üzerinden düş
          res = await executeDeleteRequest(sameOriginDeleteUrl);
        }
      }

      if (!res.ok) {
        const rawText = await res.text().catch(() => "");
        let errData: any = {};
        try {
          errData = JSON.parse(rawText);
        } catch { }
        const detailStr =
          errData?.detail ||
          errData?.message ||
          rawText.slice(0, 200) ||
          `HTTP ${res.status}`;
        console.warn("[Classroom] Class delete failed:", res.status, detailStr);
        setDeleteError(
          `${t("cls_delete_err", "Sınıf silinemedi")}: ${detailStr}`
        );
        return;
      }

      setClassrooms((prev) => prev.filter((c) => c.id !== cleanId));
      setTeachingSessions((prev) => prev.filter((s) => s.class_id !== cleanId));
      setAttendingSessions((prev) => prev.filter((s) => s.class_id !== cleanId));

      if (typeof window !== "undefined") {
        try {
          const keysToRemove: string[] = [];
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith("vocaship_cache_")) {
              keysToRemove.push(k);
            }
          }
          keysToRemove.forEach((k) => localStorage.removeItem(k));
        } catch { }
      }

      setTimelineRefreshKey((k) => k + 1);
      fetchTimeline();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || "Bağlantı hatası");
      console.warn("[Classroom] Class delete network error:", msg);
      setDeleteError(
        `${t("cls_delete_err", "Sınıf silinemedi")}: ${msg}`
      );
    }
  };

  // 2b. Süresi Geçen / Açık Sınıfı Tek Tıkla Pasif Arşive Al
  const handleArchiveClass = async (id: string) => {
    const cleanId = String(id || "").trim();
    if (!cleanId || archivingClassId === cleanId) return;
    setArchivingClassId(cleanId);
    setDeleteError(null);

    try {
      const token = getAuthToken();
      const authHeaders: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(
        `${apiUrl}/api/v1/classroom/classes/${encodeURIComponent(cleanId)}/archive`,
        {
          method: "POST",
          headers: authHeaders,
          cache: "no-store",
        }
      );

      if (!res.ok) {
        const rawText = await res.text().catch(() => "");
        setDeleteError(`Sınıf arşivlenemedi: ${rawText.slice(0, 160) || `HTTP ${res.status}`}`);
        return;
      }

      // Sınıfı anında Aktif Sınıflarım'dan çıkarıp Tamamlanan Sınıflar (Pasif) arşivine taşı
      setClassrooms((prev) =>
        prev.map((cls) => {
          if (cls.id !== cleanId) return cls;
          const doneCount = Number(cls.completed_sessions || 0);
          const totalCount = Math.max(Number(cls.total_sessions || 0), 1);
          const prevActive = Number(cls.active_sessions || 0);
          return {
            ...cls,
            total_sessions: totalCount,
            active_sessions: 0,
            expired_sessions: Math.max(Number(cls.expired_sessions || 0), prevActive || (doneCount === 0 ? 1 : 0)),
            next_session_at: null,
            next_session_status: null,
            is_overdue: false,
            is_fully_completed: true,
            archive_status: doneCount > 0 ? "completed" : "expired",
          };
        })
      );

      if (typeof window !== "undefined") {
        try {
          const rawActive = localStorage.getItem("vocaship_active_class");
          if (rawActive) {
            const parsedActive = JSON.parse(rawActive);
            if (parsedActive?.classId === cleanId) {
              localStorage.removeItem("vocaship_active_class");
              sessionStorage.removeItem("vocaship_active_class");
              window.dispatchEvent(new Event("vocaship_active_class_change"));
              setActiveSession(null);
            }
          }
          const keysToRemove: string[] = [];
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith("vocaship_cache_")) {
              keysToRemove.push(k);
            }
          }
          keysToRemove.forEach((k) => localStorage.removeItem(k));
        } catch { }
      }

      await syncAllClassroomData();
      setTimelineRefreshKey((k) => k + 1);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || "Bağlantı hatası");
      setDeleteError(`Sınıf arşivlenemedi: ${msg}`);
    } finally {
      setArchivingClassId(null);
    }
  };

  // 3. Öğrenci PIN ile Katılım -> İlk 3 harfe göre akıllı yönlendirme (CLB/GAM/WRD/STR), CLS için backend join-by-pin
  const handleStudentJoin = async (pinOverride?: string) => {
    const clean = normalizePinCode(String(pinOverride ?? studentPin));
    if (!clean) return;

    const parsed = parsePinPrefix(clean);
    if (parsed.prefix === "CLB") {
      setShowJoinPinModal(false);
      setStudentPin("");
      router.push(`/events/${encodeURIComponent(parsed.normalized)}`);
      return;
    }
    if (parsed.prefix === "GAM") {
      setShowJoinPinModal(false);
      setStudentPin("");
      router.push(`/games?join=${encodeURIComponent(parsed.normalized)}`);
      return;
    }
    if (parsed.prefix === "WRD") {
      setShowJoinPinModal(false);
      setStudentPin("");
      router.push(`/?join=${encodeURIComponent(parsed.normalized)}`);
      return;
    }
    if (parsed.prefix === "STR") {
      setShowJoinPinModal(false);
      setStudentPin("");
      router.push(`/reading?join=${encodeURIComponent(parsed.normalized)}`);
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/api/v1/classroom/join-by-pin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pin: parsed.normalized,
          user_id: currentUserId || undefined,
        }),
      });

      if (!res.ok) {
        alert(t("cls_pin_not_found", "Bu PIN koduna ait aktif bir sınıf bulunamadı. Lütfen eğitmeninizin paylaştığı kodu kontrol edin."));
        return;
      }

      const data = await res.json();
      const resolvedSlug = String(data?.invite_slug || clean).trim().toUpperCase();

      if (data?.requires_payment === true || !data?.access_granted) {
        setShowJoinPinModal(false);
        setStudentPin("");
        router.push(
          `/join/${encodeURIComponent(resolvedSlug)}${data?.requires_payment ? "?pay=1" : ""}`
        );
        return;
      }

      if (typeof window !== "undefined") {
        try {
          if (currentUserId) {
            window.sessionStorage.removeItem(`vocaship_timeline_cache_v1_${currentUserId}`);
            localStorage.removeItem(`vocaship_cache_${currentUserId}_classes`);
            localStorage.removeItem(`vocaship_cache_${currentUserId}_timeline`);
          }
        } catch { }
        window.dispatchEvent(new Event("vocaship-schedule-updated"));
      }
      setShowJoinPinModal(false);
      setStudentPin("");
      router.push(
        `/classroom/board?classId=${encodeURIComponent(data.class_id)}&live=1&role=${data.role === "teacher" ? "teacher" : "student"
        }`
      );
    } catch {
      alert(t("cls_pin_not_found", "Bu PIN koduna ait aktif bir sınıf bulunamadı. Lütfen eğitmeninizin paylaştığı kodu kontrol edin."));
    }
  };

  // 4. Yeni Ödev Ekleme (Yalnızca sınıfın eğitmeni)
  const isAssignmentModalTeacher = Boolean(
    assignmentModalClass &&
    (assignmentModalClass.user_role === "teacher" ||
      (user?.id &&
        assignmentModalClass.teacher_id &&
        String(assignmentModalClass.teacher_id).toLowerCase() ===
        String(user.id).toLowerCase()))
  );

  const handleAddAssignment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAssignmentModalTeacher) return;
    if (!newAssignmentTitle.trim()) return;
    setAssignments((prev) => [
      { id: `as-${Date.now()}`, title: newAssignmentTitle.trim(), dueDate: "Haftaya Pazartesi" },
      ...prev,
    ]);
    setNewAssignmentTitle("");
  };

  const handleDeleteAssignment = (id: string) => {
    if (!isAssignmentModalTeacher) return;
    setAssignments((prev) => prev.filter((a) => a.id !== id));
  };

  // Birleşik Zaman Tüneli Seansları (Upcoming vs Completed)
  const combinedSessions: TimelineSession[] = [
    ...teachingSessions.map((s) => ({ ...s, role: "teacher" as const })),
    ...attendingSessions.map((s) => ({ ...s, role: "attendee" as const })),
  ];

  const filteredCombined = combinedSessions.filter((s) => {
    if (!timelineSearch.trim()) return true;
    const query = timelineSearch.toLowerCase();
    return (
      s.class_name?.toLowerCase().includes(query) ||
      s.teacher_name?.toLowerCase().includes(query) ||
      s.attendee_names?.some((name) => name.toLowerCase().includes(query))
    );
  });

  const isClassCompleted = (cls: ClassroomItem) => {
    const total = Number(cls.total_sessions ?? 0);
    const completed = Number(cls.completed_sessions ?? 0);
    const attended = Number(cls.attended_sessions ?? 0);
    const active = Number(cls.active_sessions ?? 0);
    return (
      Boolean(cls.is_archived) ||
      Boolean(cls.is_fully_completed) ||
      (total > 0 && completed >= total) ||
      (total > 0 && attended >= total && active === 0 && !cls.is_live) ||
      (total > 0 && active === 0 && !cls.next_session_at && !cls.is_live)
    );
  };

  const activeClasses = classrooms.filter((cls) => !isClassCompleted(cls));
  const completedClasses = classrooms.filter(isClassCompleted);
  const isClsRoleTeacher = (cls: ClassroomItem) => {
    const role = String(cls.user_role || "").trim().toLowerCase();
    if (role === "teacher") return true;
    if (role === "student") return false;
    return (
      Boolean(currentUserId) &&
      Boolean(cls.teacher_id) &&
      String(cls.teacher_id).trim().toLowerCase() === String(currentUserId).trim().toLowerCase()
    );
  };
  const activeTeachingClasses = activeClasses.filter(isClsRoleTeacher);
  const activeAttendingClasses = activeClasses.filter((cls) => !isClsRoleTeacher(cls));
  const visibleActiveClasses =
    classScope === "teaching"
      ? activeTeachingClasses
      : classScope === "attending"
      ? activeAttendingClasses
      : activeClasses;

  const upcomingSessions = filteredCombined.filter(
    (s) => s.status !== "completed" && s.status !== "expired"
  );
  const completedSessions = filteredCombined.filter(
    (s) => s.status === "completed" || s.status === "expired"
  );

  return (
    <div className="flex-1 w-full min-h-[calc(100vh-4rem)] flex flex-col selection:bg-indigo-500 selection:text-white bg-[#0B0F19] text-slate-100">
      {/* ========================================================================= */}
      {/* 1. ÜST BAR: BAŞLIK, SEKMELER VE AKSİYONLAR                                 */}
      {/* ========================================================================= */}
      <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 pt-4 sm:pt-5 shrink-0">
        <header
          data-theme-preserve="dark"
          className="w-full rounded-2xl border border-slate-800/80 bg-[#0B1222] dark:bg-slate-900 backdrop-blur-md text-white shadow-md px-4 py-3 sm:px-6 sm:py-3.5 mb-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
          {/* Sol: Başlık ve Sekmeler */}
          <div className="flex flex-wrap items-center gap-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-indigo-600/20 text-indigo-400 border border-indigo-500/30 flex items-center justify-center shrink-0 shadow-inner">
                <GraduationCap className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-lg sm:text-xl font-black text-white tracking-tight flex items-center gap-2">
                  <span>{t("cls_header_title", "Canlı Sınıflar & Konuşma Odaları")}</span>
                  <button
                    type="button"
                    onClick={() => setShowFeaturesModal(true)}
                    title={t("cls_features_info", "Özellikler")}
                    aria-label={t("cls_features_info", "Özellikler")}
                    className="inline-flex items-center justify-center w-6 h-6 rounded-full border border-slate-700/80 bg-slate-800/70 text-slate-400 hover:text-white hover:border-indigo-400/60 hover:bg-indigo-500/20 transition cursor-pointer shrink-0"
                  >
                    <Info className="w-3.5 h-3.5" />
                  </button>
                </h1>
              </div>
            </div>

            {/* İki Ana Görünüm Sekmesi */}
            <div className="flex items-center p-1 rounded-2xl bg-slate-900/90 border border-slate-800 text-xs font-bold flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setActiveTab("classes");
                  void fetchClasses(false);
                }}
                className={`px-3.5 py-1.5 rounded-xl transition cursor-pointer flex items-center gap-1.5 ${activeTab === "classes"
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                    : "text-slate-400 hover:text-white"
                  }`}
              >
                <span>{t("cls_tab_rooms", "🏫 Sınıflarım")}</span>
                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-800 text-slate-300">
                  {activeClasses.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab("calendar");
                  fetchTimeline();
                  setTimelineRefreshKey((k) => k + 1);
                }}
                className={`px-3.5 py-1.5 rounded-xl transition cursor-pointer flex items-center gap-1.5 ${activeTab === "calendar"
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                    : "text-slate-400 hover:text-white"
                  }`}
              >
                <span>📅 {t("cls_tab_cal_archive", "Takvim & Pasif Arşiv")}</span>
                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-800 text-slate-300">
                  {upcomingSessions.length + completedSessions.length}
                </span>
              </button>
            </div>
          </div>

          {/* Sağ: Eylemler */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleOpenJoinPin}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-950 hover:bg-slate-900 border border-slate-800 text-xs font-semibold text-slate-300 hover:text-white transition cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5 text-indigo-400" />
              <span>{t("cls_join_pin", "PIN ile Katıl")}</span>
            </button>

            <button
              type="button"
              onClick={handleOpenCreateClass}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-bold flex items-center gap-2 shadow-lg shadow-indigo-600/30 transition active:scale-95 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{t("cls_new_btn", "+ Yeni Sınıf Oluştur")}</span>
            </button>
          </div>
          </div>
        </header>
      </div>

      {/* ========================================================================= */}
      {/* 2. ANA İÇERİK ALANI                                                       */}
      {/* ========================================================================= */}
      <main className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-4 flex-1 w-full flex flex-col justify-between ${activeTab === "classes" && classrooms.length === 0 ? "lg:max-h-[calc(100vh-8.5rem)]" : ""}`}>
        {deleteError && (
          <div className="mb-4 p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs sm:text-sm font-semibold flex items-center justify-between gap-3">
            <span className="break-words">{deleteError}</span>
            <button
              type="button"
              onClick={() => setDeleteError(null)}
              className="p-1 rounded-lg hover:bg-rose-500/20 text-rose-300 shrink-0 cursor-pointer"
              aria-label="Close error"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {/* ======================================================================= */}
        {/* TAB 1: SINIFLARIM / ODALAR                                              */}
        {/* ======================================================================= */}
        {activeTab === "classes" && (
          <>
            {!isLoaded && classrooms.length === 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 py-2">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-56 rounded-3xl border border-slate-800/80 bg-slate-900/70 animate-pulse p-5 space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <div className="h-5 w-24 rounded-full bg-slate-800" />
                      <div className="h-5 w-16 rounded-full bg-slate-800" />
                    </div>
                    <div className="h-6 w-3/4 rounded-xl bg-slate-800" />
                    <div className="h-3 w-1/2 rounded-lg bg-slate-800/80" />
                    <div className="h-10 w-full rounded-2xl bg-slate-800 mt-auto" />
                  </div>
                ))}
              </div>
            ) : classrooms.length === 0 ? (
              <div className="flex-1 flex items-center justify-center py-2 animate-in fade-in zoom-in-95 duration-300">
                <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* SOL KART: Öğrenci Olarak Katıl */}
                  <div
                    data-testid="classroom-zero-student-card"
                    className="rounded-3xl border p-5 flex flex-col justify-between gap-4 shadow-xl transition bg-[#111827]/90 border-slate-800/80 hover:border-emerald-500/40 text-slate-100"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-3xl">🎒</span>
                      </div>
                      <h2 className="text-xl font-black tracking-tight text-white">
                        {t("classroom_zero_student_title", "Bir Derse mi Katılıyorsun?")}
                      </h2>
                      <p className="text-sm leading-relaxed text-slate-400">
                        {t(
                          "classroom_zero_student_desc_neutral",
                          "Eğitmeninden aldığın 6 haneli sınıf kodunu (PIN) veya davet linkini kullanarak derse katıl."
                        )}
                      </p>
                    </div>

                    <button
                      type="button"
                      data-testid="classroom-zero-join-btn"
                      onClick={handleOpenJoinPin}
                      className="w-full py-3.5 px-5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 active:scale-95 transition cursor-pointer"
                    >
                      <KeyRound className="w-4 h-4" />
                      <span>{t("classroom_join_pin", "PIN ile Katıl")}</span>
                    </button>
                  </div>

                  {/* SAĞ KART: Eğitmen Olarak Sınıf Aç (PRO) */}
                  <div
                    data-testid="classroom-zero-teacher-card"
                    className="rounded-3xl border p-5 flex flex-col justify-between gap-4 shadow-xl transition bg-[#111827]/90 border-slate-800/80 hover:border-indigo-500/50 text-slate-100"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-3xl">🖥️</span>
                        <span className="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/35 text-[11px] font-black text-amber-300 tracking-wide">
                          {t("classroom_zero_teacher_badge", "PRO")}
                        </span>
                      </div>
                      <h2 className="text-xl font-black tracking-tight text-white">
                        {t("classroom_zero_teacher_title", "Kendi Sınıfını Yönet")}
                      </h2>
                      <ul className="space-y-1.5 text-sm font-medium text-slate-300">
                        <li>{t("classroom_zero_step_1", "1. Sınıfını oluştur")}</li>
                        <li>{t("classroom_zero_step_2", "2. Öğrencilerini davet et")}</li>
                        <li>{t("classroom_zero_step_3", "3. Akıllı tahtada dersi başlat")}</li>
                      </ul>
                    </div>

                    <button
                      type="button"
                      data-testid="classroom-zero-create-btn"
                      onClick={handleOpenCreateClass}
                      className="w-full py-3.5 px-5 rounded-2xl bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/30 active:scale-95 transition cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>{t("classroom_create_btn", "Yeni Sınıf Oluştur")}</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-5 animate-in fade-in duration-200">
                {/* 4'LÜ ALT SEKME ÇUBUĞU: All | Attending | Teaching | Past */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div
                    className={`inline-flex items-center gap-1 p-0.5 rounded-xl border overflow-x-auto no-scrollbar max-w-full ${
                      isDark
                        ? "bg-slate-900/90 border-slate-800"
                        : "bg-[#f8fafc] border-slate-300 shadow-xs"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setClassScope("all")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                        classScope === "all"
                          ? "bg-indigo-600 text-white shadow-sm shadow-indigo-600/30"
                          : isDark
                          ? "text-slate-300 hover:text-white hover:bg-slate-800/70"
                          : "text-slate-700 hover:text-slate-950 hover:bg-slate-100"
                      }`}
                    >
                      <span>{t("cls_tab_all", "Tümü")} ({activeClasses.length})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setClassScope("attending")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                        classScope === "attending"
                          ? "bg-emerald-600 text-white shadow-sm shadow-emerald-600/30"
                          : isDark
                          ? "text-slate-300 hover:text-white hover:bg-slate-800/70"
                          : "text-slate-700 hover:text-slate-950 hover:bg-slate-100"
                      }`}
                    >
                      <span>🟢 {t("cls_tab_attending", "Aldığım")} ({activeAttendingClasses.length})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setClassScope("teaching")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                        classScope === "teaching"
                          ? "bg-sky-600 text-white shadow-sm shadow-sky-600/30"
                          : isDark
                          ? "text-slate-300 hover:text-white hover:bg-slate-800/70"
                          : "text-slate-700 hover:text-slate-950 hover:bg-slate-100"
                      }`}
                    >
                      <span>🔵 {t("cls_tab_teaching", "Verdiğim")} ({activeTeachingClasses.length})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setClassScope("past")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                        classScope === "past"
                          ? "bg-slate-700 text-white shadow-sm"
                          : isDark
                          ? "text-slate-300 hover:text-white hover:bg-slate-800/70"
                          : "text-slate-700 hover:text-slate-950 hover:bg-slate-100"
                      }`}
                    >
                      <span>🗂️ {t("cls_tab_past", "Geçmiş")} ({completedClasses.length})</span>
                    </button>
                  </div>
                </div>

                {classScope === "past" ? (
                  /* BÖLÜM B — 🗂️ GEÇMİŞ / TAMAMLANAN SINIFLAR (KOMPAKT LİSTE) */
                  <section className="space-y-3">
                    {completedClasses.length === 0 ? (
                      <div
                        className={`py-14 px-6 rounded-3xl border text-center space-y-4 ${
                          isDark
                            ? "bg-slate-900/90 border-slate-800 text-slate-400"
                            : "bg-white border-slate-300 text-slate-600"
                        }`}
                      >
                        <p className="text-xs sm:text-sm">
                          {t("cls_empty_tab_past", "Henüz tamamlanmış veya arşivlenmiş bir sınıf yok.")}
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-800/70 rounded-xl border border-slate-800/80 bg-slate-900/40 overflow-hidden">
                        {completedClasses.map((cls) => {
                          const isTeacher = isClsRoleTeacher(cls);
                          const total = Number(cls.total_sessions || 0);
                          const attended = Number(cls.attended_sessions ?? cls.completed_sessions ?? 0);
                          const missed = Number(cls.missed_sessions ?? cls.expired_sessions ?? 0);
                          const isExpiredArchive =
                            String(cls.archive_status || "").toLowerCase() === "expired" ||
                            (missed > 0 && attended === 0);

                          return (
                            <div
                              key={`completed-${cls.id}`}
                              className="px-4 py-3 flex flex-wrap md:flex-nowrap items-center justify-between gap-3 opacity-85 hover:opacity-100 hover:bg-slate-800/40 transition select-none"
                            >
                              {/* Sol: Sınıf Adı + Rol Rozeti + Eğitmen Adı */}
                              <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <h3 className="text-sm font-bold text-slate-200 truncate">
                                    {cls.name}
                                  </h3>
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border border-slate-700 bg-slate-800/80 text-slate-300 whitespace-nowrap shrink-0">
                                    {isTeacher
                                      ? t("cls_role_teaching", "🔵 Verdiğim Sınıf")
                                      : t("cls_role_attending", "🟢 Aldığım Sınıf")}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 font-medium min-w-0">
                                  <GraduationCap className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400 shrink-0" />
                                  <span className="truncate">
                                    {t("classroom_instructor_label", "Eğitmen")}: {cls.teacher_name || t("classroom_instructor_label", "Eğitmen")}
                                  </span>
                                </div>
                              </div>

                              {/* Orta: Durum Rozetleri */}
                              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                {isExpiredArchive ? (
                                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold border border-amber-500/30 bg-slate-800 text-amber-200 whitespace-nowrap">
                                    ⌛ {t("cls_progress_missed", "Süresi Geçti / Katılınmadı")} ({missed}/{total || missed})
                                  </span>
                                ) : (
                                  <>
                                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold border border-emerald-500/30 bg-slate-800 text-emerald-200 whitespace-nowrap">
                                      ✅ {attended}/{total || attended} {t("cls_progress_done", "Ders Tamamlandı")}
                                    </span>
                                    {missed > 0 && (
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border border-amber-500/30 bg-slate-800 text-amber-200 whitespace-nowrap">
                                        ({missed} {t("cls_progress_missed", "Süresi Geçti / Katılınmadı")})
                                      </span>
                                    )}
                                  </>
                                )}
                              </div>

                              {/* Sağ: Öğrenci Sayısı + Arşiv Rozeti + Sınıf Kodu */}
                              <div className="flex items-center gap-3 text-[11px] text-slate-400 shrink-0 whitespace-nowrap">
                                <span className="inline-flex items-center gap-1">
                                  <Users className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                  <span>
                                    {cls.student_count || 0} {t("cls_students_unit", "Öğrenci")}
                                  </span>
                                </span>

                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-800/70 border border-slate-700/70 text-[10px] text-slate-400">
                                  <Archive className="w-3 h-3 text-slate-500 shrink-0" />
                                  <span>{t("cls_readonly_archive", "Salt Okunur Arşiv")}</span>
                                </span>

                                {(cls.invite_slug || cls.code) && (
                                  <span className="font-mono text-[10px] text-slate-500 min-w-[64px] text-right">
                                    {cls.invite_slug || cls.code}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                ) : (
                  /* BÖLÜM A — 🏫 AKTİF SINIF KARTLARI (ALL / ATTENDING / TEACHING) */
                  <section className="space-y-4">
                    {visibleActiveClasses.length === 0 ? (
                      <div
                        className={`py-14 px-6 rounded-3xl border text-center space-y-4 ${
                          isDark
                            ? "bg-slate-900/90 border-slate-800 text-slate-300"
                            : "bg-white border-slate-300 text-slate-700"
                        }`}
                      >
                        <p className="text-xs sm:text-sm max-w-md mx-auto">
                          {classScope === "teaching"
                            ? t("cls_empty_tab_teaching", "Henüz eğitmen olarak yönettiğiniz aktif bir sınıf yok.")
                            : classScope === "attending"
                            ? t("cls_empty_tab_attending", "Henüz öğrenci olarak katıldığınız aktif bir sınıf yok.")
                            : t("cls_empty_tab_all", "Henüz aktif sınıfınız yok. PIN ile katılabilir veya yeni sınıf oluşturabilirsiniz.")}
                        </p>
                        <div className="flex flex-wrap items-center justify-center gap-2.5">
                          {classScope !== "teaching" && (
                            <button
                              type="button"
                              onClick={() => setShowJoinPinModal(true)}
                              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              <span>{t("classroom_join_pin_btn", "PIN ile Katıl")}</span>
                            </button>
                          )}
                          {classScope !== "attending" && (
                            <button
                              type="button"
                              onClick={handleOpenCreateClass}
                              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>{t("cls_add_more", "+ Yeni Sınıf Ekle")}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                        {visibleActiveClasses.map((cls) => {
                          const classSessions = [...teachingSessions, ...attendingSessions].filter(
                            (s) => s.class_id === cls.id
                          );
                          const hasLiveBackendSession = classSessions.some(
                            (s) => String(s.status || "").trim().toLowerCase() === "live"
                          );
                          const hasOnlyNonLiveBackendSessions =
                            classSessions.length > 0 && !hasLiveBackendSession;
                          const isCurrentActive =
                            hasLiveBackendSession ||
                            (activeSession?.classId === cls.id &&
                              String(activeSession?.status || "live").trim().toLowerCase() === "live" &&
                              !hasOnlyNonLiveBackendSessions);
                          return (
                            <ClassCard
                              key={cls.id}
                              classroom={cls}
                              currentUserId={currentUserId}
                              isActiveLesson={isCurrentActive}
                              onOpenPinModal={() => setPinModalClass(cls)}
                              onOpenAssignments={() => setAssignmentModalClass(cls)}
                              onOpenBoard={async () => {
                                const normUid = String(currentUserId || "").trim().toLowerCase();
                                const isClsTeacher =
                                  String((cls as any)?.user_role || "").trim().toLowerCase() === "teacher" ||
                                  (Boolean(cls.teacher_id) &&
                                    Boolean(normUid) &&
                                    String(cls.teacher_id).trim().toLowerCase() === normUid) ||
                                  (Boolean((cls as any)?.owner_id) &&
                                    Boolean(normUid) &&
                                    String((cls as any).owner_id).trim().toLowerCase() === normUid);

                                const isPaidCls =
                                  Number(cls.price || 0) > 0 ||
                                  Number(cls.monthly_price || 0) > 0 ||
                                  (Boolean(cls.billing_model) &&
                                    String(cls.billing_model).toLowerCase() !== "free");
                                if (!isClsTeacher && isPaidCls) {
                                  try {
                                    const verifyRes = await fetch(
                                      `${API_BASE}/api/v1/classroom/classes/${encodeURIComponent(
                                        cls.id
                                      )}/verify-access?user_id=${encodeURIComponent(currentUserId || "")}`,
                                      { cache: "no-store" }
                                    );
                                    if (verifyRes.ok) {
                                      const vData = await verifyRes.json();
                                      if (vData?.allowed === false && vData?.requires_payment === true) {
                                        const targetSlug = vData?.invite_slug || cls.invite_slug || cls.code || cls.id;
                                        router.push(`/join/${encodeURIComponent(String(targetSlug))}?pay=1`);
                                        return;
                                      }
                                    }
                                  } catch { }
                                }

                                router.push(
                                  `/classroom/${encodeURIComponent(cls.id)}${isClsTeacher ? "?role=teacher" : ""}`
                                );
                              }}
                              onSendMaterial={() => setSendMaterialClass(cls)}
                              onDeleteClass={() => handleDeleteClass(cls.id)}
                              onArchiveClass={() => handleArchiveClass(cls.id)}
                              isArchiving={archivingClassId === cls.id}
                            />
                          );
                        })}

                        {classScope !== "attending" && (
                          <button
                            type="button"
                            onClick={handleOpenCreateClass}
                            className={`p-6 rounded-3xl border-2 border-dashed transition-all flex flex-col items-center justify-center gap-2 min-h-[220px] cursor-pointer group shadow-sm ${
                              isDark
                                ? "border-slate-800 hover:border-indigo-500 bg-slate-900/40 hover:bg-slate-900/80 text-slate-400 hover:text-white"
                                : "border-indigo-300 hover:border-indigo-500 bg-[#f8fafc] hover:bg-white text-indigo-700 hover:text-indigo-900"
                            }`}
                          >
                            <div
                              className={`w-10 h-10 rounded-2xl flex items-center justify-center transition ${
                                isDark
                                  ? "bg-slate-800 group-hover:bg-indigo-600/20 text-slate-400 group-hover:text-indigo-400"
                                  : "bg-indigo-50 group-hover:bg-indigo-100 text-indigo-600"
                              }`}
                            >
                              <Plus className="w-5 h-5" />
                            </div>
                            <span className="text-xs font-bold">{t("cls_add_more", "+ Yeni Sınıf Ekle")}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </section>
                )}
              </div>
            )}

            {/* 3 KARTLI CANLI STÜDYO & ÜRÜN TANITIM VİTRİNİ (Yalnızca Zero-State'te göster) */}
            {isLoaded && activeClasses.length === 0 && completedClasses.length === 0 && (
              <section className="mt-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="bg-[#111827]/90 border border-slate-800/80 rounded-2xl p-5 space-y-2 shadow-xl">
                    <div className="text-xl">🖥️</div>
                    <h3 className="text-sm font-bold text-white">
                      {t(
                        "cls_studio_card1_t",
                        "İnteraktif Akıllı Tahta & Doküman Stüdyosu"
                      )}
                    </h3>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {t(
                        "cls_studio_card1_d",
                        "PDF, Word, Excel dosyalarınızı veya ekranınızı tahtaya yansıtın; fosforlu kalem, şekil ve lazer işaretçiyle canlı ders anlatın."
                      )}
                    </p>
                  </div>

                  <div className="bg-[#111827]/90 border border-slate-800/80 rounded-2xl p-5 space-y-2 shadow-xl">
                    <div className="text-xl">🎟️</div>
                    <h3 className="text-sm font-bold text-white">
                      {t(
                        "cls_studio_card2_t",
                        "Tek Linkle Özel veya Grup Dersi"
                      )}
                    </h3>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {t(
                        "cls_studio_card2_d",
                        "Kendi ücretinizi belirleyin (ücretsiz veya biletli), size özel davet linkini kendi kitlenizle paylaşın, katılımı tek ekrandan yönetin."
                      )}
                    </p>
                  </div>

                  <div className="bg-[#111827]/90 border border-slate-800/80 rounded-2xl p-5 space-y-2 shadow-xl">
                    <div className="text-xl">⚡</div>
                    <h3 className="text-sm font-bold text-white">
                      {t(
                        "cls_studio_card3_t",
                        "Ders Sonu Otomatik Hafıza Döngüsü"
                      )}
                    </h3>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {t(
                        "cls_studio_card3_d",
                        "Derste işlenen kritik kavramlar ve özet notlar oturum bittiği an öğrencilerinizin kişisel çalışma kuyruğuna aktarılır."
                      )}
                    </p>
                  </div>
                </div>
              </section>
            )}
          </>
        )}

        {/* ======================================================================= */}
        {/* TAB 2: ÇİFT TARAFLI TAKVİM & PASİF DERS ARŞİVİ                          */}
        {/* ======================================================================= */}
        {activeTab === "calendar" && (
          <div className="flex-1 min-h-0 animate-in fade-in duration-200">
            <ClassroomTimelineView
              userId={currentUserId}
              refreshTrigger={timelineRefreshKey}
              onCreateFromSlot={(isoUtcString) => {
                setPrefilledSlotIso(isoUtcString);
                handleOpenCreateClass();
              }}
              onCreateEventFromSlot={(isoUtcString) => {
                if (!user && isGuest) {
                  openRegistrationGate(
                    t("cls_reg_gate", "Sınıfa katılmak veya kendi kulübünü oluşturmak için ücretsiz hesabını oluştur.")
                  );
                  return;
                }
                setPrefilledEventSlotIso(isoUtcString);
                setShowCreateEventModal(true);
              }}
            />
          </div>
        )}
      </main>

      {/* ========================================================================= */}
      {/* 3. MODALLAR: YENİ SINIF, PIN GÖSTER, ÖDEVLER, MATERYAL GÖNDER             */}
      {/* ========================================================================= */}

      {/* PRO Yükseltme Modalı (Feature Gate) */}
      <ProUpgradeModal
        isOpen={showProModal}
        onClose={() => setShowProModal(false)}
        reasonMessage={t(
          "cls_pro_create_reason",
          t("cls_pro_create_reason", "Kendi sınıfınızı oluşturmak ve canlı ders başlatmak için PRO üyeliğe geçin.")
        )}
        onUpgraded={() => {
          setShowProModal(false);
          setShowCreateClassModal(true);
        }}
      />

      {/* A) Yeni Sınıf Aç Modalı */}
      <CreateClassModal
        isOpen={showCreateClassModal}
        onClose={() => {
          setShowCreateClassModal(false);
          setShowPayoutModal(false);
          setPrefilledSlotIso(null);
        }}
        initialDateTime={prefilledSlotIso}
        payoutRefreshKey={payoutRefreshKey}
        onClassCreated={(newClass) => {
          const sessionsList = Array.isArray(newClass.sessions) ? newClass.sessions : [];
          const canonicalSlug = newClass.invite_slug || newClass.pin || newClass.code || "";
          const newCls: ClassroomItem = {
            id: newClass.id,
            name: newClass.name,
            code: canonicalSlug,
            invite_slug: canonicalSlug || null,
            student_count: 0,
            teacher_id: newClass.teacher_id || currentUserId,
            teacher_name:
              newClass.teacher_name ||
              userProfile?.full_name ||
              userProfile?.username ||
              (userProfile?.email ? userProfile.email.split("@")[0] : null) ||
              null,
            created_at: newClass.created_at || new Date().toISOString(),
            price: Number(newClass.price ?? 0),
            monthly_price: Number(newClass.monthly_price ?? 0),
            currency: newClass.currency || "TRY",
            billing_model: newClass.billing_model || "free",
            schedule_type: newClass.schedule_type || "one_time",
            duration_minutes: Number(newClass.duration_minutes ?? 60),
            total_sessions: sessionsList.length,
            completed_sessions: 0,
            active_sessions: sessionsList.length,
            next_session_at: sessionsList[0]?.session_date_utc || null,
            is_fully_completed: false,
            user_role: "teacher",
          };
          setClassrooms((prev) => {
            const nextList = [newCls, ...prev.filter((c) => c.id !== newCls.id)];
            if (currentUserId && typeof window !== "undefined") {
              try {
                localStorage.setItem(`vocaship_cache_${currentUserId}_classes`, JSON.stringify(nextList));
              } catch { }
            }
            return nextList;
          });
          if (currentUserId && typeof window !== "undefined") {
            try {
              localStorage.removeItem(`vocaship_cache_${currentUserId}_classes`);
              localStorage.removeItem(`vocaship_cache_${currentUserId}_timeline`);
              window.sessionStorage.removeItem(`vocaship_timeline_cache_v1_${currentUserId}`);
            } catch { }
            window.dispatchEvent(new Event("vocaship-schedule-updated"));
          }
          void fetchClasses(true);
          void fetchTimeline();
          setTimelineRefreshKey((k) => k + 1);
        }}
        onOpenPayoutModal={() => {
          setShowPayoutModal(true);
        }}
      />

      {/* A-2) Yalnızca Ücretli Sınıf Açılışında Tetiklenen Korumalı Hakediş / IBAN Penceresi */}
      <PayoutSetupModal
        isOpen={showCreateClassModal && showPayoutModal}
        onClose={() => setShowPayoutModal(false)}
        onSaved={() => {
          setPayoutRefreshKey((k) => k + 1);
        }}
      />

      {/* A-3) Takvim Boş Saat Slotu Üzerinden Küresel Kulüp / Event Açma Sihirbazı */}
      <CreateEventModal
        isOpen={showCreateEventModal}
        initialDateTime={prefilledEventSlotIso}
        onClose={() => {
          setShowCreateEventModal(false);
          setPrefilledEventSlotIso(null);
        }}
        onEventCreated={() => {
          void fetchTimeline();
          setTimelineRefreshKey((k) => k + 1);
        }}
      />

      {/* B) Katılım Kodu / Davetiye Modalı */}
      <ClassPinModal
        isOpen={Boolean(pinModalClass)}
        onClose={() => setPinModalClass(null)}
        classCode={pinModalClass?.invite_slug || pinModalClass?.code || null}
        className={pinModalClass?.name}
      />

      {/* C) Manuel Materyal Gönder Modalı (Faz 4) */}
      {sendMaterialClass && (
        <SendMaterialModal
          isOpen={Boolean(sendMaterialClass)}
          onClose={() => setSendMaterialClass(null)}
          classId={sendMaterialClass.id}
          className={sendMaterialClass.name}
          teacherId={currentUserId}
        />
      )}

      {/* D) Ödevler Modalı */}
      {assignmentModalClass && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setAssignmentModalClass(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-in fade-in duration-200"
        >
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-3xl bg-white border border-slate-200 dark:bg-slate-900 dark:border-slate-800 p-6 sm:p-7 shadow-2xl space-y-5 animate-in zoom-in-95 duration-200"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center space-x-2">
                <ClipboardList className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {t("cls_assign_hdr", "{name} • Ödevler", { name: assignmentModalClass.name })}
                  </h3>
                  <span className="text-[11px] text-slate-600 dark:text-slate-400">
                    {isAssignmentModalTeacher
                      ? t("cls_assign_sub", "Öğrenciler için ödev oluştur ve takip et")
                      : t("cls_assign_sub_student", "Eğitmen tarafından atanan ödevler")}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAssignmentModalClass(null)}
                className="p-1 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition cursor-pointer"
                aria-label={t("close", "Kapat")}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Yeni Ödev Ekle (Yalnızca eğitmen görebilir) */}
            {isAssignmentModalTeacher && (
              <form onSubmit={handleAddAssignment} className="flex gap-2">
                <input
                  type="text"
                  value={newAssignmentTitle}
                  onChange={(e) => setNewAssignmentTitle(e.target.value)}
                  placeholder={t("cls_assign_ph", "Yeni ödev başlığı...")}
                  className="flex-1 bg-white border border-slate-300 text-slate-900 placeholder:text-slate-500 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-100 dark:placeholder:text-slate-400 rounded-xl px-3.5 py-2 text-xs focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="submit"
                  disabled={!newAssignmentTitle.trim()}
                  className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-bold text-xs transition cursor-pointer shrink-0"
                >
                  {t("cls_assign_btn", "+ Ata")}
                </button>
              </form>
            )}

            {/* Ödev Listesi */}
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {assignments.map((as) => (
                <div
                  key={as.id}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 dark:bg-slate-800/80 dark:border-slate-700 dark:text-slate-100 flex items-center justify-between gap-2 text-xs"
                >
                  <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {as.title}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] text-amber-700 font-semibold dark:text-amber-400 font-mono">
                      {as.dueDate}
                    </span>
                    {isAssignmentModalTeacher && (
                      <button
                        type="button"
                        onClick={() => handleDeleteAssignment(as.id)}
                        className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:text-rose-400 dark:hover:bg-rose-500/15 transition cursor-pointer"
                        aria-label={t("delete", "Sil")}
                        title={t("delete", "Sil")}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setAssignmentModalClass(null)}
              className="w-full py-2.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-900 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 text-xs font-bold transition cursor-pointer"
            >
              {t("close", "Kapat")}
            </button>
          </div>
        </div>
      )}

      {/* E) Öğrenci Hızlı PIN & Kamera Karekod Katılım Modalı */}
      <JoinClassModal
        isOpen={showJoinPinModal}
        onClose={() => setShowJoinPinModal(false)}
        studentPin={studentPin}
        onStudentPinChange={setStudentPin}
        onSubmitPin={handleStudentJoin}
      />

      {/* F) Özellik Bilgi Modalı */}
      {showFeaturesModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4"
          onClick={() => setShowFeaturesModal(false)}
        >
          <div
            className="w-full max-w-2xl rounded-3xl border border-slate-200 bg-white text-slate-900 dark:border-slate-800 dark:bg-[#111827] dark:text-slate-100 shadow-2xl p-5 sm:p-6 space-y-4 animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/25 flex items-center justify-center shrink-0">
                  <Info className="w-4 h-4" />
                </div>
                <h2 className="text-base font-black tracking-tight">
                  {t("cls_header_title", "Canlı Sınıflar & Konuşma Odaları")}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowFeaturesModal(false)}
                aria-label={t("close", "Kapat")}
                className="p-1.5 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/70 p-4 space-y-1.5">
                <div className="text-lg">🖥️</div>
                <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                  {t(
                    "cls_studio_card1_t",
                    "İnteraktif Akıllı Tahta & Doküman Stüdyosu"
                  )}
                </h3>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                  {t(
                    "cls_studio_card1_d",
                    "PDF, Word, Excel dosyalarınızı veya ekranınızı tahtaya yansıtın; fosforlu kalem, şekil ve lazer işaretçiyle canlı ders anlatın."
                  )}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/70 p-4 space-y-1.5">
                <div className="text-lg">🎟️</div>
                <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                  {t(
                    "cls_studio_card2_t",
                    "Tek Linkle Özel veya Grup Dersi"
                  )}
                </h3>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                  {t(
                    "cls_studio_card2_d",
                    "Kendi ücretinizi belirleyin (ücretsiz veya biletli), size özel davet linkini kendi kitlenizle paylaşın, katılımı tek ekrandan yönetin."
                  )}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/70 p-4 space-y-1.5">
                <div className="text-lg">⚡</div>
                <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                  {t(
                    "cls_studio_card3_t",
                    "Ders Sonu Otomatik Hafıza Döngüsü"
                  )}
                </h3>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                  {t(
                    "cls_studio_card3_d",
                    "Derste işlenen kritik kavramlar ve özet notlar oturum bittiği an öğrencilerinizin kişisel çalışma kuyruğuna aktarılır."
                  )}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowFeaturesModal(false)}
              className="w-full py-2.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-900 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 text-xs font-bold transition cursor-pointer"
            >
              {t("close", "Kapat")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
