"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import {
  X,
  Star,
  CheckCircle2,
  BookOpen,
  Download,
  Loader2,
  School,
  ArrowUpRight,
  Globe2,
  Sparkles,
} from "lucide-react";
import { API_BASE } from "../../config";
import { getAuthToken } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { useAppTheme } from "../../context/ThemeContext";
import { EventItem } from "../types";

export interface EventCompletionModalProps {
  isOpen: boolean;
  onClose: () => void;
  event: EventItem;
  userId: string;
  isHost: boolean;
  extraWords?: string[];
}

interface UserDeckOption {
  id: string;
  title: string;
  card_count?: number;
}

interface SelectableWord {
  term: string;
  definition: string;
  example: string;
}

export default function EventCompletionModal({
  isOpen,
  onClose,
  event,
  userId,
  isHost,
  extraWords = [],
}: EventCompletionModalProps) {
  const { t, language } = useLanguage();
  const { isDark } = useAppTheme();
  // 1. 5 Yıldızlı Organizatör Puanlama & Anonim Pozitif Etiketler
  const [selectedRating, setSelectedRating] = useState<number>(5);
  const [hoveredRating, setHoveredRating] = useState<number>(0);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [ratingSubmitting, setRatingSubmitting] = useState<boolean>(false);
  const [ratingSubmitted, setRatingSubmitted] = useState<boolean>(false);
  const [updatedHostRating, setUpdatedHostRating] = useState<number | null>(null);
  const [ratingError, setRatingError] = useState<string | null>(null);
  const [ratingLockedByDuration, setRatingLockedByDuration] = useState<boolean>(false);

  const FEEDBACK_TAGS = useMemo(
    () => [
      { key: "on_time", label: t("ev_tag_on_time", "⏰ Zamanında başladı") },
      { key: "welcoming", label: t("ev_tag_welcoming", "🤝 Sıcak ortam") },
      { key: "engaging_topic", label: t("ev_tag_engaging_topic", "💡 İlgi çekici konu") },
      { key: "balanced_turns", label: t("ev_tag_balanced_turns", "🎙️ Dengeli söz hakkı") },
      { key: "helpful_feedback", label: t("ev_tag_helpful_feedback", "🎯 Faydalı geri bildirim") },
    ],
    [t]
  );

  const handleToggleTag = (key: string) => {
    setSelectedTags((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  // 2. İsteğe Bağlı SM-2 Kelime Aktarımı
  const selectableWords: SelectableWord[] = useMemo(() => {
    const seen = new Set<string>();
    const out: SelectableWord[] = [];

    const rawVocab = Array.isArray(event.target_vocabulary) ? event.target_vocabulary : [];
    for (const item of rawVocab) {
      const term = (typeof item === "string" ? item : String(item?.word || "")).trim();
      const key = term.toLowerCase();
      if (!term || seen.has(key)) continue;
      seen.add(key);
      out.push({
        term,
        definition: typeof item === "object" && item?.meaning ? String(item.meaning) : "",
        example: "",
      });
    }

    for (const rawWord of extraWords) {
      const clean = String(rawWord || "")
        .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
        .trim();
      const key = clean.toLowerCase();
      if (!clean || seen.has(key)) continue;
      seen.add(key);
      out.push({ term: clean, definition: "", example: "" });
    }

    return out;
  }, [event.target_vocabulary, extraWords]);

  const [checkedTerms, setCheckedTerms] = useState<Record<string, boolean>>({});
  const [userDecks, setUserDecks] = useState<UserDeckOption[]>([]);
  const [selectedDeckId, setSelectedDeckId] = useState<string>("");
  const [importingVocab, setImportingVocab] = useState<boolean>(false);
  const [importedResult, setImportedResult] = useState<{
    deck_id: string;
    imported_count: number;
  } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // Modal açıldığında kelimeleri varsayılan seçili yap ve kullanıcının destelerini yükle
  useEffect(() => {
    if (!isOpen) return;
    const initChecks: Record<string, boolean> = {};
    for (const w of selectableWords) {
      initChecks[w.term] = true;
    }
    setCheckedTerms(initChecks);
    setSelectedDeckId("");
    setImportedResult(null);
    setImportError(null);
    setRatingError(null);
    setRatingLockedByDuration(false);
    setSelectedTags([]);

    let active = true;
    const fetchUserDecks = async () => {
      const token = getAuthToken();
      if (!token) return;
      try {
        const cleanBase = API_BASE.replace(/\/+$/, "");
        const res = await fetch(`${cleanBase}/api/v1/decks`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        if (res.ok && active) {
          const list = await res.json();
          if (Array.isArray(list)) {
            setUserDecks(
              list
                .filter((d: any) => d && d.id)
                .map((d: any) => ({
                  id: String(d.id),
                  title: String(d.title || t("ev_untitled_deck", "İsimsiz Deste")),
                  card_count: Number(d.card_count ?? 0),
                }))
            );
          }
        }
      } catch {}
    };
    void fetchUserDecks();
    return () => {
      active = false;
    };
  }, [isOpen, selectableWords]);

  if (!isOpen) return null;

  const selectedWordsList = selectableWords.filter((w) => checkedTerms[w.term]);

  const handleToggleWord = (term: string) => {
    setCheckedTerms((prev) => ({ ...prev, [term]: !prev[term] }));
  };

  const handleSubmitRating = async () => {
    if (!userId || ratingSubmitting || ratingSubmitted || ratingLockedByDuration) return;
    setRatingSubmitting(true);
    setRatingError(null);
    try {
      const cleanBase = API_BASE.replace(/\/+$/, "");
      const token = getAuthToken();
      const res = await fetch(
        `${cleanBase}/api/v1/events/${encodeURIComponent(event.id)}/rate`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            user_id: userId,
            rating: selectedRating,
            tags: selectedTags,
            ui_lang: language,
          }),
        }
      );
      if (res.ok) {
        const data = await res.json();
        setRatingSubmitted(true);
        if (typeof data?.new_host_rating === "number") {
          setUpdatedHostRating(data.new_host_rating);
        }
      } else if (res.status === 403) {
        const err = await res.json().catch(() => ({}));
        setRatingLockedByDuration(true);
        setRatingError(
          (typeof err?.detail === "string" && err.detail) ||
            t(
              "ev_done_rate_min_5m",
              "Değerlendirme yapabilmek için oturumda en az 5 dakika bulunmuş olmalısınız."
            )
        );
      } else {
        setRatingError(t("ev_done_rate_err", "Puan kaydedilemedi. Lütfen tekrar deneyin."));
      }
    } catch {
      setRatingError(t("ev_create_err_network", "Sunucuya bağlanılamadı."));
    } finally {
      setRatingSubmitting(false);
    }
  };

  const handleImportVocabulary = async () => {
    if (!userId || importingVocab || selectedWordsList.length === 0) return;
    setImportingVocab(true);
    setImportError(null);
    try {
      const cleanBase = API_BASE.replace(/\/+$/, "");
      const token = getAuthToken();
      const res = await fetch(
        `${cleanBase}/api/v1/events/${encodeURIComponent(event.id)}/import-vocabulary`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            user_id: userId,
            deck_id: selectedDeckId || null,
            words: selectedWordsList,
          }),
        }
      );
      if (res.ok) {
        const data = await res.json();
        setImportedResult({
          deck_id: String(data?.deck_id || ""),
          imported_count: Number(data?.imported_count ?? selectedWordsList.length),
        });
      } else {
        const err = await res.json().catch(() => ({}));
        setImportError(err?.detail || t("ev_done_import_err", "Kelimeler aktarılamadı."));
      }
    } catch {
      setImportError(t("ev_create_err_network", "Sunucuya bağlanılamadı."));
    } finally {
      setImportingVocab(false);
    }
  };

  const displayStars = hoveredRating || selectedRating;

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-md overflow-y-auto animate-in fade-in duration-150"
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className={`w-full max-w-xl rounded-3xl border shadow-2xl overflow-hidden flex flex-col max-h-[92vh] my-auto ${
          isDark
            ? "bg-slate-900 border-slate-800 text-slate-100"
            : "bg-white border-slate-300 text-slate-900"
        }`}
      >
        {/* ÜST BAŞLIK */}
        <div
          className={`px-5 sm:px-6 py-4 border-b flex items-center justify-between gap-3 shrink-0 ${
            isDark ? "border-slate-800 bg-slate-950/75" : "border-slate-200 bg-slate-50"
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 ${
                isDark
                  ? "bg-emerald-500/20 border-emerald-500/35 text-emerald-400"
                  : "bg-emerald-100 border-emerald-300 text-emerald-700"
              }`}
            >
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className={`text-base sm:text-lg font-black truncate ${isDark ? "text-white" : "text-slate-900"}`}>
                {t("ev_done_title", "Oturum Sonu Karnesi")} 🎉
              </h2>
              <p className={`text-[11px] truncate ${isDark ? "text-slate-400" : "text-slate-600"}`}>{event.title}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className={`p-2 rounded-xl transition cursor-pointer shrink-0 ${
              isDark
                ? "bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white"
                : "bg-slate-200 hover:bg-slate-300 text-slate-600 hover:text-slate-900"
            }`}
            aria-label={t("ev_close", "Kapat")}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* GÖVDE */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-5">
          {/* 1. BÖLÜM: 5 YILDIZLI ORGANİZATÖR DEĞERLENDİRMESİ */}
          {!isHost && (
            <section
              className={`p-4 rounded-2xl border space-y-3 ${
                isDark
                  ? "bg-slate-950/80 border-amber-500/30"
                  : "bg-amber-50/70 border-amber-300"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className={`text-xs sm:text-sm font-black flex items-center gap-1.5 ${isDark ? "text-white" : "text-slate-900"}`}>
                  <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
                  <span>{t("ev_done_rate_host", "Organizatörü Değerlendir")}</span>
                </h3>
                <span className={`text-[11px] truncate ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                  {event.host_name || event.host_username || t("events_default_host", "VocaShip Organizatörü")}
                </span>
              </div>

              {ratingSubmitted ? (
                <div
                  className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
                    isDark
                      ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                      : "bg-emerald-100 border-emerald-300 text-emerald-900"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{t("ev_done_rate_thanks", "Değerlendirmeniz için teşekkürler!")}</span>
                  </span>
                  {updatedHostRating !== null && (
                    <span className={`font-mono font-black shrink-0 ${isDark ? "text-amber-300" : "text-amber-700"}`}>
                      ★ {updatedHostRating.toFixed(2)}
                    </span>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
                    <div className="flex items-center gap-1.5">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onMouseEnter={() => setHoveredRating(star)}
                          onMouseLeave={() => setHoveredRating(0)}
                          onClick={() => setSelectedRating(star)}
                          className="p-1 transition-transform hover:scale-110 active:scale-95 cursor-pointer"
                          aria-label={`${star} ★`}
                        >
                          <Star
                            className={`w-7 h-7 transition-colors ${
                              star <= displayStars
                                ? "text-amber-400 fill-amber-400 drop-shadow"
                                : isDark
                                ? "text-slate-600"
                                : "text-slate-300"
                            }`}
                          />
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      disabled={ratingSubmitting || !userId || ratingLockedByDuration}
                      onClick={() => void handleSubmitRating()}
                      className="w-full sm:w-auto px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 shadow-md shadow-amber-500/20 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {ratingSubmitting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Star className="w-3.5 h-3.5 fill-current" />
                      )}
                      <span>⭐ {t("ev_done_submit_rating", "Puanı Gönder")}</span>
                    </button>
                  </div>

                  {/* Anonim Pozitif Geri Bildirim Etiket Hapları */}
                  <div className="space-y-1.5 pt-1">
                    <p className={`text-[11px] font-semibold ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                      {t("ev_done_tags_optional", "Öne çıkanları seçin (isteğe bağlı, anonim):")}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {FEEDBACK_TAGS.map((tag) => {
                        const active = selectedTags.includes(tag.key);
                        return (
                          <button
                            key={tag.key}
                            type="button"
                            onClick={() => handleToggleTag(tag.key)}
                            aria-pressed={active}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer active:scale-95 ${
                              active
                                ? isDark
                                  ? "bg-amber-500/25 border-amber-400 text-amber-200"
                                  : "bg-amber-200 border-amber-500 text-amber-950"
                                : isDark
                                ? "bg-slate-900 border-slate-700 text-slate-300 hover:border-amber-400/40"
                                : "bg-white border-slate-300 text-slate-700 hover:border-amber-400"
                            }`}
                          >
                            {tag.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {ratingError && (
                <div
                  className={`px-3 py-2 rounded-xl border text-[11px] font-semibold ${
                    ratingLockedByDuration
                      ? isDark
                        ? "bg-amber-500/15 border-amber-400/40 text-amber-200"
                        : "bg-amber-100 border-amber-400 text-amber-900"
                      : isDark
                      ? "bg-rose-500/15 border-rose-500/40 text-rose-300"
                      : "bg-rose-50 border-rose-300 text-rose-700"
                  }`}
                >
                  {ratingError}
                </div>
              )}
            </section>
          )}

          {/* 2. BÖLÜM: İŞLENEN KELİMELERİ AKILLI TEKRAR DESTEME AKTAR */}
          <section
            className={`p-4 rounded-2xl border space-y-3 ${
              isDark ? "bg-slate-950/80 border-slate-800" : "bg-slate-50 border-slate-300"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className={`text-xs sm:text-sm font-black flex items-center gap-1.5 ${isDark ? "text-white" : "text-slate-900"}`}>
                <BookOpen className="w-4 h-4 text-cyan-500" />
                <span>{t("ev_done_import_title", "İşlenen Kelimeleri Akıllı Tekrar Desteme Aktar")}</span>
              </h3>
              <span className="text-[10px] font-mono text-slate-500">
                {t("ev_create_optional", "İsteğe Bağlı")}
              </span>
            </div>

            {selectableWords.length === 0 ? (
              <p className={`text-xs leading-relaxed ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                {t("ev_done_no_words", "Bu oturumda ekli hedef kelime bulunmuyor.")}
              </p>
            ) : importedResult ? (
              <div
                className={`p-3.5 rounded-xl border text-xs font-bold flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 ${
                  isDark
                    ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-200"
                    : "bg-emerald-100 border-emerald-300 text-emerald-900"
                }`}
              >
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>
                    {importedResult.imported_count}{" "}
                    {t("ev_done_imported_msg", "kelime SM-2 Akıllı Tekrar destene eklendi!")}
                  </span>
                </span>
                {importedResult.deck_id && (
                  <Link
                    href={`/study/${encodeURIComponent(importedResult.deck_id)}`}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black shrink-0 transition"
                  >
                    {t("ev_done_study_deck", "Desteyi Çalış →")}
                  </Link>
                )}
              </div>
            ) : (
              <>
                <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                  {selectableWords.map((w) => {
                    const isChecked = Boolean(checkedTerms[w.term]);
                    return (
                      <label
                        key={w.term}
                        className={`flex items-center gap-2.5 p-2 rounded-xl border text-xs cursor-pointer transition ${
                          isChecked
                            ? isDark
                              ? "bg-cyan-950/35 border-cyan-500/40 text-white"
                              : "bg-cyan-50 border-cyan-400 text-slate-900"
                            : isDark
                            ? "bg-slate-900/70 border-slate-800 text-slate-400"
                            : "bg-white border-slate-300 text-slate-600"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleWord(w.term)}
                          className="accent-cyan-500 w-4 h-4 rounded cursor-pointer shrink-0"
                        />
                        <span className={`font-bold ${isDark ? "text-slate-100" : "text-slate-900"}`}>{w.term}</span>
                        {w.definition && (
                          <span className={`truncate ${isDark ? "text-slate-400" : "text-slate-600"}`}>— {w.definition}</span>
                        )}
                      </label>
                    );
                  })}
                </div>

                <div className="space-y-2 pt-1">
                  <select
                    aria-label={t("speak_select_deck", "Hedef Deste Seçimi")}
                    value={selectedDeckId}
                    onChange={(e) => setSelectedDeckId(e.target.value)}
                    className={`w-full px-3 py-2.5 rounded-xl border focus:border-cyan-500 text-xs font-semibold focus:outline-none cursor-pointer ${
                      isDark
                        ? "bg-slate-950 border-slate-800 text-white"
                        : "bg-white border-slate-300 text-slate-900"
                    }`}
                  >
                    <option value="">
                      ✨ {t("ev_done_create_new_deck", "Yeni Kulüp Destesi Oluştur")} ({event.title})
                    </option>
                    {userDecks.map((d) => (
                      <option key={d.id} value={d.id}>
                        📚 {d.title}{" "}
                        {typeof d.card_count === "number"
                          ? `(${d.card_count} ${t("ev_done_cards_unit", "kart")})`
                          : ""}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    disabled={importingVocab || selectedWordsList.length === 0 || !userId}
                    onClick={() => void handleImportVocabulary()}
                    className="w-full py-2.5 px-4 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-black flex items-center justify-center gap-2 shadow-md shadow-cyan-600/20 transition cursor-pointer disabled:cursor-not-allowed"
                  >
                    {importingVocab ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4" />
                    )}
                    <span>
                      📥 {t("ev_done_add_selected_words", "Seçilenleri Desteme Ekle")} ({selectedWordsList.length})
                    </span>
                  </button>
                </div>

                {importError && (
                  <p className="text-[11px] text-rose-500 font-semibold">{importError}</p>
                )}
              </>
            )}
          </section>

          {/* 3. BÖLÜM: ÖĞRENCİ BULMA HUNİSİ */}
          {event.linked_class_slug && (
            <Link
              href={`/join/${encodeURIComponent(event.linked_class_slug)}`}
              className={`group p-4 rounded-2xl border flex items-center justify-between gap-3 transition shadow-sm ${
                isDark
                  ? "bg-gradient-to-r from-indigo-950/85 via-slate-900 to-violet-950/70 border-indigo-500/45 hover:border-indigo-400"
                  : "bg-indigo-50 border-indigo-300 hover:border-indigo-500"
              }`}
            >
              <div className="space-y-1 min-w-0">
                <div className={`flex items-center gap-1.5 text-xs font-black ${isDark ? "text-indigo-300" : "text-indigo-800"}`}>
                  <School className="w-4 h-4 shrink-0" />
                  <span>🏫 {t("ev_done_funnel_cta", "Bu eğitmenle düzenli derslere devam etmek ister misin?")}</span>
                </div>
                <p className={`text-xs font-semibold truncate ${isDark ? "text-slate-200" : "text-slate-700"}`}>
                  {event.linked_class_title || t("ev_room_private_class", "Özel Sınıf")} •{" "}
                  {t("ev_done_inspect_class", "sınıfını incele")}
                </p>
              </div>
              <ArrowUpRight className={`w-5 h-5 shrink-0 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform ${isDark ? "text-indigo-300" : "text-indigo-700"}`} />
            </Link>
          )}
        </div>

        {/* ALT BUTON: 🌍 KULÜPLER VİTRİNİNE DÖN */}
        <div
          className={`px-5 sm:px-6 py-4 border-t flex flex-col sm:flex-row items-center justify-between gap-2.5 shrink-0 ${
            isDark ? "border-slate-800 bg-slate-950/75" : "border-slate-200 bg-slate-50"
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            className={`w-full sm:w-auto px-4 py-2.5 rounded-xl border text-xs font-bold transition cursor-pointer ${
              isDark
                ? "bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200"
                : "bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-900"
            }`}
          >
            {t("ev_close", "Kapat")}
          </button>

          <Link
            href="/events"
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-xs font-black flex items-center justify-center gap-2 shadow-md shadow-indigo-600/25 transition"
          >
            <Globe2 className="w-4 h-4" />
            <span>🌍 {t("ev_done_back_discover", "Kulüpler Vitrinine Dön")}</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
