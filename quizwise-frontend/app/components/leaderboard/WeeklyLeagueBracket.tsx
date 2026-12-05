"use client";

import React from "react";
import {
  Trophy,
  ArrowUp,
  ArrowDown,
  Zap,
  Loader2,
  Users,
  Lock,
} from "lucide-react";
import { useLanguage } from "../../context/LanguageContext";
import {
  LeaderboardEntry,
  filterRealLeaderboardEntries,
} from "../../actions/getLeaderboard";

export type LeagueTier = "Bronz" | "Gümüş" | "Altın" | "Elmas";

export interface WeeklyLeagueBracketProps {
  currentUser: {
    name: string;
    avatar: string;
    weeklyXp: number;
    totalXp: number;
    league?: LeagueTier;
    rank?: number;
  };
  entries: LeaderboardEntry[];
  cohortNumber?: number;
  cohortCapacity?: number;
  loading?: boolean;
  isOptedIn?: boolean;
  onOptIn?: () => void;
  optingIn?: boolean;
  activityFilter?: "all" | "reading" | "games";
}

function normalizeLeagueTier(tier?: string): LeagueTier {
  if (tier === "Elmas" || tier === "Altın" || tier === "Gümüş" || tier === "Bronz") {
    return tier;
  }
  return "Bronz";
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

export default function WeeklyLeagueBracket({
  currentUser,
  entries,
  cohortNumber = 1,
  cohortCapacity = 30,
  loading = false,
  isOptedIn = false,
  onOptIn,
  optingIn = false,
}: WeeklyLeagueBracketProps) {
  const { t } = useLanguage();
  const currentLeague: LeagueTier = normalizeLeagueTier(currentUser.league);

  const realParticipants = filterRealLeaderboardEntries(entries);
  const top1 = realParticipants[0];
  const top2 = realParticipants[1];
  const top3 = realParticipants[2];

  const leagueBadges: Record<
    LeagueTier,
    { title: string; icon: string; color: string; border: string; bg: string }
  > = {
    Bronz: {
      title: t("lb_tier_bronz", "🥉 Bronz Ligi"),
      icon: "🥉",
      color: "text-amber-500",
      border: "border-amber-700/40",
      bg: "bg-amber-950/25",
    },
    Gümüş: {
      title: t("lb_tier_gumus", "🥈 Gümüş Ligi"),
      icon: "🥈",
      color: "text-slate-200",
      border: "border-slate-500/40",
      bg: "bg-slate-800/40",
    },
    Altın: {
      title: t("lb_tier_altin", "🥇 Altın Ligi"),
      icon: "🥇",
      color: "text-amber-300",
      border: "border-amber-500/50",
      bg: "bg-amber-500/15",
    },
    Elmas: {
      title: t("lb_tier_elmas", "💎 Elmas Ligi"),
      icon: "💎",
      color: "text-cyan-300",
      border: "border-cyan-500/50",
      bg: "bg-cyan-950/35",
    },
  };

  const badgeMeta = leagueBadges[currentLeague];

  return (
    <div className="space-y-6">
      {/* 1. KÜME BİLGİ KARTI: LİG ADI, 30 KİŞİLİK ODA VE ÇİFT SAYAÇ BİLGİSİ */}
      <div className="p-4 sm:p-5 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div
            className={`w-12 h-12 rounded-2xl ${badgeMeta.bg} border ${badgeMeta.border} flex items-center justify-center text-2xl shadow-inner shrink-0`}
          >
            {badgeMeta.icon}
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`text-base font-black ${badgeMeta.color}`}>
                {badgeMeta.title}
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-950 border border-slate-800 text-slate-300 font-bold">
                {realParticipants.length}/{cohortCapacity} {t("lb_wlb_real_players", "Gerçek Yarışmacı")} • #{cohortNumber}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {t(
                "lb_wlb_reset_desc_real",
                "Platform geneli 30 kişilik gerçek oyuncu odası • Haftalık sıralama yalnızca bu haftaki XP üzerinden hesaplanır."
              )}
            </p>
          </div>
        </div>

        {/* Çift Sayaç Puan Özeti */}
        <div className="flex items-center gap-2 w-full md:w-auto justify-between md:justify-end">
          <div className="px-3.5 py-2 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-center">
            <span className="text-[10px] font-bold text-amber-400 uppercase font-mono block">
              🏆 {t("lb_col_this_week", "Bu Hafta")}
            </span>
            <span className="text-sm font-black font-mono text-amber-300">
              {currentUser.weeklyXp.toLocaleString()} XP
            </span>
          </div>

          <div className="px-3.5 py-2 rounded-2xl bg-indigo-950/60 border border-indigo-500/30 text-center">
            <span className="text-[10px] font-bold text-indigo-400 uppercase font-mono block">
              ⚡ {t("lb_col_perm_total", "Kalıcı Toplam")}
            </span>
            <span className="text-sm font-black font-mono text-indigo-300">
              {currentUser.totalXp.toLocaleString()} XP
            </span>
          </div>
        </div>
      </div>

      {/* YÜKLENİYOR DURUMU */}
      {loading ? (
        <div className="py-16 rounded-3xl bg-slate-900/80 border border-slate-800 flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-7 h-7 text-amber-400 animate-spin" />
          <p className="text-xs text-slate-400 font-medium">
            {t("lb_loading", "Sıralama verileri yükleniyor...")}
          </p>
        </div>
      ) : realParticipants.length === 0 ? (
        /* BOŞ DURUM: 0 GERÇEK YARIŞMACI — PODYUM YERİNE TEMİZ ÇAĞRI */
        <div className="py-12 px-6 rounded-3xl bg-slate-900/85 border border-slate-800 text-center space-y-4 shadow-xl">
          <div className="w-16 h-16 mx-auto rounded-3xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center">
            <Users className="w-8 h-8 text-amber-400" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h3 className="text-base sm:text-lg font-black text-white">
              {t(
                "lb_wlb_empty_title_exact",
                "Henüz bu hafta yarışmaya katılan gerçek oyuncu yok — ilk katılan sen ol!"
              )}
            </h3>
            <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
              {t(
                "lb_wlb_empty_desc",
                "Podyum yalnızca yarışmaya kendi rızasıyla katılan gerçek kullanıcıları gösterir. Sahte bot veya simülasyon oyuncusu yer almaz."
              )}
            </p>
          </div>
          {!isOptedIn && onOptIn && (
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
          {/* 2. PODYUM VİTRİNİ: GERÇEK YARIŞMACILAR (BOŞ BASAMAKLAR SAHTE İSİMLE DOLDURULMAZ, BEKLEMEDE GÖRÜNÜR) */}
          <div className="grid grid-cols-3 gap-2.5 sm:gap-4 items-end pt-4 pb-2 max-w-xl mx-auto">
            {/* 2. SIRA (GÜMÜŞ veya BEKLEMEDE) */}
            {top2 ? (
              <div className="flex flex-col items-center space-y-2">
                <div className="relative">
                  <div
                    className={`w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-slate-800 border-2 border-slate-400 flex items-center justify-center text-3xl shadow-lg overflow-hidden ${
                      top2.is_current_user ? "ring-2 ring-indigo-400" : ""
                    }`}
                  >
                    {renderAvatar(top2.avatar, top2.name)}
                  </div>
                  <span className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-slate-300 text-slate-900 font-black text-xs flex items-center justify-center shadow">
                    2
                  </span>
                </div>
                <div className="text-center w-full">
                  <h4 className="text-xs font-bold text-white truncate px-1">
                    {top2.name}
                    {top2.is_current_user ? ` (${t("lb_you", "Sen")})` : ""}
                  </h4>
                  <span className="text-[11px] font-mono font-bold text-slate-300">
                    {(top2.weekly_xp ?? top2.total_xp).toLocaleString()} XP
                  </span>
                </div>
                <div className="w-full h-16 sm:h-20 rounded-t-2xl bg-gradient-to-t from-slate-800 to-slate-700/80 border-t-2 border-slate-400 flex items-center justify-center font-black text-slate-300 text-sm">
                  🥈 2.
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center space-y-2 opacity-60">
                <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-slate-900/70 border-2 border-dashed border-slate-700 flex items-center justify-center text-slate-600 text-lg font-mono">
                  —
                </div>
                <div className="text-center w-full">
                  <span className="text-[11px] font-semibold text-slate-500 block">
                    {t("lb_podium_waiting", "Bekleniyor")}
                  </span>
                </div>
                <div className="w-full h-16 sm:h-20 rounded-t-2xl bg-slate-900/50 border-t-2 border-x border-dashed border-slate-700/80 flex items-center justify-center font-bold text-slate-500 text-xs">
                  🥈 2.
                </div>
              </div>
            )}

            {/* 1. SIRA (ALTIN ŞAMPİYON) */}
            {top1 && (
              <div className="flex flex-col items-center space-y-2">
                <div className="relative">
                  <div
                    className={`w-16 h-16 sm:w-20 sm:h-20 rounded-3xl bg-amber-500/20 border-2 border-amber-400 flex items-center justify-center text-4xl shadow-xl shadow-amber-500/20 overflow-hidden ${
                      top1.is_current_user ? "ring-4 ring-amber-400" : ""
                    }`}
                  >
                    {renderAvatar(top1.avatar, top1.name)}
                  </div>
                  <span className="absolute -top-2.5 -right-2 w-7 h-7 rounded-full bg-amber-400 text-slate-950 font-black text-xs flex items-center justify-center shadow-lg">
                    👑
                  </span>
                </div>
                <div className="text-center w-full">
                  <h4 className="text-xs sm:text-sm font-black text-amber-300 truncate px-1">
                    {top1.name}
                    {top1.is_current_user ? ` (${t("lb_you", "Sen")})` : ""}
                  </h4>
                  <span className="text-xs font-mono font-black text-amber-200">
                    {(top1.weekly_xp ?? top1.total_xp).toLocaleString()} XP
                  </span>
                </div>
                <div className="w-full h-24 sm:h-28 rounded-t-3xl bg-gradient-to-t from-amber-600 via-amber-500 to-yellow-500 border-t-2 border-amber-300 text-slate-950 font-black text-base flex items-center justify-center shadow-lg shadow-amber-500/20">
                  🥇 1.
                </div>
              </div>
            )}

            {/* 3. SIRA (BRONZ veya BEKLEMEDE) */}
            {top3 ? (
              <div className="flex flex-col items-center space-y-2">
                <div className="relative">
                  <div
                    className={`w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-slate-800 border-2 border-amber-700/60 flex items-center justify-center text-3xl shadow-lg overflow-hidden ${
                      top3.is_current_user ? "ring-2 ring-indigo-400" : ""
                    }`}
                  >
                    {renderAvatar(top3.avatar, top3.name)}
                  </div>
                  <span className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-amber-700 text-white font-black text-xs flex items-center justify-center shadow">
                    3
                  </span>
                </div>
                <div className="text-center w-full">
                  <h4 className="text-xs font-bold text-white truncate px-1">
                    {top3.name}
                    {top3.is_current_user ? ` (${t("lb_you", "Sen")})` : ""}
                  </h4>
                  <span className="text-[11px] font-mono font-bold text-amber-400">
                    {(top3.weekly_xp ?? top3.total_xp).toLocaleString()} XP
                  </span>
                </div>
                <div className="w-full h-12 sm:h-14 rounded-t-2xl bg-gradient-to-t from-slate-800 to-amber-950/60 border-t-2 border-amber-700/60 flex items-center justify-center font-black text-amber-500 text-sm">
                  🥉 3.
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center space-y-2 opacity-60">
                <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-slate-900/70 border-2 border-dashed border-slate-700 flex items-center justify-center text-slate-600 text-lg font-mono">
                  —
                </div>
                <div className="text-center w-full">
                  <span className="text-[11px] font-semibold text-slate-500 block">
                    {t("lb_podium_waiting", "Bekleniyor")}
                  </span>
                </div>
                <div className="w-full h-12 sm:h-14 rounded-t-2xl bg-slate-900/50 border-t-2 border-x border-dashed border-slate-700/80 flex items-center justify-center font-bold text-slate-500 text-xs">
                  🥉 3.
                </div>
              </div>
            )}
          </div>

          {/* 3. GERÇEK 30 KİŞİLİK SIRALAMA TABLOSU */}
          <div className="rounded-3xl bg-slate-900/90 border border-slate-800 overflow-hidden shadow-xl">
            <div className="p-3.5 bg-slate-950/80 border-b border-slate-800 flex items-center justify-between text-xs font-mono font-bold text-slate-400">
              <span>{t("lb_wlb_hdr_user", "SIRA & KULLANICI")}</span>
              <div className="flex items-center gap-6">
                <span className="hidden sm:inline">{t("lb_col_perm_total", "KALICI TOPLAM")}</span>
                <span>{t("lb_wlb_hdr_score", "HAFTALIK PUAN")}</span>
              </div>
            </div>

            <div className="divide-y divide-slate-800/60">
              {realParticipants.map((member) => {
                const isPromotion = realParticipants.length > 5 && member.rank <= 5;
                const isDemotion = realParticipants.length >= 26 && member.rank >= 26;
                const weeklyScore = member.weekly_xp ?? member.total_xp;
                const permScore = member.all_time_xp ?? member.total_xp;

                return (
                  <React.Fragment key={member.user_id || member.rank}>
                    {/* Yükselme Hattı Ayracı (Yalnızca 5'ten fazla gerçek oyuncu varsa) */}
                    {realParticipants.length > 5 && member.rank === 6 && (
                      <div className="px-4 py-2 bg-emerald-500/10 border-y border-emerald-500/30 flex items-center justify-between text-[11px] font-bold text-emerald-400">
                        <span className="flex items-center gap-1.5">
                          <ArrowUp className="w-3.5 h-3.5" />
                          <span>{t("lb_wlb_promo_line", "⬆️ İlk 5 Kişi Bir Üst Lige Terfi Eder (Yükselme Hattı)")}</span>
                        </span>
                        <span className="font-mono text-[10px]">{t("lb_wlb_promo_zone", "Terfi Bölgesi")}</span>
                      </div>
                    )}

                    {/* Düşme Hattı Ayracı (Yalnızca 25'ten fazla gerçek oyuncu varsa) */}
                    {realParticipants.length >= 26 && member.rank === 26 && (
                      <div className="px-4 py-2 bg-rose-500/10 border-y border-rose-500/30 flex items-center justify-between text-[11px] font-bold text-rose-400">
                        <span className="flex items-center gap-1.5">
                          <ArrowDown className="w-3.5 h-3.5" />
                          <span>{t("lb_wlb_demo_line", "⬇️ Son 5 Kişi Bir Alt Lige Düşer (Düşme Hattı)")}</span>
                        </span>
                        <span className="font-mono text-[10px]">{t("lb_wlb_demo_risk", "Düşme Riski")}</span>
                      </div>
                    )}

                    {/* Satır */}
                    <div
                      className={`px-4 py-3 flex items-center justify-between transition-all ${
                        member.is_current_user
                          ? "bg-indigo-950/70 border-y-2 border-indigo-500 ring-1 ring-indigo-400/50"
                          : isPromotion
                          ? "hover:bg-emerald-950/20"
                          : isDemotion
                          ? "hover:bg-rose-950/20"
                          : "hover:bg-slate-800/40"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-7 text-center font-mono font-bold text-xs shrink-0">
                          {member.rank === 1 ? (
                            <span className="text-amber-400 text-sm">🥇</span>
                          ) : member.rank === 2 ? (
                            <span className="text-slate-300 text-sm">🥈</span>
                          ) : member.rank === 3 ? (
                            <span className="text-amber-600 text-sm">🥉</span>
                          ) : (
                            <span
                              className={
                                isPromotion
                                  ? "text-emerald-400"
                                  : isDemotion
                                  ? "text-rose-400"
                                  : "text-slate-400"
                              }
                            >
                              #{member.rank}
                            </span>
                          )}
                        </div>

                        <div className="w-9 h-9 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-center text-xl shrink-0 overflow-hidden">
                          {renderAvatar(member.avatar, member.name)}
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-xs sm:text-sm font-bold truncate ${
                                member.is_current_user
                                  ? "text-indigo-300 font-black"
                                  : "text-white"
                              }`}
                            >
                              {member.name}
                            </span>
                            {member.is_current_user && (
                              <span className="px-1.5 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 text-[9px] font-mono font-bold uppercase">
                                {t("lb_you", "Sen")}
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] text-slate-500 font-mono">
                            Lv.{member.level} • {member.title} {member.badge}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-5 shrink-0">
                        <div className="hidden sm:flex flex-col items-end">
                          <span className="text-xs font-mono text-slate-400 flex items-center gap-1">
                            <Zap className="w-3 h-3 text-indigo-400" />
                            <span>{permScore.toLocaleString()} XP</span>
                          </span>
                          <span className="text-[9px] text-slate-500">
                            {t("lb_perm_lbl", "Kalıcı")}
                          </span>
                        </div>

                        <div className="text-right min-w-[78px]">
                          <span className="text-xs sm:text-sm font-black font-mono text-white block">
                            {weeklyScore.toLocaleString()} XP
                          </span>
                          <span
                            className={`text-[9px] font-mono font-bold ${
                              isPromotion
                                ? "text-emerald-400"
                                : isDemotion
                                ? "text-rose-400"
                                : "text-slate-500"
                            }`}
                          >
                            {isPromotion
                              ? t("lb_wlb_promo_zone", "Terfi Bölgesi")
                              : isDemotion
                              ? t("lb_wlb_demo_risk", "Düşme Riski")
                              : t("lb_col_this_week", "Bu Hafta")}
                          </span>
                        </div>
                      </div>
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
          </div>

          {!isOptedIn && (
            <div className="px-4 py-3 rounded-2xl bg-slate-900/70 border border-slate-800 flex items-center justify-between gap-2 text-xs text-slate-400">
              <span className="flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span>
                  {t(
                    "lb_wlb_hidden_footer",
                    "Gizli modda olduğun için yalnızca yarışmaya katılan oyuncuları görüntülüyorsun."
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
