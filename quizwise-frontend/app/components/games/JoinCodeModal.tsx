"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  X,
  KeyRound,
  Loader2,
  Sparkles,
  CheckCircle2,
  Crown,
  BookOpen,
  Play,
  Users,
} from "lucide-react";
import { useLanguage } from "../../context/LanguageContext";
import { normalizePinCode, parsePinPrefix } from "../../utils/pinCodes";
import { DeckItem, setActiveDeckId } from "../../utils/activeDeckStore";

export type HostLobbyQuickMode = "coop_boss" | "gold_raid" | "speed_recall" | "word_scramble";

export interface JoinCodeModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialCode?: string;
  initialTab?: "join" | "host";
  initialHostMode?: string | null;
  decks?: DeckItem[];
  selectedDeckId?: string | null;
  onSelectDeckId?: (deckId: string) => void;
  onSuccess?: (code: string) => void;
  onJoinSuccess?: (shareData: any) => void;
}

function normalizeQuickHostMode(raw?: string | null): HostLobbyQuickMode {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "gold_raid" || s === "gold_quest") return "gold_raid";
  if (s === "speed_recall") return "speed_recall";
  if (s === "word_scramble") return "word_scramble";
  return "coop_boss";
}

export default function JoinCodeModal({
  isOpen,
  onClose,
  initialCode = "",
  initialTab = "join",
  initialHostMode = "coop_boss",
  decks = [],
  selectedDeckId = null,
  onSelectDeckId,
  onSuccess,
  onJoinSuccess,
}: JoinCodeModalProps) {
  const router = useRouter();
  const { t, language } = useLanguage();
  const [activeTab, setActiveTab] = useState<"join" | "host">(initialTab);
  const [pinCode, setPinCode] = useState(initialCode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);

  // Yeni Oda Kur (Host) durumu
  const [hostMode, setHostMode] = useState<HostLobbyQuickMode>(() =>
    normalizeQuickHostMode(initialHostMode)
  );
  const [chosenDeckId, setChosenDeckId] = useState<string>(selectedDeckId || "");
  const [hostError, setHostError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    setHostMode(normalizeQuickHostMode(initialHostMode));
    setChosenDeckId(selectedDeckId || decks[0]?.id || "");
    setError(null);
    setHostError(null);
    setIsSuccess(false);
    if (initialCode) {
      setPinCode(initialCode.trim().toUpperCase());
    }
  }, [isOpen, initialTab, initialHostMode, initialCode, selectedDeckId, decks]);

  if (!isOpen) return null;

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const raw = e.target.value.toUpperCase();
    // Standart XXX-XXXX formatı (GAM-, CLS-, WRD-, CLB-, STR-)
    setPinCode(raw);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizePinCode(pinCode, "GAM");

    if (!clean || clean.length < 4) {
      setError(t("game_join_pin_err", "Lütfen en az 4-6 haneli geçerli bir sınıf veya yarışma kodu girin."));
      return;
    }

    const parsed = parsePinPrefix(clean);
    setLoading(true);
    setError(null);

    // Ön eke göre akıllı modül yönlendirmesi
    if (parsed.prefix === "CLB") {
      setLoading(false);
      setPinCode("");
      onClose();
      router.push(`/events/${encodeURIComponent(parsed.normalized)}`);
      return;
    }
    if (parsed.prefix === "WRD") {
      setLoading(false);
      setPinCode("");
      onClose();
      router.push(`/?join=${encodeURIComponent(parsed.normalized)}`);
      return;
    }
    if (parsed.prefix === "STR") {
      setLoading(false);
      setPinCode("");
      onClose();
      router.push(`/reading?join=${encodeURIComponent(parsed.normalized)}`);
      return;
    }
    if (parsed.prefix === "CLS") {
      setLoading(false);
      setPinCode("");
      onClose();
      router.push(`/join/${encodeURIComponent(parsed.normalized)}`);
      return;
    }

    // GAM- canlı oyun odasına doğrudan bağlan (gerçek oda doğrulaması LiveGameJoinOverlay + Realtime ile yapılır)
    setLoading(false);
    setPinCode("");
    if (onSuccess) onSuccess(parsed.normalized);
    if (onJoinSuccess) onJoinSuccess({ code: parsed.normalized, item_type: "game" });
    onClose();
  };

  const handleLaunchHostLobby = () => {
    setHostError(null);
    const targetDeckId = (chosenDeckId || selectedDeckId || "").trim();
    if (decks.length > 0 && !targetDeckId) {
      setHostError(
        language === "tr"
          ? "Lütfen oda açmadan önce bir kelime destesi seçin."
          : "Please select a vocabulary deck before creating a room."
      );
      return;
    }
    if (targetDeckId) {
      setActiveDeckId(targetDeckId);
      onSelectDeckId?.(targetDeckId);
    }
    const deckQuery = targetDeckId ? `&deckId=${encodeURIComponent(targetDeckId)}` : "";
    onClose();
    router.push(`/games/lobby?game=${encodeURIComponent(hostMode)}${deckQuery}`);
  };

  const hostModeCards: Array<{
    id: HostLobbyQuickMode;
    emoji: string;
    title: string;
    desc: string;
    badge: string;
  }> = [
    {
      id: "coop_boss",
      emoji: "🐉",
      title: t("brd_host_m1_t", "Co-op Boss Raid"),
      desc:
        language === "tr"
          ? "Tüm oyuncular ortak ejderhaya karşı yarışır."
          : "Everyone battles the shared boss together.",
      badge: "CO-OP RAID",
    },
    {
      id: "gold_raid",
      emoji: "🏴‍☠️",
      title: t("brd_host_m2_t", "Treasure Hunt"),
      desc:
        language === "tr"
          ? "Tekrarsız turla puan topla, final sandığını aç."
          : "Score on unique words and unlock the final chest.",
      badge: "GOLD HUNT",
    },
    {
      id: "speed_recall",
      emoji: "⚡",
      title: t("brd_host_m3_t", "5s Speed Combo"),
      desc:
        language === "tr"
          ? "Hızlı refleks turlarıyla canlı sıralama yarışı."
          : "Fast-paced live leaderboard reflex challenge.",
      badge: "SPEED COMBO",
    },
    {
      id: "word_scramble",
      emoji: "🔤",
      title: t("game_scramble_full_title", "Word Scramble"),
      desc:
        language === "tr"
          ? "Karışık harflerden doğru kelimeyi ilk sen bul."
          : "Unscramble letters faster than other players.",
      badge: "SCRAMBLE",
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/80 backdrop-blur-md transition-opacity animate-in fade-in duration-200"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      />

      {/* Modal Kutusu */}
      <div className="relative w-full max-w-lg rounded-3xl bg-slate-900 border border-slate-800 p-6 sm:p-7 shadow-2xl shadow-indigo-950/60 z-10 space-y-5 animate-in zoom-in-95 duration-200 text-slate-100">
        {/* Üst Başlık & Kapat */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-10 h-10 rounded-2xl border flex items-center justify-center shadow-inner ${
                activeTab === "host"
                  ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-400"
                  : "bg-indigo-500/15 border-indigo-500/30 text-indigo-400"
              }`}
            >
              {activeTab === "host" ? (
                <Crown className="w-5 h-5" />
              ) : (
                <KeyRound className="w-5 h-5" />
              )}
            </div>
            <div>
              <h3 className="text-base font-black text-white flex items-center gap-1.5">
                <span>
                  {activeTab === "host"
                    ? t("game_host_modal_title", language === "tr" ? "Çok Oyunculu Oda Kur" : "Host Live Game Room")
                    : t("game_join_title", "Kod ile Katıl")}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/40">
                  {activeTab === "host" ? "GAM-XXXX" : t("game_join_badge", "Hızlı PIN")}
                </span>
              </h3>
              <p className="text-xs text-slate-400">
                {activeTab === "host"
                  ? t(
                      "game_host_modal_sub",
                      language === "tr"
                        ? "Oyun modunu ve desteni seç, anında oda kodu üret."
                        : "Pick your deck and game mode to generate a live room PIN."
                    )
                  : t("game_join_sub", "Sınıf canlı yarışmasına veya ödev odasına giriş yap")}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-400 hover:text-white transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 2 Sekmeli Geçiş: [ Yeni Oda Kur (Host) | Kodla Katıl ] */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-950 border border-slate-800">
          <button
            type="button"
            onClick={() => {
              setActiveTab("host");
              setError(null);
            }}
            className={`py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer ${
              activeTab === "host"
                ? "bg-gradient-to-r from-emerald-600 to-teal-500 text-white shadow-md"
                : "text-slate-400 hover:text-white hover:bg-slate-900"
            }`}
          >
            <Crown className="w-3.5 h-3.5" />
            <span>{t("game_tab_host_room", language === "tr" ? "Yeni Oda Kur" : "Create Room (Host)")}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("join");
              setHostError(null);
            }}
            className={`py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer ${
              activeTab === "join"
                ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-md"
                : "text-slate-400 hover:text-white hover:bg-slate-900"
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>{t("game_tab_join_code", language === "tr" ? "Kodla Katıl" : "Join with Code")}</span>
          </button>
        </div>

        {/* SEKME 1: YENİ ODA KUR (HOST) */}
        {activeTab === "host" ? (
          <div className="space-y-4">
            {/* Aktif Deste Seçici */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-emerald-400" />
                <span>
                  {t("game_host_deck_label", language === "tr" ? "Çalışılacak Kelime Destesi" : "Vocabulary Deck")}
                </span>
              </label>
              <select
                value={chosenDeckId}
                onChange={(e) => {
                  setChosenDeckId(e.target.value);
                  setHostError(null);
                }}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-400 text-xs sm:text-sm font-bold text-white outline-none cursor-pointer"
              >
                {decks.length === 0 ? (
                  <option value="">
                    {t("games_default_pool", "Varsayılan Kelime Havuzu")}
                  </option>
                ) : (
                  decks.map((d) => (
                    <option key={d.id} value={d.id}>
                      📚 {d.title} {typeof d.card_count === "number" ? `(${d.card_count})` : ""}
                    </option>
                  ))
                )}
              </select>
            </div>

            {/* Canlı Oyun Modu Seçimi */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-indigo-400" />
                <span>
                  {t("brd_host_step1", language === "tr" ? "Canlı Oyun Modunu Seç" : "Choose Live Game Mode")}
                </span>
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                {hostModeCards.map((m) => {
                  const isSel = hostMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setHostMode(m.id)}
                      className={`p-3 rounded-2xl border text-left transition cursor-pointer flex flex-col justify-between gap-1.5 ${
                        isSel
                          ? "bg-gradient-to-br from-indigo-600 to-violet-600 border-indigo-400 text-white shadow-lg ring-2 ring-indigo-400/40"
                          : "bg-slate-950/90 border-slate-800 hover:border-indigo-500/60 text-slate-200"
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="text-base leading-none">{m.emoji}</span>
                        <span className="text-xs font-black truncate">{m.title}</span>
                      </div>
                      <p className={`text-[11px] leading-snug line-clamp-2 ${isSel ? "text-indigo-100" : "text-slate-400"}`}>
                        {m.desc}
                      </p>
                      <span className={`text-[9px] font-extrabold uppercase tracking-wider ${isSel ? "text-amber-200" : "text-indigo-400"}`}>
                        {m.badge}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {hostError && (
              <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-rose-300 text-xs text-center font-medium">
                {hostError}
              </div>
            )}

            <button
              type="button"
              onClick={handleLaunchHostLobby}
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 via-teal-500 to-indigo-600 hover:from-emerald-400 hover:to-indigo-500 text-white font-black text-sm shadow-xl shadow-emerald-600/25 transition active:scale-[0.99] flex items-center justify-center gap-2 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-white" />
              <span>
                {t(
                  "game_host_launch_btn",
                  language === "tr" ? "Odayı Kur & GAM-XXXX Kodu Üret →" : "Create Room & Generate PIN →"
                )}
              </span>
            </button>
          </div>
        ) : isSuccess ? (
          <div className="py-8 text-center space-y-3 animate-in zoom-in-95 duration-200">
            <div className="w-16 h-16 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 mx-auto">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h4 className="text-base font-black text-white">{t("game_join_success", "Sınıfa Başarıyla Katıldınız!")}</h4>
            <p className="text-xs text-emerald-300 font-mono">
              {t("game_join_code_lbl", "Kod:")} {pinCode} • {t("game_join_redirect", "Canlı lobiye yönlendiriliyorsunuz...")}
            </p>
          </div>
        ) : (
          /* SEKME 2: KODLA KATIL */
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-300 block">
                {t("game_join_input_lbl", "6 Haneli Katılım Kodu (PIN)")}
              </label>
              <div className="relative">
                <input
                  type="text"
                  maxLength={14}
                  value={pinCode}
                  onChange={handleInputChange}
                  placeholder={t("game_join_input_ph", "Örn: GAM-8M4X veya CLS-7K9W")}
                  autoFocus
                  className="w-full text-center tracking-widest text-lg sm:text-xl font-mono font-black py-3.5 px-4 rounded-2xl bg-slate-950 border-2 border-indigo-500/40 text-white placeholder-slate-600 focus:outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-400/20 uppercase transition shadow-inner"
                />
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed text-center">
                {t("game_join_hint", "Öğretmeninizin veya oda kurucusunun paylaştığı kodu yazın.")}
              </p>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-rose-300 text-xs text-center font-medium">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white font-black text-sm shadow-xl shadow-indigo-600/30 transition active:scale-98 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                  <span>{t("game_join_checking", "Kontrol Ediliyor...")}</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  <span>{t("game_join_btn", "Odaya Katıl ➔")}</span>
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
