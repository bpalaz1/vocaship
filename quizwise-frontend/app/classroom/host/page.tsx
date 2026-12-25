"use client";

import React, { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import {
  Users,
  Play,
  Pause,
  Square,
  Sparkles,
  Trophy,
  Flame,
  Swords,
  Coins,
  Zap,
  ArrowLeft,
  Maximize2,
  Minimize2,
  RefreshCw,
  Copy,
  Check,
  Radio,
  BookOpen,
  Volume2,
  AlertTriangle,
  School,
  Gamepad2,
} from "lucide-react";
import confetti from "canvas-confetti";
import CoopBossArena from "../../components/games/CoopBossArena";
import BossFightGame from "../../components/games/BossFightGame";
import GoldQuestGame from "../../components/games/GoldQuestGame";
import SpeedRecallGame from "../../components/games/SpeedRecallGame";
import WordScrambleGame from "../../components/games/WordScrambleGame";
import MatchGame from "../../components/games/MatchGame";
import GravityGame from "../../components/games/GravityGame";
import PostGameWeakWords from "../../components/games/PostGameWeakWords";
import ClassroomPodiumModal, { PodiumParticipant } from "../../components/games/ClassroomPodiumModal";
import { API_BASE } from "../../config";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { useProfile } from "../../context/ProfileContext";
import { useGameRoomRealtime, sanitizeSharedCards } from "../../hooks/useGameRoomRealtime";
import { getInitialJoinBaseUrl, getJoinBaseUrl } from "../../utils/joinBaseUrl";
import { generateGamePin } from "../../utils/pinCodes";
import {
  DeckItem,
  GameWordPair,
  fetchDecksList,
  getActiveDeckCards,
  getActiveDeckId,
  setActiveDeckId,
  toFlashcardItems,
} from "../../utils/activeDeckStore";

export type HostGameMode =
  | "coop_boss"
  | "boss_fight"
  | "gold_raid"
  | "speed_recall"
  | "word_scramble"
  | "match"
  | "gravity";

function resolveModeFromQuery(raw?: string | null): HostGameMode | null {
  const clean = String(raw || "").trim().toLowerCase();
  if (!clean) return null;
  switch (clean) {
    case "coop_boss":
    case "boss_raid":
      return "coop_boss";
    case "boss_fight":
      return "boss_fight";
    case "gold_raid":
    case "gold_quest":
      return "gold_raid";
    case "speed_recall":
      return "speed_recall";
    case "word_scramble":
      return "word_scramble";
    case "match":
      return "match";
    case "gravity":
      return "gravity";
    default:
      return null;
  }
}

interface ConnectedStudent {
  id: string;
  name: string;
  avatarUrl?: string;
  status: "ready" | "in_game";
}

function LobbyAvatarBadge({ avatarUrl, name }: { avatarUrl?: string; name: string }) {
  const [failed, setFailed] = useState(false);
  const url = (avatarUrl || "").trim();
  const initial = (name || "U").trim().charAt(0).toUpperCase() || "U";
  if (url && !failed) {
    return (
      <img
        src={url}
        alt={name}
        onError={() => setFailed(true)}
        className="w-6 h-6 rounded-full object-cover shrink-0 border border-slate-700"
      />
    );
  }
  return (
    <span className="w-6 h-6 rounded-full bg-indigo-500/25 border border-indigo-400/50 text-indigo-200 font-black text-[11px] flex items-center justify-center shrink-0 uppercase">
      {initial}
    </span>
  );
}

function HostConsoleContent() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const { userProfile } = useProfile();
  const router = useRouter();
  const searchParams = useSearchParams();

  const rawUrlMode = searchParams.get("game") || searchParams.get("mode");
  const initialMode: HostGameMode = resolveModeFromQuery(rawUrlMode) || "coop_boss";

  // Tek doğru oyun modu kaynağı (URL ?game= / ?mode= ile senkron)
  const [selectedMode, setSelectedMode] = useState<HostGameMode>(initialMode);
  const [unsupportedUrlMode, setUnsupportedUrlMode] = useState<string | null>(
    rawUrlMode && !resolveModeFromQuery(rawUrlMode) ? rawUrlMode : null
  );
  const activeGameMode: HostGameMode = selectedMode;
  const [durationGoal, setDurationGoal] = useState<string>("boss_barrage"); // '3m' | '5m' | 'boss_barrage'
  const [className, setClassName] = useState<string>(() => t("brd_host_default_room", "Sosyal Oyun Odası"));
  const [classPin, setClassPin] = useState<string>("");
  const [pinReady, setPinReady] = useState<boolean>(false);
  const [fallbackHostId, setFallbackHostId] = useState<string>("host-session");
  const [origin, setOrigin] = useState<string>(getInitialJoinBaseUrl);
  const roomCreationSeqRef = React.useRef<number>(0);

  // Oyun Durumu
  const [gameStatus, setGameStatus] = useState<"lobby" | "running" | "ended">("lobby");
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [copiedPin, setCopiedPin] = useState<boolean>(false);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  // Gerçek katılımcı listesi (Backend DB + Supabase Realtime Presence birleşimi)
  const [backendStudents, setBackendStudents] = useState<ConnectedStudent[]>([]);
  const [finalStandings, setFinalStandings] = useState<PodiumParticipant[]>([]);
  const [showPodium, setShowPodium] = useState<boolean>(false);
  const [showWeakWords, setShowWeakWords] = useState<boolean>(false);
  const [hostDecks, setHostDecks] = useState<DeckItem[]>([]);
  const [selectedDeckId, setSelectedDeckId] = useState<string>("");
  const [activeDeckTitle, setActiveDeckTitle] = useState<string>("");
  const [activeDeckCards, setActiveDeckCards] = useState<GameWordPair[]>([]);
  const [loadingHostDeck, setLoadingHostDeck] = useState<boolean>(false);

  const handleSelectHostDeck = React.useCallback(
    async (nextDeckId: string, decksSnapshot?: DeckItem[]) => {
      if (!nextDeckId) return;
      setLoadingHostDeck(true);
      setSelectedDeckId(nextDeckId);
      setActiveDeckId(nextDeckId);
      const list = decksSnapshot || hostDecks;
      const found = list.find((d) => d.id === nextDeckId);
      if (found) setActiveDeckTitle(found.title);
      try {
        const loaded = await getActiveDeckCards(nextDeckId, false);
        setActiveDeckCards(Array.isArray(loaded) ? loaded : []);
      } finally {
        setLoadingHostDeck(false);
      }
    },
    [hostDecks]
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const decks = await fetchDecksList();
      if (cancelled) return;
      setHostDecks(decks);
      const urlDeckId = searchParams.get("deckId")?.trim() || null;
      const targetId = urlDeckId || getActiveDeckId() || decks[0]?.id || "";
      if (targetId) {
        setSelectedDeckId(targetId);
        const found = decks.find((d) => d.id === targetId);
        if (found) setActiveDeckTitle(found.title);
        const loaded = await getActiveDeckCards(targetId, false);
        if (!cancelled) {
          setActiveDeckCards(Array.isArray(loaded) ? loaded : []);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [searchParams]);

  const hostId = user?.id || userProfile?.id || fallbackHostId;
  const hostName =
    userProfile?.full_name ||
    userProfile?.username ||
    user?.fullName ||
    user?.username ||
    "Host";
  const hostAvatarUrl = String(userProfile?.avatar_url || "").trim();

  const sharedDeckCards = React.useMemo(
    () => sanitizeSharedCards(activeDeckCards),
    [activeDeckCards]
  );

  // Eski oturumlardan kod devralmadan her yeni lobi/mod/yenileme için benzersiz GAM-XXXX oda kodu üret
  const createFreshRoom = React.useCallback(
    async (modeOverride?: HostGameMode, durationOverride?: string) => {
      const seq = ++roomCreationSeqRef.current;
      const modeToUse = modeOverride || selectedMode;
      const durationToUse = durationOverride || durationGoal;

      // 1. Anında gecikmesiz rastgele fallback kodu üret (crypto.getRandomValues)
      const localPin = generateGamePin();
      setBackendStudents([]);
      setClassPin(localPin);
      setPinReady(true);

      // 2. Backend'den secrets.choice() + aktif oda çakışma kontrolü ile kesin benzersiz kod al
      try {
        const res = await fetch(`${API_BASE}/api/v1/gamification/lobby/create`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            host_id: hostId,
            host_name: hostName,
            host_avatar_url: hostAvatarUrl,
            mode: modeToUse,
            duration_goal: durationToUse,
            room_name: className,
            status: "lobby",
            deck_title: activeDeckTitle,
            deck_cards: sharedDeckCards,
          }),
        });
        if (res.ok && seq === roomCreationSeqRef.current) {
          const data = await res.json();
          if (data?.room_code && typeof data.room_code === "string") {
            setClassPin(data.room_code);
          }
        }
      } catch {
        // Backend erişilemezse localPin (crypto.getRandomValues) ile Supabase Realtime üzerinden devam et
      }
    },
    [selectedMode, durationGoal, hostId, hostName, hostAvatarUrl, className, activeDeckTitle, sharedDeckCards]
  );

  useEffect(() => {
    setOrigin(getJoinBaseUrl());
    try {
      // Eski sürümlerden kalabilecek sabit/eski oda kodu cache'ini temizle
      sessionStorage.removeItem("vocaship_active_game_room_pin");
      localStorage.removeItem("vocaship_active_game_room_pin");
      let hid = sessionStorage.getItem("vocaship_host_session_id");
      if (!hid) {
        hid = `host-${Math.random().toString(36).slice(2, 10)}`;
        sessionStorage.setItem("vocaship_host_session_id", hid);
      }
      setFallbackHostId(hid);
    } catch {}
  }, []);

  // Her yeni lobi açılışında veya URL ?game= / ?mode= parametresi değiştiğinde tek doğru oyun modunu senkronize et
  useEffect(() => {
    const rawParam = searchParams.get("game") || searchParams.get("mode");
    const resolved = resolveModeFromQuery(rawParam);
    if (rawParam && !resolved) {
      setUnsupportedUrlMode(rawParam);
      return;
    }
    setUnsupportedUrlMode(null);
    const modeFromUrl: HostGameMode = resolved || "coop_boss";
    setSelectedMode(modeFromUrl);
    createFreshRoom(modeFromUrl, durationGoal);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Ortak Supabase Realtime kanalı (game-room-${roomCode}) — Presence + Broadcast (Host destesi dahil)
  const { presencePlayers, broadcastStartGame } = useGameRoomRealtime({
    roomCode: classPin,
    role: "host",
    userId: hostId,
    userName: hostName,
    mode: selectedMode,
    durationGoal,
    roomName: className,
    status: gameStatus,
    deckId: selectedDeckId,
    deckTitle: activeDeckTitle,
    deckCards: sharedDeckCards,
    enabled: pinReady && Boolean(classPin) && gameStatus === "lobby",
  });

  // Backend DB ve Supabase Realtime Presence oyuncularını tekil olarak birleştir
  const students: ConnectedStudent[] = React.useMemo(() => {
    const map = new Map<string, ConnectedStudent>();
    for (const s of backendStudents) {
      if (s.id && s.id !== hostId) {
        map.set(s.id, s);
      }
    }
    for (const p of presencePlayers) {
      if (p.id && p.id !== hostId) {
        map.set(p.id, {
          id: p.id,
          name: p.name,
          avatarUrl: p.avatarUrl || "",
          status: p.status === "in_game" ? "in_game" : "ready",
        });
      }
    }
    return Array.from(map.values());
  }, [backendStudents, presencePlayers, hostId]);

  // Host oda durumunu (kod, host_id, mod, süre, deste, status) merkezi backend/Supabase DB'ye senkronize et
  useEffect(() => {
    if (!pinReady || !classPin) return;
    let cancelled = false;
    const syncRoom = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/v1/gamification/lobby/sync`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            room_code: classPin,
            host_id: hostId,
            host_name: hostName,
            host_avatar_url: hostAvatarUrl,
            mode: selectedMode,
            duration_goal: durationGoal,
            room_name: className,
            status: gameStatus,
            deck_title: activeDeckTitle,
            deck_cards: sharedDeckCards,
          }),
        });
        if (!cancelled && res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.players)) {
            setBackendStudents(
              data.players.map((p: any) => ({
                id: String(p.id),
                name: String(p.name || "Oyuncu"),
                avatarUrl: typeof p.avatar_url === "string" ? p.avatar_url : "",
                status: p.status === "in_game" ? "in_game" : "ready",
              }))
            );
          }
        }
      } catch {}
    };
    syncRoom();
    return () => {
      cancelled = true;
    };
  }, [pinReady, classPin, hostId, hostName, hostAvatarUrl, selectedMode, durationGoal, className, gameStatus, activeDeckTitle, sharedDeckCards]);

  // Telefondan/QR'dan bağlanan oyuncuları backend'den de periyodik kontrol et (3sn yedek senkron)
  useEffect(() => {
    if (!pinReady || !classPin || gameStatus === "ended") return;
    let cancelled = false;
    const pollPlayers = async () => {
      try {
        const res = await fetch(
          `${API_BASE}/api/v1/gamification/lobby/${encodeURIComponent(classPin)}`,
          { cache: "no-store" }
        );
        if (!cancelled && res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.players)) {
            setBackendStudents(
              data.players.map((p: any) => ({
                id: String(p.id),
                name: String(p.name || "Oyuncu"),
                avatarUrl: typeof p.avatar_url === "string" ? p.avatar_url : "",
                status: p.status === "in_game" ? "in_game" : "ready",
              }))
            );
          }
        }
      } catch {}
    };
    const interval = setInterval(pollPlayers, 3000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [pinReady, classPin, gameStatus]);

  // Tam Ekran Aç/Kapat
  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  // PIN Kopyala
  const handleCopyPin = () => {
    if (!classPin) return;
    navigator.clipboard.writeText(classPin);
    setCopiedPin(true);
    setTimeout(() => setCopiedPin(false), 2000);
  };

  // Yeni PIN Üret (GAM-XXXX standardı — QR ve davet linki anında güncellenir)
  const handleRegeneratePin = () => {
    createFreshRoom(selectedMode, durationGoal);
  };

  // Oyun Modu Değiştir (URL ?game= ve oda kodunu tek kaynaktan senkronize et)
  const handleSelectMode = (nextMode: HostGameMode) => {
    if (nextMode === activeGameMode) return;
    setUnsupportedUrlMode(null);
    setSelectedMode(nextMode);
    createFreshRoom(nextMode, durationGoal);
  };

  // Biten maçtan yeni lobiye dön (yeni temiz oda kodu ile)
  const handleOpenNewLobby = () => {
    setGameStatus("lobby");
    setShowWeakWords(false);
    setShowPodium(false);
    createFreshRoom(activeGameMode, durationGoal);
  };

  // Oyunu Başlat (Broadcast payload'ı ile Host'un açtığı oyun birebir aynı activeGameMode değişkeninden beslenir)
  const handleStartGame = async () => {
    const modeToLaunch: HostGameMode = activeGameMode;
    try {
      await broadcastStartGame(modeToLaunch, durationGoal, activeDeckTitle, sharedDeckCards);
    } catch {}
    setGameStatus("running");
    setIsPaused(false);
    try {
      confetti({ particleCount: 70, spread: 60, origin: { y: 0.5 } });
    } catch {}
  };

  // Oyunu Dondur / Duraklat
  const handleTogglePause = () => {
    setIsPaused((prev) => !prev);
  };

  // Oyunu Bitir
  const handleEndGame = () => {
    setGameStatus("ended");
    setIsPaused(false);
    setShowWeakWords(true);
    try {
      confetti({ particleCount: 100, spread: 80, origin: { y: 0.5 } });
    } catch {}
  };

  const deckQuery = selectedDeckId ? `&deckId=${encodeURIComponent(selectedDeckId)}` : "";
  const joinUrl = classPin
    ? `${origin}/games?join=${encodeURIComponent(classPin)}&mode=${encodeURIComponent(selectedMode)}${deckQuery}`
    : `${origin}/games`;

  // Davet Linkini Kopyala
  const handleCopyInviteLink = () => {
    if (!classPin) return;
    const url = `${getJoinBaseUrl()}/games?join=${encodeURIComponent(classPin)}&mode=${encodeURIComponent(selectedMode)}${deckQuery}`;
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  // =======================================================================
  // DURUM A: OYUN BİTTİ (PODYUM VE KELİME RÖNTGENİ)
  // =======================================================================
  if (gameStatus === "ended") {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 p-4 sm:p-8 flex flex-col items-center">
        <div className="max-w-5xl w-full space-y-6 py-4">
          <div className="flex items-center justify-between pb-4 border-b border-slate-800">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
                <Trophy className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-black text-white">
                  {t("brd_host_ended_hdr", "Seans Tamamlandı:")} {className}
                </h1>
                <p className="text-xs text-slate-400 mt-0.5">
                  {t("brd_host_ended_sub", "Oda Kurucusu Değerlendirme & Özet Konsolu")}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShowPodium(true)}
                className="h-12 px-5 rounded-2xl bg-gradient-to-r from-amber-500 to-yellow-500 text-slate-950 font-black text-xs sm:text-sm flex items-center gap-2 shadow-lg shadow-amber-500/20 cursor-pointer active:scale-95"
              >
                <Trophy className="w-4 h-4" />
                <span>{t("brd_host_show_podium", "🥇 Podyumu Göster")}</span>
              </button>

              <button
                type="button"
                onClick={handleOpenNewLobby}
                className="h-12 px-5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs sm:text-sm flex items-center gap-2 cursor-pointer transition"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{t("brd_host_new_lobby", "Yeni Oyun Lobisi Aç")}</span>
              </button>
            </div>
          </div>

          {/* Oyun Odası Kelime Röntgeni Analiz Kartı */}
          <PostGameWeakWords className={className} isHost={true} />

          {/* Oyun Odası Podyum Modalı (Tek Seferlik Ödül Kilidi + Host Dahil Tüm Oyuncular) */}
          {showPodium && (
            <ClassroomPodiumModal
              isOpen={showPodium}
              onClose={() => setShowPodium(false)}
              sessionId={classPin || "HOST-SESSION"}
              roomCode={classPin || undefined}
              gameTitle={t("brd_host_match_title", "Canlı Oyun Odası Karşılaşması")}
              currentUserRank={
                finalStandings.find((p) => p.id === hostId)?.rank || 1
              }
              currentUserId={hostId}
              currentUserName={hostName}
              participants={
                finalStandings.length > 0
                  ? finalStandings
                  : [
                      {
                        id: hostId,
                        name: hostName,
                        avatarUrl: hostAvatarUrl,
                        score: 0,
                        rank: 1,
                        isHost: true,
                        isCurrentUser: true,
                      },
                      ...students.map((st, idx) => ({
                        id: st.id,
                        name: st.name,
                        avatarUrl: st.avatarUrl,
                        score: 0,
                        rank: idx + 2,
                        isHost: false,
                        isCurrentUser: false,
                      })),
                    ]
              }
            />
          )}
        </div>
      </div>
    );
  }

  // =======================================================================
  // DURUM B: CANLI OYUN DEVAM EDİYOR (CANAVAR BASKINI TAHTA EKRANI)
  // =======================================================================
  if (gameStatus === "running") {
    return (
      <div className="relative min-h-screen bg-slate-950 flex flex-col">
        {/* AKILLI TAHTA ÜST YÖNETİCİ KONTROL ÇUBUĞU (DOKUNMATİK DOSTU ~56px) */}
        <div className="w-full bg-slate-900 border-b-2 border-slate-800 px-4 py-2 sticky top-0 z-30 shadow-2xl flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="w-3 h-3 rounded-full bg-emerald-400 animate-pulse" />
            <span className="text-xs sm:text-sm font-black text-white font-mono tracking-wider">
              {t("brd_host_live_lbl", "CANLI YAYIN:")} {className}
            </span>
            <span className="text-xs font-mono px-2.5 py-1 rounded-xl bg-slate-950 text-amber-400 border border-slate-800 font-bold">
              {t("brd_host_code_lbl", "KOD:")} {classPin}
            </span>
            <span className="text-xs font-bold px-2 py-0.5 rounded-lg bg-indigo-500/20 text-indigo-300 hidden sm:inline">
              {t("brd_host_players_live", "👥 {count} Oyuncu Canlı").replace("{count}", String(students.length))}
            </span>
          </div>

          {/* DOKUNMATİK CANLI KONTROL BUTONLARI (56px) */}
          <div className="flex items-center gap-2">
            {/* DONDUR / DURAKLAT BUTONU */}
            <button
              type="button"
              onClick={handleTogglePause}
              className={`h-12 px-5 rounded-2xl font-black text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer shadow-md active:scale-95 ${
                isPaused
                  ? "bg-amber-500 text-slate-950 ring-4 ring-amber-400/40"
                  : "bg-slate-800 hover:bg-slate-700 text-amber-400 border border-amber-500/30"
              }`}
            >
              {isPaused ? <Play className="w-4 h-4 fill-slate-950" /> : <Pause className="w-4 h-4" />}
              <span>{isPaused ? t("brd_host_resume", "▶️ OYUNU SÜRDÜR") : t("brd_host_pause", "⏸️ OYUNU DONDUR (MOLA)")}</span>
            </button>

            {/* OYUNU BİTİR BUTONU */}
            <button
              type="button"
              onClick={handleEndGame}
              className="h-12 px-5 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white font-black text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer shadow-md shadow-rose-600/30 active:scale-95"
            >
              <Square className="w-4 h-4 fill-white" />
              <span>{t("brd_host_stop", "🛑 OYUNU BİTİR")}</span>
            </button>

            {/* TAM EKRAN */}
            <button
              type="button"
              onClick={toggleFullscreen}
              className="h-12 w-12 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition cursor-pointer border border-slate-700"
            >
              {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* CANLI OYUN GÖVDESİ (TEK DOĞRU activeGameMode EŞLEMESİ — SESSİZ FALLBACK YOK) */}
        <div className="flex-1">
          {(() => {
            const roomParticipants = [
              { id: hostId, name: hostName, avatarUrl: hostAvatarUrl, isHost: true },
              ...students.map((s) => ({ ...s, isHost: false })),
            ];
            const deckTitleResolved = activeDeckTitle || t("brd_host_deck_title", "Oyun Odası Kelimeleri");

            switch (activeGameMode) {
              case "word_scramble":
                return (
                  <WordScrambleGame
                    cards={activeDeckCards}
                    deckTitle={deckTitleResolved}
                    roomCode={classPin}
                    isHost={true}
                    initialPlayers={roomParticipants}
                    onStandingsChange={setFinalStandings}
                    onClose={handleEndGame}
                  />
                );
              case "gold_raid":
                return (
                  <div className="p-2 sm:p-4">
                    <GoldQuestGame
                      cards={toFlashcardItems(activeDeckCards)}
                      deckTitle={deckTitleResolved}
                      roomCode={classPin}
                      isHost={true}
                      isSoloMode={false}
                      initialPlayers={roomParticipants}
                      onStandingsChange={setFinalStandings}
                      onClose={handleEndGame}
                    />
                  </div>
                );
              case "speed_recall":
                return (
                  <SpeedRecallGame
                    cards={activeDeckCards}
                    deckTitle={deckTitleResolved}
                    roomCode={classPin}
                    isHost={true}
                    initialPlayers={roomParticipants}
                    onStandingsChange={setFinalStandings}
                    onClose={handleEndGame}
                  />
                );
              case "match":
                return (
                  <MatchGame
                    cards={activeDeckCards}
                    deckTitle={deckTitleResolved}
                    onClose={handleEndGame}
                  />
                );
              case "gravity":
                return (
                  <GravityGame
                    cards={activeDeckCards}
                    deckTitle={deckTitleResolved}
                    onClose={handleEndGame}
                  />
                );
              case "boss_fight":
                return (
                  <BossFightGame
                    cards={activeDeckCards}
                    deckTitle={deckTitleResolved}
                    onClose={handleEndGame}
                  />
                );
              case "coop_boss":
                return (
                  <CoopBossArena
                    cards={activeDeckCards}
                    deckTitle={deckTitleResolved}
                    className={className}
                    roomCode={classPin}
                    initialPlayers={roomParticipants}
                    isHost={true}
                    isPaused={isPaused}
                    onStandingsChange={setFinalStandings}
                    onClose={handleEndGame}
                  />
                );
              default:
                return (
                  <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-center space-y-4">
                    <AlertTriangle className="w-10 h-10 text-amber-400" />
                    <div className="space-y-1">
                      <h2 className="text-lg font-black text-white">
                        {t("game_host_unsupported_mode", "Desteklenmeyen Oyun Modu")}
                      </h2>
                      <p className="text-xs text-slate-400 font-mono">
                        activeGameMode: {String(activeGameMode)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setGameStatus("lobby")}
                      className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
                    >
                      {t("game_host_back_lobby", "Lobiye Dön")}
                    </button>
                  </div>
                );
            }
          })()}
        </div>
      </div>
    );
  }

  // =======================================================================
  // DURUM C: LOBİ EKRANI (ODA KURUCUSU OYUN LOBİSİ — TEK SAYFA KOMPAKT DÜZEN)
  // =======================================================================
  return (
    <div className="min-h-[calc(100vh-64px)] lg:h-[calc(100vh-64px)] lg:overflow-hidden bg-[#dce3ec] text-slate-900 dark:bg-slate-950 dark:text-slate-100 flex flex-col">
      {/* 1. ÜST ŞERİT: KOMPAKT BAŞLIK, ODA ADI VE TAM EKRAN */}
      <header
        data-theme-preserve="dark"
        className="w-full bg-slate-900 border-b border-slate-800 px-4 sm:px-5 py-2.5 flex items-center justify-between shrink-0"
      >
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/games"
            className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white transition flex items-center gap-1.5 text-xs font-bold shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">{t("brd_host_back_arena", "Oyunlar Arenasına Dön")}</span>
          </Link>

          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-black text-white flex items-center gap-2 truncate">
              <Gamepad2 className="w-4 h-4 sm:w-5 sm:h-5 text-indigo-400 shrink-0" />
              <span className="truncate">{t("brd_host_lobby_badge", "Oda Kurucusu Canlı Oyun Lobisi")}</span>
            </h1>
            <p className="text-[11px] text-slate-400 truncate">
              {t("brd_host_console_sub", "Oyun Odası Yönetici Konsolu")} • {className}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={toggleFullscreen}
          className="h-9 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white flex items-center gap-1.5 text-xs font-bold transition cursor-pointer shrink-0"
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          <span className="hidden sm:inline">{t("fullscreen", "Tam Ekran")}</span>
        </button>
      </header>

      {/* 2. ANA PANEL: 12 KOLONLU TEK EKRAN DÜZENİ */}
      <main className="flex-1 min-h-0 max-w-7xl mx-auto w-full px-4 sm:px-5 py-3 lg:max-h-[calc(100vh-120px)] grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* SOL SÜTUN (4 KOLON): ODA KODU, QR KOD VE DAVET LİNKİ */}
        <section className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-2xl p-4 flex flex-col items-center justify-between text-center space-y-3 shadow-xl relative overflow-hidden lg:h-full lg:min-h-0">
          <div className="space-y-0.5 shrink-0">
            <span className="text-[11px] font-black text-amber-600 dark:text-amber-400 uppercase tracking-widest block">
              {t("brd_host_room_code_hdr", "KATILIM KODU (ODA KODU)")}
            </span>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
              {t("brd_host_room_code_sub", "Oyuncular cihazlarından kodu girerek lobiye bağlanır.")}
            </p>
          </div>

          {/* KOMPAKT PIN KUTUSU */}
          <div
            data-theme-preserve="dark"
            className="w-full py-2.5 px-4 rounded-xl bg-slate-950 border-2 border-amber-500/60 flex items-center justify-between gap-2 shadow-inner shrink-0"
          >
            <span className="text-2xl sm:text-3xl font-black font-mono tracking-widest text-amber-300 truncate">
              {classPin || "GAM-····"}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleCopyPin}
                title={t("copy", "Kodu Kopyala")}
                className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white transition cursor-pointer"
              >
                {copiedPin ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={handleRegeneratePin}
                title={t("brd_host_new_code_tip", "Yeni Kod Üret")}
                className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white transition cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* DENGELİ QR KODU (148px) */}
          <div className="p-2.5 rounded-2xl bg-white border border-slate-200 shadow-lg flex flex-col items-center justify-center shrink-0">
            <div className="w-36 h-36 flex items-center justify-center">
              <QRCodeSVG value={joinUrl} size={144} level="H" includeMargin={false} />
            </div>
            <span className="text-[10px] font-black font-mono text-slate-900 mt-1">
              {t("brd_host_scan_join", "Kamerayla Tara ve Katıl")}
            </span>
          </div>

          {/* HOST DESTE SEÇİCİSİ (SADECE OYUN KURUCU BELİRLER) */}
          <div className="w-full text-left space-y-1 shrink-0">
            <label
              htmlFor="host-study-deck-select"
              className="text-[11px] font-extrabold text-slate-700 dark:text-slate-300 flex items-center justify-between gap-1.5"
            >
              <span className="flex items-center gap-1">
                <BookOpen className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>{t("game_host_deck_label", "Çalışılacak Kelime Destesi")}</span>
              </span>
              <span className="text-[10px] font-mono font-bold text-indigo-600 dark:text-indigo-300">
                {loadingHostDeck ? "..." : `${sharedDeckCards.length} kelime`}
              </span>
            </label>
            <select
              id="host-study-deck-select"
              value={selectedDeckId}
              onChange={(e) => {
                if (e.target.value) handleSelectHostDeck(e.target.value);
              }}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-indigo-500 cursor-pointer"
            >
              {hostDecks.length === 0 ? (
                <option value="">{t("games_no_deck_selected", "Deste bulunamadı")}</option>
              ) : (
                hostDecks.map((d) => (
                  <option key={d.id} value={d.id}>
                    📚 {d.title} {typeof d.card_count === "number" ? `(${d.card_count})` : ""}
                  </option>
                ))
              )}
            </select>
          </div>

          {/* DAVET LİNKİNİ KOPYALA & HAZIR OYUNCULAR */}
          <div className="w-full space-y-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyInviteLink}
              className="w-full py-2 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer"
            >
              {copiedLink ? (
                <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Copy className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              )}
              <span>{copiedLink ? t("copied", "Kopyalandı") : t("cls_room_copy_link", "Davet Linkini Kopyala")}</span>
            </button>

            <div className="w-full py-2.5 px-3.5 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span className="text-xs font-bold text-slate-900 dark:text-white">
                  {t("brd_host_ready_players", "Hazır Oyuncular:")}
                </span>
              </div>
              <span className="text-xs sm:text-sm font-black font-mono text-indigo-700 dark:text-indigo-300">
                {students.length} {t("brd_host_player_unit", "Oyuncu")}
              </span>
            </div>
          </div>
        </section>

        {/* SAĞ SÜTUN (8 KOLON): MOD, SÜRE, OYUNCULAR & BAŞLAT */}
        <section className="lg:col-span-8 flex flex-col gap-3 lg:h-full lg:min-h-0">
          {/* A) OYUN MODU SEÇİMİ (TÜM CANLI MODLAR — TEK DOĞRU activeGameMode) */}
          <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-2xl p-3 sm:p-3.5 space-y-2 shadow-lg shrink-0">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Flame className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                <span>{t("brd_host_step1", "1. Canlı Oyun Modunu Seç")}</span>
              </h2>
              {unsupportedUrlMode && (
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-600 dark:text-rose-300">
                  ⚠️ {t("game_host_invalid_mode_lbl", "Geçersiz mod:")} {unsupportedUrlMode}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {[
                {
                  id: "coop_boss" as HostGameMode,
                  emoji: "🐉",
                  title: t("brd_host_m1_t", "Ortak Boss Baskını"),
                  tag: t("brd_host_m1_tag", "Co-op Raid"),
                  tagColor: "text-rose-600 dark:text-rose-400",
                },
                {
                  id: "gold_raid" as HostGameMode,
                  emoji: "🏴‍☠️",
                  title: t("brd_host_m2_t", "Hazine Avı & Sandık"),
                  tag: t("brd_host_m2_tag", "Hazine Avı"),
                  tagColor: "text-amber-600 dark:text-amber-400",
                },
                {
                  id: "speed_recall" as HostGameMode,
                  emoji: "⚡",
                  title: t("brd_host_m3_t", "5s Hızlı Kombo"),
                  tag: t("brd_host_m3_tag", "Seri Refleks"),
                  tagColor: "text-sky-600 dark:text-sky-400",
                },
                {
                  id: "word_scramble" as HostGameMode,
                  emoji: "🔤",
                  title: t("game_scramble_full_title", "Harf Avı (Word Scramble)"),
                  tag: "Word Scramble",
                  tagColor: "text-emerald-600 dark:text-emerald-400",
                },
                {
                  id: "match" as HostGameMode,
                  emoji: "🃏",
                  title: t("game_match_title", "Kart Eşleştirme"),
                  tag: "Card Match",
                  tagColor: "text-indigo-600 dark:text-indigo-400",
                },
                {
                  id: "gravity" as HostGameMode,
                  emoji: "🚀",
                  title: t("game_gravity_title", "Yerçekimi Savunması"),
                  tag: "Gravity",
                  tagColor: "text-orange-600 dark:text-orange-400",
                },
              ].map((m) => {
                const isSelected =
                  activeGameMode === m.id ||
                  (m.id === "coop_boss" && activeGameMode === "boss_fight");
                return (
                  <button
                    key={m.id}
                    type="button"
                    data-theme-preserve={isSelected ? "dark" : undefined}
                    onClick={() => handleSelectMode(m.id)}
                    className={`p-2.5 rounded-xl border text-left flex flex-col justify-between transition-all cursor-pointer ${
                      isSelected
                        ? "bg-gradient-to-br from-indigo-600 to-violet-600 border-indigo-400 text-white shadow-lg ring-2 ring-indigo-400/50"
                        : "bg-slate-50 border-slate-300 hover:border-indigo-400 text-slate-900 dark:bg-slate-800/90 dark:border-slate-700 dark:hover:border-indigo-400 dark:text-slate-100"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-base leading-none shrink-0">{m.emoji}</span>
                      <h3
                        className={`text-xs font-bold leading-tight truncate ${
                          isSelected ? "text-white" : "text-slate-900 dark:text-white"
                        }`}
                      >
                        {m.title}
                      </h3>
                    </div>
                    <span
                      className={`mt-1.5 text-[10px] font-extrabold uppercase tracking-wider ${
                        isSelected ? "text-indigo-100" : m.tagColor
                      }`}
                    >
                      {m.tag}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* B) SÜRE VE HEDEF SEÇİMİ */}
          <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-2.5 shadow-lg shrink-0">
            <h2 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
              <Zap className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>{t("brd_host_step2", "2. Seans Süresi ve Baraj Hedefi")}</span>
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {[
                { id: "boss_barrage", label: t("brd_host_g1_t", "🐉 10.000 HP Canavar Barajı"), desc: t("brd_host_g1_d", "Canavar ölünceye kadar") },
                { id: "3m", label: t("brd_host_g2_t", "⏱️ 3 Dakikalık Hızlı Tur"), desc: t("brd_host_g2_d", "Zamana karşı hızlı sprint") },
                { id: "5m", label: t("brd_host_g3_t", "⏱️ 5 Dakikalık Tam Karşılaşma"), desc: t("brd_host_g3_d", "Kapsamlı pratik ve yarış") },
              ].map((opt) => {
                const isSelected = durationGoal === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-theme-preserve={isSelected ? "dark" : undefined}
                    onClick={() => setDurationGoal(opt.id)}
                    className={`py-2 px-3 rounded-xl border text-left transition cursor-pointer ${
                      isSelected
                        ? "bg-indigo-600 border-indigo-500 text-white shadow-md shadow-indigo-600/30 font-bold"
                        : "bg-slate-50 border-slate-300 hover:border-indigo-400 text-slate-900 dark:bg-slate-800/90 dark:border-slate-700 dark:hover:border-indigo-400 dark:text-slate-100"
                    }`}
                  >
                    <span
                      className={`text-xs font-bold block leading-snug ${
                        isSelected ? "text-white" : "text-slate-900 dark:text-white"
                      }`}
                    >
                      {opt.label}
                    </span>
                    <span
                      className={`text-[11px] block mt-0.5 leading-snug ${
                        isSelected ? "text-indigo-100" : "text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      {opt.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* C) CANLI BAĞLANAN OYUNCULAR ŞERİDİ */}
          <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 flex flex-col gap-2.5 shadow-lg flex-1 min-h-[110px] lg:overflow-hidden">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <h2 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>{t("brd_host_step3", "3. Bağlanan Oyuncular")} ({students.length})</span>
              </h2>
              <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1">
                <Radio className="w-3.5 h-3.5 animate-pulse" />
                <span>{t("brd_host_live_conn", "Canlı Bağlantı Açık")}</span>
              </span>
            </div>

            {students.length === 0 ? (
              <div className="flex-1 min-h-0 py-3 px-4 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-dashed border-slate-300 dark:border-slate-800 flex flex-col items-center justify-center text-center gap-1.5">
                <div className="flex items-center gap-2.5">
                  <span className="relative flex h-2.5 w-2.5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
                  </span>
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                    <Users className="w-4 h-4" />
                  </div>
                </div>
                <div className="space-y-0.5 max-w-md">
                  <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                    {t("brd_host_waiting_title", "Oyuncuların katılması bekleniyor...")}
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                    {t(
                      "brd_host_waiting_sub",
                      "Yukarıdaki Oda Kodunu (PIN) paylaşın; katılan oyuncular kendi avatarlarıyla anında burada görünecek."
                    )}
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2 pr-1 content-start">
                {students.map((st) => (
                  <div
                    key={st.id}
                    className="p-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center gap-2 text-xs animate-in fade-in duration-300"
                  >
                    <LobbyAvatarBadge avatarUrl={st.avatarUrl} name={st.name} />
                    <span className="font-bold text-slate-900 dark:text-white truncate max-w-[90px]">
                      {st.name}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* D) OYUNU BAŞLAT BUTONU (KOMPAKT & KESİLMEZ) */}
          <button
            type="button"
            disabled={students.length === 0}
            onClick={handleStartGame}
            data-theme-preserve={students.length > 0 ? "dark" : undefined}
            className={`w-full h-12 rounded-2xl font-black text-sm sm:text-base flex items-center justify-center gap-2.5 transition tracking-wide shrink-0 ${
              students.length === 0
                ? "bg-slate-200 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-not-allowed"
                : "bg-gradient-to-r from-emerald-500 via-teal-500 to-indigo-600 hover:from-emerald-400 hover:to-indigo-500 text-white shadow-xl shadow-emerald-500/25 active:scale-[0.99] cursor-pointer"
            }`}
          >
            {students.length === 0 ? (
              <>
                <Radio className="w-4 h-4 text-emerald-600 dark:text-emerald-400 animate-pulse" />
                <span>{t("brd_host_waiting_btn", "Waiting for Players...")}</span>
              </>
            ) : (
              <>
                <Play className="w-5 h-5 fill-white" />
                <span>{t("brd_host_start", "▶️ CANLI OYUNU BAŞLAT")}</span>
              </>
            )}
          </button>
        </section>
      </main>
    </div>
  );
}

export default function HostConsolePage() {
  const { t } = useLanguage();
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center">
          <div className="text-center space-y-2">
            <RefreshCw className="w-8 h-8 animate-spin text-amber-400 mx-auto" />
            <p className="text-sm text-slate-400">{t("brd_host_loading", "Yönetici Konsolu Yükleniyor...")}</p>
          </div>
        </div>
      }
    >
      <HostConsoleContent />
    </Suspense>
  );
}

