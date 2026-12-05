"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  Trophy,
  X,
  Flame,
  Crown,
  KeyRound,
  Users,
  ChevronDown,
  Globe,
  Lock,
  Loader2,
  GraduationCap,
} from "lucide-react";
import { useLanguage } from "../../context/LanguageContext";
import { useAuth } from "../../context/AuthContext";
import { useProfile } from "../../context/ProfileContext";
import { API_BASE } from "../../config";
import {
  getLeaderboard,
  getClassLeaderboard,
  LeaderboardEntry,
} from "../../actions/getLeaderboard";

export interface ClassLeaderboardModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenJoinCode?: () => void;
  userClassrooms?: Array<{ id: string; name: string; user_role?: string; teacher_id?: string | null }>;
  currentUserId?: string;
  userXP?: number;
}

export default function ClassLeaderboardModal({
  isOpen,
  onClose,
  onOpenJoinCode,
  userClassrooms,
  currentUserId: propUserId,
}: ClassLeaderboardModalProps) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const { userProfile, setLeaderboardOptIn } = useProfile();

  const resolvedUserId = String(propUserId || user?.id || userProfile?.id || "").trim();
  const isOptedIn = Boolean(userProfile?.leaderboard_opt_in);

  const [classes, setClasses] = useState<
    Array<{ id: string; name: string; user_role?: string; teacher_id?: string | null }>
  >(userClassrooms || []);
  const [selectedClassId, setSelectedClassId] = useState<string>("");
  const [activeTab, setActiveTab] = useState<"weekly" | "all_time">("weekly");
  const [isClassDropdownOpen, setIsClassDropdownOpen] = useState(false);

  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [isTeacherOfSelected, setIsTeacherOfSelected] = useState(false);
  const [myRank, setMyRank] = useState(0);
  const [myWeeklyXp, setMyWeeklyXp] = useState(0);
  const [myAllTimeXp, setMyAllTimeXp] = useState(0);
  const [optingIn, setOptingIn] = useState(false);

  // Kullanıcının gerçek sınıflarını çek
  useEffect(() => {
    if (!isOpen) return;
    if (userClassrooms && userClassrooms.length > 0) {
      setClasses(userClassrooms);
      setSelectedClassId((prev) => prev || userClassrooms[0].id);
      return;
    }
    if (!resolvedUserId) {
      setClasses([]);
      return;
    }

    const cleanBase = API_BASE.replace(/\/+$/, "");
    fetch(`${cleanBase}/api/v1/classroom/classes?user_id=${encodeURIComponent(resolvedUserId)}`, {
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : []))
      .then((list) => {
        if (Array.isArray(list)) {
          const mapped = list
            .filter((c: any) => c && c.id)
            .map((c: any) => ({
              id: String(c.id),
              name: String(c.name || "Sınıf"),
              user_role:
                c.user_role ||
                (String(c.teacher_id || "").toLowerCase() === resolvedUserId.toLowerCase()
                  ? "teacher"
                  : "student"),
              teacher_id: c.teacher_id || null,
            }));
          setClasses(mapped);
          if (mapped.length > 0) {
            setSelectedClassId((prev) =>
              prev && mapped.some((m) => m.id === prev) ? prev : mapped[0].id
            );
          }
        }
      })
      .catch(() => {});
  }, [isOpen, userClassrooms, resolvedUserId]);

  const hasClasses = classes.length > 0;
  const currentClass = classes.find((c) => c.id === selectedClassId) || classes[0];

  const loadLeaderboard = useCallback(async () => {
    if (!isOpen) return;
    setLoading(true);
    try {
      if (hasClasses && currentClass?.id) {
        const res = await getClassLeaderboard(
          currentClass.id,
          resolvedUserId || undefined,
          activeTab
        );
        setEntries(Array.isArray(res.entries) ? res.entries : []);
        setIsTeacherOfSelected(
          Boolean(res.is_current_user_teacher) || currentClass.user_role === "teacher"
        );
        setMyRank(Number(res.current_user_rank || 0));
        setMyWeeklyXp(Number(res.current_user_weekly_xp || 0));
        setMyAllTimeXp(Number(res.current_user_all_time_xp || 0));
      } else {
        const res = await getLeaderboard("weekly", resolvedUserId || undefined);
        setEntries((Array.isArray(res.entries) ? res.entries : []).slice(0, 5));
        setIsTeacherOfSelected(false);
        setMyRank(Number(res.current_user_rank || 0));
        setMyWeeklyXp(Number(res.current_user_weekly_xp || 0));
        setMyAllTimeXp(Number(res.current_user_all_time_xp || 0));
      }
    } finally {
      setLoading(false);
    }
  }, [isOpen, hasClasses, currentClass?.id, currentClass?.user_role, resolvedUserId, activeTab]);

  useEffect(() => {
    void loadLeaderboard();
  }, [loadLeaderboard, isOptedIn]);

  if (!isOpen) return null;

  const handleJoinCompetition = async () => {
    if (optingIn) return;
    setOptingIn(true);
    try {
      await setLeaderboardOptIn(true);
      await loadLeaderboard();
    } finally {
      setOptingIn(false);
    }
  };

  const getRankBadge = (rank: number) => {
    switch (rank) {
      case 1:
        return <span className="text-xl">🥇</span>;
      case 2:
        return <span className="text-xl">🥈</span>;
      case 3:
        return <span className="text-xl">🥉</span>;
      default:
        return (
          <span className="w-6 h-6 rounded-full bg-slate-800 text-slate-400 font-mono text-xs font-bold flex items-center justify-center">
            {rank}
          </span>
        );
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/80 backdrop-blur-md transition-opacity animate-in fade-in duration-200"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      />

      <div className="relative w-full max-w-lg rounded-3xl bg-slate-900 border border-slate-800 p-5 sm:p-7 shadow-2xl shadow-indigo-950/60 z-10 flex flex-col max-h-[90vh] overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Üst Başlık */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shadow-inner">
              <Trophy className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-white flex items-center gap-1.5">
                <span>{t("game_clb_title", "Sınıf Liderlik Tablosu")}</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                  {t("game_clb_live_badge", "Canlı Podyum")}
                </span>
              </h3>
              <p className="text-xs text-slate-400">
                {t("game_clb_sub", "Arkadaşlarınla haftalık XP rekabeti ve şeref kürsüsü")}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-400 hover:text-white transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal İçeriği */}
        <div className="overflow-y-auto space-y-4 pt-4 pb-2 flex-1 scrollbar-thin scrollbar-thumb-slate-800">
          {!isOptedIn && !isTeacherOfSelected && (
            <div className="p-3 rounded-2xl bg-slate-950/90 border border-amber-500/35 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                <span>{t("lb_privacy_top_banner", "🔒 Şu an gizli moddasın — ismin listelerde görünmüyor.")}</span>
              </div>
              <button
                type="button"
                disabled={optingIn}
                onClick={handleJoinCompetition}
                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 text-slate-950 font-black text-xs flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
              >
                {optingIn ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trophy className="w-3.5 h-3.5" />}
                <span>{t("lb_join_competition_btn", "🏆 Yarışmaya Katıl")}</span>
              </button>
            </div>
          )}

          {!hasClasses ? (
            <div className="space-y-5 animate-in fade-in duration-200">
              <div className="p-6 rounded-3xl bg-slate-950/80 border border-slate-800 text-center space-y-3 shadow-inner">
                <div className="w-14 h-14 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 flex items-center justify-center mx-auto shadow-inner">
                  <Users className="w-7 h-7" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-sm font-black text-white">
                    {t("game_clb_no_class_t", "Henüz bir sınıfa dahil değilsin!")}
                  </h4>
                  <p className="text-xs text-slate-400 max-w-xs mx-auto leading-relaxed">
                    {t(
                      "game_clb_no_class_d",
                      "Öğretmeninden aldığın 6 haneli sınıf kodu ile sınıfa katılabilir ve sınıf arkadaşlarınla puan yarışına başlayabilirsin."
                    )}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    if (onOpenJoinCode) onOpenJoinCode();
                  }}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs shadow-lg shadow-indigo-600/30 transition flex items-center justify-center gap-1.5 mx-auto active:scale-95 cursor-pointer"
                >
                  <KeyRound className="w-4 h-4 text-indigo-200" />
                  <span>{t("game_clb_enter_code", "🔑 Sınıf Kodu Gir")}</span>
                </button>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-400 px-1">
                  <span className="font-bold text-slate-300 flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-indigo-400" />
                    <span>{t("game_clb_global_top5", "🌍 Genel Haftalık Lig (Top 5)")}</span>
                  </span>
                  <span className="text-[10px] font-mono">{t("game_clb_7days", "Dinamik 7 Gün")}</span>
                </div>

                {loading ? (
                  <div className="py-8 flex justify-center">
                    <Loader2 className="w-5 h-5 animate-spin text-indigo-400" />
                  </div>
                ) : entries.length === 0 ? (
                  <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800 text-center text-xs text-slate-400">
                    {t("lb_wlb_empty_title", "Bu lig odasında henüz yarışmacı yok.")}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {entries.map((entry) => (
                      <div
                        key={entry.user_id || entry.rank}
                        className={`p-3 rounded-2xl border flex items-center justify-between gap-3 transition ${
                          entry.is_current_user
                            ? "bg-indigo-950/40 border-indigo-500/50 shadow-md ring-1 ring-indigo-500/30"
                            : "bg-slate-950/60 border-slate-800/80"
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {getRankBadge(entry.rank)}
                          <span className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center text-sm shadow-inner shrink-0 overflow-hidden">
                            {entry.avatar}
                          </span>
                          <div className="min-w-0">
                            <p
                              className={`text-xs font-bold truncate ${
                                entry.is_current_user ? "text-indigo-300" : "text-white"
                              }`}
                            >
                              {entry.name}
                            </p>
                            <span className="text-[10px] text-slate-500 font-mono">
                              Lv.{entry.level}
                            </span>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <span className="text-xs font-black font-mono text-amber-300 block">
                            {(entry.weekly_xp ?? entry.total_xp).toLocaleString()} XP
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4 animate-in fade-in duration-200">
              {/* Sınıf Seçici Dropdown (Rol Etiketli) */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsClassDropdownOpen(!isClassDropdownOpen)}
                  className="w-full p-3 rounded-2xl bg-slate-950/90 border border-slate-800 hover:border-slate-700 text-left transition flex items-center justify-between gap-2 cursor-pointer shadow-sm"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xs font-bold text-white truncate">
                      {currentClass?.name}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border bg-slate-900 border-slate-700 text-slate-300 shrink-0">
                      {currentClass?.user_role === "teacher" ? "👨‍🏫 Eğitmenim" : "🎓 Öğrenciyim"}
                    </span>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 transition-transform ${
                      isClassDropdownOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {isClassDropdownOpen && (
                  <div className="absolute top-full left-0 right-0 mt-1.5 p-1.5 rounded-2xl bg-slate-950 border border-slate-800 shadow-2xl z-30 space-y-1">
                    {classes.map((cls) => (
                      <button
                        key={cls.id}
                        type="button"
                        onClick={() => {
                          setSelectedClassId(cls.id);
                          setIsClassDropdownOpen(false);
                        }}
                        className={`w-full p-2.5 rounded-xl text-left text-xs font-semibold transition flex items-center justify-between cursor-pointer ${
                          cls.id === selectedClassId
                            ? "bg-indigo-600/20 text-indigo-300 border border-indigo-500/40"
                            : "text-slate-300 hover:bg-slate-900"
                        }`}
                      >
                        <span className="truncate">{cls.name}</span>
                        <span className="text-[10px] text-slate-400 shrink-0">
                          {cls.user_role === "teacher" ? "👨‍🏫 Eğitmenim" : "🎓 Öğrenciyim"}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {isTeacherOfSelected && (
                <div className="p-2.5 rounded-xl bg-sky-500/10 border border-sky-500/35 text-sky-200 text-xs font-semibold flex items-center gap-2">
                  <GraduationCap className="w-4 h-4 text-sky-400 shrink-0" />
                  <span>
                    {t(
                      "lb_teacher_podium_banner",
                      "👨‍🏫 Bu sınıfın eğitmenisin • Yarışmaya katılan öğrencilerin sıralaması"
                    )}
                  </span>
                </div>
              )}

              {/* Sekmeler */}
              <div className="flex items-center p-1 rounded-2xl bg-slate-950 border border-slate-800 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setActiveTab("weekly")}
                  className={`flex-1 py-2 px-3 rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer ${
                    activeTab === "weekly"
                      ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  <Flame className="w-3.5 h-3.5 text-amber-400 fill-current" />
                  <span>{t("game_clb_tab_weekly", "Bu Haftanın Yarışı")}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("all_time")}
                  className={`flex-1 py-2 px-3 rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer ${
                    activeTab === "all_time"
                      ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  <Crown className="w-3.5 h-3.5 text-yellow-400 fill-current" />
                  <span>{t("game_clb_tab_alltime", "Tüm Zamanlar")}</span>
                </button>
              </div>

              {/* Gerçek Öğrenci Listesi */}
              {loading ? (
                <div className="py-10 flex justify-center">
                  <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
                </div>
              ) : entries.length === 0 ? (
                <div className="p-6 rounded-2xl bg-slate-950/60 border border-slate-800 text-center text-xs text-slate-400">
                  {t("lb_cls_empty_teacher_t", "Bu sınıfta henüz yarışmaya katılan öğrenci yok.")}
                </div>
              ) : (
                <div className="space-y-2">
                  {entries.map((entry) => (
                    <div
                      key={entry.user_id || entry.rank}
                      className={`p-3 rounded-2xl border flex items-center justify-between gap-3 transition ${
                        entry.is_current_user
                          ? "bg-indigo-950/40 border-indigo-500/50 shadow-md ring-1 ring-indigo-500/30"
                          : "bg-slate-950/60 border-slate-800/80"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {getRankBadge(entry.rank)}
                        <span className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center text-sm shadow-inner shrink-0 overflow-hidden">
                          {entry.avatar}
                        </span>
                        <div className="min-w-0">
                          <p
                            className={`text-xs font-bold truncate ${
                              entry.is_current_user ? "text-indigo-300 font-extrabold" : "text-white"
                            }`}
                          >
                            {entry.name}
                          </p>
                          <span className="text-[10px] text-slate-500 font-mono">
                            Lv.{entry.level} {t("level", "Seviye")}
                          </span>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="text-xs font-black font-mono text-amber-300 block">
                          {entry.total_xp.toLocaleString()} XP
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Alt Özet Bar (Sadece öğrenci için) */}
        {hasClasses && !isTeacherOfSelected && (
          <div className="pt-3 mt-2 border-t border-slate-800 flex items-center justify-between px-3 bg-slate-950/80 p-3 rounded-2xl border shrink-0">
            <div>
              <span className="text-xs font-black text-white block">
                {t("lb_you", "Sen")}:{" "}
                {isOptedIn && myRank > 0 ? `#${myRank}` : t("lb_hidden_short", "Gizli Mod")}
              </span>
              <span className="text-[10px] text-slate-400 font-mono">
                {activeTab === "weekly"
                  ? `${t("game_clb_weekly_lbl", "Haftalık")}: ${myWeeklyXp.toLocaleString()} XP`
                  : `${t("game_clb_total_lbl", "Toplam")}: ${myAllTimeXp.toLocaleString()} XP`}
              </span>
            </div>
            <span className="px-2.5 py-1 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-black font-mono">
              {isOptedIn ? t("game_clb_podium_badge", "🏆 Yarışmada") : t("lb_hidden_short", "🔒 Gizli")}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
