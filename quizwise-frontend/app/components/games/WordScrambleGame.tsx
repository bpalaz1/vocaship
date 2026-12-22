"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import confetti from "canvas-confetti";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { Sparkles, Trophy, X, RotateCcw, Check, HelpCircle, ArrowRight, Volume2, VolumeX, Crown } from "lucide-react";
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
import { playArenaSound } from "../../utils/soundEffects";
import { API_BASE } from "../../config";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { useProfile } from "../../context/ProfileContext";
import { supabase } from "../../utils/supabaseClient";
import { normalizePinCode } from "../../utils/pinCodes";

export interface WordScrambleGameProps {
  cards: Array<{ word: string; meaning: string; phonetic?: string }>;
  deckTitle?: string;
  roomCode?: string;
  isHost?: boolean;
  initialPlayers?: Array<{ id: string; name: string; avatarUrl?: string; isHost?: boolean }>;
  onStandingsChange?: (standings: PodiumParticipant[]) => void;
  onClose: () => void;
  onAwardXP?: (xp: number, label: string) => void;
  onAwardGold?: (gold: number) => void;
}

export default function WordScrambleGame({
  cards,
  deckTitle,
  roomCode,
  isHost = false,
  initialPlayers = [],
  onStandingsChange,
  onClose,
  onAwardXP,
  onAwardGold,
}: WordScrambleGameProps) {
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
  const [correctCount, setCorrectCount] = useState(0);

  const currentUserName =
    userProfile?.full_name ||
    userProfile?.username ||
    user?.fullName ||
    user?.username ||
    t("lb_you", "Sen");
  const currentUserId =
    (user?.id || userProfile?.id || "").trim() || currentUserName.trim().toLowerCase();
  const currentUserAvatarUrl = String(userProfile?.avatar_url || "").trim();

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

  const [currentRound, setCurrentRound] = useState(0);
  const [score, setScore] = useState(0);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [isAnswered, setIsAnswered] = useState(false);
  const [isWrong, setIsWrong] = useState(false);
  const [gameOver, setGameOver] = useState(false);
  const [hintRevealed, setHintRevealed] = useState(false);
  const [streak, setStreak] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isMysteryOpen, setIsMysteryOpen] = useState(false);
  const [mysteryBuff, setMysteryBuff] = useState(1.0);
  const [mysteryBuffCount, setMysteryBuffCount] = useState(0);
  const [sessionMistakes, setSessionMistakes] = useState<GameMistakeItem[]>([]);

  // Oyun başında 1 kez karıştırılan tekrarsız kelime kuyruğu
  const validCards = useMemo(
    () => (cards || []).filter((c) => c?.word?.trim() && c?.meaning?.trim()),
    [cards]
  );
  const deckSignature = useMemo(
    () => validCards.map((c) => `${c.word.trim().toLowerCase()}:${c.meaning.trim().toLowerCase()}`).join("|"),
    [validCards]
  );
  const [questionQueue, setQuestionQueue] = useState<Array<{ word: string; meaning: string; phonetic?: string }>>([]);

  useEffect(() => {
    const base = validCards.length > 0 ? validCards : cards;
    const shuffled = [...base];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    setQuestionQueue(shuffled);
    setCurrentRound(0);
    setSelectedIndices([]);
    setIsAnswered(false);
    setIsWrong(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deckSignature]);

  // Canlı odada Realtime & Backend skor senkronu
  useEffect(() => {
    if (!isLiveRoom || !currentUserId) return;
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
  }, [isLiveRoom, currentUserId, currentUserName, currentUserAvatarUrl, isHost, score]);

  useEffect(() => {
    if (!isLiveRoom || !normalizedRoomCode || !currentUserId) return;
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
  }, [isLiveRoom, normalizedRoomCode, currentUserId]);

  useEffect(() => {
    if (!isLiveRoom || !normalizedRoomCode || gameOver) return;
    let cancelled = false;
    const syncFromBackend = async () => {
      try {
        const res = await fetch(
          `${API_BASE}/api/v1/gamification/lobby/${encodeURIComponent(normalizedRoomCode)}`,
          { cache: "no-store" }
        );
        if (!res.ok || cancelled) return;
        const data = await res.json();
        const remotePlayers = Array.isArray(data?.players) ? data.players : [];
        const scores = Array.isArray(data?.scores) ? data.scores : [];
        setRoomScoresMap((prev) => {
          const next = { ...prev };
          for (const p of remotePlayers) {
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
  }, [isLiveRoom, normalizedRoomCode, currentUserId, gameOver]);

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
    if (isLiveRoom && onStandingsChange) {
      onStandingsChange(podiumParticipants);
    }
  }, [isLiveRoom, podiumParticipants, onStandingsChange]);

  const totalRounds = isLiveRoom
    ? Math.max(1, questionQueue.length)
    : Math.min(8, Math.max(4, questionQueue.length || cards.length));
  const activeCard =
    (isLiveRoom
      ? questionQueue[currentRound]
      : questionQueue[currentRound % Math.max(1, questionQueue.length)]) ||
    cards[currentRound % Math.max(1, cards.length)] || {
      word: "mitigate",
      meaning: "Hafifletmek, etkisini azaltmak",
    };

  const targetWordUpper = activeCard.word.trim().toUpperCase();

  // Harfleri karıştır
  const scrambledLetters = useMemo(() => {
    const letters = targetWordUpper.split("");
    // Basit deterministik veya rastgele karıştırma (orijinalinden farklı olmalı)
    let shuffled = [...letters];
    let attempts = 0;
    while (attempts < 5 && shuffled.join("") === targetWordUpper && letters.length > 1) {
      shuffled = shuffled.sort(() => 0.5 - Math.random());
      attempts++;
    }
    return shuffled;
  }, [currentRound, targetWordUpper]);

  // Klavyeden harf girişini dinle
  useEffect(() => {
    if (gameOver || isAnswered) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Backspace") {
        e.preventDefault();
        setSelectedIndices((prev) => prev.slice(0, -1));
        setIsWrong(false);
      } else if (e.key.length === 1 && /[a-zA-Z]/.test(e.key)) {
        const char = e.key.toUpperCase();
        // Henüz seçilmemiş indeksler arasında bu harfi ara
        const availableIdx = scrambledLetters.findIndex(
          (letter, idx) => letter === char && !selectedIndices.includes(idx)
        );
        if (availableIdx !== -1) {
          handleSelectLetter(availableIdx);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [gameOver, isAnswered, scrambledLetters, selectedIndices]);

  const handleSelectLetter = (idx: number) => {
    if (selectedIndices.includes(idx) || isAnswered) return;
    const next = [...selectedIndices, idx];
    setSelectedIndices(next);
    setIsWrong(false);

    // Eğer tüm harfler seçildiyse doğruluğu kontrol et
    if (next.length === scrambledLetters.length) {
      const spelled = next.map((i) => scrambledLetters[i]).join("");
      if (spelled === targetWordUpper) {
        // DOĞRU
        setIsAnswered(true);
        const nextStreak = streak + 1;
        setStreak(nextStreak);
        if (nextStreak % 5 === 0) {
          playArenaSound("milestone", soundEnabled);
        } else {
          playArenaSound("correct", soundEnabled);
        }

        // Ortak Oyunlaştırma Motoru: Azalan verim, CEFR & Kombo Çarpanı
        const reward = calculateWordReward({
          word: activeCard.word,
          streak: nextStreak,
          isCorrect: true,
          isFinalQuestion: currentRound + 1 >= totalRounds,
          activeBuffMultiplier: mysteryBuff,
        });

        if (mysteryBuffCount > 0) {
          const nextRem = mysteryBuffCount - 1;
          setMysteryBuffCount(nextRem);
          if (nextRem <= 0) setMysteryBuff(1.0);
        }

        const nextScore = score + reward.totalXP;
        const nextCorrect = correctCount + 1;
        setScore(nextScore);
        setCorrectCount(nextCorrect);

        if (isLiveRoom) {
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
        } else {
          confetti({ particleCount: 40, spread: 60 });
          if (onAwardXP) onAwardXP(reward.totalXP, t("game_scramble_xp_lbl", "Harf Avı Doğru Kelime"));
          if (reward.totalGold > 0 && onAwardGold) onAwardGold(reward.totalGold);

          // Her 3 doğru seride 3 Gizemli Sandık Aç (Yalnızca Solo Modda)
          if (shouldTriggerMysteryChest(nextStreak)) {
            setTimeout(() => setIsMysteryOpen(true), 400);
          }
        }

        setTimeout(() => {
          if (currentRound + 1 >= totalRounds) {
            if (isLiveRoom) {
              setLivePhase("chest");
            }
            setGameOver(true);
          } else {
            setCurrentRound((prev) => prev + 1);
            setSelectedIndices([]);
            setIsAnswered(false);
            setHintRevealed(false);
          }
        }, isLiveRoom ? 750 : 1200);
      } else {
        // YANLIŞ
        setIsWrong(true);
        setStreak(0);
        playArenaSound("wrong", soundEnabled);

        if (activeCard) {
          setSessionMistakes((prev) => {
            if (prev.some((m) => m.word.toLowerCase() === activeCard.word.toLowerCase())) return prev;
            return [
              ...prev,
              { word: activeCard.word, meaning: activeCard.meaning, phonetic: activeCard.phonetic },
            ];
          });

          saveArenaMistake({
            word: activeCard.word,
            meaning: activeCard.meaning,
            phonetic: activeCard.phonetic,
            gameType: "word_scramble",
          });
        }

        setTimeout(() => {
          if (isLiveRoom) {
            if (currentRound + 1 >= totalRounds) {
              setLivePhase("chest");
              setGameOver(true);
            } else {
              setCurrentRound((prev) => prev + 1);
              setSelectedIndices([]);
              setIsAnswered(false);
              setIsWrong(false);
              setHintRevealed(false);
            }
          } else {
            setSelectedIndices([]);
            setIsWrong(false);
          }
        }, 800);
      }
    }
  };

  const handleRemoveLetter = (selectedIndexToRemove: number) => {
    if (isAnswered) return;
    setSelectedIndices((prev) => prev.filter((_, i) => i !== selectedIndexToRemove));
    setIsWrong(false);
  };

  const currentSpelled = selectedIndices.map((i) => scrambledLetters[i]).join("");

  if (gameOver) {
    if (isLiveRoom && livePhase === "chest") {
      return (
        <EndOfMatchChestModal
          isOpen={true}
          sessionId={normalizedRoomCode}
          gameTitle={t("game_scramble_over_title", "🔤 Harf Avı (Word Scramble)")}
          rank={podiumParticipants.find((p) => p.id === currentUserId)?.rank || 1}
          score={score}
          correctCount={correctCount}
          totalQuestions={totalRounds}
          userId={currentUserId}
          onContinueToPodium={() => setLivePhase("podium")}
        />
      );
    }

    if (isLiveRoom && livePhase === "podium") {
      return (
        <ClassroomPodiumModal
          isOpen={true}
          onClose={onClose}
          sessionId={normalizedRoomCode}
          roomCode={normalizedRoomCode}
          gameTitle={t("game_scramble_over_title", "🔤 Harf Avı (Word Scramble)")}
          currentUserRank={
            podiumParticipants.find((p) => p.id === currentUserId)?.rank || 1
          }
          currentUserId={currentUserId}
          currentUserName={currentUserName}
          participants={podiumParticipants}
        />
      );
    }

    return (
      <GameOverScreen
        gameTitle={t("game_scramble_over_title", "🔤 Harf Avı (Word Scramble)")}
        deckTitle={resolvedDeckTitle}
        score={score}
        awardedXP={Math.max(50, score)}
        awardedGold={Math.max(20, Math.round(score * 0.4))}
        streakCount={streak}
        mistakes={sessionMistakes}
        onPlayAgain={() => {
          setCurrentRound(0);
          setScore(0);
          setStreak(0);
          setSelectedIndices([]);
          setIsAnswered(false);
          setGameOver(false);
          setHintRevealed(false);
          setSessionMistakes([]);
        }}
        onBackToArena={onClose}
      />
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#dce3ec] text-slate-900 dark:bg-slate-950 dark:text-slate-100 flex flex-col justify-between p-4 sm:p-6 pb-24 overflow-y-auto overflow-x-hidden select-none animate-in fade-in">
      {/* Üst Bar */}
      <div className="max-w-4xl w-full mx-auto flex items-center justify-between pb-4 border-b border-slate-300 dark:border-slate-800">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-emerald-100 border border-emerald-300 text-emerald-700 dark:bg-emerald-500/15 dark:border-emerald-500/30 flex items-center justify-center dark:text-emerald-400 font-bold shrink-0">
            🔤
          </div>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white truncate">
              {t("game_scramble_title", "Harf Avı (Word Scramble)")}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 font-mono truncate">
              {resolvedDeckTitle} • {t("game_word_of", "Kelime {cur} / {total}", { cur: currentRound + 1, total: totalRounds })}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <div className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 text-xs font-mono font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5 whitespace-nowrap">
            <Trophy className="w-4 h-4 text-amber-500 dark:text-amber-400" />
            <span>{score} {t("game_points_unit", "Puan")}</span>
          </div>

          <button
            type="button"
            onClick={() => setSoundEnabled(!soundEnabled)}
            className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white transition cursor-pointer"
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
            className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white transition cursor-pointer"
            title={t("game_exit", "Oyundan Çık")}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* 5 Kademeli Seri Çubuğu (Yalnızca Solo Modda) */}
      {!isLiveRoom && (
        <div className="max-w-4xl w-full mx-auto pt-3">
          <StreakMilestoneBar streak={streak} />
        </div>
      )}

      {/* Orta Çalışma Sahnesi (+ Canlı Odada Sağ Canlı Sıralama) */}
      <div className={`${isLiveRoom ? "max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-5 items-center" : "max-w-2xl flex flex-col items-center justify-center"} w-full mx-auto flex-1 py-6`}>
        <div className={`${isLiveRoom ? "lg:col-span-8" : "w-full"} flex flex-col items-center justify-center space-y-8`}>
          {/* Anlam / İpucu Kartı */}
          <div className="w-full p-6 rounded-3xl bg-white dark:bg-slate-900/90 border border-slate-300 dark:border-slate-800 text-center space-y-2 shadow-xl">
            <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              {isLiveRoom
                ? `${language === "tr" ? "Soru" : "Question"} ${Math.min(currentRound + 1, totalRounds)} / ${totalRounds} • ${t("game_meaning_def_hdr", "Anlam & Tanım")}`
                : t("game_meaning_def_hdr", "Anlam & Tanım")}
            </span>
            <h3 className="text-slate-900 font-extrabold text-xl sm:text-2xl dark:text-white">
              &quot;{activeCard.meaning}&quot;
            </h3>
            {hintRevealed && activeCard.phonetic && (
              <p className="text-xs font-mono text-slate-600 font-medium dark:text-slate-400">
                {t("game_pronunciation_lbl", "Telaffuz:")} {activeCard.phonetic}
              </p>
            )}
          </div>

          {/* Dizilen Harfler (Cevap Yuvası) */}
          <div className="flex flex-col items-center space-y-3">
            <div className="flex flex-wrap items-center justify-center gap-2 min-h-[64px]">
              {targetWordUpper.split("").map((_, i) => {
                const letter = currentSpelled[i] || "";
                return (
                  <div
                    key={i}
                    onClick={() => {
                      if (letter) handleRemoveLetter(i);
                    }}
                    className={`w-12 h-14 sm:w-14 sm:h-16 rounded-2xl flex items-center justify-center text-xl sm:text-2xl font-black font-mono transition-all cursor-pointer ${
                      isAnswered
                        ? "bg-emerald-600 text-white border-2 border-emerald-400 shadow-lg shadow-emerald-600/40"
                        : isWrong
                        ? "bg-rose-950 text-rose-300 border-2 border-rose-500 animate-shake"
                        : letter
                        ? "bg-indigo-600 text-white border-2 border-indigo-400 shadow-md shadow-indigo-600/30"
                        : "bg-white border-2 border-dashed border-indigo-300 text-slate-900 dark:bg-slate-900/80 dark:border-slate-700 dark:text-white"
                    }`}
                  >
                    {letter}
                  </div>
                );
              })}
            </div>

            <span className="text-xs text-slate-600 font-medium dark:text-slate-400">
              {t("game_scramble_hint_keys", "Harfleri tıklayarak veya klavyenizden yazarak dizin")}
            </span>
          </div>

          {/* Karışık Harf Butonları */}
          <div className="flex flex-wrap items-center justify-center gap-2.5 max-w-lg">
            {scrambledLetters.map((letter, idx) => {
              const isUsed = selectedIndices.includes(idx);
              return (
                <button
                  key={idx}
                  type="button"
                  disabled={isUsed || isAnswered}
                  onClick={() => handleSelectLetter(idx)}
                  className={`w-12 h-12 sm:w-14 sm:h-14 rounded-2xl text-lg sm:text-xl font-black font-mono flex items-center justify-center transition-all cursor-pointer ${
                    isUsed
                      ? "opacity-25 bg-slate-200 dark:bg-slate-900 border border-slate-300 dark:border-slate-800 text-slate-500 dark:text-slate-600 cursor-not-allowed scale-95"
                      : "bg-white hover:bg-emerald-50 border-2 border-slate-300 hover:border-emerald-500 text-slate-900 dark:bg-slate-900 dark:hover:bg-emerald-600/30 dark:border-slate-700 dark:hover:border-emerald-400 dark:text-white shadow-md active:scale-95"
                  }`}
                >
                  {letter}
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
                        ? "bg-emerald-50 dark:bg-emerald-500/15 border-emerald-400/60"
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
                        <span className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 flex items-center justify-center text-[10px] font-black shrink-0">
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

      {/* Alt Kontrol & İpucu */}
      <div className="max-w-4xl w-full mx-auto flex items-center justify-between pt-4 border-t border-slate-300 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
        <button
          type="button"
          onClick={() => setSelectedIndices([])}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-semibold dark:bg-slate-900 dark:hover:bg-slate-800 dark:border-slate-800 dark:text-slate-300 transition cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>{t("btn_reset", "Sıfırla")}</span>
        </button>

        <button
          type="button"
          onClick={() => setHintRevealed(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 font-semibold dark:bg-slate-900 dark:hover:bg-slate-800 dark:text-amber-300 dark:border-amber-500/30 transition cursor-pointer"
        >
          <HelpCircle className="w-3.5 h-3.5" />
          <span>{t("game_show_hint", "İpucu Göster")}</span>
        </button>
      </div>

      {/* 3 Kapalı Gizemli Sandık Modalı (Yalnızca Solo Modda) */}
      {!isLiveRoom && (
        <MysteryChestModal
          isOpen={isMysteryOpen}
          streak={streak}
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
