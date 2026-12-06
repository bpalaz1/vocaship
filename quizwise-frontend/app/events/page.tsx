"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  Globe2,
  Plus,
  Search,
  Sparkles,
  Clock,
  Loader2,
  X,
  RefreshCw,
  Compass,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useProfile } from "../context/ProfileContext";
import ProUpgradeModal from "../components/classroom/ProUpgradeModal";
import EventCard from "./components/EventCard";
import {
  CefrBand,
  EventItem,
  EventTimeFilter,
  fetchDiscoverEvents,
  mapProfileLevelToCefrBand,
} from "./types";

const CLUB_TYPE_OPTIONS: Array<{ value: "all" | "speaking" | "reading" | "writing"; label: string }> = [
  { value: "all", label: "Tümü" },
  { value: "speaking", label: "🎙️ Konuşma" },
  { value: "reading", label: "📖 Okuma" },
  { value: "writing", label: "✍️ Yazma" },
];

const TARGET_LANG_OPTIONS = [
  { value: "ALL", label: "Tüm Diller" },
  { value: "EN", label: "🇬🇧 EN" },
  { value: "DE", label: "🇩🇪 DE" },
  { value: "ES", label: "🇪🇸 ES" },
  { value: "FR", label: "🇫🇷 FR" },
  { value: "TR", label: "🇹🇷 TR" },
];

const CEFR_OPTIONS: Array<{ value: CefrBand; label: string }> = [
  { value: "ALL", label: "Tüm Seviyeler" },
  { value: "A1-A2", label: "A1-A2" },
  { value: "B1-B2", label: "B1-B2" },
  { value: "C1-C2", label: "C1-C2" },
];

const TIME_FILTER_OPTIONS: Array<{ value: EventTimeFilter; label: string }> = [
  { value: "all", label: "Tümü" },
  { value: "live", label: "🔴 Şu An Canlı" },
  { value: "today", label: "🔥 Bugün" },
  { value: "week", label: "Bu Hafta" },
];

export default function EventsDiscoverPage() {
  const { user, isGuest, openRegistrationGate } = useAuth();
  const { userProfile } = useProfile();

  const isUserPro = Boolean(
    user &&
      (user.role === "admin" ||
        user.planTier === "pro" ||
        user.isPro ||
        userProfile?.planTier === "pro" ||
        userProfile?.plan_tier === "pro" ||
        userProfile?.is_pro)
  );

  // Kullanıcının yerel saat dilimi
  const [userTimeZone, setUserTimeZone] = useState<string>("UTC");
  useEffect(() => {
    try {
      const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (detected) setUserTimeZone(detected);
    } catch {}
  }, []);

  // Akıllı Filtre Durumları
  const [clubType, setClubType] = useState<"all" | "speaking" | "reading" | "writing">("all");
  const [targetLang, setTargetLang] = useState<string>("ALL");
  const [cefrLevel, setCefrLevel] = useState<CefrBand>("ALL");
  const [cefrInitialized, setCefrInitialized] = useState<boolean>(false);
  const [timeFilter, setTimeFilter] = useState<EventTimeFilter>("all");
  const [searchInput, setSearchInput] = useState<string>("");
  const [debouncedSearch, setDebouncedSearch] = useState<string>("");

  // Kullanıcı profilindeki seviye varsa varsayılan CEFR bandını otomatik seç
  useEffect(() => {
    if (cefrInitialized) return;
    const rawLevel =
      userProfile?.target_level ||
      userProfile?.targetLevel ||
      userProfile?.study_level ||
      userProfile?.cefrLevel ||
      userProfile?.level;
    if (rawLevel) {
      setCefrLevel(mapProfileLevelToCefrBand(rawLevel));
      setCefrInitialized(true);
    }
  }, [userProfile, cefrInitialized]);

  // Arama girdisi debounce (250ms)
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Vitrin Verileri
  const [recommended, setRecommended] = useState<EventItem[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Modallar (PRO Yükseltme + Faz 4 CreateEventModal state'i)
  const [showProModal, setShowProModal] = useState<boolean>(false);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState<boolean>(false);

  const loadDiscoverEvents = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await fetchDiscoverEvents({
        target_lang: targetLang,
        cefr_level: cefrLevel,
        club_type: clubType,
        time_filter: timeFilter,
        search: debouncedSearch,
      });
      setRecommended(data.recommended.slice(0, 4));
      setEvents(data.events);
    } catch (err) {
      console.warn("[EventsPage] Keşif verisi alınamadı:", err);
      setErrorMsg("Kulüpler şu an yüklenemedi. Lütfen birazdan tekrar deneyin.");
      setRecommended([]);
      setEvents([]);
    } finally {
      setLoading(false);
    }
  }, [targetLang, cefrLevel, clubType, timeFilter, debouncedSearch]);

  useEffect(() => {
    void loadDiscoverEvents();
  }, [loadDiscoverEvents]);

  const handleOpenCreateClub = () => {
    if (!user && isGuest) {
      openRegistrationGate(
        "Yeni bir küresel dil kulübü açmak için ücretsiz hesabını oluşturup PRO'ya geçebilirsin."
      );
      return;
    }
    if (!isUserPro) {
      setShowProModal(true);
      return;
    }
    setIsCreateModalOpen(true);
  };

  const hasActiveFilters =
    clubType !== "all" ||
    targetLang !== "ALL" ||
    cefrLevel !== "ALL" ||
    timeFilter !== "all" ||
    Boolean(debouncedSearch);

  const resetFilters = () => {
    setClubType("all");
    setTargetLang("ALL");
    setCefrLevel("ALL");
    setTimeFilter("all");
    setSearchInput("");
    setDebouncedSearch("");
  };

  return (
    <div className="bg-[#0B0F19] min-h-screen text-slate-100 selection:bg-indigo-500 selection:text-white pb-16">
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 space-y-6">
        {/* =================================================================== */}
        {/* 1. ÜST BAŞLIK, YEREL SAAT DİLİMİ ROZETİ VE + YENİ KULÜP AÇ          */}
        {/* =================================================================== */}
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pb-1">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight flex items-center gap-2.5">
                <span className="w-10 h-10 rounded-2xl bg-indigo-600/20 border border-indigo-500/35 flex items-center justify-center text-xl shadow-inner shrink-0">
                  🌍
                </span>
                <span>Küresel Dil Kulüpleri</span>
              </h1>

              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-900 border border-slate-800 text-[11px] font-mono font-semibold text-slate-300">
                <Clock className="w-3.5 h-3.5 text-emerald-400" />
                <span>{userTimeZone}</span>
              </span>
            </div>

            <p className="text-xs sm:text-sm text-slate-400 max-w-2xl">
              Dünyanın dört bir yanından PRO üyelerle seviyenize uygun konuşma, okuma ve yazma kulüplerine katılın; tüm saatler yerel saat diliminize göre otomatik gösterilir.
            </p>
          </div>

          <div className="flex items-center gap-2.5 w-full md:w-auto justify-end shrink-0">
            <button
              type="button"
              onClick={() => void loadDiscoverEvents()}
              disabled={loading}
              title="Listeyi Yenile"
              className="p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin text-indigo-400" : ""}`} />
            </button>

            <button
              type="button"
              onClick={handleOpenCreateClub}
              className="flex-1 md:flex-initial px-4 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/30 transition active:scale-95 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>+ Yeni Kulüp Aç</span>
            </button>
          </div>
        </div>

        {/* =================================================================== */}
        {/* 2. TEK SATIRLIK AKILLI FİLTRE ÇUBUĞU                                */}
        {/* =================================================================== */}
        <div className="p-3 rounded-2xl bg-slate-900/90 border border-slate-800 shadow-xl backdrop-blur-md flex flex-wrap xl:flex-nowrap items-center gap-2.5">
          {/* Kulüp Türü Hapları */}
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-950/90 border border-slate-800 overflow-x-auto max-w-full">
            {CLUB_TYPE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setClubType(opt.value)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                  clubType === opt.value
                    ? "bg-indigo-600 text-white shadow-sm shadow-indigo-600/30"
                    : "text-slate-400 hover:text-white hover:bg-slate-800/60"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Hedef Dil & CEFR Seçicileri */}
          <div className="flex items-center gap-2 shrink-0">
            <select
              aria-label="Hedef Dil"
              value={targetLang}
              onChange={(e) => setTargetLang(e.target.value)}
              className="px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs font-bold text-slate-200 focus:outline-none focus:border-indigo-500 cursor-pointer"
            >
              {TARGET_LANG_OPTIONS.map((lang) => (
                <option key={lang.value} value={lang.value}>
                  {lang.label}
                </option>
              ))}
            </select>

            <select
              aria-label="CEFR Seviyesi"
              value={cefrLevel}
              onChange={(e) => setCefrLevel(e.target.value as CefrBand)}
              className="px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs font-bold text-slate-200 focus:outline-none focus:border-indigo-500 cursor-pointer"
            >
              {CEFR_OPTIONS.map((lvl) => (
                <option key={lvl.value} value={lvl.value}>
                  {lvl.label}
                </option>
              ))}
            </select>
          </div>

          {/* Zaman Filtre Hapları */}
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-950/90 border border-slate-800 overflow-x-auto max-w-full">
            {TIME_FILTER_OPTIONS.map((tf) => (
              <button
                key={tf.value}
                type="button"
                onClick={() => setTimeFilter(tf.value)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                  timeFilter === tf.value
                    ? tf.value === "live"
                      ? "bg-rose-600 text-white shadow-sm"
                      : "bg-slate-700 text-white shadow-sm"
                    : "text-slate-400 hover:text-white hover:bg-slate-800/60"
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>

          {/* Konu / Başlık Arama Inputu */}
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Konu, başlık veya organizatör ara..."
              className="w-full pl-8 pr-8 py-2 rounded-xl bg-slate-950 border border-slate-800 focus:border-indigo-500 text-xs text-slate-100 placeholder-slate-500 focus:outline-none transition"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white cursor-pointer"
                aria-label="Aramayı temizle"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Hata Bildirimi */}
        {errorMsg && (
          <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs sm:text-sm font-semibold flex items-center justify-between gap-3">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => void loadDiscoverEvents()}
              className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 text-xs font-bold cursor-pointer shrink-0"
            >
              Tekrar Dene
            </button>
          </div>
        )}

        {/* =================================================================== */}
        {/* 3. İKİ BÖLÜMLÜ VİTRİN YERLEŞİMİ                                     */}
        {/* =================================================================== */}
        {loading ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {[1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-64 rounded-3xl bg-slate-900/80 border border-slate-800 animate-pulse p-5 flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="h-5 w-32 bg-slate-800 rounded-full" />
                    <div className="h-6 w-3/4 bg-slate-800 rounded-xl" />
                    <div className="h-4 w-1/2 bg-slate-800 rounded-lg" />
                  </div>
                  <div className="h-10 w-full bg-slate-800 rounded-xl" />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-8">
            {/* BÖLÜM 1: ✨ SANA ÖZEL ÖNERİLENLER (EN FAZLA 4 KART) */}
            {recommended.length > 0 && (
              <section className="space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-300">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <h2 className="text-base sm:text-lg font-black text-white tracking-tight">
                      ✨ Sana Özel Önerilenler
                    </h2>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400">
                    Kalite & Seviye Eşleşmesi
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                  {recommended.map((ev) => (
                    <EventCard key={`rec-${ev.id}`} event={ev} featured />
                  ))}
                </div>
              </section>
            )}

            {/* BÖLÜM 2: 📋 TÜM AKTİF KULÜPLER */}
            <section className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-base sm:text-lg font-black text-white tracking-tight">
                    📋 Tüm Aktif Kulüpler
                  </h2>
                  <span className="px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-[11px] font-mono font-bold text-slate-300">
                    {events.length}
                  </span>
                </div>

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="text-xs font-bold text-indigo-400 hover:text-indigo-300 transition cursor-pointer"
                  >
                    Filtreleri Temizle
                  </button>
                )}
              </div>

              {events.length === 0 ? (
                <div className="py-14 px-6 rounded-3xl bg-slate-900/85 border border-slate-800 text-center space-y-4 shadow-xl">
                  <div className="w-16 h-16 mx-auto rounded-3xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
                    <Compass className="w-8 h-8" />
                  </div>

                  <div className="max-w-md mx-auto space-y-1.5">
                    <h3 className="text-lg font-black text-white">
                      {hasActiveFilters
                        ? "Seçilen filtrelere uygun aktif kulüp bulunamadı"
                        : "Henüz vitrinde aktif bir kulüp yok"}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                      {hasActiveFilters
                        ? "Farklı bir seviye, dil veya zaman filtresi deneyebilir ya da kendi dil kulübünü hemen başlatabilirsin."
                        : "Topluluğa öncülük et — 3 tartışma sorusu belirleyip davet linkini paylaş, 2 katılımcıya ulaştığında kulübün vitrinde yerini alsın!"}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold transition cursor-pointer"
                      >
                        Tüm Kulüpleri Göster
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleOpenCreateClub}
                      className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-xs sm:text-sm font-black inline-flex items-center gap-2 shadow-lg shadow-indigo-600/30 transition active:scale-95 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>İlk kulübü sen aç</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {events.map((ev) => (
                    <EventCard key={ev.id} event={ev} />
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      {/* PRO Yükseltme Modalı */}
      <ProUpgradeModal
        isOpen={showProModal}
        onClose={() => setShowProModal(false)}
        reasonMessage="Küresel dil kulübü açmak ve canlı oturum yönetmek için PRO üyeliğe geçin."
        onUpgraded={() => {
          setShowProModal(false);
          setIsCreateModalOpen(true);
        }}
      />

      {/* Faz 4'te CreateEventModal ile değiştirilecek modal kapısı */}
      {isCreateModalOpen && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setIsCreateModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-150"
        >
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-slate-900 border border-indigo-500/40 p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-300">
                  <Globe2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-white">Yeni Kulüp Oluştur</h3>
                  <p className="text-[11px] text-slate-400">PRO Organizatör Sihirbazı</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition cursor-pointer"
                aria-label="Kapat"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 text-xs text-slate-300 leading-relaxed space-y-2">
              <p className="font-semibold text-white">
                PRO yetkiniz doğrulandı!
              </p>
              <p className="text-slate-400">
                Kulüp oluşturma sihirbazı (`CreateEventModal`) bir sonraki aşamada bu pencereye bağlanacaktır.
              </p>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition cursor-pointer"
              >
                Tamam
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
