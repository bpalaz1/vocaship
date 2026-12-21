"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Gamepad2,
  Users,
  Radio,
  Play,
  ArrowLeft,
  CheckCircle2,
  Sparkles,
  Loader2,
  Edit3,
} from "lucide-react";
import { API_BASE } from "../../config";
import { useLanguage } from "../../context/LanguageContext";
import { normalizePinCode } from "../../utils/pinCodes";
import type { GameMode } from "../../games/page";

interface LobbyPlayer {
  id: string;
  name: string;
  avatar: string;
  status?: string;
}

export interface LiveGameJoinOverlayProps {
  roomCode: string;
  initialMode?: string | null;
  playerId: string;
  playerName: string;
  playerAvatar?: string;
  onLaunchGame: (mode: GameMode) => void;
  onLeaveRoom: () => void;
}

const VALID_GAME_MODES: GameMode[] = [
  "coop_boss",
  "gold_raid",
  "speed_recall",
  "boss_fight",
  "match",
  "gravity",
  "word_scramble",
];

function normalizeGameMode(raw?: string | null): GameMode {
  const lower = String(raw || "").trim().toLowerCase() as GameMode;
  if (VALID_GAME_MODES.includes(lower)) return lower;
  return "coop_boss";
}

export default function LiveGameJoinOverlay({
  roomCode,
  initialMode,
  playerId,
  playerName,
  playerAvatar = "🦊",
  onLaunchGame,
  onLeaveRoom,
}: LiveGameJoinOverlayProps) {
  const { t } = useLanguage();
  const normalizedCode = useMemo(
    () => normalizePinCode(roomCode, "GAM"),
    [roomCode]
  );

  const [selectedMode, setSelectedMode] = useState<GameMode>(() =>
    normalizeGameMode(initialMode)
  );
  const [roomName, setRoomName] = useState<string>(
    t("brd_host_default_room", "Sosyal Oyun Odası")
  );
  const [players, setPlayers] = useState<LobbyPlayer[]>([]);
  const [isConnecting, setIsConnecting] = useState<boolean>(true);
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [displayName, setDisplayName] = useState<string>(playerName);
  const [isEditingName, setIsEditingName] = useState<boolean>(false);
  const launchedRef = useRef<boolean>(false);

  useEffect(() => {
    if (playerName && !isEditingName) {
      setDisplayName(playerName);
    }
  }, [playerName, isEditingName]);

  const modeMeta = useMemo(() => {
    switch (selectedMode) {
      case "gold_raid":
        return {
          emoji: "🏴‍☠️",
          title: t("brd_host_m2_t", "Hazine Avı & Sandık"),
          desc: t(
            "brd_host_m2_d",
            "Sandık açma, 2x altın çarpanı ve arkadaşlarından altın yağmalama mücadelesi."
          ),
          badge: "GOLD QUEST",
          gradient: "from-amber-500 to-orange-600",
        };
      case "speed_recall":
        return {
          emoji: "⚡",
          title: t("brd_host_m3_t", "5s Hızlı Kombo"),
          desc: t(
            "brd_host_m3_d",
            "5 saniyelik seri refleks turlarıyla anlık hız ve dikkat yarışı."
          ),
          badge: "QUICK REFLEX",
          gradient: "from-sky-500 to-indigo-600",
        };
      case "boss_fight":
        return {
          emoji: "⚔️",
          title: t("game_boss_title", "Ejderha Baskını"),
          desc: t("game_boss_desc", "Kelime gücünle ejderhayı alt et!"),
          badge: "BOSS FIGHT",
          gradient: "from-rose-600 to-red-700",
        };
      case "match":
        return {
          emoji: "🃏",
          title: t("game_match_title", "Kart Eşleştirme"),
          desc: t("game_match_desc", "En hızlı eşleştirmeyi yap!"),
          badge: "MEMORY MATCH",
          gradient: "from-violet-600 to-purple-700",
        };
      case "gravity":
        return {
          emoji: "☄️",
          title: t("game_gravity_title", "Yerçekimi Savunması"),
          desc: t("game_gravity_desc", "Düşen kelimeleri anında yakala!"),
          badge: "GRAVITY",
          gradient: "from-cyan-600 to-blue-700",
        };
      case "word_scramble":
        return {
          emoji: "🔤",
          title: t("game_scramble_title", "Harf Avı"),
          desc: t("game_scramble_desc", "Karışık harflerden doğru kelimeyi kur!"),
          badge: "WORD SCRAMBLE",
          gradient: "from-emerald-600 to-teal-700",
        };
      default:
        return {
          emoji: "🐉",
          title: t("brd_host_m1_t", "Ortak Boss Baskını"),
          desc: t(
            "brd_host_m1_d",
            "Tüm oyuncular tek 10.000 HP ejderhayı devirir; herkes takıma katkı sağlar."
          ),
          badge: "CO-OP RAID",
          gradient: "from-indigo-600 to-violet-600",
        };
    }
  }, [selectedMode, t]);

  // 1. Odaya otomatik katıl (join)
  const registerInLobby = async (nameToUse: string) => {
    try {
      const res = await fetch(
        `${API_BASE}/api/v1/gamification/lobby/${encodeURIComponent(
          normalizedCode
        )}/join`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            player_id: playerId,
            name: nameToUse.trim() || "Oyuncu",
            avatar: playerAvatar || "🦊",
            mode: selectedMode,
          }),
        }
      );
      if (res.ok) {
        const data = await res.json();
        setIsConnected(true);
        if (data?.mode) {
          setSelectedMode(normalizeGameMode(data.mode));
        }
        if (data?.room_name) {
          setRoomName(String(data.room_name));
        }
        if (Array.isArray(data?.players)) {
          setPlayers(data.players);
        }
        if (data?.status === "running" && !launchedRef.current) {
          launchedRef.current = true;
          onLaunchGame(normalizeGameMode(data.mode || selectedMode));
        }
      }
    } catch {
      // Offline / farklı sunucu durumunda yerel bekleme kartı ile devam et
    } finally {
      setIsConnecting(false);
    }
  };

  useEffect(() => {
    launchedRef.current = false;
    registerInLobby(displayName);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalizedCode, playerId]);

  // 2. Host oyun modunu veya başlatma durumunu güncellediğinde canlı senkronize et
  useEffect(() => {
    const interval = setInterval(async () => {
      if (launchedRef.current) return;
      try {
        const res = await fetch(
          `${API_BASE}/api/v1/gamification/lobby/${encodeURIComponent(
            normalizedCode
          )}`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const data = await res.json();
        if (data?.exists) {
          setIsConnected(true);
          if (data.mode) {
            setSelectedMode(normalizeGameMode(data.mode));
          }
          if (data.room_name) {
            setRoomName(String(data.room_name));
          }
          if (Array.isArray(data.players)) {
            setPlayers(data.players);
          }
          if (data.status === "running" && !launchedRef.current) {
            launchedRef.current = true;
            onLaunchGame(normalizeGameMode(data.mode || selectedMode));
          }
        }
      } catch {
        // Sessizce tekrar dene
      }
    }, 2500);

    return () => clearInterval(interval);
  }, [normalizedCode, onLaunchGame, selectedMode]);

  const handleLeave = async () => {
    try {
      await fetch(
        `${API_BASE}/api/v1/gamification/lobby/${encodeURIComponent(
          normalizedCode
        )}/leave`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ player_id: playerId }),
        }
      );
    } catch {}
    onLeaveRoom();
  };

  const handleStartNow = () => {
    launchedRef.current = true;
    onLaunchGame(selectedMode);
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsEditingName(false);
    await registerInLobby(displayName);
  };

  return (
    <div className="fixed inset-0 z-[70] bg-slate-950/95 backdrop-blur-xl text-slate-100 flex flex-col overflow-y-auto">
      {/* Üst Bar */}
      <header
        data-theme-preserve="dark"
        className="w-full bg-slate-900 border-b border-slate-800 px-4 sm:px-6 py-3 flex items-center justify-between shrink-0"
      >
        <button
          type="button"
          onClick={handleLeave}
          className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{t("brd_host_back_arena", "Oyunlar Arenasına Dön")}</span>
        </button>

        <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-amber-500/15 border border-amber-500/40">
          <Gamepad2 className="w-4 h-4 text-amber-400" />
          <span className="font-mono font-black text-xs sm:text-sm tracking-widest text-amber-300">
            {normalizedCode}
          </span>
        </div>
      </header>

      {/* Merkez Oda Bekleme Kartı */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div
          data-theme-preserve="dark"
          className="w-full max-w-lg rounded-3xl bg-slate-900 border border-slate-800 p-5 sm:p-7 shadow-2xl space-y-5"
        >
          {/* Bağlantı Durumu */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-emerald-400 text-xs font-bold">
              {isConnecting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t("game_join_checking", "Odaya Bağlanılıyor...")}</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {isConnected
                      ? t("brd_host_live_conn", "Canlı Odaya Bağlandınız")
                      : t("game_join_ready_badge", "Oyun Odası Hazır")}
                  </span>
                </>
              )}
            </div>
            <span className="text-[11px] text-slate-400 font-semibold truncate max-w-[180px]">
              {roomName}
            </span>
          </div>

          {/* Seçili Oyun Modu Kartı */}
          <div
            className={`rounded-2xl bg-gradient-to-br ${modeMeta.gradient} p-4 sm:p-5 text-white shadow-xl space-y-2`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full bg-white/20">
                {modeMeta.badge}
              </span>
              <span className="text-2xl">{modeMeta.emoji}</span>
            </div>
            <h1 className="text-lg sm:text-xl font-black leading-tight text-white">
              {modeMeta.title}
            </h1>
            <p className="text-xs text-white/90 leading-snug">{modeMeta.desc}</p>
          </div>

          {/* Oyuncu Adı Rozeti */}
          <div className="rounded-2xl bg-slate-950 border border-slate-800 p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="text-2xl shrink-0">{playerAvatar}</span>
              {isEditingName ? (
                <form onSubmit={handleSaveName} className="flex items-center gap-2 flex-1">
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    maxLength={24}
                    autoFocus
                    className="w-full px-2.5 py-1 rounded-lg bg-slate-900 border border-indigo-500 text-xs font-bold text-white outline-none"
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs font-bold cursor-pointer"
                  >
                    OK
                  </button>
                </form>
              ) : (
                <div className="min-w-0">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                    {t("brd_host_player_unit", "Oyuncu")}
                  </span>
                  <span className="text-sm font-black text-white truncate block">
                    {displayName}
                  </span>
                </div>
              )}
            </div>
            {!isEditingName && (
              <button
                type="button"
                onClick={() => setIsEditingName(true)}
                className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition cursor-pointer shrink-0"
                title="İsmi Düzenle"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Odadaki Oyuncular & Canlı Bekleme Göstergesi */}
          <div className="rounded-2xl bg-slate-950/80 border border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-emerald-400" />
                <span>
                  {t("brd_host_ready_players", "Hazır Oyuncular")} (
                  {Math.max(players.length, 1)})
                </span>
              </span>
              <span className="text-[11px] font-bold text-emerald-400 flex items-center gap-1">
                <Radio className="w-3.5 h-3.5 animate-pulse" />
                <span>{t("brd_host_waiting_btn", "Host Başlatması Bekleniyor...")}</span>
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {(players.length > 0
                ? players
                : [{ id: playerId, name: displayName, avatar: playerAvatar }]
              ).map((p) => (
                <span
                  key={p.id}
                  className={`px-2.5 py-1 rounded-xl text-xs font-bold flex items-center gap-1.5 border ${
                    p.id === playerId
                      ? "bg-indigo-500/20 border-indigo-400/50 text-indigo-200"
                      : "bg-slate-900 border-slate-800 text-slate-300"
                  }`}
                >
                  <span>{p.avatar || "🦊"}</span>
                  <span className="truncate max-w-[120px]">{p.name}</span>
                </span>
              ))}
            </div>
          </div>

          {/* Doğrudan Oyuna Başla / Bekleme Aksiyonu */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={handleStartNow}
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 via-teal-500 to-indigo-600 hover:from-emerald-400 hover:to-indigo-500 text-white font-black text-sm sm:text-base flex items-center justify-center gap-2 shadow-xl shadow-emerald-500/20 transition active:scale-[0.99] cursor-pointer"
            >
              <Play className="w-5 h-5 fill-white" />
              <span>{t("game_enter_now_btn", "Oyuna Şimdi Gir")}</span>
            </button>
            <p className="text-[11px] text-slate-400 text-center flex items-center justify-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>
                {t(
                  "game_auto_start_hint",
                  "Oda kurucusu oyunu başlattığında ekranınız otomatik olarak açılır."
                )}
              </span>
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
