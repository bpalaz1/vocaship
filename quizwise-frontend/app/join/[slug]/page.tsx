"use client";

import React, { useState, useEffect, Suspense } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  Calendar,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  User,
  ArrowRight,
  Lock,
  Loader2,
  ArrowLeft,
  Globe,
  Users,
  Flag,
  ClipboardList,
  Target,
  CreditCard,
} from "lucide-react";
import confetti from "canvas-confetti";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { API_BASE } from "../../config";
import ClassCheckoutModal from "../../components/classroom/ClassCheckoutModal";
import WalletTopUpModal, {
  dispatchWalletUpdated,
  formatWalletAmount,
  WALLET_UPDATED_EVENT,
  WalletState,
} from "../../components/payments/WalletTopUpModal";
import { VocaShipLogo } from "../../components/brand/VocaShipLogo";

function InviteJoinPageContent() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const slug = (params?.slug as string) || "";
  const autoOpenPay = searchParams.get("pay") === "1";
  const { user, openAuthModal } = useAuth();
  const { t, currentLang } = useLanguage();

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Sınıf Verileri
  const [classData, setClassData] = useState<any | null>(null);
  const [upcomingSessions, setUpcomingSessions] = useState<any[]>([]);
  const [teacher, setTeacher] = useState<{ id: string; name: string } | null>(null);

  // Çift Seçenekli Katılım & Ödeme Durumları
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [selectedPaymentChoice, setSelectedPaymentChoice] = useState<"free" | "per_session" | "monthly">("free");
  const [isJoining, setIsJoining] = useState<boolean>(false);
  const [joinResult, setJoinResult] = useState<any | null>(null);
  const [showPaymentCard, setShowPaymentCard] = useState<boolean>(false);
  const [paymentSuccess, setPaymentSuccess] = useState<boolean>(false);
  const [pendingAutoJoin, setPendingAutoJoin] = useState<boolean>(false);
  const [alreadyHasAccess, setAlreadyHasAccess] = useState<boolean>(false);
  const [verifiedRoleOnPage, setVerifiedRoleOnPage] = useState<"teacher" | "student" | null>(null);
  const [hasAutoOpenedPay, setHasAutoOpenedPay] = useState<boolean>(false);
  const [reportStatus, setReportStatus] = useState<"idle" | "sending" | "sent">("idle");

  // Ön Ödemeli Cüzdan Durumları
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [walletCurrency, setWalletCurrency] = useState<string>("TRY");
  const [walletLoaded, setWalletLoaded] = useState<boolean>(false);
  const [isWalletBooking, setIsWalletBooking] = useState<boolean>(false);
  const [isWalletModalOpen, setIsWalletModalOpen] = useState<boolean>(false);
  const [walletError, setWalletError] = useState<string | null>(null);

  // Kullanıcının Yerel Saat Dilimi
  const userTimezone =
    typeof Intl !== "undefined"
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : "UTC";

  // Tarih ve saat formatlayıcı
  const formatSessionDate = (utcIso: string) => {
    const locMap: Record<string, string> = { tr: "tr-TR", en: "en-US", de: "de-DE", es: "es-ES", fr: "fr-FR", it: "it-IT", ru: "ru-RU" };
    const loc = locMap[currentLang] || "en-US";
    try {
      const d = new Date(utcIso);
      const datePart = d.toLocaleDateString(loc, {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      });
      const timePart = d.toLocaleTimeString(loc, {
        hour: "2-digit",
        minute: "2-digit",
      });
      return { datePart, timePart };
    } catch {
      return { datePart: utcIso, timePart: "" };
    }
  };

  // Davet verilerini API'den çek
  useEffect(() => {
    if (!slug) return;

    let isMounted = true;
    setIsLoading(true);
    setErrorMessage(null);

    const fetchInviteData = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/v1/classroom/invite/${encodeURIComponent(slug)}`);
        if (res.ok) {
          const data = await res.json();
          if (isMounted) {
            const cls = data.class || data;
            const sessions = data.active_sessions || data.upcoming_sessions || data.sessions || [];
            setClassData(cls);
            setUpcomingSessions(sessions);
            setSelectedSessionId(sessions[0]?.id || null);
            setTeacher(data.teacher || { id: "", name: data.teacher_name || t("join_instructor_default", "Eğitmen") });

            const p = Number(cls?.price || data?.price || 0);
            const mp = Number(cls?.monthly_price || data?.monthly_price || 0);
            const bm = String(cls?.billing_model || data?.billing_model || (p > 0 && mp > 0 ? "both" : mp > 0 ? "monthly" : p > 0 ? "per_session" : "free")).toLowerCase();
            if (bm === "free" || (p <= 0 && mp <= 0)) {
              setSelectedPaymentChoice("free");
            } else if (bm === "monthly") {
              setSelectedPaymentChoice("monthly");
            } else {
              setSelectedPaymentChoice("per_session");
            }
            setIsLoading(false);
          }
        } else {
          if (isMounted) {
            setErrorMessage(t("join_slug_not_found", "Bu davet bağlantısına ait aktif bir sınıf veya oturum bulunamadı."));
            setIsLoading(false);
          }
        }
      } catch {
        if (isMounted) {
          setErrorMessage(t("join_slug_server_err", "Sınıf verileri yüklenirken sunucu hatası oluştu."));
          setIsLoading(false);
        }
      }
    };

    fetchInviteData();
    return () => {
      isMounted = false;
    };
  }, [slug]);

  const perSessionPrice = Number(classData?.price || 0);
  const monthlyPackagePrice = Number(classData?.monthly_price || 0);
  const resolvedBillingModel = String(
    classData?.billing_model ||
      (perSessionPrice > 0 && monthlyPackagePrice > 0
        ? "both"
        : monthlyPackagePrice > 0 || classData?.billing_type === "monthly"
        ? "monthly"
        : perSessionPrice > 0
        ? "per_session"
        : "free")
  ).toLowerCase();
  const isFreeClass = resolvedBillingModel === "free" || (perSessionPrice <= 0 && monthlyPackagePrice <= 0);
  const activeNetPrice =
    selectedPaymentChoice === "monthly" && monthlyPackagePrice > 0
      ? monthlyPackagePrice
      : perSessionPrice > 0
      ? perSessionPrice
      : monthlyPackagePrice;
  const classCurrency = String(classData?.currency || "TRY").toUpperCase();
  const hasEnoughWalletBalance = Boolean(user && walletBalance >= activeNetPrice && activeNetPrice > 0);
  const missingWalletAmount = Math.max(0, Math.round((activeNetPrice - walletBalance) * 100) / 100);

  // Kullanıcının cüzdan bakiyesini çek ve güncellemeleri dinle
  useEffect(() => {
    if (!user?.id) {
      setWalletBalance(0);
      setWalletLoaded(false);
      return;
    }
    let cancelled = false;
    const loadWallet = async () => {
      try {
        const cleanBase = API_BASE.replace(/\/+$/, "");
        const res = await fetch(
          `${cleanBase}/api/v1/wallet/me?user_id=${encodeURIComponent(user.id)}&currency=${encodeURIComponent(classCurrency)}`,
          { cache: "no-store" }
        );
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (!cancelled && data?.wallet) {
          setWalletBalance(Number(data.wallet.available_balance || 0));
          setWalletCurrency(String(data.wallet.currency || classCurrency));
          setWalletLoaded(true);
        }
      } catch {}
    };
    void loadWallet();

    const onWalletUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<WalletState>).detail;
      if (detail && typeof detail.available_balance === "number") {
        setWalletBalance(Number(detail.available_balance));
        if (detail.currency) setWalletCurrency(String(detail.currency));
        setWalletLoaded(true);
      }
    };
    window.addEventListener(WALLET_UPDATED_EVENT, onWalletUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener(WALLET_UPDATED_EVENT, onWalletUpdated);
    };
  }, [user?.id, classCurrency]);

  const handleBookWithWallet = async () => {
    if (!user) {
      setPendingAutoJoin(true);
      openAuthModal("register");
      return;
    }
    if (!classData?.id || isWalletBooking) return;
    setWalletError(null);
    setIsWalletBooking(true);
    try {
      const cleanBase = API_BASE.replace(/\/+$/, "");
      const res = await fetch(`${cleanBase}/api/v1/wallet/book-with-balance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: user.id,
          target_type: "classroom",
          target_id: classData.id,
          amount: activeNetPrice,
          currency: classCurrency,
          session_id:
            selectedPaymentChoice === "per_session"
              ? selectedSessionId || upcomingSessions[0]?.id || null
              : null,
          payment_choice: selectedPaymentChoice === "monthly" ? "monthly" : "per_session",
        }),
      });
      if (res.status === 402) {
        setIsWalletModalOpen(true);
        return;
      }
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setWalletError(err.detail || t("join_err_wallet", "Cüzdan ödemesi tamamlanamadı."));
        return;
      }
      const data = await res.json();
      if (data?.wallet) {
        setWalletBalance(Number(data.wallet.available_balance || 0));
        dispatchWalletUpdated(data.wallet);
      }
      handleClassPaymentSuccess(data);
    } catch {
      setWalletError(t("err_server_conn", "Sunucuya bağlanılamadı. Lütfen internet bağlantınızı kontrol edin."));
    } finally {
      setIsWalletBooking(false);
    }
  };

  // Öğrencinin bu derste zaten onaylı ödemesi ('paid' / 'subscription_active') veya eğitmen yetkisi var mı kontrol et
  useEffect(() => {
    if (!classData?.id || !user?.id) {
      setAlreadyHasAccess(false);
      setVerifiedRoleOnPage(null);
      return;
    }
    let cancelled = false;
    const verifyExistingAccess = async () => {
      try {
        const res = await fetch(
          `${API_BASE}/api/v1/classroom/classes/${encodeURIComponent(
            classData.id
          )}/verify-access?user_id=${encodeURIComponent(user.id)}`,
          { cache: "no-store" }
        );
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled) return;
        if (data?.allowed === true) {
          setAlreadyHasAccess(true);
          setVerifiedRoleOnPage(data?.role === "teacher" ? "teacher" : "student");
        } else {
          setAlreadyHasAccess(false);
          setVerifiedRoleOnPage(null);
          if (autoOpenPay && !isFreeClass && !hasAutoOpenedPay) {
            setHasAutoOpenedPay(true);
            setShowPaymentCard(true);
          }
        }
      } catch {}
    };
    void verifyExistingAccess();
    return () => {
      cancelled = true;
    };
  }, [classData?.id, user?.id, autoOpenPay, isFreeClass, hasAutoOpenedPay]);

  const enterClassOrBoard = () => {
    if (!classData?.id) return;
    const liveSess = upcomingSessions.find(
      (s) => String(s?.status || "").toLowerCase() === "live"
    );
    if (liveSess) {
      const roleVal = verifiedRoleOnPage === "teacher" ? "teacher" : "student";
      router.push(
        `/classroom/board?classId=${encodeURIComponent(classData.id)}&sessionId=${encodeURIComponent(
          liveSess.id || ""
        )}&live=1&role=${roleVal}&className=${encodeURIComponent(classData.name || "")}`
      );
      return;
    }
    router.push(
      `/classroom/${encodeURIComponent(classData.id)}${
        verifiedRoleOnPage === "teacher" ? "?role=teacher" : ""
      }`
    );
  };

  // Ücretsiz Kayıt veya Ücretli Ödeme Kapısı Açılışı
  const handleJoinOrRegister = async () => {
    if (!user) {
      setPendingAutoJoin(true);
      openAuthModal("register");
      return;
    }

    if (alreadyHasAccess) {
      enterClassOrBoard();
      return;
    }

    if (!isFreeClass) {
      setShowPaymentCard(true);
      return;
    }

    setIsJoining(true);
    try {
      const res = await fetch(`${API_BASE}/api/v1/classroom/invite/${encodeURIComponent(slug)}/enroll`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: user.id,
          payment_choice: "free",
          session_id: selectedSessionId || upcomingSessions[0]?.id || null,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        setJoinResult(data);

        if (data.enrolled || data.access_granted) {
          if (typeof window !== "undefined") {
            try {
              if (user?.id) {
                window.sessionStorage.removeItem(`vocaship_timeline_cache_v1_${user.id}`);
                localStorage.removeItem(`vocaship_cache_${user.id}_classes`);
                localStorage.removeItem(`vocaship_cache_${user.id}_timeline`);
              }
            } catch {}
            window.dispatchEvent(new Event("vocaship-schedule-updated"));
          }
          confetti({ particleCount: 70, spread: 80, origin: { y: 0.6 } });
          setPaymentSuccess(true);
          setTimeout(() => {
            router.push(`/classroom?tab=calendar`);
          }, 1600);
        } else if (data.requires_payment && !isFreeClass) {
          setShowPaymentCard(true);
        }
      } else {
        const err = await res.json().catch(() => ({}));
        alert(err.detail || t("join_slug_join_err", "Derse katılırken bir hata oluştu."));
      }
    } catch {
      alert(t("err_server_conn", "Sunucuya bağlanılamadı. Lütfen internet bağlantınızı kontrol edin."));
    } finally {
      setIsJoining(false);
    }
  };

  // 10 Saniyelik Hızlı Kayıt Köprüsü: Ziyaretçi kayıt olduğu anda kaldığı yerden bilet/katılım adımına devam etsin
  useEffect(() => {
    if (user && pendingAutoJoin && classData && !isJoining && !paymentSuccess) {
      setPendingAutoJoin(false);
      void handleJoinOrRegister();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, pendingAutoJoin, classData]);

  // Dersi Bildir
  const handleReportClass = async () => {
    if (!classData?.id || reportStatus !== "idle") return;
    setReportStatus("sending");
    try {
      await fetch(`${API_BASE}/api/v1/classroom/classes/${encodeURIComponent(classData.id)}/report`, {
        method: "POST",
      });
      setReportStatus("sent");
    } catch {
      setReportStatus("idle");
    }
  };

  // Faz 5 Pazaryeri Split Payment & Sandbox Checkout başarı callback'i
  const handleClassPaymentSuccess = (confirmData: any) => {
    setJoinResult(confirmData);
    setShowPaymentCard(false);
    setAlreadyHasAccess(true);
    setPaymentSuccess(true);
    if (typeof window !== "undefined") {
      try {
        if (user?.id) {
          window.sessionStorage.removeItem(`vocaship_timeline_cache_v1_${user.id}`);
          localStorage.removeItem(`vocaship_cache_${user.id}_classes`);
          localStorage.removeItem(`vocaship_cache_${user.id}_timeline`);
        }
      } catch {}
      window.dispatchEvent(new Event("vocaship-schedule-updated"));
    }
    confetti({ particleCount: 90, spread: 90, origin: { y: 0.6 } });
    setTimeout(() => {
      if (classData?.id) {
        const liveSess = upcomingSessions.find(
          (s) => String(s?.status || "").toLowerCase() === "live"
        );
        if (liveSess) {
          router.push(
            `/classroom/board?classId=${encodeURIComponent(classData.id)}&sessionId=${encodeURIComponent(
              liveSess.id || ""
            )}&live=1&role=student&className=${encodeURIComponent(classData.name || "")}`
          );
          return;
        }
        router.push(`/classroom/${encodeURIComponent(classData.id)}`);
        return;
      }
      router.push(`/classroom?tab=calendar`);
    }, 1500);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-between selection:bg-indigo-500 selection:text-white relative overflow-hidden font-sans">
      {/* Arka Plan Dekoratif Parıltıları */}
      <div className="absolute -top-32 -left-32 w-96 h-96 rounded-full bg-indigo-600/15 blur-3xl pointer-events-none" />
      <div className="absolute -bottom-32 -right-32 w-96 h-96 rounded-full bg-violet-600/15 blur-3xl pointer-events-none" />

      {/* Üst Bar */}
      <header className="h-16 px-6 border-b border-slate-800/80 bg-slate-900/60 backdrop-blur-md flex items-center justify-between z-10">
        <Link href="/" className="hover:opacity-90 transition">
          <VocaShipLogo variant="horizontal" className="[&>span]:text-white [&>span]:text-base" />
        </Link>

        <div className="flex items-center gap-3">
          {user ? (
            <span className="text-xs text-slate-300 font-semibold flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-800/80 border border-slate-700/80">
              <User className="w-3.5 h-3.5 text-indigo-400" />
              <span>{user.fullName || user.username}</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => openAuthModal("login")}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition shadow-md shadow-indigo-600/30 cursor-pointer"
            >
              {t("auth_login_btn", "Giriş Yap")}
            </button>
          )}
        </div>
      </header>

      {/* Ana Gövde */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6 z-10">
        {isLoading ? (
          <div className="p-8 rounded-3xl bg-slate-900/80 border border-slate-800 text-center space-y-3">
            <Loader2 className="w-8 h-8 animate-spin text-indigo-400 mx-auto" />
            <p className="text-xs text-slate-400 font-mono">{t("join_slug_verifying", "Ders ve davet bilgileri doğrulanıyor...")}</p>
          </div>
        ) : errorMessage ? (
          <div className="max-w-md w-full p-8 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-2xl text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center mx-auto text-2xl shadow-inner">
              <AlertCircle className="w-7 h-7" />
            </div>
            <h2 className="text-lg font-black text-white">{t("join_slug_invalid", "Geçersiz veya Süresi Dolmuş Davet")}</h2>
            <p className="text-xs text-slate-400 leading-relaxed">{errorMessage}</p>
            <Link
              href="/classroom"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-750 text-white text-xs font-bold transition"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{t("join_back_my_classes", "Sınıflarıma Dön")}</span>
            </Link>
          </div>
        ) : paymentSuccess ? (
          <div className="max-w-md w-full p-8 rounded-3xl bg-slate-900/90 border border-emerald-500/40 shadow-2xl text-center space-y-4 animate-in zoom-in-95">
            <div className="w-16 h-16 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center mx-auto text-3xl shadow-lg shadow-emerald-500/20">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h2 className="text-xl font-black text-white">
              {!isFreeClass
                ? t("join_paid_confirmed", "Ödemeniz Onaylandı! 🎉")
                : t("join_added_cal", "Ders aktif takviminize eklendi! 🎉")}
            </h2>
            <p className="text-xs text-slate-300">
              {t("join_slug_enrolled_d", "Canlı sınıfa ve akıllı tahtaya yönlendiriliyorsunuz.")}
            </p>
            <button
              type="button"
              onClick={enterClassOrBoard}
              className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black transition cursor-pointer inline-flex items-center justify-center gap-2"
            >
              <span>{t("join_enter_now", "🚀 Derse / Tahtaya Hemen Gir")}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        ) : (
          /* ========================================================================= */
          /* DERS TANITIM & ÇİFT SEÇENEKLİ KAYIT SAYFASI (2 KOLONLU DÜZEN)             */
          /* ========================================================================= */
          <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-[1fr_400px] gap-6 items-start">
            {/* SOL KOLON: DERS TANITIMI */}
            <div className="p-6 sm:p-8 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-2xl space-y-6">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 text-xs font-bold">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                    <span>{t("join_slug_invite_badge", "Canlı Ders Programı")}</span>
                  </span>
                  {classData.category && (
                    <span className="px-2.5 py-1 rounded-full bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold uppercase">
                      {classData.category}
                    </span>
                  )}
                </div>

                <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                  {classData.name}
                </h1>

                <p className="text-xs sm:text-sm text-slate-300 flex items-center gap-2">
                  <span>👨‍🏫 {t("join_slug_teacher_lbl", "Eğitmen:")}</span>
                  <span className="font-bold text-white">{teacher?.name || t("join_slug_teacher_def", "VocaShip Eğitmeni")}</span>
                </p>
              </div>

              {/* 📋 Bu Derste Neler Yapacağız? */}
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-2">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <ClipboardList className="w-4 h-4 text-indigo-400" />
                  <span>{t("join_what_we_do", "📋 Bu Derste Neler Yapacağız?")}</span>
                </h2>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed whitespace-pre-line">
                  {classData.description ||
                    t(
                      "join_desc_fallback",
                      "Etkileşimli canlı tahta üzerinde pratik alıştırmalar, gerçek zamanlı soru-cevap ve kişiselleştirilmiş kelime/konu pekiştirmesi yapılacaktır."
                    )}
                </p>
              </div>

              {/* 🎯 Kimler Katılmalı? */}
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-2">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Target className="w-4 h-4 text-emerald-400" />
                  <span>{t("join_who_should", "🎯 Kimler Katılmalı?")}</span>
                </h2>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  {classData.target_audience ||
                    t(
                      "join_aud_fallback",
                      "Konuyu temelden pekiştirmek veya pratik yaparak akıcılık kazanmak isteyen tüm katılımcılar."
                    )}
                </p>
              </div>

              {/* ⚠️ Dersi Bildir */}
              <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between">
                <span className="text-[11px] text-slate-500">
                  {t("join_report_q", "Topluluk kurallarına aykırı bir içerik mi gördünüz?")}
                </span>
                <button
                  type="button"
                  onClick={handleReportClass}
                  disabled={reportStatus !== "idle"}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-950 hover:bg-rose-950/40 border border-slate-800 hover:border-rose-500/40 text-slate-400 hover:text-rose-300 text-xs font-semibold transition cursor-pointer disabled:opacity-60"
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>
                    {reportStatus === "sent"
                      ? t("join_report_sent", "Bildiriminiz Alındı ✓")
                      : reportStatus === "sending"
                      ? t("join_sending", "Gönderiliyor...")
                      : t("join_report_btn", "⚠️ Dersi Bildir")}
                  </span>
                </button>
              </div>
            </div>

            {/* SAĞ KOLON: DOĞRUDAN ÖDEME SAYFASI & KATILIM KARTI */}
            <div className="p-6 rounded-3xl bg-slate-900/95 border border-indigo-500/30 shadow-2xl space-y-5 lg:sticky lg:top-6">
              {!isFreeClass && !alreadyHasAccess && (
                <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-400/40 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-black uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5" />
                      <span>{t("join_paid_page_hdr", "Ücretli Ders Ödeme Sayfası")}</span>
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black font-mono">
                      {activeNetPrice} {classData.currency || "TRY"}
                    </span>
                  </div>
                  <p className="text-[11px] text-amber-100/90 leading-snug">
                    <strong>{classData.name}</strong> ({teacher?.name || t("join_instructor_default", "Eğitmen")}) {t("join_paid_banner_desc", "dersine katılabilmek için aşağıdaki net ücreti onaylayıp ödemeyi tamamlayın.")}
                  </p>
                </div>
              )}

              {alreadyHasAccess && (
                <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 text-xs font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    {verifiedRoleOnPage === "teacher"
                      ? t("join_teacher_access", "Bu sınıfın eğitmenisiniz — doğrudan tahtaya geçebilirsiniz.")
                      : t("join_student_access", "Bu ders için ödemeniz/kaydınız onaylandı — hemen derse girebilirsiniz.")}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between pb-4 border-b border-slate-800">
                <div>
                  <span className="text-[10px] uppercase font-mono tracking-wider text-slate-400 block">
                    {t("join_slug_fee_lbl", "Katılım Ücreti")}
                  </span>
                  <span
                    className={`text-xl font-black font-mono ${
                      !isFreeClass ? "text-amber-400" : "text-emerald-400"
                    }`}
                  >
                    {isFreeClass
                      ? t("join_free_badge", "🟢 ÜCRETSİZ")
                      : selectedPaymentChoice === "monthly"
                      ? `${monthlyPackagePrice} ${classData.currency || "TRY"} / ${t("join_per_month", "Ay")}`
                      : `${perSessionPrice} ${classData.currency || "TRY"} / ${t("join_per_lesson", "Ders")}`}
                  </span>
                </div>

                <div className="text-right">
                  <span className="text-[10px] uppercase font-mono tracking-wider text-slate-400 block">
                    {t("join_participants_lbl", "Katılımcılar")}
                  </span>
                  <span className="text-xs font-bold text-slate-200 inline-flex items-center gap-1">
                    <Users className="w-3.5 h-3.5 text-indigo-400" />
                    <span>{classData.student_count ?? classData.attendee_count ?? 0} {t("join_people_unit", "Kişi")}</span>
                  </span>
                </div>
              </div>

              {/* Ücretli Derslerde Ödeme Seçeneği Kartları (Seçenek A / Seçenek B) */}
              {!isFreeClass && (
                <div className="space-y-2">
                  <span className="text-[11px] font-bold text-slate-300 block">
                    {t("join_choose_opt", "Ödeme Seçeneğinizi Belirleyin")}
                  </span>

                  {(resolvedBillingModel === "per_session" || resolvedBillingModel === "both") && (
                    <button
                      type="button"
                      onClick={() => setSelectedPaymentChoice("per_session")}
                      className={`w-full p-3.5 rounded-2xl border text-left transition cursor-pointer space-y-1 ${
                        selectedPaymentChoice === "per_session"
                          ? "bg-indigo-600/20 border-indigo-500 ring-2 ring-indigo-500/40 text-white"
                          : "bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold">
                          {t("join_opt_a_title", "Seçenek A — Ders Başına Öde")}
                        </span>
                        <span className="text-xs font-black font-mono text-amber-300">
                          {perSessionPrice} {classData.currency || "TRY"}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400">
                        {t("join_opt_a_desc", "Aktif oturumlardan istediğinizi seçip tek derslik bilet alın.")}
                      </p>
                    </button>
                  )}

                  {(resolvedBillingModel === "monthly" || resolvedBillingModel === "both") && (
                    <button
                      type="button"
                      onClick={() => setSelectedPaymentChoice("monthly")}
                      className={`w-full p-3.5 rounded-2xl border text-left transition cursor-pointer space-y-1 ${
                        selectedPaymentChoice === "monthly"
                          ? "bg-emerald-600/20 border-emerald-500 ring-2 ring-emerald-500/40 text-white"
                          : "bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold">
                          {t("join_opt_b_title", "Seçenek B — Aylık Tek Ödeme / Paket")}
                        </span>
                        <span className="text-xs font-black font-mono text-emerald-300">
                          {monthlyPackagePrice} {classData.currency || "TRY"}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400">
                        {t("join_opt_b_desc", "30 gün boyunca bu sınıftaki tüm aktif derslere tek ödemeyle erişim sağlayın.")}
                      </p>
                    </button>
                  )}
                </div>
              )}

              {/* Yerel Saat Dilimiyle Aktif Oturumlar (Seçilebilir) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-300 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-indigo-400" />
                    <span>
                      {selectedPaymentChoice === "per_session" && !isFreeClass
                        ? t("join_select_session", "Oturum Seçin (Yerel Saat)")
                        : t("join_slug_schedule", "Aktif Ders Takvimi")}
                    </span>
                  </span>
                  <span className="text-[10px] text-slate-400 flex items-center gap-1">
                    <Globe className="w-3 h-3 text-slate-500" />
                    <span>{userTimezone}</span>
                  </span>
                </div>

                {upcomingSessions.length > 0 ? (
                  <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                    {upcomingSessions.map((session, idx) => {
                      const formatted = formatSessionDate(session.session_date_utc);
                      const isSessSelected =
                        selectedPaymentChoice === "per_session" && selectedSessionId === session.id;
                      const isMonthlyAll = selectedPaymentChoice === "monthly" || isFreeClass;
                      return (
                        <button
                          key={session.id || idx}
                          type="button"
                          onClick={() => {
                            if (session.id) setSelectedSessionId(session.id);
                          }}
                          className={`w-full text-left p-3 rounded-xl border flex items-center justify-between text-xs transition cursor-pointer ${
                            isSessSelected
                              ? "bg-indigo-600/20 border-indigo-400 ring-1 ring-indigo-400/40"
                              : isMonthlyAll
                              ? "bg-slate-950/80 border-emerald-500/30"
                              : "bg-slate-950/80 border-slate-800/80 hover:border-slate-700"
                          }`}
                        >
                          <div className="space-y-0.5">
                            <span className="font-bold text-white block">{formatted.datePart}</span>
                            <span className="text-[11px] text-indigo-300 font-mono">
                              {formatted.timePart} ({session.duration_minutes || 60} {t("unit_min_short", "Dk")})
                            </span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              session.status === "live"
                                ? "bg-rose-500/20 text-rose-300 border-rose-500/40"
                                : isSessSelected
                                ? "bg-indigo-500 text-white border-indigo-400"
                                : "bg-indigo-500/15 text-indigo-300 border-indigo-500/30"
                            }`}
                          >
                            {session.status === "live"
                              ? t("join_live_pill", "🔴 CANLI")
                              : isSessSelected
                              ? t("join_selected_pill", "✓ Seçili")
                              : idx === 0
                              ? t("join_slug_first_sess", "İlk Oturum")
                              : `${idx + 1}. ${t("join_session_nth", "Oturum")}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800/60 text-xs text-slate-400 text-center">
                    {t("join_slug_flex_note", "📅 Esnek oturum takvimi uygulanacaktır.")}
                  </div>
                )}
              </div>

              {/* Cüzdan Bakiyesi Özeti & Tek Tıkla Katılım (Ücretli Sınıflar) */}
              {!isFreeClass && !alreadyHasAccess && user && (
                <div className="p-3.5 rounded-2xl bg-slate-950/85 border border-emerald-500/30 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300 font-semibold">
                      💳 {t("wallet_balance_short", "Cüzdan Bakiyen:")}
                    </span>
                    <span className="font-mono font-black text-emerald-300 tabular-nums">
                      {walletLoaded ? formatWalletAmount(walletBalance, walletCurrency) : "..."}
                    </span>
                  </div>
                  {walletLoaded && !hasEnoughWalletBalance && (
                    <div className="flex items-center justify-between text-[11px] text-amber-300 font-bold">
                      <span>{t("wallet_missing_lbl", "Eksik tutar:")}</span>
                      <span className="font-mono tabular-nums">
                        {formatWalletAmount(missingWalletAmount, classCurrency)}
                      </span>
                    </div>
                  )}
                  {walletError && (
                    <p className="text-[11px] font-bold text-rose-400">{walletError}</p>
                  )}
                </div>
              )}

              {/* Büyük Aksiyon Butonu */}
              {!isFreeClass && !alreadyHasAccess && user ? (
                <div className="space-y-2">
                  {hasEnoughWalletBalance ? (
                    <button
                      type="button"
                      onClick={() => void handleBookWithWallet()}
                      disabled={isWalletBooking}
                      className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-xs sm:text-sm shadow-xl shadow-emerald-500/25 transition flex items-center justify-center gap-2 cursor-pointer active:scale-95 disabled:opacity-50"
                    >
                      {isWalletBooking ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>{t("wallet_btn_loading", "Yükleniyor...")}</span>
                        </>
                      ) : (
                        <>
                          <CreditCard className="w-4 h-4" />
                          <span>
                            💳 {t("wallet_one_click_join", "Cüzdan Bakiyemle Tek Tıkla Katıl")} (
                            {formatWalletAmount(activeNetPrice, classCurrency)})
                          </span>
                        </>
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsWalletModalOpen(true)}
                      className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white font-black text-xs sm:text-sm shadow-xl shadow-indigo-600/30 transition flex items-center justify-center gap-2 cursor-pointer active:scale-95"
                    >
                      <span>+ {t("wallet_topup_and_join", "Cüzdana Bakiye Yükle ve Katıl")}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleJoinOrRegister}
                    className="w-full py-2 px-3 rounded-xl bg-slate-950/80 hover:bg-slate-800 border border-slate-800 text-slate-300 text-[11px] font-bold transition cursor-pointer"
                  >
                    {selectedPaymentChoice === "monthly"
                      ? `${t("join_pay_card_direct", "Kart ile Doğrudan Öde")} (${monthlyPackagePrice} ${classCurrency})`
                      : `${t("join_pay_card_direct", "Kart ile Doğrudan Öde")} (${perSessionPrice} ${classCurrency})`}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleJoinOrRegister}
                  disabled={isJoining}
                  className={`w-full py-3.5 px-4 rounded-2xl font-black text-xs sm:text-sm shadow-xl transition flex items-center justify-center gap-2 cursor-pointer active:scale-95 disabled:opacity-40 ${
                    !isFreeClass
                      ? "bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white shadow-indigo-600/30"
                      : "bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white shadow-emerald-600/30"
                  }`}
                >
                  {isJoining ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t("game_join_checking", "Kontrol Ediliyor...")}</span>
                    </>
                  ) : alreadyHasAccess ? (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{t("join_enter_live_board", "🚀 Canlı Sınıfa / Tahtaya Gir")}</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  ) : !isFreeClass ? (
                    <>
                      <CreditCard className="w-4 h-4" />
                      <span>
                        {selectedPaymentChoice === "monthly"
                          ? `${t("join_pay_and_join", "💳 Ödemeyi Tamamla & Katıl")} (${monthlyPackagePrice} ${classCurrency})`
                          : `${t("join_pay_and_join", "💳 Ödemeyi Tamamla & Katıl")} (${perSessionPrice} ${classCurrency})`}
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  ) : (
                    <>
                      <span>{t("join_free_enroll_btn", "🟢 Derse Ücretsiz Katıl & Takvimime Ekle")}</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              )}

              {!user && (
                <p className="text-[11px] text-center text-slate-400">
                  {t(
                    "join_guest_hint",
                    "Henüz hesabınız yoksa tıkladığınızda hızlıca kayıt olup kaldığınız yerden işleminizi tamamlayabilirsiniz."
                  )}
                </p>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Yalnızca Ücretli Sınıf Ödeme İşleminde Açılan Pazaryeri Checkout Modalı */}
      <ClassCheckoutModal
        isOpen={Boolean(showPaymentCard && classData)}
        onClose={() => setShowPaymentCard(false)}
        userId={user?.id}
        classInfo={
          classData
            ? {
                classId: classData.id,
                className: classData.name,
                inviteSlug: classData.invite_slug || slug,
                teacherName: teacher?.name || t("join_slug_expert_def", "VocaShip Uzmanı"),
                price:
                  selectedPaymentChoice === "monthly"
                    ? monthlyPackagePrice
                    : perSessionPrice,
                currency: classData.currency || "TRY",
                paymentChoice: selectedPaymentChoice === "monthly" ? "monthly" : "per_session",
                sessionId:
                  selectedPaymentChoice === "per_session"
                    ? selectedSessionId || upcomingSessions[0]?.id || null
                    : null,
                sessionSummary:
                  selectedPaymentChoice === "monthly"
                    ? t("join_monthly_summary", "30 Günlük Sınırsız Aylık Paket (Tüm Aktif Oturumlar)")
                    : (() => {
                        const targetSess =
                          upcomingSessions.find((s) => s.id === selectedSessionId) ||
                          upcomingSessions[0];
                        return targetSess
                          ? `${formatSessionDate(targetSess.session_date_utc).datePart} • ${formatSessionDate(targetSess.session_date_utc).timePart}`
                          : null;
                      })(),
              }
            : null
        }
        onPaymentSuccess={handleClassPaymentSuccess}
      />

      <WalletTopUpModal
        isOpen={isWalletModalOpen}
        onClose={() => setIsWalletModalOpen(false)}
        suggestedAmount={missingWalletAmount > 0 ? missingWalletAmount : activeNetPrice}
        currency={classCurrency}
        onTopUpSuccess={(updated) => {
          setWalletBalance(Number(updated.available_balance || 0));
          setWalletCurrency(String(updated.currency || classCurrency));
          setWalletLoaded(true);
          if (Number(updated.available_balance || 0) >= activeNetPrice) {
            setIsWalletModalOpen(false);
          }
        }}
      />

      {/* Alt Bilgi */}
      <footer className="h-12 border-t border-slate-800/60 flex items-center justify-center text-[11px] text-slate-500 z-10">
        <span>{t("join_slug_footer", "VocaShip Akıllı Tahta & Biletli Canlı Sınıf Altyapısı")}</span>
      </footer>
    </div>
  );
}

export default function InviteJoinPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
          <Loader2 className="w-8 h-8 animate-spin text-indigo-400" />
        </div>
      }
    >
      <InviteJoinPageContent />
    </Suspense>
  );
}

