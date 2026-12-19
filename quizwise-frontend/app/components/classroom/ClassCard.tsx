"use client";

import React, { useState, useRef, useEffect } from "react";
import {
  Users,
  MoreVertical,
  KeyRound,
  DoorOpen,
  Trash2,
  ClipboardList,
  Send,
  Copy,
  Check,
  Calendar,
  AlertTriangle,
  Archive,
  Loader2,
  Radio,
  Lock,
} from "lucide-react";
import { useAppTheme } from "../../context/ThemeContext";
import { useLanguage } from "../../context/LanguageContext";
import { useProfile } from "../../context/ProfileContext";
import { formatLocalDateTime, getUserTimeZone } from "../../utils/calendarUtils";
import {
  useSessionCountdown,
  SessionCountdownBadge,
} from "../shared/SessionCountdownGate";
import AddToCalendarButton from "../shared/AddToCalendarButton";

export interface ClassroomItem {
  id: string;
  name: string;
  code: string;
  invite_slug?: string | null;
  student_count: number;
  created_at?: string;
  teacher_id?: string | null;
  price?: number;
  monthly_price?: number;
  currency?: string;
  billing_model?: string;
  schedule_type?: string;
  duration_minutes?: number;
  total_sessions?: number;
  completed_sessions?: number;
  attended_sessions?: number;
  missed_sessions?: number;
  expired_sessions?: number;
  active_sessions?: number;
  next_session_at?: string | null;
  next_session_status?: string | null;
  is_overdue?: boolean;
  is_fully_completed?: boolean;
  archive_status?: "completed" | "expired" | string | null;
  user_role?: "teacher" | "student" | string;
}

export interface ClassCardProps {
  classroom: ClassroomItem;
  currentUserId?: string;
  isActiveLesson?: boolean;
  onOpenPinModal: () => void;
  onOpenAssignments: () => void;
  onOpenBoard: () => void;
  onSendMaterial?: () => void;
  onDeleteClass?: () => void;
  onArchiveClass?: () => void;
  isArchiving?: boolean;
}

function formatShortLocalTime(utcIso?: string | null, profileCountry?: string | null): string {
  if (!utcIso) return "";
  try {
    const d = new Date(utcIso);
    if (isNaN(d.getTime())) return "";
    const tz = getUserTimeZone(profileCountry);
    return new Intl.DateTimeFormat("tr-TR", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: tz,
    }).format(d);
  } catch {
    return "";
  }
}

function getPriceBadgeLabel(
  cls: ClassroomItem,
  t: (k: string, d?: string) => string
): { text: string; isPaid: boolean } {
  const price = Number(cls.price || 0);
  const monthly = Number(cls.monthly_price || 0);
  const rawCurrency = String(cls.currency || "TRY").trim().toUpperCase();
  const unit = rawCurrency === "TRY" ? "TL" : rawCurrency;
  const billingModel = String(cls.billing_model || "").trim().toLowerCase();
  const monthlyUnit = t("cls_card_monthly_unit", "Aylık");

  if (price <= 0 && monthly <= 0) {
    return { text: t("cls_card_free", "Ücretsiz"), isPaid: false };
  }
  if (price > 0 && monthly > 0) {
    return { text: `💰 ${price} ${unit} • ${monthly} ${unit} / ${monthlyUnit}`, isPaid: true };
  }
  if (monthly > 0) {
    return { text: `💰 ${monthly} ${unit} / ${monthlyUnit}`, isPaid: true };
  }
  if (billingModel === "monthly") {
    return { text: `💰 ${price} ${unit} / ${monthlyUnit}`, isPaid: true };
  }
  return { text: `💰 ${price} ${unit}`, isPaid: true };
}

export default function ClassCard({
  classroom,
  currentUserId,
  isActiveLesson = false,
  onOpenPinModal,
  onOpenAssignments,
  onOpenBoard,
  onSendMaterial,
  onDeleteClass,
  onArchiveClass,
  isArchiving = false,
}: ClassCardProps) {
  const { isDark } = useAppTheme();
  const { t } = useLanguage();
  const { userProfile } = useProfile();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    if (isMenuOpen) {
      document.addEventListener("mousedown", handleOutsideClick);
    }
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, [isMenuOpen]);

  const isTeacher =
    classroom.user_role === "teacher" ||
    (classroom.user_role !== "student" &&
      Boolean(currentUserId) &&
      classroom.teacher_id === currentUserId);

  const pricing = getPriceBadgeLabel(classroom, t);
  const totalSessions = Number(classroom.total_sessions || 0);
  const attendedSessions = Number(
    classroom.attended_sessions ?? classroom.completed_sessions ?? 0
  );
  const missedSessions = Number(
    classroom.missed_sessions ?? classroom.expired_sessions ?? 0
  );
  const progressPct =
    totalSessions > 0
      ? Math.min(100, Math.round((attendedSessions / totalSessions) * 100))
      : 0;
  const inviteSlug = classroom.invite_slug || classroom.code;

  const isLiveNow =
    isActiveLesson ||
    String(classroom.next_session_status || "").trim().toLowerCase() === "live";
  const nextDateObj = classroom.next_session_at
    ? new Date(classroom.next_session_at)
    : null;
  const isPastNextSession = Boolean(
    nextDateObj &&
      !isNaN(nextDateObj.getTime()) &&
      nextDateObj.getTime() + Number(classroom.duration_minutes || 60) * 60 * 1000 < Date.now()
  );
  const isOverdueNow = !isLiveNow && Boolean(classroom.is_overdue || isPastNextSession);

  const countdown = useSessionCountdown({
    scheduledAt: isOverdueNow ? null : classroom.next_session_at,
    durationMinutes: classroom.duration_minutes || 60,
    isHost: isTeacher,
    isLive: isLiveNow,
  });

  const handleCopyInviteLink = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!inviteSlug || typeof window === "undefined") return;
    const baseOrigin = (
      window.location.origin ||
      process.env.NEXT_PUBLIC_APP_URL ||
      "https://vocaship.vercel.app"
    ).replace(/\/+$/, "");
    const url = `${baseOrigin}/join/${encodeURIComponent(inviteSlug)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2000);
    } catch {
      setCopiedInvite(false);
    }
  };

  return (
    <div
      className={`p-5 rounded-3xl transition-all duration-200 flex flex-col justify-between min-h-[220px] relative group space-y-4 ${
        isDark
          ? isActiveLesson
            ? "bg-gradient-to-b from-emerald-950/30 to-slate-900/90 border-2 border-emerald-500/70 ring-2 ring-emerald-500/20 shadow-xl hover:shadow-2xl"
            : "bg-slate-900/90 border border-slate-800/90 hover:border-slate-700 shadow-xl hover:shadow-2xl"
          : isActiveLesson
          ? "bg-gradient-to-b from-emerald-50 to-[#f8fafc] border-2 border-emerald-500 ring-2 ring-emerald-400/20 shadow-sm hover:shadow-md"
          : "bg-[#f8fafc] border border-slate-300 hover:border-indigo-400 shadow-sm hover:shadow-md"
      }`}
    >
      {/* 1. Üst Rozetler (Rol + Ücret + Canlı) ve ••• Menüsü */}
      <div className="space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                isTeacher
                  ? isDark
                    ? "bg-sky-500/15 border-sky-500/30 text-sky-300"
                    : "bg-sky-100 border-sky-300 text-sky-800"
                  : isDark
                  ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                  : "bg-emerald-100 border-emerald-300 text-emerald-800"
              }`}
            >
              {isTeacher
                ? t("cls_role_teaching", "🔵 Verdiğim Sınıf")
                : t("cls_role_attending", "🟢 Aldığım Sınıf")}
            </span>

            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                pricing.isPaid
                  ? isDark
                    ? "bg-amber-500/15 border-amber-500/30 text-amber-300"
                    : "bg-amber-100 border-amber-300 text-amber-800"
                  : isDark
                  ? "bg-slate-800 border-slate-700 text-slate-300"
                  : "bg-slate-200 border-slate-300 text-slate-700"
              }`}
            >
              {pricing.text}
            </span>

            {isActiveLesson && (
              <span
                className={`flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold shrink-0 ${
                  isDark
                    ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
                    : "bg-emerald-100 border-emerald-300 text-emerald-800"
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                <span>{t("cls_card_live", "Canlı Ders")}</span>
              </span>
            )}
          </div>

          {/* Sağ Üst ••• Menüsü */}
          <div
            ref={menuRef}
            className="relative shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setIsMenuOpen(!isMenuOpen)}
              className="p-1.5 rounded-xl hover:bg-slate-800 text-slate-400 hover:text-white transition cursor-pointer"
              title={t("cls_card_options", "Sınıf Seçenekleri")}
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {isMenuOpen && (
              <div className="absolute right-0 top-8 z-30 w-56 rounded-2xl bg-slate-900 border border-slate-700/80 p-1.5 shadow-2xl backdrop-blur-xl space-y-1 animate-in fade-in duration-150">
                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    onOpenPinModal();
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-slate-200 hover:bg-slate-800 hover:text-white flex items-center gap-2 transition cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5 text-indigo-400" />
                  <span>{t("cls_card_pin_invite", "Katılım Kodu / Davetiye")}</span>
                </button>

                {onSendMaterial && isTeacher && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsMenuOpen(false);
                      onSendMaterial();
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-indigo-300 hover:bg-indigo-950/40 hover:text-indigo-200 flex items-center gap-2 transition cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5 text-indigo-400" />
                    <span>{t("cls_card_send_mat", "Materyal & Not Gönder")}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    onOpenAssignments();
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-slate-200 hover:bg-slate-800 hover:text-white flex items-center gap-2 transition cursor-pointer"
                >
                  <ClipboardList className="w-3.5 h-3.5 text-amber-400" />
                  <span>{t("cls_card_assignments", "Ödevler")}</span>
                </button>

                {onArchiveClass && isTeacher && (
                  <button
                    type="button"
                    disabled={isArchiving}
                    onClick={() => {
                      setIsMenuOpen(false);
                      onArchiveClass();
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-amber-300 hover:bg-amber-950/40 hover:text-amber-200 flex items-center gap-2 transition cursor-pointer disabled:opacity-50"
                  >
                    {isArchiving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Archive className="w-3.5 h-3.5 text-amber-400" />
                    )}
                    <span>{t("cls_card_archive_menu", "📦 Sınıfı Arşive Al")}</span>
                  </button>
                )}

                {onDeleteClass && isTeacher && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsMenuOpen(false);
                      onDeleteClass();
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-rose-400 hover:bg-rose-950/40 hover:text-rose-300 flex items-center gap-2 transition cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t("cls_card_delete", "Sınıfı Sil")}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 2. Sınıf Adı, Katılımcı & Davet Linki Kopyala */}
        <div className="space-y-1.5">
          <h3
            className={`text-base sm:text-lg font-extrabold transition truncate ${
              isDark
                ? "text-white group-hover:text-indigo-300"
                : "text-slate-900 group-hover:text-indigo-700"
            }`}
          >
            {classroom.name}
          </h3>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className={`flex items-center gap-1.5 text-xs font-medium ${
                isDark ? "text-slate-400" : "text-slate-600"
              }`}
            >
              <Users className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span>
                {classroom.student_count || 0} {t("cls_students_unit", "Öğrenci")}
              </span>
            </div>

            {inviteSlug && (
              <button
                type="button"
                onClick={handleCopyInviteLink}
                title={`/join/${inviteSlug}`}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                  copiedInvite
                    ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
                    : isDark
                    ? "bg-slate-950/80 border-slate-800 text-slate-300 hover:border-indigo-500/50 hover:text-white"
                    : "bg-white border-slate-300 text-slate-700 hover:border-indigo-400"
                }`}
              >
                {copiedInvite ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400" />
                    <span>{t("cls_card_copied", "Kopyalandı")}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3 text-indigo-400" />
                    <span>{t("cls_card_copy_invite", "Davet Linki Kopyala")}</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 3. Oturum İlerleme Çubuğu & Yaklaşan Ders Saati */}
      <div className="space-y-2.5 pt-1">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span className={isDark ? "text-slate-300" : "text-slate-700"}>
                {totalSessions > 0
                  ? attendedSessions > 0
                    ? `${attendedSessions} / ${totalSessions} ${t("cls_progress_done", "Ders Tamamlandı")}`
                    : missedSessions > 0
                    ? `${attendedSessions} / ${totalSessions} • ${t("cls_progress_none_yet", "Henüz katılım yok")}`
                    : `${attendedSessions} / ${totalSessions} ${t("cls_progress_done", "Ders Tamamlandı")}`
                  : t("cls_card_flex_cal", "Esnek Takvim")}
              </span>
              {missedSessions > 0 && (
                <span
                  className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold border ${
                    isDark
                      ? "bg-amber-500/15 border-amber-500/35 text-amber-300"
                      : "bg-amber-50 border-amber-300 text-amber-800"
                  }`}
                >
                  ({missedSessions} {t("cls_progress_missed", "Süresi Geçti / Katılınmadı")})
                </span>
              )}
            </div>
            {totalSessions > 0 && (
              <span className="font-mono text-[10px] text-indigo-400 font-bold shrink-0">
                %{progressPct}
              </span>
            )}
          </div>
          {totalSessions > 0 && (
            <div
              className={`w-full h-2 rounded-full overflow-hidden ${
                isDark ? "bg-slate-800" : "bg-slate-200"
              }`}
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-sky-500 to-emerald-400 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          )}
        </div>

        {(() => {
          if (isLiveNow) {
            return (
              <div
                className={`flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1.5 rounded-xl border ${
                  isDark
                    ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                    : "bg-emerald-50 border-emerald-300 text-emerald-800"
                }`}
              >
                <Radio className="w-3.5 h-3.5 text-rose-400 animate-pulse shrink-0" />
                <span className="truncate">
                  {t("cls_card_live_active_now", "🔴 Şu An Canlı Ders Aktif")}
                </span>
              </div>
            );
          }

          if (isOverdueNow) {
            const localTimeStr = formatShortLocalTime(
              classroom.next_session_at,
              userProfile?.country_code
            );
            return (
              <div
                className={`flex items-center justify-between gap-2 text-[11px] font-bold px-2.5 py-1.5 rounded-xl border ${
                  isDark
                    ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
                    : "bg-amber-50 border-amber-300 text-amber-800"
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="truncate">
                    {localTimeStr
                      ? `${t("cls_card_overdue", "⚠️ Süresi Geçti")} (${localTimeStr})`
                      : t("cls_card_overdue", "⚠️ Süresi Geçti")}
                  </span>
                </div>

                {onArchiveClass && isTeacher && (
                  <button
                    type="button"
                    disabled={isArchiving}
                    onClick={(e) => {
                      e.stopPropagation();
                      onArchiveClass();
                    }}
                    className={`shrink-0 px-2 py-1 rounded-lg text-[10px] font-extrabold border inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-50 ${
                      isDark
                        ? "bg-slate-900/90 hover:bg-slate-800 border-amber-400/40 text-amber-200"
                        : "bg-white hover:bg-amber-100 border-amber-400 text-amber-900"
                    }`}
                  >
                    {isArchiving ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Archive className="w-3 h-3" />
                    )}
                    <span>{t("cls_card_archive_btn", "Arşive Al")}</span>
                  </button>
                )}
              </div>
            );
          }

          return (
            <div className="space-y-1.5">
              <div
                className={`flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1.5 rounded-xl border ${
                  isDark
                    ? "bg-slate-950/70 border-slate-800/80 text-slate-300"
                    : "bg-white border-slate-200 text-slate-700"
                }`}
              >
                <Calendar className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <span className="truncate">
                  {classroom.next_session_at
                    ? `📅 ${t("cls_card_next_lesson", "Sonraki Ders:")} ${formatLocalDateTime(classroom.next_session_at)}`
                    : t("cls_card_waiting_sched", "Planlı oturum bekleniyor")}
                </span>
              </div>
              {countdown.countdownText && (
                <SessionCountdownBadge countdown={countdown} compact />
              )}
            </div>
          );
        })()}
      </div>

      {/* 4. Kartın Ana Butonları: [ Sınıfa Gir ] & [ 📅 Takvime Ekle ] */}
      <div className="space-y-2">
        <button
          type="button"
          disabled={countdown.isLocked}
          onClick={() => {
            if (!countdown.isLocked) onOpenBoard();
          }}
          className={`w-full py-2.5 px-4 rounded-2xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition ${
            countdown.isLocked
              ? isDark
                ? "bg-slate-800/80 border border-slate-700/80 text-slate-400 cursor-not-allowed opacity-80"
                : "bg-slate-200 border border-slate-300 text-slate-500 cursor-not-allowed opacity-85"
              : isActiveLesson
              ? "bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black shadow-lg shadow-emerald-500/30 ring-2 ring-emerald-400/50 active:scale-95 cursor-pointer"
              : "bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white shadow-lg shadow-indigo-600/25 active:scale-95 cursor-pointer"
          }`}
        >
          {countdown.isLocked ? (
            <>
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{countdown.lockLabel}</span>
            </>
          ) : (
            <>
              <DoorOpen className="w-4 h-4 shrink-0" />
              <span>
                {isActiveLesson
                  ? t("cls_card_enter_live", "Sınıfa Gir (Canlı)")
                  : t("cls_card_enter_class", "Sınıfa Gir")}
              </span>
            </>
          )}
        </button>

        {!isOverdueNow && classroom.next_session_at && (
          <AddToCalendarButton
            title={classroom.name}
            scheduledAtUtc={classroom.next_session_at}
            durationMinutes={classroom.duration_minutes || 60}
            joinUrl={
              typeof window !== "undefined" && inviteSlug
                ? `${window.location.origin}/join/${encodeURIComponent(inviteSlug)}`
                : undefined
            }
            roleLabel={
              isTeacher
                ? t("cal_badge_teaching", "Verdiğim Ders")
                : t("cal_badge_attending", "Aldığım Ders")
            }
            compact
            fullWidth
            align="right"
          />
        )}
      </div>
    </div>
  );
}
