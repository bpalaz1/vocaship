"use client";

import React, { useState, useEffect, useMemo } from "react";
import confetti from "canvas-confetti";
import {
  Flame,
  Swords,
  Shield,
  Zap,
  Trophy,
  X,
  Volume2,
  VolumeX,
  Sparkles,
  BookOpen,
  AlertCircle,
} from "lucide-react";
import {
  DeckItem,
  GameWordPair,
  fetchDecksList,
  getActiveDeckCards,
  getActiveDeckId,
  setActiveDeckId,
} from "../../utils/activeDeckStore";
import GameOverScreen from "./GameOverScreen";
import ClassroomPodiumModal from "./ClassroomPodiumModal";
import MysteryChestModal, { MysteryReward } from "./MysteryChestModal";
import RespawnModal from "./RespawnModal";
import { saveArenaMistake } from "../../utils/arenaMistakes";
import {
  calculateWordReward,
  shouldTriggerMysteryChest,
  getStreakMultiplier,
  getFiveCardMilestoneReward,
} from "../../utils/gamificationEngine";
import { GameMistakeItem } from "./GameOverSummary";
import StreakMilestoneBar from "./StreakMilestoneBar";
import { getEquippedMuseumBuff } from "../../data/museumItems";
import { playArenaSound } from "../../utils/soundEffects";
import { useLanguage } from "../../context/LanguageContext";
import { useAppTheme } from "../../context/ThemeContext";

export interface BossFightGameProps {
  cards: Array<{ word: string; meaning: string; phonetic?: string }>;
  deckTitle?: string;
  onClose: () => void;
  onAwardXP?: (amount: number, label?: string) => void;
  onAwardGold?: (amount: number) => void;
}

interface DamageIndicator {
  id: string;
  text: string;
  isCrit: boolean;
}

// Web Audio API Retro Arcade Darbe ve Zafer Sesleri (Sıfır Dış Ağ Gecikmesi)
const playSoundEffect = (type: "hit" | "crit" | "boss_attack" | "victory") => {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();

    if (type === "hit") {
      // Kılıç Darbesi
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(360, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(90, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.25, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.14);
    } else if (type === "crit") {
      // Kritik Vuruş
      [480, 720, 1100].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.04);
        gain.gain.setValueAtTime(0.18, ctx.currentTime + idx * 0.04);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + idx * 0.04 + 0.18);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.04);
        osc.stop(ctx.currentTime + idx * 0.04 + 0.18);
      });
    } else if (type === "boss_attack") {
      // Ejderha Alev Kükremesi
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(100, ctx.currentTime);
      osc.frequency.linearRampToValueAtTime(45, ctx.currentTime + 0.35);
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.35);
    } else if (type === "victory") {
      // Zafer Fanfarı
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.1);
        gain.gain.setValueAtTime(0.2, ctx.currentTime + i * 0.1);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + i * 0.1 + 0.4);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.1);
        osc.stop(ctx.currentTime + i * 0.1 + 0.4);
      });
    }
  } catch (e) {
    // Ses desteklenmiyorsa sessizce devam et
  }
};

export default function BossFightGame({
  cards,
  deckTitle,
  onClose,
  onAwardXP,
  onAwardGold,
}: BossFightGameProps) {
  const { t } = useLanguage();
  const { isDark, isOcean } = useAppTheme();
  const resolvedDeckTitle = deckTitle || t("game_default_deck", "Genel Deste");
  const MAX_BOSS_HP = 1000;
  const [bossHp, setBossHp] = useState(MAX_BOSS_HP);
  const [playerScore, setPlayerScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [currentRound, setCurrentRound] = useState(0);
  const [bossState, setBossState] = useState<"idle" | "hit" | "attack">("idle");
  const [feedback, setFeedback] = useState<"correct" | "wrong" | null>(null);
  const [damageIndicators, setDamageIndicators] = useState<DamageIndicator[]>([]);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isVictory, setIsVictory] = useState(false);
  const [showPodium, setShowPodium] = useState(false);
  const [answeredIndex, setAnsweredIndex] = useState<number | null>(null);

  const equippedBuff = useMemo(() => getEquippedMuseumBuff(), []);
  const initialLives = equippedBuff?.type === "extra_life" ? 4 : 3;

  // Sıfır Eleme (Respawn), Gizemli Sandık ve Oyunlaştırma State'leri
  const [playerLives, setPlayerLives] = useState(initialLives);
  const [isRespawnOpen, setIsRespawnOpen] = useState(false);
  const [hasRespawned, setHasRespawned] = useState(false);
  const [isDefeated, setIsDefeated] = useState(false);
  const [isMysteryOpen, setIsMysteryOpen] = useState(false);
  const [mysteryBuff, setMysteryBuff] = useState(1.0);
  const [mysteryBuffCount, setMysteryBuffCount] = useState(0);
  const [sessionMistakes, setSessionMistakes] = useState<GameMistakeItem[]>([]);
  const bossSessionIdRef = React.useRef<string>(
    `BOSS-${Math.random().toString(36).slice(2, 8).toUpperCase()}`
  );

  // Aktif deste kartları (asla sessizce sahte kelime yedeğine düşmez)
  const [availableDecks, setAvailableDecks] = useState<DeckItem[]>([]);
  const [selectedDeckId, setSelectedDeckId] = useState<string>("");
  const [activeDeckName, setActiveDeckName] = useState<string>(deckTitle || "");
  const [deckCards, setDeckCards] = useState<GameWordPair[]>(() =>
    Array.isArray(cards) && cards.length >= 4 ? cards : []
  );

  const loadDeckById = async (targetId: string, listSnapshot?: DeckItem[]) => {
    if (!targetId) return;
    setSelectedDeckId(targetId);
    setActiveDeckId(targetId);
    const list = listSnapshot || availableDecks;
    const found = list.find((d) => d.id === targetId);
    if (found?.title) setActiveDeckName(found.title);
    const loaded = await getActiveDeckCards(targetId, false);
    setDeckCards(Array.isArray(loaded) ? loaded : []);
    setCurrentRound(0);
    setAnsweredIndex(null);
    setFeedback(null);
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const list = await fetchDecksList();
      if (cancelled) return;
      setAvailableDecks(list);

      const urlDeckId =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("deckId")?.trim() || null
          : null;
      const targetId = urlDeckId || getActiveDeckId() || "";

      if (Array.isArray(cards) && cards.length >= 4 && !urlDeckId) {
        setDeckCards(cards);
        const found = targetId ? list.find((d) => d.id === targetId) : null;
        if (found) {
          setSelectedDeckId(found.id);
          setActiveDeckName(deckTitle || found.title);
        }
        return;
      }

      if (targetId) {
        await loadDeckById(targetId, list);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const validCards = useMemo(
    () => deckCards.filter((c) => c?.word?.trim() && c?.meaning?.trim()),
    [deckCards]
  );

  // Aktif soru kartı
  const activeCard =
    validCards.length >= 4 ? validCards[currentRound % validCards.length] : null;

  // 4 benzersiz seçenek (1 doğru, 3 benzersiz ve placeholder olmayan çeldirici)
  const options = useMemo(() => {
    if (!activeCard) return [];
    const correct = activeCard.meaning.trim();
    const correctKey = correct.toLowerCase();
    const isPlaceholderMeaning = (text: string) => {
      const norm = text.trim().toLowerCase();
      return (
        norm === "konuşma bağlamından çıkarılan kelime" ||
        norm === "konusma baglamindan cikarilan kelime" ||
        norm.includes("bağlamından çıkarılan kelime") ||
        norm.includes("extracted from speaking")
      );
    };

    const uniqueOthersMap = new Map<string, string>();
    for (const c of validCards) {
      const m = (c.meaning || "").trim();
      const key = m.toLowerCase();
      if (!m || key === correctKey || isPlaceholderMeaning(m)) continue;
      if (!uniqueOthersMap.has(key)) {
        uniqueOthersMap.set(key, m);
      }
    }

    const shuffledOthers = Array.from(uniqueOthersMap.values())
      .sort(() => 0.5 - Math.random())
      .slice(0, 3);
    return [correct, ...shuffledOthers].sort(() => 0.5 - Math.random());
  }, [currentRound, validCards, activeCard]);

  // Uçan Hasar Sayısı Tetikleyici (Floating Damage Numbers)
  const triggerDamage = (text: string, isCrit: boolean) => {
    const id = `dmg_${Date.now()}_${Math.random()}`;
    setDamageIndicators((prev) => [...prev, { id, text, isCrit }]);
    setTimeout(() => {
      setDamageIndicators((prev) => prev.filter((d) => d.id !== id));
    }, 1100);
  };

  // Cevap Verme İşlemi
  const handleAnswer = (optionText: string, index: number) => {
    if (!activeCard || feedback !== null || bossHp <= 0 || playerLives <= 0) return;
    setAnsweredIndex(index);

    const isCorrect = optionText.trim() === activeCard.meaning.trim();

    if (isCorrect) {
      // DOĞRU CEVAP (5-Card Streak Engine)
      setFeedback("correct");
      const nextCombo = combo + 1;
      setCombo(nextCombo);
      if (nextCombo > maxCombo) setMaxCombo(nextCombo);

      const streakInfo = getStreakMultiplier(nextCombo);
      const milestone = getFiveCardMilestoneReward(nextCombo);
      const isCrit = milestone.isMilestone || streakInfo.multiplier >= 2;
      const bossCritMultiplier = equippedBuff?.type === "boss_crit" ? 1.15 : 1.0;
      const dmg = Math.round(100 * streakInfo.multiplier * bossCritMultiplier);

      // Ortak Oyunlaştırma Motoru (5'li Seri Çarpanı & Milestone Altını)
      const reward = calculateWordReward({
        word: activeCard.word,
        streak: nextCombo,
        isCorrect: true,
        activeBuffMultiplier: mysteryBuff,
      });

      if (milestone.isMilestone && milestone.bonusGold > 0 && onAwardGold) {
        onAwardGold(milestone.bonusGold);
      }

      if (mysteryBuffCount > 0) {
        const nextRem = mysteryBuffCount - 1;
        setMysteryBuffCount(nextRem);
        if (nextRem <= 0) setMysteryBuff(1.0);
      }

      if (soundEnabled) {
        if (milestone.isMilestone) {
          playArenaSound("milestone", true);
        } else {
          playSoundEffect(isCrit ? "crit" : "hit");
        }
      }

      // Ejderha darbe animasyonu (350ms darbe sarsıntısı & parlama)
      setBossState("hit");
      setTimeout(() => setBossState("idle"), 350);

      // Uçan hasar yazısı
      triggerDamage(
        milestone.isMilestone
          ? `🔥 ${nextCombo} ${t("game_streak_upper", "SERİ!")} -${dmg} HP (+${milestone.bonusGold}🪙)`
          : isCrit
          ? `💥 -${dmg} HP (${streakInfo.multiplier}x)!`
          : `-${dmg} HP! 💥`,
        isCrit
      );

      setPlayerScore((prev) => prev + reward.totalXP);

      // 10. ve 15+ doğru seride Gizemli Sandık Bonusu Aç
      if (shouldTriggerMysteryChest(nextCombo)) {
        setTimeout(() => setIsMysteryOpen(true), 400);
      }

      // Boss Canı Düşür
      setBossHp((prev) => {
        const nextHp = Math.max(0, prev - dmg);
        if (nextHp === 0) {
          setTimeout(() => handleVictory(), 600);
        }
        return nextHp;
      });

      // Sıradaki Soru
      setTimeout(() => {
        setFeedback(null);
        setAnsweredIndex(null);
        setCurrentRound((prev) => prev + 1);
      }, 700);
    } else {
      // YANLIŞ CEVAP - EJDERHA KARŞI SALDIRISI!
      setFeedback("wrong");
      setCombo(0);

      // 5 Saniyelik Hata Telafisi için kaydet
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
          gameType: "boss_fight",
        });
      }

      // Can Azaltma & Sıfır Eleme (Respawn)
      setPlayerLives((prev) => {
        const nextLives = prev - 1;
        if (nextLives <= 0) {
          if (!hasRespawned) {
            setTimeout(() => setIsRespawnOpen(true), 400);
          } else {
            setTimeout(() => setIsDefeated(true), 600);
          }
        }
        return Math.max(0, nextLives);
      });

      if (soundEnabled) {
        playSoundEffect("boss_attack");
      }

      setBossState("attack");
      setTimeout(() => setBossState("idle"), 500);

      triggerDamage(t("game_boss_missed", "ISKALANDI! 🔥"), false);

      // Sıradaki Soru
      setTimeout(() => {
        setFeedback(null);
        setAnsweredIndex(null);
        setCurrentRound((prev) => prev + 1);
      }, 900);
    }
  };

  // Zafer Durumu
  const handleVictory = () => {
    setIsVictory(true);
    if (soundEnabled) {
      playSoundEffect("victory");
    }
    confetti({
      particleCount: 120,
      spread: 80,
      origin: { y: 0.6 },
    });
    if (onAwardXP) {
      onAwardXP(250, t("game_boss_victory_xp", "Ejderha Baskını Zaferi"));
    }
    if (onAwardGold) {
      onAwardGold(150);
    }
  };

  // Yeniden Başlat
  const handlePlayAgain = () => {
    setBossHp(MAX_BOSS_HP);
    setPlayerScore(0);
    setCombo(0);
    setCurrentRound(0);
    setBossState("idle");
    setFeedback(null);
    setIsVictory(false);
    setIsDefeated(false);
    setPlayerLives(3);
    setHasRespawned(false);
    setSessionMistakes([]);
    setShowPodium(false);
    bossSessionIdRef.current = `BOSS-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  };

  // Klavye Kısayolları (1-2-3-4)
  useEffect(() => {
    if (feedback !== null || bossHp <= 0 || playerLives <= 0 || isRespawnOpen || isMysteryOpen) {
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      const idx = ["1", "2", "3", "4"].indexOf(e.key);
      if (idx !== -1 && options[idx]) {
        e.preventDefault();
        handleAnswer(options[idx], idx);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [feedback, bossHp, playerLives, isRespawnOpen, isMysteryOpen, options]);

  const hpPercent = Math.max(0, Math.round((bossHp / MAX_BOSS_HP) * 100));

  if (isVictory || isDefeated) {
    return (
      <>
        <GameOverScreen
          gameTitle={isVictory ? t("game_boss_over_win", "🐉 Ejderha Baskını: Zafer!") : t("game_boss_over_done", "🐉 Ejderha Baskını: Mücadele Tamamlandı")}
          deckTitle={resolvedDeckTitle}
          score={playerScore}
          accuracyPercent={Math.round((maxCombo / Math.max(1, currentRound + 1)) * 100)}
          awardedXP={isVictory ? 250 : Math.max(40, playerScore)}
          awardedGold={isVictory ? 150 : 30}
          streakCount={maxCombo}
          mistakes={sessionMistakes}
          onPlayAgain={handlePlayAgain}
          onBackToArena={onClose}
          onViewPodium={() => setShowPodium(true)}
        />

        {showPodium && (
          <ClassroomPodiumModal
            isOpen={showPodium}
            onClose={() => setShowPodium(false)}
            sessionId={bossSessionIdRef.current}
            gameTitle={t("game_boss_podium_title", "🐉 Ejderha Baskını (Boss Fight)")}
            currentUserRank={1}
            currentUserName={t("game_boss_hunter_you", "Sen (Ejderha Avcısı)")}
          />
        )}
      </>
    );
  }

  return (
    <div
      style={
        isOcean
          ? { background: "linear-gradient(180deg, #B8D0E8 0%, #CBE0F5 100%)" }
          : undefined
      }
      className={`fixed inset-0 z-50 flex flex-col justify-between overflow-y-auto overflow-x-hidden pb-28 select-none transition-colors duration-300 ${
        isDark
          ? "bg-[#0B0F19] text-slate-100"
          : isOcean
          ? "text-[#0B1F38]"
          : "bg-[#DCE3EC] text-slate-900"
      } ${bossState === "attack" ? (isDark ? "!bg-rose-950/60" : "ring-4 ring-inset ring-rose-500/40") : ""}`}
    >
      {/* Özel RPG Animasyon Stilleri */}
      <style jsx>{`
        @keyframes dragonFloat {
          0%, 100% {
            transform: translateY(0px) scale(1);
          }
          50% {
            transform: translateY(-8px) scale(1.02);
          }
        }
        @keyframes hitShakeEffect {
          0%, 100% {
            transform: translateX(0);
            filter: brightness(1.7) saturate(1.8) drop-shadow(0 0 25px rgba(244, 63, 94, 0.8));
          }
          20% {
            transform: translateX(-10px) rotate(-2deg);
          }
          40% {
            transform: translateX(10px) rotate(2deg);
          }
          60% {
            transform: translateX(-6px) rotate(-1deg);
          }
          80% {
            transform: translateX(6px) rotate(1deg);
          }
        }
        @keyframes damageFloatAnim {
          0% {
            opacity: 0;
            transform: translateY(15px) scale(0.85);
          }
          20% {
            opacity: 1;
            transform: translateY(-5px) scale(1.25);
          }
          80% {
            opacity: 1;
            transform: translateY(-35px) scale(1.1);
          }
          100% {
            opacity: 0;
            transform: translateY(-60px) scale(0.9);
          }
        }
        .animate-dragon-idle {
          animation: dragonFloat 4s ease-in-out infinite;
        }
        .animate-dragon-hit {
          animation: hitShakeEffect 0.35s ease-in-out;
        }
        .animate-damage-float {
          animation: damageFloatAnim 1s cubic-bezier(0.2, 0.8, 0.2, 1) forwards;
        }
      `}</style>

      {/* Arka Plan Atmosferik Parıltı */}
      <div
        className={`absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-4xl h-96 blur-3xl pointer-events-none -z-10 ${
          isDark
            ? "bg-gradient-to-b from-rose-600/15 via-red-900/10 to-transparent"
            : isOcean
            ? "bg-gradient-to-b from-[#4F46E5]/15 via-[#10B981]/10 to-transparent"
            : "bg-gradient-to-b from-rose-400/15 via-indigo-200/10 to-transparent"
        }`}
      />

      {/* ========================================================================= */}
      {/* 1. ÜST HEADER: ÇIKIŞ, DESTE BAŞLIĞI, SKOR & SES                            */}
      {/* ========================================================================= */}
      <header
        data-theme-preserve="dark"
        className={`w-full max-w-5xl mx-auto px-3 sm:px-6 pt-3 sm:pt-4 pb-3 flex items-center justify-between border-b shrink-0 sm:mt-2 sm:rounded-2xl ${
          isDark
            ? "bg-slate-900/70 border-slate-800/80 text-white"
            : "bg-[#122D4E] border-[#275182] text-[#F8FAFC] shadow-md"
        }`}
      >
        <button
          onClick={onClose}
          className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 text-xs font-semibold text-slate-300 transition active:scale-95 cursor-pointer shadow-sm"
        >
          <X className="w-4 h-4 text-rose-400" />
          <span>{t("game_back_arena", "Arenaya Dön")}</span>
        </button>

        <div className="flex items-center space-x-2">
          {/* Aktif Deste Rozeti */}
          <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-indigo-500/20 border border-indigo-400/40 text-[11px] font-bold text-indigo-200">
            <BookOpen className="w-3.5 h-3.5 text-indigo-300" />
            <span>
              📚 {t("game_deck_lbl", "Deste:")} {activeDeckName || resolvedDeckTitle || t("games_no_deck_selected", "Seçili Deste Yok")} ({validCards.length})
            </span>
          </span>

          {/* Oyuncu Canları (❤️) */}
          <div className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-900 border border-slate-800 text-xs font-mono font-bold text-rose-400">
            <span>{"❤️".repeat(Math.max(0, playerLives)) || "💔"}</span>
            <span className="text-[10px] text-slate-400">({playerLives})</span>
          </div>

          {mysteryBuff > 1 && (
            <span className="text-[10px] font-black text-cyan-300 bg-cyan-950/60 border border-cyan-500/30 px-2 py-0.5 rounded-lg animate-pulse">
              ⚡ {mysteryBuff}x ({mysteryBuffCount})
            </span>
          )}

          <span className="text-xs font-bold text-amber-300 bg-amber-500/10 border border-amber-500/20 px-2.5 py-1 rounded-xl hidden sm:inline">
            {resolvedDeckTitle}
          </span>
          <span className="text-xs font-black text-white px-2.5 py-1 rounded-xl bg-slate-900 border border-slate-800 font-mono">
            {playerScore} {t("game_score_word", "Skor")}
          </span>
        </div>

        <button
          onClick={() => setSoundEnabled(!soundEnabled)}
          className="p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-400 hover:text-white transition cursor-pointer shadow-sm"
          title={soundEnabled ? t("game_sound_off", "Sesi Kapat") : t("game_sound_on", "Sesi Aç")}
        >
          {soundEnabled ? (
            <Volume2 className="w-4 h-4 text-emerald-400" />
          ) : (
            <VolumeX className="w-4 h-4 text-slate-500" />
          )}
        </button>
      </header>

      {/* ========================================================================= */}
      {/* 2. ORTA SAVAŞ ALANI: EPİK SİNEMATİK BOSS SAHNESİ, CAN BARI VE HASAR SAYISI */}
      {/* ========================================================================= */}
      <main className="w-full max-w-4xl mx-auto px-3 sm:px-6 py-2 flex-1 flex flex-col items-center justify-center text-center relative gap-2 overflow-x-hidden">
        {/* 5 Kademeli Seri Çubuğu (0/5 -> 5/5) */}
        <StreakMilestoneBar streak={combo} />

        {/* MOBİL KOMPAKT BOSS KARTI (< sm): Solda Ejderha, Sağda Ad + BOSS Rozeti + HP */}
        <div
          className={`flex sm:hidden w-full items-center gap-3 p-3 rounded-2xl border backdrop-blur-md shadow-md text-left relative overflow-hidden ${
            isDark
              ? "bg-slate-900/75 border-rose-500/30 shadow-[0_0_24px_rgba(244,63,94,0.18)]"
              : isOcean
              ? "bg-[#EDF4FC]/85 border-[#94B6DA]"
              : "bg-white/80 border-slate-300"
          }`}
        >
          <div className="w-20 h-20 shrink-0 relative flex items-center justify-center rounded-xl bg-transparent">
            <img
              src="/bosses/dragon_ignis.png"
              alt={t("game_boss_name", "Antik Volkanik Ejderha Ignis")}
              className={`w-full h-full object-contain transition-all ${
                bossState === "hit"
                  ? "animate-dragon-hit"
                  : bossState === "attack"
                  ? "scale-110 brightness-125"
                  : "animate-dragon-idle"
              }`}
            />
            {damageIndicators.slice(-1).map((dmg) => (
              <div
                key={dmg.id}
                className={`animate-damage-float absolute inset-0 flex items-center justify-center font-black text-base pointer-events-none z-40 ${
                  dmg.isCrit ? "text-amber-300" : "text-rose-300"
                }`}
              >
                {dmg.text}
              </div>
            ))}
          </div>

          <div className="flex-1 min-w-0 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <h2
                className={`text-xs font-black truncate ${
                  isDark ? "text-emerald-400" : isOcean ? "text-[#0B1F38]" : "text-slate-900"
                }`}
              >
                🐉 {t("game_boss_name", "Antik Volkanik Ejderha Ignis")}
              </h2>
              <span className="text-[10px] font-bold font-mono px-2 py-0.5 rounded-full bg-rose-100 text-rose-900 border border-rose-300 dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-500/30 shrink-0">
                BOSS
              </span>
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono font-bold">
              <span className="text-rose-400 flex items-center gap-1 truncate">
                <Flame className="w-3 h-3 text-amber-400 shrink-0" />
                <span>{t("game_boss_hp_lbl", "Can:")} {bossHp} / {MAX_BOSS_HP} HP</span>
              </span>
              <span className="text-amber-300 font-black shrink-0">%{hpPercent}</span>
            </div>

            <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden border border-slate-700/60 p-0.5">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-500 via-rose-500 to-red-600 transition-all duration-500"
                style={{ width: `${hpPercent}%` }}
              />
            </div>
          </div>
        </div>

        {/* MASAÜSTÜ SAHNE ÇERÇEVESİ (sm+) */}
        <div
          className={`hidden sm:flex w-full max-w-md h-44 mx-auto relative items-center justify-center rounded-3xl overflow-hidden border backdrop-blur-md ${
            isDark
              ? "bg-slate-900/50 border-rose-500/30 shadow-[0_0_40px_rgba(244,63,94,0.2)]"
              : isOcean
              ? "bg-[#EDF4FC]/80 border-[#94B6DA] shadow-lg shadow-[#0F2744]/10"
              : "bg-white/80 border-slate-300 shadow-lg"
          }`}
        >
          {/* Arkasında Hafif Kızıl-Kehribar Ortam Parıltısı */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                "radial-gradient(circle at center, rgba(225,29,72,0.25) 0%, rgba(245,158,11,0.1) 40%, transparent 70%)",
            }}
          />

          {/* Uçan Hasar Sayıları (Floating Damage Numbers) */}
          <div className="absolute inset-0 pointer-events-none flex items-center justify-center z-40">
            {damageIndicators.map((dmg) => (
              <div
                key={dmg.id}
                className={`animate-damage-float font-black tracking-wider drop-shadow-[0_4px_16px_rgba(0,0,0,1)] ${
                  dmg.isCrit
                    ? "text-amber-300 text-3xl sm:text-4xl filter drop-shadow-[0_0_12px_rgba(251,191,36,0.8)]"
                    : dmg.text.includes("ISKALANDI")
                    ? "text-rose-400 text-xl font-bold"
                    : "text-rose-200 text-2xl sm:text-3xl"
                }`}
              >
                {dmg.text}
              </div>
            ))}
          </div>

          {/* Boss Görseli (Idle Süzülme ve Hit Sarsıntı Efekti) */}
          <div
            className={`relative z-10 w-40 h-40 flex items-center justify-center transition-all ${
              bossState === "hit"
                ? "animate-dragon-hit"
                : bossState === "attack"
                ? "scale-110 brightness-125"
                : "animate-dragon-idle"
            }`}
          >
            {/* Gerçek Ejderha Görseli */}
            <img
              src="/bosses/dragon_ignis.png"
              alt={t("game_boss_name", "Antik Volkanik Ejderha Ignis")}
              className="w-full h-full object-contain filter drop-shadow-[0_12px_24px_rgba(225,29,72,0.45)]"
              onError={(e) => {
                // Fallback: Yüksek kaliteli şık SVG illüstrasyonu
                (e.target as HTMLImageElement).style.display = "none";
                const fallbackEl = document.getElementById("boss-svg-fallback");
                if (fallbackEl) fallbackEl.style.display = "block";
              }}
            />

            {/* SVG Fallback (Görsel gecikirse veya yüklenemezse devreye girer) */}
            <div id="boss-svg-fallback" style={{ display: "none" }} className="w-full h-full">
              <svg
                viewBox="0 0 200 200"
                className="w-full h-full filter drop-shadow-[0_8px_20px_rgba(244,63,94,0.5)]"
              >
                <circle cx="100" cy="100" r="80" fill="#1e1017" stroke="#e11d48" strokeWidth="2" />
                <path d="M40 70 Q 100 20 160 70 Q 100 120 40 70 Z" fill="#9f1239" />
                <polygon points="100,50 85,90 115,90" fill="#fbbf24" />
                <polygon points="75,85 85,100 80,105" fill="#f59e0b" />
                <polygon points="125,85 115,100 120,105" fill="#f59e0b" />
              </svg>
            </div>
          </div>
        </div>

        {/* Ejderha Adı & Ünvanı (sm+) */}
        <div className="hidden sm:block space-y-0.5">
          <div className="flex items-center justify-center gap-2">
            <h2
              className={`text-base sm:text-lg font-black tracking-wide ${
                isDark ? "text-emerald-400" : isOcean ? "text-[#0B1F38]" : "text-slate-900"
              }`}
            >
              🐉 {t("game_boss_name", "Antik Volkanik Ejderha Ignis")}
            </h2>
            <span className="text-[10px] font-bold font-mono px-2 py-0.5 rounded-full bg-rose-100 text-rose-900 border border-rose-300 dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-500/30">
              BOSS
            </span>
          </div>
          <p
            className={`text-[11px] font-medium ${
              isDark ? "text-slate-300" : isOcean ? "text-[#1E3A5F]" : "text-slate-600"
            }`}
          >
            {t("game_boss_sub", "Magma ve kül efendisi hazineyi savunuyor!")}
          </p>
        </div>

        {/* DİNAMİK LAV CAN BARI (sm+) */}
        <div className="hidden sm:block w-full max-w-md mx-auto space-y-1.5">
          <div className="flex items-center justify-between text-xs font-mono font-bold">
            <span className="text-rose-700 dark:text-rose-400 flex items-center gap-1.5">
              <Flame className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>{t("game_boss_hp_lbl", "Can:")} {bossHp} / {MAX_BOSS_HP} HP</span>
            </span>
            <span className="text-amber-700 dark:text-amber-300 font-black">%{hpPercent}</span>
          </div>
          <div className="w-full h-3.5 bg-slate-800 rounded-full overflow-hidden border border-slate-700/60 p-0.5 shadow-inner">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-500 via-rose-500 to-red-600 transition-all duration-500 shadow-[0_0_12px_rgba(244,63,94,0.6)]"
              style={{ width: `${hpPercent}%` }}
            />
          </div>
        </div>

        {/* Kombo Rozeti */}
        {combo > 1 && (
          <div className="flex items-center gap-1.5 text-xs font-black text-amber-300 animate-pulse bg-amber-500/10 px-3 py-1 rounded-full border border-amber-500/30 shadow-sm">
            <Zap className="w-3.5 h-3.5 fill-amber-400" />
            <span>{t("game_combo_mult", "{n}x Kombo Çarpanı!", { n: combo })}</span>
          </div>
        )}
      </main>

      {/* ========================================================================= */}
      {/* 3. ALT SALDIRI PANELİ: KELİME SORUSU VE 4 SEÇENEK                           */}
      {/* ========================================================================= */}
      <footer className="w-full max-w-2xl mx-auto px-3 sm:px-4 pb-4 sm:pb-6 space-y-2.5 shrink-0">
        {!activeCard ? (
          <div className="p-5 rounded-3xl bg-slate-900 border border-amber-500/40 text-center space-y-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center mx-auto">
              <AlertCircle className="w-5 h-5" />
            </div>
            <p className="text-sm font-black text-white">
              {t("games_pick_deck_prompt", "Çalışmak için bir kelime destesi seçin")}
            </p>
            <p className="text-xs text-slate-300">
              {t("games_pick_deck_min_words", "Bu oyun modu için seçili destede en az 4 kelime bulunmalıdır.")}
            </p>
            {availableDecks.length > 0 && (
              <select
                value={selectedDeckId}
                onChange={(e) => {
                  if (e.target.value) loadDeckById(e.target.value);
                }}
                className="w-full max-w-xs mx-auto block px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white outline-none focus:border-indigo-400 cursor-pointer"
              >
                <option value="">{t("games_select_deck_option", "— Kelime Destesi Seçin —")}</option>
                {availableDecks.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title} {typeof d.card_count === "number" ? `(${d.card_count} kelime)` : ""}
                  </option>
                ))}
              </select>
            )}
          </div>
        ) : (
          <>
            {/* Hedef Kelime (Yüksek Kontrastlı Koyu Saldırı Kartı) */}
            <div
              data-theme-preserve="dark"
              style={{
                backgroundColor: isOcean ? "#122D4E" : "#0f172a",
                color: "#ffffff",
              }}
              className={`text-center py-2.5 px-4 sm:py-4 sm:px-6 rounded-3xl border-2 backdrop-blur-md shadow-xl ${
                isOcean
                  ? "border-[#275182] ring-1 ring-indigo-400/30"
                  : "border-amber-500/40 ring-1 ring-amber-500/30"
              }`}
            >
              <span className="inline-block text-[10px] sm:text-[11px] uppercase font-black tracking-widest text-amber-400 font-mono bg-slate-950 px-3 py-0.5 rounded-full border border-amber-500/40 shadow-sm">
                {t("game_boss_attack_word", "⚔️ SALDIRI KELİMESİ")}
              </span>
              <div className="flex items-center justify-center gap-2.5 mt-1">
                <h3
                  style={{ color: "#ffffff" }}
                  className="text-2xl sm:text-4xl font-extrabold !text-white tracking-wide drop-shadow-[0_2px_12px_rgba(255,255,255,0.35)]"
                >
                  {activeCard.word}
                </h3>
                {activeCard.phonetic && (
                  <span className="text-[11px] sm:text-xs text-indigo-200 font-mono font-bold bg-indigo-950/90 px-2 py-0.5 rounded-lg border border-indigo-500/40 shadow-sm">
                    {activeCard.phonetic}
                  </span>
                )}
              </div>
            </div>

            {/* 4 Şık (Mobilde 2x2 Izgara - 4 şık aynı anda ekrana sığar) */}
            <div className="grid grid-cols-2 gap-2 sm:gap-2.5">
              {options.map((option, idx) => {
                const isSelected = answeredIndex === idx;
                const isCorrectOption = option.trim() === activeCard.meaning.trim();

                let btnStyle = isDark
                  ? "bg-slate-900/90 border-slate-700 text-slate-100 hover:border-rose-500 hover:bg-slate-800 shadow-md"
                  : isOcean
                  ? "bg-[#EDF4FC] border-[#8FB2D8] text-[#0B1F38] hover:border-indigo-500 hover:bg-[#DCE9F7] shadow-sm"
                  : "bg-white border-slate-300 text-slate-900 hover:border-indigo-500 hover:bg-indigo-50/40 shadow-sm";

                if (feedback !== null) {
                  if (isCorrectOption) {
                    btnStyle =
                      "bg-emerald-100 dark:bg-emerald-600/30 border-emerald-500 text-emerald-950 dark:text-emerald-200 shadow-[0_0_15px_rgba(16,185,129,0.4)] ring-1 ring-emerald-400";
                  } else if (isSelected && !isCorrectOption) {
                    btnStyle =
                      "bg-rose-100 dark:bg-rose-600/30 border-rose-500 text-rose-950 dark:text-rose-200 shadow-[0_0_15px_rgba(244,63,94,0.4)] ring-1 ring-rose-400 animate-shake";
                  } else {
                    btnStyle = "bg-slate-100 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 text-slate-500 opacity-40";
                  }
                }

                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={feedback !== null}
                    onClick={() => handleAnswer(option, idx)}
                    className={`p-2.5 sm:py-3.5 sm:px-4 rounded-2xl border text-xs sm:text-sm font-bold text-left transition-all active:scale-95 flex items-center gap-2 min-h-[52px] cursor-pointer ${btnStyle}`}
                  >
                    <span className="text-[10px] sm:text-[11px] font-mono px-1.5 sm:px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-950/90 text-amber-800 dark:text-amber-300 border border-slate-300 dark:border-slate-700 shrink-0 font-bold">
                      [{idx + 1}]
                    </span>
                    <span className="line-clamp-2 leading-tight">{option}</span>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </footer>

      {/* Sıfır Eleme Kurtarma Odası (Respawn Modal) */}
      <RespawnModal
        isOpen={isRespawnOpen}
        cards={validCards}
        onRespawn={() => {
          setIsRespawnOpen(false);
          setHasRespawned(true);
          setPlayerLives(1);
          setFeedback(null);
          setAnsweredIndex(null);
        }}
        onGiveUp={() => {
          setIsRespawnOpen(false);
          setIsDefeated(true);
        }}
      />

      {/* 3 Kapalı Gizemli Sandık Modalı (Pedagojik Kayıpsız) */}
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
    </div>
  );
}
