"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ShieldAlert,
  Loader2,
  ArrowLeft,
  RefreshCw,
  BookOpen,
  FileText,
  Mic,
  AlertTriangle,
  CheckCircle2,
  RotateCcw,
  Zap,
} from "lucide-react";
import { API_BASE } from "../../config";
import { useAuth, getAuthToken } from "../../context/AuthContext";

const ADMIN_EMAIL = "bpalaz1@gmail.com";

interface PlanLimitEntry {
  cards: number | "unlimited" | string;
  ai_story: number | "unlimited" | string;
  text: number | "unlimited" | string;
  speaking: number | "unlimited" | string;
}

interface QuotaUserRow {
  user_id: string;
  email: string;
  username?: string;
  plan_tier: "basic" | "plus" | "pro" | string;
  daily_ai_stories_used: number;
  daily_custom_texts_used: number;
  daily_speaking_sessions_used: number;
  is_at_limit: boolean;
}

interface AiErrorRow {
  id: string;
  created_at: string;
  severity: string;
  event_type: string;
  message: string;
  status_code?: number | null;
}

interface QuotaMonitorResponse {
  summary: {
    total_users: number;
    total_ai_stories_today: number;
    total_custom_texts_today: number;
    total_speaking_sessions_today: number;
    users_at_limit: number;
  };
  plan_limits: {
    basic: PlanLimitEntry;
    plus: PlanLimitEntry;
    pro: PlanLimitEntry;
  };
  user_quotas: QuotaUserRow[];
  recent_ai_errors: AiErrorRow[];
  generated_at?: string;
}

const DEFAULT_PLAN_LIMITS: QuotaMonitorResponse["plan_limits"] = {
  basic: { cards: 50, ai_story: 1, text: 1, speaking: 1 },
  plus: { cards: 500, ai_story: 5, text: 5, speaking: 3 },
  pro: {
    cards: "unlimited",
    ai_story: "unlimited",
    text: "unlimited",
    speaking: "unlimited",
  },
};

function formatLimit(limitVal?: number | string): string {
  if (limitVal === "unlimited" || limitVal === undefined || limitVal === null) {
    return "∞";
  }
  return String(limitVal);
}

function renderStatusCodeBadge(statusCode?: number | null) {
  if (statusCode === 429) {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-orange-500/20 border border-orange-500/40 text-orange-300 text-[10px] font-mono font-black whitespace-nowrap">
        429 • Kota Doldu
      </span>
    );
  }
  if (statusCode === 401) {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[10px] font-mono font-black whitespace-nowrap">
        401 • API Key
      </span>
    );
  }
  if (statusCode === 404) {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-purple-500/20 border border-purple-500/40 text-purple-300 text-[10px] font-mono font-black whitespace-nowrap">
        404 • Model
      </span>
    );
  }
  if (statusCode === 503) {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-yellow-500/20 border border-yellow-500/40 text-yellow-300 text-[10px] font-mono font-black whitespace-nowrap">
        503 • Yoğunluk
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700/80 text-slate-200 text-[10px] font-mono font-bold whitespace-nowrap">
      {statusCode ? String(statusCode) : "WARN"}
    </span>
  );
}

export default function AdminQuotasPage() {
  const router = useRouter();
  const { user, isGuest, isLoading: authLoading, isAuthReady } = useAuth();

  const isAdmin = Boolean(
    user &&
      !isGuest &&
      (String(user.email || "").trim().toLowerCase() === ADMIN_EMAIL ||
        String(user.role || "").trim().toLowerCase() === "admin")
  );

  const [data, setData] = useState<QuotaMonitorResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);
  const [resettingUserId, setResettingUserId] = useState<string | null>(null);

  const fetchMonitor = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const token = getAuthToken();
      if (!token) {
        setErrorMsg("Admin oturum anahtarı bulunamadı. Lütfen tekrar giriş yapın.");
        return;
      }
      const cleanBase = API_BASE.replace(/\/+$/, "");
      const url = cleanBase.endsWith("/api/v1")
        ? `${cleanBase}/admin/quota-monitor`
        : `${cleanBase}/api/v1/admin/quota-monitor`;

      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof json?.detail === "string"
            ? json.detail
            : "Kota monitörü verileri alınamadı."
        );
      }
      setData(json as QuotaMonitorResponse);
    } catch (err: any) {
      setErrorMsg(err?.message || "Kota monitörü yüklenirken hata oluştu.");
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (isAuthReady && isAdmin) {
      void fetchMonitor();
    }
  }, [isAuthReady, isAdmin, fetchMonitor]);

  const handleResetUserQuota = async (row: QuotaUserRow) => {
    setResettingUserId(row.user_id);
    setFeedbackBanner(null);
    try {
      const token = getAuthToken();
      if (!token) throw new Error("Oturum anahtarı bulunamadı.");

      const cleanBase = API_BASE.replace(/\/+$/, "");
      const url = cleanBase.endsWith("/api/v1")
        ? `${cleanBase}/admin/quota-monitor/reset/${encodeURIComponent(row.user_id)}`
        : `${cleanBase}/api/v1/admin/quota-monitor/reset/${encodeURIComponent(row.user_id)}`;

      const res = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof json?.detail === "string" ? json.detail : "Kota sıfırlanamadı."
        );
      }

      setFeedbackBanner({
        kind: "success",
        text: `${row.email} kullanıcısının günlük AI kotaları sıfırlandı.`,
      });
      await fetchMonitor();
    } catch (err: any) {
      setFeedbackBanner({
        kind: "error",
        text: err?.message || "Kota sıfırlama sırasında hata oluştu.",
      });
    } finally {
      setResettingUserId(null);
    }
  };

  if (authLoading || !isAuthReady) {
    return (
      <div
        data-theme-preserve="dark"
        className="min-h-screen bg-[#0B0F19] text-slate-200 flex items-center justify-center p-6"
      >
        <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-300">
          <Loader2 className="w-5 h-5 animate-spin text-indigo-400" />
          <span>Yetki doğrulanıyor...</span>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div
        data-theme-preserve="dark"
        className="min-h-screen bg-[#0B0F19] text-slate-100 flex items-center justify-center p-6"
      >
        <div className="max-w-md w-full rounded-3xl bg-[#111827] border border-slate-700/80 p-8 text-center space-y-4 shadow-2xl">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-500/15 border border-rose-500/35 flex items-center justify-center text-rose-400">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h1 className="text-xl font-black text-white">Yalnızca Yetkili Erişim</h1>
          <p className="text-xs text-slate-300">
            Günlük AI Kota &amp; Hata Takip Paneli yalnızca sistem yöneticisine açıktır.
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

  const summary = data?.summary || {
    total_users: 0,
    total_ai_stories_today: 0,
    total_custom_texts_today: 0,
    total_speaking_sessions_today: 0,
    users_at_limit: 0,
  };
  const planLimits = data?.plan_limits || DEFAULT_PLAN_LIMITS;
  const userQuotas = data?.user_quotas || [];
  const aiErrors = data?.recent_ai_errors || [];

  return (
    <div
      data-theme-preserve="dark"
      className="min-h-screen w-full bg-[#0B0F19] text-slate-100 pb-16"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
        {/* Üst Başlık */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-700/80">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-300 shrink-0">
              <Zap className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">
                  Günlük AI Kota &amp; Hata Monitörü
                </h1>
                <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-500/40 text-indigo-300 text-[10px] font-mono font-bold uppercase">
                  Admin
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                Toplam {summary.total_users} kullanıcı • Günlük AI tüketim sayaçları ve son 24 saatlik Gemini/kota hata logları
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              href="/admin"
              className="px-3.5 py-2 rounded-xl bg-[#111827] hover:bg-slate-800 border border-slate-700/80 text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Admin Merkezi</span>
            </Link>
            <button
              type="button"
              onClick={() => void fetchMonitor()}
              disabled={loading}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-black inline-flex items-center gap-1.5 transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>↻ Yenile</span>
            </button>
          </div>
        </header>

        {errorMsg && (
          <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {feedbackBanner && (
          <div
            className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
              feedbackBanner.kind === "success"
                ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-200"
                : "bg-rose-500/15 border-rose-500/40 text-rose-200"
            }`}
          >
            {feedbackBanner.kind === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>{feedbackBanner.text}</span>
          </div>
        )}

        {/* 1. ÜST ÖZET KARTLARI (4'LÜ GRID) */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-2xl bg-[#111827] border border-slate-700/80 p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
              <span>Bugün AI Hikaye Üretimi</span>
              <BookOpen className="w-4 h-4 text-indigo-400" />
            </div>
            <div className="text-3xl font-black font-mono text-white">
              {summary.total_ai_stories_today}
            </div>
          </div>

          <div className="rounded-2xl bg-[#111827] border border-slate-700/80 p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
              <span>Bugün Dış Metin Analizi</span>
              <FileText className="w-4 h-4 text-sky-400" />
            </div>
            <div className="text-3xl font-black font-mono text-white">
              {summary.total_custom_texts_today}
            </div>
          </div>

          <div className="rounded-2xl bg-[#111827] border border-slate-700/80 p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
              <span>Bugün Speaking Seansı</span>
              <Mic className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="text-3xl font-black font-mono text-white">
              {summary.total_speaking_sessions_today}
            </div>
          </div>

          <div
            className={`rounded-2xl border p-4 space-y-1.5 ${
              summary.users_at_limit > 0
                ? "bg-amber-500/10 border-amber-500/50"
                : "bg-[#111827] border-slate-700/80"
            }`}
          >
            <div
              className={`flex items-center justify-between text-xs font-semibold ${
                summary.users_at_limit > 0 ? "text-amber-200" : "text-slate-300"
              }`}
            >
              <span>Limite Takılan Kullanıcı</span>
              <AlertTriangle
                className={`w-4 h-4 ${
                  summary.users_at_limit > 0 ? "text-amber-400" : "text-slate-400"
                }`}
              />
            </div>
            <div
              className={`text-3xl font-black font-mono ${
                summary.users_at_limit > 0 ? "text-amber-300" : "text-white"
              }`}
            >
              {summary.users_at_limit}
            </div>
          </div>
        </section>

        {/* 2. PLAN LİMİTLERİ ŞERİDİ */}
        <section className="rounded-2xl bg-[#111827] border border-slate-700/80 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="font-bold uppercase tracking-wider text-slate-400 text-[11px]">
            Günlük Plan Limitleri:
          </span>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="px-3 py-1 rounded-xl bg-slate-900/80 border border-slate-700/80 text-slate-200 font-mono">
              <strong className="text-slate-100">BASIC:</strong> {formatLimit(planLimits.basic.cards)} kart •{" "}
              {formatLimit(planLimits.basic.ai_story)} hikaye • {formatLimit(planLimits.basic.text)} metin •{" "}
              {formatLimit(planLimits.basic.speaking)} speaking
            </span>
            <span className="px-3 py-1 rounded-xl bg-sky-500/10 border border-sky-500/35 text-sky-200 font-mono">
              <strong className="text-sky-100">PLUS:</strong> {formatLimit(planLimits.plus.cards)} kart •{" "}
              {formatLimit(planLimits.plus.ai_story)} hikaye • {formatLimit(planLimits.plus.text)} metin •{" "}
              {formatLimit(planLimits.plus.speaking)} speaking
            </span>
            <span className="px-3 py-1 rounded-xl bg-emerald-500/10 border border-emerald-500/35 text-emerald-200 font-mono">
              <strong className="text-emerald-100">PRO:</strong> Sınırsız (∞)
            </span>
          </div>
        </section>

        {/* 3. GÜNLÜK AI KOTA TÜKETİM TABLOSU */}
        <section className="rounded-2xl bg-[#111827] border border-slate-700/80 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-700/80 flex items-center justify-between gap-2">
            <h2 className="text-sm font-black text-white">
              Günlük AI Kota Tüketim Tablosu ({userQuotas.length})
            </h2>
            <span className="text-[11px] font-mono text-slate-400">
              Son 50 aktif / limitte kullanıcı
            </span>
          </div>

          {loading && !data ? (
            <div className="p-8 text-center text-xs text-slate-300 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
              <span>Yükleniyor...</span>
            </div>
          ) : userQuotas.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-300">
              Bugün henüz AI kotası tüketen veya limite takılan kullanıcı bulunmuyor.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-700/80 bg-slate-900/70 text-[10px] uppercase tracking-wider font-semibold text-slate-400">
                    <th className="px-5 py-3">Kullanıcı</th>
                    <th className="px-4 py-3">Plan</th>
                    <th className="px-4 py-3">Hikaye</th>
                    <th className="px-4 py-3">Metin</th>
                    <th className="px-4 py-3">Speaking</th>
                    <th className="px-4 py-3">Durum</th>
                    <th className="px-5 py-3 text-right">İşlem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {userQuotas.map((row) => {
                    const tierKey =
                      row.plan_tier === "pro" || row.plan_tier === "plus"
                        ? row.plan_tier
                        : "basic";
                    const lim = planLimits[tierKey];
                    const isResetting = resettingUserId === row.user_id;

                    return (
                      <tr key={row.user_id} className="hover:bg-slate-900/50">
                        <td className="px-5 py-3">
                          <div className="font-bold text-slate-100">{row.email}</div>
                          {row.username && row.username !== row.email && (
                            <div className="text-[11px] font-mono text-slate-400">
                              {row.username}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-black uppercase border ${
                              tierKey === "pro"
                                ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                                : tierKey === "plus"
                                ? "bg-sky-500/15 border-sky-500/40 text-sky-300"
                                : "bg-slate-800 border-slate-700 text-slate-200"
                            }`}
                          >
                            {tierKey.toUpperCase()}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono font-bold text-slate-100">
                          {row.daily_ai_stories_used} / {formatLimit(lim.ai_story)}
                        </td>
                        <td className="px-4 py-3 font-mono font-bold text-slate-100">
                          {row.daily_custom_texts_used} / {formatLimit(lim.text)}
                        </td>
                        <td className="px-4 py-3 font-mono font-bold text-slate-100">
                          {row.daily_speaking_sessions_used} / {formatLimit(lim.speaking)}
                        </td>
                        <td className="px-4 py-3">
                          {row.is_at_limit ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[10px] font-bold">
                              Limitte
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[10px] font-bold">
                              Normal
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <button
                            type="button"
                            disabled={isResetting}
                            onClick={() => void handleResetUserQuota(row)}
                            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-indigo-600 border border-slate-700/80 disabled:opacity-50 text-slate-100 text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer"
                          >
                            {isResetting ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <RotateCcw className="w-3 h-3" />
                            )}
                            <span>↻ Sıfırla</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* 4. SON 24 SAAT GEMİNİ & KOTA HATA LOGLARI */}
        <section className="rounded-2xl bg-[#111827] border border-slate-700/80 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-700/80 flex items-center justify-between gap-2">
            <h2 className="text-sm font-black text-white">
              Son 24 Saat Gemini &amp; Kota Hata Logları ({aiErrors.length})
            </h2>
            <button
              type="button"
              onClick={() => void fetchMonitor()}
              disabled={loading}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700/80 text-slate-100 text-[11px] font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
              <span>↻ Yenile</span>
            </button>
          </div>

          {aiErrors.length === 0 ? (
            <div className="p-6 flex items-center justify-center gap-2 text-xs font-bold text-emerald-300 bg-emerald-500/10">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Son 24 saatte AI veya kota hatası kaydedilmedi.</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-800/80 max-h-96 overflow-y-auto">
              {aiErrors.map((errItem) => (
                <div
                  key={errItem.id}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-slate-900/40"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {renderStatusCodeBadge(errItem.status_code)}
                      <span className="font-mono text-[11px] font-bold text-slate-300">
                        {errItem.event_type}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono uppercase ${
                          errItem.severity === "critical"
                            ? "bg-rose-500/20 text-rose-300"
                            : "bg-amber-500/15 text-amber-300"
                        }`}
                      >
                        {errItem.severity}
                      </span>
                    </div>
                    <p className="text-slate-100 leading-relaxed break-words">
                      {errItem.message}
                    </p>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400 shrink-0">
                    {new Date(errItem.created_at).toLocaleString("tr-TR", {
                      day: "2-digit",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
