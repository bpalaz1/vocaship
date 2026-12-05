"use client";

import React, { useState, useEffect, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  Radio,
  GraduationCap,
  Sparkles,
  ArrowRight,
  User,
  ShieldCheck,
  CheckCircle2,
  Tv,
  Gamepad2,
  BookOpen,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../context/LanguageContext";
import { API_BASE } from "../config";
import { VocaShipLogo } from "../components/brand/VocaShipLogo";

function JoinContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user, token } = useAuth();
  const { t } = useLanguage();

  const codeParam = searchParams.get("code") || "";
  const sessionParam = searchParams.get("session") || "live-session-1";

  const [nickname, setNickname] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [autoRedirecting, setAutoRedirecting] = useState(false);
  const [classInfo, setClassInfo] = useState<{
    id?: string;
    name: string;
    grade_level?: string;
  } | null>(null);

  // 1. Sınıf bilgilerini davet/PIN endpoint'inden çözüp doğrudan birleşik /join/[slug] ödeme/kayıt kapısına aktar
  useEffect(() => {
    if (!codeParam) return;
    const cleanCode = codeParam.trim().toUpperCase();
    const fetchClassInfo = async () => {
      try {
        const invRes = await fetch(`${API_BASE}/api/v1/classroom/invite/${encodeURIComponent(cleanCode)}`);
        if (invRes.ok) {
          const invData = await invRes.json();
          const canonicalSlug = invData?.invite_slug || invData?.class?.invite_slug || cleanCode;
          router.replace(`/join/${encodeURIComponent(String(canonicalSlug))}`);
          return;
        }
      } catch {}
      try {
        const res = await fetch(`${API_BASE}/api/v1/classroom/assignments/${encodeURIComponent(cleanCode)}`);
        if (res.ok) {
          const data = await res.json();
          setClassInfo({
            id: data.class_id || cleanCode,
            name: data.class_name || t("join_default_cls_name", "VocaShip Canlı Sınıfı"),
            grade_level: data.grade_level || "B2-C1",
          });
        }
      } catch {
        setClassInfo({
          id: cleanCode,
          name: t("join_default_cls_name", "VocaShip Canlı Sınıfı"),
          grade_level: t("join_grade_general", "Genel"),
        });
      }
    };
    fetchClassInfo();
  }, [codeParam, router]);

  // 2. Kullanıcı Zaten Oturum Açmışsa: join-by-pin ile yetki kontrolü yap
  useEffect(() => {
    if (user && codeParam && classInfo?.id) {
      setAutoRedirecting(true);
      const timer = setTimeout(async () => {
        try {
          const res = await fetch(`${API_BASE}/api/v1/classroom/join-by-pin`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ pin: codeParam.trim().toUpperCase(), user_id: user.id }),
          });
          if (res.ok) {
            const data = await res.json();
            if (data?.requires_payment || !data?.access_granted) {
              router.replace(
                `/join/${encodeURIComponent(data?.invite_slug || codeParam.trim().toUpperCase())}${
                  data?.requires_payment ? "?pay=1" : ""
                }`
              );
              return;
            }
            router.replace(`/classroom/board?classId=${encodeURIComponent(data.class_id)}&live=1${sessionParam ? `&sessionId=${encodeURIComponent(sessionParam)}` : ""}&role=student`);
            return;
          }
        } catch {}
        router.replace(`/join/${encodeURIComponent(codeParam.trim().toUpperCase())}`);
      }, 400);
      return () => clearTimeout(timer);
    }
  }, [user, codeParam, classInfo, sessionParam, router]);

  // 3. Geçici Öğrenci / Takma Ad ile Hızlı Katılım
  const handleGuestJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = nickname.trim() || t("lb_cls_student_unit", "Öğrenci");
    setIsSubmitting(true);

    try {
      localStorage.setItem("vocaship_guest_student", cleanName);
      if (codeParam) {
        localStorage.setItem("vocaship_last_class_code", codeParam);
      }
    } catch {}

    if (codeParam.trim()) {
      router.push(`/join/${encodeURIComponent(codeParam.trim().toUpperCase())}`);
      return;
    }

    const targetClassId = classInfo?.id || codeParam;
    const targetUrl = `/classroom/board?classId=${encodeURIComponent(targetClassId)}&live=1${sessionParam ? `&sessionId=${encodeURIComponent(sessionParam)}` : ""}&role=student&guestName=${encodeURIComponent(cleanName)}`;
    router.push(targetUrl);
  };

  // Oturum açmış kullanıcılar için şık otomatik aktarma ekranı
  if (autoRedirecting) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-4 text-center select-none">
        <div className="max-w-md w-full p-8 rounded-3xl bg-slate-900 border border-slate-800 shadow-2xl space-y-5 animate-in zoom-in-95 duration-200">
          <div className="w-16 h-16 mx-auto rounded-3xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 text-3xl">
            <CheckCircle2 className="w-8 h-8 animate-bounce" />
          </div>

          <div className="space-y-1.5">
            <h2 className="text-xl font-black text-white">
              {t("join_signed_welcome", "Oturum Açık: Hoş Geldin {name}!", { name: user?.fullName || user?.username || t("lb_cls_student_unit", "Öğrenci") })}
            </h2>
            <p className="text-xs text-slate-400">
              {t("join_account_detected", "Kayıtlı hesabın tespit edildi. Canlı ders stüdyosuna aktarılıyorsun...")}
            </p>
          </div>

          <div className="w-full bg-slate-800 rounded-full h-1.5 overflow-hidden">
            <div className="bg-gradient-to-r from-emerald-500 to-indigo-500 h-1.5 rounded-full w-full animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col justify-between p-4 sm:p-8 select-none relative overflow-hidden">
      {/* Arka Plan Glow Efektleri */}
      <div className="absolute top-0 right-0 w-96 h-96 bg-indigo-600/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-0 left-0 w-96 h-96 bg-emerald-600/10 rounded-full blur-3xl pointer-events-none" />

      {/* Üst Logo ve Durum */}
      <header className="max-w-md mx-auto w-full flex items-center justify-between pb-6">
        <Link href="/" className="group hover:opacity-90 transition">
          <VocaShipLogo variant="horizontal" className="[&>span]:text-white" />
        </Link>

        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[11px] font-bold">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
          <span>{t("join_live_on_air", "Canlı Ders Yayında")}</span>
        </span>
      </header>

      {/* Orta Form Kartı */}
      <main className="max-w-md mx-auto w-full my-auto">
        <div className="p-7 sm:p-9 rounded-3xl bg-slate-900/90 border-2 border-indigo-500/40 shadow-2xl shadow-indigo-950/60 backdrop-blur-xl space-y-6">
          {/* Sınıf Başlığı */}
          <div className="text-center space-y-2">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 font-mono font-bold text-xs">
              <Tv className="w-3.5 h-3.5" />
              <span>{t("join_cls_code_lbl", "Sınıf Kodu:")} {codeParam || "VRG-2535"}</span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              {classInfo?.name || t("join_live_class_hdr", "Canlı Derse Katıl")}
            </h1>

            <p className="text-xs text-slate-400">
              {t("join_qr_scanned_sub", "Kameranızı tahtaya okuttunuz. Şifresiz giriş yapmak için adınızı yazın ve derse bağlanın.")}
            </p>
          </div>

          {/* Hızlı Katılım Formu */}
          <form onSubmit={handleGuestJoin} className="space-y-4">
            <div className="space-y-1.5 text-left">
              <label htmlFor="student-nickname" className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-indigo-400" />
                <span>{t("join_name_label", "Adınız Soyadınız veya Takma Adınız:")}</span>
              </label>

              <input
                id="student-nickname"
                type="text"
                required
                autoFocus
                placeholder={t("join_name_ph", "Örn: Mehmet Yılmaz veya Memo")}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                className="w-full bg-slate-950 border-2 border-indigo-500/40 focus:border-indigo-400 rounded-2xl px-4 py-3.5 text-white font-bold placeholder-slate-600 focus:outline-none transition shadow-inner"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting || !nickname.trim()}
              className="w-full py-4 px-6 rounded-2xl bg-gradient-to-r from-indigo-600 via-indigo-500 to-emerald-600 hover:from-indigo-500 hover:to-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-black text-sm shadow-xl shadow-indigo-600/30 transition active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>{isSubmitting ? t("join_connecting", "Bağlanılıyor...") : t("join_no_pass_btn", "🚀 Şifresiz Derse Katıl")}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {/* Özellik Rozetleri */}
          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800/80 text-center">
            <div className="p-2 rounded-xl bg-slate-950/60 border border-slate-800">
              <span className="text-[10px] font-bold text-slate-300 block">{t("join_b1_t", "⚡ Şifre Yok")}</span>
              <span className="text-[9px] text-slate-500">{t("join_b1_d", "Doğrudan giriş")}</span>
            </div>
            <div className="p-2 rounded-xl bg-slate-950/60 border border-slate-800">
              <span className="text-[10px] font-bold text-slate-300 block">{t("join_b2_t", "🏆 Canlı Podyum")}</span>
              <span className="text-[9px] text-slate-500">{t("join_b2_d", "Yarış & XP")}</span>
            </div>
            <div className="p-2 rounded-xl bg-slate-950/60 border border-slate-800">
              <span className="text-[10px] font-bold text-slate-300 block">{t("join_b3_t", "🔒 Güvenli")}</span>
              <span className="text-[9px] text-slate-500">{t("join_b3_d", "İzole oturum")}</span>
            </div>
          </div>
        </div>
      </main>

      {/* Alt Bilgi */}
      <footer className="max-w-md mx-auto w-full text-center text-xs text-slate-500 pt-6">
        <span>{t("join_have_account", "Zaten bir VocaShip hesabınız var mı?")} </span>
        <Link href="/classroom" className="text-indigo-400 hover:underline font-bold">
          {t("join_student_login", "Öğrenci Girişi Yap")}
        </Link>
      </footer>
    </div>
  );
}

function JoinLoadingFallback() {
  const { t } = useLanguage();
  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-400 font-mono text-sm">
      {t("join_loading", "Katılım ekranı yükleniyor...")}
    </div>
  );
}

export default function JoinPage() {
  return (
    <Suspense fallback={<JoinLoadingFallback />}>
      <JoinContent />
    </Suspense>
  );
}
