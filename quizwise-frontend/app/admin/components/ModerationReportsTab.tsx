"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  ShieldAlert,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Ban,
  XCircle,
  Loader2,
  Flag,
} from "lucide-react";
import { API_BASE } from "../../config";
import { getAuthToken } from "../../context/AuthContext";

export interface ContentReportItem {
  id: string;
  event_id: string | null;
  event_title: string;
  reporter_id: string | null;
  reporter_email: string | null;
  reported_user_id: string | null;
  reported_user_email: string | null;
  category: string;
  severity: "low" | "medium" | "critical" | string;
  details: string | null;
  status: "pending" | "warned" | "cooldown_24h" | "banned" | "dismissed" | string;
  admin_note: string | null;
  created_at: string;
  reported_count: number;
  reporter_count_24h: number;
}

interface ReportsSummary {
  total: number;
  pending: number;
  critical: number;
  warned: number;
  cooldown_24h: number;
  banned: number;
  dismissed: number;
}

interface ModerationReportsTabProps {
  onPendingCountChange?: (count: number) => void;
}

const CATEGORY_LABELS: Record<string, string> = {
  audio_disruption: "Ses / Gürültü",
  off_topic: "Konu Dışı",
  disrespect: "Saygısızlık",
  spam: "Spam / Reklam",
  harassment: "Taciz / Tehdit",
  inappropriate_media: "Uygunsuz Medya",
  other: "Diğer",
};

const STATUS_META: Record<string, { label: string; cls: string }> = {
  pending: {
    label: "Bekliyor",
    cls: "bg-amber-500/20 text-amber-300 border-amber-500/40",
  },
  warned: {
    label: "Uyarıldı",
    cls: "bg-sky-500/20 text-sky-300 border-sky-500/40",
  },
  cooldown_24h: {
    label: "24s Donduruldu",
    cls: "bg-orange-500/20 text-orange-300 border-orange-500/40",
  },
  banned: {
    label: "Kalıcı Ban",
    cls: "bg-rose-500/25 text-rose-200 border-rose-500/50",
  },
  dismissed: {
    label: "Reddedildi",
    cls: "bg-slate-700/40 text-slate-300 border-slate-600/50",
  },
};

const SEVERITY_META: Record<string, { label: string; cls: string }> = {
  low: {
    label: "Düşük",
    cls: "bg-slate-700/50 text-slate-200 border-slate-600/60",
  },
  medium: {
    label: "Orta",
    cls: "bg-amber-500/20 text-amber-200 border-amber-500/40",
  },
  critical: {
    label: "Kritik",
    cls: "bg-rose-600/30 text-rose-100 border-rose-500/60",
  },
};

function formatDateTime(iso: string): string {
  try {
    const dt = new Date(iso);
    if (isNaN(dt.getTime())) return iso || "-";
    return dt.toLocaleString("tr-TR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso || "-";
  }
}

export default function ModerationReportsTab({
  onPendingCountChange,
}: ModerationReportsTabProps) {
  const [items, setItems] = useState<ContentReportItem[]>([]);
  const [summary, setSummary] = useState<ReportsSummary>({
    total: 0,
    pending: 0,
    critical: 0,
    warned: 0,
    cooldown_24h: 0,
    banned: 0,
    dismissed: 0,
  });
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [loading, setLoading] = useState<boolean>(true);
  const [actionKey, setActionKey] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const loadReports = useCallback(
    async (filterVal: string = statusFilter) => {
      const token = getAuthToken();
      if (!token) return;
      setLoading(true);
      try {
        const q = filterVal && filterVal !== "all" ? `?status_filter=${encodeURIComponent(filterVal)}` : "";
        const res = await fetch(`${API_BASE}/api/v1/admin/reports${q}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.detail || `Raporlar alınamadı (${res.status})`);
        }
        const json = await res.json();
        const nextItems: ContentReportItem[] = Array.isArray(json.items) ? json.items : [];
        const nextSummary: ReportsSummary = json.summary || {
          total: nextItems.length,
          pending: 0,
          critical: 0,
          warned: 0,
          cooldown_24h: 0,
          banned: 0,
          dismissed: 0,
        };
        setItems(nextItems);
        setSummary(nextSummary);
        onPendingCountChange?.(nextSummary.pending || 0);
      } catch (err: any) {
        setBanner({ kind: "error", text: err?.message || "Moderasyon listesi yüklenemedi." });
      } finally {
        setLoading(false);
      }
    },
    [statusFilter, onPendingCountChange]
  );

  useEffect(() => {
    void loadReports(statusFilter);
  }, [statusFilter, loadReports]);

  const handleAction = async (
    item: ContentReportItem,
    action: "dismiss" | "warn" | "cooldown_24h" | "ban"
  ) => {
    if (action === "ban") {
      const targetLabel = item.reported_user_email || item.reported_user_id || "bu kullanıcı";
      const ok = window.confirm(
        `DİKKAT: ${targetLabel} hesabı kalıcı olarak askıya alınacak (Ban).\nBu işlemi onaylıyor musunuz?`
      );
      if (!ok) return;
    }

    const token = getAuthToken();
    if (!token) return;
    setActionKey(`${item.id}:${action}`);
    setBanner(null);
    try {
      const res = await fetch(
        `${API_BASE}/api/v1/admin/reports/${encodeURIComponent(item.id)}/action`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ action }),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.detail || `İşlem başarısız (${res.status})`);
      }
      const actionLabels: Record<string, string> = {
        dismiss: "Rapor reddedildi / kapatıldı.",
        warn: "Kullanıcı için uyarı kaydı oluşturuldu.",
        cooldown_24h: "Kullanıcının canlı etkinlik katılımı 24 saat donduruldu.",
        ban: "Hesap kalıcı olarak askıya alındı (Ban).",
      };
      setBanner({ kind: "success", text: actionLabels[action] || "İşlem uygulandı." });
      await loadReports(statusFilter);
    } catch (err: any) {
      setBanner({ kind: "error", text: err?.message || "Aksiyon uygulanamadı." });
    } finally {
      setActionKey(null);
    }
  };

  return (
    <section className="space-y-5">
      {/* Özet Sayaçlar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
        {[
          { key: "all", label: "Toplam", val: summary.total, cls: "border-slate-700 text-white" },
          { key: "pending", label: "Bekleyen", val: summary.pending, cls: "border-amber-500/40 text-amber-300" },
          { key: "critical", label: "Kritik (Açık)", val: summary.critical, cls: "border-rose-500/50 text-rose-300" },
          { key: "warned", label: "Uyarıldı", val: summary.warned, cls: "border-sky-500/40 text-sky-300" },
          { key: "cooldown_24h", label: "24s Donduruldu", val: summary.cooldown_24h, cls: "border-orange-500/40 text-orange-300" },
          { key: "banned", label: "Kalıcı Ban", val: summary.banned, cls: "border-rose-600/50 text-rose-200" },
        ].map((card) => (
          <button
            key={card.key}
            type="button"
            onClick={() => setStatusFilter(card.key)}
            className={`text-left p-3.5 rounded-2xl bg-slate-900/90 border transition cursor-pointer ${
              statusFilter === card.key
                ? `${card.cls} ring-2 ring-indigo-500/40`
                : "border-slate-800 hover:border-slate-700 text-slate-300"
            }`}
          >
            <div className="text-[11px] font-bold text-slate-400">{card.label}</div>
            <div className={`text-xl font-black font-mono mt-0.5 ${card.cls.split(" ").pop()}`}>
              {card.val}
            </div>
          </button>
        ))}
      </div>

      {/* Filtre & Yenileme Barı */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "all", label: "Tümü" },
            { id: "pending", label: "Bekleyen" },
            { id: "critical", label: "Kritik" },
            { id: "warned", label: "Uyarıldı" },
            { id: "cooldown_24h", label: "24s Donduruldu" },
            { id: "banned", label: "Banlandı" },
            { id: "dismissed", label: "Reddedildi" },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                statusFilter === f.id
                  ? "bg-indigo-600 border-indigo-400 text-white"
                  : "bg-slate-900 border-slate-800 text-slate-300 hover:text-white hover:border-slate-700"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => void loadReports(statusFilter)}
          disabled={loading}
          className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Yenile</span>
        </button>
      </div>

      {banner && (
        <div
          className={`px-4 py-3 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
            banner.kind === "success"
              ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-200"
              : "bg-rose-500/15 border-rose-500/40 text-rose-200"
          }`}
        >
          {banner.kind === "success" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {/* Kuyruk Tablosu */}
      <div className="rounded-3xl bg-slate-900/90 border border-slate-800 shadow-xl overflow-hidden">
        {loading && items.length === 0 ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-400 text-xs">
            <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
            <span>Raporlar yükleniyor...</span>
          </div>
        ) : items.length === 0 ? (
          <div className="py-16 px-4 text-center space-y-2">
            <Flag className="w-8 h-8 mx-auto text-slate-600" />
            <p className="text-sm font-bold text-slate-300">Bu filtrede rapor bulunmuyor</p>
            <p className="text-xs text-slate-500">
              Canlı kulüp/etkinlik odalarından gönderilen raporlar burada listelenir.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[980px]">
              <thead className="bg-slate-950 text-slate-400 font-bold uppercase text-[10px] border-b border-slate-800">
                <tr>
                  <th className="px-4 py-3">Tarih</th>
                  <th className="px-3 py-3">Oda</th>
                  <th className="px-3 py-3">Kimden → Kime</th>
                  <th className="px-3 py-3">Kategori / Risk</th>
                  <th className="px-3 py-3">Tekrar Uyarısı</th>
                  <th className="px-3 py-3">Durum</th>
                  <th className="px-4 py-3 text-right">Kademeli Aksiyonlar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 bg-slate-950/40">
                {items.map((item) => {
                  const sevMeta = SEVERITY_META[item.severity] || SEVERITY_META.low;
                  const stMeta = STATUS_META[item.status] || STATUS_META.pending;
                  const isBusy = actionKey?.startsWith(`${item.id}:`) || false;
                  const canSanctionUser = Boolean(item.reported_user_id);

                  return (
                    <tr key={item.id} className="hover:bg-slate-800/35 align-top">
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-300 whitespace-nowrap">
                        {formatDateTime(item.created_at)}
                      </td>

                      <td className="px-3 py-3 max-w-[160px]">
                        <div className="font-bold text-white truncate" title={item.event_title}>
                          {item.event_title}
                        </div>
                        {item.event_id && (
                          <div className="text-[10px] font-mono text-slate-500 truncate">
                            {item.event_id}
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-3 max-w-[200px] space-y-0.5">
                        <div className="text-[11px] text-slate-300 truncate" title={item.reporter_email || item.reporter_id || "Anonim"}>
                          <span className="text-slate-500">Kimden:</span>{" "}
                          {item.reporter_email || item.reporter_id || "Anonim"}
                        </div>
                        <div className="text-[11px] font-semibold text-rose-200 truncate" title={item.reported_user_email || item.reported_user_id || "Genel / Oda"}>
                          <span className="text-slate-500 font-normal">Kime:</span>{" "}
                          {item.reported_user_email || item.reported_user_id || "Genel / Oda"}
                        </div>
                      </td>

                      <td className="px-3 py-3 max-w-[220px] space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-white">
                            {CATEGORY_LABELS[item.category] || item.category}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${sevMeta.cls}`}>
                            {sevMeta.label}
                          </span>
                        </div>
                        {item.details && (
                          <p className="text-[11px] text-slate-400 leading-snug line-clamp-2">
                            {item.details}
                          </p>
                        )}
                      </td>

                      <td className="px-3 py-3 space-y-1 whitespace-nowrap">
                        {item.reported_count > 0 && (
                          <div
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-bold ${
                              item.reported_count >= 3
                                ? "bg-rose-500/20 border-rose-500/50 text-rose-200"
                                : item.reported_count >= 2
                                ? "bg-amber-500/20 border-amber-500/40 text-amber-200"
                                : "bg-slate-800 border-slate-700 text-slate-300"
                            }`}
                          >
                            <ShieldAlert className="w-3 h-3 shrink-0" />
                            <span>{item.reported_count} farklı kişiden</span>
                          </div>
                        )}
                        {item.reporter_count_24h >= 2 && (
                          <div
                            className={`block w-fit px-2 py-0.5 rounded-lg border text-[10px] font-bold ${
                              item.reporter_count_24h >= 4
                                ? "bg-violet-500/25 border-violet-400/50 text-violet-200"
                                : "bg-slate-800 border-slate-700 text-slate-300"
                            }`}
                          >
                            Aynı kişiden {item.reporter_count_24h} rapor (24s)
                          </div>
                        )}
                        {item.reported_count === 0 && item.reporter_count_24h < 2 && (
                          <span className="text-[10px] text-slate-500">—</span>
                        )}
                      </td>

                      <td className="px-3 py-3 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${stMeta.cls}`}>
                          {stMeta.label}
                        </span>
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleAction(item, "dismiss")}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          >
                            <XCircle className="w-3 h-3" />
                            <span>Reddet</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleAction(item, "warn")}
                            className="px-2.5 py-1.5 rounded-lg bg-sky-600/20 hover:bg-sky-600/35 border border-sky-500/40 text-sky-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          >
                            <AlertTriangle className="w-3 h-3" />
                            <span>Uyar</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy || !canSanctionUser}
                            title={
                              canSanctionUser
                                ? "Canlı etkinlik katılımını 24 saat dondur (kelime/okuma açık kalır)"
                                : "Hedef kullanıcı seçilmemiş"
                            }
                            onClick={() => void handleAction(item, "cooldown_24h")}
                            className="px-2.5 py-1.5 rounded-lg bg-amber-600/25 hover:bg-amber-600/40 border border-amber-500/50 text-amber-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          >
                            <Clock className="w-3 h-3" />
                            <span>24s Dondur</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy || !canSanctionUser}
                            title={
                              canSanctionUser
                                ? "Kalıcı hesap askıya alma (onay sorar)"
                                : "Hedef kullanıcı seçilmemiş"
                            }
                            onClick={() => void handleAction(item, "ban")}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-600/85 hover:bg-rose-500 border border-rose-400/50 text-white text-[11px] font-black inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          >
                            <Ban className="w-3 h-3" />
                            <span>Kalıcı Ban</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
