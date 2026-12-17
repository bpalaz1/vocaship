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
import PostGameWeakWords from "../../components/games/PostGameWeakWords";
import ClassroomPodiumModal from "../../components/games/ClassroomPodiumModal";
import { useLanguage } from "../../context/LanguageContext";

export type HostGameMode = "coop_boss" | "gold_raid" | "speed_recall";

interface ConnectedStudent {
  id: string;
  name: string;
  avatar: string;
  status: "ready" | "in_game";
}

function HostConsoleContent() {
  const { t } = useLanguage();
  const router = useRouter();
  const searchParams = useSearchParams();

  const initialMode = (searchParams.get("game") as HostGameMode) || "coop_boss";

  // Oyun Ayarları
  const [selectedMode, setSelectedMode] = useState<HostGameMode>(initialMode);
  const [durationGoal, setDurationGoal] = useState<string>("boss_barrage"); // '3m' | '5m' | 'boss_barrage'
  const [className, setClassName] = useState<string>(() => t("brd_host_default_room", "Sosyal Oyun Odası"));
  const [classPin, setClassPin] = useState<string>("VRG-8421");
  const [origin, setOrigin] = useState<string>(() =>
    typeof window !== "undefined"
      ? window.location.origin
      : (process.env.NEXT_PUBLIC_APP_URL || "https://vocaship.vercel.app").replace(/\/+$/, "")
  );

  // Oyun Durumu
  const [gameStatus, setGameStatus] = useState<"lobby" | "running" | "ended">("lobby");
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [copiedPin, setCopiedPin] = useState<boolean>(false);

  // Gerçek katılımcı listesi (0 oyuncu ile başlar)
  const [students, setStudents] = useState<ConnectedStudent[]>([]);
  const [showPodium, setShowPodium] = useState<boolean>(false);
  const [showWeakWords, setShowWeakWords] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
  }, []);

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
    navigator.clipboard.writeText(classPin);
    setCopiedPin(true);
    setTimeout(() => setCopiedPin(false), 2000);
  };

  // Yeni PIN Üret
  const handleRegeneratePin = () => {
    const chars = "0123456789ABKMT";
    let p1 = "";
    let p2 = "";
    for (let i = 0; i < 3; i++) {
      p1 += chars[Math.floor(Math.random() * chars.length)];
      p2 += chars[Math.floor(Math.random() * chars.length)];
    }
    setClassPin(`VRG-${p1}${p2}`);
  };

  // Oyunu Başlat
  const handleStartGame = () => {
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

  const joinUrl = `${origin}/games?joinCode=${classPin}`;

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
                onClick={() => setGameStatus("lobby")}
                className="h-12 px-5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs sm:text-sm flex items-center gap-2 cursor-pointer transition"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{t("brd_host_new_lobby", "Yeni Oyun Lobisi Aç")}</span>
              </button>
            </div>
          </div>

          {/* Oyun Odası Kelime Röntgeni Analiz Kartı */}
          <PostGameWeakWords className={className} isHost={true} />

          {/* Oyun Odası Podyum Modalı */}
          {showPodium && (
            <ClassroomPodiumModal
              isOpen={showPodium}
              onClose={() => setShowPodium(false)}
              sessionId={`host-${Date.now()}`}
              gameTitle={t("brd_host_match_title", "Canlı Oyun Odası Karşılaşması")}
              currentUserRank={1}
              currentUserName={t("brd_host_champs", "Oyun Odası Şampiyonları")}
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

        {/* CANLI CO-OP ARENA GÖVDESİ */}
        <div className="flex-1">
          <CoopBossArena
            cards={[]}
            deckTitle={t("brd_host_deck_title", "Oyun Odası Kelimeleri")}
            className={className}
            isHost={true}
            isPaused={isPaused}
            onClose={handleEndGame}
          />
        </div>
      </div>
    );
  }

  // =======================================================================
  // DURUM C: LOBİ EKRANI (ODA KURUCUSU OYUN LOBİSİ)
  // =======================================================================
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* 1. ÜST ŞERİT: BAŞLIK, ODA ADI VE TAM EKRAN */}
      <header className="w-full bg-slate-900/90 border-b border-slate-800 px-4 sm:px-8 py-3.5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link
            href="/games"
            className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition flex items-center gap-1.5 text-xs font-bold"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">{t("brd_host_back_arena", "Oyunlar Arenasına Dön")}</span>
          </Link>

          <div>
            <h1 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
              <Gamepad2 className="w-5 h-5 text-indigo-400" />
              <span>{t("brd_host_lobby_badge", "Oda Kurucusu Canlı Oyun Lobisi")}</span>
            </h1>
            <p className="text-xs text-slate-400">
              {t("brd_host_console_sub", "Oyun Odası Yönetici Konsolu")} • {className}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={toggleFullscreen}
          className="h-10 px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center gap-1.5 text-xs font-bold transition cursor-pointer"
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          <span className="hidden sm:inline">{t("fullscreen", "Tam Ekran")}</span>
        </button>
      </header>

      {/* 2. ANA PANEL: SOLDA DEV PIN & QR, SAĞDA OYUN AYARLARI */}
      <main className="flex-1 max-w-7xl mx-auto w-full p-4 sm:p-8 grid grid-cols-1 lg:grid-cols-[440px_1fr] gap-6 items-start">
        {/* SOL PANEL: DEV PIN VE DİNAMİK QR KODU */}
        <section className="bg-slate-900 border-2 border-slate-800 rounded-3xl p-6 sm:p-8 flex flex-col items-center text-center space-y-6 shadow-2xl relative overflow-hidden">
          <div className="space-y-1">
            <span className="text-xs font-black text-amber-400 uppercase tracking-widest block">
              {t("brd_host_room_code_hdr", "KATILIM KODU (ODA KODU)")}
            </span>
            <p className="text-xs text-slate-400">
              {t("brd_host_room_code_sub", "Oyuncular cihazlarından kodu girerek lobiye bağlanır.")}
            </p>
          </div>

          {/* DEV 6 HANELİ PIN KUTUSU */}
          <div className="w-full py-4 px-6 rounded-2xl bg-slate-950 border-2 border-amber-500/50 flex items-center justify-between shadow-inner">
            <span className="text-3xl sm:text-5xl font-black font-mono tracking-widest text-amber-300">
              {classPin}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleCopyPin}
                title={t("copy", "Kodu Kopyala")}
                className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition cursor-pointer"
              >
                {copiedPin ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={handleRegeneratePin}
                title={t("brd_host_new_code_tip", "Yeni Kod Üret")}
                className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* DİNAMİK QR KODU */}
          <div className="p-4 rounded-3xl bg-white shadow-2xl flex flex-col items-center justify-center">
            <QRCodeSVG value={joinUrl} size={180} level="H" includeMargin={false} />
            <span className="text-[10px] font-black font-mono text-slate-900 mt-2">
              {t("brd_host_scan_join", "Kamerayla Tara ve Katıl")}
            </span>
          </div>

          {/* BAĞLI OYUNCU SAYAÇ ROZETİ */}
          <div className="w-full py-3 px-4 rounded-2xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-indigo-400" />
              <span className="text-xs font-bold text-white">{t("brd_host_ready_players", "Hazır Oyuncular:")}</span>
            </div>
            <span className="text-sm font-black font-mono text-indigo-300">
              {students.length} {t("brd_host_player_unit", "Oyuncu")}
            </span>
          </div>
        </section>

        {/* SAĞ PANEL: OYUN AYARLARI, MOD SEÇİMİ VE BAĞLI OYUNCULAR */}
        <section className="space-y-6">
          {/* A) OYUN MODU SEÇİMİ */}
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-4 shadow-xl">
            <h2 className="text-sm sm:text-base font-black text-white flex items-center gap-2">
              <Flame className="w-4 h-4 text-amber-400" />
              <span>{t("brd_host_step1", "1. Canlı Oyun Modunu Seç")}</span>
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* MOD 1: ORTAK BOSS BASKINI */}
              <button
                type="button"
                onClick={() => setSelectedMode("coop_boss")}
                className={`p-4 rounded-2xl border text-left flex flex-col justify-between transition-all cursor-pointer ${
                  selectedMode === "coop_boss"
                    ? "bg-rose-500/15 border-rose-500 text-white ring-2 ring-rose-500/30 shadow-lg shadow-rose-500/10"
                    : "bg-slate-950/80 border-slate-800 text-slate-300 hover:border-slate-700"
                }`}
              >
                <div className="space-y-1.5">
                  <span className="text-2xl">🐉</span>
                  <h3 className="text-xs sm:text-sm font-black">{t("brd_host_m1_t", "Ortak Boss Baskını")}</h3>
                  <p className="text-[11px] text-slate-400 leading-snug">
                    {t("brd_host_m1_d", "Tüm oyuncular tek 10.000 HP ejderhayı devirir; herkes takıma katkı sağlar.")}
                  </p>
                </div>
                <span className="mt-3 text-[10px] font-bold text-rose-400 uppercase tracking-wider">
                  {t("brd_host_m1_tag", "Co-op Raid (Tavsiye)")}
                </span>
              </button>

              {/* MOD 2: HAZİNE AVI */}
              <button
                type="button"
                onClick={() => setSelectedMode("gold_raid")}
                className={`p-4 rounded-2xl border text-left flex flex-col justify-between transition-all cursor-pointer ${
                  selectedMode === "gold_raid"
                    ? "bg-amber-500/15 border-amber-500 text-white ring-2 ring-amber-500/30 shadow-lg shadow-amber-500/10"
                    : "bg-slate-950/80 border-slate-800 text-slate-300 hover:border-slate-700"
                }`}
              >
                <div className="space-y-1.5">
                  <span className="text-2xl">🏴‍☠️</span>
                  <h3 className="text-xs sm:text-sm font-black">{t("brd_host_m2_t", "Hazine Avı & Sandık")}</h3>
                  <p className="text-[11px] text-slate-400 leading-snug">
                    {t("brd_host_m2_d", "Sandık açma, 2x altın çarpanı ve arkadaşlarından altın yağmalama mücadelesi.")}
                  </p>
                </div>
                <span className="mt-3 text-[10px] font-bold text-amber-400 uppercase tracking-wider">
                  {t("brd_host_m2_tag", "Hazine Avı")}
                </span>
              </button>

              {/* MOD 3: HIZLI KOMBO */}
              <button
                type="button"
                onClick={() => setSelectedMode("speed_recall")}
                className={`p-4 rounded-2xl border text-left flex flex-col justify-between transition-all cursor-pointer ${
                  selectedMode === "speed_recall"
                    ? "bg-cyan-500/15 border-cyan-500 text-white ring-2 ring-cyan-500/30 shadow-lg shadow-cyan-500/10"
                    : "bg-slate-950/80 border-slate-800 text-slate-300 hover:border-slate-700"
                }`}
              >
                <div className="space-y-1.5">
                  <span className="text-2xl">⚡</span>
                  <h3 className="text-xs sm:text-sm font-black">{t("brd_host_m3_t", "5s Hızlı Kombo")}</h3>
                  <p className="text-[11px] text-slate-400 leading-snug">
                    {t("brd_host_m3_d", "5 saniyelik seri refleks turlarıyla anlık hız ve dikkat yarışı.")}
                  </p>
                </div>
                <span className="mt-3 text-[10px] font-bold text-cyan-400 uppercase tracking-wider">
                  {t("brd_host_m3_tag", "Seri Refleks")}
                </span>
              </button>
            </div>
          </div>

          {/* B) SÜRE VE HEDEF SEÇİMİ */}
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-4 shadow-xl">
            <h2 className="text-sm sm:text-base font-black text-white flex items-center gap-2">
              <Zap className="w-4 h-4 text-indigo-400" />
              <span>{t("brd_host_step2", "2. Seans Süresi ve Baraj Hedefi")}</span>
            </h2>

            <div className="flex flex-wrap gap-3">
              {[
                { id: "boss_barrage", label: t("brd_host_g1_t", "🐉 10.000 HP Canavar Barajı"), desc: t("brd_host_g1_d", "Canavar ölünceye kadar") },
                { id: "3m", label: t("brd_host_g2_t", "⏱️ 3 Dakikalık Hızlı Tur"), desc: t("brd_host_g2_d", "Zamana karşı hızlı sprint") },
                { id: "5m", label: t("brd_host_g3_t", "⏱️ 5 Dakikalık Tam Karşılaşma"), desc: t("brd_host_g3_d", "Kapsamlı pratik ve yarış") },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDurationGoal(opt.id)}
                  className={`px-4 py-3 rounded-2xl border text-left transition cursor-pointer ${
                    durationGoal === opt.id
                      ? "bg-indigo-600 border-indigo-500 text-white shadow-md shadow-indigo-600/30 font-bold"
                      : "bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  <span className="text-xs sm:text-sm font-black block">{opt.label}</span>
                  <span className="text-[10px] text-slate-400">{opt.desc}</span>
                </button>
              ))}
            </div>
          </div>

          {/* C) CANLI BAĞLANAN OYUNCULAR ŞERİDİ */}
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <h2 className="text-sm sm:text-base font-black text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-400" />
                <span>{t("brd_host_step3", "3. Bağlanan Oyuncular")} ({students.length})</span>
              </h2>
              <span className="text-xs text-emerald-400 font-bold flex items-center gap-1">
                <Radio className="w-3.5 h-3.5 animate-pulse" />
                <span>{t("brd_host_live_conn", "Canlı Bağlantı Açık")}</span>
              </span>
            </div>

            {/* Oyuncu Avatar Rozetleri veya Şık Canlı Bekleme Sahnesi */}
            {students.length === 0 ? (
              <div className="py-8 px-6 rounded-2xl bg-slate-950/70 border border-dashed border-slate-800 flex flex-col items-center justify-center text-center space-y-3">
                <div className="flex items-center gap-3">
                  <span className="relative flex h-3 w-3">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500" />
                  </span>
                  <div className="w-11 h-11 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shadow-inner">
                    <Users className="w-5 h-5" />
                  </div>
                </div>
                <div className="space-y-1 max-w-md">
                  <p className="text-sm sm:text-base font-bold text-white">
                    {t("brd_host_waiting_title", "Oyuncuların katılması bekleniyor...")}
                  </p>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {t(
                      "brd_host_waiting_sub",
                      "Yukarıdaki Oda Kodunu (PIN) paylaşın; katılan oyuncular kendi avatarlarıyla anında burada görünecek."
                    )}
                  </p>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5 max-h-48 overflow-y-auto pr-1">
                {students.map((st) => (
                  <div
                    key={st.id}
                    className="p-2 rounded-xl bg-slate-950 border border-slate-800 flex items-center gap-2 text-xs animate-in fade-in duration-300"
                  >
                    <span className="text-lg">{st.avatar}</span>
                    <span className="font-bold text-white truncate max-w-[90px]">
                      {st.name}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* D) DOKUNMATİK DEV OYUNU BAŞLAT BUTONU (~56px) */}
          <button
            type="button"
            disabled={students.length === 0}
            onClick={handleStartGame}
            className={`w-full h-16 rounded-3xl font-black text-base sm:text-lg flex items-center justify-center gap-3 transition tracking-wide ${
              students.length === 0
                ? "bg-slate-800 border border-slate-700 text-slate-300 opacity-60 cursor-not-allowed"
                : "bg-gradient-to-r from-emerald-500 via-teal-500 to-indigo-600 hover:from-emerald-400 hover:to-indigo-500 text-slate-950 shadow-xl shadow-emerald-500/25 active:scale-98 cursor-pointer"
            }`}
          >
            {students.length === 0 ? (
              <>
                <Radio className="w-5 h-5 text-emerald-400 animate-pulse" />
                <span>{t("brd_host_waiting_btn", "Waiting for Players...")}</span>
              </>
            ) : (
              <>
                <Play className="w-6 h-6 fill-slate-950" />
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

