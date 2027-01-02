"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import confetti from "canvas-confetti";
import {
  X,
  ArrowLeft,
  ArrowRight,
  Globe2,
  Calendar,
  Clock,
  ChevronDown,
  Users,
  Plus,
  Trash2,
  Sparkles,
  BookOpen,
  Lock,
  Copy,
  Check,
  AlertTriangle,
  Loader2,
  Share2,
  GraduationCap,
  CheckCircle2,
  Tag,
  ExternalLink,
} from "lucide-react";
import { useAuth, getAuthToken } from "../../context/AuthContext";
import { useProfile } from "../../context/ProfileContext";
import { useLanguage } from "../../context/LanguageContext";
import { useAppTheme } from "../../context/ThemeContext";
import { API_BASE, resilientFetch } from "../../config";
import {
  detectDefaultCurrency,
  EVENT_AML_LIMITS,
  SupportedCurrency,
} from "../../utils/currency";
import { getEffectiveTimezone } from "../../utils/countries";
import CheckoutModal from "../../components/payments/CheckoutModal";
import {
  CefrBand,
  ClubType,
  EVENT_AGE_GROUPS,
  EVENT_CLUB_LANGUAGES,
  EVENT_TOPIC_TAGS,
  EventAgeGroup,
  EventItem,
  EventTopicTag,
  mapProfileLevelToCefrBand,
  normalizeEventItem,
} from "../types";

export interface CreateEventModalProps {
  isOpen: boolean;
  onClose: () => void;
  onEventCreated?: (createdEvent: EventItem) => void;
  initialDateTime?: string | null;
}

interface TeacherClassOption {
  id: string;
  name: string;
  code: string;
  price: number;
  currency: string;
}

const CLUB_CARDS_META: Array<{
  type: ClubType;
  emoji: string;
  titleKey: string;
  titleFallback: string;
  descKey: string;
  descFallback: string;
  activeBorder: string;
  activeBg: string;
}> = [
  {
    type: "speaking",
    emoji: "🎙️",
    titleKey: "events_type_speaking",
    titleFallback: "Konuşma Kulübü",
    descKey: "ev_create_speaking_desc",
    descFallback: "Canlı sohbet, tartışma soruları ve akıcılık pratiği",
    activeBorder: "border-indigo-400",
    activeBg: "bg-indigo-500/15",
  },
  {
    type: "reading",
    emoji: "📖",
    titleKey: "events_type_reading",
    titleFallback: "Okuma Kulübü",
    descKey: "ev_create_reading_desc",
    descFallback: "Ortak metin analizi, kelime keşfi ve yorumlama",
    activeBorder: "border-emerald-400",
    activeBg: "bg-emerald-500/15",
  },
  {
    type: "writing",
    emoji: "✍️",
    titleKey: "events_type_writing",
    titleFallback: "Yazma Kulübü",
    descKey: "ev_create_writing_desc",
    descFallback: "Kısa metin inceleme, kompozisyon ve geri bildirim",
    activeBorder: "border-amber-400",
    activeBg: "bg-amber-500/15",
  },
  {
    type: "custom",
    emoji: "🎯",
    titleKey: "events_type_custom",
    titleFallback: "Özel / Konu Kulübü",
    descKey: "ev_create_custom_desc",
    descFallback: "Matematik, fen, yazılım, sınav hazırlığı veya herhangi bir özel konu",
    activeBorder: "border-fuchsia-400",
    activeBg: "bg-fuchsia-500/15",
  },
];

const CEFR_BANDS: CefrBand[] = ["A1-A2", "B1-B2", "C1-C2", "ALL"];

const SUBJECT_CATEGORIES: Array<{ value: string; labelKey: string; fallback: string }> = [
  { value: "Math & Science", labelKey: "ev_cat_math_science", fallback: "Matematik & Fen" },
  { value: "Exam Prep", labelKey: "ev_cat_exam_prep", fallback: "Sınav Hazırlık" },
  { value: "Tech & Coding", labelKey: "ev_cat_tech_coding", fallback: "Teknoloji & Yazılım" },
  { value: "Arts & Culture", labelKey: "ev_cat_arts_culture", fallback: "Sanat & Kültür" },
  { value: "Study Group", labelKey: "ev_cat_study_group", fallback: "Çalışma Grubu" },
  { value: "Other", labelKey: "ev_cat_other", fallback: "Diğer" },
];

const AUDIENCE_LEVELS: Array<{ value: CefrBand; labelKey: string; fallback: string }> = [
  { value: "All Levels", labelKey: "ev_level_all_levels", fallback: "Tüm Seviyeler" },
  { value: "Beginner", labelKey: "ev_level_beginner", fallback: "Başlangıç" },
  { value: "Intermediate", labelKey: "ev_level_intermediate", fallback: "Orta" },
  { value: "Advanced", labelKey: "ev_level_advanced", fallback: "İleri" },
  { value: "K-12", labelKey: "ev_level_k12", fallback: "İlköğretim / Lise" },
  { value: "University", labelKey: "ev_level_university", fallback: "Üniversite" },
];

function getDefaultLocalDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export default function CreateEventModal({
  isOpen,
  onClose,
  onEventCreated,
  initialDateTime = null,
}: CreateEventModalProps) {
  const { user } = useAuth();
  const { userProfile } = useProfile();
  const { t, language } = useLanguage();
  const { isDark } = useAppTheme();

  const hostId = String(user?.id || userProfile?.id || "").trim();
  const isUserPro = Boolean(
    user &&
      (user.role === "admin" ||
        user.planTier === "pro" ||
        user.isPro ||
        userProfile?.planTier === "pro" ||
        userProfile?.plan_tier === "pro" ||
        userProfile?.is_pro)
  );

  // Sihirbaz Adımı: 1 | 2 | 3 | 4 (Başarı & Davet Kapısı)
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);

  // Adım 1 — Format, Seviye & Zaman
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [confirmedSummary, setConfirmedSummary] = useState(false);
  const [clubType, setClubType] = useState<ClubType>("speaking");
  const [customClubType, setCustomClubType] = useState("");
  const [subjectCategory, setSubjectCategory] = useState("");
  const [targetLang, setTargetLang] = useState("EN");
  const [cefrLevel, setCefrLevel] = useState<CefrBand>("B1-B2");
  const [audienceLevel, setAudienceLevel] = useState<CefrBand>("All Levels");
  const [localDate, setLocalDate] = useState(getDefaultLocalDate());
  const [localTime, setLocalTime] = useState("20:00");
  const [durationMinutes, setDurationMinutes] = useState<number>(45);
  const [isRecurring, setIsRecurring] = useState<boolean>(false);
  const [maxParticipants, setMaxParticipants] = useState<number>(12);
  const [ageGroup, setAgeGroup] = useState<EventAgeGroup>("all");
  const [topicTag, setTopicTag] = useState<EventTopicTag>("general");

  // Adım 2 — Zorunlu Pedagojik Materyal
  const [prompts, setPrompts] = useState<string[]>(["", "", ""]);
  const [readingText, setReadingText] = useState("");
  const [vocabInput, setVocabInput] = useState("");
  const [targetVocabulary, setTargetVocabulary] = useState<string[]>([]);

  // Adım 3 — Katılım Modeli (Ücretsiz vs Serbest Bilet Ücreti) & Öğrenci Bulma Hunisi
  const [isPaidTicket, setIsPaidTicket] = useState<boolean>(false);
  const [currency, setCurrency] = useState<SupportedCurrency>(() => detectDefaultCurrency());
  const [ticketPrice, setTicketPrice] = useState<string>(() =>
    String(EVENT_AML_LIMITS[detectDefaultCurrency()].defaultPrice)
  );
  const [teacherClasses, setTeacherClasses] = useState<TeacherClassOption[]>([]);
  const [loadingClasses, setLoadingClasses] = useState(false);
  const [linkedClassId, setLinkedClassId] = useState<string>("");

  // Gönderim & Sonuç Durumları
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdEvent, setCreatedEvent] = useState<EventItem | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const userTimeZone = useMemo(
    () => getEffectiveTimezone(userProfile?.country_code),
    [userProfile?.country_code]
  );

  const dateOptions = useMemo(() => {
    const toIso = (dt: Date) => {
      const y = dt.getFullYear();
      const m = String(dt.getMonth() + 1).padStart(2, "0");
      const d = String(dt.getDate()).padStart(2, "0");
      return `${y}-${m}-${d}`;
    };
    const toDisplay = (dt: Date) => {
      const dd = String(dt.getDate()).padStart(2, "0");
      const mm = String(dt.getMonth() + 1).padStart(2, "0");
      const yyyy = dt.getFullYear();
      return `${dd}.${mm}.${yyyy}`;
    };

    const opts: Array<{ value: string; label: string }> = [];
    const seen = new Set<string>();
    const base = new Date();
    base.setHours(12, 0, 0, 0);

    for (let i = 0; i < 60; i++) {
      const dt = new Date(base.getTime());
      dt.setDate(base.getDate() + i);
      const iso = toIso(dt);
      seen.add(iso);
      opts.push({ value: iso, label: toDisplay(dt) });
    }

    if (localDate && !seen.has(localDate)) {
      const customDt = new Date(`${localDate}T12:00:00`);
      if (!isNaN(customDt.getTime())) {
        opts.unshift({ value: localDate, label: toDisplay(customDt) });
      }
    }

    return opts;
  }, [localDate]);

  const timeOptions = useMemo(() => {
    const opts: string[] = [];
    for (let hour = 7; hour <= 23; hour++) {
      for (const minute of [0, 15, 30, 45]) {
        opts.push(`${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`);
      }
    }
    if (localTime && !opts.includes(localTime)) {
      opts.push(localTime);
      opts.sort();
    }
    return opts;
  }, [localTime]);

  const durationSelectOptions = useMemo(() => {
    const presets = [15, 20, 25, 30, 35, 40, 45, 50, 55, 60];
    if (
      durationMinutes >= 15 &&
      durationMinutes <= 60 &&
      !presets.includes(durationMinutes)
    ) {
      return [...presets, durationMinutes].sort((a, b) => a - b);
    }
    return presets;
  }, [durationMinutes]);

  // Modal her açıldığında formu sıfırla (boş takvim slotundan gelindiyse tarih/saati otomatik doldur)
  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setTitle("");
    setDescription("");
    setConfirmedSummary(false);
    setClubType("speaking");
    setCustomClubType("");
    setSubjectCategory("");
    setTargetLang("EN");
    const profileLevel =
      userProfile?.target_level ||
      userProfile?.targetLevel ||
      userProfile?.study_level ||
      userProfile?.cefrLevel;
    const mappedBand = mapProfileLevelToCefrBand(profileLevel);
    setCefrLevel(mappedBand === "ALL" ? "B1-B2" : mappedBand);
    setAudienceLevel("All Levels");

    let defaultDate = getDefaultLocalDate();
    let defaultTime = "20:00";
    if (initialDateTime) {
      try {
        const pre = new Date(initialDateTime);
        if (!isNaN(pre.getTime())) {
          const y = pre.getFullYear();
          const m = String(pre.getMonth() + 1).padStart(2, "0");
          const d = String(pre.getDate()).padStart(2, "0");
          const hh = String(pre.getHours()).padStart(2, "0");
          const mm = String(pre.getMinutes()).padStart(2, "0");
          defaultDate = `${y}-${m}-${d}`;
          defaultTime = `${hh}:${mm}`;
        }
      } catch {}
    }
    setLocalDate(defaultDate);
    setLocalTime(defaultTime);
    setDurationMinutes(45);
    setIsRecurring(false);
    setMaxParticipants(12);
    setAgeGroup("all");
    setTopicTag("general");
    setPrompts(["", "", ""]);
    setReadingText("");
    setVocabInput("");
    setTargetVocabulary([]);
    setIsPaidTicket(false);
    const detectedCur = detectDefaultCurrency();
    setCurrency(detectedCur);
    setTicketPrice(String(EVENT_AML_LIMITS[detectedCur].defaultPrice));
    setLinkedClassId("");
    setErrorMsg(null);
    setCreatedEvent(null);
    setCopiedLink(false);
    setIsSubmitting(false);
  }, [isOpen, userProfile, initialDateTime]);

  // Adım 3'te eğitmenin kendi açtığı sınıfları çek (Öğrenci Bulma Hunisi)
  useEffect(() => {
    if (!isOpen || !isUserPro || !hostId || step !== 3) return;
    let active = true;
    const loadMyClasses = async () => {
      setLoadingClasses(true);
      try {
        const cleanBase = API_BASE.replace(/\/+$/, "");
        const res = await fetch(
          `${cleanBase}/api/v1/classroom/classes?user_id=${encodeURIComponent(hostId)}`,
          { cache: "no-store" }
        );
        if (res.ok && active) {
          const list = await res.json();
          if (Array.isArray(list)) {
            const owned: TeacherClassOption[] = list
              .filter(
                (c: any) =>
                  c &&
                  c.id &&
                  !c.is_fully_completed &&
                  (c.user_role === "teacher" ||
                    String(c.teacher_id || "").toLowerCase() === hostId.toLowerCase())
              )
              .map((c: any) => ({
                id: String(c.id),
                name: String(c.name || t("ev_room_private_class", "Özel Sınıf")),
                code: String(c.invite_slug || c.code || ""),
                price: Number(c.price || c.monthly_price || 0),
                currency: String(c.currency || "TRY"),
              }));
            setTeacherClasses(owned);
          }
        }
      } catch {
        if (active) setTeacherClasses([]);
      } finally {
        if (active) setLoadingClasses(false);
      }
    };
    void loadMyClasses();
    return () => {
      active = false;
    };
  }, [isOpen, isUserPro, hostId, step]);

  if (!isOpen) return null;

  // PRO Yetki Kapısı: PRO değilse doğrudan CheckoutModal (PRO Yükseltme) penceresini aç
  if (!isUserPro) {
    return (
      <CheckoutModal
        isOpen={true}
        onClose={onClose}
        mode="pro_plan"
        reasonMessage={t(
          "ev_create_pro_reason",
          "Küresel dil kulübü açmak ve canlı oturum yönetmek için PRO üyeliğe geçin."
        )}
      />
    );
  }

  // Adım doğrulamaları
  const isStep1Valid = (() => {
    if (title.trim().length < 10 || title.trim().length > 120) return false;
    if (description.trim().length < 30 || description.trim().length > 600) return false;
    if (clubType === "custom" && customClubType.trim().length < 2) return false;
    if (!localDate || !localTime) return false;
    const dt = new Date(`${localDate}T${localTime}:00`);
    return !isNaN(dt.getTime());
  })();

  const filledPrompts = prompts.map((p) => p.trim()).filter((p) => p.length >= 10);
  const isReadingTextRequired = clubType === "reading" || clubType === "writing";
  const isStep2Valid =
    filledPrompts.length >= 3 &&
    (!isReadingTextRequired || readingText.trim().length > 0);

  const scheduledUtcIso = (() => {
    try {
      const dt = new Date(`${localDate}T${localTime}:00`);
      if (isNaN(dt.getTime())) return "";
      return dt.toISOString();
    } catch {
      return "";
    }
  })();

  // Hedef kelime ekleme (virgülle veya tek tek)
  const handleAddVocab = () => {
    const pieces = vocabInput
      .split(",")
      .map((w) => w.trim())
      .filter(Boolean);
    if (pieces.length === 0) return;
    setTargetVocabulary((prev) => {
      const existingLower = new Set(prev.map((x) => x.toLowerCase()));
      const merged = [...prev];
      for (const word of pieces) {
        if (!existingLower.has(word.toLowerCase()) && merged.length < 30) {
          merged.push(word);
          existingLower.add(word.toLowerCase());
        }
      }
      return merged;
    });
    setVocabInput("");
  };

  const handleRemoveVocab = (wordToRemove: string) => {
    setTargetVocabulary((prev) => prev.filter((w) => w !== wordToRemove));
  };

  const handlePromptChange = (idx: number, val: string) => {
    setPrompts((prev) => prev.map((p, i) => (i === idx ? val : p)));
  };

  const handleAddPromptField = () => {
    if (prompts.length >= 6) return;
    setPrompts((prev) => [...prev, ""]);
  };

  const handleRemovePromptField = (idx: number) => {
    if (prompts.length <= 3) return;
    setPrompts((prev) => prev.filter((_, i) => i !== idx));
  };

  const activeAmlLimits = EVENT_AML_LIMITS[currency] || EVENT_AML_LIMITS.USD;
  const parsedTicketPriceLive = (() => {
    const clean = ticketPrice.trim().replace(",", ".");
    if (!clean) return NaN;
    return Number(clean);
  })();
  const amlPriceError: string | null = (() => {
    if (!isPaidTicket) return null;
    if (!Number.isFinite(parsedTicketPriceLive) || parsedTicketPriceLive <= 0) {
      return t("ev_price_gt_zero", "Ücretli bilet için 0'dan büyük bir tutar girin.");
    }
    if (parsedTicketPriceLive > activeAmlLimits.max) {
      return `${t(
        "ev_price_max_err",
        "Bilet ücreti izin verilen üst limiti aşamaz."
      )} (${activeAmlLimits.rangeLabel})`;
    }
    return null;
  })();

  // Adım 3 Gönderimi: POST /api/v1/events
  const handleCreateEvent = async () => {
    if (isSubmitting) return;
    if (!hostId) {
      setErrorMsg(t("ev_create_err_no_user", "Oturum kimliği bulunamadı. Lütfen yeniden giriş yapın."));
      return;
    }
    if (!scheduledUtcIso) {
      setErrorMsg(t("ev_create_err_datetime", "Lütfen geçerli bir tarih ve yerel saat seçin."));
      return;
    }

    const parsedTicketPrice = isPaidTicket ? parsedTicketPriceLive : 0;
    if (isPaidTicket && amlPriceError) {
      setErrorMsg(amlPriceError);
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    // Eğer kullanıcı input içinde virgüllü kelime bırakıp ekle butonuna basmadıysa onu da dahil et
    const extraVocab = vocabInput
      .split(",")
      .map((w) => w.trim())
      .filter(Boolean);
    const mergedVocabNames = Array.from(
      new Set([...targetVocabulary, ...extraVocab])
    );

    const token = getAuthToken();
    const cleanBase = API_BASE.replace(/\/+$/, "");
    const safeCurrency: SupportedCurrency =
      currency === "TRY" || currency === "USD" || currency === "EUR" ? currency : "USD";
    const safePrice = isPaidTicket ? Number(Number(parsedTicketPrice).toFixed(2)) : 0;

    let res: Response;
    try {
      res = await resilientFetch(`${cleanBase}/api/v1/events`, {
        method: "POST",
        timeoutMs: 45000,
        retries: 2,
        retryDelayMs: 2000,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          host_id: hostId,
          title: title.trim(),
          description: description.trim(),
          club_type: clubType,
          custom_club_type: clubType === "custom" ? customClubType.trim() : null,
          subject_category: clubType === "custom" && subjectCategory ? subjectCategory : null,
          target_lang: targetLang,
          cefr_level: clubType === "custom" ? audienceLevel : cefrLevel,
          age_group: ageGroup,
          topic_tag: topicTag,
          topic_tags: topicTag !== "general" ? [topicTag] : [],
          scheduled_at: scheduledUtcIso,
          duration_minutes: Math.max(15, Math.min(60, Math.round(Number(durationMinutes) || 45))),
          is_recurring: isRecurring,
          max_participants: maxParticipants,
          discussion_prompts: filledPrompts,
          reading_text: readingText.trim() || null,
          target_vocabulary: mergedVocabNames.map((w) => ({ word: w })),
          is_paid: isPaidTicket,
          price: safePrice,
          currency: safeCurrency,
          linked_class_id: linkedClassId || null,
          ui_lang: language || "en",
        }),
      });
    } catch (err) {
      console.warn("[CreateEventModal] POST /api/v1/events network warning:", err);
      setErrorMsg(
        t(
          "ev_create_err_network",
          "Sunucuya bağlanılamadı. Lütfen internet bağlantınızı kontrol edip tekrar deneyin."
        )
      );
      setIsSubmitting(false);
      return;
    }

    try {
      if (res.status === 201 || res.ok) {
        const rawData = await res.json();
        const normalized = normalizeEventItem(rawData);
        setCreatedEvent(normalized);
        setStep(4);
        try {
          confetti({ particleCount: 70, spread: 70, origin: { y: 0.6 } });
        } catch {}
        try {
          onEventCreated?.(normalized);
        } catch (cbErr) {
          console.warn("[CreateEventModal] onEventCreated callback warning:", cbErr);
        }
        return;
      }

      const errBody = await res.json().catch(() => ({}));
      const detailObj =
        errBody?.detail && typeof errBody.detail === "object" && !Array.isArray(errBody.detail)
          ? errBody.detail
          : null;
      const rawDetail =
        typeof errBody?.detail === "string"
          ? errBody.detail
          : detailObj?.code
          ? String(detailObj.code)
          : Array.isArray(errBody?.detail)
          ? String(errBody.detail[0]?.msg || "")
          : "";

      if (res.status === 409 || rawDetail === "ACTIVE_EVENT_EXISTS") {
        setErrorMsg(
          t(
            "ev_create_err_active_exists",
            "Aynı anda en fazla 3 aktif kulüp açabilirsiniz. Yeni bir kulüp açmak için mevcut kulüplerinizden birini tamamlayın veya iptal edin."
          )
        );
      } else if (res.status === 403 && rawDetail === "HOST_COOLDOWN_ACTIVE") {
        const remHours = Number(detailObj?.remaining_hours || 0);
        setErrorMsg(
          remHours > 0
            ? `${t(
                "events_cancel_cooldown_warn",
                "Kısa sürede art arda iptal nedeniyle geçici bekleme süreniz aktif."
              )} (${remHours}h)`
            : t(
                "events_cancel_cooldown_warn",
                "Kısa sürede art arda iptal nedeniyle geçici bekleme süreniz aktif."
              )
        );
      } else if (res.status === 403 && rawDetail === "PRO_REQUIRED") {
        setErrorMsg(t("ev_create_err_pro", "Yeni bir dil kulübü açabilmek için PRO üyelik gereklidir."));
      } else if (res.status === 400 && rawDetail) {
        setErrorMsg(`${t("ev_create_err_moderation", "İçerik denetimi uyarısı:")} ${rawDetail}`);
      } else {
        setErrorMsg(
          rawDetail || t("ev_create_err_generic", "Etkinlik oluşturulamadı. Lütfen tekrar deneyin.")
        );
      }
    } catch (parseErr) {
      console.warn("[CreateEventModal] Response parse warning:", parseErr);
      setErrorMsg(t("ev_create_err_generic", "Etkinlik oluşturulamadı. Lütfen tekrar deneyin."));
    } finally {
      setIsSubmitting(false);
    }
  };

  const inviteUrl =
    createdEvent && typeof window !== "undefined"
      ? `${window.location.origin}/events/${encodeURIComponent(
          createdEvent.invite_slug || createdEvent.id
        )}`
      : "";

  const handleCopyInvite = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      setCopiedLink(false);
    }
  };

  const whatsappShareUrl = createdEvent
    ? `https://wa.me/?text=${encodeURIComponent(
        t(
          "ev_share_wa_text",
          "🌍 \"{title}\" dil kulübüme katıl! Seviye: {level} • Dil: {lang}\nDavet linki: {url}"
        )
          .replace("{title}", createdEvent.title)
          .replace("{level}", createdEvent.cefr_level)
          .replace("{lang}", createdEvent.target_lang)
          .replace("{url}", inviteUrl)
      )}`
    : "#";

  const inputCls = isDark
    ? "bg-slate-950 border-slate-800 focus:border-indigo-500 text-white placeholder-slate-500"
    : "bg-slate-50 border-slate-300 focus:border-indigo-500 text-slate-900 placeholder-slate-400";
  const labelCls = isDark ? "text-slate-200" : "text-slate-800";
  const subBoxCls = isDark
    ? "bg-slate-950/75 border-slate-800"
    : "bg-slate-50 border-slate-300";

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-md overflow-y-auto animate-in fade-in duration-150"
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className={`w-full max-w-2xl rounded-3xl border shadow-2xl overflow-hidden flex flex-col max-h-[95vh] my-auto ${
          isDark
            ? "bg-slate-900 border-slate-800 text-slate-100"
            : "bg-white border-slate-300 text-slate-900"
        }`}
      >
        {/* ÜST BAŞLIK & ADIM GÖSTERGESİ */}
        <div
          className={`px-5 sm:px-6 py-3 border-b flex items-center justify-between gap-3 shrink-0 ${
            isDark
              ? "border-slate-800 bg-slate-950/70"
              : "border-slate-200 bg-slate-50"
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-2xl border flex items-center justify-center shrink-0 ${
                isDark
                  ? "bg-indigo-500/20 border-indigo-500/35 text-indigo-300"
                  : "bg-indigo-100 border-indigo-300 text-indigo-700"
              }`}
            >
              {step === 4 ? (
                <CheckCircle2 className={`w-5 h-5 ${isDark ? "text-emerald-400" : "text-emerald-600"}`} />
              ) : (
                <Globe2 className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className={`text-base sm:text-lg font-black truncate ${isDark ? "text-white" : "text-slate-900"}`}>
                {step === 4
                  ? `${t("ev_create_title_ready", "Kulübünüz Hazır!")} 🎉`
                  : t("ev_create_title", "Yeni Dil Kulübü Oluştur")}
              </h2>
              <p className={`text-[11px] ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                {step === 1 && t("ev_create_step1_sub", "Adım 1/3 • Format, Seviye ve Yerel Zaman")}
                {step === 2 && t("ev_create_step2_sub", "Adım 2/3 • Zorunlu Pedagojik Materyal")}
                {step === 3 && t("ev_create_step3_sub", "Adım 3/3 • Katılım Modeli ve Sınıf Hunisi")}
                {step === 4 && t("ev_create_step4_sub", "Davet Linki & 2 Katılımcı Vitrin Eşiği")}
              </p>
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

        {/* 3 ADIMLIK İLERLEME ÇUBUĞU */}
        {step < 4 && (
          <div className={`px-6 pt-3 pb-1 shrink-0 ${isDark ? "bg-slate-950/40" : "bg-slate-50/60"}`}>
            <div className="grid grid-cols-3 gap-2">
              {[1, 2, 3].map((s) => (
                <div
                  key={s}
                  className={`h-1.5 rounded-full transition-all ${
                    s <= step
                      ? "bg-gradient-to-r from-indigo-500 to-violet-500"
                      : isDark
                      ? "bg-slate-800"
                      : "bg-slate-200"
                  }`}
                />
              ))}
            </div>
          </div>
        )}

        {/* GÖVDE İÇERİĞİ */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-3.5 space-y-3">
          {errorMsg && (
            <div
              className={`rounded-xl p-2.5 border font-semibold text-xs sm:text-sm flex items-start gap-2.5 ${
                isDark
                  ? "bg-rose-950/60 border-rose-800 text-rose-200"
                  : "bg-rose-50 border-rose-300 text-rose-900"
              }`}
            >
              <AlertTriangle
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  isDark ? "text-rose-200" : "text-rose-900"
                }`}
              />
              <span className="leading-relaxed">{errorMsg}</span>
            </div>
          )}

          {/* =============================================================== */}
          {/* ADIM 1: FORMAT, SEVİYE & ZAMAN                                  */}
          {/* =============================================================== */}
          {step === 1 && (
            <div className="space-y-5 animate-in fade-in duration-150">
              {/* Kulüp Başlığı */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className={`text-xs font-bold ${labelCls}`}>
                    {t("ev_create_club_title_label", "Kulüp Başlığı")} <span className="text-rose-500">*</span>
                  </label>
                  <span
                    className={`text-[10px] font-mono ${
                      title.trim().length >= 10
                        ? "text-emerald-400"
                        : "text-amber-400"
                    }`}
                  >
                    {title.trim().length}/120 (min 10)
                  </span>
                </div>
                <input
                  type="text"
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t("ev_create_club_title_placeholder", "Örn: AI & Future of Work — B2 Konuşma Kulübü")}
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm focus:outline-none transition ${inputCls}`}
                />
                {title.trim().length > 0 && title.trim().length < 10 && (
                  <p className="text-[11px] text-amber-500">
                    {t("ev_create_club_title_min_10_err", "Başlık en az 10 karakter olmalıdır.")}
                  </p>
                )}
              </div>

              {/* Kısa Açıklama / Amaç */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className={`text-xs font-bold ${labelCls}`}>
                    {t("ev_create_desc_label", "Kısa Açıklama / Amaç")} <span className="text-rose-500">*</span>
                  </label>
                  <span
                    className={`text-[10px] font-mono ${
                      description.trim().length >= 30
                        ? "text-emerald-400"
                        : "text-amber-400"
                    }`}
                  >
                    {description.trim().length}/600 (min 30)
                  </span>
                </div>
                <textarea
                  rows={2}
                  maxLength={600}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t(
                    "ev_create_desc_placeholder",
                    "Bu oturumda neler konuşulacak, katılımcılar ne kazanacak? (En az 30 karakter)"
                  )}
                  className={`w-full px-3.5 py-2 rounded-xl border text-xs leading-relaxed focus:outline-none transition resize-none ${inputCls}`}
                />
                {description.trim().length > 0 && description.trim().length < 30 && (
                  <p className="text-[11px] text-amber-500">
                    {t("ev_create_desc_min_err", "Açıklama en az 30 karakter olmalıdır.")}
                  </p>
                )}
              </div>

              {/* Kulüp Türü (4 Kart: Speaking, Reading, Writing, Custom) */}
              <div className="space-y-2.5">
                <label className={`text-xs font-bold block ${labelCls}`}>
                  {t("ev_create_club_type_label", "Kulüp Türü")} <span className="text-rose-500">*</span>
                </label>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {CLUB_CARDS_META.map((card) => {
                    const selected = clubType === card.type;
                    return (
                      <button
                        key={card.type}
                        type="button"
                        onClick={() => setClubType(card.type)}
                        className={`p-3 rounded-2xl border text-left transition cursor-pointer space-y-1 ${
                          selected
                            ? `${card.activeBorder} ${card.activeBg} shadow-md`
                            : isDark
                            ? "border-slate-800 bg-slate-950/70 hover:border-slate-700"
                            : "border-slate-300 bg-slate-50 hover:border-slate-400"
                        }`}
                      >
                        <div className="text-xl leading-none">{card.emoji}</div>
                        <div className={`text-xs font-black leading-tight ${isDark ? "text-white" : "text-slate-900"}`}>
                          {t(card.titleKey, card.titleFallback)}
                        </div>
                        <p className={`text-[10px] leading-snug line-clamp-2 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                          {t(card.descKey, card.descFallback)}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {/* Custom / Subject Club seçildiğinde açılan kompakt alan */}
                {clubType === "custom" && (
                  <div
                    className={`p-3 rounded-2xl border grid grid-cols-1 sm:grid-cols-2 gap-3 animate-in fade-in duration-150 ${
                      isDark
                        ? "bg-fuchsia-500/10 border-fuchsia-400/30"
                        : "bg-fuchsia-50 border-fuchsia-200"
                    }`}
                  >
                    <div className="space-y-1">
                      <label className={`text-[11px] font-bold block ${labelCls}`}>
                        {t("ev_create_custom_name_label", "Özel Kulüp Türü Adı")}{" "}
                        <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        maxLength={40}
                        value={customClubType}
                        onChange={(e) => setCustomClubType(e.target.value)}
                        placeholder={t(
                          "ev_create_custom_name_placeholder",
                          "Örn: Matematik Kulübü, Fizik Soru Çözümü, Yazılım Atölyesi"
                        )}
                        className={`w-full px-3 py-2 rounded-xl border text-xs focus:outline-none transition ${inputCls}`}
                      />
                      {customClubType.trim().length > 0 && customClubType.trim().length < 2 && (
                        <p className="text-[10px] text-amber-500">
                          {t(
                            "ev_create_custom_name_min_err",
                            "Lütfen özel kulüp türü adını girin (en az 2 karakter)."
                          )}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label className={`text-[11px] font-bold block ${labelCls}`}>
                        {t("ev_create_subject_category_label", "Kategori (opsiyonel)")}
                      </label>
                      <select
                        aria-label={t("ev_create_subject_category_label", "Kategori (opsiyonel)")}
                        value={subjectCategory}
                        onChange={(e) => setSubjectCategory(e.target.value)}
                        className={`w-full px-3 py-2 rounded-xl border text-xs font-semibold focus:outline-none cursor-pointer ${inputCls}`}
                      >
                        <option value="">{t("ev_cat_none", "Kategori seçin...")}</option>
                        {SUBJECT_CATEGORIES.map((cat) => (
                          <option key={cat.value} value={cat.value}>
                            {t(cat.labelKey, cat.fallback)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>

              {/* Hedef Dil & Dinamik Seviye Alanı */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <label className={`text-xs font-bold block ${labelCls}`}>
                    {t("events_club_lang_label", "Kulüp Dili")}
                  </label>
                  <select
                    aria-label={t("events_club_lang_label", "Kulüp Dili")}
                    value={targetLang}
                    onChange={(e) => setTargetLang(e.target.value)}
                    className={`w-full px-3.5 py-2.5 rounded-xl border text-xs font-bold focus:outline-none cursor-pointer ${inputCls}`}
                  >
                    {EVENT_CLUB_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.flag} {l.label} ({l.code})
                      </option>
                    ))}
                  </select>
                </div>

                {clubType === "custom" ? (
                  <div className="space-y-1.5">
                    <label className={`text-xs font-bold block ${labelCls}`}>
                      {t("ev_create_level_audience_label", "Seviye / Hedef Kitle")}
                    </label>
                    <select
                      aria-label={t("ev_create_level_audience_label", "Seviye / Hedef Kitle")}
                      value={audienceLevel}
                      onChange={(e) => setAudienceLevel(e.target.value as CefrBand)}
                      className={`w-full px-3.5 py-2.5 rounded-xl border text-xs font-bold focus:outline-none cursor-pointer ${inputCls}`}
                    >
                      {AUDIENCE_LEVELS.map((lv) => (
                        <option key={lv.value} value={lv.value}>
                          {t(lv.labelKey, lv.fallback)}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <label className={`text-xs font-bold block ${labelCls}`}>
                      {t("ev_create_cefr_label", "CEFR Seviye Bandı")}
                    </label>
                    <div className="grid grid-cols-4 gap-1.5">
                      {CEFR_BANDS.map((band) => (
                        <button
                          key={band}
                          type="button"
                          onClick={() => setCefrLevel(band)}
                          className={`py-2.5 rounded-xl text-[11px] font-mono font-bold border transition cursor-pointer ${
                            cefrLevel === band
                              ? "bg-indigo-600 border-indigo-400 text-white shadow-sm"
                              : isDark
                              ? "bg-slate-950 border-slate-800 text-slate-400 hover:text-white"
                              : "bg-slate-50 border-slate-300 text-slate-700 hover:text-slate-950"
                          }`}
                        >
                          {band === "ALL" ? t("events_filter_all", "Tümü") : band}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Tarih, Yerel Saat & Süre Combobox Satırı (CreateClassModal ile Birebir Uyumlu) */}
              <div className={`p-3.5 rounded-2xl border space-y-3 ${subBoxCls}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className={`text-xs font-bold flex items-center gap-1.5 ${labelCls}`}>
                    <Calendar className="w-3.5 h-3.5 text-indigo-500" />
                    <span>{t("ev_create_datetime_label", "Tarih ve Yerel Saat")}</span>
                  </label>
                  <span
                    className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                      isDark
                        ? "bg-slate-900 border-slate-700 text-emerald-300"
                        : "bg-emerald-50 border-emerald-300 text-emerald-800"
                    }`}
                  >
                    {t("ev_create_your_tz", "Saat Diliminiz")}: {userTimeZone}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-[1.35fr_1fr_1fr] gap-2">
                  {/* Date Combobox (DD.MM.YYYY) */}
                  <div className="space-y-1">
                    <label className={`text-[10px] font-semibold block ${labelCls}`}>
                      {t("cls_cm_date_lbl", "Tarih")}
                    </label>
                    <div className="relative">
                      <select
                        required
                        aria-label={t("cls_cm_date_lbl", "Tarih")}
                        value={localDate}
                        onChange={(e) => setLocalDate(e.target.value)}
                        className={`w-full h-9 rounded-lg border pl-2.5 pr-7 text-xs font-medium appearance-none cursor-pointer focus:outline-none transition ${inputCls}`}
                      >
                        {dateOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-300 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
                    </div>
                  </div>

                  {/* Time Combobox (07:00 - 23:45, 15 dk aralıklar) */}
                  <div className="space-y-1">
                    <label className={`text-[10px] font-semibold block ${labelCls}`}>
                      {t("cls_cm_time_lbl", "Saat")}
                    </label>
                    <div className="relative">
                      <select
                        required
                        aria-label={t("cls_cm_time_lbl", "Saat")}
                        value={localTime}
                        onChange={(e) => setLocalTime(e.target.value)}
                        className={`w-full h-9 rounded-lg border pl-2.5 pr-7 text-xs font-medium appearance-none cursor-pointer focus:outline-none transition ${inputCls}`}
                      >
                        {timeOptions.map((slot) => (
                          <option key={slot} value={slot}>
                            {slot}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-300 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
                    </div>
                  </div>

                  {/* Duration Combobox (15 - 60 dk) */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <label className={`text-[10px] font-semibold block ${labelCls}`}>
                        {t("cls_cm_duration", "Süre")}
                      </label>
                      <span className="text-[9px] font-mono text-indigo-400 font-bold">
                        {t("ev_create_max_60_min", "Maks. 60 dk")}
                      </span>
                    </div>
                    <div className="relative">
                      <select
                        aria-label={t("cls_cm_duration", "Süre")}
                        value={durationMinutes}
                        onChange={(e) => setDurationMinutes(Math.max(15, Math.min(60, Number(e.target.value) || 45)))}
                        className={`w-full h-9 rounded-lg border pl-2.5 pr-7 text-xs font-medium appearance-none cursor-pointer focus:outline-none transition ${inputCls}`}
                      >
                        {durationSelectOptions.map((mins) => (
                          <option key={mins} value={mins}>
                            {mins} {t("events_min_short", "dk")}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-300 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
                    </div>
                  </div>
                </div>

                {/* Özel Dakika Girişi (15–60 dk) + UTC Önizleme */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-2">
                    <Clock className="w-3 h-3 text-indigo-500 shrink-0" />
                    <span className={`text-[10px] font-semibold ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                      {t("ev_create_custom_min_label", "Özel (15–60 dk)")}:
                    </span>
                    <input
                      type="number"
                      min={15}
                      max={60}
                      value={durationMinutes}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === "") {
                          setDurationMinutes(15);
                          return;
                        }
                        const num = Math.floor(Number(raw));
                        if (!Number.isFinite(num)) return;
                        setDurationMinutes(num > 60 ? 60 : Math.max(0, num));
                      }}
                      onBlur={() => {
                        setDurationMinutes((prev) => Math.max(15, Math.min(60, Number(prev) || 45)));
                      }}
                      className={`w-16 px-2 py-1 rounded-lg border text-[11px] font-mono font-bold focus:outline-none ${inputCls}`}
                    />
                  </div>
                  <p className="text-[10px] text-slate-500 font-mono">
                    {t("ev_create_utc_note", "Sunucuya otomatik UTC olarak kaydedilir:")}{" "}
                    <span className={isDark ? "text-slate-300" : "text-slate-700"}>{scheduledUtcIso || "—"}</span>
                  </p>
                </div>
              </div>

              {/* Maksimum Konuşmacı Kontenjanı */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className={`text-xs font-bold flex items-center gap-1.5 ${labelCls}`}>
                    <Users className="w-3.5 h-3.5 text-indigo-500" />
                    <span>{t("ev_create_capacity_label", "Konuşmacı Kontenjanı")}</span>
                  </label>
                  <span className={`text-xs font-mono font-black ${isDark ? "text-indigo-300" : "text-indigo-700"}`}>
                    {maxParticipants} {t("ev_create_people_unit", "Kişi")}
                  </span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={15}
                  value={maxParticipants}
                  onChange={(e) => setMaxParticipants(Number(e.target.value))}
                  className="w-full accent-indigo-500 cursor-pointer"
                />
                <div className="flex justify-between text-[10px] font-mono text-slate-500">
                  <span>4 {t("ev_create_people_unit", "Kişi")}</span>
                  <span>{t("ev_create_recommended_cap", "12 (Önerilen)")}</span>
                  <span>15 {t("ev_create_people_unit", "Kişi")}</span>
                </div>
              </div>

              {/* Yaş Grubu & Konu / Hobi Seçicileri */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <label className={`text-xs font-bold block ${labelCls}`}>
                    {t("age_group_label", "Yaş Grubu")}
                  </label>
                  <div className="relative">
                    <select
                      aria-label={t("age_group_label", "Yaş Grubu")}
                      value={ageGroup}
                      onChange={(e) => setAgeGroup(e.target.value as EventAgeGroup)}
                      className={`w-full px-3.5 py-2.5 pr-8 rounded-xl border text-xs font-bold appearance-none focus:outline-none cursor-pointer ${inputCls}`}
                    >
                      {EVENT_AGE_GROUPS.map((ag) => (
                        <option key={ag.value} value={ag.value}>
                          {ag.value === "all"
                            ? t(ag.labelKey, ag.fallback)
                            : `${ag.emoji} ${t(ag.labelKey, ag.fallback)}`}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-300 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className={`text-xs font-bold flex items-center gap-1.5 ${labelCls}`}>
                    <Tag className="w-3.5 h-3.5 text-indigo-500" />
                    <span>{t("topic_tag_label", "Konu / Hobi")}</span>
                  </label>
                  <div className="relative">
                    <select
                      aria-label={t("topic_tag_label", "Konu / Hobi")}
                      value={topicTag}
                      onChange={(e) => setTopicTag(e.target.value as EventTopicTag)}
                      className={`w-full px-3.5 py-2.5 pr-8 rounded-xl border text-xs font-bold appearance-none focus:outline-none cursor-pointer ${inputCls}`}
                    >
                      {EVENT_TOPIC_TAGS.map((tag) => (
                        <option key={tag.value} value={tag.value}>
                          {tag.value === "general"
                            ? t(tag.labelKey, tag.fallback)
                            : `${tag.emoji} ${t(tag.labelKey, tag.fallback)}`}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-300 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                  </div>
                </div>
              </div>

              {/* Haftalık Tekrar (Weekly Recurring) Anahtarı */}
              <button
                type="button"
                onClick={() => setIsRecurring((prev) => !prev)}
                className={`w-full p-3.5 rounded-2xl border text-left transition cursor-pointer flex items-center justify-between gap-3 ${
                  isRecurring
                    ? isDark
                      ? "bg-indigo-500/15 border-indigo-400/60"
                      : "bg-indigo-50 border-indigo-400"
                    : subBoxCls
                }`}
              >
                <div className="space-y-0.5 min-w-0">
                  <div className={`text-xs font-black flex items-center gap-1.5 ${isDark ? "text-white" : "text-slate-900"}`}>
                    <span>🔁</span>
                    <span>
                      {t("ev_create_recurring_label", "Her hafta aynı gün ve saatte tekrarla")}
                    </span>
                  </div>
                  <p className={`text-[11px] leading-snug ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                    {t(
                      "ev_create_recurring_desc",
                      "Oturum bittiğinde gelecek haftanın kulübü otomatik açılır (aktif kotanızdan yalnızca 1 slot kullanır)."
                    )}
                  </p>
                </div>

                <div
                  className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                    isRecurring
                      ? "bg-indigo-600 justify-end"
                      : isDark
                      ? "bg-slate-700 justify-start"
                      : "bg-slate-300 justify-start"
                  }`}
                >
                  <span className="w-5 h-5 rounded-full bg-white shadow-sm block" />
                </div>
              </button>
            </div>
          )}

          {/* =============================================================== */}
          {/* ADIM 2: ZORUNLU PEDAGOJİK MATERYAL                              */}
          {/* =============================================================== */}
          {step === 2 && (
            <div className="space-y-5 animate-in fade-in duration-150">
              {/* Zorunlu En Az 3 Tartışma Sorusu */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className={`text-xs font-bold flex items-center gap-1.5 ${labelCls}`}>
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    <span>
                      {t("ev_create_prompts_label", "Tartışma Soruları")} <span className="text-rose-500">*</span>
                    </span>
                  </label>
                  <span
                    className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${
                      filledPrompts.length >= 3
                        ? isDark
                          ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                          : "bg-emerald-100 border-emerald-300 text-emerald-800"
                        : isDark
                        ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
                        : "bg-amber-100 border-amber-300 text-amber-800"
                    }`}
                  >
                    {filledPrompts.length}/3 {t("ev_create_prompts_required", "Zorunlu Soru")}
                  </span>
                </div>

                <div className="space-y-2">
                  {prompts.map((val, idx) => (
                    <div key={idx} className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="w-6 text-center text-xs font-mono font-bold text-slate-500 shrink-0">
                          {idx + 1}.
                        </span>
                        <input
                          type="text"
                          value={val}
                          onChange={(e) => handlePromptChange(idx, e.target.value)}
                          placeholder={
                            idx === 0
                              ? "What daily habit helped you improve your language skills most?"
                              : idx === 1
                              ? "Do you prefer learning through stories or live discussions?"
                              : "Which real-life scenario feels most challenging in this language?"
                          }
                          className={`flex-1 px-3.5 py-2 rounded-xl border text-xs focus:outline-none transition ${inputCls}`}
                        />
                        <span
                          className={`w-10 text-right text-[10px] font-mono shrink-0 ${
                            val.trim().length >= 10 ? "text-emerald-400" : "text-amber-400"
                          }`}
                        >
                          {val.trim().length}/10+
                        </span>
                        {prompts.length > 3 && (
                          <button
                            type="button"
                            onClick={() => handleRemovePromptField(idx)}
                            className={`p-2 rounded-xl transition cursor-pointer shrink-0 ${
                              isDark
                                ? "bg-slate-800 hover:bg-rose-950/60 text-slate-400 hover:text-rose-300"
                                : "bg-slate-200 hover:bg-rose-100 text-slate-600 hover:text-rose-700"
                            }`}
                            aria-label={t("ev_create_remove_prompt", "Soruyu sil")}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      {val.trim().length > 0 && val.trim().length < 10 && (
                        <p className="pl-8 text-[10px] text-amber-500">
                          {t("ev_create_prompt_min_err", "Her soru en az 10 karakter olmalıdır.")}
                        </p>
                      )}
                    </div>
                  ))}
                </div>

                {prompts.length < 6 && (
                  <button
                    type="button"
                    onClick={handleAddPromptField}
                    className={`inline-flex items-center gap-1.5 text-xs font-bold transition cursor-pointer ${
                      isDark ? "text-indigo-400 hover:text-indigo-300" : "text-indigo-700 hover:text-indigo-900"
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t("ev_create_add_prompt", "Ek Tartışma Sorusu Ekle")}</span>
                  </button>
                )}
              </div>

              {/* Ortak Okuma / İnceleme Metni */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className={`text-xs font-bold flex items-center gap-1.5 ${labelCls}`}>
                    <BookOpen className="w-3.5 h-3.5 text-emerald-500" />
                    <span>{t("ev_create_reading_text_label", "Ortak Metin / İnceleme Parçası")}</span>
                    {isReadingTextRequired && <span className="text-rose-500">*</span>}
                  </label>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                      isReadingTextRequired
                        ? isDark
                          ? "bg-rose-500/15 border-rose-500/40 text-rose-300"
                          : "bg-rose-100 border-rose-300 text-rose-800"
                        : isDark
                        ? "bg-slate-800 border-slate-700 text-slate-400"
                        : "bg-slate-100 border-slate-300 text-slate-600"
                    }`}
                  >
                    {isReadingTextRequired
                      ? t("ev_create_required_rw", "Okuma/Yazma için Zorunlu")
                      : t("ev_create_optional", "İsteğe Bağlı")}
                  </span>
                </div>
                <textarea
                  rows={4}
                  value={readingText}
                  onChange={(e) => setReadingText(e.target.value)}
                  placeholder={
                    isReadingTextRequired
                      ? t(
                          "ev_create_reading_placeholder_req",
                          "Oturumda birlikte okunacak veya incelenecek kısa makale / paragrafı buraya yapıştırın..."
                        )
                      : t(
                          "ev_create_reading_placeholder_opt",
                          "İsterseniz konuşma öncesi katılımcıların okuyacağı kısa bir giriş metni ekleyin..."
                        )
                  }
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-xs focus:outline-none transition resize-y ${inputCls}`}
                />
              </div>

              {/* Hedef Kelimeler (Opsiyonel -> SM-2 Destesine Aktarılacak) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className={`text-xs font-bold flex items-center gap-1.5 ${labelCls}`}>
                    <Tag className="w-3.5 h-3.5 text-cyan-500" />
                    <span>{t("ev_create_target_vocab_label", "Hedef Kelimeler (Opsiyonel)")}</span>
                  </label>
                  <span className="text-[10px] text-slate-500">
                    {t("ev_create_vocab_sm2_hint", "Oturum sonunda SM-2 destesine aktarılır")}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={vocabInput}
                    onChange={(e) => setVocabInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddVocab();
                      }
                    }}
                    placeholder={t("ev_create_vocab_placeholder", "Virgülle ayırarak yazın (örn: resilient, paradigm, fluent)")}
                    className={`flex-1 px-3.5 py-2 rounded-xl border text-xs focus:outline-none ${inputCls}`}
                  />
                  <button
                    type="button"
                    onClick={handleAddVocab}
                    className={`px-3.5 py-2 rounded-xl border text-xs font-bold transition cursor-pointer shrink-0 ${
                      isDark
                        ? "bg-slate-800 hover:bg-slate-700 border-slate-700 text-white"
                        : "bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-900"
                    }`}
                  >
                    {t("ev_create_btn_add", "+ Ekle")}
                  </button>
                </div>

                {targetVocabulary.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {targetVocabulary.map((word, idx) => (
                      <span
                        key={`${word}-${idx}`}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold ${
                          isDark
                            ? "bg-cyan-500/15 border-cyan-500/35 text-cyan-200"
                            : "bg-cyan-50 border-cyan-300 text-cyan-900"
                        }`}
                      >
                        <span>{word}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveVocab(word)}
                          className="opacity-70 hover:opacity-100 cursor-pointer"
                          aria-label={word}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* ADIM 3: KATILIM MODELİ & ÖĞRENCİ BULMA HUNİSİ                   */}
          {/* =============================================================== */}
          {step === 3 && (
            <div className="space-y-3 animate-in fade-in duration-150">
              {/* Katılım Ücreti Seçenekleri (Ücretsiz vs Serbest Bilet Ücreti) */}
              <div className="space-y-2">
                <label className={`text-xs font-bold block ${labelCls}`}>
                  {t("ev_create_fee_label", "Katılım Ücreti")}
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {/* Seçenek 1: Ücretsiz */}
                  <button
                    type="button"
                    onClick={() => setIsPaidTicket(false)}
                    className={`p-3 rounded-2xl border-2 text-left transition cursor-pointer space-y-1 ${
                      !isPaidTicket
                        ? isDark
                          ? "border-emerald-500/70 bg-emerald-950/30 shadow-md"
                          : "border-emerald-500 bg-emerald-50 shadow-sm"
                        : isDark
                        ? "border-slate-800 bg-slate-950/60 hover:border-slate-700"
                        : "border-slate-300 bg-slate-50 hover:border-slate-400"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-xs font-black ${isDark ? "text-emerald-300" : "text-emerald-800"}`}>
                        🟢 {t("ev_create_free_title", "Ücretsiz (PRO Üyelere Dahil)")}
                      </span>
                      {!isPaidTicket && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            isDark
                              ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                              : "bg-emerald-100 text-emerald-800 border-emerald-300"
                          }`}
                        >
                          {t("ev_create_selected", "Seçili")}
                        </span>
                      )}
                    </div>
                    <p className={`text-[11px] leading-relaxed ${isDark ? "text-slate-300" : "text-slate-600"}`}>
                      {t("ev_create_free_desc", "Tüm PRO üyeler ek ücret ödemeden kulübünüze kayıt olabilir.")}
                    </p>
                  </button>

                  {/* Seçenek 2: Ücretli Bilet */}
                  <button
                    type="button"
                    onClick={() => setIsPaidTicket(true)}
                    className={`p-3 rounded-2xl border-2 text-left transition cursor-pointer space-y-1 ${
                      isPaidTicket
                        ? isDark
                          ? "border-amber-500/75 bg-amber-950/25 shadow-md"
                          : "border-amber-500 bg-amber-50 shadow-sm"
                        : isDark
                        ? "border-slate-800 bg-slate-950/60 hover:border-slate-700"
                        : "border-slate-300 bg-slate-50 hover:border-slate-400"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-xs font-black ${isDark ? "text-amber-300" : "text-amber-800"}`}>
                        💰 {t("ev_create_paid_title", "Ücretli Bilet (Kendi Fiyatını Belirle)")}
                      </span>
                      {isPaidTicket && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            isDark
                              ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                              : "bg-amber-100 text-amber-800 border-amber-300"
                          }`}
                        >
                          {t("ev_create_selected", "Seçili")}
                        </span>
                      )}
                    </div>
                    <p className={`text-[11px] leading-relaxed ${isDark ? "text-slate-300" : "text-slate-600"}`}>
                      {t("ev_create_paid_desc", "İstediğiniz bilet tutarını (1 USD, 50 TL vb.) özgürce belirleyin.")}
                    </p>
                  </button>
                </div>

                {/* Ücretli Bilet Tutar & Para Birimi Alanı */}
                {isPaidTicket && (
                  <div
                    className={`p-3 rounded-2xl border space-y-2.5 animate-in fade-in duration-150 ${
                      isDark
                        ? "bg-amber-500/10 border-amber-500/35"
                        : "bg-amber-50 border-amber-300"
                    }`}
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2 space-y-1">
                        <label className={`text-[11px] font-bold block ${isDark ? "text-amber-200" : "text-amber-900"}`}>
                          {t("ev_create_ticket_amount", "Bilet Tutarı")}
                        </label>
                        <input
                          type="number"
                          min="0.01"
                          max={activeAmlLimits.max}
                          step="any"
                          value={ticketPrice}
                          onChange={(e) => setTicketPrice(e.target.value)}
                          placeholder="0.01"
                          className={`w-full px-3.5 py-2.5 rounded-xl border text-sm font-mono font-bold focus:outline-none ${
                            amlPriceError
                              ? "border-rose-500 ring-1 ring-rose-500/40"
                              : ""
                          } ${inputCls}`}
                        />
                      </div>

                      <div className="space-y-1">
                        <label className={`text-[11px] font-bold block ${isDark ? "text-amber-200" : "text-amber-900"}`}>
                          {t("ev_create_currency", "Para Birimi")}
                        </label>
                        <select
                          value={currency}
                          onChange={(e) => {
                            const nextCur = e.target.value as SupportedCurrency;
                            const prevDefault = String(EVENT_AML_LIMITS[currency].defaultPrice);
                            setCurrency(nextCur);
                            if (ticketPrice.trim() === "" || ticketPrice.trim() === prevDefault) {
                              setTicketPrice(String(EVENT_AML_LIMITS[nextCur].defaultPrice));
                            }
                          }}
                          className={`w-full px-3.5 py-2.5 rounded-xl border text-xs font-bold focus:outline-none cursor-pointer ${inputCls}`}
                        >
                          <option value="TRY">🇹🇷 TRY (₺)</option>
                          <option value="USD">🇺🇸 USD ($)</option>
                          <option value="EUR">🇪🇺 EUR (€)</option>
                        </select>
                      </div>
                    </div>

                    {/* Yalnızca <= 0 veya üst limit aşımında uyarı göster */}
                    {amlPriceError && (
                      <div
                        className={`p-2.5 rounded-xl border text-[11px] flex items-start gap-2 font-semibold ${
                          isDark
                            ? "bg-rose-950/60 border-rose-700 text-rose-200"
                            : "bg-rose-50 border-rose-300 text-rose-900"
                        }`}
                      >
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{amlPriceError}</span>
                      </div>
                    )}

                    <div
                      className={`flex flex-wrap items-center justify-between gap-2 text-[11px] pt-1 border-t ${
                        isDark
                          ? "text-amber-100/90 border-amber-500/20"
                          : "text-amber-900 border-amber-200"
                      }`}
                    >
                      <span>{t("ev_create_split_note", "Tahsilatın %88'i organizatöre, %12'si platforma aktarılır.")}</span>
                      {!amlPriceError && parsedTicketPriceLive > 0 && (
                        <span className={`font-mono font-bold ${isDark ? "text-emerald-300" : "text-emerald-700"}`}>
                          {t("ev_create_net_payout", "Net Hakediş")}: {(parsedTicketPriceLive * 0.88).toFixed(2)}{" "}
                          {currency === "TRY" ? "₺" : currency}
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Öğrenci Bulma Hunisi (linked_class_id) */}
              <div
                className={`p-3 rounded-2xl border space-y-2 ${
                  isDark
                    ? "bg-slate-950/80 border-indigo-500/30"
                    : "bg-indigo-50/60 border-indigo-200"
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <div
                    className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${
                      isDark
                        ? "bg-indigo-500/20 border-indigo-500/35 text-indigo-300"
                        : "bg-indigo-100 border-indigo-300 text-indigo-700"
                    }`}
                  >
                    <GraduationCap className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h4 className={`text-xs font-black ${isDark ? "text-white" : "text-slate-900"}`}>
                      {t("ev_create_funnel_title", "Öğrenci Bulma Hunisi (İsteğe Bağlı)")}
                    </h4>
                    <p className={`text-[11px] leading-snug mt-0.5 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                      {t("ev_create_funnel_desc", "Bu kulüpten memnun kalan katılımcılara önerilecek kendi özel sınıfımı bağla")}
                    </p>
                  </div>
                </div>

                {loadingClasses ? (
                  <div className={`flex items-center gap-2 text-xs py-1 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500" />
                    <span>{t("ev_create_loading_classes", "Sınıflarınız yükleniyor...")}</span>
                  </div>
                ) : teacherClasses.length === 0 ? (
                  <p className="text-[11px] text-slate-500 italic">
                    {t("ev_create_no_classes", "Henüz kendi açtığınız aktif bir sınıf bulunmuyor. Sınıf bağlamadan devam edebilirsiniz.")}
                  </p>
                ) : (
                  <select
                    value={linkedClassId}
                    onChange={(e) => setLinkedClassId(e.target.value)}
                    className={`w-full px-3.5 py-2.5 rounded-xl border text-xs font-semibold focus:outline-none cursor-pointer ${inputCls}`}
                  >
                    <option value="">{t("ev_create_no_linked_class", "Bağlı sınıf yok (İsteğe bağlı)")}</option>
                    {teacherClasses.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.name} {cls.code ? `(${cls.code})` : ""}{" "}
                        {cls.price > 0
                          ? `• ${cls.price} ${cls.currency === "TRY" ? "TL" : cls.currency}`
                          : `• ${t("ev_create_free_tag", "Ücretsiz")}`}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Yayın Öncesi Özet Onay Kartı */}
              <div className={`p-3.5 rounded-2xl border text-xs space-y-2.5 ${subBoxCls}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-black uppercase tracking-wider text-indigo-400">
                    {t("events_confirm_summary", "Yayın Öncesi Özet Onayı")}
                  </span>
                  <span className={`text-[10px] font-mono ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                    {localDate} • {localTime}
                  </span>
                </div>
                <div className={`font-bold ${isDark ? "text-white" : "text-slate-900"}`}>{title.trim()}</div>
                {description.trim() && (
                  <p className={`text-[11px] line-clamp-2 ${isDark ? "text-slate-300" : "text-slate-600"}`}>
                    {description.trim()}
                  </p>
                )}
                <div className={`flex flex-wrap items-center gap-2 text-[11px] ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                  {(() => {
                    const card = CLUB_CARDS_META.find((c) => c.type === clubType);
                    const typeLabel =
                      clubType === "custom"
                        ? customClubType.trim() || t("events_type_custom", "Özel / Konu Kulübü")
                        : card
                        ? t(card.titleKey, card.titleFallback)
                        : "";
                    return (
                      <span>
                        {card?.emoji} {typeLabel}
                      </span>
                    );
                  })()}
                  <span>•</span>
                  <span>{targetLang}</span>
                  <span>•</span>
                  <span>{clubType === "custom" ? audienceLevel : cefrLevel}</span>
                  <span>•</span>
                  <span>{durationMinutes} {t("events_min_short", "dk")}</span>
                  <span>•</span>
                  <span>{maxParticipants} {t("events_speakers_label", "Konuşmacı")}</span>
                  <span>•</span>
                  <span>{filledPrompts.length} {t("ev_create_questions_unit", "Soru")}</span>
                </div>
                <div
                  className={`p-2 rounded-xl border text-[11px] leading-snug ${
                    isDark
                      ? "bg-amber-500/10 border-amber-500/30 text-amber-200"
                      : "bg-amber-50 border-amber-300 text-amber-900"
                  }`}
                >
                  {t(
                    "events_rule_notice",
                    "İptal & No-Show Kuralı: Son 30 günde 2 veya daha fazla iptal 24 saat bekleme süresi uygular."
                  )}
                </div>
                <label className="flex items-start gap-2 cursor-pointer select-none pt-0.5">
                  <input
                    type="checkbox"
                    checked={confirmedSummary}
                    onChange={(e) => setConfirmedSummary(e.target.checked)}
                    className="mt-0.5 accent-indigo-600 cursor-pointer"
                  />
                  <span className={`text-[11px] font-semibold ${isDark ? "text-slate-200" : "text-slate-800"}`}>
                    {t(
                      "ev_create_confirm_checkbox",
                      "Bilgileri ve iptal / no-show kuralını okudum, onaylıyorum."
                    )}
                  </span>
                </label>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* 4. EKRAN: BAŞARI & DAVET LİNKİ                                  */}
          {/* =============================================================== */}
          {step === 4 && createdEvent && (
            <div className="space-y-5 text-center animate-in zoom-in-95 duration-200 py-2">
              {createdEvent.visibility_status === "draft_invite_only" ? (
                <div
                  className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border text-xs font-black ${
                    isDark
                      ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
                      : "bg-amber-100 border-amber-300 text-amber-800"
                  }`}
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>🔒 {t("ev_create_invite_only_badge", "Şu An Davete Özel (Vitrine Çıkış Eşiği: 0 / 2 Katılımcı)")}</span>
                </div>
              ) : (
                <div
                  className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border text-xs font-black ${
                    isDark
                      ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                      : "bg-emerald-100 border-emerald-300 text-emerald-800"
                  }`}
                >
                  <Globe2 className="w-3.5 h-3.5" />
                  <span>🌍 {t("events_status_public", "Vitrinde Yayında")}</span>
                </div>
              )}

              <div className="max-w-lg mx-auto space-y-2">
                <h3 className={`text-lg sm:text-xl font-black ${isDark ? "text-white" : "text-slate-900"}`}>
                  {createdEvent.title}
                </h3>
                {createdEvent.visibility_status === "draft_invite_only" && (
                  <p className={`text-xs sm:text-sm leading-relaxed ${isDark ? "text-slate-300" : "text-slate-600"}`}>
                    {t(
                      "ev_create_threshold_desc",
                      "Etkinlik çöplüğünü önlemek için kulübünüz genel vitrinde yayınlanmadan önce davet linkinizle en az 2 katılımcının kayıt olması gerekir."
                    )}
                  </p>
                )}
              </div>

              {/* Davet Linki Kutusu */}
              <div className={`p-4 rounded-2xl border space-y-3 text-left ${subBoxCls}`}>
                <div className="flex items-center justify-between text-[11px]">
                  <span className={`font-bold uppercase tracking-wider ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                    {t("ev_create_invite_link_hdr", "Özel Kulüp Davet Linkiniz")}
                  </span>
                  <span
                    className={`font-mono font-black px-2 py-0.5 rounded-md border ${
                      isDark
                        ? "text-indigo-300 bg-indigo-500/15 border-indigo-500/30"
                        : "text-indigo-700 bg-indigo-100 border-indigo-300"
                    }`}
                  >
                    {createdEvent.invite_slug}
                  </span>
                </div>

                <div
                  className={`p-2.5 rounded-xl border font-mono text-xs break-all select-all ${
                    isDark
                      ? "bg-slate-900 border-slate-800 text-slate-200"
                      : "bg-white border-slate-300 text-slate-800"
                  }`}
                >
                  {inviteUrl}
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={handleCopyInvite}
                    className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition cursor-pointer ${
                      copiedLink
                        ? isDark
                          ? "bg-emerald-500/20 border border-emerald-500/50 text-emerald-300"
                          : "bg-emerald-100 border border-emerald-400 text-emerald-800"
                        : "bg-indigo-600 hover:bg-indigo-500 text-white shadow-md shadow-indigo-600/25"
                    }`}
                  >
                    {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    <span>
                      {copiedLink
                        ? t("ev_create_link_copied", "Davet Linki Kopyalandı!")
                        : `📋 ${t("ev_create_copy_link", "Davet Linkini Kopyala")}`}
                    </span>
                  </button>

                  <a
                    href={whatsappShareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center justify-center gap-2 shadow-md shadow-emerald-600/20 transition"
                  >
                    <Share2 className="w-4 h-4" />
                    <span>{t("ev_create_share_wa", "WhatsApp ile Paylaş")}</span>
                  </a>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
                <Link
                  href={`/events/${encodeURIComponent(createdEvent.invite_slug || createdEvent.id)}`}
                  onClick={onClose}
                  className={`w-full sm:w-auto px-5 py-2.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 transition ${
                    isDark
                      ? "bg-slate-800 hover:bg-slate-700 border-slate-700 text-white"
                      : "bg-slate-900 hover:bg-slate-800 border-slate-900 text-white"
                  }`}
                >
                  <span>{t("ev_create_open_club_page", "Kulüp Sayfasını Aç")}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </Link>

                <button
                  type="button"
                  onClick={onClose}
                  className={`w-full sm:w-auto px-5 py-2.5 rounded-xl border text-xs font-bold transition cursor-pointer ${
                    isDark
                      ? "bg-slate-950 hover:bg-slate-800 border-slate-800 text-slate-300 hover:text-white"
                      : "bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-800"
                  }`}
                >
                  {t("ev_create_back_to_discover", "Vitrine Dön")}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* ALT AKSİYON ÇUBUĞU (ADIM 1-3) */}
        {step < 4 && (
          <div
            className={`px-5 sm:px-6 py-3 border-t flex items-center justify-between gap-3 shrink-0 ${
              isDark
                ? "border-slate-800 bg-slate-950/70"
                : "border-slate-200 bg-slate-50"
            }`}
          >
            {step > 1 ? (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  setErrorMsg(null);
                  setStep((prev) => (prev === 3 ? 2 : 1));
                }}
                className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 ${
                  isDark
                    ? "bg-slate-800 hover:bg-slate-700 text-slate-200"
                    : "bg-slate-200 hover:bg-slate-300 text-slate-800"
                }`}
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{t("ev_create_btn_back", "Geri")}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className={`px-4 py-2.5 rounded-xl border text-xs font-bold transition cursor-pointer ${
                  isDark
                    ? "bg-slate-900 hover:bg-slate-800 border-slate-800 text-slate-400 hover:text-white"
                    : "bg-white hover:bg-slate-100 border-slate-300 text-slate-700"
                }`}
              >
                {t("ev_create_btn_cancel", "İptal")}
              </button>
            )}

            {step === 1 && (
              <button
                type="button"
                disabled={!isStep1Valid}
                onClick={() => {
                  setErrorMsg(null);
                  setStep(2);
                }}
                className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-black flex items-center gap-1.5 shadow-md shadow-indigo-600/25 transition cursor-pointer disabled:cursor-not-allowed"
              >
                <span>{t("ev_create_btn_next_material", "İleri: Pedagojik Materyal")}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}

            {step === 2 && (
              <button
                type="button"
                disabled={!isStep2Valid}
                onClick={() => {
                  setErrorMsg(null);
                  setStep(3);
                }}
                className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-black flex items-center gap-1.5 shadow-md shadow-indigo-600/25 transition cursor-pointer disabled:cursor-not-allowed"
              >
                <span>{t("ev_create_btn_next_publish", "İleri: Katılım & Yayın")}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}

            {step === 3 && (
              <button
                type="button"
                disabled={isSubmitting || Boolean(amlPriceError) || !confirmedSummary}
                onClick={() => void handleCreateEvent()}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-xs font-black flex items-center gap-2 shadow-lg shadow-indigo-600/30 transition active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{t("ev_create_btn_submitting", "Denetleniyor & Oluşturuluyor...")}</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>{t("ev_create_btn_submit", "Kulübü Oluştur & Davet Linki Al")}</span>
                  </>
                )}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
