"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ShieldAlert,
  Sparkles,
  Rocket,
  Video,
  Volume2,
  Download,
  Copy,
  Check,
  Users,
  Brain,
  Calendar,
  Plus,
  Trash2,
  Loader2,
  AlertCircle,
  Lock,
  Play,
  MessageSquare,
  Globe2,
  Mic,
  ArrowLeft,
  Zap,
  Terminal,
  Send,
  Link2,
  Landmark,
  TrendingUp,
  Cpu,
  Briefcase,
  Crown,
} from "lucide-react";
import { API_BASE } from "../config";
import { useAuth, getAuthToken } from "../context/AuthContext";

const ADMIN_EMAIL = "bpalaz1@gmail.com";
const MEMORY_STORAGE_KEY = "vocaship_hq_growth_memory";
const LAST_CAMPAIGN_STORAGE_KEY = "vocaship_hq_last_campaign";
const WEBHOOK_URL_STORAGE_KEY = "vocaship_hq_webhook_url";
const LAST_BOARDROOM_STORAGE_KEY = "vocaship_hq_last_boardroom";

type TargetAudience = "students" | "teachers" | "professionals" | "global";
type ChannelType =
  | "all"
  | "reels_tiktok"
  | "linkedin"
  | "teacher_outreach"
  | "product_hunt_reddit";
type StudioLanguage = "tr" | "en";
type StudioTab = "video" | "outreach" | "memory" | "automation" | "boardroom";

interface VideoScriptItem {
  id: string;
  title: string;
  duration_sec: string;
  hook: string;
  voiceover_text: string;
  screen_flow: string[];
  cta: string;
  suggested_voice?: string;
}

interface OutreachMessageItem {
  id: string;
  target_role: string;
  channel_hint: string;
  subject: string;
  message: string;
  follow_up_tip?: string;
}

interface SocialPostItem {
  id: string;
  platform: string;
  headline: string;
  body: string;
  hashtags: string[];
  best_time?: string;
}

interface ActionPlanDay {
  day: string;
  focus: string;
  channel: string;
  deliverable: string;
  metric_to_track: string;
}

interface HqCampaignResult {
  success: boolean;
  source?: string;
  warning?: string | null;
  generated_at?: string;
  params?: {
    target_audience: TargetAudience;
    channel: ChannelType;
    language: StudioLanguage;
    learning_notes?: string | null;
  };
  video_scripts: VideoScriptItem[];
  outreach_messages: OutreachMessageItem[];
  posts: SocialPostItem[];
  action_plan: ActionPlanDay[];
}

interface GrowthMemoryEntry {
  id: string;
  topic: string;
  channel: string;
  resultNote: string;
  createdAt: string;
}

interface DispatchLogItem {
  id: string;
  label: string;
  channel: string;
  ok: boolean;
  statusCode: number;
  dispatchedAt: string;
  note?: string;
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
  language?: StudioLanguage;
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
  ceo: {
    executive_summary: string;
    top_3_priorities: string[];
    risk_watch: string;
  };
}

const VOICE_OPTIONS: Record<StudioLanguage, Array<{ value: string; label: string }>> = {
  tr: [
    { value: "tr-TR-EmelNeural", label: "Emel (Kadın • TR)" },
    { value: "tr-TR-AhmetNeural", label: "Ahmet (Erkek • TR)" },
  ],
  en: [
    { value: "en-US-JennyNeural", label: "Jenny (Female • EN)" },
    { value: "en-US-GuyNeural", label: "Guy (Male • EN)" },
  ],
};

export default function HqGrowthStudioPage() {
  const router = useRouter();
  const { user, isGuest, isLoading, isAuthReady } = useAuth();

  const isAdmin = Boolean(
    user &&
      !isGuest &&
      (String(user.email || "").trim().toLowerCase() === ADMIN_EMAIL ||
        String(user.role || "").trim().toLowerCase() === "admin")
  );

  // Üst Kontrol State'leri
  const [targetAudience, setTargetAudience] = useState<TargetAudience>("students");
  const [channel, setChannel] = useState<ChannelType>("all");
  const [studioLang, setStudioLang] = useState<StudioLanguage>("tr");
  const [selectedVoice, setSelectedVoice] = useState<string>("tr-TR-EmelNeural");
  const [manualLearningNote, setManualLearningNote] = useState<string>("");

  // Kampanya ve Sekme State'leri
  const [activeTab, setActiveTab] = useState<StudioTab>("video");
  const [generating, setGenerating] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [campaign, setCampaign] = useState<HqCampaignResult | null>(null);

  // Kopyalama & Edge-TTS Seslendirme State'leri
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [voiceLoadingMap, setVoiceLoadingMap] = useState<Record<string, boolean>>({});
  const [audioUrlMap, setAudioUrlMap] = useState<Record<string, string>>({});
  const [audioErrorMap, setAudioErrorMap] = useState<Record<string, string>>({});
  const audioUrlMapRef = useRef<Record<string, string>>({});

  // Özel Metin Seslendirme (Tab 1 alt kutu)
  const [customVoiceText, setCustomVoiceText] = useState<string>("");

  // Ajan Performans Hafızası (localStorage: vocaship_hq_growth_memory)
  const [memoryEntries, setMemoryEntries] = useState<GrowthMemoryEntry[]>([]);
  const [memTopic, setMemTopic] = useState<string>("");
  const [memChannel, setMemChannel] = useState<string>("Reels / TikTok");
  const [memResultNote, setMemResultNote] = useState<string>("");

  // Otomasyon & Webhook State'leri
  const [webhookUrl, setWebhookUrl] = useState<string>("");
  const [webhookSavedFlag, setWebhookSavedFlag] = useState<boolean>(false);
  const [dispatchingMap, setDispatchingMap] = useState<Record<string, boolean>>({});
  const [dispatchStatusMap, setDispatchStatusMap] = useState<
    Record<string, { ok: boolean; text: string }>
  >({});
  const [dispatchLogs, setDispatchLogs] = useState<DispatchLogItem[]>([]);

  // Yönetim Kurulu (AI Boardroom) State'leri
  const [founderQuestion, setFounderQuestion] = useState<string>("");
  const [boardLoading, setBoardLoading] = useState<boolean>(false);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [boardReport, setBoardReport] = useState<BoardMeetingReport | null>(null);

  // Dil değişince varsayılan sesi uyarla
  useEffect(() => {
    const validList = VOICE_OPTIONS[studioLang].map((v) => v.value);
    if (!validList.includes(selectedVoice)) {
      setSelectedVoice(validList[0]);
    }
  }, [studioLang, selectedVoice]);

  // localStorage'dan hafıza ve son kampanyayı yükle
  useEffect(() => {
    try {
      const rawMem = localStorage.getItem(MEMORY_STORAGE_KEY);
      if (rawMem) {
        const parsed = JSON.parse(rawMem);
        if (Array.isArray(parsed)) {
          setMemoryEntries(parsed);
        }
      }
      const rawLast = localStorage.getItem(LAST_CAMPAIGN_STORAGE_KEY);
      if (rawLast) {
        const parsedLast = JSON.parse(rawLast);
        if (parsedLast && Array.isArray(parsedLast.video_scripts)) {
          setCampaign(parsedLast);
        }
      }
      const savedWebhook = localStorage.getItem(WEBHOOK_URL_STORAGE_KEY);
      if (savedWebhook) {
        setWebhookUrl(savedWebhook);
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

  // Object URL temizliği
  useEffect(() => {
    audioUrlMapRef.current = audioUrlMap;
  }, [audioUrlMap]);

  useEffect(() => {
    return () => {
      Object.values(audioUrlMapRef.current).forEach((url) => {
        try {
          URL.revokeObjectURL(url);
        } catch {}
      });
    };
  }, []);

  const persistMemory = (next: GrowthMemoryEntry[]) => {
    setMemoryEntries(next);
    try {
      localStorage.setItem(MEMORY_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  };

  const compiledLearningNotes = useMemo(() => {
    const parts: string[] = [];
    if (manualLearningNote.trim()) {
      parts.push(`[Haftalık Manuel Not]\n${manualLearningNote.trim()}`);
    }
    if (memoryEntries.length > 0) {
      const memLines = memoryEntries.slice(0, 12).map((entry, idx) => {
        return `${idx + 1}. [${entry.channel}] ${entry.topic} -> ${entry.resultNote}`;
      });
      parts.push(`[Kayıtlı İçerik Performans Hafızası]\n${memLines.join("\n")}`);
    }
    return parts.join("\n\n").trim();
  }, [manualLearningNote, memoryEntries]);

  const handleCopyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((cur) => (cur === id ? null : cur));
      }, 1800);
    } catch {}
  };

  const handleRunAgentTeam = async () => {
    setErrorMsg(null);
    setGenerating(true);
    try {
      const token = getAuthToken();
      if (!token) {
        setErrorMsg("Admin oturum anahtarı bulunamadı. Lütfen yeniden giriş yapın.");
        return;
      }

      const cleanBase = API_BASE.replace(/\/+$/, "");
      const url = cleanBase.endsWith("/api/v1")
        ? `${cleanBase}/hq/generate-campaign`
        : `${cleanBase}/api/v1/hq/generate-campaign`;

      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          target_audience: targetAudience,
          channel,
          language: studioLang,
          learning_notes: compiledLearningNotes || undefined,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const detail =
          typeof data?.detail === "string"
            ? data.detail
            : data?.detail?.message || "Ajan ekibi çalıştırılamadı.";
        setErrorMsg(detail);
        return;
      }

      setCampaign(data as HqCampaignResult);
      try {
        localStorage.setItem(LAST_CAMPAIGN_STORAGE_KEY, JSON.stringify(data));
      } catch {}
    } catch (err: any) {
      setErrorMsg(err?.message || "Sunucuya bağlanılamadı.");
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateVoiceover = async (
    key: string,
    text: string,
    voiceOverride?: string
  ) => {
    const cleanText = text.trim();
    if (!cleanText) return;

    setVoiceLoadingMap((prev) => ({ ...prev, [key]: true }));
    setAudioErrorMap((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });

    try {
      const token = getAuthToken();
      if (!token) {
        throw new Error("Admin oturum anahtarı bulunamadı.");
      }

      const cleanBase = API_BASE.replace(/\/+$/, "");
      const url = cleanBase.endsWith("/api/v1")
        ? `${cleanBase}/hq/voiceover`
        : `${cleanBase}/api/v1/hq/voiceover`;

      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          text: cleanText,
          voice: voiceOverride || selectedVoice,
          language: studioLang,
          rate: "+0%",
        }),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(
          typeof errJson?.detail === "string"
            ? errJson.detail
            : "MP3 seslendirme üretilemedi."
        );
      }

      const blob = await res.blob();
      const nextObjectUrl = URL.createObjectURL(blob);

      setAudioUrlMap((prev) => {
        if (prev[key]) {
          try {
            URL.revokeObjectURL(prev[key]);
          } catch {}
        }
        return { ...prev, [key]: nextObjectUrl };
      });
    } catch (err: any) {
      setAudioErrorMap((prev) => ({
        ...prev,
        [key]: err?.message || "Seslendirme sırasında hata oluştu.",
      }));
    } finally {
      setVoiceLoadingMap((prev) => ({ ...prev, [key]: false }));
    }
  };

  const handleDownloadAudio = (key: string, fileSlug: string) => {
    const objectUrl = audioUrlMap[key];
    if (!objectUrl) return;
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = `${fileSlug}.mp3`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleAddMemoryEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!memTopic.trim() || !memResultNote.trim()) return;
    const entry: GrowthMemoryEntry = {
      id: `mem-${Date.now()}`,
      topic: memTopic.trim(),
      channel: memChannel,
      resultNote: memResultNote.trim(),
      createdAt: new Date().toISOString(),
    };
    persistMemory([entry, ...memoryEntries]);
    setMemTopic("");
    setMemResultNote("");
  };

  const handleDeleteMemoryEntry = (id: string) => {
    persistMemory(memoryEntries.filter((m) => m.id !== id));
  };

  const handleSaveWebhookUrl = (nextUrl: string) => {
    setWebhookUrl(nextUrl);
    try {
      const cleaned = nextUrl.trim();
      if (cleaned) {
        localStorage.setItem(WEBHOOK_URL_STORAGE_KEY, cleaned);
      } else {
        localStorage.removeItem(WEBHOOK_URL_STORAGE_KEY);
      }
      setWebhookSavedFlag(true);
      setTimeout(() => setWebhookSavedFlag(false), 1800);
    } catch {}
  };

  const handleDispatchWebhook = async (
    key: string,
    label: string,
    payload: {
      hook: string;
      voiceover_text: string;
      cta: string;
      channel: string;
      language: string;
      title?: string;
      kind?: string;
      hashtags?: string[];
    }
  ) => {
    setDispatchingMap((prev) => ({ ...prev, [key]: true }));
    setDispatchStatusMap((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });

    try {
      const token = getAuthToken();
      if (!token) {
        throw new Error("Admin oturum anahtarı bulunamadı.");
      }

      const cleanBase = API_BASE.replace(/\/+$/, "");
      const url = cleanBase.endsWith("/api/v1")
        ? `${cleanBase}/hq/dispatch-webhook`
        : `${cleanBase}/api/v1/hq/dispatch-webhook`;

      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          webhook_url: webhookUrl.trim() || undefined,
          payload: {
            ...payload,
            timestamp: new Date().toISOString(),
          },
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errText =
          typeof data?.detail === "string"
            ? data.detail
            : "Webhook gönderilemedi. Otomasyon sekmesinden URL girin.";
        setDispatchStatusMap((prev) => ({
          ...prev,
          [key]: { ok: false, text: errText },
        }));
        setDispatchLogs((prev) =>
          [
            {
              id: `log-${Date.now()}`,
              label,
              channel: payload.channel,
              ok: false,
              statusCode: res.status,
              dispatchedAt: new Date().toISOString(),
              note: errText,
            },
            ...prev,
          ].slice(0, 15)
        );
        return;
      }

      const isOk = Boolean(data?.ok);
      const statusCode = Number(data?.status_code || res.status);
      const msg = isOk
        ? `Otomasyona gönderildi (HTTP ${statusCode})`
        : `Webhook yanıt verdi (HTTP ${statusCode})`;

      setDispatchStatusMap((prev) => ({
        ...prev,
        [key]: { ok: isOk, text: msg },
      }));
      setDispatchLogs((prev) =>
        [
          {
            id: `log-${Date.now()}`,
            label,
            channel: payload.channel,
            ok: isOk,
            statusCode,
            dispatchedAt: data?.dispatched_at || new Date().toISOString(),
            note: data?.response_preview || undefined,
          },
          ...prev,
        ].slice(0, 15)
      );
    } catch (err: any) {
      const msg = err?.message || "Otomasyon bağlantısı başarısız.";
      setDispatchStatusMap((prev) => ({
        ...prev,
        [key]: { ok: false, text: msg },
      }));
    } finally {
      setDispatchingMap((prev) => ({ ...prev, [key]: false }));
    }
  };

  const handleRunBoardMeeting = async () => {
    setBoardError(null);
    setBoardLoading(true);
    try {
      const token = getAuthToken();
      if (!token) {
        setBoardError("Admin oturum anahtarı bulunamadı. Lütfen yeniden giriş yapın.");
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
          language: studioLang,
          founder_question: founderQuestion.trim() || undefined,
          growth_memory_notes: compiledLearningNotes || undefined,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const detail =
          typeof data?.detail === "string"
            ? data.detail
            : data?.detail?.message || "Yönetim Kurulu toplantısı çalıştırılamadı.";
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

  const buildBoardMarkdownSummary = (report: BoardMeetingReport): string => {
    const m = report.metrics_snapshot;
    const lines = [
      `# VocaShip Yönetim Kurulu Raporu`,
      `Metrikler: Toplam ${m.total_users} | PRO ${m.pro_users} | Ücretsiz ${m.free_users} | Aktif Sınıf ${m.active_classes} | Risk ${m.risk_level}`,
      "",
      `## CEO Özet`,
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
    ];
    return lines.join("\n");
  };

  const sampleScript = campaign?.video_scripts?.[0];
  const ffmpegWithVideoCmd = useMemo(() => {
    const hookVal = (sampleScript?.hook || "İngilizce kelimeleri 3 günde unutma!").replace(/"/g, '\\"');
    const ctaVal = (sampleScript?.cta || "vocaship.com").replace(/"/g, '\\"');
    return `python scripts/make_reel.py --audio vocaship-script-1.mp3 --video ekran_kaydi.mp4 --hook "${hookVal}" --cta "${ctaVal}" --out vocaship_reel_1.mp4`;
  }, [sampleScript]);

  const ffmpegAudioOnlyCmd = useMemo(() => {
    const hookVal = (sampleScript?.hook || "İngilizce kelimeleri 3 günde unutma!").replace(/"/g, '\\"');
    const ctaVal = (sampleScript?.cta || "vocaship.com").replace(/"/g, '\\"');
    return `python scripts/make_reel.py --audio vocaship-script-1.mp3 --hook "${hookVal}" --cta "${ctaVal}" --out vocaship_reel_canvas.mp4`;
  }, [sampleScript]);

  // Yükleniyor durumu
  if (isLoading || !isAuthReady) {
    return (
      <div
        data-theme-preserve="dark"
        className="min-h-[calc(100vh-64px)] bg-[#070A12] text-slate-200 flex items-center justify-center p-6"
      >
        <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-300">
          <Loader2 className="w-5 h-5 animate-spin text-indigo-400" />
          <span>Yetki doğrulanıyor...</span>
        </div>
      </div>
    );
  }

  // Yetkisiz Erişim Ekranı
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
            Bu stüdyo yalnızca VocaShip sistem yöneticisinin erişimine açıktır.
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

  return (
    <div
      data-theme-preserve="dark"
      className="min-h-[calc(100vh-64px)] bg-[#070A12] text-slate-100 py-5 px-4 sm:px-6 lg:px-8"
    >
      <div className="max-w-7xl mx-auto space-y-5">
        {/* ÜST BAŞLIK */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-500 to-emerald-500 flex items-center justify-center text-white shadow-lg shadow-indigo-600/25">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white">
                  VocaShip HQ • AI Büyüme & Medya Stüdyosu
                </h1>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[10px] font-mono font-bold">
                  <Lock className="w-3 h-3" />
                  ADMIN HQ
                </span>
              </div>
              <p className="text-xs text-slate-300">
                Çekimsiz Reels/Shorts senaryoları, Edge-TTS MP3 seslendirme, eğitmen davetleri ve öğrenen büyüme hafızası
              </p>
            </div>
          </div>

          {campaign?.generated_at && (
            <div className="text-[11px] font-mono text-slate-300 px-3 py-1.5 rounded-xl bg-[#0F172A] border border-slate-700/80">
              Son üretim:{" "}
              <span className="text-emerald-300 font-bold">
                {new Date(campaign.generated_at).toLocaleTimeString("tr-TR", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
              {campaign.source ? ` • ${campaign.source}` : ""}
            </div>
          )}
        </header>

        {/* ÜST KONTROL ÇUBUĞU */}
        <section className="rounded-3xl bg-[#0F172A] border border-slate-700/80 p-4 sm:p-5 space-y-4 shadow-xl">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Hedef Kitle */}
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-indigo-400" />
                <span>Hedef Kitle</span>
              </label>
              <select
                value={targetAudience}
                onChange={(e) => setTargetAudience(e.target.value as TargetAudience)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-900/70 border border-slate-700/80 focus:border-indigo-500 text-xs font-bold text-slate-100 outline-none"
              >
                <option value="students">Öğrenciler (Students)</option>
                <option value="teachers">Dil Eğitmenleri (Teachers)</option>
                <option value="professionals">Profesyoneller (Professionals)</option>
                <option value="global">Global Kitle (Global)</option>
              </select>
            </div>

            {/* Kanal */}
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                <Globe2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>Kanal Odağı</span>
              </label>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as ChannelType)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-900/70 border border-slate-700/80 focus:border-indigo-500 text-xs font-bold text-slate-100 outline-none"
              >
                <option value="all">Tüm Kanallar (Tam Paket)</option>
                <option value="reels_tiktok">Reels / TikTok / Shorts</option>
                <option value="linkedin">LinkedIn</option>
                <option value="teacher_outreach">Eğitmen Daveti (DM)</option>
                <option value="product_hunt_reddit">Product Hunt / Reddit</option>
              </select>
            </div>

            {/* Dil */}
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
                <span>İçerik Dili</span>
              </label>
              <select
                value={studioLang}
                onChange={(e) => setStudioLang(e.target.value as StudioLanguage)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-900/70 border border-slate-700/80 focus:border-indigo-500 text-xs font-bold text-slate-100 outline-none"
              >
                <option value="tr">Türkçe (TR)</option>
                <option value="en">English (EN)</option>
              </select>
            </div>

            {/* Edge-TTS Ses Seçici */}
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                <Mic className="w-3.5 h-3.5 text-amber-400" />
                <span>Edge-TTS Sesi</span>
              </label>
              <select
                value={selectedVoice}
                onChange={(e) => setSelectedVoice(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-900/70 border border-slate-700/80 focus:border-indigo-500 text-xs font-bold text-slate-100 outline-none"
              >
                {VOICE_OPTIONS[studioLang].map((v) => (
                  <option key={v.value} value={v.value}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Öğrenme Notu + Çalıştır Butonu */}
          <div className="flex flex-col lg:flex-row items-stretch lg:items-end gap-3">
            <div className="flex-1 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Brain className="w-3.5 h-3.5 text-violet-400" />
                  <span>Ajanlara Önceki Haftadan Not (Öğrenme Girdisi)</span>
                </label>
                {memoryEntries.length > 0 && (
                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-violet-500/15 border border-violet-500/35 text-violet-300">
                    +{memoryEntries.length} hafıza kaydı otomatik beslenecek
                  </span>
                )}
              </div>
              <textarea
                rows={2}
                value={manualLearningNote}
                onChange={(e) => setManualLearningNote(e.target.value)}
                placeholder="Örn: Geçen hafta 'Anlıyorum ama konuşamıyorum' kancası 4.2K izlendi; eğitmen DM'lerinde %88 hakediş vurgusu en yüksek yanıtı aldı..."
                className="w-full px-3.5 py-2 rounded-xl bg-slate-900/70 border border-slate-700/80 focus:border-indigo-500 text-xs text-slate-100 placeholder-slate-400 outline-none resize-none"
              />
            </div>

            <button
              type="button"
              disabled={generating}
              onClick={() => void handleRunAgentTeam()}
              className="lg:w-64 py-3.5 px-5 rounded-2xl bg-gradient-to-r from-indigo-600 via-violet-600 to-emerald-600 hover:from-indigo-500 hover:via-violet-500 hover:to-emerald-500 disabled:opacity-50 text-white font-black text-sm shadow-lg shadow-indigo-600/25 flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.99] shrink-0"
            >
              {generating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>4 Ajan Üretiyor...</span>
                </>
              ) : (
                <>
                  <Rocket className="w-4 h-4" />
                  <span>Ajan Ekibini Çalıştır</span>
                </>
              )}
            </button>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {campaign?.warning && (
            <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-200 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{campaign.warning}</span>
            </div>
          )}
        </section>

        {/* 4 SEKMELİ ÇALIŞMA ALANI */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-700/80 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab("video")}
            className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-black flex items-center gap-2 transition cursor-pointer ${
              activeTab === "video"
                ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/25"
                : "bg-[#0F172A] border border-slate-700/80 text-slate-200 hover:text-white"
            }`}
          >
            <Video className="w-4 h-4" />
            <span>🎬 Video & Ses Stüdyosu</span>
            {campaign?.video_scripts?.length ? (
              <span className="px-1.5 py-0.5 rounded-full bg-white/15 text-[10px] font-mono">
                {campaign.video_scripts.length}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("outreach")}
            className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-black flex items-center gap-2 transition cursor-pointer ${
              activeTab === "outreach"
                ? "bg-emerald-600 text-white shadow-md shadow-emerald-600/25"
                : "bg-[#0F172A] border border-slate-700/80 text-slate-200 hover:text-white"
            }`}
          >
            <Users className="w-4 h-4" />
            <span>🤝 Eğitmen Davet & Postlar</span>
            {campaign ? (
              <span className="px-1.5 py-0.5 rounded-full bg-white/15 text-[10px] font-mono">
                {(campaign.outreach_messages?.length || 0) + (campaign.posts?.length || 0)}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("memory")}
            className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-black flex items-center gap-2 transition cursor-pointer ${
              activeTab === "memory"
                ? "bg-violet-600 text-white shadow-md shadow-violet-600/25"
                : "bg-[#0F172A] border border-slate-700/80 text-slate-200 hover:text-white"
            }`}
          >
            <Brain className="w-4 h-4" />
            <span>🧠 Ajan Hafızası & Plan</span>
            <span className="px-1.5 py-0.5 rounded-full bg-white/15 text-[10px] font-mono">
              {memoryEntries.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("automation")}
            className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-black flex items-center gap-2 transition cursor-pointer ${
              activeTab === "automation"
                ? "bg-amber-500 text-slate-950 shadow-md shadow-amber-500/25"
                : "bg-[#0F172A] border border-slate-700/80 text-slate-200 hover:text-white"
            }`}
          >
            <Zap className="w-4 h-4" />
            <span>⚡ Otomasyon & Yayın</span>
            {webhookUrl.trim() ? (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                  activeTab === "automation"
                    ? "bg-slate-950/20 text-slate-950"
                    : "bg-emerald-500/20 text-emerald-300"
                }`}
              >
                Bağlı
              </span>
            ) : null}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("boardroom")}
            className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-black flex items-center gap-2 transition cursor-pointer ${
              activeTab === "boardroom"
                ? "bg-gradient-to-r from-indigo-600 to-fuchsia-600 text-white shadow-md shadow-fuchsia-600/25"
                : "bg-[#0F172A] border border-slate-700/80 text-slate-200 hover:text-white"
            }`}
          >
            <Landmark className="w-4 h-4" />
            <span>🏛️ Yönetim Kurulu</span>
            {boardReport?.metrics_snapshot?.risk_level ? (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                  boardReport.metrics_snapshot.risk_level === "HIGH"
                    ? "bg-rose-500/25 text-rose-200"
                    : boardReport.metrics_snapshot.risk_level === "MEDIUM"
                    ? "bg-amber-500/25 text-amber-200"
                    : "bg-emerald-500/25 text-emerald-200"
                }`}
              >
                {boardReport.metrics_snapshot.risk_level}
              </span>
            ) : null}
          </button>
        </div>

        {/* SEKME 1: VIDEO & SES STÜDYOSU */}
        {activeTab === "video" && (
          <div className="space-y-5">
            {!campaign ? (
              <div className="rounded-3xl bg-[#0F172A] border border-dashed border-slate-700/80 p-10 text-center space-y-2">
                <Video className="w-8 h-8 text-indigo-400 mx-auto" />
                <h2 className="text-base font-black text-white">Henüz kampanya üretilmedi</h2>
                <p className="text-xs text-slate-300 max-w-md mx-auto">
                  Yukarıdan hedef kitle, kanal ve dili seçip <strong>Ajan Ekibini Çalıştır</strong> butonuna bastığında 3 adet çekimsiz Reels/Shorts senaryosu burada hazırlanır.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {campaign.video_scripts.map((script, idx) => {
                  const key = script.id || `script-${idx + 1}`;
                  const isVoiceLoading = Boolean(voiceLoadingMap[key]);
                  const audioUrl = audioUrlMap[key];
                  const audioErr = audioErrorMap[key];

                  return (
                    <article
                      key={key}
                      className="rounded-3xl bg-[#0F172A] border border-slate-700/80 p-5 flex flex-col justify-between gap-4 shadow-lg"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <span className="px-2.5 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-500/35 text-indigo-300 text-[10px] font-mono font-bold">
                            REEL #{idx + 1} • {script.duration_sec}
                          </span>
                          <span className="text-[10px] font-mono text-slate-300">
                            {selectedVoice}
                          </span>
                        </div>

                        <h3 className="text-base font-black text-white leading-snug">
                          {script.title}
                        </h3>

                        <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/35 space-y-1">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                            Hook (İlk 2 Saniye)
                          </div>
                          <p className="text-xs font-bold text-amber-100 leading-relaxed">
                            “{script.hook}”
                          </p>
                        </div>

                        <div className="p-3 rounded-2xl bg-slate-900/70 border border-slate-700/80 space-y-1">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
                            Seslendirme Metni (Edge-TTS Ready)
                          </div>
                          <p className="text-xs text-slate-100 leading-relaxed whitespace-pre-line">
                            {script.voiceover_text}
                          </p>
                        </div>

                        {script.screen_flow?.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="text-[10px] uppercase text-slate-400 font-semibold tracking-wider">
                              Ekran Kaydı Akışı
                            </div>
                            <ul className="space-y-1 text-[11px] text-slate-200">
                              {script.screen_flow.map((step, sIdx) => (
                                <li
                                  key={sIdx}
                                  className="px-2.5 py-1.5 rounded-lg bg-slate-900/70 border border-slate-700/80 text-slate-200"
                                >
                                  {step}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        <div className="text-[11px] font-semibold text-indigo-200 bg-indigo-500/15 border border-indigo-500/35 rounded-xl px-3 py-2">
                          CTA: {script.cta}
                        </div>
                      </div>

                      {/* Aksiyonlar & Ses Oynatıcı */}
                      <div className="space-y-2.5 pt-2 border-t border-slate-700/80">
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopyText(key, script.voiceover_text)
                            }
                            className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
                          >
                            {copiedId === key ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                                <span>Kopyalandı</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Metni Kopyala</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={isVoiceLoading}
                            onClick={() =>
                              void handleGenerateVoiceover(
                                key,
                                script.voiceover_text,
                                selectedVoice
                              )
                            }
                            className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer"
                          >
                            {isVoiceLoading ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>Üretiliyor...</span>
                              </>
                            ) : (
                              <>
                                <Volume2 className="w-3.5 h-3.5" />
                                <span>MP3 Seslendir</span>
                              </>
                            )}
                          </button>
                        </div>

                        <button
                          type="button"
                          disabled={Boolean(dispatchingMap[key])}
                          onClick={() =>
                            void handleDispatchWebhook(key, script.title, {
                              hook: script.hook,
                              voiceover_text: script.voiceover_text,
                              cta: script.cta || "vocaship.com",
                              channel: "reels_tiktok",
                              language: studioLang,
                              title: script.title,
                              kind: "video_script",
                            })
                          }
                          className="w-full py-2 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 disabled:opacity-50 text-amber-300 text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer"
                        >
                          {dispatchingMap[key] ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Gönderiliyor...</span>
                            </>
                          ) : (
                            <>
                              <Zap className="w-3.5 h-3.5" />
                              <span>Otomasyona Gönder</span>
                            </>
                          )}
                        </button>

                        {dispatchStatusMap[key] && (
                          <p
                            className={`text-[11px] font-semibold rounded-lg px-2.5 py-1.5 border ${
                              dispatchStatusMap[key].ok
                                ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                                : "bg-rose-500/15 border-rose-500/35 text-rose-300"
                            }`}
                          >
                            {dispatchStatusMap[key].text}
                          </p>
                        )}

                        {audioErr && (
                          <p className="text-[11px] font-semibold text-rose-300 bg-rose-500/15 border border-rose-500/35 rounded-lg px-2.5 py-1.5">
                            {audioErr}
                          </p>
                        )}

                        {audioUrl && (
                          <div className="p-2.5 rounded-xl bg-[#070A12] border border-emerald-500/35 space-y-2">
                            <audio
                              controls
                              src={audioUrl}
                              className="w-full h-8"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                handleDownloadAudio(key, `vocaship-${key}`)
                              }
                              className="w-full py-1.5 px-3 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-[11px] font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>MP3 Olarak İndir</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {/* Hızlı Serbest Edge-TTS Kutusu */}
            <section className="rounded-3xl bg-[#0F172A] border border-slate-700/80 p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs sm:text-sm font-black text-white flex items-center gap-2">
                  <Play className="w-4 h-4 text-emerald-400" />
                  <span>Hızlı Serbest Metin Seslendirme (Edge-TTS MP3)</span>
                </h3>
                <span className="text-[11px] font-mono text-slate-300">
                  Aktif Ses: {selectedVoice}
                </span>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <textarea
                  rows={2}
                  value={customVoiceText}
                  onChange={(e) => setCustomVoiceText(e.target.value)}
                  placeholder="Kendi düzenlediğin herhangi bir video metnini buraya yapıştır ve anında MP3 seslendirme al..."
                  className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-900/70 border border-slate-700/80 focus:border-emerald-500 text-xs text-slate-100 placeholder-slate-400 outline-none resize-none"
                />
                <button
                  type="button"
                  disabled={
                    Boolean(voiceLoadingMap["custom-tts"]) || !customVoiceText.trim()
                  }
                  onClick={() =>
                    void handleGenerateVoiceover(
                      "custom-tts",
                      customVoiceText,
                      selectedVoice
                    )
                  }
                  className="sm:w-48 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-xs font-black flex items-center justify-center gap-2 transition cursor-pointer shrink-0"
                >
                  {voiceLoadingMap["custom-tts"] ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Hazırlanıyor...</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-4 h-4" />
                      <span>MP3 Üret</span>
                    </>
                  )}
                </button>
              </div>

              {audioErrorMap["custom-tts"] && (
                <p className="text-xs text-rose-300 font-semibold">
                  {audioErrorMap["custom-tts"]}
                </p>
              )}

              {audioUrlMap["custom-tts"] && (
                <div className="flex flex-col sm:flex-row items-center gap-3 p-3 rounded-xl bg-[#070A12] border border-emerald-500/35">
                  <audio
                    controls
                    src={audioUrlMap["custom-tts"]}
                    className="w-full sm:flex-1 h-9"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      handleDownloadAudio("custom-tts", "vocaship-custom-voiceover")
                    }
                    className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>MP3 İndir</span>
                  </button>
                </div>
              )}
            </section>
          </div>
        )}

        {/* SEKME 2: EĞİTMEN DAVET & POSTLAR */}
        {activeTab === "outreach" && (
          <div className="space-y-5">
            {!campaign ? (
              <div className="rounded-3xl bg-[#0F172A] border border-dashed border-slate-700/80 p-10 text-center space-y-2">
                <Users className="w-8 h-8 text-emerald-400 mx-auto" />
                <h2 className="text-base font-black text-white">Henüz davet mesajı veya post yok</h2>
                <p className="text-xs text-slate-300">
                  Yukarıdan <strong>Ajan Ekibini Çalıştır</strong> butonuna bastığında eğitmen DM&apos;leri, LinkedIn postu ve Product Hunt/Reddit taslağı burada oluşur.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Sol: Eğitmen & Topluluk Davet Mesajları */}
                <div className="space-y-4">
                  <h2 className="text-sm font-semibold text-emerald-300 uppercase tracking-wider">
                    Eğitmen & Topluluk Davet Mesajları ({campaign.outreach_messages.length})
                  </h2>
                  {campaign.outreach_messages.map((msg, idx) => {
                    const key = msg.id || `outreach-${idx + 1}`;
                    return (
                      <div
                        key={key}
                        className="rounded-3xl bg-[#0F172A] border border-slate-700/80 p-5 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-black text-white">
                            {msg.target_role}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[10px] font-mono font-bold">
                            {msg.channel_hint}
                          </span>
                        </div>

                        {msg.subject && (
                          <div className="text-[11px] text-slate-200 font-semibold">
                            <span className="text-slate-400 font-semibold">Konu: </span>
                            {msg.subject}
                          </div>
                        )}

                        <div className="p-3.5 rounded-2xl bg-slate-900/70 border border-slate-700/80 text-xs text-slate-100 leading-relaxed whitespace-pre-line">
                          {msg.message}
                        </div>

                        {msg.follow_up_tip && (
                          <p className="text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2">
                            💡 Takip İpucu: {msg.follow_up_tip}
                          </p>
                        )}

                        <button
                          type="button"
                          onClick={() => void handleCopyText(key, msg.message)}
                          className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
                        >
                          {copiedId === key ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                              <span>Mesaj Kopyalandı</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Mesajı Kopyala</span>
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Sağ: LinkedIn & Product Hunt / Reddit Postları */}
                <div className="space-y-4">
                  <h2 className="text-sm font-semibold text-indigo-300 uppercase tracking-wider">
                    Sosyal & Lansman Postları ({campaign.posts.length})
                  </h2>
                  {campaign.posts.map((post, idx) => {
                    const key = post.id || `post-${idx + 1}`;
                    const fullCopy = [
                      post.headline,
                      "",
                      post.body,
                      post.hashtags?.length ? `\n${post.hashtags.join(" ")}` : "",
                    ]
                      .filter((v) => v !== undefined)
                      .join("\n")
                      .trim();

                    return (
                      <div
                        key={key}
                        className="rounded-3xl bg-[#0F172A] border border-slate-700/80 p-5 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="px-2.5 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-500/35 text-indigo-300 text-[10px] font-mono font-bold">
                            {post.platform}
                          </span>
                          {post.best_time && (
                            <span className="text-[10px] text-slate-300 font-mono">
                              ⏰ {post.best_time}
                            </span>
                          )}
                        </div>

                        <h3 className="text-sm font-black text-white">
                          {post.headline}
                        </h3>

                        <div className="p-3.5 rounded-2xl bg-slate-900/70 border border-slate-700/80 text-xs text-slate-100 leading-relaxed whitespace-pre-line">
                          {post.body}
                        </div>

                        {post.hashtags?.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {post.hashtags.map((tag, tIdx) => (
                              <span
                                key={tIdx}
                                className="px-2 py-0.5 rounded-md bg-slate-800 text-indigo-300 text-[11px] font-mono"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => void handleCopyText(key, fullCopy)}
                            className="py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
                          >
                            {copiedId === key ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-300" />
                                <span>Post Kopyalandı</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Postu Kopyala</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={Boolean(dispatchingMap[key])}
                            onClick={() =>
                              void handleDispatchWebhook(key, post.headline, {
                                hook: post.headline,
                                voiceover_text: fullCopy,
                                cta: "vocaship.com",
                                channel: post.platform.toLowerCase().includes("linkedin")
                                  ? "linkedin"
                                  : "product_hunt_reddit",
                                language: studioLang,
                                title: post.headline,
                                kind: "social_post",
                                hashtags: post.hashtags,
                              })
                            }
                            className="py-2.5 px-4 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 disabled:opacity-50 text-amber-300 text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer"
                          >
                            {dispatchingMap[key] ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>Gönderiliyor...</span>
                              </>
                            ) : (
                              <>
                                <Zap className="w-3.5 h-3.5" />
                                <span>Otomasyona Gönder</span>
                              </>
                            )}
                          </button>
                        </div>

                        {dispatchStatusMap[key] && (
                          <p
                            className={`text-[11px] font-semibold rounded-lg px-2.5 py-1.5 border ${
                              dispatchStatusMap[key].ok
                                ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                                : "bg-rose-500/15 border-rose-500/35 text-rose-300"
                            }`}
                          >
                            {dispatchStatusMap[key].text}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* SEKME 3: AJAN HAFIZASI & 7 GÜNLÜK PLAN */}
        {activeTab === "memory" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Sol 7 sütun: 7 Günlük Aksiyon Planı */}
            <section className="lg:col-span-7 rounded-3xl bg-[#0F172A] border border-slate-700/80 p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-black text-white flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-indigo-400" />
                  <span>7 Günlük Uygulanabilir Büyüme Planı</span>
                </h2>
                {campaign?.action_plan?.length ? (
                  <button
                    type="button"
                    onClick={() => {
                      const planText = campaign.action_plan
                        .map(
                          (d) =>
                            `${d.day} | ${d.channel} | ${d.focus}: ${d.deliverable} (Metrik: ${d.metric_to_track})`
                        )
                        .join("\n");
                      void handleCopyText("plan-7d", planText);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedId === "plan-7d" ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Kopyalandı</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Planı Kopyala</span>
                      </>
                    )}
                  </button>
                ) : null}
              </div>

              {!campaign?.action_plan?.length ? (
                <div className="p-8 rounded-2xl bg-slate-900/70 border border-dashed border-slate-700/80 text-center text-xs text-slate-300">
                  7 günlük aksiyon tablosunu oluşturmak için yukarıdan <strong>Ajan Ekibini Çalıştır</strong> butonuna basın.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-700/80 text-[10px] uppercase font-semibold tracking-wider text-slate-400">
                        <th className="py-2.5 pr-3">Gün</th>
                        <th className="py-2.5 pr-3">Kanal</th>
                        <th className="py-2.5 pr-3">Odak & Çıktı</th>
                        <th className="py-2.5">Metrik</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-700/60">
                      {campaign.action_plan.map((item, idx) => (
                        <tr key={idx} className="hover:bg-slate-900/60 align-top">
                          <td className="py-3 pr-3 font-mono font-black text-indigo-300 whitespace-nowrap">
                            {item.day}
                          </td>
                          <td className="py-3 pr-3 whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded-md bg-slate-800 text-slate-100 text-[10px] font-bold">
                              {item.channel}
                            </span>
                          </td>
                          <td className="py-3 pr-3 space-y-0.5">
                            <div className="font-bold text-slate-100">{item.focus}</div>
                            <div className="text-[11px] text-slate-200">
                              {item.deliverable}
                            </div>
                          </td>
                          <td className="py-3 text-[11px] text-emerald-300 font-semibold">
                            {item.metric_to_track}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Sağ 5 sütun: Öğrenen Performans Hafızası (growth_memory) */}
            <section className="lg:col-span-5 rounded-3xl bg-[#0F172A] border border-slate-700/80 p-5 space-y-4">
              <div className="space-y-1">
                <h2 className="text-sm font-black text-white flex items-center gap-2">
                  <Brain className="w-4 h-4 text-violet-400" />
                  <span>İçerik Performans Hafızası (growth_memory)</span>
                </h2>
                <p className="text-[11px] text-slate-300">
                  Buraya eklediğin her performans notu <code className="text-violet-300">localStorage</code>&apos;da saklanır ve bir sonraki ajan üretiminde otomatik olarak <code className="text-slate-100">learning_notes</code> girdisine beslenir.
                </p>
              </div>

              <form
                onSubmit={handleAddMemoryEntry}
                className="p-3.5 rounded-2xl bg-slate-900/70 border border-slate-700/80 space-y-2.5"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={memTopic}
                    onChange={(e) => setMemTopic(e.target.value)}
                    placeholder="Konu / Hook (Örn: Odak Modu Reel)"
                    className="px-3 py-2 rounded-xl bg-[#0F172A] border border-slate-700/80 focus:border-violet-500 text-xs text-slate-100 placeholder-slate-400 outline-none"
                  />
                  <select
                    value={memChannel}
                    onChange={(e) => setMemChannel(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-[#0F172A] border border-slate-700/80 focus:border-violet-500 text-xs font-bold text-slate-100 outline-none"
                  >
                    <option value="Reels / TikTok">Reels / TikTok</option>
                    <option value="YouTube Shorts">YouTube Shorts</option>
                    <option value="LinkedIn">LinkedIn</option>
                    <option value="Eğitmen DM">Eğitmen DM</option>
                    <option value="Product Hunt / Reddit">Product Hunt / Reddit</option>
                  </select>
                </div>

                <textarea
                  rows={2}
                  value={memResultNote}
                  onChange={(e) => setMemResultNote(e.target.value)}
                  placeholder="Sonuç & çıkarılan ders (Örn: 6.4K izlenme, 92 kayıt; 2. saniyede ürün ekranı açılınca tutunma 2 kat arttı)"
                  className="w-full px-3 py-2 rounded-xl bg-[#0F172A] border border-slate-700/80 focus:border-violet-500 text-xs text-slate-100 placeholder-slate-400 outline-none resize-none"
                />

                <button
                  type="submit"
                  disabled={!memTopic.trim() || !memResultNote.trim()}
                  className="w-full py-2 px-3 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-45 text-white text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Hafızaya Kaydet</span>
                </button>
              </form>

              <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                {memoryEntries.length === 0 ? (
                  <div className="p-6 rounded-2xl bg-slate-900/70 border border-dashed border-slate-700/80 text-center text-xs text-slate-300">
                    Henüz performans kaydı yok. Yayınladığın içeriklerin sonuçlarını ekleyerek ajan ekibini eğit.
                  </div>
                ) : (
                  memoryEntries.map((entry) => (
                    <div
                      key={entry.id}
                      className="p-3 rounded-2xl bg-slate-900/70 border border-slate-700/80 flex items-start justify-between gap-2.5"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-md bg-violet-500/15 border border-violet-500/35 text-violet-300 text-[10px] font-bold">
                            {entry.channel}
                          </span>
                          <span className="text-xs font-bold text-slate-100 truncate">
                            {entry.topic}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-200 leading-relaxed">
                          {entry.resultNote}
                        </p>
                        <div className="text-[10px] font-mono text-slate-400">
                          {new Date(entry.createdAt).toLocaleDateString("tr-TR", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteMemoryEntry(entry.id)}
                        title="Kaydı Sil"
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 transition cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        )}

        {/* SEKME 4: OTOMASYON & YAYIN (n8n / Make.com + Yerel FFmpeg Şablonu) */}
        {activeTab === "automation" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Sol 7 sütun: Webhook Ayarları & Gönderim Günlüğü */}
            <section className="lg:col-span-7 rounded-3xl bg-[#0F172A] border border-slate-700/80 p-5 space-y-4">
              <div className="space-y-1">
                <h2 className="text-sm font-black text-white flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-amber-400" />
                  <span>n8n / Make.com Webhook Bağlantısı</span>
                </h2>
                <p className="text-[11px] text-slate-300">
                  Kendi n8n veya Make.com webhook URL&apos;ini buraya kaydet (<code className="text-amber-300">vocaship_hq_webhook_url</code>). Boş bırakırsan backend&apos;deki <code className="text-slate-100">HQ_AUTOMATION_WEBHOOK_URL</code> ortam değişkeni kullanılır.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-700/80 space-y-3">
                <label className="text-[11px] font-semibold tracking-wider text-slate-300 block">
                  Otomasyon Webhook URL (POST)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    placeholder="https://hook.eu2.make.com/... veya https://n8n.domain.com/webhook/..."
                    className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#0F172A] border border-slate-700/80 focus:border-amber-500 text-xs font-mono text-slate-100 placeholder-slate-400 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleSaveWebhookUrl(webhookUrl)}
                    className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black transition cursor-pointer whitespace-nowrap"
                  >
                    {webhookSavedFlag ? "✓ Kaydedildi" : "URL'yi Kaydet"}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={Boolean(dispatchingMap["webhook-test"])}
                    onClick={() =>
                      void handleDispatchWebhook("webhook-test", "Test Sinyali", {
                        hook: sampleScript?.hook || "VocaShip HQ Webhook Test Sinyali",
                        voiceover_text:
                          sampleScript?.voiceover_text ||
                          "Bu mesaj VocaShip HQ Otomasyon & Yayın sekmesinden test amaçlı gönderildi.",
                        cta: sampleScript?.cta || "vocaship.com",
                        channel: channel === "all" ? "reels_tiktok" : channel,
                        language: studioLang,
                        title: sampleScript?.title || "HQ Webhook Test",
                        kind: "test_ping",
                      })
                    }
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-black flex items-center gap-1.5 transition cursor-pointer"
                  >
                    {dispatchingMap["webhook-test"] ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Gönderiliyor...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-3.5 h-3.5" />
                        <span>Test Payload Gönder</span>
                      </>
                    )}
                  </button>

                  {webhookUrl && (
                    <button
                      type="button"
                      onClick={() => handleSaveWebhookUrl("")}
                      className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition cursor-pointer"
                    >
                      Temizle
                    </button>
                  )}
                </div>

                {dispatchStatusMap["webhook-test"] && (
                  <p
                    className={`text-xs font-semibold rounded-xl px-3 py-2 border ${
                      dispatchStatusMap["webhook-test"].ok
                        ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                        : "bg-rose-500/15 border-rose-500/35 text-rose-300"
                    }`}
                  >
                    {dispatchStatusMap["webhook-test"].text}
                  </p>
                )}
              </div>

              {/* Son Webhook Gönderimleri */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Oturum Gönderim Günlüğü ({dispatchLogs.length})
                </h3>
                {dispatchLogs.length === 0 ? (
                  <div className="p-5 rounded-2xl bg-slate-900/70 border border-dashed border-slate-700/80 text-center text-xs text-slate-300">
                    Henüz otomasyon gönderimi yapılmadı. Video Senaryosu veya Post kartlarındaki <strong>⚡ Otomasyona Gönder</strong> butonunu kullanın.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {dispatchLogs.map((item) => (
                      <div
                        key={item.id}
                        className="p-3 rounded-xl bg-slate-900/70 border border-slate-700/80 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-slate-100 truncate">
                            {item.label}
                          </div>
                          <div className="text-[10px] font-mono text-slate-300">
                            {item.channel} •{" "}
                            {new Date(item.dispatchedAt).toLocaleTimeString("tr-TR", {
                              hour: "2-digit",
                              minute: "2-digit",
                              second: "2-digit",
                            })}
                          </div>
                          {item.note && (
                            <div className="text-[10px] text-slate-300 truncate mt-0.5">
                              {item.note}
                            </div>
                          )}
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-black shrink-0 ${
                            item.ok
                              ? "bg-emerald-500/15 border border-emerald-500/35 text-emerald-300"
                              : "bg-rose-500/15 border border-rose-500/35 text-rose-300"
                          }`}
                        >
                          HTTP {item.statusCode}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Sağ 5 sütun: Yerel FFmpeg 9:16 Reels/Shorts Şablon Kartı */}
            <section className="lg:col-span-5 rounded-3xl bg-[#0F172A] border border-slate-700/80 p-5 space-y-4">
              <div className="space-y-1">
                <h2 className="text-sm font-black text-white flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-emerald-400" />
                  <span>Yerel FFmpeg 9:16 Reel Şablonu</span>
                </h2>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  İndirdiğin Edge-TTS MP3 dosyası ile kısa ekran kaydını <code className="text-emerald-300">vocab-backend/scripts/make_reel.py</code> üzerinden 1080×1920 dikey Reels/Shorts videosuna tek komutta dönüştür.
                </p>
              </div>

              {/* Komut 1: Ekran Kaydı + MP3 */}
              <div className="p-3.5 rounded-2xl bg-slate-900/70 border border-slate-700/80 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
                    1. Ekran Kaydı + MP3 → 9:16 MP4
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyText("ffmpeg-video", ffmpegWithVideoCmd)}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    {copiedId === "ffmpeg-video" ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span>Kopyalandı</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Kopyala</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="text-[11px] font-mono text-slate-100 whitespace-pre-wrap break-all leading-relaxed bg-[#070A12] p-2.5 rounded-xl border border-slate-700/80">
                  {ffmpegWithVideoCmd}
                </pre>
              </div>

              {/* Komut 2: Sadece MP3 + Koyu Stüdyo Tuvali */}
              <div className="p-3.5 rounded-2xl bg-slate-900/70 border border-slate-700/80 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-indigo-300">
                    2. Sadece MP3 (Videousuz Tuval)
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyText("ffmpeg-canvas", ffmpegAudioOnlyCmd)}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    {copiedId === "ffmpeg-canvas" ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span>Kopyalandı</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Kopyala</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="text-[11px] font-mono text-slate-100 whitespace-pre-wrap break-all leading-relaxed bg-[#070A12] p-2.5 rounded-xl border border-slate-700/80">
                  {ffmpegAudioOnlyCmd}
                </pre>
              </div>

              <div className="p-3 rounded-2xl bg-indigo-500/10 border border-indigo-500/25 text-[11px] text-indigo-200 space-y-1">
                <div className="font-bold">Webhook JSON Şeması:</div>
                <pre className="text-[10px] font-mono text-indigo-100/90 whitespace-pre-wrap">
{`{
  "hook": "...",
  "voiceover_text": "...",
  "cta": "vocaship.com",
  "channel": "reels_tiktok | linkedin | ...",
  "language": "tr | en",
  "timestamp": "ISO-8601"
}`}
                </pre>
              </div>
            </section>
          </div>
        )}

        {/* SEKME 5: YÖNETİM KURULU (AI BOARDROOM) */}
        {activeTab === "boardroom" && (
          <div className="space-y-5">
            {/* Kurul Toplantı Kontrol Paneli */}
            <section className="rounded-3xl bg-[#0F172A] border border-slate-700/80 p-5 space-y-4 shadow-xl">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-1">
                  <h2 className="text-base font-black text-white flex items-center gap-2">
                    <Landmark className="w-5 h-5 text-fuchsia-400" />
                    <span>🏛️ AI Yönetim Kurulu (CFO • CMO • CTO • COO • CEO)</span>
                  </h2>
                  <p className="text-xs text-slate-300">
                    Canlı Supabase kullanıcı/sınıf verilerini, <code className="text-amber-300">runtime_guard</code> risk durumunu ve 24 saatlik telemetriyi salt okunur analiz ederek haftalık yönetici raporu üretir.
                  </p>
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
                        <span>Rapor Kopyalandı</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Raporu Kopyala</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              <div className="flex flex-col lg:flex-row items-stretch lg:items-end gap-3">
                <div className="flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Kurucunun Toplantıya Özel Sorusu (Opsiyonel)
                    </label>
                    {memoryEntries.length > 0 && (
                      <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-violet-500/15 border border-violet-500/35 text-violet-300">
                        +{memoryEntries.length} growth_memory notu kurula aktarılacak
                      </span>
                    )}
                  </div>
                  <textarea
                    rows={2}
                    value={founderQuestion}
                    onChange={(e) => setFounderQuestion(e.target.value)}
                    placeholder="Örn: Bu ay 500 PRO kullanıcıya çıkarsak odaklanmamız gereken ilk şey ne?"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/70 border border-slate-700/80 focus:border-fuchsia-500 text-xs text-slate-100 placeholder-slate-400 outline-none resize-none"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      "Bu ay 500 PRO kullanıcıya çıkarsak odaklanmamız gereken ilk şey ne?",
                      "Ücretli dil kulüplerini büyütmek için ilk 7 günde ne yapmalıyız?",
                      "Mevcut risk ve AI maliyet durumumuz ölçeklemeye hazır mı?",
                    ].map((preset, pIdx) => (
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
                      <span>Kurul Toplanıyor...</span>
                    </>
                  ) : (
                    <>
                      <Landmark className="w-4 h-4" />
                      <span>Kurulu Topla</span>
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

            {!boardReport ? (
              <div className="rounded-3xl bg-[#0F172A] border border-dashed border-slate-700/80 p-10 text-center space-y-2">
                <Landmark className="w-9 h-9 text-fuchsia-400 mx-auto" />
                <h3 className="text-base font-black text-white">Henüz kurul raporu oluşturulmadı</h3>
                <p className="text-xs text-slate-300 max-w-lg mx-auto">
                  Yukarıdan opsiyonel sorunu yazıp <strong>Kurulu Topla</strong> butonuna bastığında CFO, CMO, CTO, COO ve CEO canlı Supabase rakamlarıyla haftalık karar raporunu üretir.
                </p>
              </div>
            ) : (
              <>
                {/* Canlı Metrik Özeti */}
                <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  <div className="rounded-2xl bg-[#0F172A] border border-slate-700/80 p-3.5 space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Toplam Kullanıcı
                    </div>
                    <div className="text-xl font-black font-mono text-white">
                      {boardReport.metrics_snapshot.total_users}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[#0F172A] border border-slate-700/80 p-3.5 space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      PRO Üye
                    </div>
                    <div className="text-xl font-black font-mono text-emerald-300">
                      {boardReport.metrics_snapshot.pro_users}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[#0F172A] border border-slate-700/80 p-3.5 space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Ücretsiz Üye
                    </div>
                    <div className="text-xl font-black font-mono text-indigo-300">
                      {boardReport.metrics_snapshot.free_users}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[#0F172A] border border-slate-700/80 p-3.5 space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Planlı/Canlı Sınıf
                    </div>
                    <div className="text-xl font-black font-mono text-sky-300">
                      {boardReport.metrics_snapshot.active_classes}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[#0F172A] border border-slate-700/80 p-3.5 space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      24s Uyarı / IP
                    </div>
                    <div className="text-sm font-black font-mono text-slate-100 pt-1">
                      {boardReport.metrics_snapshot.recent_critical_alerts ?? 0} uyarı •{" "}
                      {boardReport.metrics_snapshot.blocked_ips_count ?? 0} IP
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[#0F172A] border border-slate-700/80 p-3.5 space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Risk Seviyesi
                    </div>
                    <div className="pt-0.5">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full font-mono text-xs font-black border ${
                          boardReport.metrics_snapshot.risk_level === "HIGH"
                            ? "bg-rose-500/15 border-rose-500/40 text-rose-300"
                            : boardReport.metrics_snapshot.risk_level === "MEDIUM"
                            ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
                            : "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                        }`}
                      >
                        {boardReport.metrics_snapshot.risk_level}
                      </span>
                    </div>
                  </div>
                </section>

                {/* CEO Sentez Kartı */}
                <section className="rounded-3xl bg-gradient-to-br from-[#0F172A] via-indigo-950/40 to-[#0F172A] border border-indigo-500/40 p-5 sm:p-6 space-y-4 shadow-xl">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-300">
                        <Crown className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-base font-black text-white">CEO — Yönetici Özeti & Karar</h3>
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

                {/* 2x2 C-Suite Kartları: CFO, CMO, CTO, COO */}
                <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {[
                    {
                      key: "cfo",
                      role: "CFO • Finans & Birim Ekonomi",
                      icon: <Briefcase className="w-4 h-4 text-emerald-300" />,
                      badgeClass: "bg-emerald-500/15 border-emerald-500/35 text-emerald-300",
                      data: boardReport.cfo,
                    },
                    {
                      key: "cmo",
                      role: "CMO • Büyüme & Pazarlama",
                      icon: <TrendingUp className="w-4 h-4 text-fuchsia-300" />,
                      badgeClass: "bg-fuchsia-500/15 border-fuchsia-500/35 text-fuchsia-300",
                      data: boardReport.cmo,
                    },
                    {
                      key: "cto",
                      role: "CTO • Teknoloji, Risk & Ölçek",
                      icon: <Cpu className="w-4 h-4 text-sky-300" />,
                      badgeClass: "bg-sky-500/15 border-sky-500/35 text-sky-300",
                      data: boardReport.cto,
                    },
                    {
                      key: "coo",
                      role: "COO • Operasyon & Canlı Dersler",
                      icon: <Calendar className="w-4 h-4 text-amber-300" />,
                      badgeClass: "bg-amber-500/15 border-amber-500/35 text-amber-300",
                      data: boardReport.coo,
                    },
                  ].map((exec) => (
                    <article
                      key={exec.key}
                      className="rounded-3xl bg-[#0F172A] border border-slate-700/80 p-5 space-y-3 shadow-lg"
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
        )}
      </div>
    </div>
  );
}
