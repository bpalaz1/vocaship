"use client";

import React from "react";
import {
  Trophy,
  Crown,
  Users,
  KeyRound,
  Sparkles,
  Zap,
  School,
  Flame,
  Loader2,
  GraduationCap,
  Lock,
} from "lucide-react";
import { useLanguage } from "../../context/LanguageContext";
import {
  LeaderboardEntry,
  filterRealLeaderboardEntries,
} from "../../actions/getLeaderboard";

export interface ClassroomInfo {
  id: string;
  name: string;
  code: string;
  teacher_id?: string | null;
  user_role?: "teacher" | "student" | string;
  studentCount?: number;
}

export interface ClassroomLeaderboardProps {
  classInfo?: ClassroomInfo | null;
  entries: LeaderboardEntry[];
  loading?: boolean;
  isCurrentUserTeacher?: boolean;
  isOptedIn?: boolean;
  onOptIn?: () => void;
  optingIn?: boolean;
  onOpenJoinCode?: () => void;
  onSwitchClass?: (classId: string) => void;
  availableClasses?: ClassroomInfo[];
}

function renderAvatar(avatar: string, name: string) {
  if (
    avatar &&
    (avatar.startsWith("/") || avatar.startsWith("data:") || avatar.startsWith("http"))
  ) {
    return (
      <img
        src={avatar}
        alt={name}
        className="w-full h-full object-cover"
      />
    );
  }
  return <span>{avatar || "🌟"}</span>;
}

export default function ClassroomLeaderboard({
  classInfo,
  entries,
  loading = false,
  isCurrentUserTeacher = false,
  isOptedIn = false,
  onOptIn,
  optingIn = false,
  onOpenJoinCode,
  onSwitchClass,
  availableClasses = [],
}: ClassroomLeaderboardProps) {
  const { t } = useLanguage();

  const realParticipants = filterRealLeaderboardEntries(entries);
  const top1 = realParticipants[0];
  const top2 = realParticipants[1];
  const top3 = realParticipants[2];

  // =======================================================================
  // DURUM 1: KULLANICI HENÜZ HİÇBİR SINIFTA DEĞİL
  // =======================================================================
  if (!classInfo && availableClasses.length === 0) {
    return (
      <div className="w-full bg-slate-900/90 border border-slate-800 rounded-3xl p-6 sm:p-12 text-center backdrop-blur-md shadow-2xl space-y-6">
        <div className="w-20 h-20 mx-auto rounded-3xl bg-gradient-to-br from-indigo-500/20 via-purple-500/10 to-transparent border border-indigo-500/30 flex items-center justify-center shadow-lg shadow-indigo-500/10">
          <School className="w-10 h-10 text-indigo-400" />
        </div>

        <div className="max-w-md mx-auto space-y-2">
          <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight">
            {t("lb_cls_empty_title", "Henüz Bir Sınıfta Değilsin!")}
          </h2>
          <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
            {t(
              "lb_cls_empty_desc",
              "Öğretmeninin verdiği 6 haneli sınıf PIN kodunu girerek yalnızca sınıf arkadaşlarınla izole podyumda yarışabilirsin."
            )}
          </p>
        </div>

        <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
          <button
            type="button"
            onClick={onOpenJoinCode}
            className="w-full sm:w-auto px-6 py-3.5 rounded-2xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/30 transition active:scale-95 cursor-pointer"
          >
            <KeyRound className="w-4 h-4 text-amber-300" />
            <span>{t("lb_cls_enter_join", "🔑 Sınıf Kodu Gir & Katıl")}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-6 border-t border-slate-800/80 max-w-2xl mx-auto text-left">
          <div className="p-3.5 rounded-2xl bg-slate-950/60 border border-slate-800/80 space-y-1">
            <div className="flex items-center gap-1.5 text-amber-400 text-xs font-bold">
              <Trophy className="w-3.5 h-3.5" />
              <span>{t("lb_cls_feat1_t", "İzole Sınıf Podyumu")}</span>
            </div>
            <p className="text-[11px] text-slate-400">
              {t("lb_cls_feat1_d", "Yalnızca kendi sınıfındaki yarışmaya katılan öğrencilerle haftalık kupa mücadelesi ver.")}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-950/60 border border-slate-800/80 space-y-1">
            <div className="flex items-center gap-1.5 text-indigo-400 text-xs font-bold">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{t("lb_cls_feat2_t", "Gerçek Öğrenci Sıralaması")}</span>
            </div>
            <p className="text-[11px] text-slate-400">
              {t("lb_cls_feat2_d", "Sahte bot isimleri yok; yalnızca rızasıyla katılan gerçek sınıf arkadaşların sıralanır.")}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-950/60 border border-slate-800/80 space-y-1">
            <div className="flex items-center gap-1.5 text-emerald-400 text-xs font-bold">
              <Zap className="w-3.5 h-3.5" />
              <span>{t("lb_cls_feat3_t", "Çift Sayaç Puanı")}</span>
            </div>
            <p className="text-[11px] text-slate-400">
              {t("lb_cls_feat3_d", "Kalıcı XP ile seviye atla, haftalık puanla sınıf birinciliğini kap.")}
            </p>
          </div>
        </div>
      </div>
    );
  }

  // =======================================================================
  // DURUM 2: KULLANICININ ÜYE OLDUĞU SINIFLAR -> ROL ETİKETLİ SEÇİCİ & PODYUM
  // =======================================================================
  return (
    <div className="w-full space-y-5">
      {/* 0. ÇOKLU SINIF & ROL ETİKETLİ KOMPAKT SINIF SEÇİCİ */}
      {availableClasses.length > 0 && (
        <div className="p-3 sm:p-3.5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2.5 shadow-lg">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <School className="w-3.5 h-3.5 text-indigo-400" />
              <span>{t("lb_cls_selector_label", "Sınıf Seçici")}</span>
            </span>

            {onOpenJoinCode && (
              <button
                type="button"
                onClick={onOpenJoinCode}
                className="px-2.5 py-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white font-bold text-[11px] flex items-center gap-1.5 border border-slate-700 transition cursor-pointer"
              >
                <KeyRound className="w-3 h-3 text-amber-400" />
                <span>{t("lb_cls_join_new", "Yeni Sınıfa Katıl")}</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {availableClasses.map((cls) => {
              const isSelected = cls.id === classInfo?.id;
              const isClsTeacher = cls.user_role === "teacher";

              return (
                <button
                  key={cls.id}
                  type="button"
                  onClick={() => onSwitchClass?.(cls.id)}
                  className={`px-3 py-2 rounded-xl text-xs font-bold border transition flex items-center gap-2 cursor-pointer ${
                    isSelected
                      ? "bg-indigo-600/25 border-indigo-400 text-white shadow-md shadow-indigo-600/15"
                      : "bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-600 hover:text-white"
                  }`}
                >
                  <span className="truncate max-w-[180px] sm:max-w-[240px]">{cls.name}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${
                      isClsTeacher
                        ? "bg-sky-500/15 border-sky-400/40 text-sky-300"
                        : "bg-emerald-500/15 border-emerald-400/40 text-emerald-300"
                    }`}
                  >
                    {isClsTeacher
                      ? t("lb_role_teacher_badge", "👨‍🏫 Eğitmenim")
                      : t("lb_role_student_badge", "🎓 Öğrenciyim")}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* EĞİTMEN KURALI BİLGİ ŞERİDİ */}
      {classInfo && isCurrentUserTeacher && (
        <div className="px-4 py-3 rounded-2xl bg-sky-500/10 border border-sky-500/35 text-sky-200 flex items-center gap-2.5 text-xs sm:text-sm font-semibold shadow-md">
          <GraduationCap className="w-5 h-5 text-sky-400 shrink-0" />
          <span>
            {t(
              "lb_teacher_podium_banner",
              "👨‍🏫 Bu sınıfın eğitmenisin • Yarışmaya katılan öğrencilerin sıralaması"
            )}
          </span>
        </div>
      )}

      {/* 1. Seçili Sınıf Başlık ve Özet Çubuğu */}
      {classInfo && (
        <div className="p-4 sm:p-5 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-xl backdrop-blur-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500/20 to-purple-500/20 border border-indigo-500/30 flex items-center justify-center shrink-0">
              <School className="w-6 h-6 text-indigo-400" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-black text-white">
                  {classInfo.name}
                </h2>
                {classInfo.code && (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-indigo-500/10 text-indigo-300 border border-indigo-500/30">
                    PIN: {classInfo.code}
                  </span>
                )}
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-300 border border-slate-700 flex items-center gap-1">
                  <Users className="w-3 h-3 text-slate-400" />
                  <span>
                    {realParticipants.length} {t("lb_cls_opted_students", "Yarışan Öğrenci")}
                  </span>
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {t(
                  "lb_cls_reset_sub_real",
                  "Yalnızca bu sınıfa kayıtlı ve yarışmaya katılan gerçek öğrenciler • Haftalık XP sıralaması"
                )}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* YÜKLENİYOR DURUMU */}
      {loading ? (
        <div className="py-16 rounded-3xl bg-slate-900/80 border border-slate-800 flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-7 h-7 text-indigo-400 animate-spin" />
          <p className="text-xs text-slate-400 font-medium">
            {t("lb_loading", "Sıralama verileri yükleniyor...")}
          </p>
        </div>
      ) : realParticipants.length === 0 ? (
        /* BOŞ SINIF PODYUMU (0 GERÇEK ÖĞRENCİ — SAHTE BOT YOK) */
        <div className="py-12 px-6 rounded-3xl bg-slate-900/85 border border-slate-800 text-center space-y-4 shadow-xl">
          <div className="w-16 h-16 mx-auto rounded-3xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center">
            <Trophy className="w-8 h-8 text-indigo-400" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h3 className="text-base sm:text-lg font-black text-white">
              {isCurrentUserTeacher
                ? t("lb_cls_empty_teacher_t", "Bu Sınıfta Henüz Yarışmaya Katılan Öğrenci Yok")
                : t(
                    "lb_wlb_empty_title_exact",
                    "Henüz bu hafta yarışmaya katılan gerçek oyuncu yok — ilk katılan sen ol!"
                  )}
            </h3>
            <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
              {isCurrentUserTeacher
                ? t(
                    "lb_cls_empty_teacher_d",
                    "Öğrencilerin oyun sonundaki 'Yarışmaya Katıl' butonunu veya Ayarlar'daki 'Liderlik Tablosunda Görün' anahtarını açtıklarında burada gerçek puanlarıyla sıralanacaklar."
                  )
                : !isOptedIn
                ? t(
                    "lb_cls_empty_student_hidden_d",
                    "Şu an gizli moddasın. Yarışmaya katılarak sınıf podyumundaki ilk sırayı gerçek puanınla alabilirsin!"
                  )
                : t(
                    "lb_cls_empty_student_d",
                    "Sınıf arkadaşların yarışmaya katıldığında burada haftalık XP puanlarıyla sıralanacaklar."
                  )}
            </p>
          </div>
          {!isCurrentUserTeacher && !isOptedIn && onOptIn && (
            <button
              type="button"
              disabled={optingIn}
              onClick={onOptIn}
              className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-slate-950 font-black text-xs sm:text-sm inline-flex items-center gap-2 shadow-lg shadow-amber-500/20 transition active:scale-95 disabled:opacity-60 cursor-pointer"
            >
              {optingIn ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trophy className="w-4 h-4" />}
              <span>{t("lb_join_competition_btn", "🏆 Yarışmaya Katıl")}</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {/* 2. PODYUM SAHNESİ: GERÇEK ÖĞRENCİLER (BOŞ BASAMAKLAR SAHTE İSİMLE DOLDURULMAZ, BEKLEMEDE GÖRÜNÜR) */}
          <div className="grid grid-cols-3 gap-2 sm:gap-4 items-end pt-4 pb-2 px-1 max-w-xl mx-auto">
            {/* 2. SIRA (GÜMÜŞ veya BEKLEMEDE) */}
            {top2 ? (
              <div className="flex flex-col items-center">
                <div className="relative mb-2">
                  <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-br from-slate-700 to-slate-900 border-2 border-slate-400/60 flex items-center justify-center text-2xl sm:text-3xl shadow-lg shadow-slate-500/10 overflow-hidden">
                    {renderAvatar(top2.avatar, top2.name)}
                  </div>
                  <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-6 h-6 rounded-full bg-slate-400 text-slate-950 font-black text-xs flex items-center justify-center shadow-md">
                    2
                  </div>
                </div>
                <span className="text-xs font-bold text-white text-center truncate max-w-[110px] sm:max-w-[130px]">
                  {top2.name}
                  {top2.is_current_user ? ` (${t("lb_you", "Sen")})` : ""}
                </span>
                <span className="text-[10px] font-mono text-slate-400">
                  {(top2.weekly_xp ?? top2.total_xp).toLocaleString()} XP
                </span>
                <div className="w-full h-20 sm:h-24 mt-2 rounded-t-2xl bg-gradient-to-t from-slate-900 to-slate-800/80 border-t-2 border-x border-slate-400/40 flex flex-col items-center justify-center">
                  <span className="text-lg sm:text-xl">🥈</span>
                  <span className="text-[10px] font-bold text-slate-300">
                    {t("lb_cls_2nd_silver", "2. Gümüş")}
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center opacity-60">
                <div className="w-14 h-14 sm:w-16 sm:h-16 mb-2 rounded-2xl bg-slate-900/70 border-2 border-dashed border-slate-700 flex items-center justify-center text-slate-600 text-lg font-mono">
                  —
                </div>
                <span className="text-[11px] font-semibold text-slate-500">
                  {t("lb_podium_waiting", "Bekleniyor")}
                </span>
                <div className="w-full h-20 sm:h-24 mt-2 rounded-t-2xl bg-slate-900/50 border-t-2 border-x border-dashed border-slate-700/80 flex flex-col items-center justify-center">
                  <span className="text-base opacity-60">🥈</span>
                  <span className="text-[10px] font-bold text-slate-500">2.</span>
                </div>
              </div>
            )}

            {/* 1. SIRA (ALTIN ŞAMPİYON) */}
            {top1 && (
              <div className="flex flex-col items-center">
                <Crown className="w-6 h-6 sm:w-8 sm:h-8 text-amber-400 animate-bounce mb-1 drop-shadow-md" />
                <div className="relative mb-2">
                  <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-amber-500/30 to-yellow-600/30 border-2 border-amber-400 flex items-center justify-center text-3xl sm:text-4xl shadow-xl shadow-amber-500/20 ring-4 ring-amber-400/20 overflow-hidden">
                    {renderAvatar(top1.avatar, top1.name)}
                  </div>
                  <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-6 h-6 rounded-full bg-gradient-to-r from-amber-400 to-yellow-500 text-slate-950 font-black text-xs flex items-center justify-center shadow-md">
                    1
                  </div>
                </div>
                <span className="text-xs sm:text-sm font-black text-white text-center truncate max-w-[120px] sm:max-w-[140px]">
                  {top1.name}
                  {top1.is_current_user ? ` (${t("lb_you", "Sen")})` : ""}
                </span>
                <span className="text-[11px] font-mono font-bold text-amber-400">
                  {(top1.weekly_xp ?? top1.total_xp).toLocaleString()} XP
                </span>
                <div className="w-full h-28 sm:h-32 mt-2 rounded-t-2xl bg-gradient-to-t from-amber-950/40 via-slate-900 to-slate-800 border-t-2 border-x border-amber-400/60 flex flex-col items-center justify-center relative overflow-hidden">
                  <div className="absolute inset-0 bg-gradient-to-b from-amber-500/10 to-transparent pointer-events-none" />
                  <span className="text-2xl sm:text-3xl">🥇</span>
                  <span className="text-[10px] font-black text-amber-300 tracking-wide">
                    {t("lb_cls_1st_champ", "1. Şampiyon")}
                  </span>
                </div>
              </div>
            )}

            {/* 3. SIRA (BRONZ veya BEKLEMEDE) */}
            {top3 ? (
              <div className="flex flex-col items-center">
                <div className="relative mb-2">
                  <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-br from-amber-900/40 to-slate-900 border-2 border-amber-600/60 flex items-center justify-center text-2xl sm:text-3xl shadow-lg shadow-amber-700/10 overflow-hidden">
                    {renderAvatar(top3.avatar, top3.name)}
                  </div>
                  <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-6 h-6 rounded-full bg-amber-600 text-white font-black text-xs flex items-center justify-center shadow-md">
                    3
                  </div>
                </div>
                <span className="text-xs font-bold text-white text-center truncate max-w-[110px] sm:max-w-[130px]">
                  {top3.name}
                  {top3.is_current_user ? ` (${t("lb_you", "Sen")})` : ""}
                </span>
                <span className="text-[10px] font-mono text-slate-400">
                  {(top3.weekly_xp ?? top3.total_xp).toLocaleString()} XP
                </span>
                <div className="w-full h-16 sm:h-20 mt-2 rounded-t-2xl bg-gradient-to-t from-slate-900 to-slate-800/80 border-t-2 border-x border-amber-600/40 flex flex-col items-center justify-center">
                  <span className="text-lg sm:text-xl">🥉</span>
                  <span className="text-[10px] font-bold text-amber-400">
                    {t("lb_cls_3rd_bronze", "3. Bronz")}
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center opacity-60">
                <div className="w-14 h-14 sm:w-16 sm:h-16 mb-2 rounded-2xl bg-slate-900/70 border-2 border-dashed border-slate-700 flex items-center justify-center text-slate-600 text-lg font-mono">
                  —
                </div>
                <span className="text-[11px] font-semibold text-slate-500">
                  {t("lb_podium_waiting", "Bekleniyor")}
                </span>
                <div className="w-full h-16 sm:h-20 mt-2 rounded-t-2xl bg-slate-900/50 border-t-2 border-x border-dashed border-slate-700/80 flex flex-col items-center justify-center">
                  <span className="text-base opacity-60">🥉</span>
                  <span className="text-[10px] font-bold text-slate-500">3.</span>
                </div>
              </div>
            )}
          </div>

          {/* 3. Sınıf Sıralama Tablosu */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden shadow-xl backdrop-blur-md">
            <div className="px-4 py-3 bg-slate-950/70 border-b border-slate-800 flex items-center justify-between text-xs font-bold text-slate-400">
              <div className="flex items-center gap-4">
                <span className="w-8 text-center">{t("lb_col_rank", "Sıra")}</span>
                <span>{t("lb_col_student", "Öğrenci")}</span>
              </div>
              <div className="flex items-center gap-6">
                <span className="hidden sm:inline">{t("lb_col_perm_total", "Kalıcı Toplam")}</span>
                <span>{t("lb_col_this_week", "Bu Hafta")}</span>
              </div>
            </div>

            <div className="divide-y divide-slate-800/60">
              {realParticipants.map((member) => {
                const isMe = member.is_current_user;
                const isPodium = member.rank <= 3;
                const weeklyXp = member.weekly_xp ?? member.total_xp;
                const permXp = member.all_time_xp ?? member.total_xp;

                return (
                  <div
                    key={member.user_id || member.rank}
                    className={`flex items-center justify-between px-4 py-3 transition-colors ${
                      isMe
                        ? "bg-amber-500/15 border-y-2 border-amber-500/50 shadow-inner shadow-amber-500/10"
                        : "hover:bg-slate-800/40"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 text-center flex items-center justify-center font-bold">
                        {member.rank === 1 ? (
                          <span className="text-base">🥇</span>
                        ) : member.rank === 2 ? (
                          <span className="text-base">🥈</span>
                        ) : member.rank === 3 ? (
                          <span className="text-base">🥉</span>
                        ) : (
                          <span className="text-xs font-mono text-slate-400">
                            #{member.rank}
                          </span>
                        )}
                      </div>

                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center text-xl shrink-0 overflow-hidden ${
                          isMe
                            ? "bg-amber-500/20 border-2 border-amber-400 shadow-md shadow-amber-500/20"
                            : "bg-slate-800 border border-slate-700"
                        }`}
                      >
                        {renderAvatar(member.avatar, member.name)}
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-xs sm:text-sm font-bold truncate ${
                              isMe ? "text-amber-300 font-black" : "text-white"
                            }`}
                          >
                            {member.name}
                          </span>
                          {isMe && (
                            <span className="px-1.5 py-0.5 rounded-md bg-amber-400 text-slate-950 font-black text-[9px] uppercase tracking-wider">
                              {t("lb_you", "Sen")}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-[10px] text-slate-400">
                          <span className="font-semibold text-slate-300">
                            Lv.{member.level}
                          </span>
                          <span>•</span>
                          <span className="flex items-center gap-0.5">
                            <Flame className="w-2.5 h-2.5 text-orange-400" />
                            <span>{t("lb_cls_in_class", "Sınıf İçi")}</span>
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-4 sm:gap-6 shrink-0">
                      <div className="hidden sm:flex flex-col items-end">
                        <span className="text-xs font-mono text-slate-400 flex items-center gap-1">
                          <Zap className="w-3 h-3 text-indigo-400" />
                          <span>{permXp.toLocaleString()} XP</span>
                        </span>
                        <span className="text-[9px] text-slate-500">
                          {t("lb_perm_lbl", "Kalıcı")}
                        </span>
                      </div>

                      <div className="flex flex-col items-end min-w-[75px]">
                        <span
                          className={`text-xs sm:text-sm font-mono font-black ${
                            isMe
                              ? "text-amber-300"
                              : isPodium
                              ? "text-white"
                              : "text-slate-300"
                          }`}
                        >
                          {weeklyXp.toLocaleString()} XP
                        </span>
                        <span className="text-[9px] font-semibold text-emerald-400">
                          {t("lb_col_this_week", "Bu Hafta")}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {!isCurrentUserTeacher && !isOptedIn && (
            <div className="px-4 py-3 rounded-2xl bg-slate-900/70 border border-slate-800 flex items-center justify-between gap-2 text-xs text-slate-400">
              <span className="flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span>
                  {t(
                    "lb_cls_hidden_footer",
                    "Gizli modda olduğun için bu sınıf podyumunda görünmüyorsun."
                  )}
                </span>
              </span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
