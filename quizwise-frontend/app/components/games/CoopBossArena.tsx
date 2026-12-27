"use client";

import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import Link from "next/link";
import confetti from "canvas-confetti";
import type { RealtimeChannel } from "@supabase/supabase-js";
import {
  Flame,
  Swords,
  Trophy,
  X,
  Volume2,
  VolumeX,
  Sparkles,
  Users,
  Heart,
  Pause,
  BookOpen,
  Loader2,
  AlertCircle,
  Lock,
} from "lucide-react";
import RespawnModal from "./RespawnModal";
import PostGameWeakWords from "./PostGameWeakWords";
import ClassroomPodiumModal, { PodiumParticipant } from "./ClassroomPodiumModal";
import EndOfMatchChestModal from "./EndOfMatchChestModal";
import { saveArenaMistake } from "../../utils/arenaMistakes";
import { API_BASE } from "../../config";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { useProfile } from "../../context/ProfileContext";
import { supabase } from "../../utils/supabaseClient";
import { normalizePinCode } from "../../utils/pinCodes";
import { sanitizeSharedCards, SharedRoomDeckCard } from "../../hooks/useGameRoomRealtime";
import {
  DeckItem,
  GameWordPair,
  fetchDecksList,
  getActiveDeckCards,
  getActiveDeckId,
  setActiveDeckId,
} from "../../utils/activeDeckStore";

export interface CoopBossArenaProps {
  cards: Array<{ id?: string; word: string; meaning: string; translation?: string; phonetic?: string }>;
  deckTitle?: string;
  className?: string;
  roomCode?: string;
  initialPlayers?: Array<{ id: string; name: string; avatarUrl?: string; isHost?: boolean }>;
  isHost?: boolean;
  isPaused?: boolean;
  onClose: () => void;
  onAwardXP?: (amount: number, label?: string) => void;
  onAwardGold?: (amount: number) => void;
  onStandingsChange?: (standings: PodiumParticipant[]) => void;
}

interface DamageIndicator {
  id: string;
  text: string;
  isCrit: boolean;
  sender?: string;
}

interface PlayerScoreEntry {
  userId: string;
  name: string;
  avatarUrl?: string;
  isHost?: boolean;
  totalDamage: number;
  correctCount: number;
}

function PlayerAvatarBadge({
  avatarUrl,
  name,
}: {
  avatarUrl?: string;
  name: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const cleanUrl = (avatarUrl || "").trim();
  const initial = (name || "U").trim().charAt(0).toUpperCase() || "U";

  if (cleanUrl && !imgFailed) {
    return (
      <img
        src={cleanUrl}
        alt={name}
        onError={() => setImgFailed(true)}
        className="w-7 h-7 rounded-full object-cover shrink-0 border border-slate-700 bg-slate-800"
      />
    );
  }

  return (
    <span className="w-7 h-7 rounded-full bg-indigo-500/25 border border-indigo-400/50 text-indigo-200 font-black text-xs flex items-center justify-center shrink-0 uppercase">
      {initial}
    </span>
  );
}

const MAX_BOSS_HP = 10000;

// Web Audio API Retro Darbe & Zafer Sesleri
const playSoundEffect = (type: "hit" | "crit" | "boss_attack" | "victory") => {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();

    if (type === "hit") {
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
      [523, 659, 783, 1046].forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(f, ctx.currentTime + idx * 0.12);
        gain.gain.setValueAtTime(0.25, ctx.currentTime + idx * 0.12);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + idx * 0.12 + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.12);
        osc.stop(ctx.currentTime + idx * 0.12 + 0.35);
      });
    }
  } catch {}
};

export default function CoopBossArena({
  cards,
  deckTitle,
  className = "Oyun Odası",
  roomCode,
  initialPlayers = [],
  isHost = false,
  isPaused = false,
  onClose,
  onAwardXP,
  onAwardGold,
  onStandingsChange,
}: CoopBossArenaProps) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const { userProfile } = useProfile();

  // Gerçek Kullanıcı Kimliği
  const [fallbackPlayerId, setFallbackPlayerId] = useState<string>("");
  useEffect(() => {
    try {
      let gid = sessionStorage.getItem("vocaship_guest_player_id");
      if (!gid) {
        gid = `player-${Math.random().toString(36).slice(2, 8)}`;
        sessionStorage.setItem("vocaship_guest_player_id", gid);
      }
      setFallbackPlayerId(gid);
    } catch {
      setFallbackPlayerId(`player-${Math.random().toString(36).slice(2, 8)}`);
    }
  }, []);

  const currentUserName =
    userProfile?.full_name ||
    userProfile?.username ||
    user?.fullName ||
    user?.username ||
    t("lb_you", "Sen");
  const normalizedPlayerKey =
    (user?.id || userProfile?.id || "").trim() ||
    (currentUserName && currentUserName !== t("lb_you", "Sen")
      ? currentUserName.trim().toLowerCase()
      : fallbackPlayerId);
  const currentUserId = normalizedPlayerKey;
  const currentUserAvatarUrl = String(userProfile?.avatar_url || "").trim();
  const normalizedRoomCode = useMemo(
    () => (roomCode ? normalizePinCode(roomCode, "GAM").trim().toUpperCase() : ""),
    [roomCode]
  );
  const soloSessionIdRef = useRef<string>(`COOP-${Math.random().toString(36).slice(2, 8).toUpperCase()}`);
  const stableSessionId = normalizedRoomCode || soloSessionIdRef.current;

  // Canlı odada Host dışındaki oyuncular desteyi değiştiremez; yalnızca Host'un destesiyle yarışır
  const isLiveRoom = Boolean(normalizedRoomCode);
  const isRoomGuest = Boolean(roomCode && !isHost);

  const normalizeIncomingCards = useCallback(
    (
      raw?: Array<{ id?: string; word?: string; meaning?: string; translation?: string; phonetic?: string }> | null
    ): GameWordPair[] => {
      if (!Array.isArray(raw)) return [];
      return raw
        .map((c, idx) => ({
          id: c.id || `room-card-${idx}`,
          word: String(c.word || "").trim(),
          meaning: String(c.meaning || c.translation || "").trim(),
          phonetic: c.phonetic ? String(c.phonetic).trim() : undefined,
        }))
        .filter((c) => c.word && c.meaning);
    },
    []
  );

  // Aktif Deste & Gerçek Kelime Seti Durumu
  const [availableDecks, setAvailableDecks] = useState<DeckItem[]>([]);
  const [selectedDeckId, setSelectedDeckId] = useState<string>("");
  const [activeDeckTitle, setActiveDeckTitle] = useState<string>(deckTitle || "");
  const [deckCards, setDeckCards] = useState<GameWordPair[]>(() => {
    const initial = Array.isArray(cards)
      ? cards
          .map((c, idx) => ({
            id: c.id || `init-card-${idx}`,
            word: String(c.word || "").trim(),
            meaning: String(c.meaning || c.translation || "").trim(),
            phonetic: c.phonetic ? String(c.phonetic).trim() : undefined,
          }))
          .filter((c) => c.word && c.meaning)
      : [];
    return initial.length >= 4 ? initial : [];
  });
  const [loadingDeck, setLoadingDeck] = useState<boolean>(() => {
    const validCount = Array.isArray(cards)
      ? cards.filter((c) => c?.word?.trim() && (c?.meaning?.trim() || c?.translation?.trim())).length
      : 0;
    return validCount < 4;
  });

  // Canavar & Tekil Oyuncu Toplam Puan Haritası (Live Leaderboard)
  const [bossHp, setBossHp] = useState<number>(MAX_BOSS_HP);
  const [bossState, setBossState] = useState<"idle" | "hit" | "attack">("idle");
  const [damageIndicators, setDamageIndicators] = useState<DamageIndicator[]>([]);
  const [playerTotals, setPlayerTotals] = useState<Record<string, PlayerScoreEntry>>(() => {
    const seed: Record<string, PlayerScoreEntry> = {};
    for (const p of initialPlayers || []) {
      if (!p?.id) continue;
      seed[p.id] = {
        userId: p.id,
        name: p.name || "Oyuncu",
        avatarUrl: p.avatarUrl || "",
        isHost: Boolean(p.isHost),
        totalDamage: 0,
        correctCount: 0,
      };
    }
    return seed;
  });

  // Oyuncu Durumu
  const [playerDamageDealt, setPlayerDamageDealt] = useState(0);
  const [playerCorrectCount, setPlayerCorrectCount] = useState(0);
  const [playerLives, setPlayerLives] = useState(3);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [currentRound, setCurrentRound] = useState(0);
  const [answeredIndex, setAnsweredIndex] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<"correct" | "wrong" | null>(null);

  // Modal & Maç Sonu Faz Durumları (Canlı odada: playing -> chest -> podium)
  const [isVictory, setIsVictory] = useState(false);
  const [livePhase, setLivePhase] = useState<"playing" | "chest" | "podium">("playing");
  const [showPodium, setShowPodium] = useState(false);
  const [isRespawnOpen, setIsRespawnOpen] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const realtimeChannelRef = useRef<RealtimeChannel | null>(null);
  const victoryTriggeredRef = useRef<boolean>(false);

  // Aktif veya gelen oyuncuyu puan/isim çakışması olmadan liderlik tablosuna işle
  const upsertPlayerScore = useCallback(
    (
      rawKey: string,
      name: string,
      avatarUrl?: string | null,
      damageDelta = 0,
      incomingTotal?: number,
      incomingCorrect?: number,
      isHostFlag?: boolean
    ) => {
      const cleanName = String(name || "").trim() || "Oyuncu";
      const cleanKey = String(rawKey || "").trim() || cleanName.toLowerCase();
      if (!cleanKey) return;

      setPlayerTotals((prev) => {
        const nextMap = { ...prev };
        let targetKey = cleanKey;

        // Aynı isimle daha önce 0 puanlı geçici/farklı key kaydı varsa tek satırda birleştir
        if (!nextMap[targetKey]) {
          const lowerName = cleanName.toLowerCase();
          const sameNameZeroKey = Object.keys(nextMap).find(
            (k) =>
              nextMap[k].name.trim().toLowerCase() === lowerName &&
              nextMap[k].totalDamage === 0
          );
          if (sameNameZeroKey && sameNameZeroKey !== targetKey) {
            const carriedAvatar = nextMap[sameNameZeroKey].avatarUrl;
            const carriedHost = nextMap[sameNameZeroKey].isHost;
            delete nextMap[sameNameZeroKey];
            nextMap[targetKey] = {
              userId: targetKey,
              name: cleanName,
              avatarUrl: (avatarUrl || carriedAvatar || "").trim(),
              isHost: Boolean(isHostFlag || carriedHost),
              totalDamage: 0,
              correctCount: 0,
            };
          }
        }

        const existing = nextMap[targetKey];
        const prevTotal = existing?.totalDamage || 0;
        const prevCorrect = existing?.correctCount || 0;
        const computedTotal = Math.max(
          prevTotal + Math.max(0, damageDelta),
          typeof incomingTotal === "number" ? incomingTotal : 0
        );
        const computedCorrect = Math.max(
          prevCorrect + (damageDelta > 0 ? 1 : 0),
          typeof incomingCorrect === "number" ? incomingCorrect : 0
        );

        nextMap[targetKey] = {
          userId: targetKey,
          name: cleanName || existing?.name || "Oyuncu",
          avatarUrl: String(avatarUrl || existing?.avatarUrl || "").trim(),
          isHost: Boolean(isHostFlag || existing?.isHost),
          totalDamage: computedTotal,
          correctCount: computedCorrect,
        };
        return nextMap;
      });
    },
    []
  );

  const ensurePlayerInTotals = useCallback(
    (uid: string, name: string, avatarUrl?: string, isHostFlag?: boolean) => {
      if (!uid) return;
      upsertPlayerScore(uid, name, avatarUrl, 0, undefined, undefined, isHostFlag);
    },
    [upsertPlayerScore]
  );

  useEffect(() => {
    if (!currentUserId) return;
    ensurePlayerInTotals(currentUserId, currentUserName, currentUserAvatarUrl, isHost);
  }, [currentUserId, currentUserName, currentUserAvatarUrl, isHost, ensurePlayerInTotals]);

  useEffect(() => {
    for (const p of initialPlayers || []) {
      if (p?.id) {
        ensurePlayerInTotals(p.id, p.name || "Oyuncu", p.avatarUrl || "", Boolean(p.isHost));
      }
    }
  }, [initialPlayers, ensurePlayerInTotals]);

  // Deste Seçimi & Kart Yükleme (Host veya solo modda; misafirler asla kendi destesini seçemez)
  const loadDeckById = useCallback(
    async (targetId: string, decksSnapshot?: DeckItem[]) => {
      if (!targetId || isRoomGuest) return;
      setLoadingDeck(true);
      try {
        setSelectedDeckId(targetId);
        setActiveDeckId(targetId);
        const list = decksSnapshot || availableDecks;
        const found = list.find((d) => d.id === targetId);
        const nextTitle = found?.title || activeDeckTitle;
        if (nextTitle) {
          setActiveDeckTitle(nextTitle);
        }
        const loaded = await getActiveDeckCards(targetId, false);
        const cleanLoaded = Array.isArray(loaded) ? loaded : [];
        setDeckCards(cleanLoaded);
        setCurrentRound(0);
        setAnsweredIndex(null);
        setFeedback(null);

        // Host deste değiştirdiğinde odadaki tüm oyunculara anında yayınla + backend'i güncelle
        if (isHost && roomCode) {
          const shared = sanitizeSharedCards(cleanLoaded);
          if (realtimeChannelRef.current && shared.length >= 4) {
            realtimeChannelRef.current
              .send({
                type: "broadcast",
                event: "deck-changed",
                payload: {
                  deckId: targetId,
                  deckTitle: nextTitle,
                  deckCards: shared,
                },
              })
              .catch(() => {});
          }
          fetch(`${API_BASE}/api/v1/gamification/lobby/sync`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              room_code: roomCode,
              deck_title: nextTitle,
              deck_cards: shared,
              status: "running",
            }),
          }).catch(() => {});
        }
      } finally {
        setLoadingDeck(false);
      }
    },
    [availableDecks, isRoomGuest, isHost, roomCode, activeDeckTitle]
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // 1. Canlı odada (hem host hem misafir) bağlı oyuncuları & Host destesini backend'den çek
      if (roomCode) {
        try {
          const normCode = normalizePinCode(roomCode, "GAM");
          const res = await fetch(
            `${API_BASE}/api/v1/gamification/lobby/${encodeURIComponent(normCode)}`,
            { cache: "no-store" }
          );
          if (!cancelled && res.ok) {
            const data = await res.json();
            const hostIdFromDb = String(data?.host_id || "").trim();
            if (hostIdFromDb) {
              ensurePlayerInTotals(
                hostIdFromDb,
                String(data?.host_name || "Host"),
                typeof data?.host_avatar_url === "string" ? data.host_avatar_url : "",
                true
              );
            }
            if (Array.isArray(data?.players)) {
              for (const p of data.players) {
                const pk = String(p?.id || p?.player_key || "").trim();
                if (pk) {
                  upsertPlayerScore(
                    pk,
                    String(p.name || "Oyuncu"),
                    typeof p.avatar_url === "string" ? p.avatar_url : "",
                    0,
                    typeof p.total_damage === "number" ? p.total_damage : undefined,
                    typeof p.correct_count === "number" ? p.correct_count : undefined,
                    Boolean(p.is_host) || (hostIdFromDb !== "" && pk === hostIdFromDb)
                  );
                }
              }
            }
            if (typeof data?.boss_hp === "number") {
              setBossHp((prev) => Math.min(prev, Math.max(0, data.boss_hp)));
            }
            if (isRoomGuest) {
              const hostCards = normalizeIncomingCards(data?.deck_cards);
              if (hostCards.length >= 4) {
                setDeckCards(hostCards);
                if (data?.deck_title) setActiveDeckTitle(String(data.deck_title));
                setLoadingDeck(false);
                return;
              }
            }
          }
        } catch {}
      }

      // Misafir oyuncu sadece Host'un destesini bekler; kendi kütüphanesini yüklemez
      if (isRoomGuest) {
        const propCards = normalizeIncomingCards(cards);
        if (propCards.length >= 4) {
          setDeckCards(propCards);
          if (deckTitle) setActiveDeckTitle(deckTitle);
        }
        setLoadingDeck(false);
        return;
      }

      const list = await fetchDecksList();
      if (cancelled) return;
      setAvailableDecks(list);

      const urlDeckId =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("deckId")?.trim() || null
          : null;
      const storedDeckId = getActiveDeckId();
      const targetId = urlDeckId || storedDeckId || "";

      const propCards = normalizeIncomingCards(cards);
      if (propCards.length >= 4 && !urlDeckId) {
        setDeckCards(propCards);
        const matched = targetId ? list.find((d) => d.id === targetId) : null;
        if (matched) {
          setSelectedDeckId(matched.id);
          setActiveDeckTitle(deckTitle || matched.title);
        } else if (deckTitle) {
          setActiveDeckTitle(deckTitle);
        }
        setLoadingDeck(false);
        return;
      }

      if (targetId) {
        await loadDeckById(targetId, list);
      } else {
        setLoadingDeck(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Zafer / Maç Sonu Durumu
  const handleVictory = useCallback(() => {
    if (victoryTriggeredRef.current) return;
    victoryTriggeredRef.current = true;
    setBossHp((prev) => (isLiveRoom ? prev : 0));
    if (isLiveRoom) {
      setLivePhase("chest");
    } else {
      setIsVictory(true);
      setBossHp(0);
    }
    if (soundEnabled) {
      playSoundEffect("victory");
    }
    if (!isLiveRoom) {
      try {
        confetti({
          particleCount: 150,
          spread: 100,
          origin: { y: 0.5 },
        });
      } catch {}

      if (onAwardXP) {
        onAwardXP(400, t("game_coop_win_xp", "Sınıfça Boss Baskını Zaferi"));
      }
      if (onAwardGold) {
        onAwardGold(250);
      }
    }
  }, [isLiveRoom, soundEnabled, onAwardXP, onAwardGold, t]);

  const latestDeckRef = useRef<{ title: string; cards: GameWordPair[] }>({
    title: activeDeckTitle,
    cards: deckCards,
  });
  latestDeckRef.current = { title: activeDeckTitle, cards: deckCards };

  const latestUserRef = useRef({
    userId: currentUserId,
    name: currentUserName,
    avatarUrl: currentUserAvatarUrl,
  });
  latestUserRef.current = {
    userId: currentUserId,
    name: currentUserName,
    avatarUrl: currentUserAvatarUrl,
  };

  // Tek ve Ortak Supabase Realtime Kanalı (game-room-${roomCode}) — player-attack + presence + room-init
  useEffect(() => {
    if (!normalizedRoomCode || !currentUserId) return;

    const channelName = `game-room-${normalizedRoomCode}`;
    const channel = supabase.channel(channelName, {
      config: {
        presence: { key: `${isHost ? "host" : "player"}:${currentUserId}` },
        broadcast: { self: false },
      },
    });
    realtimeChannelRef.current = channel;

    const syncPresencePlayers = () => {
      try {
        const state = channel.presenceState() as Record<string, Array<Record<string, any>>>;
        Object.values(state || {}).forEach((entries) => {
          if (!Array.isArray(entries)) return;
          for (const entry of entries) {
            const pk = String(entry?.playerKey || entry?.userId || entry?.id || "").trim();
            if (!pk) continue;
            upsertPlayerScore(
              pk,
              String(entry.name || "Oyuncu"),
              typeof entry.avatarUrl === "string" ? entry.avatarUrl : "",
              0,
              typeof entry.totalScore === "number"
                ? entry.totalScore
                : typeof entry.totalDamage === "number"
                ? entry.totalDamage
                : undefined,
              undefined,
              entry.role === "host" || Boolean(entry.isHost)
            );
          }
        });
      } catch {}
    };

    const handleDeckBroadcast = (payload: any) => {
      if (isHost || !payload) return;
      const incoming = normalizeIncomingCards(payload.deckCards);
      if (incoming.length >= 4) {
        setDeckCards(incoming);
        if (payload.deckTitle) setActiveDeckTitle(String(payload.deckTitle));
        setCurrentRound(0);
        setAnsweredIndex(null);
        setFeedback(null);
        setLoadingDeck(false);
      }
    };

    const handleIncomingAttack = (payload: any) => {
      if (!payload) return;
      const pkey = String(
        payload.playerKey || payload.userId || (payload.name ? String(payload.name).trim().toLowerCase() : "")
      ).trim();
      if (!pkey || pkey === currentUserId) return;

      const dmg = Math.max(0, Number(payload.damage) || 0);
      const uname = String(payload.name || payload.studentName || "Oyuncu");
      const uAvatarUrl = typeof payload.avatarUrl === "string" ? payload.avatarUrl : null;
      const incomingTotal =
        typeof payload.totalScore === "number"
          ? payload.totalScore
          : typeof payload.totalDamage === "number"
          ? payload.totalDamage
          : undefined;
      const incomingCorrect =
        typeof payload.correctCount === "number" ? payload.correctCount : undefined;

      upsertPlayerScore(
        pkey,
        uname,
        uAvatarUrl,
        dmg,
        incomingTotal,
        incomingCorrect,
        Boolean(payload.isHost)
      );

      if (dmg > 0) {
        setBossHp((prev) => {
          const next = Math.max(0, prev - dmg);
          if (next <= 0) {
            handleVictory();
          }
          return next;
        });

        setBossState("hit");
        setTimeout(() => setBossState("idle"), 300);
      }
    };

    channel
      .on("presence", { event: "sync" }, syncPresencePlayers)
      .on("presence", { event: "join" }, syncPresencePlayers)
      .on("broadcast", { event: "player-attack" }, ({ payload }: { payload: any }) => {
        handleIncomingAttack(payload);
      })
      .on("broadcast", { event: "player-score" }, ({ payload }: { payload: any }) => {
        handleIncomingAttack(payload);
      })
      .on("broadcast", { event: "boss_attack" }, ({ payload }: { payload: any }) => {
        handleIncomingAttack(payload);
      })
      .on("broadcast", { event: "room-init" }, ({ payload }: { payload: any }) => {
        handleDeckBroadcast(payload);
      })
      .on("broadcast", { event: "deck-changed" }, ({ payload }: { payload: any }) => {
        handleDeckBroadcast(payload);
      })
      .on("broadcast", { event: "request_state" }, () => {
        if (!isHost) return;
        const shared: SharedRoomDeckCard[] = sanitizeSharedCards(latestDeckRef.current.cards);
        channel
          .send({
            type: "broadcast",
            event: "room-init",
            payload: {
              hostId: latestUserRef.current.userId,
              hostName: latestUserRef.current.name,
              mode: "coop_boss",
              status: "running",
              deckTitle: latestDeckRef.current.title,
              deckCards: shared,
            },
          })
          .catch(() => {});
      })
      .on("broadcast", { event: "request_deck" }, () => {
        if (!isHost) return;
        const shared: SharedRoomDeckCard[] = sanitizeSharedCards(latestDeckRef.current.cards);
        if (shared.length >= 4) {
          channel
            .send({
              type: "broadcast",
              event: "room-init",
              payload: {
                deckTitle: latestDeckRef.current.title,
                deckCards: shared,
              },
            })
            .catch(() => {});
        }
      })
      .subscribe(async (subStatus: string) => {
        if (subStatus === "SUBSCRIBED") {
          try {
            await channel.track({
              id: latestUserRef.current.userId,
              playerKey: latestUserRef.current.userId,
              userId: latestUserRef.current.userId,
              name: latestUserRef.current.name,
              avatarUrl: latestUserRef.current.avatarUrl,
              role: isHost ? "host" : "player",
              status: "running",
              mode: "coop_boss",
              deckTitle: latestDeckRef.current.title,
            });
          } catch {}

          if (isHost) {
            const shared = sanitizeSharedCards(latestDeckRef.current.cards);
            if (shared.length >= 4) {
              channel
                .send({
                  type: "broadcast",
                  event: "room-init",
                  payload: {
                    hostId: latestUserRef.current.userId,
                    hostName: latestUserRef.current.name,
                    mode: "coop_boss",
                    status: "running",
                    deckTitle: latestDeckRef.current.title,
                    deckCards: shared,
                  },
                })
                .catch(() => {});
            }
          } else {
            channel
              .send({
                type: "broadcast",
                event: "request_deck",
                payload: { playerKey: currentUserId },
              })
              .catch(() => {});
          }
        }
      });

    return () => {
      realtimeChannelRef.current = null;
      try {
        supabase.removeChannel(channel);
      } catch {}
    };
  }, [normalizedRoomCode, currentUserId, isHost, handleVictory, normalizeIncomingCards, upsertPlayerScore]);

  // Backend yedek senkronu (2.5sn): Realtime paketi kaçsa bile tüm oyuncuların puanı ve ortak Boss HP kesin eşlenir
  useEffect(() => {
    if (!normalizedRoomCode || isVictory) return;
    let cancelled = false;
    const syncScoresFromBackend = async () => {
      try {
        const res = await fetch(
          `${API_BASE}/api/v1/gamification/lobby/${encodeURIComponent(normalizedRoomCode)}`,
          { cache: "no-store" }
        );
        if (cancelled || !res.ok) return;
        const data = await res.json();
        if (!data?.exists) return;
        if (Array.isArray(data.players)) {
          const hostIdFromDb = String(data?.host_id || "").trim();
          for (const p of data.players) {
            const pk = String(p?.id || p?.player_key || "").trim();
            if (!pk) continue;
            upsertPlayerScore(
              pk,
              String(p.name || "Oyuncu"),
              typeof p.avatar_url === "string" ? p.avatar_url : "",
              0,
              typeof p.total_damage === "number" ? p.total_damage : undefined,
              typeof p.correct_count === "number" ? p.correct_count : undefined,
              Boolean(p.is_host) || (hostIdFromDb !== "" && pk === hostIdFromDb)
            );
          }
        }
        if (typeof data.boss_hp === "number") {
          setBossHp((prev) => {
            const next = Math.min(prev, Math.max(0, data.boss_hp));
            if (next <= 0) handleVictory();
            return next;
          });
        }
      } catch {}
    };

    const interval = setInterval(syncScoresFromBackend, 2500);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [normalizedRoomCode, isVictory, upsertPlayerScore, handleVictory]);

  // Tüm oyuncuların toplam hasarı arttıkça ortak Boss HP barını tutarlı tut
  const totalTeamDamage = useMemo(
    () => Object.values(playerTotals).reduce((sum, p) => sum + (p.totalDamage || 0), 0),
    [playerTotals]
  );

  useEffect(() => {
    if (totalTeamDamage <= 0) return;
    const expectedHp = Math.max(0, MAX_BOSS_HP - totalTeamDamage);
    setBossHp((prev) => {
      const next = Math.min(prev, expectedHp);
      if (next <= 0 && !victoryTriggeredRef.current) {
        handleVictory();
      }
      return next;
    });
  }, [totalTeamDamage, handleVictory]);

  // Sıralı Canlı Liderlik Listesi (Yüksek puandan düşüğe; 0 pts dahil tüm bağlı oyuncular)
  const rankedPlayers = useMemo(() => {
    return Object.values(playerTotals).sort(
      (a, b) =>
        b.totalDamage - a.totalDamage ||
        b.correctCount - a.correctCount ||
        a.name.localeCompare(b.name)
    );
  }, [playerTotals]);

  const currentUserRank = useMemo(() => {
    const idx = rankedPlayers.findIndex((p) => p.userId === currentUserId);
    return idx >= 0 ? idx + 1 : 1;
  }, [rankedPlayers, currentUserId]);

  const podiumParticipants: PodiumParticipant[] = useMemo(
    () =>
      rankedPlayers.map((p, idx) => ({
        id: p.userId,
        name: p.name,
        avatarUrl: p.avatarUrl,
        score: p.totalDamage,
        rank: idx + 1,
        isHost: Boolean(p.isHost),
        isCurrentUser: p.userId === currentUserId,
      })),
    [rankedPlayers, currentUserId]
  );

  useEffect(() => {
    if (onStandingsChange) {
      onStandingsChange(podiumParticipants);
    }
  }, [podiumParticipants, onStandingsChange]);

  // Geçerli kartlar & Oyun başında 1 kez karıştırılan tekrarsız soru kuyruğu (questionQueue)
  const validCards = useMemo(
    () => deckCards.filter((c) => c?.word?.trim() && c?.meaning?.trim()),
    [deckCards]
  );
  const deckSignature = useMemo(
    () => validCards.map((c) => `${c.word.trim().toLowerCase()}:${c.meaning.trim().toLowerCase()}`).join("|"),
    [validCards]
  );
  const [questionQueue, setQuestionQueue] = useState<GameWordPair[]>([]);

  useEffect(() => {
    if (validCards.length === 0) {
      setQuestionQueue([]);
      return;
    }
    const shuffled = [...validCards];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    setQuestionQueue(shuffled);
    setCurrentRound(0);
    setAnsweredIndex(null);
    setFeedback(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deckSignature]);

  const hasEnoughCards = validCards.length >= 4 && questionQueue.length >= 4;
  const activeCard = hasEnoughCards
    ? isLiveRoom
      ? questionQueue[currentRound] || null
      : questionQueue[currentRound % questionQueue.length] || null
    : null;

  // 4 Benzersiz Seçenek Üret (aynı anlamları tekilleştir ve jenerik placeholder çeldiricileri ele)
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
        norm.includes("extracted from speaking") ||
        norm === "anlam yok" ||
        norm === "no meaning"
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

    const uniqueOthers = Array.from(uniqueOthersMap.values());
    const shuffledOthers = [...uniqueOthers].sort(() => 0.5 - Math.random()).slice(0, 3);
    return [correct, ...shuffledOthers].sort(() => 0.5 - Math.random());
  }, [currentRound, validCards, activeCard]);

  // Uçan Hasar Sayısı Tetikle
  const triggerDamage = (text: string, isCrit: boolean, sender?: string) => {
    const newIndicator: DamageIndicator = {
      id: `dmg-${Date.now()}-${Math.random()}`,
      text,
      isCrit,
      sender,
    };
    setDamageIndicators((prev) => [...prev, newIndicator]);
    setTimeout(() => {
      setDamageIndicators((prev) => prev.filter((d) => d.id !== newIndicator.id));
    }, 1200);
  };

  // Oyuncunun Soruya Yanıt Vermesi (Canlı odada tekrarsız +1 ilerleme, ara popup / respawn yok)
  const advanceAfterAnswer = (delayMs: number) => {
    setTimeout(() => {
      setFeedback(null);
      setAnsweredIndex(null);
      setCurrentRound((prev) => {
        const nextIdx = prev + 1;
        if (isLiveRoom && nextIdx >= questionQueue.length) {
          setLivePhase("chest");
          return prev;
        }
        return nextIdx;
      });
    }, delayMs);
  };

  const handleAnswer = (choice: string, index: number) => {
    if (
      !activeCard ||
      feedback !== null ||
      answeredIndex !== null ||
      isVictory ||
      livePhase !== "playing" ||
      isPaused
    ) {
      return;
    }

    setAnsweredIndex(index);
    const isCorrect = choice.trim() === activeCard.meaning.trim();

    if (isCorrect) {
      const nextCombo = combo + 1;
      setCombo(nextCombo);
      setMaxCombo((prev) => Math.max(prev, nextCombo));
      setFeedback("correct");

      const isCrit = nextCombo >= 3 || Math.random() > 0.7;
      const damage = isCrit ? 220 + nextCombo * 30 : 120 + nextCombo * 15;

      const prevMine = playerTotals[currentUserId];
      const nextTotalDamage = (prevMine?.totalDamage || 0) + damage;
      const nextCorrectCount = (prevMine?.correctCount || 0) + 1;

      setPlayerDamageDealt(nextTotalDamage);
      setPlayerCorrectCount(nextCorrectCount);

      setBossHp((prev) => {
        const next = Math.max(0, prev - damage);
        if (next <= 0) {
          handleVictory();
        }
        return next;
      });

      upsertPlayerScore(
        currentUserId,
        currentUserName,
        currentUserAvatarUrl || null,
        damage,
        nextTotalDamage,
        nextCorrectCount,
        isHost
      );

      const broadcastPayload = {
        playerKey: currentUserId,
        name: currentUserName,
        avatarUrl: currentUserAvatarUrl || null,
        isHost,
        damage,
        totalDamage: nextTotalDamage,
        totalScore: nextTotalDamage,
        correctCount: nextCorrectCount,
        timestamp: Date.now(),
      };

      // 1. Ortak Supabase Realtime kanalına 'player-attack' & 'player-score' ile anında yayın yap
      if (realtimeChannelRef.current) {
        realtimeChannelRef.current
          .send({
            type: "broadcast",
            event: "player-attack",
            payload: broadcastPayload,
          })
          .catch(() => {});
        realtimeChannelRef.current
          .send({
            type: "broadcast",
            event: "player-score",
            payload: broadcastPayload,
          })
          .catch(() => {});
      }

      // 2. Merkezi Backend / Supabase DB'ye de kaydet (WebSocket kopması / geç katılım güvencesi)
      if (normalizedRoomCode) {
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
              damage,
              total_damage: nextTotalDamage,
              total_score: nextTotalDamage,
              correct_count: nextCorrectCount,
            }),
          }
        ).catch(() => {});
      }

      if (soundEnabled) {
        playSoundEffect(isCrit ? "crit" : "hit");
      }

      setBossState("hit");
      setTimeout(() => setBossState("idle"), 400);

      triggerDamage(
        isCrit
          ? `${currentUserName}: -${damage} ${t("game_coop_crit", "KRİTİK! 💥")}`
          : `${currentUserName}: -${damage} ${t("game_coop_dmg", "HASAR! 🗡️")}`,
        isCrit
      );

      advanceAfterAnswer(650);
    } else {
      setFeedback("wrong");
      setCombo(0);

      saveArenaMistake({
        word: activeCard.word,
        meaning: activeCard.meaning,
        phonetic: activeCard.phonetic,
        gameType: "coop_boss_raid",
      });

      if (soundEnabled) {
        playSoundEffect("boss_attack");
      }

      setBossState("attack");
      setTimeout(() => setBossState("idle"), 450);

      triggerDamage(t("game_boss_missed", "ISKALANDI! 🔥"), false);

      // Canlı odada yanlış cevapta eleme veya Respawn ara ekranı açılmaz; 0 puanla sıradaki kelimeye geçilir
      if (!isLiveRoom) {
        setPlayerLives((prevLives) => {
          const next = prevLives - 1;
          if (next <= 0) {
            setTimeout(() => {
              setIsRespawnOpen(true);
            }, 600);
            return 0;
          }
          return next;
        });
      }

      advanceAfterAnswer(700);
    }
  };

  const hpPercent = Math.max(0, Math.round((bossHp / MAX_BOSS_HP) * 100));
  const displayDeckName =
    activeDeckTitle ||
    availableDecks.find((d) => d.id === selectedDeckId)?.title ||
    t("games_no_deck_selected", "Seçili Deste Yok");
  const leaderboardTitle = t(
    "game_coop_live_leaderboard",
    language === "tr" ? "Canlı Sıralama" : "Live Leaderboard"
  );

  // CANLI ODA MAÇ SONU AKIŞI: 1) ÖNCE SANDIK (phase="chest") -> 2) SONRA PODYUM (phase="podium")
  if (isLiveRoom && livePhase === "chest") {
    return (
      <EndOfMatchChestModal
        isOpen={true}
        sessionId={stableSessionId}
        gameTitle={t("game_coop_podium_title", "🐉 Sınıfça Ortak Boss Baskını")}
        rank={currentUserRank}
        score={playerDamageDealt}
        correctCount={playerCorrectCount}
        totalQuestions={questionQueue.length}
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
        sessionId={stableSessionId}
        roomCode={normalizedRoomCode || undefined}
        gameTitle={t("game_coop_podium_title", "🐉 Sınıfça Ortak Boss Baskını")}
        currentUserRank={currentUserRank}
        currentUserId={currentUserId}
        currentUserName={currentUserName}
        participants={podiumParticipants}
      />
    );
  }

  // SOLO ZAFER EKRANI & SINIF HATA RÖNTGENİ
  if (isVictory) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col bg-[#0B0F19] text-slate-100 p-4 sm:p-6 overflow-y-auto">
        <div className="max-w-4xl mx-auto w-full space-y-6 py-6 animate-in fade-in duration-300">
          <div className="p-6 rounded-3xl bg-gradient-to-r from-amber-500/20 via-rose-500/20 to-purple-500/20 border-2 border-amber-400 text-center space-y-2 shadow-2xl relative overflow-hidden">
            <span className="text-4xl sm:text-5xl block animate-bounce">🏆 🐉</span>
            <h2 className="text-2xl sm:text-4xl font-black text-amber-300 tracking-tight">
              {t("game_coop_victory_hdr", "SINIFÇA ZAFER! ANTİK IGNIS DEVRİLDİ!")}
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 max-w-xl mx-auto">
              {t("game_coop_victory_desc", "Tüm sınıf tek bir yürek olarak 10.000 HP ejderhayı dize getirdi. Senin katkın:")}{" "}
              <strong className="text-amber-400 font-mono">
                {playerDamageDealt.toLocaleString()} {t("game_coop_dmg_unit", "Hasar")}
              </strong>
              !
            </p>

            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowPodium(true)}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 text-slate-950 font-black text-xs flex items-center gap-2 shadow-lg shadow-amber-500/25 transition active:scale-95 cursor-pointer"
              >
                <Trophy className="w-4 h-4" />
                <span>{t("game_coop_open_podium", "🥇 Sınıf Podyumunu Aç")}</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs transition cursor-pointer"
              >
                {t("game_back_arena", "Arenaya Dön")}
              </button>
            </div>
          </div>

          <PostGameWeakWords className={className} isHost={isHost} />

          {showPodium && (
            <ClassroomPodiumModal
              isOpen={showPodium}
              onClose={() => setShowPodium(false)}
              sessionId={stableSessionId}
              roomCode={normalizedRoomCode || undefined}
              gameTitle={t("game_coop_podium_title", "🐉 Sınıfça Ortak Boss Baskını")}
              currentUserRank={currentUserRank}
              currentUserId={currentUserId}
              currentUserName={currentUserName}
              participants={podiumParticipants}
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0B0F19] text-slate-100 overflow-y-auto">
      {/* 1. ÜST ŞERİT: MOD BİLGİSİ, AKTİF DESTE ROZETİ, CAN BARI VE KONTROLLER */}
      <header
        data-theme-preserve="dark"
        className="w-full bg-slate-950/90 border-b border-slate-800 px-4 py-3 sticky top-0 z-20 backdrop-blur-md"
      >
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400 shrink-0">
              <Swords className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-sm sm:text-base font-black text-white truncate">
                  {t("game_coop_title", "🐉 Sınıfça Ortak Boss Baskını (Co-op Raid)")}
                </h1>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30 shrink-0">
                  {roomCode || className}
                </span>
                {/* AKTİF DESTE ROZETİ (MİSAFİRLERDE YALNIZCA OKUNABİLİR) */}
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-500/20 text-indigo-200 border border-indigo-400/40 flex items-center gap-1 shrink-0">
                  {isRoomGuest ? (
                    <Lock className="w-3 h-3 text-indigo-300" />
                  ) : (
                    <BookOpen className="w-3 h-3 text-indigo-300" />
                  )}
                  <span>
                    📚 {t("game_deck_lbl", "Deste:")} {displayDeckName} ({validCards.length} {t("game_words_unit", "kelime")})
                    {isRoomGuest ? ` • ${t("game_host_pick_tag", "Host seçimi")}` : ""}
                  </span>
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                {t("game_coop_shared_bar", "Tüm sınıf tek hedefe saldırıyor • Ortak Bar:")} {bossHp.toLocaleString()} / 10.000 HP
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* İlerleme Sayacı: Soru X / Y */}
            {questionQueue.length > 0 && (
              <div className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-mono font-black text-indigo-300">
                {t("game_question_short", "Soru")} {Math.min(currentRound + 1, questionQueue.length)} / {questionQueue.length}
              </div>
            )}

            {/* Yalnızca Solo modda canlar gösterilir; canlı odada eleme/canlanma yoktur */}
            {!isLiveRoom && (
              <div className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800">
                <span className="text-[10px] text-slate-400 font-bold mr-1">{t("game_coop_lives", "Canın:")}</span>
                {[1, 2, 3].map((heart) => (
                  <Heart
                    key={heart}
                    className={`w-4 h-4 transition-all ${
                      playerLives >= heart
                        ? "text-rose-500 fill-rose-500"
                        : "text-slate-700"
                    }`}
                  />
                ))}
              </div>
            )}

            <div className="px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/30 hidden sm:flex items-center gap-1.5">
              <Flame className="w-3.5 h-3.5 text-amber-400" />
              <span className="text-xs font-mono font-black text-amber-300">
                {playerDamageDealt.toLocaleString()} pts
              </span>
            </div>

            <button
              type="button"
              onClick={() => setSoundEnabled(!soundEnabled)}
              className="p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-400 hover:text-white transition cursor-pointer"
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-400 hover:text-rose-400 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {isPaused && (
        <div className="w-full bg-amber-500/90 text-slate-950 px-4 py-2 text-center text-xs sm:text-sm font-black flex items-center justify-center gap-2 shadow-lg animate-pulse">
          <Pause className="w-4 h-4" />
          <span>{t("game_coop_paused_banner", "⏸️ DERS MOLASI: Öğretmen kelimeyi tahtada açıklıyor. Ekran kilitlendi!")}</span>
        </div>
      )}

      {/* 2. ORTA SAHNE: DEV EJDERHA & CANLI SIRALAMA (LIVE LEADERBOARD) */}
      <main className="max-w-6xl mx-auto w-full p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-6 flex-1 items-start">
        <section className="space-y-5">
          {/* BOSS SAHNESİ KARTI */}
          <div
            data-theme-preserve="dark"
            className="relative rounded-3xl bg-gradient-to-b from-slate-900 via-rose-950/20 to-slate-950 border-2 border-slate-800 p-6 flex flex-col items-center justify-center min-h-[280px] sm:min-h-[320px] overflow-hidden shadow-2xl"
          >
            <div className="w-full max-w-lg space-y-1.5 mb-4 z-10">
              <div className="flex items-center justify-between text-xs font-bold font-mono">
                <span className="text-rose-400 flex items-center gap-1.5">
                  <Flame className="w-4 h-4 text-rose-500 animate-pulse" />
                  <span>{t("game_coop_dragon_name", "Antik Lav Ejderhası Ignis")}</span>
                </span>
                <span className="text-white font-black">
                  {bossHp.toLocaleString()} / {MAX_BOSS_HP.toLocaleString()} HP (%{hpPercent})
                </span>
              </div>

              <div className="w-full h-4 rounded-full bg-slate-950 border border-rose-900/60 overflow-hidden shadow-inner relative">
                <div
                  className="h-full bg-gradient-to-r from-red-600 via-rose-500 to-amber-500 transition-all duration-500 rounded-full"
                  style={{ width: `${hpPercent}%` }}
                />
              </div>
            </div>

            <div className="relative my-2">
              <div
                className={`w-40 h-40 sm:w-52 sm:h-52 rounded-3xl flex items-center justify-center transition-transform duration-300 select-none ${
                  bossState === "hit"
                    ? "scale-90 rotate-3 filter brightness-150 animate-shake"
                    : bossState === "attack"
                    ? "scale-110 -translate-y-2 filter drop-shadow-[0_0_30px_rgba(244,63,94,0.6)]"
                    : "animate-float"
                }`}
              >
                <img
                  src="/bosses/dragon_ignis.png"
                  alt="Ignis Dragon Boss"
                  className="w-full h-full object-contain filter drop-shadow-[0_10px_20px_rgba(0,0,0,0.8)]"
                  onError={(e) => {
                    (e.target as any).style.display = "none";
                  }}
                />
                <span className="text-7xl sm:text-8xl drop-shadow-2xl">🐉</span>
              </div>

              {damageIndicators.map((dmg) => (
                <div
                  key={dmg.id}
                  className={`absolute top-4 left-1/2 -translate-x-1/2 font-black font-mono text-sm sm:text-base animate-bounce px-3 py-1 rounded-xl shadow-lg whitespace-nowrap pointer-events-none z-30 ${
                    dmg.isCrit
                      ? "bg-amber-500 text-slate-950 border-2 border-yellow-300 scale-110 shadow-amber-500/40"
                      : "bg-rose-600 text-white border border-rose-400"
                  }`}
                >
                  {dmg.text}
                </div>
              ))}
            </div>
          </div>

          {/* OYUNCUNUN SORU & SALDIRI PANELİ */}
          <div className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900/90 border border-slate-300 dark:border-slate-800 shadow-xl space-y-4">
            {loadingDeck ? (
              <div className="py-10 flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-400">
                <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
                <span className="text-xs font-bold">
                  {isRoomGuest
                    ? t("games_waiting_host_deck", "Host'un seçtiği kelime destesi yükleniyor...")
                    : t("games_loading_deck", "Aktif kelime destesi yükleniyor...")}
                </span>
              </div>
            ) : !hasEnoughCards || !activeCard ? (
              <div className="py-6 px-4 rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/30 text-center space-y-4">
                <div className="w-11 h-11 rounded-2xl bg-amber-500/20 text-amber-600 dark:text-amber-300 flex items-center justify-center mx-auto">
                  <AlertCircle className="w-6 h-6" />
                </div>
                {isRoomGuest ? (
                  <div className="space-y-1">
                    <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                      {t("games_waiting_host_deck_title", "Host'un kelime destesi bekleniyor...")}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 max-w-md mx-auto">
                      {t(
                        "games_waiting_host_deck_desc",
                        "Bu odada çalışılacak desteyi yalnızca oyun kurucusu (Host) belirler. Deste seçildiğinde sorular otomatik açılacaktır."
                      )}
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="space-y-1">
                      <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                        {t("games_pick_deck_prompt", "Çalışmak için bir kelime destesi seçin")}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-300 max-w-md mx-auto">
                        {t(
                          "games_pick_deck_min_words",
                          "Bu oyun modu için seçili destede en az 4 kelime bulunmalıdır. Aşağıdan hemen bir deste seçebilirsiniz."
                        )}
                      </p>
                    </div>

                    {availableDecks.length > 0 ? (
                      <div className="max-w-sm mx-auto">
                        <select
                          value={selectedDeckId}
                          onChange={(e) => {
                            if (e.target.value) loadDeckById(e.target.value);
                          }}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-indigo-500 cursor-pointer"
                        >
                          <option value="">
                            {t("games_select_deck_option", "— Kelime Destesi Seçin —")}
                          </option>
                          {availableDecks.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.title} {typeof d.card_count === "number" ? `(${d.card_count} kelime)` : ""}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <Link
                        href="/"
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition"
                      >
                        <BookOpen className="w-4 h-4" />
                        <span>{t("games_go_word_pool", "Kelime Havuzuna Git & Deste Oluştur")}</span>
                      </Link>
                    )}
                  </>
                )}
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-amber-700 dark:text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{t("game_coop_answer_prompt", "Doğru Cevapla ve Ejderhaya Hasar Vur!")}</span>
                  </span>

                  <div className="flex items-center gap-2">
                    {/* Deste değiştirme yalnızca Host'a (veya tek kişilik oyuna) açıktır */}
                    {!isRoomGuest && availableDecks.length > 1 && (
                      <select
                        value={selectedDeckId}
                        onChange={(e) => {
                          if (e.target.value) loadDeckById(e.target.value);
                        }}
                        aria-label={t("active_deck_label", "Aktif Deste")}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-[11px] font-bold text-slate-800 dark:text-slate-200 outline-none cursor-pointer max-w-[180px]"
                      >
                        {availableDecks.map((d) => (
                          <option key={d.id} value={d.id}>
                            📚 {d.title}
                          </option>
                        ))}
                      </select>
                    )}

                    {combo > 1 && (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-500 text-slate-950 animate-pulse">
                        🔥 {combo}x {t("game_combo_word", "Kombo")}
                      </span>
                    )}
                  </div>
                </div>

                <div className="text-center py-2">
                  <h3 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white font-mono tracking-wide">
                    {activeCard.word}
                  </h3>
                  {activeCard.phonetic && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 font-mono mt-0.5">{activeCard.phonetic}</p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {options.map((opt, idx) => {
                    const isSelected = answeredIndex === idx;
                    const isCorrect = opt.trim() === activeCard.meaning.trim();

                    let btnStyle =
                      "bg-slate-50 hover:bg-indigo-50 dark:bg-slate-950/80 dark:hover:bg-slate-800 border-slate-300 dark:border-slate-800 text-slate-900 dark:text-slate-200";

                    if (feedback !== null) {
                      if (isCorrect) {
                        btnStyle =
                          "bg-emerald-100 dark:bg-emerald-500/20 border-emerald-500 text-emerald-950 dark:text-emerald-300 font-black shadow-md shadow-emerald-500/20";
                      } else if (isSelected) {
                        btnStyle =
                          "bg-rose-100 dark:bg-rose-500/20 border-rose-500 text-rose-950 dark:text-rose-300";
                      }
                    }

                    return (
                      <button
                        key={`${idx}-${opt}`}
                        type="button"
                        disabled={feedback !== null || isPaused}
                        onClick={() => handleAnswer(opt, idx)}
                        className={`p-3.5 sm:p-4 rounded-2xl border text-xs sm:text-sm font-semibold text-left transition-all cursor-pointer active:scale-98 ${btnStyle}`}
                      >
                        <span className="text-slate-600 dark:text-slate-400 font-mono mr-2">{idx + 1}.</span>
                        <span>{opt}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </section>

        {/* SAĞ: CANLI SIRALAMA (LIVE LEADERBOARD — TEKİL OYUNCULAR & TOPLAM PUAN) */}
        <aside
          data-theme-preserve="dark"
          className="p-4 sm:p-5 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-xl space-y-4"
        >
          <div className="flex items-center justify-between pb-2.5 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-400" />
              <h4 className="text-xs sm:text-sm font-black text-white">
                {leaderboardTitle}
              </h4>
            </div>
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-slate-950 border border-slate-800 text-[11px] font-mono font-bold text-emerald-400">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>{rankedPlayers.length}</span>
            </div>
          </div>

          {/* Tekil Oyuncular — Toplam Puanlara Göre Büyükten Küçüğe Sıralı */}
          <div className="space-y-2 max-h-[380px] overflow-y-auto pr-0.5">
            {rankedPlayers.map((player, idx) => {
              const rank = idx + 1;
              const isFirst = rank === 1;
              const isMe = player.userId === currentUserId;
              const rankBadge =
                rank === 1 ? "👑" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : `#${rank}`;

              return (
                <div
                  key={player.userId}
                  className={`p-2.5 rounded-2xl border flex items-center justify-between gap-2 text-xs transition-all duration-300 ${
                    isFirst
                      ? "bg-amber-500/15 border-amber-400/60 ring-1 ring-amber-400/30 shadow-lg shadow-amber-500/10"
                      : isMe
                      ? "bg-indigo-500/15 border-indigo-400/40"
                      : "bg-slate-950/75 border-slate-800/80"
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-6 text-center font-mono font-black shrink-0 ${
                        isFirst
                          ? "text-base text-amber-300"
                          : rank <= 3
                          ? "text-sm"
                          : "text-[11px] text-slate-400"
                      }`}
                    >
                      {rankBadge}
                    </span>
                    <PlayerAvatarBadge avatarUrl={player.avatarUrl} name={player.name} />
                    <span
                      className={`font-bold truncate ${
                        isFirst ? "text-amber-100" : "text-white"
                      }`}
                    >
                      {player.name}
                    </span>
                    {player.isHost && (
                      <span className="px-1.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/50 text-[9px] font-black text-amber-300 shrink-0">
                        👑 Host
                      </span>
                    )}
                  </div>

                  <span
                    className={`font-mono font-black shrink-0 tabular-nums ${
                      isFirst && player.totalDamage > 0
                        ? "text-amber-300"
                        : player.totalDamage > 0
                        ? "text-emerald-300"
                        : "text-slate-500"
                    }`}
                  >
                    {player.totalDamage.toLocaleString()} pts
                  </span>
                </div>
              );
            })}

            {rankedPlayers.length === 0 && (
              <div className="py-8 px-3 rounded-2xl bg-slate-950/60 border border-dashed border-slate-800 text-center space-y-1.5">
                <Users className="w-5 h-5 text-slate-500 mx-auto" />
                <p className="text-xs text-slate-400 leading-relaxed">
                  {t(
                    "game_coop_feed_empty",
                    "Bağlı oyuncular doğru cevap verdikçe canlı sıralama burada güncellenecek."
                  )}
                </p>
              </div>
            )}
          </div>

          <div className="p-3 rounded-2xl bg-slate-950/80 border border-slate-800 text-[11px] text-slate-400 space-y-1">
            <span className="font-bold text-white block">{t("game_coop_solidarity_t", "🤝 Sınıf Dayanışması")}</span>
            <p className="leading-snug">
              {t("game_coop_solidarity_d", "Bağlı tüm gerçek oyuncuların doğru cevapları tek ortak boss barına ve canlı sıralamaya anlık işlenir.")}
            </p>
          </div>
        </aside>
      </main>

      {!isLiveRoom && (
        <RespawnModal
          isOpen={isRespawnOpen}
          cards={validCards}
          onRespawn={() => {
            setIsRespawnOpen(false);
            setPlayerLives(1);
          }}
          onGiveUp={() => {
            setIsRespawnOpen(false);
            onClose();
          }}
        />
      )}
    </div>
  );
}
