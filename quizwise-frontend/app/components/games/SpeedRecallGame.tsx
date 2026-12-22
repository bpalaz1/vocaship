"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import confetti from "canvas-confetti";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { Zap, Clock, X, Trophy, Flame, Check, AlertCircle, Volume2, VolumeX, Crown } from "lucide-react";
import GameOverScreen from "./GameOverScreen";
import ClassroomPodiumModal, { PodiumParticipant } from "./ClassroomPodiumModal";
import EndOfMatchChestModal from "./EndOfMatchChestModal";
import MysteryChestModal, { MysteryReward } from "./MysteryChestModal";
import { saveArenaMistake } from "../../utils/arenaMistakes";
import {
  calculateWordReward,
  shouldTriggerMysteryChest,
} from "../../utils/gamificationEngine";
import { GameMistakeItem } from "./GameOverSummary";
import StreakMilestoneBar from "./StreakMilestoneBar";
import { getEquippedMuseumBuff } from "../../data/museumItems";
import { playArenaSound } from "../../utils/soundEffects";
import { API_BASE } from "../../config";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { useProfile } from "../../context/ProfileContext";
import { supabase } from "../../utils/supabaseClient";
import { normalizePinCode } from "../../utils/pinCodes";

export interface SpeedRecallGameProps {
  cards: Array<{ word: string; meaning: string }>;
  deckTitle?: string;
  roomCode?: string;
  isHost?: boolean;
  initialPlayers?: Array<{ id: string; name: string; avatarUrl?: string; isHost?: boolean }>;
  onStandingsChange?: (standings: PodiumParticipant[]) => void;
  onClose: () => void;
  onAwardXP?: (xp: number, label: string) => void;
  timeLimit?: number;
}

export default function SpeedRecallGame({
  cards,
  deckTitle,
  roomCode,
  isHost = false,
  initialPlayers = [],
  onStandingsChange,
  onClose,
  onAwardXP,
  timeLimit = 6,
}: SpeedRecallGameProps) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const { userProfile } = useProfile();
  const resolvedDeckTitle = deckTitle || t("game_default_deck", "Genel Deste");
  const normalizedRoomCode = useMemo(
    () => (roomCode ? normalizePinCode(roomCode, "GAM").trim().toUpperCase() : ""),
    [roomCode]
  );
  const isLiveRoom = Boolean(normalizedRoomCode);
  const [livePhase, setLivePhase] = useState<"playing" | "chest" | "podium">("playing");
  const soloSessionIdRef = useRef<string>(`SPEED-${Math.random().toString(36).slice(2, 8).toUpperCase()}`);
  const stableSessionId = normalizedRoomCode || soloSessionIdRef.current;

  const currentUserName =
    userProfile?.full_name ||
    userProfile?.username ||
    user?.fullName ||
    user?.username ||
    t("lb_you", "Sen");
  const currentUserId =
    (user?.id || userProfile?.id || "").trim() || currentUserName.trim().toLowerCase();
  const currentUserAvatarUrl = String(userProfile?.avatar_url || "").trim();

  const [showPodium, setShowPodium] = useState(false);
  const [roomScoresMap, setRoomScoresMap] = useState<
    Record<string, Omit<PodiumParticipant, "rank">>
  >(() => {
    const seed: Record<string, Omit<PodiumParticipant, "rank">> = {};
    for (const p of initialPlayers || []) {
      if (!p?.id) continue;
      seed[p.id] = {
        id: p.id,
        name: p.name || "Oyuncu",
        avatarUrl: p.avatarUrl || "",
        score: 0,
        isHost: Boolean(p.isHost),
      };
    }
    return seed;
  });
  const realtimeChannelRef = useRef<RealtimeChannel | null>(null);
  const equippedBuff = useMemo(() => getEquippedMuseumBuff(), []);
  const roundTimeLimit = Math.max(3, timeLimit) + (equippedBuff?.type === "extra_time" ? 2 : 0);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [currentRound, setCurrentRound] = useState(0);
  const [timer, setTimer] = useState(roundTimeLimit);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [isAnswered, setIsAnswered] = useState(false);
  const [gameOver, setGameOver] = useState(false);
  const [correctCount, setCorrectCount] = useState(0);

  // Ortak Oyunlaştırma & Gizemli Sandık & Hata Takibi
  const [isMysteryOpen, setIsMysteryOpen] = useState(false);
  const [mysteryBuff, setMysteryBuff] = useState(1.0);
  const [mysteryBuffCount, setMysteryBuffCount] = useState(0);
  const [sessionMistakes, setSessionMistakes] = useState<GameMistakeItem[]>([]);

  const countdownRef = useRef<NodeJS.Timeout | null>(null);

  // Ortak canlı oda Realtime puan senkronizasyonu (game-room-${roomCode})
  useEffect(() => {
    if (!currentUserId) return;
    setRoomScoresMap((prev) => ({
      ...prev,
      [currentUserId]: {
        id: currentUserId,
        name: currentUserName,
        avatarUrl: currentUserAvatarUrl,
        score: Math.max(prev[currentUserId]?.score || 0, score),
        isHost: Boolean(isHost || prev[currentUserId]?.isHost),
        isCurrentUser: true,
      },
    }));
  }, [currentUserId, currentUserName, currentUserAvatarUrl, isHost, score]);

  useEffect(() => {
    if (!normalizedRoomCode || !currentUserId) return;
    const channel = supabase.channel(`game-room-${normalizedRoomCode}`, {
      config: { broadcast: { self: false } },
    });
    realtimeChannelRef.current = channel;

    const handleIncomingScore = (payload: any) => {
      if (!payload) return;
      const pk = String(
        payload.playerKey || payload.userId || (payload.name ? String(payload.name).trim().toLowerCase() : "")
      ).trim();
      if (!pk) return;
      const total = Number(payload.totalScore ?? payload.totalDamage ?? payload.damage ?? 0);
      setRoomScoresMap((prev) => ({
        ...prev,
        [pk]: {
          id: pk,
          name: String(payload.name || prev[pk]?.name || "Oyuncu"),
          avatarUrl: String(payload.avatarUrl || prev[pk]?.avatarUrl || ""),
          score: Math.max(prev[pk]?.score || 0, total),
          isHost: Boolean(payload.isHost || prev[pk]?.isHost),
          isCurrentUser: pk === currentUserId,
        },
      }));
    };

    channel
      .on("broadcast", { event: "player-score" }, ({ payload }: { payload: any }) =>
        handleIncomingScore(payload)
      )
      .on("broadcast", { event: "player-attack" }, ({ payload }: { payload: any }) =>
        handleIncomingScore(payload)
      )
      .subscribe();

    return () => {
      realtimeChannelRef.current = null;
      try {
        supabase.removeChannel(channel);
      } catch {}
    };
  }, [normalizedRoomCode, currentUserId]);

  // Backend yedek skor/oyuncu senkronu (canlı odada kaçırılan yayın olursa tamamlar)
  useEffect(() => {
    if (!normalizedRoomCode || gameOver) return;
    let cancelled = false;
    const syncFromBackend = async () => {
      try {
        const res = await fetch(
          `${API_BASE}/api/v1/gamification/lobby/${encodeURIComponent(normalizedRoomCode)}`,
          { cache: "no-store" }
        );
        if (!res.ok || cancelled) return;
        const data = await res.json();
        const players = Array.isArray(data?.players) ? data.players : [];
        const scores = Array.isArray(data?.scores) ? data.scores : [];
        setRoomScoresMap((prev) => {
          const next = { ...prev };
          for (const p of players) {
            const pid = String(p?.id || "").trim();
            if (!pid) continue;
            next[pid] = {
              id: pid,
              name: String(p?.name || next[pid]?.name || "Oyuncu"),
              avatarUrl: String(p?.avatar_url || next[pid]?.avatarUrl || ""),
              score: Math.max(next[pid]?.score || 0, Number(p?.score || 0)),
              isHost: Boolean(p?.is_host || next[pid]?.isHost),
              isCurrentUser: pid === currentUserId,
            };
          }
          for (const s of scores) {
            const pk = String(s?.player_key || s?.id || "").trim();
            if (!pk) continue;
            const total = Number(s?.total_score ?? s?.total_damage ?? s?.score ?? 0);
            next[pk] = {
              id: pk,
              name: String(s?.name || next[pk]?.name || "Oyuncu"),
              avatarUrl: String(s?.avatar_url || next[pk]?.avatarUrl || ""),
              score: Math.max(next[pk]?.score || 0, total),
              isHost: Boolean(s?.is_host || next[pk]?.isHost),
              isCurrentUser: pk === currentUserId,
            };
          }
          return next;
        });
      } catch {}
    };
    syncFromBackend();
    const interval = setInterval(syncFromBackend, 3500);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [normalizedRoomCode, currentUserId, gameOver]);

  const podiumParticipants: PodiumParticipant[] = useMemo(() => {
    return Object.values(roomScoresMap)
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
      .map((p, idx) => ({
        ...p,
        rank: idx + 1,
        isCurrentUser: p.id === currentUserId,
      }));
  }, [roomScoresMap, currentUserId]);

  useEffect(() => {
    if (onStandingsChange) {
      onStandingsChange(podiumParticipants);
    }
  }, [podiumParticipants, onStandingsChange]);

  // Oyun başında 1 kez karıştırılan tekrarsız kelime kuyruğu
  const validCards = useMemo(
    () => (cards || []).filter((c) => c?.word?.trim() && c?.meaning?.trim()),
    [cards]
  );
  const deckSignature = useMemo(
    () => validCards.map((c) => `${c.word.trim().toLowerCase()}:${c.meaning.trim().toLowerCase()}`).join("|"),
    [validCards]
  );
  const [questionQueue, setQuestionQueue] = useState<Array<{ word: string; meaning: string }>>([]);

  useEffect(() => {
    const base = validCards.length > 0 ? validCards : cards;
    const shuffled = [...base];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    setQuestionQueue(shuffled);
    setCurrentRound(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deckSignature]);

  const totalRounds = isLiveRoom
    ? Math.max(1, questionQueue.length)
    : Math.min(10, Math.max(5, questionQueue.length || cards.length));
  const activeCard =
    (isLiveRoom
      ? questionQueue[currentRound]
      : questionQueue[currentRound % Math.max(1, questionQueue.length)]) ||
    cards[currentRound % Math.max(1, cards.length)] || {
      word: "Ready",
      meaning: "Hazır",
    };

  // 4 benzersiz seçenek oluştur (1 doğru, 3 benzersiz çeldirici)
  const options = useMemo(() => {
    const correct = activeCard.meaning.trim();
    const uniqueOthers = Array.from(
      new Set(
        (validCards.length > 0 ? validCards : cards)
          .map((c) => (c.meaning || "").trim())
          .filter((m) => m && m.toLowerCase() !== correct.toLowerCase())
      )
    );
    const shuffledOthers = [...uniqueOthers].sort(() => 0.5 - Math.random()).slice(0, 3);
    return [correct, ...shuffledOthers].sort(() => 0.5 - Math.random());
  }, [currentRound, validCards, cards, activeCard.meaning]);

  // Dinamik saniye zamanlayıcı
  useEffect(() => {
    if (gameOver || isAnswered) return;

    setTimer(roundTimeLimit);
    countdownRef.current = setInterval(() => {
      setTimer((prev) => {
        if (prev <= 1) {
          // Süre bitti! Yanlış say
          handleTimeout();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (countdownRef.current) clearInterval(countdownRef.current);
    };
  }, [currentRound, gameOver, isAnswered, roundTimeLimit]);

  const handleTimeout = () => {
    if (countdownRef.current) clearInterval(countdownRef.current);
    setIsAnswered(true);
    setCombo(0);

    if (activeCard) {
      setSessionMistakes((prev) => {
        if (prev.some((m) => m.word.toLowerCase() === activeCard.word.toLowerCase())) return prev;
        return [...prev, { word: activeCard.word, meaning: activeCard.meaning }];
      });

      saveArenaMistake({
        word: activeCard.word,
        meaning: activeCard.meaning,
        gameType: "speed_recall",
      });
    }

    setTimeout(() => {
      advanceRound();
    }, 900);
  };

  const handleSelectOption = (opt: string) => {
    if (isAnswered) return;
    if (countdownRef.current) clearInterval(countdownRef.current);

    setSelectedOption(opt);
    setIsAnswered(true);

    const isCorrect = opt.trim().toLowerCase() === activeCard.meaning.trim().toLowerCase();
    if (isCorrect) {
      const nextCombo = combo + 1;
      setCombo(nextCombo);
      setMaxCombo((prev) => Math.max(prev, nextCombo));
      setCorrectCount((c) => c + 1);

      if (nextCombo > 0 && nextCombo % 5 === 0) {
        playArenaSound("milestone", soundEnabled);
      } else {
        playArenaSound("correct", soundEnabled);
      }

      // Ortak Oyunlaştırma Motoru: Azalan verim, CEFR & Kombo Çarpanı
      const reward = calculateWordReward({
        word: activeCard.word,
        streak: nextCombo,
        isCorrect: true,
        isFinalQuestion: currentRound + 1 >= totalRounds,
        activeBuffMultiplier: mysteryBuff,
      });

      if (mysteryBuffCount > 0) {
        const nextC = mysteryBuffCount - 1;
        setMysteryBuffCount(nextC);
        if (nextC <= 0) setMysteryBuff(1.0);
      }

      const nextScore = score + reward.totalXP;
      const nextCorrect = correctCount + 1;
      setScore(nextScore);

      // Canlı odadaysa güncel toplam puanı Realtime + Backend üzerinden yayınla
      if (normalizedRoomCode) {
        if (realtimeChannelRef.current) {
          realtimeChannelRef.current
            .send({
              type: "broadcast",
              event: "player-score",
              payload: {
                playerKey: currentUserId,
                name: currentUserName,
                avatarUrl: currentUserAvatarUrl || null,
                isHost,
                damage: reward.totalXP,
                totalDamage: nextScore,
                totalScore: nextScore,
                correctCount: nextCorrect,
                timestamp: Date.now(),
              },
            })
            .catch(() => {});
        }
        fetch(
          `${API_BASE}/api/v1/gamification/lobby/${encodeURIComponent(normalizedRoomCode)}/attack`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              player_key: currentUserId,
              name: currentUserName,
              avatar_url: currentUserAvatarUrl || null,
              is_host: isHost,
              damage: reward.totalXP,
              total_damage: nextScore,
              total_score: nextScore,
              correct_count: nextCorrect,
            }),
          }
        ).catch(() => {});
      }

      // Canlı yarışmada arada hiçbir konfeti / gizemli sandık popup'ı açılmaz
      if (!isLiveRoom) {
        if (nextCombo >= 3) {
          confetti({ particleCount: 25, spread: 40 });
        }

        // Her 3 doğru seride 3 Gizemli Sandık Aç (yalnızca Solo modda)
        if (shouldTriggerMysteryChest(nextCombo)) {
          setTimeout(() => setIsMysteryOpen(true), 400);
        }
      }
    } else {
      setCombo(0);
      playArenaSound("wrong", soundEnabled);
      if (activeCard) {
        setSessionMistakes((prev) => {
          if (prev.some((m) => m.word.toLowerCase() === activeCard.word.toLowerCase())) return prev;
          return [...prev, { word: activeCard.word, meaning: activeCard.meaning }];
        });

        saveArenaMistake({
          word: activeCard.word,
          meaning: activeCard.meaning,
          gameType: "speed_recall",
        });
      }
    }

    setTimeout(() => {
      advanceRound();
    }, 900);
  };

  // Klavye Kısayolları (1-2-3-4)
  useEffect(() => {
    if (isAnswered || gameOver || isMysteryOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const idx = ["1", "2", "3", "4"].indexOf(e.key);
      if (idx !== -1 && options[idx]) {
        e.preventDefault();
        handleSelectOption(options[idx]);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isAnswered, gameOver, isMysteryOpen, options]);

  const advanceRound = () => {
    setSelectedOption(null);
    setIsAnswered(false);

    if (currentRound + 1 >= totalRounds) {
      if (isLiveRoom) {
        setLivePhase("chest");
      }
      setGameOver(true);
    } else {
      setCurrentRound((r) => r + 1);
    }
  };

  const resetGame = () => {
    soloSessionIdRef.current = `SPEED-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    setShowPodium(false);
    setLivePhase("playing");
    setCurrentRound(0);
    setScore(0);
    setCombo(0);
    setMaxCombo(0);
    setCorrectCount(0);
    setSelectedOption(null);
    setIsAnswered(false);
    setGameOver(false);
    setSessionMistakes([]);
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#dce3ec] text-slate-900 dark:bg-slate-950 dark:text-slate-100 p-4 sm:p-6 overflow-y-auto">
      {/* 1. Üst Bar: Zamanlayıcı, İlerleme, Skor, Kombo, Çıkış */}
      <div className={`${isLiveRoom ? "max-w-5xl" : "max-w-2xl"} mx-auto w-full flex items-center justify-between gap-2 pb-4 border-b border-slate-300 dark:border-slate-800`}>
        <div className="flex items-center space-x-3 min-w-0">
          <div className="p-2 rounded-xl bg-purple-100 text-purple-700 border border-purple-300 dark:bg-purple-600/20 dark:text-purple-400 dark:border-purple-500/30 shrink-0">
            <Zap className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-black text-slate-900 dark:text-white truncate">{t("game_speed_recall_hdr", "{s}s Hızlı Kombo (Speed Recall)", { s: roundTimeLimit })}</h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 font-medium truncate">{resolvedDeckTitle}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* Canlı Oda Soru Sayacı */}
          {isLiveRoom && (
            <div className="px-3 py-1.5 rounded-xl bg-indigo-100 dark:bg-indigo-500/15 border border-indigo-300 dark:border-indigo-500/30 text-xs font-mono font-black text-indigo-800 dark:text-indigo-300">
              {language === "tr" ? "Soru" : "Question"} {Math.min(currentRound + 1, totalRounds)} / {totalRounds}
            </div>
          )}

          {/* Kombo Sayacı */}
          {!isLiveRoom && combo > 1 && (
            <div className="flex items-center gap-1 bg-amber-100 border border-amber-300 text-amber-800 dark:bg-amber-500/15 dark:border-amber-500/30 px-2.5 py-1 rounded-xl dark:text-amber-300 font-bold text-xs animate-bounce">
              <Flame className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>{t("game_combo_x", "{n}x Kombo!", { n: combo })}</span>
            </div>
          )}

          {/* Skor */}
          <div className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 text-xs font-mono font-bold text-amber-700 dark:text-yellow-400">
            {score} {t("game_points_unit", "Puan")}
          </div>

          <button
            type="button"
            onClick={() => setSoundEnabled(!soundEnabled)}
            className="p-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white transition cursor-pointer"
            title={soundEnabled ? t("game_sound_off", "Sesi Kapat") : t("game_sound_on", "Sesi Aç")}
          >
            {soundEnabled ? (
              <Volume2 className="w-4 h-4 text-emerald-400" />
            ) : (
              <VolumeX className="w-4 h-4 text-slate-500" />
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-white transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* 5 Kademeli Seri Çubuğu (Yalnızca Solo Modda) */}
      {!isLiveRoom && (
        <div className="max-w-2xl mx-auto w-full pt-3">
          <StreakMilestoneBar streak={combo} />
        </div>
      )}

      {/* 2. Merkez Oyun Alanı (+ Canlı Odada Sağ Canlı Liderlik Tablosu) */}
      <div className={`${isLiveRoom ? "max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-5 items-center" : "max-w-2xl flex flex-col justify-center"} mx-auto w-full flex-1 py-6`}>
        <div className={`${isLiveRoom ? "lg:col-span-8" : "w-full"} space-y-6`}>
          {/* Soru Sayacı & Nabız Çemberi */}
          <div className="flex items-center justify-between px-2">
            <span className="text-xs font-mono text-slate-600 dark:text-slate-400 font-semibold">
              {isLiveRoom
                ? `${language === "tr" ? "Soru" : "Question"} ${Math.min(currentRound + 1, totalRounds)} / ${totalRounds}`
                : t("game_round_of", "Tur {cur} / {total}", { cur: currentRound + 1, total: totalRounds })}
            </span>

            <div
              className={`w-12 h-12 rounded-full border-2 flex items-center justify-center font-black font-mono text-lg transition-all ${
                timer <= 2
                  ? "border-rose-500 text-rose-700 dark:text-rose-400 bg-rose-100 dark:bg-rose-500/10 animate-ping"
                  : "border-purple-500 text-purple-800 dark:text-purple-300 bg-purple-100 dark:bg-purple-500/10"
              }`}
            >
              {timer}
            </div>
          </div>

          {/* Hedef Kelime Kartı */}
          <div className="p-8 rounded-3xl bg-white dark:bg-slate-900 border-2 border-indigo-300 dark:border-indigo-500/30 shadow-2xl text-center space-y-2">
            <span className="text-[10px] uppercase font-bold tracking-widest text-indigo-700 dark:text-indigo-400">
              {t("game_target_word_lbl", "Hedef Kelime:")}
            </span>
            <h3 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white font-mono tracking-wide">
              {activeCard.word}
            </h3>
          </div>

          {/* 4 Çoktan Seçmeli Seçenek */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {options.map((opt, i) => {
              const isCorrect = opt.trim().toLowerCase() === activeCard.meaning.trim().toLowerCase();
              const isSelected = selectedOption === opt;

              let btnStyle = "bg-white dark:bg-slate-900/90 border-slate-300 dark:border-slate-800 hover:border-indigo-500 text-slate-900 dark:text-slate-200";

              if (isAnswered) {
                if (isCorrect) {
                  btnStyle = "bg-emerald-100 dark:bg-emerald-500/20 border-emerald-500 text-emerald-950 dark:text-emerald-300 ring-2 ring-emerald-500/40";
                } else if (isSelected) {
                  btnStyle = "bg-rose-100 dark:bg-rose-500/20 border-rose-500 text-rose-950 dark:text-rose-300 ring-2 ring-rose-500/40";
                } else {
                  btnStyle = "bg-slate-100 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 text-slate-500 opacity-40";
                }
              }

              return (
                <button
                  key={`${currentRound}-${i}-${opt}`}
                  type="button"
                  disabled={isAnswered}
                  onClick={() => handleSelectOption(opt)}
                  className={`p-4 rounded-2xl border text-xs sm:text-sm font-bold text-left transition-all duration-200 cursor-pointer shadow-md flex items-center justify-between gap-2 ${btnStyle}`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-950/90 text-indigo-700 dark:text-indigo-300 border border-slate-300 dark:border-slate-700 shrink-0 font-bold">
                      [{i + 1}]
                    </span>
                    <span className="truncate">{opt}</span>
                  </div>
                  {isAnswered && isCorrect && <Check className="w-4 h-4 text-emerald-400 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Canlı Liderlik Tablosu (Yalnızca Canlı Odada) */}
        {isLiveRoom && (
          <aside className="lg:col-span-4 rounded-3xl bg-white dark:bg-slate-900/90 border border-slate-300 dark:border-slate-800 p-4 shadow-xl space-y-3 self-stretch flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
              <div className="flex items-center gap-2">
                <Trophy className="w-4 h-4 text-amber-500" />
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-100">
                  {t("label_live_leaderboard", "Canlı Sıralama")}
                </h4>
              </div>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                {podiumParticipants.length}
              </span>
            </div>

            <div className="space-y-2 flex-1 overflow-y-auto max-h-[360px]">
              {podiumParticipants.map((p) => {
                const initial = (p.name || "O").trim().charAt(0).toUpperCase();
                return (
                  <div
                    key={p.id}
                    className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 transition ${
                      p.isCurrentUser
                        ? "bg-indigo-50 dark:bg-indigo-500/15 border-indigo-400/60"
                        : "bg-slate-50 dark:bg-slate-950/70 border-slate-200 dark:border-slate-800"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-5 h-5 rounded-lg flex items-center justify-center text-[10px] font-black font-mono shrink-0 ${
                          p.rank === 1
                            ? "bg-amber-400 text-slate-950"
                            : p.rank === 2
                            ? "bg-slate-300 text-slate-950"
                            : p.rank === 3
                            ? "bg-amber-700 text-white"
                            : "bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
                        }`}
                      >
                        {p.rank}
                      </span>
                      {p.avatarUrl ? (
                        <img
                          src={p.avatarUrl}
                          alt={p.name}
                          className="w-6 h-6 rounded-full object-cover border border-slate-300 dark:border-slate-700 shrink-0"
                        />
                      ) : (
                        <span className="w-6 h-6 rounded-full bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30 flex items-center justify-center text-[10px] font-black shrink-0">
                          {initial}
                        </span>
                      )}
                      <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {p.name}
                      </span>
                      {p.isHost && (
                        <span className="px-1.5 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-[9px] font-black text-amber-600 dark:text-amber-300 shrink-0 inline-flex items-center gap-0.5">
                          <Crown className="w-2.5 h-2.5" />
                          Host
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-xs font-black text-amber-700 dark:text-amber-400 shrink-0">
                      {p.score}
                    </span>
                  </div>
                );
              })}
            </div>
          </aside>
        )}
      </div>

      {/* 3. Canlı Odada Maç Sonu: Önce Sandık -> Sonra Podyum; Solo Modda GameOverScreen */}
      {gameOver && isLiveRoom && livePhase === "chest" && (
        <EndOfMatchChestModal
          isOpen={true}
          sessionId={stableSessionId}
          gameTitle={t("game_speed_over_title", "⚡ Hızlı Kombo")}
          rank={podiumParticipants.find((p) => p.id === currentUserId)?.rank || 1}
          score={score}
          correctCount={correctCount}
          totalQuestions={totalRounds}
          userId={currentUserId}
          onContinueToPodium={() => setLivePhase("podium")}
        />
      )}

      {gameOver && isLiveRoom && livePhase === "podium" && (
        <ClassroomPodiumModal
          isOpen={true}
          onClose={onClose}
          sessionId={stableSessionId}
          roomCode={normalizedRoomCode || undefined}
          gameTitle={t("game_speed_over_title", "⚡ Hızlı Kombo")}
          currentUserRank={
            podiumParticipants.find((p) => p.id === currentUserId)?.rank || 1
          }
          currentUserId={currentUserId}
          currentUserName={currentUserName}
          participants={podiumParticipants}
        />
      )}

      {gameOver && !isLiveRoom && (
        <>
          <GameOverScreen
            gameTitle={t("game_speed_over_title", "⚡ Hızlı Kombo")}
            deckTitle={resolvedDeckTitle}
            score={score}
            accuracyPercent={Math.round((correctCount / totalRounds) * 100)}
            awardedXP={Math.max(40, score)}
            awardedGold={Math.max(15, Math.round(score * 0.35))}
            streakCount={maxCombo}
            mistakes={sessionMistakes}
            onPlayAgain={resetGame}
            onBackToArena={onClose}
            onViewPodium={() => setShowPodium(true)}
          />
          {showPodium && (
            <ClassroomPodiumModal
              isOpen={showPodium}
              onClose={() => setShowPodium(false)}
              sessionId={stableSessionId}
              roomCode={normalizedRoomCode || undefined}
              gameTitle={t("game_speed_over_title", "⚡ Hızlı Kombo")}
              currentUserRank={
                podiumParticipants.find((p) => p.id === currentUserId)?.rank || 1
              }
              currentUserId={currentUserId}
              currentUserName={currentUserName}
              participants={podiumParticipants}
            />
          )}
        </>
      )}

      {/* 4. 3 Kapalı Gizemli Sandık Modalı (Yalnızca Solo Modda) */}
      {!isLiveRoom && (
        <MysteryChestModal
          isOpen={isMysteryOpen}
          streak={combo}
          onClose={() => setIsMysteryOpen(false)}
          onClaimReward={(reward: MysteryReward) => {
            if (reward.multiplier) {
              setMysteryBuff(reward.multiplier);
              setMysteryBuffCount(reward.buffQuestions || 3);
            }
          }}
        />
      )}
    </div>
  );
}
