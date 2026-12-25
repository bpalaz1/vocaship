"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import confetti from "canvas-confetti";
import type { RealtimeChannel } from "@supabase/supabase-js";
import {
  Trophy,
  Sparkles,
  Timer,
  Check,
  X,
  RotateCcw,
  ArrowRight,
  Flame,
  Zap,
  Crown,
  Volume2,
  VolumeX,
  Coins,
  Shield,
  HelpCircle
} from "lucide-react";
import { API_BASE } from "../../config";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { useProfile } from "../../context/ProfileContext";
import { saveArenaMistake } from "../../utils/arenaMistakes";
import {
  calculateWordReward,
  awardGamificationReward,
  getStreakMultiplier,
  getFiveCardMilestoneReward,
} from "../../utils/gamificationEngine";
import { GameMistakeItem } from "./GameOverSummary";
import StreakMilestoneBar from "./StreakMilestoneBar";
import MysteryChestModal, { MysteryReward } from "./MysteryChestModal";
import EndOfMatchChestModal from "./EndOfMatchChestModal";
import ClassroomPodiumModal, { PodiumParticipant } from "./ClassroomPodiumModal";
import { getEquippedMuseumBuff } from "../../data/museumItems";
import { playArenaSound } from "../../utils/soundEffects";
import { supabase } from "../../utils/supabaseClient";
import { normalizePinCode } from "../../utils/pinCodes";

export interface FlashcardItem {
  id: string;
  word: string;
  phonetic?: string;
  meanings: Array<{ definition: string; translation: string; part_of_speech?: string }>;
  example_sentences?: Array<{ en?: string; tr?: string; target?: string; source?: string; native?: string }>;
  collocations?: string[];
}

export interface GoldQuestGameProps {
  cards: FlashcardItem[];
  deckTitle?: string;
  userName?: string;
  isSoloMode?: boolean;
  roomCode?: string;
  isHost?: boolean;
  initialPlayers?: Array<{ id: string; name: string; avatarUrl?: string; isHost?: boolean }>;
  onStandingsChange?: (standings: PodiumParticipant[]) => void;
  onClose: () => void;
  onAwardXP?: (amount: number, label: string) => void;
}

interface Player {
  id: string;
  name: string;
  avatar: string;
  gold: number;
  isUser: boolean;
  color: string;
  recentChange?: number;
}

interface Question {
  card: FlashcardItem;
  prompt: string;
  phonetic?: string;
  options: Array<{
    text: string;
    isCorrect: boolean;
  }>;
}

type GamePhase = "START" | "QUESTION" | "FEEDBACK_WRONG" | "CHEST_SELECT" | "CHEST_REVEAL" | "STEAL_SELECT" | "GAME_OVER";

type ChestRewardType = "gold_25" | "gold_50" | "gold_75" | "gold_100" | "multiplier_2x" | "steal" | "bomb";

interface ChestReward {
  type: ChestRewardType;
  title: string;
  description: string;
  icon: string;
  amount?: number;
}

const FALLBACK_WORDS: FlashcardItem[] = [
  { id: "fb-1", word: "Treasure", meanings: [{ translation: "Hazine", definition: "A quantity of precious metals or gems" }] },
  { id: "fb-2", word: "Adventure", meanings: [{ translation: "Macera", definition: "An unusual and exciting experience" }] },
  { id: "fb-3", word: "Courage", meanings: [{ translation: "Cesaret", definition: "The ability to do something that frightens one" }] },
  { id: "fb-4", word: "Discovery", meanings: [{ translation: "Keşif", definition: "The act of finding something unexpectedly" }] },
  { id: "fb-5", word: "Victory", meanings: [{ translation: "Zafer", definition: "An act of defeating an enemy or opponent" }] },
  { id: "fb-6", word: "Journey", meanings: [{ translation: "Yolculuk", definition: "An act of traveling from one place to another" }] },
  { id: "fb-7", word: "Island", meanings: [{ translation: "Ada", definition: "A piece of land surrounded by water" }] },
  { id: "fb-8", word: "Compass", meanings: [{ translation: "Pusula", definition: "An instrument containing a magnetized pointer" }] }
];

export default function GoldQuestGame({
  cards,
  deckTitle,
  userName,
  isSoloMode = true,
  roomCode,
  isHost = false,
  initialPlayers = [],
  onStandingsChange,
  onClose,
  onAwardXP
}: GoldQuestGameProps) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const { userProfile } = useProfile();
  const resolvedDeckTitle = deckTitle || t("game_default_deck", "Kelime Destesi");
  const normalizedRoomCode = useMemo(
    () => (roomCode ? normalizePinCode(roomCode, "GAM").trim().toUpperCase() : ""),
    [roomCode]
  );
  const isLiveRoom = Boolean(normalizedRoomCode);
  const effectiveSoloMode = !isLiveRoom && isSoloMode;
  const currentUserName =
    userName ||
    userProfile?.full_name ||
    userProfile?.username ||
    user?.fullName ||
    user?.username ||
    t("lb_you", "Sen");
  const currentUserId =
    (user?.id || userProfile?.id || "").trim() || currentUserName.trim().toLowerCase();
  const currentUserAvatarUrl = String(userProfile?.avatar_url || "").trim();
  const resolvedUserName = currentUserName;

  // Aktif kelimeler havuzu
  const pool = useMemo(() => {
    const valid = cards && cards.length >= 2 ? cards : FALLBACK_WORDS;
    return valid;
  }, [cards]);

  const deckSignature = useMemo(
    () => pool.map((c) => `${c.id || ""}:${(c.word || "").trim().toLowerCase()}`).join("|"),
    [pool]
  );

  // Canlı odada her kelime yalnızca 1 kez çıkar (oyun başında 1 kez karıştırılır)
  const [questionQueue, setQuestionQueue] = useState<FlashcardItem[]>(() => pool);
  const [livePhase, setLivePhase] = useState<"playing" | "chest" | "podium">("playing");
  const [liveScore, setLiveScore] = useState(0);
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
  const initialTimerSeconds = equippedBuff?.type === "extra_time" ? 182 : 180;

  // Ses Durumu
  const [soundEnabled, setSoundEnabled] = useState(true);

  // Oyun Durumları
  const [phase, setPhase] = useState<GamePhase>(isLiveRoom ? "QUESTION" : "START");
  const [timeLeft, setTimeLeft] = useState(initialTimerSeconds); // 3 dakika (+2s buff varsa 182s)
  const [isMysteryOpen, setIsMysteryOpen] = useState(false);
  const [mysteryBuff, setMysteryBuff] = useState(1.0);
  const [mysteryBuffCount, setMysteryBuffCount] = useState(0);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [currentQuestion, setCurrentQuestion] = useState<Question | null>(null);
  const [selectedOptionIdx, setSelectedOptionIdx] = useState<number | null>(null);
  const [stats, setStats] = useState({ correct: 0, wrong: 0, goldEarned: 0 });
  const [streak, setStreak] = useState(0);
  const [maxStreak, setMaxStreak] = useState(0);
  const [personalBestGold, setPersonalBestGold] = useState<number>(() => {
    if (typeof window !== "undefined") {
      try {
        const { getScopedKey } = require("../../utils/userStorage");
        const saved = parseInt(localStorage.getItem(getScopedKey("vocaship_gold_quest_best")) || "0", 10);
        return isNaN(saved) ? 0 : saved;
      } catch {
        return 0;
      }
    }
    return 0;
  });
  const [sessionMistakes, setSessionMistakes] = useState<GameMistakeItem[]>([]);
  const [compensatedWords, setCompensatedWords] = useState<Record<string, boolean>>({});
  const [activeSpeakingWord, setActiveSpeakingWord] = useState<string | null>(null);

  // Canlı Sınıf Arkadaşları (Yalnızca çok oyunculu modda kullanılır)
  const [players, setPlayers] = useState<Player[]>(
    isSoloMode
      ? [{ id: "user", name: resolvedUserName, avatar: "🤠", gold: 0, isUser: true, color: "from-amber-500 to-yellow-400" }]
      : [
          { id: "user", name: resolvedUserName, avatar: "🤠", gold: 0, isUser: true, color: "from-amber-500 to-yellow-400" },
          { id: "p1", name: "Zeynep", avatar: "👩‍🎓", gold: 130, isUser: false, color: "from-purple-500 to-indigo-500" },
          { id: "p2", name: "Can", avatar: "🧑‍🚀", gold: 110, isUser: false, color: "from-blue-500 to-cyan-500" },
          { id: "p3", name: "Defne", avatar: "👩‍🎨", gold: 85, isUser: false, color: "from-emerald-500 to-teal-500" },
          { id: "p4", name: "Emir", avatar: "🧑‍💻", gold: 70, isUser: false, color: "from-rose-500 to-orange-500" }
        ]
  );

  // Canlı Olay Akışı (Ticker)
  const [activityFeed, setActivityFeed] = useState<string[]>([]);

  // Sandık Durumu
  const [selectedChestIdx, setSelectedChestIdx] = useState<number | null>(null);
  const [chestRewards, setChestRewards] = useState<ChestReward[]>([]);
  const [activeReward, setActiveReward] = useState<ChestReward | null>(null);
  const [stealVictim, setStealVictim] = useState<Player | null>(null);

  // Ses Efektleri (Web Audio API)
  const playSound = (type: "correct" | "wrong" | "chest" | "gold" | "bomb" | "steal" | "gameover") => {
    if (!soundEnabled || typeof window === "undefined") return;
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      const now = ctx.currentTime;
      if (type === "correct") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(523.25, now); // C5
        osc.frequency.setValueAtTime(659.25, now + 0.1); // E5
        osc.frequency.setValueAtTime(783.99, now + 0.2); // G5
        gain.gain.setValueAtTime(0.2, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
        osc.start(now);
        osc.stop(now + 0.4);
      } else if (type === "wrong") {
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.setValueAtTime(164.81, now + 0.15);
        gain.gain.setValueAtTime(0.2, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
        osc.start(now);
        osc.stop(now + 0.35);
      } else if (type === "chest" || type === "gold") {
        osc.type = "triangle";
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.25);
        gain.gain.setValueAtTime(0.25, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
        osc.start(now);
        osc.stop(now + 0.35);
      } else if (type === "bomb") {
        osc.type = "square";
        osc.frequency.setValueAtTime(130, now);
        osc.frequency.exponentialRampToValueAtTime(40, now + 0.4);
        gain.gain.setValueAtTime(0.3, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
        osc.start(now);
        osc.stop(now + 0.4);
      } else if (type === "steal") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(600, now);
        osc.frequency.setValueAtTime(900, now + 0.1);
        osc.frequency.setValueAtTime(750, now + 0.2);
        gain.gain.setValueAtTime(0.25, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
        osc.start(now);
        osc.stop(now + 0.4);
      } else if (type === "gameover") {
        osc.type = "triangle";
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.setValueAtTime(554.37, now + 0.15);
        osc.frequency.setValueAtTime(659.25, now + 0.3);
        osc.frequency.setValueAtTime(880, now + 0.45);
        gain.gain.setValueAtTime(0.3, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
        osc.start(now);
        osc.stop(now + 0.8);
      }
    } catch (e) {
      // Audio context might be restricted before user gesture
    }
  };

  // Soru Üretici (Canlı odada tekrarsız questionQueue kullanır, solo modda pool)
  const buildQuestionFromCard = (card: FlashcardItem): Question => {
    const wordLower = (card.word || "").trim().toLowerCase();

    // Fallback sözlük
    const quickDict: Record<string, string> = {
      animal: "hayvan",
      dog: "köpek",
      cat: "kedi",
      apple: "elma",
      orange: "portakal, turuncu",
      routine: "rutin, alışılmış düzen",
      repair: "tamir etmek, onarmak",
      squirrel: "sincap",
      pocket: "cep",
      cacophonous: "kulak tırmalayıcı, ahenksiz",
      mitigate: "hafifletmek, azaltmak",
      ubiquitous: "her yerde bulunan, yaygın",
      ephemeral: "geçici, kısa ömürlü",
      resilient: "dirençli, dayanıklı",
      detrimental: "zararlı, hasar verici",
      treasure: "hazine",
      adventure: "macera",
      courage: "cesaret",
      discovery: "keşif",
      victory: "zafer",
      journey: "yolculuk",
      island: "ada",
      compass: "pusula"
    };

    let rawMeaning = (card.meanings?.[0]?.translation || card.meanings?.[0]?.definition || "").trim();
    if (!rawMeaning || rawMeaning.toLowerCase() === wordLower) {
      rawMeaning = quickDict[wordLower] || rawMeaning || "Anlam";
    }
    const correctMeaning = rawMeaning;

    // Diğer kartlardan benzersiz yanlış şıklar üret
    const otherCards = pool.filter((c) => c.id !== card.id && (c.word || "").trim().toLowerCase() !== wordLower);
    const shuffledOthers = [...otherCards].sort(() => 0.5 - Math.random());

    const wrongOptions: string[] = [];
    const seen = new Set<string>([correctMeaning.toLowerCase(), wordLower]);
    for (const c of shuffledOthers) {
      if (wrongOptions.length >= 3) break;
      const cLower = (c.word || "").trim().toLowerCase();
      let m = (c.meanings?.[0]?.translation || c.meanings?.[0]?.definition || "").trim();
      if (!m || m.toLowerCase() === cLower) {
        m = quickDict[cLower] || m;
      }
      if (m && !seen.has(m.toLowerCase())) {
        seen.add(m.toLowerCase());
        wrongOptions.push(m);
      }
    }

    while (wrongOptions.length < 3) {
      const genericDummies = ["Hazine", "Pusula", "Yolculuk", "Ada", "Kaptan", "Harita", "Elma", "Zafer", "Macera"];
      const dummy = genericDummies[Math.floor(Math.random() * genericDummies.length)];
      if (!seen.has(dummy.toLowerCase())) {
        seen.add(dummy.toLowerCase());
        wrongOptions.push(dummy);
      }
    }

    const options = [
      { text: correctMeaning, isCorrect: true },
      ...wrongOptions.map((text) => ({ text, isCorrect: false }))
    ].sort(() => 0.5 - Math.random());

    return {
      card,
      prompt: card.word,
      phonetic: card.phonetic,
      options
    };
  };

  const generateQuestion = (idx: number, queueOverride?: FlashcardItem[]): Question => {
    const source = isLiveRoom ? (queueOverride || questionQueue) : pool;
    const card = isLiveRoom
      ? source[Math.min(idx, Math.max(0, source.length - 1))]
      : source[idx % Math.max(1, source.length)];
    return buildQuestionFromCard(card || FALLBACK_WORDS[0]);
  };

  // Canlı odada oyun başında kelime kuyruğunu 1 kez karıştır ve doğrudan ilk soruyu başlat
  useEffect(() => {
    if (!isLiveRoom) return;
    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    setQuestionQueue(shuffled);
    setQuestionIndex(0);
    setSelectedOptionIdx(null);
    setLivePhase("playing");
    setPhase("QUESTION");
    setCurrentQuestion(buildQuestionFromCard(shuffled[0] || FALLBACK_WORDS[0]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLiveRoom, deckSignature]);

  // Canlı odada kullanıcı skoru ve Realtime puan senkronizasyonu
  useEffect(() => {
    if (!isLiveRoom || !currentUserId) return;
    setRoomScoresMap((prev) => ({
      ...prev,
      [currentUserId]: {
        id: currentUserId,
        name: currentUserName,
        avatarUrl: currentUserAvatarUrl,
        score: Math.max(prev[currentUserId]?.score || 0, liveScore),
        isHost: Boolean(isHost || prev[currentUserId]?.isHost),
        isCurrentUser: true,
      },
    }));
  }, [isLiveRoom, currentUserId, currentUserName, currentUserAvatarUrl, isHost, liveScore]);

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
    if (!isLiveRoom || !normalizedRoomCode || livePhase !== "playing") return;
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
  }, [isLiveRoom, normalizedRoomCode, currentUserId, livePhase]);

  const livePodiumParticipants: PodiumParticipant[] = useMemo(() => {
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
      onStandingsChange(livePodiumParticipants);
    }
  }, [isLiveRoom, livePodiumParticipants, onStandingsChange]);

  // Rastgele Sandık Ödülleri Üretici (Pedagojik Kural: Kesinlikle Bomba/Tuzak Yok)
  const rollChestRewards = (): ChestReward[] => {
    const possibleRewards: ChestReward[] = [
      { type: "gold_25", title: t("game_gq_rew_25_t", "+25 Altın"), description: t("game_gq_rew_25_d", "Küçük bir hazine sandığı buldun!"), icon: "💰", amount: 25 },
      { type: "gold_50", title: t("game_gq_rew_50_t", "+50 Altın"), description: t("game_gq_rew_50_d", "Korsan altınları!"), icon: "💎", amount: 50 },
      { type: "gold_75", title: t("game_gq_rew_75_t", "+75 Altın!"), description: t("game_gq_rew_75_d", "Büyük altın sandığı!"), icon: "✨", amount: 75 },
      { type: "gold_100", title: t("game_gq_rew_100_t", "+100 Altın!"), description: t("game_gq_rew_100_d", "Büyük ganimet çantası!"), icon: "👑", amount: 100 },
      { type: "multiplier_2x", title: t("game_gq_rew_2x_t", "2x Çarpan! 🔥"), description: t("game_gq_rew_2x_d", "Tüm altınların 2 katına çıktı!"), icon: "⚡" },
      { type: "steal", title: t("game_gq_rew_steal_t", "Altın Çalma! 🏴‍☠️"), description: t("game_gq_rew_steal_d", "Bir arkadaşının %25 altınını kap!"), icon: "🥷" },
    ];

    // 3 sandık için ağırlıklı rastgele seçim (Kayıpsız pozitif ödüller)
    const getWeighted = (): ChestReward => {
      const r = Math.random();
      if (r < 0.28) return possibleRewards[0]; // +25
      if (r < 0.55) return possibleRewards[1]; // +50
      if (r < 0.72) return possibleRewards[2]; // +75
      if (r < 0.88) return possibleRewards[3]; // +100
      if (isSoloMode || r < 0.96) return possibleRewards[4]; // 2x
      return possibleRewards[5]; // Steal (yalnızca çok oyunculu modda)
    };

    return [getWeighted(), getWeighted(), getWeighted()];
  };

  // 5 Saniyelik Hata Telafisi: Web Speech API ile dinle & +15 Telafi Altını kazan
  const handleListenAndCompensate = (item: GameMistakeItem) => {
    const wordKey = item.word.toLowerCase();
    setActiveSpeakingWord(wordKey);

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(item.word);
        utterance.lang = "en-US";
        utterance.rate = 0.85;
        utterance.onend = () => setActiveSpeakingWord(null);
        utterance.onerror = () => setActiveSpeakingWord(null);
        window.speechSynthesis.speak(utterance);
      } catch {
        setActiveSpeakingWord(null);
      }
    } else {
      setTimeout(() => setActiveSpeakingWord(null), 500);
    }

    if (!compensatedWords[wordKey]) {
      setCompensatedWords((prev) => ({ ...prev, [wordKey]: true }));
      awardGamificationReward(0, 15, `🎯 ${t("game_comp_reward_lbl", "Telafi")}: ${item.word}`);
      saveArenaMistake({
        word: item.word,
        meaning: item.meaning,
        phonetic: item.phonetic,
        gameType: "gold_quest_compensated",
      });
    }
  };

  // Oyunu Başlat
  const startGame = () => {
    setPhase("QUESTION");
    setTimeLeft(initialTimerSeconds);
    setStats({ correct: 0, wrong: 0, goldEarned: 0 });
    setStreak(0);
    setMaxStreak(0);
    setPlayers((prev) => prev.map((p) => (p.isUser ? { ...p, gold: 0 } : p)));
    setQuestionIndex(0);
    setCurrentQuestion(generateQuestion(0));
    setSelectedOptionIdx(null);
    setSessionMistakes([]);
  };

  // 3 Dakikalık Geri Sayım Sayacı
  useEffect(() => {
    if (phase === "START" || phase === "GAME_OVER") return;

    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          finishGame();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [phase]);

  // Canlı Sınıf Arkadaşları Simülasyonu (Canlı odada ve solo modda KESİNLİKLE kapalı)
  useEffect(() => {
    if (isLiveRoom || effectiveSoloMode || phase === "START" || phase === "GAME_OVER") return;

    const botInterval = setInterval(() => {
      // Rastgele bir bot seç
      const bots = ["p1", "p2", "p3", "p4"];
      const botId = bots[Math.floor(Math.random() * bots.length)];
      const botAction = Math.random();

      setPlayers((prev) => {
        return prev.map((p) => {
          if (p.id !== botId) return p;

          let delta = 0;
          let actionText = "";

          if (botAction < 0.6) {
            delta = Math.random() < 0.5 ? 25 : 50;
            actionText = t("game_gq_bot_found", "{name} sandıktan +{delta} 💰 buldu!", { name: p.name, delta });
          } else if (botAction < 0.75) {
            delta = 100;
            actionText = t("game_gq_bot_big", "{name} büyük ganimet (+100 💰) kaptı!", { name: p.name });
          } else if (botAction < 0.88) {
            delta = Math.floor(p.gold * 0.5);
            actionText = t("game_gq_bot_2x", "{name} 2x Çarpan buldu! 🔥", { name: p.name });
          } else {
            delta = 35;
            actionText = t("game_gq_bot_myst", "{name} gizemli hazine (+35 💰) buldu! ✨", { name: p.name });
          }

          const newGold = Math.max(0, p.gold + delta);

          if (actionText) {
            setActivityFeed((feed) => [actionText, ...feed.slice(0, 3)]);
          }

          return { ...p, gold: newGold, recentChange: delta };
        });
      });
    }, 4500);

    return () => clearInterval(botInterval);
  }, [phase]);

  // Soruya Yanıt Verme
  const handleAnswer = (optionIdx: number) => {
    if (selectedOptionIdx !== null || !currentQuestion) return;
    setSelectedOptionIdx(optionIdx);

    const isCorrect = currentQuestion.options[optionIdx].isCorrect;

    // CANLI YARIŞMA MODU: Sıfır ara popup/sandık/çalma, her doğru cevaptan anlık puan, her kelime 1 kez
    if (isLiveRoom) {
      const targetWord = currentQuestion.card?.word || currentQuestion.prompt;
      if (isCorrect) {
        const nextCorrect = stats.correct + 1;
        const nextStreak = streak + 1;
        setStats((s) => ({ ...s, correct: nextCorrect }));
        setStreak(nextStreak);
        setMaxStreak((prev) => Math.max(prev, nextStreak));
        playSound("correct");

        const reward = calculateWordReward({
          word: targetWord,
          streak: nextStreak,
          isCorrect: true,
          isFinalQuestion: questionIndex + 1 >= questionQueue.length,
        });
        const pointsEarned = Math.max(50, reward.totalXP);
        const nextTotalScore = liveScore + pointsEarned;
        setLiveScore(nextTotalScore);
        setStats((s) => ({ ...s, goldEarned: s.goldEarned + pointsEarned }));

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
                damage: pointsEarned,
                totalDamage: nextTotalScore,
                totalScore: nextTotalScore,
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
              damage: pointsEarned,
              total_damage: nextTotalScore,
              total_score: nextTotalScore,
              correct_count: nextCorrect,
            }),
          }
        ).catch(() => {});
      } else {
        playSound("wrong");
        setStreak(0);
        setStats((s) => ({ ...s, wrong: s.wrong + 1 }));
        const correctOpt = currentQuestion.options.find((o) => o.isCorrect);
        if (currentQuestion.card) {
          saveArenaMistake({
            word: currentQuestion.card.word,
            meaning: correctOpt ? correctOpt.text : undefined,
            gameType: "gold_quest",
          });
        }
      }

      setTimeout(() => {
        nextQuestion();
      }, isCorrect ? 650 : 800);
      return;
    }

    if (isCorrect) {
      const nextCorrect = stats.correct + 1;
      const nextStreak = streak + 1;
      setStats((s) => ({ ...s, correct: nextCorrect }));
      setStreak(nextStreak);
      setMaxStreak((prev) => Math.max(prev, nextStreak));

      const targetWord = currentQuestion.card?.word || currentQuestion.prompt;
      const milestone = getFiveCardMilestoneReward(nextStreak);
      if (milestone.isMilestone) {
        playArenaSound("milestone", soundEnabled);
      } else {
        playSound("correct");
      }

      calculateWordReward({
        word: targetWord,
        streak: nextStreak,
        isCorrect: true,
        activeBuffMultiplier: mysteryBuff,
      });

      if (mysteryBuffCount > 0) {
        const nextRem = mysteryBuffCount - 1;
        setMysteryBuffCount(nextRem);
        if (nextRem <= 0) setMysteryBuff(1.0);
      }

      if (milestone.isMilestone) {
        const goldBuffed =
          equippedBuff?.type === "bonus_gold"
            ? Math.round(milestone.bonusGold * 1.15)
            : milestone.bonusGold;
        updateUserGold(goldBuffed);
        setStats((s) => ({ ...s, goldEarned: s.goldEarned + goldBuffed }));
        setActivityFeed((feed) => [milestone.milestoneLabel, ...feed.slice(0, 3)]);

        // 5., 10., 15. doğru cevaplarda "Al veya Değiştir" 3 Gizemli Sandık Modalını aç
        setTimeout(() => {
          setIsMysteryOpen(true);
        }, 450);
        return;
      } else {
        setActivityFeed((feed) => [
          `✅ ${t("game_correct_short", "Doğru")} (${milestone.progressInCycle}/5 ${t("game_streak_word", "Seri")}) — ${targetWord}`,
          ...feed.slice(0, 3),
        ]);
      }

      setTimeout(() => {
        nextQuestion();
      }, 650);
    } else {
      playSound("wrong");
      setStreak(0);
      setStats((s) => ({ ...s, wrong: s.wrong + 1 }));
      setPhase("FEEDBACK_WRONG");

      const correctOpt = currentQuestion.options.find((o) => o.isCorrect);
      const missedWord = currentQuestion.card?.word || currentQuestion.prompt;

      setSessionMistakes((prev) => {
        if (prev.some((m) => m.word.toLowerCase() === missedWord.toLowerCase())) return prev;
        return [
          ...prev,
          { word: missedWord, meaning: correctOpt ? correctOpt.text : "" },
        ];
      });

      if (currentQuestion.card) {
        saveArenaMistake({
          word: currentQuestion.card.word,
          meaning: correctOpt ? correctOpt.text : undefined,
          gameType: "gold_quest",
        });
      }

      // Zayıf Nokta Avcısı: Yanlış cevabı zayıf havuzuna aktar
      const cardIdentifier = currentQuestion.card?.id && !currentQuestion.card.id.startsWith("fb-")
        ? currentQuestion.card.id
        : currentQuestion.card?.word;
      if (cardIdentifier) {
        fetch(`${API_BASE}/cards/${encodeURIComponent(cardIdentifier)}/review-result`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ is_correct: false }),
        }).catch((err) => console.warn("Hazine avı zayıf nokta güncelleme uyarısı:", err));
      }

      // 1.5 saniye sonra sıradaki soruya geç
      setTimeout(() => {
        nextQuestion();
      }, 1500);
    }
  };

  // Sıradaki Soru
  const nextQuestion = () => {
    const nextIdx = questionIndex + 1;
    if (isLiveRoom && nextIdx >= questionQueue.length) {
      setLivePhase("chest");
      setPhase("GAME_OVER");
      return;
    }
    setQuestionIndex(nextIdx);
    setCurrentQuestion(generateQuestion(nextIdx));
    setSelectedOptionIdx(null);
    setPhase("QUESTION");
  };

  // Sandık Seçimi
  const handleSelectChest = (chestIdx: number) => {
    if (selectedChestIdx !== null) return;
    setSelectedChestIdx(chestIdx);
    const reward = chestRewards[chestIdx];
    setActiveReward(reward);
    setPhase("CHEST_REVEAL");

    // Ödül mantığını uygula (Kayıpsız pozitif ödüller)
    if (
      reward.type === "gold_25" ||
      reward.type === "gold_50" ||
      reward.type === "gold_75" ||
      reward.type === "gold_100"
    ) {
      playSound("gold");
      const amount = reward.amount || 50;
      updateUserGold(amount);
      setStats((s) => ({ ...s, goldEarned: s.goldEarned + amount }));
    } else if (reward.type === "multiplier_2x") {
      playSound("gold");
      setPlayers((prev) =>
        prev.map((p) => {
          if (!p.isUser) return p;
          const bonus = p.gold === 0 ? 50 : p.gold;
          setStats((s) => ({ ...s, goldEarned: s.goldEarned + bonus }));
          return { ...p, gold: p.gold + bonus, recentChange: bonus };
        })
      );
    } else if (reward.type === "steal") {
      playSound("steal");
      // Steal seçim ekranını aç
      setTimeout(() => {
        setPhase("STEAL_SELECT");
      }, 1000);
    }
  };

  // Kullanıcı Altınını Güncelle
  const updateUserGold = (delta: number) => {
    setPlayers((prev) =>
      prev.map((p) => {
        if (!p.isUser) return p;
        const nextGold = Math.max(0, p.gold + delta);
        if (nextGold > personalBestGold) {
          setPersonalBestGold(nextGold);
          if (typeof window !== "undefined") {
            try {
              const { getScopedKey } = require("../../utils/userStorage");
              localStorage.setItem(getScopedKey("vocaship_gold_quest_best"), String(nextGold));
            } catch {}
          }
        }
        return { ...p, gold: nextGold, recentChange: delta };
      })
    );
  };

  // Altın Çalma (Steal Action)
  const handleStealFromPlayer = (victim: Player) => {
    setStealVictim(victim);
    const stolenAmount = Math.max(20, Math.floor(victim.gold * 0.25));

    playSound("gold");

    // Kurbanın altınını düşür, oyuncuya ekle
    setPlayers((prev) =>
      prev.map((p) => {
        if (p.id === victim.id) {
          return { ...p, gold: Math.max(0, p.gold - stolenAmount), recentChange: -stolenAmount };
        }
        if (p.isUser) {
          return { ...p, gold: p.gold + stolenAmount, recentChange: stolenAmount };
        }
        return p;
      })
    );

    setStats((s) => ({ ...s, goldEarned: s.goldEarned + stolenAmount }));
    setActivityFeed((feed) => [t("game_gq_stole_feed", "{name} oyuncusundan {amt} 💰 çaldın! 🥷", { name: victim.name, amt: stolenAmount }), ...feed.slice(0, 3)]);

    setTimeout(() => {
      setStealVictim(null);
      nextQuestion();
    }, 1400);
  };

  // Oyunu Bitir & Şampiyonluk Podyumu
  const finishGame = () => {
    if (isLiveRoom) {
      setLivePhase("chest");
      setPhase("GAME_OVER");
      return;
    }
    setPhase("GAME_OVER");
    playSound("gameover");

    try {
      confetti({
        particleCount: 120,
        spread: 80,
        origin: { y: 0.6 }
      });
    } catch (e) {}

    // Kullanıcının altınını ve XP kazancını hesapla
    const user = players.find((p) => p.isUser);
    const userGold = user?.gold || 0;

    // Sıralama kontrolü
    const sorted = [...players].sort((a, b) => b.gold - a.gold);
    const rank = sorted.findIndex((p) => p.isUser) + 1;

    let rankBonus = 0;
    if (rank === 1) rankBonus = 35;
    else if (rank === 2) rankBonus = 20;
    else if (rank === 3) rankBonus = 10;

    const baseXP = Math.floor(userGold * 0.15);
    const totalEarnedXP = Math.max(20, baseXP + rankBonus);

    if (onAwardXP) {
      onAwardXP(totalEarnedXP, t("game_gq_xp_label", "🏴‍☠️ Hazine Avı ({rank}. Sıra - +{xp} XP)", { rank, xp: totalEarnedXP }));
    }
  };

  // Sıralı Liderlik Listesi
  const sortedPlayers = useMemo(() => {
    return [...players].sort((a, b) => b.gold - a.gold);
  }, [players]);

  const userRank = useMemo(() => {
    return sortedPlayers.findIndex((p) => p.isUser) + 1;
  }, [sortedPlayers]);

  const userGold = useMemo(() => {
    return players.find((p) => p.isUser)?.gold || 0;
  }, [players]);

  // Klavye Kısayolları (1-2-3-4)
  useEffect(() => {
    if (phase !== "QUESTION" || selectedOptionIdx !== null || !currentQuestion || isMysteryOpen) {
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      const idx = ["1", "2", "3", "4"].indexOf(e.key);
      if (idx !== -1 && currentQuestion.options[idx]) {
        e.preventDefault();
        handleAnswer(idx);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [phase, selectedOptionIdx, currentQuestion, isMysteryOpen]);

  // Süre Formatlayıcı
  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  };

  return (
    <div className="w-full max-w-5xl mx-auto rounded-3xl bg-white dark:bg-slate-950 border border-amber-300 dark:border-amber-500/30 shadow-2xl overflow-hidden flex flex-col relative text-slate-900 dark:text-slate-100 min-h-[640px]">
      {/* Üst Bilgi Barı: Altın/Puan Sayacı, İlerleme, Geri Sayım Sayacı, Ses & Kapat Butonları */}
      <header
        data-theme-preserve="dark"
        className="px-5 py-3.5 bg-gradient-to-r from-slate-900 via-amber-950/40 to-slate-900 border-b border-amber-500/20 flex items-center justify-between gap-3 flex-wrap text-white"
      >
        <div className="flex items-center gap-3">
          {isLiveRoom ? (
            <>
              <div className="px-3.5 py-1.5 rounded-2xl bg-indigo-500/20 border border-indigo-400/40 text-indigo-200 font-mono font-black text-xs sm:text-sm">
                {language === "tr" ? "Soru" : "Question"} {Math.min(questionIndex + 1, questionQueue.length)} / {questionQueue.length}
              </div>
              <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-300 font-black text-sm sm:text-base shadow-inner">
                <Coins className="w-5 h-5 text-amber-400" />
                <span className="font-mono tracking-tight">{liveScore.toLocaleString()} {t("game_points_unit", "Puan")}</span>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-300 font-black text-sm sm:text-base shadow-inner">
                <Coins className="w-5 h-5 text-amber-400 animate-bounce" />
                <span className="font-mono tracking-tight">{t("badge_gold_stat", "{amount} ALTIN", { amount: userGold.toLocaleString() })}</span>
              </div>

              <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800/80 border border-slate-700 text-xs font-bold text-slate-300">
                <Crown className="w-3.5 h-3.5 text-amber-400" />
                <span>{t("badge_rank_stat", "{rank}. Sıra", { rank: userRank })}</span>
              </div>
            </>
          )}
        </div>

        {/* 3 Dakika Geri Sayım Sayacı */}
        <div className="flex items-center gap-2">
          <div
            className={`flex items-center gap-2 px-4 py-1.5 rounded-2xl border font-mono font-bold text-sm sm:text-base ${
              timeLeft <= 30
                ? "bg-rose-500/20 border-rose-500/50 text-rose-300 animate-pulse"
                : "bg-slate-900/90 border-slate-700 text-slate-200"
            }`}
          >
            <Timer className={`w-4 h-4 ${timeLeft <= 30 ? "text-rose-400" : "text-amber-400"}`} />
            <span>{formatTime(timeLeft)}</span>
          </div>
        </div>

        {/* Kontroller */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setSoundEnabled(!soundEnabled)}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition"
            title={soundEnabled ? t("game_sound_off", "Sesi Kapat") : t("game_sound_on", "Sesi Aç")}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4 text-slate-500" />}
          </button>
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 border border-slate-700 hover:border-rose-500/30 text-xs font-semibold transition"
          >
            {t("btn_leave_game", "Ayrıl")}
          </button>
        </div>
      </header>

      {/* Ana Oyun Alanı & Canlı Sağ Sıralama Çubuğu */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-4 relative">
        {/* SOL: Oyun Aşamaları (3 kolon) */}
        <div className="lg:col-span-3 p-6 sm:p-8 flex flex-col justify-center items-center relative overflow-hidden bg-gradient-to-b from-slate-50 to-slate-100 dark:from-slate-950/40 dark:to-slate-900/60">
          {/* 1. BAŞLANGIÇ EKRANI */}
          {phase === "START" && (
            <div className="max-w-md text-center space-y-6 animate-in fade-in zoom-in-95 duration-300">
              <div className="w-20 h-20 mx-auto rounded-3xl bg-gradient-to-tr from-amber-500 to-yellow-300 p-1 flex items-center justify-center shadow-2xl shadow-amber-500/30 animate-pulse">
                <span className="text-4xl">🏴‍☠️</span>
              </div>
              <div className="space-y-2">
                <h2 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight">
                  {t("treasure_hunt_title", "Hazine & Altın Avı")}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                  {t("treasure_hunt_subtitle", "\"{deck}\" destesinden kelime sorularını doğru cevapla, gizemli sandıkları aç, rakiplerinden altın çal ve sınıf lideri ol!", { deck: resolvedDeckTitle })}
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900/80 border border-amber-300 dark:border-amber-500/20 text-left text-xs text-slate-700 dark:text-slate-300 space-y-2 shadow-sm">
                <div className="flex items-center gap-2 font-bold text-amber-800 dark:text-amber-300">
                  <Coins className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <span>{t("pirate_rules_title", "Korsan Kuralları:")}</span>
                </div>
                <ul className="space-y-1 list-disc list-inside text-slate-600 dark:text-slate-400">
                  <li>{t("pirate_rule_1", "Doğru cevaplar Altın Sandığı açma şansı verir.")}</li>
                  <li>{t("pirate_rule_2", "Sandıklardan +Altın, 2x Çarpan, Altın Çalma veya Bomba çıkabilir!")}</li>
                  <li>{t("pirate_rule_3", "Süre: 3 Dakika. En çok altını toplayan podyuma çıkar!")}</li>
                </ul>
              </div>

              <button
                onClick={startGame}
                className="w-full py-4 rounded-2xl bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-slate-950 font-black text-base shadow-xl shadow-amber-500/30 transition transform hover:-translate-y-0.5 active:translate-y-0 flex items-center justify-center gap-2"
              >
                <span>{t("btn_start_treasure_action", "Hazine Avını Başlat! 🏴‍☠️ →")}</span>
                <ArrowRight className="w-5 h-5" />
              </button>
            </div>
          )}

          {/* 2. SORU AŞAMASI */}
          {(phase === "QUESTION" || phase === "FEEDBACK_WRONG") && currentQuestion && (
            <div className="w-full max-w-xl space-y-4 animate-in fade-in duration-200">
              {/* 5 Kademeli Seri Çubuğu (Yalnızca Solo Modda) */}
              {!isLiveRoom && <StreakMilestoneBar streak={streak} />}

              {/* Soru Başlığı */}
              <div className="text-center space-y-2 p-6 rounded-3xl bg-white dark:bg-slate-900/90 border border-slate-300 dark:border-slate-800 shadow-xl relative overflow-hidden">
                <span className="inline-block text-[11px] font-bold tracking-wider uppercase text-amber-800 bg-amber-100 border-amber-300 dark:text-amber-400 dark:bg-amber-400/10 px-3 py-1 rounded-full border dark:border-amber-400/20">
                  {isLiveRoom
                    ? `${language === "tr" ? "Soru" : "Question"} ${Math.min(questionIndex + 1, questionQueue.length)} / ${questionQueue.length}`
                    : t("game_word_num", "Kelime #{n}", { n: questionIndex + 1 })}
                </span>
                <h3 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-wide pt-1">
                  {currentQuestion.prompt}
                </h3>
                {currentQuestion.phonetic && (
                  <p className="text-xs font-mono text-slate-600 dark:text-slate-300">{currentQuestion.phonetic}</p>
                )}
                <p className="text-xs text-slate-600 dark:text-slate-300 pt-1">{t("game_gq_which_meaning", "Bu kelimenin doğru karşılığı hangisidir?")}</p>
              </div>

              {/* 4 Şık Butonu */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {currentQuestion.options.map((opt, optIdx) => {
                  const isSelected = selectedOptionIdx === optIdx;
                  const showFeedback = phase === "FEEDBACK_WRONG" || (isLiveRoom && selectedOptionIdx !== null);
                  const isWrongFeedback = showFeedback && isSelected && !opt.isCorrect;
                  const isCorrectFeedback = showFeedback && opt.isCorrect;

                  let style =
                    "bg-white dark:bg-slate-900/90 border-slate-300 dark:border-slate-800 hover:border-amber-500 text-slate-900 dark:text-slate-200";

                  if (selectedOptionIdx !== null) {
                    if (opt.isCorrect) {
                      style = "bg-emerald-100 dark:bg-emerald-600/30 border-emerald-500 text-emerald-950 dark:text-emerald-200 ring-2 ring-emerald-500/50";
                    } else if (isWrongFeedback) {
                      style = "bg-rose-100 dark:bg-rose-600/30 border-rose-500 text-rose-950 dark:text-rose-200 ring-2 ring-rose-500/50";
                    } else {
                      style = "bg-slate-100 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800/60 text-slate-500 opacity-50";
                    }
                  }

                  return (
                    <button
                      key={`${questionIndex}-${optIdx}-${opt.text}`}
                      disabled={selectedOptionIdx !== null}
                      onClick={() => handleAnswer(optIdx)}
                      className={`p-4 rounded-2xl border text-xs sm:text-sm sm:text-base font-bold transition-all text-left flex items-center justify-between gap-3 shadow-md ${style}`}
                    >
                      <div className="flex items-center gap-3">
                        <span className="px-2 py-0.5 rounded-lg bg-slate-200 dark:bg-slate-800/90 border border-slate-300 dark:border-slate-700/80 flex items-center justify-center text-[11px] font-mono font-bold text-amber-800 dark:text-amber-300 shrink-0">
                          [{optIdx + 1}]
                        </span>
                        <span className="leading-snug">{opt.text}</span>
                      </div>
                      {isCorrectFeedback && <Check className="w-5 h-5 text-emerald-400 shrink-0" />}
                      {isWrongFeedback && <X className="w-5 h-5 text-rose-400 shrink-0" />}
                    </button>
                  );
                })}
              </div>

              {phase === "FEEDBACK_WRONG" && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-center text-xs font-semibold animate-pulse">
                  {t("game_gq_wrong_fb", "❌ Yanlış cevap! Sandık açılamadı, sıradaki soruya geçiliyor...")}
                </div>
              )}
            </div>
          )}

          {/* 3. SANDIK SEÇİM EKRANI (CHEST_SELECT) */}
          {phase === "CHEST_SELECT" && (
            <div className="w-full max-w-xl text-center space-y-6 animate-in fade-in zoom-in-95 duration-300">
              <div className="space-y-1">
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-800 bg-emerald-100 border-emerald-300 dark:text-emerald-400 dark:bg-emerald-400/10 px-3 py-1 rounded-full border dark:border-emerald-400/20">
                  {t("game_gq_correct_badge", "🎯 Doğru Cevap!")}
                </span>
                <h3 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight">
                  {t("game_gq_pick_chest", "Bir Hazine Sandığı Seç!")}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">{t("game_gq_pick_chest_sub", "Sandıkların ardında gizlenmiş altınlar ve sürprizler var.")}</p>
              </div>

              {/* 3 Tıklanabilir Sandık */}
              <div className="grid grid-cols-3 gap-4 sm:gap-6 pt-4">
                {[0, 1, 2].map((cIdx) => (
                  <button
                    key={cIdx}
                    onClick={() => handleSelectChest(cIdx)}
                    className="group relative p-6 sm:p-8 rounded-3xl bg-gradient-to-b from-amber-50 via-white to-amber-50/70 dark:from-amber-950/40 dark:via-slate-900 dark:to-slate-950 border-2 border-amber-300 dark:border-amber-500/40 hover:border-amber-500 dark:hover:border-amber-400 hover:shadow-2xl hover:shadow-amber-500/25 transition-all duration-300 transform hover:-translate-y-2 active:scale-95 flex flex-col items-center justify-center gap-3"
                  >
                    <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-amber-100 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/20 flex items-center justify-center text-4xl sm:text-5xl transition-transform group-hover:scale-110 group-hover:rotate-3 shadow-inner">
                      🎁
                    </div>
                    <span className="text-xs sm:text-sm font-black text-amber-800 dark:text-amber-300 group-hover:text-amber-950 dark:group-hover:text-amber-200">
                      {t("game_myst_chest_n", "Sandık #{n}", { n: cIdx + 1 })}
                    </span>
                    <span className="text-[10px] text-slate-600 dark:text-slate-400 font-semibold uppercase tracking-wider">
                      {t("game_gq_click_open", "Açmak İçin Tıkla")}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 4. SANDIK AÇILMA & ÖDÜL GÖSTERİMİ (CHEST_REVEAL) */}
          {phase === "CHEST_REVEAL" && activeReward && (
            <div className="w-full max-w-md text-center space-y-6 animate-in zoom-in-75 duration-300">
              <div className="w-24 h-24 mx-auto rounded-3xl bg-gradient-to-tr from-amber-500 via-yellow-400 to-amber-300 p-1 flex items-center justify-center shadow-2xl shadow-amber-500/40 animate-bounce">
                <span className="text-5xl">{activeReward.icon}</span>
              </div>

              <div className="space-y-2">
                <h3 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white">
                  {activeReward.title}
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300">{activeReward.description}</p>
              </div>

              {/* Diğer Sandıklarda Ne Vardı? */}
              <div className="p-3 rounded-2xl bg-white dark:bg-slate-900/90 border border-slate-300 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                <span className="font-semibold text-slate-800 dark:text-slate-300 block mb-1">{t("game_gq_other_chests", "Diğer sandıklarda ne vardı?")}</span>
                <div className="flex justify-around items-center pt-1 text-[11px]">
                  {chestRewards.map((cr, idx) => (
                    <span key={idx} className={idx === selectedChestIdx ? "text-amber-700 dark:text-amber-400 font-bold" : "text-slate-500"}>
                      #{idx + 1}: {cr.title}
                    </span>
                  ))}
                </div>
              </div>

              {activeReward.type !== "steal" && (
                <button
                  onClick={nextQuestion}
                  className="w-full py-3.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-sm shadow-lg shadow-amber-500/30 transition flex items-center justify-center gap-2"
                >
                  <span>{t("game_next_q", "Sonraki Soruya Geç")}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          {/* 5. ALTIN ÇALMA MODALI (STEAL_SELECT) */}
          {phase === "STEAL_SELECT" && (
            <div className="w-full max-w-lg text-center space-y-5 animate-in fade-in zoom-in-95 duration-200">
              <div className="space-y-1">
                <span className="text-xs font-bold uppercase tracking-wider text-rose-800 bg-rose-100 border-rose-300 dark:text-rose-400 dark:bg-rose-400/10 px-3 py-1 rounded-full border dark:border-rose-400/20">
                  {t("game_gq_pirate_raid", "🏴‍☠️ Korsan Baskını")}
                </span>
                <h3 className="text-2xl font-black text-slate-900 dark:text-white">{t("game_gq_steal_who", "Kimin Altınını Çalacaksın?")}</h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">{t("game_gq_steal_desc", "Seçtiğin arkadaşının hazinesinin %25'ini anında kasanıza aktaracaksın!")}</p>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2">
                {players
                  .filter((p) => !p.isUser)
                  .map((player) => {
                    const stealable = Math.max(20, Math.floor(player.gold * 0.25));
                    return (
                      <button
                        key={player.id}
                        onClick={() => handleStealFromPlayer(player)}
                        className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 hover:border-amber-500 transition transform hover:-translate-y-1 text-left space-y-2 group"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-2xl">{player.avatar}</span>
                          <span className="text-xs font-black text-amber-800 bg-amber-100 dark:text-amber-400 dark:bg-amber-400/10 px-2 py-0.5 rounded-md">
                            +{stealable} 💰 {t("game_gq_steal_btn", "Çal")}
                          </span>
                        </div>
                        <div>
                          <div className="font-bold text-sm text-slate-900 dark:text-white group-hover:text-amber-700 dark:group-hover:text-amber-300">
                            {player.name}
                          </div>
                          <div className="text-xs text-slate-600 dark:text-slate-400">
                            {t("game_gq_current_lbl", "Mevcut:")} <span className="font-mono text-slate-800 dark:text-slate-300">{player.gold}</span> 💰
                          </div>
                        </div>
                      </button>
                    );
                  })}
              </div>
            </div>
          )}

          {/* 6. OYUN SONU ŞAMPİYONLUK PODYUMU (Yalnızca Solo Modda) */}
          {!isLiveRoom && phase === "GAME_OVER" && (
            <div className="w-full max-w-lg text-center space-y-6 animate-in fade-in zoom-in-90 duration-500">
              <div className="space-y-1">
                <span className="text-xs font-bold uppercase tracking-wider text-amber-800 bg-amber-100 border-amber-300 dark:text-amber-400 dark:bg-amber-400/10 px-3 py-1 rounded-full border dark:border-amber-400/20">
                  {t("game_gq_time_up", "⏱️ Süre Doldu!")}
                </span>
                <h2 className="text-3xl font-black text-slate-900 dark:text-white">{t("game_gq_championship", "Hazine Avı Şampiyonası")}</h2>
                <p className="text-xs text-slate-600 dark:text-slate-300">{t("game_gq_championship_sub", "İşte 3 dakikalık rekabetin ardından sınıf liderlik podyumu!")}</p>
              </div>

              {/* 3'lü Podyum Tasarımı (1st, 2nd, 3rd) */}
              <div className="pt-6 pb-2 flex items-end justify-center gap-3">
                {/* 2. Sıra */}
                {sortedPlayers[1] && (
                  <div className="flex flex-col items-center space-y-2 w-24 sm:w-28">
                    <span className="text-2xl">{sortedPlayers[1].avatar}</span>
                    <span className="text-xs font-bold text-slate-200 truncate w-full text-center">
                      {sortedPlayers[1].name}
                    </span>
                    <div className="w-full h-24 rounded-t-2xl bg-gradient-to-t from-slate-800 to-slate-700 border-t-2 border-slate-400 flex flex-col items-center justify-center p-2 shadow-lg">
                      <span className="text-xl">🥈</span>
                      <span className="text-xs font-black text-slate-200 font-mono">
                        {sortedPlayers[1].gold} 💰
                      </span>
                    </div>
                  </div>
                )}

                {/* 1. Sıra (Şampiyon) */}
                {sortedPlayers[0] && (
                  <div className="flex flex-col items-center space-y-2 w-28 sm:w-32 -translate-y-2">
                    <div className="relative">
                      <Crown className="w-6 h-6 text-yellow-300 absolute -top-5 left-1/2 -translate-x-1/2 animate-bounce" />
                      <span className="text-3xl">{sortedPlayers[0].avatar}</span>
                    </div>
                    <span className="text-xs font-black text-amber-300 truncate w-full text-center">
                      {sortedPlayers[0].name}
                    </span>
                    <div className="w-full h-32 rounded-t-2xl bg-gradient-to-t from-amber-600 via-amber-500 to-yellow-400 border-t-2 border-yellow-200 flex flex-col items-center justify-center p-2 shadow-2xl shadow-amber-500/40">
                      <span className="text-2xl">🥇</span>
                      <span className="text-sm font-black text-slate-950 font-mono">
                        {sortedPlayers[0].gold} 💰
                      </span>
                    </div>
                  </div>
                )}

                {/* 3. Sıra */}
                {sortedPlayers[2] && (
                  <div className="flex flex-col items-center space-y-2 w-24 sm:w-28">
                    <span className="text-2xl">{sortedPlayers[2].avatar}</span>
                    <span className="text-xs font-bold text-slate-200 truncate w-full text-center">
                      {sortedPlayers[2].name}
                    </span>
                    <div className="w-full h-16 rounded-t-2xl bg-gradient-to-t from-amber-900 to-amber-800 border-t-2 border-amber-600 flex flex-col items-center justify-center p-2 shadow-md">
                      <span className="text-lg">🥉</span>
                      <span className="text-xs font-black text-amber-200 font-mono">
                        {sortedPlayers[2].gold} 💰
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Kullanıcı Skor Kartı */}
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-500/30 flex items-center justify-between text-left">
                <div>
                  <div className="text-xs text-slate-600 dark:text-slate-400">{t("game_gq_your_rank", "Senin Sıralaman:")}</div>
                  <div className="text-base font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                    <span>{t("game_gq_ranked_n", "{rank}. Sıradasın", { rank: userRank })}</span>
                    <span className="text-xs font-bold text-amber-700 dark:text-amber-400 font-mono">({userGold} {t("game_gold", "Altın")})</span>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-slate-600 dark:text-slate-400">{t("game_gq_earned_xp_bonus", "Kazanılan XP Bonusu:")}</div>
                  <div className="text-sm font-black text-emerald-700 dark:text-emerald-400 flex items-center gap-1 justify-end">
                    <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>+{Math.max(20, Math.floor(userGold * 0.15) + (userRank === 1 ? 35 : userRank === 2 ? 20 : 10))} XP</span>
                  </div>
                </div>
              </div>

              {/* 5 Saniyelik Hata Telafisi */}
              {sessionMistakes.length > 0 && (
                <div className="p-3 sm:p-4 rounded-2xl bg-slate-900/90 border border-amber-500/30 text-left space-y-2.5">
                  <div className="flex items-center justify-between flex-wrap gap-1">
                    <div className="flex items-center gap-1.5 text-amber-300 font-bold text-xs">
                      <span>{t("game_5s_recovery", "🎯 5 Saniyelik Hata Telafisi")}</span>
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-semibold">
                      {t("game_gq_per_word_15", "Kelime Başına +15 🪙")}
                    </span>
                  </div>

                  <p className="text-[11px] text-slate-400 leading-snug">
                    {t("game_gq_missed_listen_desc", "Bu turda kaçırdığın kelimeleri dinle; hem telaffuzunu pekiştir hem de telafi altını kazan!")}
                  </p>

                  <div className="space-y-1.5 pt-1">
                    {sessionMistakes.slice(0, 3).map((m, idx) => {
                      const wordKey = m.word.toLowerCase();
                      const isComp = Boolean(compensatedWords[wordKey]);
                      const isSpk = activeSpeakingWord === wordKey;

                      return (
                        <div
                          key={`${m.word}-${idx}`}
                          className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="text-xs sm:text-sm font-black text-white font-mono block">
                              {m.word}
                            </span>
                            <span className="text-[11px] text-slate-400 truncate block">
                              {m.meaning}
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleListenAndCompensate(m)}
                            className={`px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 transition cursor-pointer ${
                              isComp
                                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                                : "bg-amber-500 hover:bg-amber-400 text-slate-950 font-black shadow-sm active:scale-95"
                            }`}
                          >
                            {isComp ? (
                              <span>✅ {t("game_15_claimed", "+15 🪙 Alındı")}</span>
                            ) : (
                              <span>🔊 {t("game_listen_15", "Dinle & +15 🪙")}</span>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Butonlar */}
              <div className="flex items-center gap-3">
                <button
                  onClick={startGame}
                  className="flex-1 py-3.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-sm shadow-lg shadow-amber-500/25 transition flex items-center justify-center gap-2"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>{t("game_play_again", "Tekrar Oyna")}</span>
                </button>
                <button
                  onClick={onClose}
                  className="flex-1 py-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-sm transition"
                >
                  {t("game_back_deck", "Desteye Dön")}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* SAĞ: Canlı Odada Gerçek Live Leaderboard, Solo Modda Kişisel Seri/Altın/Rekor Paneli */}
        <aside className="p-5 bg-white dark:bg-slate-900/90 border-t lg:border-t-0 lg:border-l border-slate-300 dark:border-slate-800/80 flex flex-col justify-between space-y-4">
          {isLiveRoom ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5" />
                  <span>{t("label_live_leaderboard", "CANLI SIRALAMA")}</span>
                </h4>
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              </div>

              <div className="space-y-2">
                {livePodiumParticipants.map((player) => {
                  const initial = (player.name || "O").trim().charAt(0).toUpperCase();
                  return (
                    <div
                      key={player.id}
                      className={`p-2.5 rounded-xl border transition-all duration-300 flex items-center justify-between gap-2 ${
                        player.isCurrentUser
                          ? "bg-amber-100 border-amber-400 text-amber-950 dark:bg-amber-500/15 dark:border-amber-500/40 dark:text-amber-200 shadow-md ring-1 ring-amber-400/40"
                          : "bg-slate-50 border-slate-200 text-slate-800 dark:bg-slate-950/60 dark:border-slate-800/80 dark:text-slate-300"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-5 h-5 rounded-lg flex items-center justify-center text-[10px] font-black font-mono shrink-0 ${
                            player.rank === 1
                              ? "bg-yellow-400 text-slate-950"
                              : player.rank === 2
                              ? "bg-slate-300 text-slate-950"
                              : player.rank === 3
                              ? "bg-amber-700 text-white"
                              : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-400"
                          }`}
                        >
                          {player.rank}
                        </span>
                        {player.avatarUrl ? (
                          <img
                            src={player.avatarUrl}
                            alt={player.name}
                            className="w-6 h-6 rounded-full object-cover border border-slate-300 dark:border-slate-700 shrink-0"
                          />
                        ) : (
                          <span className="w-6 h-6 rounded-full bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/30 flex items-center justify-center text-[10px] font-black shrink-0">
                            {initial}
                          </span>
                        )}
                        <span className={`text-xs font-bold truncate ${player.isCurrentUser ? "text-amber-800 dark:text-amber-300" : "text-slate-900 dark:text-slate-200"}`}>
                          {player.name}
                        </span>
                        {player.isHost && (
                          <span className="px-1.5 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-[9px] font-black text-amber-700 dark:text-amber-300 shrink-0 inline-flex items-center gap-0.5">
                            <Crown className="w-2.5 h-2.5" />
                            Host
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1 font-mono text-xs font-black text-amber-700 dark:text-amber-400 shrink-0">
                        <span>{player.score}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : effectiveSoloMode ? (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  <span>{t("game_gq_solo_panel", "SOLO PERFORMANS PANELİ")}</span>
                </h4>
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              </div>

              {/* 1. 5'li Seri Durumu */}
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/90 border border-amber-300 dark:border-amber-500/30 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800 dark:text-slate-300">{t("game_gq_5streak_state", "5'li Seri Durumu")}</span>
                  <span className="font-mono font-black text-amber-700 dark:text-amber-300">
                    {streak === 0 ? 0 : ((streak - 1) % 5) + 1} / 5 ({getStreakMultiplier(streak).multiplier}x)
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {[1, 2, 3, 4, 5].map((step) => {
                    const activeSteps = streak === 0 ? 0 : ((streak - 1) % 5) + 1;
                    return (
                      <div
                        key={step}
                        className={`h-2 rounded-full transition-all ${
                          step <= activeSteps
                            ? "bg-gradient-to-r from-amber-500 to-yellow-400 shadow-[0_0_6px_rgba(251,191,36,0.6)]"
                            : "bg-slate-200 dark:bg-slate-800"
                        }`}
                      />
                    );
                  })}
                </div>
                <p className="text-[10px] text-slate-600 dark:text-slate-400 leading-tight">
                  {t("game_gq_streak_rules", "5. doğruda x2 & +25🪙 • 10. doğruda x3 & +50🪙 + Sandık • 15+ doğruda x5 & +100🪙")}
                </p>
              </div>

              {/* 2. Kazanılan Altın */}
              <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/30 flex items-center justify-between">
                <div>
                  <span className="text-[10px] uppercase font-bold text-amber-800 dark:text-amber-300/80 block">
                    {t("game_earned_gold", "Kazanılan Altın")}
                  </span>
                  <span className="text-lg font-black font-mono text-amber-700 dark:text-amber-300">
                    {userGold} 🪙
                  </span>
                </div>
                <Coins className="w-6 h-6 text-amber-600 dark:text-amber-400" />
              </div>

              {/* 3. Kişisel Rekor */}
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase font-bold text-indigo-700 dark:text-indigo-300 flex items-center gap-1">
                    <Trophy className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                    <span>{t("game_gq_personal_best", "Kişisel Rekor")}</span>
                  </span>
                  <span className="text-xs font-mono font-black text-slate-900 dark:text-white">
                    {Math.max(personalBestGold, userGold)} 🪙
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
                  <span>{t("game_gq_best_streak", "En Yüksek Seri:")}</span>
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">{maxStreak} {t("game_correct_short", "Doğru")}</span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
                  <span>{t("game_gq_cw_ratio", "Doğru / Yanlış:")}</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-slate-200">
                    {stats.correct}{t("game_c_abbr", "D")} / {stats.wrong}{t("game_w_abbr", "Y")}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5" />
                  <span>{t("label_live_leaderboard", "CANLI SIRALAMA")}</span>
                </h4>
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              </div>

              {/* Sıralama Listesi */}
              <div className="space-y-2">
                {sortedPlayers.map((player, idx) => {
                  return (
                    <div
                      key={player.id}
                      className={`p-2.5 rounded-xl border transition-all duration-300 flex items-center justify-between gap-2 ${
                        player.isUser
                          ? "bg-amber-100 border-amber-400 text-amber-950 dark:bg-amber-500/15 dark:border-amber-500/40 dark:text-amber-200 shadow-md ring-1 ring-amber-400/40"
                          : "bg-slate-50 border-slate-200 text-slate-800 dark:bg-slate-950/60 dark:border-slate-800/80 dark:text-slate-300"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`w-5 h-5 rounded-lg flex items-center justify-center text-[10px] font-black font-mono shrink-0 ${
                          idx === 0
                            ? "bg-yellow-400 text-slate-950"
                            : idx === 1
                            ? "bg-slate-300 text-slate-950"
                            : idx === 2
                            ? "bg-amber-700 text-white"
                            : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-400"
                        }`}>
                          {idx + 1}
                        </span>
                        <span className="text-base shrink-0">{player.avatar}</span>
                        <span className={`text-xs font-bold truncate ${player.isUser ? "text-amber-800 dark:text-amber-300" : "text-slate-900 dark:text-slate-200"}`}>
                          {player.name} {player.isUser && `(${t("label_you", "Sen")})`}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 font-mono text-xs font-black text-amber-700 dark:text-amber-400 shrink-0">
                        <span>{player.gold}</span>
                        <span className="text-[10px]">💰</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Canlı Olay Akışı (Yalnızca Solo Modda) */}
          {!isLiveRoom && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
              <span className="text-[10px] uppercase font-bold tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-1">
                <Flame className="w-3 h-3 text-orange-500 dark:text-orange-400" />
                <span>{t("game_gq_feed_hdr", "Oyun Akışı")}</span>
              </span>
              <div className="space-y-1 min-h-[60px] text-[11px] text-slate-600 dark:text-slate-400">
                {activityFeed.length === 0 ? (
                  <p className="text-slate-500 italic text-[10px]">{t("game_gq_feed_empty", "Oyun başladığında olaylar burada akacak...")}</p>
                ) : (
                  activityFeed.slice(0, 3).map((item, idx) => (
                    <div key={idx} className="truncate animate-in fade-in slide-in-from-bottom-1 duration-200 text-slate-700 dark:text-slate-300">
                      {item}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Canlı Odada Maç Sonu: Önce Tek Sandık Açılışı -> Sonra Podyum */}
      {isLiveRoom && phase === "GAME_OVER" && livePhase === "chest" && (
        <EndOfMatchChestModal
          isOpen={true}
          sessionId={normalizedRoomCode}
          gameTitle={t("treasure_hunt_title", "Hazine & Altın Avı")}
          rank={livePodiumParticipants.find((p) => p.id === currentUserId)?.rank || 1}
          score={liveScore}
          correctCount={stats.correct}
          totalQuestions={questionQueue.length}
          userId={currentUserId}
          onContinueToPodium={() => setLivePhase("podium")}
        />
      )}

      {isLiveRoom && phase === "GAME_OVER" && livePhase === "podium" && (
        <ClassroomPodiumModal
          isOpen={true}
          onClose={onClose}
          sessionId={normalizedRoomCode}
          roomCode={normalizedRoomCode}
          gameTitle={t("treasure_hunt_title", "Hazine & Altın Avı")}
          currentUserRank={
            livePodiumParticipants.find((p) => p.id === currentUserId)?.rank || 1
          }
          currentUserId={currentUserId}
          currentUserName={currentUserName}
          participants={livePodiumParticipants}
        />
      )}

      {/* 5'li Seri Sonu "Al veya Değiştir" 3 Gizemli Sandık Modalı (Yalnızca Solo Modda) */}
      {!isLiveRoom && (
        <MysteryChestModal
          isOpen={isMysteryOpen}
          streak={streak}
          onClose={() => {
            setIsMysteryOpen(false);
            nextQuestion();
          }}
          onClaimReward={(reward: MysteryReward) => {
            if (reward.goldAmount) {
              updateUserGold(reward.goldAmount);
              setStats((s) => ({ ...s, goldEarned: s.goldEarned + (reward.goldAmount || 0) }));
            }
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
