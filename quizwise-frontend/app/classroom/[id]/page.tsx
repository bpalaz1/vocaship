"use client";

import React, { useState, useEffect, useCallback, Suspense } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowLeft,
  Users,
  Play,
  Radio,
  Copy,
  Check,
  Send,
  Calendar,
  Clock,
  FileText,
  KeyRound,
  Sparkles,
  Loader2,
  BookOpen,
  Link2,
  Lock,
} from "lucide-react";
import { useProfile } from "../../context/ProfileContext";
import { useAuth } from "../../context/AuthContext";
import { useAppTheme } from "../../context/ThemeContext";
import { useLanguage } from "../../context/LanguageContext";
import { getInitialJoinBaseUrl, getJoinBaseUrl } from "../../utils/joinBaseUrl";
import SendMaterialModal from "../../components/classroom/SendMaterialModal";
import ClassLiveQRModal from "../../components/classroom/ClassLiveQRModal";
import { formatLocalSessionTime } from "../../utils/calendarUtils";
import {
  useSessionCountdown,
  SessionCountdownBadge,
} from "../../components/shared/SessionCountdownGate";

interface RoomClassInfo {
  id: string;
  name: string;
  title?: string;
  code: string;
  invite_slug?: string;
  student_count: number;
  teacher_id?: string;
  owner_id?: string;
  user_role?: string;
  duration_minutes?: number;
  created_at?: string;
}

interface RoomSession {
  session_id: string;
  class_id: string;
  class_name: string;
  session_date_utc?: string;
  duration_minutes?: number;
  status: string;
  role?: "teacher" | "attendee";
  teacher_name?: string;
}

const normalizeValue = (val: unknown): string => String(val ?? "").trim().toLowerCase();

function RoomLoadingSkeleton({ isDark }: { isDark: boolean }) {
  return (
    <div
      className={`min-h-[calc(100vh-4rem)] w-full flex flex-col ${
        isDark ? "bg-[#0B0F19] text-slate-100" : "bg-[#dce3ec] text-slate-900"
      }`}
    >
      <header data-theme-preserve="dark" className="border-b border-slate-800 bg-slate-900 px-4 sm:px-6 lg:px-8 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="h-8 w-24 rounded-xl bg-slate-800 animate-pulse" />
            <div className="h-7 w-48 rounded-xl bg-slate-800 animate-pulse" />
          </div>
          <div className="h-10 w-32 rounded-2xl bg-slate-800 animate-pulse" />
        </div>
      </header>
      <main className="max-w-6xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 grid grid-cols-1 md:grid-cols-2 gap-5">
        {[1, 2, 3, 4].map((n) => (
          <div
            key={n}
            className={`h-40 rounded-3xl border animate-pulse ${
              isDark ? "bg-slate-900/80 border-slate-800" : "bg-white border-slate-300"
            }`}
          />
        ))}
      </main>
    </div>
  );
}

export default function ClassroomRoomPage() {
  return (
    <Suspense fallback={<RoomLoadingSkeleton isDark={true} />}>
      <ClassroomRoomContent />
    </Suspense>
  );
}

function ClassroomRoomContent() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const classId = String(params?.id || "");
  const { userProfile } = useProfile();
  const { user, isLoading: authLoading } = useAuth();
  const { isDark } = useAppTheme();
  const { t } = useLanguage();

  const currentUserId = user?.id || userProfile?.id || "";
  const apiUrl = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/+$/, "");

  const [classInfo, setClassInfo] = useState<RoomClassInfo | null>(null);
  const [sessions, setSessions] = useState<RoomSession[]>([]);
  const [isOwner, setIsOwner] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isStartingLive, setIsStartingLive] = useState<boolean>(false);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [isSendMaterialOpen, setIsSendMaterialOpen] = useState<boolean>(false);
  const [isQrModalOpen, setIsQrModalOpen] = useState<boolean>(false);
  const [origin, setOrigin] = useState<string>(getInitialJoinBaseUrl);

  useEffect(() => {
    setOrigin(getJoinBaseUrl());
  }, []);

  const loadRoomData = useCallback(async () => {
    if (!classId || authLoading) return;
    setIsLoading(true);

    const normUserId = normalizeValue(currentUserId);
    const roleQueryParam = normalizeValue(searchParams.get("role"));
    let ownerFlag = roleQueryParam === "teacher";

    // Ödeme / Bilet / Eğitmen erişim kapısı doğrulaması (geçici ağ/cold-start hatasında sessizce geri atmaz)
    try {
      const verifyRes = await fetch(
        `${apiUrl}/api/v1/classroom/classes/${encodeURIComponent(classId)}/verify-access?user_id=${encodeURIComponent(
          currentUserId
        )}`,
        { cache: "no-store" }
      );
      if (verifyRes.ok) {
        const verifyData = await verifyRes.json();
        if (
          normalizeValue(verifyData?.role) === "teacher" ||
          normalizeValue(verifyData?.user_role) === "teacher" ||
          verifyData?.is_teacher === true
        ) {
          ownerFlag = true;
        }
        if (verifyData?.allowed === false && verifyData?.reason !== "NOT_FOUND") {
          const redirectSlug = verifyData?.invite_slug || classId;
          router.replace(
            `/join/${encodeURIComponent(String(redirectSlug))}${
              verifyData?.requires_payment ? "?pay=1" : ""
            }`
          );
          return;
        }
      }
    } catch {}

    let localMatch: RoomClassInfo | null = null;
    try {
      const cacheKey = currentUserId ? `vocaship_cache_${currentUserId}_classes` : null;
      const saved = (cacheKey && localStorage.getItem(cacheKey)) || localStorage.getItem("vocaship_classes");
      if (saved) {
        const list = JSON.parse(saved);
        if (Array.isArray(list)) {
          const foundLocal = list.find((c: any) => normalizeValue(c?.id) === normalizeValue(classId)) || null;
          if (foundLocal) {
            const canonicalSlug = foundLocal.invite_slug || foundLocal.pin || foundLocal.code || "";
            localMatch = {
              id: foundLocal.id,
              name: foundLocal.name || foundLocal.title || t("cls_room_default_name", "Sınıf Odası"),
              title: foundLocal.title || foundLocal.name,
              code: canonicalSlug,
              invite_slug: canonicalSlug,
              student_count: foundLocal.student_count ?? 0,
              teacher_id: foundLocal.teacher_id,
              owner_id: foundLocal.owner_id,
              user_role: foundLocal.user_role || foundLocal.role,
              created_at: foundLocal.created_at,
            };
          }
        }
      }
    } catch {}

    let resolvedClass: RoomClassInfo | null = localMatch;
    const matchedSessions: RoomSession[] = [];

    try {
      const [clsRes, singleClsRes, tlRes] = await Promise.all([
        fetch(`${apiUrl}/api/v1/classroom/classes?user_id=${encodeURIComponent(currentUserId)}`, { cache: "no-store" }).catch(() => null),
        fetch(`${apiUrl}/api/v1/classroom/classes/${encodeURIComponent(classId)}`, { cache: "no-store" }).catch(() => null),
        fetch(`${apiUrl}/api/v1/classroom/timeline?user_id=${encodeURIComponent(currentUserId)}`, { cache: "no-store" }).catch(() => null),
      ]);

      if (clsRes && clsRes.ok) {
        const clsList = await clsRes.json();
        if (Array.isArray(clsList)) {
          const found = clsList.find((c: any) => normalizeValue(c?.id) === normalizeValue(classId));
          if (found) {
            const canonicalSlug = found.invite_slug || found.pin || found.code || "";
            resolvedClass = {
              id: found.id,
              name: found.name || found.title || t("cls_room_default_name", "Sınıf Odası"),
              title: found.title || found.name,
              code: canonicalSlug,
              invite_slug: canonicalSlug,
              student_count: found.student_count ?? 0,
              teacher_id: found.teacher_id ?? resolvedClass?.teacher_id,
              owner_id: found.owner_id ?? resolvedClass?.owner_id,
              user_role: found.user_role || found.role || resolvedClass?.user_role,
              created_at: found.created_at,
            };
          }
        }
      }

      if (singleClsRes && singleClsRes.ok) {
        const found = await singleClsRes.json();
        if (found && found.id) {
          const canonicalSlug = found.invite_slug || found.pin || found.code || resolvedClass?.invite_slug || "";
          resolvedClass = {
            id: found.id,
            name: found.name || found.title || resolvedClass?.name || t("cls_room_default_name", "Sınıf Odası"),
            title: found.title || found.name || resolvedClass?.title,
            code: canonicalSlug,
            invite_slug: canonicalSlug,
            student_count: found.student_count ?? resolvedClass?.student_count ?? 0,
            teacher_id: found.teacher_id ?? resolvedClass?.teacher_id,
            owner_id: found.owner_id ?? resolvedClass?.owner_id,
            user_role: found.user_role || found.role || resolvedClass?.user_role,
            created_at: found.created_at ?? resolvedClass?.created_at,
          };
        }
      }

      if (tlRes && tlRes.ok) {
        const tlData = await tlRes.json();
        const teaching = Array.isArray(tlData.teaching_sessions) ? tlData.teaching_sessions : [];
        const attending = Array.isArray(tlData.attending_sessions) ? tlData.attending_sessions : [];

        for (const s of teaching) {
          if (normalizeValue(s.class_id) === normalizeValue(classId)) {
            matchedSessions.push({ ...s, role: "teacher" });
            ownerFlag = true;
            if (!resolvedClass) {
              const canonicalSlug = s.invite_slug || "";
              resolvedClass = {
                id: classId,
                name: s.class_name || t("cls_room_default_name", "Sınıf Odası"),
                title: s.class_name || t("cls_room_default_name", "Sınıf Odası"),
                code: canonicalSlug,
                invite_slug: canonicalSlug,
                student_count: s.attendees_count ?? 0,
                teacher_id: currentUserId,
                user_role: "teacher",
              };
            }
          }
        }
        for (const s of attending) {
          if (normalizeValue(s.class_id) === normalizeValue(classId)) {
            matchedSessions.push({ ...s, role: "attendee" });
            if (!resolvedClass) {
              const canonicalSlug = s.invite_slug || "";
              resolvedClass = {
                id: classId,
                name: s.class_name || t("cls_room_default_name", "Sınıf Odası"),
                title: s.class_name || t("cls_room_default_name", "Sınıf Odası"),
                code: canonicalSlug,
                invite_slug: canonicalSlug,
                student_count: s.attendees_count ?? 0,
              };
            }
          }
        }
      }
    } catch (e) {
      console.warn("Room load error:", e);
    }

    const matchesUserRoleTeacher = normalizeValue(resolvedClass?.user_role) === "teacher";
    const matchesTeacherId =
      Boolean(resolvedClass?.teacher_id) &&
      Boolean(normUserId) &&
      normalizeValue(resolvedClass?.teacher_id) === normUserId;
    const matchesOwnerId =
      Boolean(resolvedClass?.owner_id) &&
      Boolean(normUserId) &&
      normalizeValue(resolvedClass?.owner_id) === normUserId;

    if (matchesUserRoleTeacher || matchesTeacherId || matchesOwnerId || roleQueryParam === "teacher") {
      ownerFlag = true;
    } else if (
      !ownerFlag &&
      localMatch &&
      !resolvedClass?.teacher_id &&
      !resolvedClass?.owner_id &&
      matchedSessions.every((s) => s.role !== "attendee")
    ) {
      ownerFlag = true;
    }

    // Aktif canlı oturum localStorage kontrolü
    try {
      const rawActive = localStorage.getItem("vocaship_active_class");
      if (rawActive) {
        const parsed = JSON.parse(rawActive);
        if (
          normalizeValue(parsed?.classId) === normalizeValue(classId) &&
          !matchedSessions.some((s) => s.status === "live")
        ) {
          matchedSessions.unshift({
            session_id: parsed.sessionId || `live-${classId}`,
            class_id: classId,
            class_name: resolvedClass?.name || parsed.className || t("cls_room_default_name", "Sınıf Odası"),
            session_date_utc: parsed.startedAt || new Date().toISOString(),
            status: "live",
          });
        }
      }
    } catch {}

    setClassInfo(
      resolvedClass || {
        id: classId,
        name: t("cls_room_default_name", "Sınıf Odası"),
        title: t("cls_room_default_name", "Sınıf Odası"),
        code: "",
        invite_slug: "",
        student_count: 0,
      }
    );
    setSessions(matchedSessions);
    setIsOwner(ownerFlag);
    setIsLoading(false);
  }, [classId, currentUserId, apiUrl, t, authLoading, router, searchParams]);

  useEffect(() => {
    loadRoomData();
  }, [loadRoomData]);

  const normCurrentUserId = normalizeValue(currentUserId);
  const roleParam = normalizeValue(searchParams.get("role"));
  const isTeacher = Boolean(
    roleParam === "teacher" ||
      normalizeValue(classInfo?.user_role) === "teacher" ||
      (Boolean(classInfo?.teacher_id) &&
        Boolean(normCurrentUserId) &&
        normalizeValue(classInfo?.teacher_id) === normCurrentUserId) ||
      (Boolean(classInfo?.owner_id) &&
        Boolean(normCurrentUserId) &&
        normalizeValue(classInfo?.owner_id) === normCurrentUserId) ||
      isOwner
  );

  // Öğrenci bekleme lobisindeyken her 3 saniyede bir aktif ders/tahta kontrolü yap ve başlar başlamaz tahtaya yönlendir
  useEffect(() => {
    if (!classId || authLoading || isLoading || !classInfo || isTeacher) return;
    let cancelled = false;
    let redirected = false;

    const checkLiveStatus = async () => {
      if (cancelled || redirected) return;
      try {
        const res = await fetch(
          `${apiUrl}/api/v1/classroom/classes/${encodeURIComponent(classId)}/active-session`,
          { cache: "no-store" }
        );
        if (!res.ok || cancelled || redirected) return;
        const data = await res.json();
        const isLiveNow =
          data?.active === true ||
          data?.has_active_session === true ||
          data?.status === "live" ||
          data?.has_active_board === true;
        if (isLiveNow) {
          redirected = true;
          const sidQuery = data?.session_id
            ? `&sessionId=${encodeURIComponent(String(data.session_id))}`
            : "";
          const nameQuery = classInfo?.name
            ? `&className=${encodeURIComponent(classInfo.name)}`
            : "";
          router.replace(
            `/classroom/board?classId=${encodeURIComponent(classId)}${sidQuery}&live=1&role=student${nameQuery}`
          );
        }
      } catch {}
    };

    checkLiveStatus();
    const pollTimer = setInterval(checkLiveStatus, 3000);
    return () => {
      cancelled = true;
      clearInterval(pollTimer);
    };
  }, [classId, authLoading, isLoading, classInfo, isTeacher, apiUrl, router]);

  const activeLiveSession = sessions.find((s) => s.status === "live") || null;
  const upcomingSessions = sessions.filter((s) => s.status !== "completed" && s.status !== "live");
  const pastSessions = sessions.filter((s) => s.status === "completed");

  const nextScheduledAt =
    activeLiveSession?.session_date_utc || upcomingSessions[0]?.session_date_utc || null;
  const sessionCountdown = useSessionCountdown({
    scheduledAt: nextScheduledAt,
    durationMinutes: Number(classInfo?.duration_minutes || 60),
    isHost: isTeacher,
    isLive: Boolean(activeLiveSession),
  });

  const handleStartLesson = async () => {
    if (!classInfo || isStartingLive) return;
    setIsStartingLive(true);
    try {
      const res = await fetch(`${apiUrl}/api/v1/classroom/classes/${encodeURIComponent(classId)}/start-live`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          teacher_id: currentUserId,
          class_name: classInfo.name,
        }),
      });
      const data = res.ok ? await res.json() : null;
      const targetUrl = data?.session_id
        ? `/classroom/board?classId=${encodeURIComponent(classId)}&sessionId=${encodeURIComponent(
            data.session_id
          )}&live=1&role=teacher&className=${encodeURIComponent(classInfo.name)}`
        : `/classroom/board?classId=${encodeURIComponent(classId)}&live=1&role=teacher&className=${encodeURIComponent(
            classInfo.name
          )}`;
      router.push(targetUrl);
    } catch {
      router.push(
        `/classroom/board?classId=${encodeURIComponent(classId)}&live=1&role=teacher&className=${encodeURIComponent(classInfo.name)}`
      );
    } finally {
      setIsStartingLive(false);
    }
  };

  const handleJoinLiveLesson = () => {
    if (!classInfo) return;
    const sessionQuery = activeLiveSession?.session_id
      ? `&sessionId=${encodeURIComponent(activeLiveSession.session_id)}`
      : "";
    router.push(
      `/classroom/board?classId=${encodeURIComponent(classId)}${sessionQuery}&live=1&role=student&className=${encodeURIComponent(
        classInfo.name
      )}`
    );
  };

  const activeInviteCode = classInfo?.invite_slug || classInfo?.code || "";

  const handleCopyCode = () => {
    if (!activeInviteCode) return;
    navigator.clipboard.writeText(activeInviteCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleCopyInviteLink = () => {
    const baseUrl = getJoinBaseUrl();
    const url = activeInviteCode
      ? `${baseUrl}/join/${encodeURIComponent(activeInviteCode)}`
      : `${baseUrl}/classroom/${encodeURIComponent(classId)}`;
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  if (authLoading || isLoading || !classInfo) {
    return <RoomLoadingSkeleton isDark={isDark} />;
  }

  const displayTitle = classInfo.title || classInfo.name || t("cls_room_default_name", "Sınıf Odası");

  return (
    <div
      className={`min-h-[calc(100vh-4rem)] w-full flex flex-col transition-colors duration-200 ${
        isDark ? "bg-[#0B0F19] text-slate-100" : "bg-[#dce3ec] text-slate-900"
      }`}
    >
      {/* ÜST BAŞLIK VE ROL BAZLI AKSİYON ALANI */}
      <header
        data-theme-preserve="dark"
        className="border-b border-slate-800 bg-slate-900 text-white px-4 sm:px-6 lg:px-8 py-4 sticky top-0 z-20 shadow-lg"
      >
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <Link
              href="/classroom"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 transition shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{t("cls_room_back", "← Sınıflarım")}</span>
            </Link>

            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-lg sm:text-xl font-black tracking-tight text-white truncate">
                  {displayTitle}
                </h1>
                {activeLiveSession && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[11px] font-bold">
                    <span className="w-2 h-2 rounded-full bg-rose-400 animate-ping" />
                    <span>{t("cls_room_live_badge", "Canlı Ders Aktif")}</span>
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 text-xs text-slate-400 mt-0.5">
                <span className="inline-flex items-center gap-1">
                  <Users className="w-3.5 h-3.5 text-indigo-400" />
                  <span>
                    {classInfo?.student_count ?? 0} {t("cls_room_participants", "Katılımcı")}
                  </span>
                </span>
              </div>
            </div>
          </div>

          {/* ROL BAZLI ÜST AKSİYON BUTONU */}
          <div className="flex items-center gap-2.5 shrink-0">
            {isTeacher ? (
              <button
                type="button"
                onClick={handleStartLesson}
                disabled={isStartingLive || sessionCountdown.isLocked}
                className={`px-5 py-2.5 rounded-2xl font-black text-xs sm:text-sm flex items-center gap-2 transition ${
                  sessionCountdown.isLocked
                    ? isDark
                      ? "bg-slate-800 border border-slate-700 text-slate-400 cursor-not-allowed opacity-80"
                      : "bg-slate-200 border border-slate-300 text-slate-500 cursor-not-allowed opacity-85"
                    : "bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 shadow-xl shadow-emerald-500/25 active:scale-95 cursor-pointer disabled:opacity-60"
                }`}
              >
                {sessionCountdown.isLocked ? (
                  <>
                    <Lock className="w-4 h-4 shrink-0" />
                    <span>{sessionCountdown.lockLabel}</span>
                  </>
                ) : (
                  <>
                    {isStartingLive ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Play className="w-4 h-4 fill-current" />
                    )}
                    <span>{t("cls_room_start_lesson", "▶️ Dersi Başlat")}</span>
                  </>
                )}
              </button>
            ) : activeLiveSession ? (
              <button
                type="button"
                onClick={handleJoinLiveLesson}
                className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-black text-xs sm:text-sm flex items-center gap-2 shadow-xl shadow-rose-600/30 ring-2 ring-rose-400/40 animate-pulse transition active:scale-95 cursor-pointer"
              >
                <Radio className="w-4 h-4" />
                <span>{t("cls_room_join_live", "🔴 Canlı Derse Katıl")}</span>
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {/* ANA İÇERİK */}
      <main className="max-w-6xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {/* ROL BAZLI ÜST KART: EĞİTMEN DERS KONTROL PANELİ vs ÖĞRENCİ BEKLEME KARTI */}
        {isTeacher ? (
          <div className="space-y-5">
            {/* EĞİTMEN DERS KONTROL PANELİ */}
            <div
              className={`p-6 rounded-3xl border space-y-4 ${
                isDark
                  ? "bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/30 border-emerald-500/30 shadow-lg shadow-emerald-950/20"
                  : "bg-white border-emerald-300 shadow-sm"
              }`}
            >
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <h2
                    className={`text-base sm:text-lg font-black tracking-tight break-words ${
                      isDark ? "text-white" : "text-slate-900"
                    }`}
                  >
                    🖥️ {t("cls_room_teacher_ready_prefix", "Ders Odası Hazır")} • {displayTitle}
                  </h2>
                  <p className={`text-xs sm:text-sm ${isDark ? "text-slate-300" : "text-slate-600"}`}>
                    {t(
                      "cls_room_teacher_ready_desc",
                      "Öğrencilerinizi davet edin ve hazır olduğunuzda canlı akıllı tahtayı başlatın."
                    )}
                  </p>
                  {sessionCountdown.countdownText && (
                    <div className="pt-1 max-w-md">
                      <SessionCountdownBadge countdown={sessionCountdown} />
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleStartLesson}
                    disabled={isStartingLive || sessionCountdown.isLocked}
                    className={`px-5 py-2.5 rounded-2xl font-black text-xs sm:text-sm flex items-center gap-2 transition ${
                      sessionCountdown.isLocked
                        ? isDark
                          ? "bg-slate-800 border border-slate-700 text-slate-400 cursor-not-allowed opacity-80"
                          : "bg-slate-200 border border-slate-300 text-slate-500 cursor-not-allowed opacity-85"
                        : "bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 shadow-xl shadow-emerald-500/25 active:scale-95 cursor-pointer disabled:opacity-60"
                    }`}
                  >
                    {sessionCountdown.isLocked ? (
                      <>
                        <Lock className="w-4 h-4 shrink-0" />
                        <span>{sessionCountdown.lockLabel}</span>
                      </>
                    ) : (
                      <>
                        {isStartingLive ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Play className="w-4 h-4 fill-current" />
                        )}
                        <span>{t("cls_room_start_lesson", "▶️ Dersi Başlat")}</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyInviteLink}
                    className={`px-4 py-2.5 rounded-2xl border text-xs sm:text-sm font-bold flex items-center gap-2 transition cursor-pointer ${
                      isDark
                        ? "bg-slate-950/90 hover:bg-slate-800 border-slate-700 text-slate-100"
                        : "bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-800"
                    }`}
                  >
                    {copiedLink ? (
                      <Check className="w-4 h-4 text-emerald-500" />
                    ) : (
                      <Link2 className="w-4 h-4 text-indigo-400" />
                    )}
                    <span>
                      {copiedLink
                        ? t("copied", "Kopyalandı")
                        : t("cls_room_copy_link_btn", "🔗 Davet Linkini Kopyala")}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            {/* EĞİTMEN YÖNETİM PANELİ: DAVET & MATERYAL */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div
                className={`p-6 rounded-3xl border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 ${
                  isDark ? "bg-slate-900/90 border-slate-800" : "bg-white border-slate-300 shadow-sm"
                }`}
              >
                {/* Sol Alan: Başlık, Açıklama & PIN/Link Butonları */}
                <div className="space-y-4 min-w-0 flex-1">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-indigo-500/15 text-indigo-400 flex items-center justify-center shrink-0">
                      <KeyRound className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold">{t("cls_room_invite_title", "Sınıf Davet Bilgileri")}</h2>
                      <p className={`text-xs ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                        {t("cls_room_invite_desc", "Öğrencilerinizi PIN kodu veya davet bağlantısı ile odaya alın.")}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      disabled={!activeInviteCode}
                      className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        isDark
                          ? "bg-slate-950 hover:bg-slate-800 border-slate-700 text-indigo-300"
                          : "bg-slate-100 hover:bg-slate-200 border-slate-300 text-indigo-700"
                      }`}
                    >
                      {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>
                        {copiedCode
                          ? t("copied", "Kopyalandı")
                          : `${t("cls_room_copy_pin", "PIN Kopyala")}: ${activeInviteCode || "—"}`}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleCopyInviteLink}
                      className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                        isDark
                          ? "bg-slate-950 hover:bg-slate-800 border-slate-700 text-slate-200"
                          : "bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-800"
                      }`}
                    >
                      {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedLink ? t("copied", "Kopyalandı") : t("cls_room_copy_link", "Davet Linkini Kopyala")}</span>
                    </button>
                  </div>
                </div>

                {/* Sağ Alan: Canlı 112x112 Karekod Önizlemesi & Büyütme Tetikleyicisi */}
                {(() => {
                  const cleanPin = activeInviteCode.trim().replace(/\s+/g, "");
                  const inviteQrUrl = cleanPin
                    ? `${origin}/join/${encodeURIComponent(cleanPin)}`
                    : `${origin}/classroom/${encodeURIComponent(classId)}`;
                  return (
                    <button
                      type="button"
                      onClick={() => setIsQrModalOpen(true)}
                      title={t("cls_room_qr_expand_tip", "Karekodu tam ekranda büyüt ve tahtaya yansıt")}
                      className={`group shrink-0 self-center sm:self-auto flex flex-col items-center gap-2 p-3 rounded-2xl border transition active:scale-95 cursor-pointer ${
                        isDark
                          ? "bg-slate-950/90 border-slate-800 hover:border-indigo-500/60 hover:bg-slate-900"
                          : "bg-slate-50 border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/40"
                      }`}
                    >
                      <div className="p-2 bg-white rounded-xl shadow-md border-2 border-slate-200 group-hover:scale-[1.03] transition-transform">
                        <QRCodeSVG value={inviteQrUrl} size={112} level="M" includeMargin={false} />
                      </div>
                      <span
                        className={`text-[11px] font-bold tracking-tight whitespace-nowrap ${
                          isDark
                            ? "text-indigo-300 group-hover:text-indigo-200"
                            : "text-indigo-700 group-hover:text-indigo-800"
                        }`}
                      >
                        🔍 {t("cls_room_qr_expand", "Tahtaya Yansıt / Büyüt")}
                      </span>
                    </button>
                  );
                })()}
              </div>

              <div
                className={`p-6 rounded-3xl border space-y-4 flex flex-col justify-between ${
                  isDark ? "bg-slate-900/90 border-slate-800" : "bg-white border-slate-300 shadow-sm"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
                    <Send className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold">{t("cls_room_mat_title", "Materyal & Ders Notu Paylaş")}</h2>
                    <p className={`text-xs ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                      {t("cls_room_mat_desc", "Sınıfınızdaki öğrencilere çalışma notu veya duyuru gönderin.")}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsSendMaterialOpen(true)}
                  className="w-full sm:w-auto self-start px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-2 transition cursor-pointer shadow-md shadow-indigo-600/25"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{t("cls_card_send_mat", "Materyal & Not Gönder")}</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* ÖĞRENCİ GÖRÜNÜMÜ: EĞİTMEN BEKLENİYOR VEYA CANLI DERS AKTİF */
          <div
            className={`p-6 rounded-3xl border space-y-3 ${
              activeLiveSession
                ? "bg-rose-500/10 border-rose-500/40"
                : isDark
                ? "bg-slate-900/90 border-slate-800"
                : "bg-white border-slate-300 shadow-sm"
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-base font-bold flex items-center gap-2">
                  <Sparkles className={`w-4 h-4 ${activeLiveSession ? "text-rose-400" : "text-indigo-400"}`} />
                  <span>
                    {activeLiveSession
                      ? t("cls_room_student_live_title", "Öğretmeniniz canlı dersi başlattı!")
                      : t("cls_room_student_wait_title", "✨ Eğitmen Bekleniyor")}
                  </span>
                </h2>
                <p className={`text-xs ${isDark ? "text-slate-300" : "text-slate-600"}`}>
                  {activeLiveSession
                    ? t("cls_room_student_live_desc", "Aşağıdaki veya üstteki butona tıklayarak doğrudan canlı tahta odasına katılabilirsiniz.")
                    : upcomingSessions[0]?.session_date_utc
                    ? `${t("cls_room_next_lesson", "Yaklaşan Ders Saati")}: ${formatLocalSessionTime(
                        upcomingSessions[0].session_date_utc
                      )}`
                    : t("cls_room_student_wait_desc", "Öğretmeniniz dersi başlattığında burada canlı katılım butonu görünecektir.")}
                </p>
                {sessionCountdown.countdownText && (
                  <div className="pt-1 max-w-md">
                    <SessionCountdownBadge countdown={sessionCountdown} />
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={sessionCountdown.isLocked}
                onClick={() => {
                  if (sessionCountdown.isLocked) return;
                  const sidQuery = activeLiveSession?.session_id
                    ? `&sessionId=${encodeURIComponent(activeLiveSession.session_id)}`
                    : "";
                  const nameQuery = displayTitle
                    ? `&className=${encodeURIComponent(displayTitle)}`
                    : "";
                  router.push(
                    `/classroom/board?classId=${encodeURIComponent(classId)}${sidQuery}&live=1&role=student${nameQuery}`
                  );
                }}
                className={`px-5 py-2.5 rounded-2xl font-black text-xs sm:text-sm flex items-center gap-2 transition shrink-0 ${
                  sessionCountdown.isLocked
                    ? isDark
                      ? "bg-slate-800 border border-slate-700 text-slate-400 cursor-not-allowed opacity-80"
                      : "bg-slate-200 border border-slate-300 text-slate-500 cursor-not-allowed opacity-85"
                    : "bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white shadow-lg shadow-rose-600/30 active:scale-95 cursor-pointer"
                }`}
              >
                {sessionCountdown.isLocked ? (
                  <>
                    <Lock className="w-4 h-4 shrink-0" />
                    <span>{sessionCountdown.lockLabel}</span>
                  </>
                ) : (
                  <>
                    <Radio className="w-4 h-4" />
                    <span>
                      {activeLiveSession
                        ? t("cls_room_join_live", "🔴 Canlı Derse Katıl")
                        : t("cls_room_enter_board", "🔴 Canlı Tahtaya Gir")}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* DERS PROGRAMI & SINIF NOTLARI */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div
            className={`p-6 rounded-3xl border space-y-4 ${
              isDark ? "bg-slate-900/80 border-slate-800" : "bg-white border-slate-300 shadow-sm"
            }`}
          >
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Calendar className="w-4 h-4 text-indigo-400" />
              <span>{t("cls_room_schedule_hdr", "Ders Programı & Oturumlar")}</span>
            </h3>
            {upcomingSessions.length === 0 && pastSessions.length === 0 ? (
              <p className={`text-xs ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                {t("cls_room_no_sessions", "Henüz planlanmış veya tamamlanmış oturum bulunmuyor.")}
              </p>
            ) : (
              <div className="space-y-2.5">
                {[...upcomingSessions, ...pastSessions].slice(0, 5).map((s) => (
                  <div
                    key={s.session_id}
                    className={`p-3 rounded-2xl border flex items-center justify-between text-xs ${
                      isDark ? "bg-slate-950/70 border-slate-800" : "bg-slate-50 border-slate-200"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Clock className="w-3.5 h-3.5 text-indigo-400" />
                      <span className="font-semibold">
                        {s.session_date_utc ? formatLocalSessionTime(s.session_date_utc) : s.class_name}
                      </span>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        s.status === "completed"
                          ? "bg-emerald-500/15 text-emerald-400"
                          : "bg-indigo-500/15 text-indigo-400"
                      }`}
                    >
                      {s.status === "completed"
                        ? t("cls_status_completed", "Tamamlandı")
                        : t("cls_status_scheduled", "Planlandı")}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div
            className={`p-6 rounded-3xl border space-y-4 ${
              isDark ? "bg-slate-900/80 border-slate-800" : "bg-white border-slate-300 shadow-sm"
            }`}
          >
            <h3 className="text-sm font-bold flex items-center gap-2">
              <FileText className="w-4 h-4 text-emerald-400" />
              <span>{t("cls_room_notes_hdr", "Sınıf Notları & Materyaller")}</span>
            </h3>
            <div
              className={`p-4 rounded-2xl border text-xs flex items-center gap-3 ${
                isDark ? "bg-slate-950/60 border-slate-800 text-slate-400" : "bg-slate-50 border-slate-200 text-slate-600"
              }`}
            >
              <BookOpen className="w-4 h-4 text-indigo-400 shrink-0" />
              <span>
                {t(
                  "cls_room_notes_empty",
                  "Öğretmeninizin paylaştığı ders notları ve çalışma materyalleri burada listelenir."
                )}
              </span>
            </div>
          </div>
        </div>
      </main>

      {isSendMaterialOpen && classInfo && (
        <SendMaterialModal
          isOpen={isSendMaterialOpen}
          onClose={() => setIsSendMaterialOpen(false)}
          classId={classInfo.id}
          className={classInfo.name}
          teacherId={currentUserId}
        />
      )}

      {isTeacher && classInfo && (
        <ClassLiveQRModal
          isOpen={isQrModalOpen}
          onClose={() => setIsQrModalOpen(false)}
          classId={classInfo.id}
          classCode={activeInviteCode.trim().replace(/\s+/g, "") || classInfo.id}
          className={displayTitle}
          activeSessionId={activeLiveSession?.session_id}
        />
      )}
    </div>
  );
}
