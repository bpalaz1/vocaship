"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ShieldAlert,
  Loader2,
  ArrowLeft,
  Lock,
  Landmark,
  Crown,
  Briefcase,
  TrendingUp,
  Cpu,
  Calendar,
  Copy,
  Check,
  AlertCircle,
  Sparkles,
  ShieldCheck,
  MessageSquare,
  BookOpen,
} from "lucide-react";
import { API_BASE } from "../config";
import { useAuth, getAuthToken } from "../context/AuthContext";

const ADMIN_EMAIL = "bpalaz1@gmail.com";
const MEMORY_STORAGE_KEY = "vocaship_hq_growth_memory";
const LAST_BOARDROOM_STORAGE_KEY = "vocaship_hq_last_boardroom";

type BoardLanguage = "tr" | "en";

interface GrowthMemoryEntry {
  id: string;
  topic: string;
  channel: string;
  resultNote: string;
  createdAt: string;
}

interface BoardExecutiveSection {
  headline: string;
  analysis: string;
  recommendations: string[];
}

interface BoardMeetingReport {
  success: boolean;
  source?: string;
  warning?: string | null;
  generated_at?: string;
  language?: BoardLanguage;
  founder_question?: string | null;
  metrics_snapshot: {
    total_users: number;
    pro_users: number;
    free_users: number;
    active_classes: number;
    risk_level: "LOW" | "MEDIUM" | "HIGH" | string;
    ai_circuit_open?: boolean;
    blocked_ips_count?: number;
    recent_critical_alerts?: number;
  };
  cfo: BoardExecutiveSection;
  cmo: BoardExecutiveSection;
  cto: BoardExecutiveSection;
  coo: BoardExecutiveSection;
  cpo?: BoardExecutiveSection;
  ceo: {
    executive_summary: string;
    top_3_priorities: string[];
    risk_watch: string;
  };
}

const PRESET_QUESTIONS: Record<BoardLanguage, string[]> = {
  tr: [
    "Bu ay 500 PRO kullanıcıya çıkarsak odaklanmamız gereken ilk şey ne?",
    "Ücretli dil kulüplerini büyütmek için ilk 7 günde ne yapmalıyız?",
    "Mevcut risk ve AI maliyet durumumuz ölçeklemeye hazır mı?",
  ],
  en: [
    "If we reach 500 PRO users this month, what should be our #1 priority?",
    "What should we execute in the next 7 days to grow paid Language Clubs?",
    "Are our current risk metrics and AI cost guards ready to scale?",
  ],
};

export default function AiBoardroomPage() {
  const router = useRouter();
  const { user, isGuest, isLoading, isAuthReady } = useAuth();

  const isAdmin = Boolean(
    user &&
      !isGuest &&
      (String(user.email || "").trim().toLowerCase() === ADMIN_EMAIL ||
        String(user.role || "").trim().toLowerCase() === "admin")
  );

  const [language, setLanguage] = useState<BoardLanguage>("tr");
  const [founderQuestion, setFounderQuestion] = useState<string>("");
  const [memoryEntries, setMemoryEntries] = useState<GrowthMemoryEntry[]>([]);
  const [boardLoading, setBoardLoading] = useState<boolean>(false);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [boardReport, setBoardReport] = useState<BoardMeetingReport | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    try {
      const rawMem = localStorage.getItem(MEMORY_STORAGE_KEY);
      if (rawMem) {
        const parsed = JSON.parse(rawMem);
        if (Array.isArray(parsed)) {
          setMemoryEntries(parsed);
        }
      }
      const rawBoard = localStorage.getItem(LAST_BOARDROOM_STORAGE_KEY);
      if (rawBoard) {
        const parsedBoard = JSON.parse(rawBoard);
        if (parsedBoard && parsedBoard.ceo && parsedBoard.metrics_snapshot) {
          setBoardReport(parsedBoard);
        }
      }
    } catch {}
  }, []);

  const compiledGrowthMemoryNotes = useMemo(() => {
    if (memoryEntries.length === 0) return "";
    return memoryEntries
      .slice(0, 12)
      .map(
        (entry, idx) =>
          `${idx + 1}. [${entry.channel}] ${entry.topic} -> ${entry.resultNote}`
      )
      .join("\n");
  }, [memoryEntries]);

  const handleCopyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((cur) => (cur === id ? null : cur));
      }, 1800);
    } catch {}
  };

  const buildBoardMarkdownSummary = (report: BoardMeetingReport): string => {
    const m = report.metrics_snapshot;
    return [
      "# VocaShip AI Yönetim Kurulu Raporu",
      `Metrikler: Toplam ${m.total_users} | PRO ${m.pro_users} | Ücretsiz ${m.free_users} | Aktif Sınıf ${m.active_classes} | AI Devresi ${m.ai_circuit_open ? "AÇIK" : "KAPALI"} | Engelli IP ${m.blocked_ips_count ?? 0} | 24s Uyarı ${m.recent_critical_alerts ?? 0} | Risk ${m.risk_level}`,
      "",
      "## CEO — Yönetici Özeti",
      report.ceo.executive_summary,
      "Öncelikler:",
      ...report.ceo.top_3_priorities.map((p, i) => `${i + 1}. ${p}`),
      `Risk İzleme: ${report.ceo.risk_watch}`,
      "",
      `## CFO — ${report.cfo.headline}`,
      report.cfo.analysis,
      ...report.cfo.recommendations.map((r) => `- ${r}`),
      "",
      `## CMO — ${report.cmo.headline}`,
      report.cmo.analysis,
      ...report.cmo.recommendations.map((r) => `- ${r}`),
      "",
      `## CTO — ${report.cto.headline}`,
      report.cto.analysis,
      ...report.cto.recommendations.map((r) => `- ${r}`),
      "",
      `## COO — ${report.coo.headline}`,
      report.coo.analysis,
      ...report.coo.recommendations.map((r) => `- ${r}`),
      ...(report.cpo
        ? [
            "",
            `## CPO (Pedagoji Direktörü) — ${report.cpo.headline}`,
            report.cpo.analysis,
            ...report.cpo.recommendations.map((r) => `- ${r}`),
          ]
        : []),
    ].join("\n");
  };

  const handleRunBoardMeeting = async () => {
    setBoardError(null);
    setBoardLoading(true);
    try {
      const token = getAuthToken();
      if (!token) {
        setBoardError(
          "Admin oturum anahtarı bulunamadı. Lütfen yeniden giriş yapın."
        );
        return;
      }

      const cleanBase = API_BASE.replace(/\/+$/, "");
      const url = cleanBase.endsWith("/api/v1")
        ? `${cleanBase}/hq/board-meeting`
        : `${cleanBase}/api/v1/hq/board-meeting`;

      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          language,
          founder_question: founderQuestion.trim() || undefined,
          growth_memory_notes: compiledGrowthMemoryNotes || undefined,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const detail =
          typeof data?.detail === "string"
            ? data.detail
            : data?.detail?.message ||
              "Yönetim Kurulu toplantısı çalıştırılamadı.";
        setBoardError(detail);
        return;
      }

      setBoardReport(data as BoardMeetingReport);
      try {
        localStorage.setItem(LAST_BOARDROOM_STORAGE_KEY, JSON.stringify(data));
      } catch {}
    } catch (err: any) {
      setBoardError(err?.message || "Sunucuya bağlanılamadı.");
    } finally {
      setBoardLoading(false);
    }
  };

  if (isLoading || !isAuthReady) {
    return (
      <div
        data-theme-preserve="dark"
        className="min-h-[calc(100vh-64px)] bg-[#070A12] text-slate-200 flex items-center justify-center p-6"
      >
        <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-300">
          <Loader2 className="w-5 h-5 animate-spin text-fuchsia-400" />
          <span>Yetki doğrulanıyor...</span>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div
        data-theme-preserve="dark"
        className="min-h-[calc(100vh-64px)] bg-[#070A12] text-slate-100 flex items-center justify-center p-6"
      >
        <div className="max-w-md w-full rounded-3xl bg-[#0F172A] border border-slate-700/80 p-8 text-center space-y-4 shadow-2xl">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-500/15 border border-rose-500/35 flex items-center justify-center text-rose-400">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h1 className="text-xl font-black text-white">Yalnızca Yetkili Erişim</h1>
          <p className="text-xs text-slate-300 leading-relaxed">
            AI Yönetim Kurulu yalnızca VocaShip sistem yöneticisinin erişimine açıktır.
          </p>
          <button
            type="button"
            onClick={() => router.replace("/")}
            className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Ana Sayfaya Dön</span>
          </button>
        </div>
      </div>
    );
  }

  const m = boardReport?.metrics_snapshot;
  const conversionRate =
    m && m.total_users > 0 ? ((m.pro_users / m.total_users) * 100).toFixed(1) : "0.0";

  return (
    <div
      data-theme-preserve="dark"
      className="min-h-[calc(100vh-64px)] bg-[#070A12] text-slate-100 py-5 px-4 sm:px-6 lg:px-8"
    >
      <div className="max-w-7xl mx-auto space-y-5">
        {/* ÜST BAŞLIK */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-fuchsia-600 via-indigo-600 to-emerald-500 flex items-center justify-center text-white shadow-lg shadow-fuchsia-600/25">
              <Landmark className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white">
                  VocaShip • AI Yönetim Kurulu (Boardroom)
                </h1>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-fuchsia-500/15 border border-fuchsia-500/35 text-fuchsia-300 text-[10px] font-mono font-bold">
                  <Lock className="w-3 h-3" />
                  ADMIN BOARDROOM
                </span>
              </div>
              <p className="text-xs text-slate-300">
                CEO, CFO, CMO, CTO, COO ve CPO (Pedagoji) ajanları — canlı Supabase verileri ve{" "}
                <code className="text-amber-300">runtime_guard</code> risk durumuyla haftalık karar raporu
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin"
              className="px-3 py-1.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-xs font-bold text-rose-300 inline-flex items-center gap-1.5 transition"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Admin Center</span>
            </Link>
            <Link
              href="/hq"
              className="px-3 py-1.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-xs font-bold text-indigo-300 inline-flex items-center gap-1.5 transition"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>HQ Stüdyosu</span>
            </Link>
          </div>
        </header>

        {/* TOPLANTI KONTROL PANELİ */}
        <section className="rounded-3xl bg-[#0F172A] border border-slate-700/80 p-5 space-y-4 shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-fuchsia-400" />
              <h2 className="text-sm font-black text-white">
                {language === "tr" ? "Kurul Gündemi & Rapor Dili" : "Board Agenda & Report Language"}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl bg-slate-900/70 border border-slate-700/80 p-1">
                <button
                  type="button"
                  onClick={() => setLanguage("tr")}
                  className={`px-3 py-1 rounded-lg text-xs font-black transition cursor-pointer ${
                    language === "tr"
                      ? "bg-indigo-600 text-white"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  TR
                </button>
                <button
                  type="button"
                  onClick={() => setLanguage("en")}
                  className={`px-3 py-1 rounded-lg text-xs font-black transition cursor-pointer ${
                    language === "en"
                      ? "bg-indigo-600 text-white"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  EN
                </button>
              </div>

              {boardReport && (
                <button
                  type="button"
                  onClick={() =>
                    void handleCopyText(
                      "boardroom-full-md",
                      buildBoardMarkdownSummary(boardReport)
                    )
                  }
                  className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700/80 text-slate-100 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                >
                  {copiedId === "boardroom-full-md" ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{language === "tr" ? "Rapor Kopyalandı" : "Copied"}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>{language === "tr" ? "Raporu Kopyala" : "Copy Report"}</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col lg:flex-row items-stretch lg:items-end gap-3">
            <div className="flex-1 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {language === "tr"
                    ? "Kurucunun Toplantıya Özel Sorusu (Opsiyonel)"
                    : "Founder's Question for the Board (Optional)"}
                </label>
                {memoryEntries.length > 0 && (
                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-violet-500/15 border border-violet-500/35 text-violet-300">
                    +{memoryEntries.length}{" "}
                    {language === "tr"
                      ? "growth_memory notu otomatik beslenecek"
                      : "growth_memory notes synced"}
                  </span>
                )}
              </div>

              <textarea
                rows={2}
                value={founderQuestion}
                onChange={(e) => setFounderQuestion(e.target.value)}
                placeholder={
                  language === "tr"
                    ? "Örn: Bu ay 500 PRO kullanıcıya çıkarsak odaklanmamız gereken ilk şey ne?"
                    : "e.g. If we reach 500 PRO users this month, what should be our #1 priority?"
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/70 border border-slate-700/80 focus:border-fuchsia-500 text-xs text-slate-100 placeholder-slate-400 outline-none resize-none"
              />

              <div className="flex flex-wrap gap-1.5">
                {PRESET_QUESTIONS[language].map((preset, pIdx) => (
                  <button
                    key={pIdx}
                    type="button"
                    onClick={() => setFounderQuestion(preset)}
                    className="px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700/80 text-[10px] font-semibold text-slate-200 transition cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              disabled={boardLoading}
              onClick={() => void handleRunBoardMeeting()}
              className="lg:w-60 py-3.5 px-5 rounded-2xl bg-gradient-to-r from-indigo-600 via-fuchsia-600 to-emerald-600 hover:from-indigo-500 hover:via-fuchsia-500 hover:to-emerald-500 disabled:opacity-50 text-white font-black text-sm shadow-lg shadow-fuchsia-600/25 flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.99] shrink-0"
            >
              {boardLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{language === "tr" ? "Kurul Toplanıyor..." : "Convening Board..."}</span>
                </>
              ) : (
                <>
                  <Landmark className="w-4 h-4" />
                  <span>{language === "tr" ? "Kurulu Topla" : "Convene Board"}</span>
                </>
              )}
            </button>
          </div>

          {boardError && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{boardError}</span>
            </div>
          )}

          {boardReport?.warning && (
            <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-200 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{boardReport.warning}</span>
            </div>
          )}
        </section>

        {!boardReport || !m ? (
          <div className="rounded-3xl bg-[#0F172A] border border-dashed border-slate-700/80 p-12 text-center space-y-2.5">
            <Landmark className="w-10 h-10 text-fuchsia-400 mx-auto" />
            <h3 className="text-base font-black text-white">
              {language === "tr" ? "Henüz kurul raporu oluşturulmadı" : "No board report generated yet"}
            </h3>
            <p className="text-xs text-slate-300 max-w-lg mx-auto leading-relaxed">
              {language === "tr" ? (
                <>
                  Opsiyonel sorunu yazıp <strong>Kurulu Topla</strong> butonuna bastığında CFO, CMO, CTO, COO, CPO (Pedagoji) ve CEO canlı Supabase metrikleriyle haftalık karar raporunu üretir.
                </>
              ) : (
                <>
                  Add an optional question and click <strong>Convene Board</strong> to generate a weekly executive review from CFO, CMO, CTO, COO, CPO (Pedagogy), and CEO using live Supabase metrics.
                </>
              )}
            </p>
          </div>
        ) : (
          <>
            {/* CANLI METRİK ÖZETİ */}
            <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="rounded-2xl bg-[#0F172A] border border-slate-700/80 p-3.5 space-y-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Toplam Kullanıcı
                </div>
                <div className="text-xl font-black font-mono text-white">
                  {m.total_users}
                </div>
              </div>

              <div className="rounded-2xl bg-[#0F172A] border border-slate-700/80 p-3.5 space-y-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  PRO / Dönüşüm
                </div>
                <div className="text-xl font-black font-mono text-emerald-300">
                  {m.pro_users}{" "}
                  <span className="text-xs text-slate-300">(%{conversionRate})</span>
                </div>
              </div>

              <div className="rounded-2xl bg-[#0F172A] border border-slate-700/80 p-3.5 space-y-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Ücretsiz Üye
                </div>
                <div className="text-xl font-black font-mono text-indigo-300">
                  {m.free_users}
                </div>
              </div>

              <div className="rounded-2xl bg-[#0F172A] border border-slate-700/80 p-3.5 space-y-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Planlı/Canlı Sınıf
                </div>
                <div className="text-xl font-black font-mono text-sky-300">
                  {m.active_classes}
                </div>
              </div>

              <div className="rounded-2xl bg-[#0F172A] border border-slate-700/80 p-3.5 space-y-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  24s Uyarı / IP
                </div>
                <div className="text-sm font-black font-mono text-slate-100 pt-1">
                  {m.recent_critical_alerts ?? 0} uyarı • {m.blocked_ips_count ?? 0} IP
                </div>
              </div>

              <div className="rounded-2xl bg-[#0F172A] border border-slate-700/80 p-3.5 space-y-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Risk / AI Devresi
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-full font-mono text-[11px] font-black border ${
                      m.risk_level === "HIGH"
                        ? "bg-rose-500/15 border-rose-500/40 text-rose-300"
                        : m.risk_level === "MEDIUM"
                        ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
                        : "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                    }`}
                  >
                    {m.risk_level}
                  </span>
                  <span className="text-[10px] font-mono text-slate-300">
                    {m.ai_circuit_open ? "AI:AÇIK" : "AI:OK"}
                  </span>
                </div>
              </div>
            </section>

            {/* CEO SENTEZ KARTI */}
            <section className="rounded-3xl bg-gradient-to-br from-[#0F172A] via-indigo-950/40 to-[#0F172A] border border-indigo-500/40 p-5 sm:p-6 space-y-4 shadow-xl">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-300">
                    <Crown className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-white">
                      CEO — Yönetici Özeti & Karar
                    </h3>
                    {boardReport.generated_at && (
                      <p className="text-[10px] font-mono text-slate-300">
                        {new Date(boardReport.generated_at).toLocaleString("tr-TR")} •{" "}
                        {boardReport.source || "gemini"}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <p className="text-sm text-slate-100 leading-relaxed bg-slate-900/70 border border-slate-700/80 rounded-2xl p-4">
                {boardReport.ceo.executive_summary}
              </p>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-8 space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Önümüzdeki 7 Gün İçin İlk 3 Öncelik
                  </div>
                  <ol className="space-y-2">
                    {boardReport.ceo.top_3_priorities.map((prio, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-900/70 border border-slate-700/80 text-xs text-slate-100 leading-relaxed"
                      >
                        <span className="w-5 h-5 rounded-full bg-indigo-600 text-white font-mono text-[11px] font-black flex items-center justify-center shrink-0 mt-0.5">
                          {idx + 1}
                        </span>
                        <span>{prio}</span>
                      </li>
                    ))}
                  </ol>
                </div>

                <div className="lg:col-span-4 space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Risk İzleme Notu
                  </div>
                  <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/35 text-xs text-amber-100 leading-relaxed h-full flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                    <span>{boardReport.ceo.risk_watch}</span>
                  </div>
                </div>
              </div>
            </section>

            {/* C-SUITE KARTLARI: CFO, CMO, CTO, COO + CPO (Pedagoji & Ürün) */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {[
                {
                  key: "cfo",
                  role: "CFO • Finans & Birim Ekonomi",
                  icon: <Briefcase className="w-4 h-4 text-emerald-300" />,
                  badgeClass:
                    "bg-emerald-500/15 border-emerald-500/35 text-emerald-300",
                  data: boardReport.cfo,
                  spanFull: false,
                },
                {
                  key: "cmo",
                  role: "CMO • Büyüme & Pazarlama",
                  icon: <TrendingUp className="w-4 h-4 text-fuchsia-300" />,
                  badgeClass:
                    "bg-fuchsia-500/15 border-fuchsia-500/35 text-fuchsia-300",
                  data: boardReport.cmo,
                  spanFull: false,
                },
                {
                  key: "cto",
                  role: "CTO • Teknoloji, Risk & Ölçek",
                  icon: <Cpu className="w-4 h-4 text-sky-300" />,
                  badgeClass: "bg-sky-500/15 border-sky-500/35 text-sky-300",
                  data: boardReport.cto,
                  spanFull: false,
                },
                {
                  key: "coo",
                  role: "COO • Operasyon & Canlı Dersler",
                  icon: <Calendar className="w-4 h-4 text-amber-300" />,
                  badgeClass:
                    "bg-amber-500/15 border-amber-500/35 text-amber-300",
                  data: boardReport.coo,
                  spanFull: false,
                },
                ...(boardReport.cpo
                  ? [
                      {
                        key: "cpo",
                        role: "📚 CPO • Pedagoji & Ürün Direktörü",
                        icon: <BookOpen className="w-4 h-4 text-cyan-300" />,
                        badgeClass:
                          "bg-cyan-500/15 border-cyan-500/35 text-cyan-300",
                        data: boardReport.cpo,
                        spanFull: true,
                      },
                    ]
                  : []),
              ].map((exec) => (
                <article
                  key={exec.key}
                  className={`rounded-3xl bg-[#0F172A] border border-slate-700/80 p-5 space-y-3 shadow-lg ${
                    exec.spanFull ? "lg:col-span-2" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold ${exec.badgeClass}`}
                    >
                      {exec.icon}
                      <span>{exec.role}</span>
                    </span>
                  </div>

                  <h4 className="text-sm font-black text-white leading-snug">
                    {exec.data.headline}
                  </h4>

                  <p className="text-xs text-slate-100 leading-relaxed bg-slate-900/70 border border-slate-700/80 rounded-2xl p-3.5">
                    {exec.data.analysis}
                  </p>

                  <div className="space-y-1.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Aksiyon Önerileri
                    </div>
                    <ul className="space-y-1.5">
                      {exec.data.recommendations.map((rec, rIdx) => (
                        <li
                          key={rIdx}
                          className="text-xs text-slate-200 px-3 py-2 rounded-xl bg-slate-900/70 border border-slate-700/80 leading-relaxed"
                        >
                          • {rec}
                        </li>
                      ))}
                    </ul>
                  </div>
                </article>
              ))}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
