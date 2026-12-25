"use client";

import React, { useEffect, useState } from "react";
import confetti from "canvas-confetti";
import {
  Sparkles,
  Zap,
  Coins,
  Key,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Trophy,
  Gift,
} from "lucide-react";
import {
  awardGameRewards,
  AwardGameRewardsResult,
  getStoredClaimedReward,
} from "../../actions/awardGameRewards";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { useProfile } from "../../context/ProfileContext";

export interface EndOfMatchChestModalProps {
  isOpen: boolean;
  sessionId: string;
  gameTitle: string;
  rank: number;
  score: number;
  correctCount: number;
  totalQuestions: number;
  userId?: string;
  onContinueToPodium: () => void;
}

export default function EndOfMatchChestModal({
  isOpen,
  sessionId,
  gameTitle,
  rank,
  score,
  correctCount,
  totalQuestions,
  userId,
  onContinueToPodium,
}: EndOfMatchChestModalProps) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const { userProfile } = useProfile();

  const resolvedUserId =
    (userId && userId !== "current_user" ? userId : "") ||
    user?.id ||
    userProfile?.id ||
    "current_user";
  const cleanSessionId = String(sessionId || "LIVE-SESSION").trim().toUpperCase();

  const [opening, setOpening] = useState(false);
  const [opened, setOpened] = useState(false);
  const [claimResult, setClaimResult] = useState<AwardGameRewardsResult | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const stored = getStoredClaimedReward(cleanSessionId, resolvedUserId);
    if (stored) {
      setClaimResult(stored);
      setOpened(true);
    } else {
      setClaimResult(null);
      setOpened(false);
    }
  }, [isOpen, cleanSessionId, resolvedUserId]);

  if (!isOpen) return null;

  const handleOpenChest = async () => {
    if (opening || opened) return;
    const preCheck = getStoredClaimedReward(cleanSessionId, resolvedUserId);
    if (preCheck) {
      setClaimResult(preCheck);
      setOpened(true);
      return;
    }

    setOpening(true);
    try {
      const result = await awardGameRewards({
        sessionId: cleanSessionId,
        rank: Math.max(1, rank),
        userId: resolvedUserId,
        gameMode: gameTitle,
      });
      setClaimResult(result);
      setOpened(true);

      if (!result.alreadyClaimed) {
        try {
          confetti({
            particleCount: 110,
            spread: 85,
            origin: { y: 0.55 },
          });
        } catch {}
      }
    } catch (err) {
      console.error("[EndOfMatchChest] Ödül açma hatası:", err);
      setOpened(true);
    } finally {
      setOpening(false);
    }
  };

  const displayXp =
    claimResult?.awardedXP ?? (rank === 1 ? 100 : rank === 2 ? 70 : rank === 3 ? 50 : 20);
  const displayGold =
    claimResult?.awardedGold ?? (rank === 1 ? 50 : rank === 2 ? 35 : rank === 3 ? 25 : 10);

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto">
      <div
        data-theme-preserve="dark"
        className="w-full max-w-lg rounded-3xl bg-slate-900 border border-amber-500/40 p-6 sm:p-7 shadow-2xl shadow-amber-950/50 text-center space-y-5 relative overflow-hidden"
      >
        <div className="absolute -top-20 -right-20 w-56 h-56 bg-amber-500/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-20 -left-20 w-56 h-56 bg-indigo-500/15 rounded-full blur-3xl pointer-events-none" />

        {/* Başlık */}
        <div className="space-y-1 relative z-10">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[11px] font-black uppercase tracking-wider">
            <Gift className="w-3.5 h-3.5" />
            <span>{t("eom_chest_badge", "Maç Tamamlandı")}</span>
          </span>
          <h2 className="text-xl sm:text-2xl font-black text-white">
            {opened
              ? `🎉 ${t("eom_chest_unlocked_title", "Maç Sonu Ödülün Açıldı!")}`
              : `🎁 ${t("eom_chest_open_title", "Maç Sonu Sandığını Aç!")}`}
          </h2>
          <p className="text-xs text-slate-400">
            {gameTitle} • {correctCount} / {totalQuestions}{" "}
            {t("eom_chest_correct_lbl", "doğru")} •{" "}
            <strong className="text-amber-300 font-mono">{score.toLocaleString()} {t("game_pts_short", "puan")}</strong>
          </p>
        </div>

        {/* Sandık Alanı */}
        {!opened ? (
          <div className="py-4 space-y-4 relative z-10">
            <button
              type="button"
              disabled={opening}
              onClick={handleOpenChest}
              className="group mx-auto w-36 h-36 rounded-3xl bg-gradient-to-br from-amber-500/25 via-yellow-500/20 to-orange-600/25 border-2 border-amber-400/70 hover:border-amber-300 hover:scale-105 active:scale-95 transition-all flex flex-col items-center justify-center gap-2 shadow-2xl shadow-amber-500/20 cursor-pointer disabled:opacity-60"
            >
              {opening ? (
                <Loader2 className="w-10 h-10 text-amber-300 animate-spin" />
              ) : (
                <span className="text-6xl group-hover:animate-bounce select-none">🧰</span>
              )}
              <span className="text-[11px] font-black text-amber-200 uppercase tracking-wider">
                {opening
                  ? t("eom_chest_opening", "Açılıyor...")
                  : t("eom_chest_tap_open", "Dokun & Aç")}
              </span>
            </button>

            <button
              type="button"
              disabled={opening}
              onClick={handleOpenChest}
              className="w-full py-3.5 px-5 rounded-2xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-slate-950 font-black text-sm flex items-center justify-center gap-2 shadow-xl shadow-amber-500/25 transition active:scale-[0.99] cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4 fill-current" />
              <span>🔓 {t("eom_chest_open_claim_btn", "Sandığı Aç & Ödülü Al")}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4 relative z-10 animate-in zoom-in-95 duration-200">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-left">
              <div className="p-3 rounded-2xl bg-slate-950 border border-indigo-500/40 flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-indigo-500/20 text-indigo-300">
                  <Zap className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block">XP</span>
                  <span className="text-sm font-black font-mono text-indigo-300">
                    +{displayXp} XP
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-slate-950 border border-amber-500/40 flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-amber-500/20 text-amber-300">
                  <Coins className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block">
                    {t("nav_coins", "Altın")}
                  </span>
                  <span className="text-sm font-black font-mono text-amber-300">
                    +{displayGold} 🪙
                  </span>
                </div>
              </div>

              <div className="col-span-2 sm:col-span-1 p-3 rounded-2xl bg-slate-950 border border-cyan-500/40 flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-cyan-500/20 text-cyan-300">
                  <Key className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] text-slate-400 block">
                    {t("eom_chest_rank_lbl", "Sıra")}
                  </span>
                  <span className="text-xs font-black text-cyan-300 truncate block">
                    #{rank} {claimResult?.keyName ? "🔑" : "🎖️"}
                  </span>
                </div>
              </div>
            </div>

            <div className="py-2 px-3 rounded-xl bg-emerald-950/70 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center justify-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                {t("eom_chest_claimed_once", "✓ Ödül Cüzdanına Aktarıldı (Oturum başına 1 kez)")}
              </span>
            </div>
          </div>
        )}

        {/* Podyuma Geçiş Butonu */}
        <div className="pt-1 relative z-10">
          <button
            type="button"
            onClick={onContinueToPodium}
            className={`w-full py-3.5 px-5 rounded-2xl font-black text-sm flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.99] ${
              opened
                ? "bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white shadow-xl shadow-indigo-600/25"
                : "bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
            }`}
          >
            <Trophy className="w-4 h-4 text-amber-300" />
            <span>{t("game_view_podium_btn", "Podyumu Gör →")}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
