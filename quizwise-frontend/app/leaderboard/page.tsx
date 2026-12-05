"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  Trophy,
  Flame,
  Zap,
  ArrowLeft,
  Users,
  Globe2,
  BookOpen,
  Gamepad2,
  Lock,
  Loader2,
  Settings,
} from "lucide-react";
import confetti from "canvas-confetti";
import { useAuth } from "../context/AuthContext";
import { useProfile } from "../context/ProfileContext";
import { usePersona } from "../context/PersonaContext";
import { useLanguage } from "../context/LanguageContext";
import { API_BASE } from "../config";
import {
  getLeaderboard,
  getClassLeaderboard,
  LeaderboardEntry,
} from "../actions/getLeaderboard";
import WeeklyLeagueBracket, {
  LeagueTier,
} from "../components/leaderboard/WeeklyLeagueBracket";
import ClassroomLeaderboard, {
  ClassroomInfo,
} from "../components/leaderboard/ClassroomLeaderboard";
import JoinCodeModal from "../components/games/JoinCodeModal";

function normalizeTier(raw?: string): LeagueTier {
  if (raw === "Elmas" || raw === "Altın" || raw === "Gümüş" || raw === "Bronz") {
    return raw;
  }
  return "Bronz";
}

export default function LeaderboardPage() {
  const { user } = useAuth();
  const {
    userProfile,
    setLeaderboardOptIn,
    setIsSettingsModalOpen,
    setSettingsInitialTab,
  } = useProfile();
  const { persona } = usePersona();
  const { t } = useLanguage();

  const currentUserId = String(user?.id || userProfile?.id || "").trim();
  const isOptedIn = Boolean(userProfile?.leaderboard_opt_in);

  // Ana Sekme: "league" (30 Kişilik Arena Ligi) vs "classroom" (İzole Sınıf İçi Podyum)
  const [mainTab, setMainTab] = useState<"league" | "classroom">("league");
  const [activityFilter, setActivityFilter] = useState<"all" | "reading" | "games">("all");

  // Platform Geneli 30 Kişilik Lig Verisi
  const [leagueEntries, setLeagueEntries] = useState<LeaderboardEntry[]>([]);
  const [leagueTier, setLeagueTier] = useState<LeagueTier>("Bronz");
  const [cohortNumber, setCohortNumber] = useState<number>(1);
  const [cohortCapacity, setCohortCapacity] = useState<number>(30);
  const [leagueLoading, setLeagueLoading] = useState<boolean>(true);

  // Kullanıcının Gerçek Sınıfları & Seçili Sınıf Podyumu
  const [classes, setClasses] = useState<ClassroomInfo[]>([]);
  const [activeClassId, setActiveClassId] = useState<string>("");
  const [classEntries, setClassEntries] = useState<LeaderboardEntry[]>([]);
  const [classLoading, setClassLoading] = useState<boolean>(false);
  const [isSelectedClassTeacher, setIsSelectedClassTeacher] = useState<boolean>(false);
  const [isJoinCodeModalOpen, setIsJoinCodeModalOpen] = useState<boolean>(false);

  // Çift Sayaç Puanları (Gerçek API verisi — sahte varsayılan yok)
  const [userScore, setUserScore] = useState({
    totalXp: 0,
    weeklyXp: 0,
    rank: 0,
  });

  const [optingIn, setOptingIn] = useState<boolean>(false);

  // 1. Kullanıcının Gerçek Sınıflarını Backend'den Çek (Rol etiketiyle birlikte)
  const fetchUserClasses = useCallback(async () => {
    if (!currentUserId) {
      setClasses([]);
      setActiveClassId("");
      return;
    }
    try {
      const cleanBase = API_BASE.replace(/\/+$/, "");
      const res = await fetch(
        `${cleanBase}/api/v1/classroom/classes?user_id=${encodeURIComponent(currentUserId)}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const remote = await res.json();
        if (Array.isArray(remote)) {
          const mapped: ClassroomInfo[] = remote
            .filter((c: any) => c && c.id)
            .map((c: any) => {
              const role =
                c.user_role ||
                (String(c.teacher_id || "").toLowerCase() === currentUserId.toLowerCase()
                  ? "teacher"
                  : "student");
              return {
                id: String(c.id),
                name: String(c.name || "Sınıf"),
                code: String(c.invite_slug || c.pin || c.code || ""),
                teacher_id: c.teacher_id || null,
                user_role: role,
                studentCount: Number(c.student_count ?? 0),
              };
            });
          setClasses(mapped);
          setActiveClassId((prev) => {
            if (prev && mapped.some((c) => c.id === prev)) return prev;
            const saved =
              typeof window !== "undefined"
                ? localStorage.getItem("vocaship_active_class_id")
                : null;
            if (saved && mapped.some((c) => c.id === saved)) return saved;
            return mapped[0]?.id || "";
          });
        }
      }
    } catch (err) {
      console.warn("[Leaderboard] Sınıf listesi çekilemedi:", err);
    }
  }, [currentUserId]);

  // 2. Platform Geneli 30 Kişilik Lig Verisini Çek
  const fetchLeagueLeaderboard = useCallback(async () => {
    setLeagueLoading(true);
    try {
      const data = await getLeaderboard("weekly", currentUserId || undefined, activityFilter);
      setLeagueEntries(Array.isArray(data.entries) ? data.entries : []);
      setLeagueTier(normalizeTier(data.league_tier));
      setCohortNumber(Number(data.cohort_number || 1));
      setCohortCapacity(Number(data.cohort_capacity || 30));
      setUserScore({
        totalXp: Number(data.current_user_all_time_xp ?? 0),
        weeklyXp: Number(data.current_user_weekly_xp ?? 0),
        rank: Number(data.current_user_rank ?? 0),
      });
    } finally {
      setLeagueLoading(false);
    }
  }, [currentUserId, activityFilter]);

  // 3. Seçili Sınıfın İzole Podyumunu Çek
  const fetchSelectedClassLeaderboard = useCallback(async () => {
    if (!activeClassId) {
      setClassEntries([]);
      setIsSelectedClassTeacher(false);
      return;
    }
    setClassLoading(true);
    try {
      const data = await getClassLeaderboard(
        activeClassId,
        currentUserId || undefined,
        "weekly",
        activityFilter
      );
      setClassEntries(Array.isArray(data.entries) ? data.entries : []);
      setIsSelectedClassTeacher(Boolean(data.is_current_user_teacher));
      setUserScore((prev) => ({
        totalXp: Number(data.current_user_all_time_xp ?? prev.totalXp),
        weeklyXp: Number(data.current_user_weekly_xp ?? prev.weeklyXp),
        rank: Number(data.current_user_rank ?? prev.rank),
      }));
    } finally {
      setClassLoading(false);
    }
  }, [activeClassId, currentUserId, activityFilter]);

  useEffect(() => {
    void fetchUserClasses();
  }, [fetchUserClasses]);

  useEffect(() => {
    void fetchLeagueLeaderboard();
  }, [fetchLeagueLeaderboard, isOptedIn]);

  useEffect(() => {
    if (mainTab === "classroom" && activeClassId) {
      void fetchSelectedClassLeaderboard();
    }
  }, [mainTab, activeClassId, fetchSelectedClassLeaderboard, isOptedIn]);

  // Kullanıcı "Yarışmaya Katıl" butonuna bastığında
  const handleOptInNow = async () => {
    if (optingIn) return;
    setOptingIn(true);
    try {
      await setLeaderboardOptIn(true);
      try {
        confetti({ particleCount: 60, spread: 65, origin: { y: 0.55 } });
      } catch {}
      await fetchLeagueLeaderboard();
      if (activeClassId) {
        await fetchSelectedClassLeaderboard();
      }
    } finally {
      setOptingIn(false);
    }
  };

  const activeClass = classes.find((c) => c.id === activeClassId) || classes[0] || null;
  const resolvedIsTeacher =
    isSelectedClassTeacher ||
    activeClass?.user_role === "teacher" ||
    Boolean(
      currentUserId &&
        activeClass?.teacher_id &&
        activeClass.teacher_id.toLowerCase() === currentUserId.toLowerCase()
    );

  const currentUserData = {
    name: userProfile?.full_name || user?.fullName || userProfile?.username || "Öğrenci",
    avatar: userProfile?.avatar_url || persona?.image || "🌟",
    weeklyXp: userScore.weeklyXp,
    totalXp: userScore.totalXp,
    league: leagueTier,
    rank: userScore.rank,
  };

  const handleJoinClassSuccess = async () => {
    setIsJoinCodeModalOpen(false);
    await fetchUserClasses();
    setMainTab("classroom");
    try {
      confetti({ particleCount: 70, spread: 60, origin: { y: 0.6 } });
    } catch {}
  };

  const handleSwitchClass = (classId: string) => {
    setActiveClassId(classId);
    try {
      localStorage.setItem("vocaship_active_class_id", classId);
    } catch {}
  };

  return (
    <div className="bg-[#0B0F19] min-h-screen text-slate-100 selection:bg-indigo-500 selection:text-white pb-16">
      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 space-y-6">
        {/* GİZLİ MOD (OPT-IN) ÜST BİLGİ BANNER'I */}
        {!isOptedIn && (
          <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-900/95 border border-amber-500/35 shadow-lg shadow-amber-500/5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                <Lock className="w-4 h-4" />
              </div>
              <p className="text-xs sm:text-sm font-semibold text-slate-200 leading-snug">
                {t(
                  "lb_privacy_top_banner",
                  "🔒 Şu an gizli moddasın — ismin listelerde görünmüyor."
                )}
              </p>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-end shrink-0">
              <button
                type="button"
                disabled={optingIn}
                onClick={handleOptInNow}
                className="flex-1 sm:flex-initial px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 shadow-md shadow-amber-500/20 transition active:scale-95 disabled:opacity-60 cursor-pointer"
              >
                {optingIn ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trophy className="w-3.5 h-3.5" />
                )}
                <span>{t("lb_join_competition_btn", "🏆 Yarışmaya Katıl")}</span>
              </button>
            </div>
          </div>
        )}

        {/* ÜST BAŞLIK & GERİ DÖNÜŞ VE ÇİFT SAYAÇ ROZETLERİ */}
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pb-2">
          <div>
            <div className="flex items-center space-x-3 mb-2">
              <Link
                href="/"
                className="text-xs text-slate-400 hover:text-white flex items-center gap-1 transition"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{t("home", "Ana Sayfa")}</span>
              </Link>
              <span className="text-slate-600">•</span>
              <Link
                href="/games"
                className="text-xs text-amber-400 hover:text-amber-300 flex items-center gap-1 transition font-medium"
              >
                <Gamepad2 className="w-3.5 h-3.5" />
                <span>{t("game_arena", "Oyun Arenası")}</span>
              </Link>
              <span className="text-slate-600">•</span>
              <button
                type="button"
                onClick={() => {
                  setSettingsInitialTab("profile");
                  setIsSettingsModalOpen(true);
                }}
                className="text-xs text-slate-400 hover:text-white flex items-center gap-1 transition cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>{t("lb_privacy_settings", "Gizlilik Ayarı")}</span>
              </button>
            </div>

            <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight flex items-center gap-2.5">
              <Trophy className="w-7 h-7 text-amber-400 fill-amber-400/20" />
              <span>{t("lb_page_title", "Liderlik Tablosu & Lig Arenası")}</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              {t(
                "lb_page_sub",
                "30 kişilik haftalık lig kümesinde yüksel veya sınıf arkadaşlarınla canlı podyumda yarış."
              )}
            </p>
          </div>

          {/* ÇİFT SAYAÇ MİMARİSİ (DUAL-LEDGER HEADER BADGES) */}
          <div className="flex items-center gap-2.5 w-full md:w-auto justify-between md:justify-end">
            {/* Kalıcı XP (Ömür Boyu Korunur) */}
            <div className="px-4 py-2.5 rounded-2xl bg-indigo-950/60 border border-indigo-500/40 shadow-lg shadow-indigo-950/40 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center">
                <Zap className="w-4 h-4 text-indigo-400" />
              </div>
              <div className="text-left">
                <span className="text-[10px] font-bold text-indigo-300 uppercase tracking-wider block">
                  {t("lb_col_perm_total", "Kalıcı Toplam")}
                </span>
                <span className="text-sm sm:text-base font-black font-mono text-white">
                  ⚡ {currentUserData.totalXp.toLocaleString()} XP
                </span>
              </div>
            </div>

            {/* Haftalık XP (Yalnızca Haftalık Sıralama Ölçütü) */}
            <div className="px-4 py-2.5 rounded-2xl bg-amber-500/15 border border-amber-500/40 shadow-lg shadow-amber-500/10 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center">
                <Flame className="w-4 h-4 text-amber-400" />
              </div>
              <div className="text-left">
                <span className="text-[10px] font-bold text-amber-300 uppercase tracking-wider block">
                  {t("lb_col_this_week", "Bu Hafta")}
                </span>
                <span className="text-sm sm:text-base font-black font-mono text-amber-300">
                  🏆 {currentUserData.weeklyXp.toLocaleString()} XP
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* ======================================================================= */}
        {/* ANA KONTROL BARI: 2 BAĞIMSIZ KATMAN + AKTİVİTE MİKRO-FİLTRELERİ         */}
        {/* ======================================================================= */}
        <div className="p-2 sm:p-2.5 rounded-2xl bg-slate-900/90 border border-slate-800 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 shadow-xl backdrop-blur-md">
          {/* 1. İKİ BAĞIMSIZ KATMAN SEKMESİ (30 KİŞİLİK ARENA LİGİ vs İZOLE SINIF PODYUMU) */}
          <div className="flex items-center bg-slate-950/80 p-1 rounded-xl border border-slate-800">
            <button
              type="button"
              onClick={() => setMainTab("league")}
              className={`flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                mainTab === "league"
                  ? "bg-gradient-to-r from-amber-500 to-yellow-500 text-slate-950 shadow-md shadow-amber-500/20 font-black"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Globe2 className="w-3.5 h-3.5" />
              <span>{t("lb_tab_my_league", "🌍 Haftalık Ligim (30 Kişilik Küme)")}</span>
            </button>

            <button
              type="button"
              onClick={() => setMainTab("classroom")}
              className={`flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                mainTab === "classroom"
                  ? "bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-md shadow-indigo-600/25 font-black"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>{t("lb_tab_my_class", "👥 Sınıf İçi Sıralamam")}</span>
            </button>
          </div>

          {/* 2. AKTİVİTE / BECERİ MİKRO-FİLTRELERİ */}
          <div className="flex items-center gap-1.5 self-center sm:self-auto overflow-x-auto">
            <span className="text-[11px] font-bold text-slate-400 mr-1 hidden sm:inline">
              {t("lb_filter_lbl", "Filtre:")}
            </span>
            <button
              type="button"
              onClick={() => setActivityFilter("all")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                activityFilter === "all"
                  ? "bg-slate-700 text-white border border-slate-600 shadow"
                  : "bg-slate-950/60 text-slate-400 hover:text-slate-200 border border-slate-800"
              }`}
            >
              {t("lb_filter_all", "Tüm Aktiviteler")}
            </button>

            <button
              type="button"
              onClick={() => setActivityFilter("reading")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1 cursor-pointer ${
                activityFilter === "reading"
                  ? "bg-indigo-600 text-white border border-indigo-500 shadow-md shadow-indigo-600/20"
                  : "bg-slate-950/60 text-slate-400 hover:text-slate-200 border border-slate-800"
              }`}
            >
              <BookOpen className="w-3 h-3 text-indigo-300" />
              <span>{t("reading_room", "Okuma Odası")}</span>
            </button>

            <button
              type="button"
              onClick={() => setActivityFilter("games")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1 cursor-pointer ${
                activityFilter === "games"
                  ? "bg-amber-500 text-slate-950 border border-amber-400 shadow-md shadow-amber-500/20 font-black"
                  : "bg-slate-950/60 text-slate-400 hover:text-slate-200 border border-slate-800"
              }`}
            >
              <Gamepad2 className="w-3 h-3 text-amber-400" />
              <span>{t("game_arena", "Oyun Arenası")}</span>
            </button>
          </div>
        </div>

        {/* ======================================================================= */}
        {/* AKTİF KATMAN: 30 KİŞİLİK ARENA LİGİ VEYA İZOLE SINIF PODYUMU            */}
        {/* ======================================================================= */}
        {mainTab === "league" ? (
          <WeeklyLeagueBracket
            currentUser={currentUserData}
            entries={leagueEntries}
            cohortNumber={cohortNumber}
            cohortCapacity={cohortCapacity}
            loading={leagueLoading}
            isOptedIn={isOptedIn}
            onOptIn={handleOptInNow}
            optingIn={optingIn}
            activityFilter={activityFilter}
          />
        ) : (
          <ClassroomLeaderboard
            classInfo={activeClass}
            entries={classEntries}
            loading={classLoading}
            isCurrentUserTeacher={resolvedIsTeacher}
            isOptedIn={isOptedIn}
            onOptIn={handleOptInNow}
            optingIn={optingIn}
            onOpenJoinCode={() => setIsJoinCodeModalOpen(true)}
            onSwitchClass={handleSwitchClass}
            availableClasses={classes}
          />
        )}
      </main>

      {/* Sınıf Katılım Modalı (JoinCodeModal) */}
      <JoinCodeModal
        isOpen={isJoinCodeModalOpen}
        onClose={() => setIsJoinCodeModalOpen(false)}
        onSuccess={handleJoinClassSuccess}
      />
    </div>
  );
}
