"use client";

import React, { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import confetti from "canvas-confetti";
import {
  Trophy,
  Crown,
  Medal,
  Award,
  Zap,
  Coins,
  Key,
  Sparkles,
  CheckCircle2,
  ArrowRight,
  X,
  Loader2,
  Users,
} from "lucide-react";
import {
  awardGameRewards,
  AwardGameRewardsResult,
  getStoredClaimedReward,
} from "../../actions/awardGameRewards";
import { API_BASE } from "../../config";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { useProfile } from "../../context/ProfileContext";
import { supabase } from "../../utils/supabaseClient";
import { normalizePinCode } from "../../utils/pinCodes";

export interface PodiumParticipant {
  id: string;
  name: string;
  avatar?: string;
  avatarUrl?: string;
  score: number;
  rank: number;
  isHost?: boolean;
  isCurrentUser?: boolean;
}

export interface ClassroomPodiumModalProps {
  isOpen: boolean;
  onClose: () => void;
  sessionId: string;
  roomCode?: string;
  gameTitle?: string;
  currentUserRank?: number;
  currentUserId?: string;
  currentUserName?: string;
  participants?: PodiumParticipant[];
  onRewardsClaimed?: (result: AwardGameRewardsResult) => void;
}

const DEFAULT_PARTICIPANTS: PodiumParticipant[] = [];

function PodiumAvatar({
  avatarUrl,
  name,
  sizeClass = "w-12 h-12 text-lg",
  borderClass = "border-slate-500/60",
}: {
  avatarUrl?: string;
  name: string;
  sizeClass?: string;
  borderClass?: string;
}) {
  const [failed, setFailed] = useState(false);
  const url = (avatarUrl || "").trim();
  const initial = (name || "U").trim().charAt(0).toUpperCase() || "U";

  if (url && !failed) {
    return (
      <img
        src={url}
        alt={name}
        onError={() => setFailed(true)}
        className={`${sizeClass} rounded-2xl object-cover border-2 ${borderClass} bg-slate-800 shadow-md`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} rounded-2xl bg-indigo-600/30 border-2 ${borderClass} text-white font-black flex items-center justify-center shadow-md uppercase`}
    >
      {initial}
    </div>
  );
}

export default function ClassroomPodiumModal({
  isOpen,
  onClose,
  sessionId,
  roomCode,
  gameTitle,
  currentUserRank = 1,
  currentUserId,
  currentUserName,
  participants = DEFAULT_PARTICIPANTS,
  onRewardsClaimed,
}: ClassroomPodiumModalProps) {
  const router = useRouter();
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const { userProfile } = useProfile();

  const resolvedUserId =
    (currentUserId && currentUserId !== "current_user" ? currentUserId : "") ||
    user?.id ||
    userProfile?.id ||
    "current_user";
  const resolvedUserName =
    currentUserName ||
    userProfile?.full_name ||
    userProfile?.username ||
    user?.fullName ||
    user?.username ||
    t("lb_you", "Sen");
  const resolvedGameTitle = gameTitle || t("game_pod_default_title", "Canlı Sınıf Arenası");
  const normalizedRoom = useMemo(() => {
    const raw = roomCode || (sessionId?.toUpperCase().startsWith("GAM-") ? sessionId : "");
    return raw ? normalizePinCode(raw, "GAM").trim().toUpperCase() : "";
  }, [roomCode, sessionId]);

  const effectiveSessionId = (normalizedRoom || sessionId || "live-session").trim().toUpperCase();

  const [claiming, setClaiming] = useState(false);
  const [claimResult, setClaimResult] = useState<AwardGameRewardsResult | null>(null);
  const [alreadyClaimed, setAlreadyClaimed] = useState(false);
  const [liveParticipantsMap, setLiveParticipantsMap] = useState<
    Record<string, Omit<PodiumParticipant, "rank">>
  >({});

  // Zafer ve Ödül Sentezleyici Ses Efekti (Web Audio API)
  const playRewardSound = (isWin: boolean) => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      if (ctx.state === "suspended") ctx.resume();

      const freqs = isWin ? [523.25, 659.25, 783.99, 1046.5] : [440, 554.37, 659.25];
      freqs.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.08);
        gain.gain.setValueAtTime(0.2, ctx.currentTime + idx * 0.08);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.08 + 0.35);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(ctx.currentTime + idx * 0.08);
        osc.stop(ctx.currentTime + idx * 0.08 + 0.35);
      });
    } catch {}
  };

  // Prop participants'ları birleştir
  useEffect(() => {
    if (!isOpen) return;
    setLiveParticipantsMap((prev) => {
      const next = { ...prev };
      for (const p of participants || []) {
        if (!p?.id) continue;
        const existing = next[p.id];
        next[p.id] = {
          id: p.id,
          name: p.name || existing?.name || "Oyuncu",
          avatarUrl: p.avatarUrl || p.avatar || existing?.avatarUrl || "",
          score: Math.max(existing?.score || 0, Number(p.score) || 0),
          isHost: Boolean(p.isHost || existing?.isHost),
          isCurrentUser: p.id === resolvedUserId || Boolean(p.isCurrentUser),
        };
      }
      return next;
    });
  }, [isOpen, participants, resolvedUserId]);

  // Canlı oda varsa (GAM-XXXX) Backend DB + Supabase Realtime (game-room-${roomCode}) üzerinden Host dahil tüm oyuncuları senkronize et
  useEffect(() => {
    if (!isOpen || !normalizedRoom) return;
    let active = true;

    const mergePlayer = (
      id: string,
      name: string,
      score: number,
      avatarUrl?: string | null,
      isHostFlag?: boolean
    ) => {
      const key = String(id || "").trim() || String(name || "").trim().toLowerCase();
      if (!key) return;
      setLiveParticipantsMap((prev) => {
        const existing = prev[key];
        return {
          ...prev,
          [key]: {
            id: key,
            name: name || existing?.name || "Oyuncu",
            avatarUrl: String(avatarUrl || existing?.avatarUrl || "").trim(),
            score: Math.max(existing?.score || 0, Number(score) || 0),
            isHost: Boolean(isHostFlag || existing?.isHost),
            isCurrentUser: key === resolvedUserId,
          },
        };
      });
    };

    const loadFromBackend = async () => {
      try {
        const res = await fetch(
          `${API_BASE}/api/v1/gamification/lobby/${encodeURIComponent(normalizedRoom)}`,
          { cache: "no-store" }
        );
        if (!active || !res.ok) return;
        const data = await res.json();
        const hostId = String(data?.host_id || "").trim();
        if (hostId) {
          mergePlayer(
            hostId,
            String(data?.host_name || "Host"),
            0,
            typeof data?.host_avatar_url === "string" ? data.host_avatar_url : "",
            true
          );
        }
        if (Array.isArray(data?.players)) {
          for (const p of data.players) {
            const pk = String(p?.id || p?.player_key || "").trim();
            if (!pk) continue;
            mergePlayer(
              pk,
              String(p.name || "Oyuncu"),
              Number(p.total_damage ?? p.total_score ?? p.score ?? 0),
              typeof p.avatar_url === "string" ? p.avatar_url : "",
              Boolean(p.is_host) || (hostId !== "" && pk === hostId)
            );
          }
        }
      } catch {}
    };

    loadFromBackend();

    const channel = supabase.channel(`game-room-${normalizedRoom}`, {
      config: { broadcast: { self: false } },
    });

    const handleScoreEvent = (payload: any) => {
      if (!active || !payload) return;
      const pk = String(
        payload.playerKey || payload.userId || (payload.name ? String(payload.name).trim().toLowerCase() : "")
      ).trim();
      if (!pk) return;
      const total = Number(payload.totalScore ?? payload.totalDamage ?? payload.damage ?? 0);
      mergePlayer(
        pk,
        String(payload.name || payload.studentName || "Oyuncu"),
        total,
        typeof payload.avatarUrl === "string" ? payload.avatarUrl : "",
        Boolean(payload.isHost)
      );
    };

    channel
      .on("broadcast", { event: "player-score" }, ({ payload }: { payload: any }) =>
        handleScoreEvent(payload)
      )
      .on("broadcast", { event: "player-attack" }, ({ payload }: { payload: any }) =>
        handleScoreEvent(payload)
      )
      .subscribe();

    return () => {
      active = false;
      try {
        supabase.removeChannel(channel);
      } catch {}
    };
  }, [isOpen, normalizedRoom, resolvedUserId]);

  // Tüm oyuncuları (Host dahil) toplam puana göre büyükten küçüğe sırala
  const rankedParticipants: PodiumParticipant[] = useMemo(() => {
    const list = Object.values(liveParticipantsMap).sort(
      (a, b) => b.score - a.score || a.name.localeCompare(b.name)
    );
    return list.map((p, idx) => ({
      ...p,
      rank: idx + 1,
      isCurrentUser: p.id === resolvedUserId || Boolean(p.isCurrentUser),
    }));
  }, [liveParticipantsMap, resolvedUserId]);

  const effectiveRank = useMemo(() => {
    const found = rankedParticipants.find((p) => p.id === resolvedUserId || p.isCurrentUser);
    return found ? found.rank : currentUserRank;
  }, [rankedParticipants, resolvedUserId, currentUserRank]);

  // Tek Seferlik Ödül Kilidi Kontrolü & Konfeti (Ödül zaten alındıysa ikinci kez konfeti çalmaz!)
  useEffect(() => {
    if (!isOpen) return;

    const stored = getStoredClaimedReward(effectiveSessionId, resolvedUserId);
    if (stored) {
      setClaimResult(stored);
      setAlreadyClaimed(true);
      return;
    }

    setAlreadyClaimed(false);
    setClaimResult(null);

    try {
      confetti({
        particleCount: 90,
        spread: 80,
        origin: { y: 0.55 },
      });
    } catch {}
    playRewardSound(effectiveRank <= 3);
  }, [isOpen, effectiveSessionId, resolvedUserId, effectiveRank]);

  if (!isOpen) return null;

  const first = rankedParticipants[0] || null;
  const second = rankedParticipants[1] || null;
  const third = rankedParticipants[2] || null;
  const visiblePodiumCount = [first, second, third].filter(Boolean).length;

  // Güvenli Tek Seferlik Ödül Talep İşlemi
  const handleClaimRewards = async () => {
    if (claiming || alreadyClaimed) return;
    // Son bir kez localStorage kontrolü (çift tık / tekrar açma koruması)
    const preCheck = getStoredClaimedReward(effectiveSessionId, resolvedUserId);
    if (preCheck) {
      setClaimResult(preCheck);
      setAlreadyClaimed(true);
      return;
    }

    setClaiming(true);
    try {
      const result = await awardGameRewards({
        sessionId: effectiveSessionId,
        rank: effectiveRank,
        userId: resolvedUserId,
        gameMode: resolvedGameTitle,
      });

      setClaimResult(result);
      setAlreadyClaimed(true);

      if (!result.alreadyClaimed) {
        playRewardSound(true);
        try {
          confetti({
            particleCount: 70,
            spread: 60,
            origin: { y: 0.7 },
          });
        } catch {}
        if (onRewardsClaimed) {
          onRewardsClaimed(result);
        }
      }
    } catch (err) {
      console.error("Ödül tesliminde hata:", err);
    } finally {
      setClaiming(false);
    }
  };

  const handleBackToArena = () => {
    onClose();
    router.push("/games");
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto"
    >
      <div
        data-theme-preserve="dark"
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-3xl bg-slate-900/95 border border-slate-800 p-5 sm:p-7 shadow-2xl shadow-indigo-950/60 relative overflow-hidden space-y-5 my-4"
      >
        {/* Dekoratif Işık Efektleri */}
        <div className="absolute -top-20 -right-20 w-64 h-64 bg-amber-500/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-20 -left-20 w-64 h-64 bg-indigo-500/15 rounded-full blur-3xl pointer-events-none" />

        {/* Üst Başlık & Kapatma Butonu */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-800/80 relative z-10">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-amber-400 to-yellow-500 flex items-center justify-center text-slate-950 font-black shadow-lg shadow-amber-500/20 shrink-0">
              <Trophy className="w-5 h-5 fill-current" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base sm:text-lg font-black text-white tracking-tight">
                  {t("game_pod_hdr", "🏆 Sınıf Podyumu & Sonuçlar")}
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  {t("game_pod_live_badge", "Canlı Multiplayer")}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                {resolvedGameTitle} • {t("game_pod_session", "Oturum")} #{effectiveSessionId.slice(-8)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-slate-800/60 text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            title={t("close", "Kapat")}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* ========================================================================= */}
        {/* 1. CANLI PODYUM BLOKLARI (Host Dahil Tüm Gerçek Katılımcılar)             */}
        {/* ========================================================================= */}
        {visiblePodiumCount > 0 && (
          <div
            className={`grid gap-2.5 sm:gap-4 items-end pt-4 pb-2 relative z-10 mx-auto ${
              visiblePodiumCount === 1
                ? "grid-cols-1 max-w-[210px]"
                : visiblePodiumCount === 2
                ? "grid-cols-2 max-w-sm"
                : "grid-cols-3"
            }`}
          >
            {/* 2. BASAMAK (GÜMÜŞ) */}
            {second && (
              <div className="flex flex-col items-center space-y-2 order-1">
                <div className="relative">
                  <PodiumAvatar
                    avatarUrl={second.avatarUrl}
                    name={second.name}
                    sizeClass="w-12 h-12 sm:w-14 sm:h-14 text-lg"
                    borderClass="border-slate-400/70"
                  />
                  <div className="absolute -top-2 -right-1 px-1.5 py-0.5 rounded-full bg-slate-400 text-slate-950 font-black text-[10px] shadow">
                    #2
                  </div>
                </div>
                <div className="text-center w-full px-1">
                  <div className="flex items-center justify-center gap-1">
                    <p className="text-xs font-bold text-white truncate">{second.name}</p>
                    {second.isHost && (
                      <span className="px-1.5 py-0.2 rounded-full bg-amber-500/20 border border-amber-400/50 text-[9px] font-black text-amber-300 shrink-0">
                        👑 Host
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] font-mono text-slate-400">
                    {second.score.toLocaleString()} {t("game_points_unit", "pts")}
                  </p>
                </div>
                <div className="w-full h-24 sm:h-28 rounded-t-2xl bg-gradient-to-t from-slate-850 to-slate-800 border-t-2 border-slate-400/50 flex flex-col items-center justify-center shadow-lg">
                  <Medal className="w-6 h-6 text-slate-300" />
                  <span className="text-xs font-black text-slate-300 mt-1">{t("game_pod_rank2", "2. SIRA")}</span>
                </div>
              </div>
            )}

            {/* 1. BASAMAK (ALTIN ŞAMPİYON - EN YÜKSEK) */}
            {first && (
              <div className={`flex flex-col items-center space-y-2 ${visiblePodiumCount >= 2 ? "order-2" : "order-1"}`}>
                <div className="relative">
                  <div className="absolute -top-4 left-1/2 -translate-x-1/2 text-amber-300 animate-bounce">
                    <Crown className="w-6 h-6 fill-amber-400 text-yellow-300 drop-shadow-md" />
                  </div>
                  <PodiumAvatar
                    avatarUrl={first.avatarUrl}
                    name={first.name}
                    sizeClass="w-14 h-14 sm:w-16 sm:h-16 text-xl"
                    borderClass="border-amber-300"
                  />
                  <div className="absolute -bottom-1 -right-1 px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 font-black text-[10px] shadow">
                    #1
                  </div>
                </div>
                <div className="text-center w-full px-1">
                  <div className="flex items-center justify-center gap-1">
                    <p className="text-xs sm:text-sm font-black text-amber-200 truncate">{first.name}</p>
                    {first.isHost && (
                      <span className="px-1.5 py-0.2 rounded-full bg-amber-500/25 border border-amber-400/60 text-[9px] font-black text-amber-200 shrink-0">
                        👑 Host
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-mono font-bold text-amber-400">
                    {first.score.toLocaleString()} {t("game_points_unit", "pts")}
                  </p>
                </div>
                <div className="w-full h-32 sm:h-36 rounded-t-2xl bg-gradient-to-t from-amber-950/70 via-amber-900/50 to-amber-600/30 border-t-2 border-amber-400 flex flex-col items-center justify-center shadow-2xl relative overflow-hidden">
                  <div className="absolute inset-0 bg-yellow-400/10 blur-xl pointer-events-none" />
                  <Trophy className="w-8 h-8 text-amber-300 drop-shadow" />
                  <span className="text-sm font-black text-amber-300 mt-1">{t("game_pod_champion", "ŞAMPİYON")}</span>
                </div>
              </div>
            )}

            {/* 3. BASAMAK (BRONZ) */}
            {third && (
              <div className="flex flex-col items-center space-y-2 order-3">
                <div className="relative">
                  <PodiumAvatar
                    avatarUrl={third.avatarUrl}
                    name={third.name}
                    sizeClass="w-12 h-12 sm:w-14 sm:h-14 text-lg"
                    borderClass="border-amber-700/70"
                  />
                  <div className="absolute -top-2 -right-1 px-1.5 py-0.5 rounded-full bg-amber-700 text-white font-black text-[10px] shadow">
                    #3
                  </div>
                </div>
                <div className="text-center w-full px-1">
                  <div className="flex items-center justify-center gap-1">
                    <p className="text-xs font-bold text-white truncate">{third.name}</p>
                    {third.isHost && (
                      <span className="px-1.5 py-0.2 rounded-full bg-amber-500/20 border border-amber-400/50 text-[9px] font-black text-amber-300 shrink-0">
                        👑 Host
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] font-mono text-slate-400">
                    {third.score.toLocaleString()} {t("game_points_unit", "pts")}
                  </p>
                </div>
                <div className="w-full h-18 sm:h-20 rounded-t-2xl bg-gradient-to-t from-slate-900 to-amber-950/40 border-t-2 border-amber-700/50 flex flex-col items-center justify-center shadow-lg">
                  <Award className="w-5 h-5 text-amber-600" />
                  <span className="text-[11px] font-black text-amber-600 mt-1">{t("game_pod_rank3", "3. SIRA")}</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TÜM KATILIMCILAR TAM SIRALAMASI (Host + Diğer Oyuncular) */}
        {rankedParticipants.length > 0 && (
          <div className="rounded-2xl bg-slate-950/80 border border-slate-800 p-3 relative z-10 space-y-1.5 max-h-40 overflow-y-auto">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-400 px-1 pb-1 border-b border-slate-800/80">
              <span className="flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-indigo-400" />
                <span>{language === "tr" ? "Tüm Sıralama" : "Full Standings"} ({rankedParticipants.length})</span>
              </span>
              <span>{language === "tr" ? "Toplam Puan" : "Total Score"}</span>
            </div>
            {rankedParticipants.map((p) => (
              <div
                key={p.id}
                className={`px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-xs ${
                  p.rank === 1
                    ? "bg-amber-500/15 border border-amber-400/40"
                    : p.isCurrentUser
                    ? "bg-indigo-500/15 border border-indigo-400/30"
                    : "bg-slate-900/70 border border-slate-800/60"
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-6 text-center font-mono font-black text-slate-300 shrink-0">
                    {p.rank === 1 ? "🥇" : p.rank === 2 ? "🥈" : p.rank === 3 ? "🥉" : `#${p.rank}`}
                  </span>
                  <PodiumAvatar
                    avatarUrl={p.avatarUrl}
                    name={p.name}
                    sizeClass="w-6 h-6 text-[10px]"
                    borderClass="border-slate-700"
                  />
                  <span className="font-bold text-white truncate">{p.name}</span>
                  {p.isHost && (
                    <span className="px-1.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/50 text-[10px] font-black text-amber-300 shrink-0">
                      👑 Host
                    </span>
                  )}
                </div>
                <span className="font-mono font-black text-amber-300 shrink-0">
                  {p.score.toLocaleString()} pts
                </span>
              </div>
            ))}
          </div>
        )}

        {/* ========================================================================= */}
        {/* 2. KULLANICININ KENDİ DERECESİ VE NET ÖDÜL KUTUSU                          */}
        {/* ========================================================================= */}
        <div className="rounded-2xl bg-slate-950 border border-slate-800 p-4 relative z-10 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-850">
            <div className="flex items-center space-x-2.5">
              <div className="w-9 h-9 rounded-xl bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 font-black text-sm">
                #{effectiveRank}
              </div>
              <div>
                <h4 className="text-xs sm:text-sm font-bold text-white flex items-center gap-1.5">
                  <span>
                    {effectiveRank === 1
                      ? t("game_pod_win1", "🏆 Tebrikler! 1. Sırada Tamamladın!")
                      : effectiveRank === 2
                      ? t("game_pod_win2", "🥈 Tebrikler! 2. Sıradasın!")
                      : effectiveRank === 3
                      ? t("game_pod_win3", "🥉 Tebrikler! Podyumdasın (3. Sıra)!")
                      : t("game_pod_win_n", "🎯 Sen {rank}. sırada tamamladın!", { rank: effectiveRank })}
                  </span>
                </h4>
                <p className="text-[11px] text-slate-400">
                  {effectiveRank <= 3
                    ? t("game_pod_max_reward", "Büyük podyum derecesiyle azami ödül kazandın!")
                    : t("game_pod_streak_kept", "Katılımın ve serin korundu, tebrikler!")}
                </p>
              </div>
            </div>

            <span className="self-start sm:self-auto px-2.5 py-1 rounded-xl text-[11px] font-mono font-bold bg-indigo-950/70 text-indigo-300 border border-indigo-500/30">
              {resolvedUserName}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
            <div className="p-2.5 rounded-xl bg-slate-900 border border-indigo-500/30 flex items-center space-x-2.5">
              <div className="p-2 rounded-lg bg-indigo-500/20 text-indigo-400">
                <Zap className="w-4 h-4" />
              </div>
              <div>
                <p className="text-[10px] text-slate-400 font-medium">{t("game_earned_xp", "Kazanılan XP")}</p>
                <p className="text-xs sm:text-sm font-black font-mono text-indigo-300">
                  +{effectiveRank === 1 ? 100 : effectiveRank === 2 ? 70 : effectiveRank === 3 ? 50 : 20} XP
                </p>
              </div>
            </div>

            <div className="p-2.5 rounded-xl bg-slate-900 border border-amber-500/30 flex items-center space-x-2.5">
              <div className="p-2 rounded-lg bg-amber-500/20 text-amber-400">
                <Coins className="w-4 h-4" />
              </div>
              <div>
                <p className="text-[10px] text-slate-400 font-medium">{t("game_earned_gold", "Kazanılan Altın")}</p>
                <p className="text-xs sm:text-sm font-black font-mono text-amber-300">
                  +{effectiveRank === 1 ? 50 : effectiveRank === 2 ? 35 : effectiveRank === 3 ? 25 : 10} 🪙
                </p>
              </div>
            </div>

            <div className="col-span-2 sm:col-span-1 p-2.5 rounded-xl bg-slate-900 border border-cyan-500/30 flex items-center space-x-2.5">
              <div className="p-2 rounded-lg bg-cyan-500/20 text-cyan-400">
                <Key className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] text-slate-400 font-medium">{t("game_pod_key_lbl", "Sandık Anahtarı")}</p>
                <p className="text-xs font-black text-cyan-300 truncate">
                  {effectiveRank === 1
                    ? t("game_pod_key_epic", "1x Epik Anahtar 🔑")
                    : effectiveRank === 2
                    ? t("game_pod_key_rare", "1x Nadir Anahtar 🔑")
                    : effectiveRank === 3
                    ? t("game_pod_key_std", "1x Std. Anahtar 🔑")
                    : t("game_pod_badge_part", "Katılım Rozeti 🎖️")}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* 3. TEK SEFERLİK ÖDÜL TOPLAMA & ARENAYA DÖN BUTONLARI                      */}
        {/* ========================================================================= */}
        <div className="flex flex-col sm:flex-row items-center gap-3 pt-2 relative z-10">
          {!alreadyClaimed ? (
            <button
              type="button"
              disabled={claiming}
              onClick={handleClaimRewards}
              className="w-full sm:flex-1 py-3 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-slate-950 font-black text-xs sm:text-sm flex items-center justify-center space-x-2 shadow-lg shadow-amber-500/20 transition active:scale-98 disabled:opacity-50 cursor-pointer"
            >
              {claiming ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t("game_pod_verifying", "Ödüller Doğrulanıyor...")}</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 fill-current" />
                  <span>{t("game_pod_claim_btn", "Ödülleri Cüzdana Aktar ➔")}</span>
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              disabled
              className="w-full sm:flex-1 py-3 px-4 rounded-xl bg-emerald-950/80 border border-emerald-500/40 text-emerald-300 font-bold text-xs sm:text-sm flex items-center justify-center space-x-2 cursor-not-allowed opacity-90"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>
                {language === "tr" ? "✓ Ödül Alındı" : "✓ Rewards Claimed"}
                {claimResult?.awardedXP ? ` (+${claimResult.awardedXP} XP / +${claimResult.awardedGold} 🪙)` : ""}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={handleBackToArena}
            className="w-full sm:w-auto py-3 px-5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs sm:text-sm flex items-center justify-center space-x-2 transition cursor-pointer"
          >
            <span>{t("game_back_arena", "Arenaya Dön")}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
