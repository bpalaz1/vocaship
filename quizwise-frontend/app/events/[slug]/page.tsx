"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  LiveKitRoom,
  RoomAudioRenderer,
  VideoTrack,
  useTracks,
  useParticipants,
  useLocalParticipant,
  useRoomContext,
  isTrackReference,
} from "@livekit/components-react";
import { RoomEvent, Track } from "livekit-client";
import {
  ArrowLeft,
  Calendar,
  Clock,
  Star,
  Users,
  MessageSquare,
  Lock,
  Copy,
  Check,
  Mic,
  MicOff,
  Video,
  VideoOff,
  Headphones,
  Flag,
  LogOut,
  Play,
  Square,
  ChevronLeft,
  ChevronRight,
  Volume2,
  BookOpen,
  Sparkles,
  Loader2,
  AlertTriangle,
  School,
  ArrowUpRight,
  UserX,
  Crown,
  Hand,
  Ban,
  X,
  Image as ImageIcon,
} from "lucide-react";
import { useAuth, getAuthToken } from "../../context/AuthContext";
import { useProfile } from "../../context/ProfileContext";
import { useLanguage } from "../../context/LanguageContext";
import { useAppTheme } from "../../context/ThemeContext";
import { API_BASE } from "../../config";
import { getEffectiveTimezone } from "../../utils/countries";
import EventCompletionModal from "../components/EventCompletionModal";
import EventSmartBoard from "../components/EventSmartBoard";
import { useVirtualBackground } from "../../components/board/useVirtualBackground";
import { VirtualBackgroundModal } from "../../components/board/VirtualBackgroundModal";
import {
  LiveRoomChatPanel,
  playChatPing,
  type LiveRoomChatMessage,
} from "../../components/board/LiveRoomChatPanel";
import {
  useVideoDockPosition,
  getDockContainerFlexClass,
  VideoDockSwitcher,
  VideoDockSplitter,
  CollapsedVideoPanelPill,
} from "../../components/board/useVideoDockPosition";
import { requestSessionNotificationPermission } from "../../utils/calendarUtils";
import WalletTopUpModal, {
  dispatchWalletUpdated,
  formatWalletAmount,
  WALLET_UPDATED_EVENT,
  WalletState,
} from "../../components/payments/WalletTopUpModal";
import {
  useSessionCountdown,
  SessionCountdownBadge,
} from "../../components/shared/SessionCountdownGate";
import {
  EventItem,
  ClubType,
  formatLocalEventDateTime,
  formatLocalEventClock,
  isEventTrulyLive,
  normalizeEventItem,
} from "../types";

const CLUB_BADGES: Record<
  ClubType,
  { emoji: string; labelKey: string; fallback: string; badgeDark: string; badgeLight: string }
> = {
  speaking: {
    emoji: "🎙️",
    labelKey: "events_type_speaking",
    fallback: "Konuşma Kulübü",
    badgeDark: "bg-indigo-500/15 border-indigo-400/40 text-indigo-300",
    badgeLight: "bg-indigo-100 border-indigo-300 text-indigo-800",
  },
  reading: {
    emoji: "📖",
    labelKey: "events_type_reading",
    fallback: "Okuma Kulübü",
    badgeDark: "bg-emerald-500/15 border-emerald-400/40 text-emerald-300",
    badgeLight: "bg-emerald-100 border-emerald-300 text-emerald-800",
  },
  writing: {
    emoji: "✍️",
    labelKey: "events_type_writing",
    fallback: "Yazma Kulübü",
    badgeDark: "bg-amber-500/15 border-amber-400/40 text-amber-300",
    badgeLight: "bg-amber-100 border-amber-300 text-amber-800",
  },
  custom: {
    emoji: "🎯",
    labelKey: "events_type_custom",
    fallback: "Özel Kulüp",
    badgeDark: "bg-fuchsia-500/15 border-fuchsia-400/40 text-fuchsia-300",
    badgeLight: "bg-fuchsia-100 border-fuchsia-300 text-fuchsia-800",
  },
};

function mapTargetLangToSpeechLocale(targetLang?: string): string {
  const code = String(targetLang || "EN").trim().toUpperCase();
  switch (code) {
    case "DE":
      return "de-DE";
    case "ES":
      return "es-ES";
    case "FR":
      return "fr-FR";
    case "TR":
      return "tr-TR";
    default:
      return "en-US";
  }
}

function speakWord(word: string, targetLang?: string, onDone?: () => void) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    onDone?.();
    return;
  }
  const clean = word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").trim();
  if (!clean) {
    onDone?.();
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(clean);
    utter.lang = mapTargetLangToSpeechLocale(targetLang);
    utter.rate = 0.9;
    utter.onend = () => onDone?.();
    utter.onerror = () => onDone?.();
    window.speechSynthesis.speak(utter);
  } catch {
    onDone?.();
  }
}

interface ClubLiveStageProps {
  event: EventItem;
  userId: string;
  userName: string;
  role: "speaker" | "listener";
  isHost: boolean;
  onEventUpdated: (patch: Partial<EventItem>) => void;
  onRoleChanged: (newRole: "speaker" | "listener", newToken: string, newServerUrl?: string) => void;
  onAutoArchiveStart?: () => void;
  onEventEndedByHost?: () => void;
  onWordPronounced?: (word: string) => void;
  onLeaveRoom: (openCompletion?: boolean, wasBanned?: boolean) => void;
}

function ClubLiveStage({
  event,
  userId,
  userName,
  role,
  isHost,
  onEventUpdated,
  onRoleChanged,
  onAutoArchiveStart,
  onEventEndedByHost,
  onWordPronounced,
  onLeaveRoom,
}: ClubLiveStageProps) {
  const router = useRouter();
  const { user } = useAuth();
  const { t } = useLanguage();
  const { isDark } = useAppTheme();
  const room = useRoomContext();
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();
  const participants = useParticipants();
  const cameraTracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: false }]);

  const canPublish = isHost || role === "speaker";
  const prompts = useMemo(
    () => (Array.isArray(event.discussion_prompts) ? event.discussion_prompts : []),
    [event.discussion_prompts]
  );
  const vocabList = useMemo(() => {
    const raw = Array.isArray(event.target_vocabulary) ? event.target_vocabulary : [];
    return raw
      .map((item) => (typeof item === "string" ? item : String(item?.word || "")))
      .map((w) => w.trim())
      .filter(Boolean);
  }, [event.target_vocabulary]);

  const [promptIndex, setPromptIndex] = useState(0);
  const [isBoardActive, setIsBoardActive] = useState(false);
  const [activeSpokenWord, setActiveSpokenWord] = useState<string | null>(null);
  const [statusLoading, setStatusLoading] = useState<"start" | "complete" | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportCategory, setReportCategory] = useState<string>("audio_disruption");
  const [reportTargetUserId, setReportTargetUserId] = useState<string>("");
  const [reportReason, setReportReason] = useState("");
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [roomToast, setRoomToast] = useState<string | null>(null);
  const [handRaised, setHandRaised] = useState(false);
  const [raisedHands, setRaisedHands] = useState<
    Record<string, { userId: string; userName: string; at: number }>
  >({});
  const [participantRoles, setParticipantRoles] = useState<Record<string, "speaker" | "listener">>({});
  const [promotingUserId, setPromotingUserId] = useState<string | null>(null);
  const [kickingUserId, setKickingUserId] = useState<string | null>(null);
  const [copiedRoomInvite, setCopiedRoomInvite] = useState(false);
  const [isVirtualBgOpen, setIsVirtualBgOpen] = useState(false);
  const [showEndSessionModal, setShowEndSessionModal] = useState(false);
  const eventEndedHandledRef = useRef(false);

  // Canlı Sohbet (LiveKit DataChannel) durumları
  const [activeRightTab, setActiveRightTab] = useState<"participants" | "chat">("participants");
  const [chatMessages, setChatMessages] = useState<LiveRoomChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [unreadCount, setUnreadCount] = useState(0);
  const [chatToast, setChatToast] = useState<{ senderName: string; text: string; isHost: boolean } | null>(null);
  const activeRightTabRef = useRef<"participants" | "chat">("participants");
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const chatToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isVideoPanelCollapsedRef = useRef(false);
  activeRightTabRef.current = activeRightTab;
  const {
    effectiveDockPosition: videoDockPosition,
    setDockPosition: setVideoDockPosition,
    isHorizontal: isVideoDockHorizontal,
    videoPanelWidth,
    videoPanelHeight,
    setVideoPanelWidth,
    setVideoPanelHeight,
    resetVideoPanelSize,
    isVideoPanelCollapsed,
    toggleVideoPanelCollapsed,
  } = useVideoDockPosition("right");
  isVideoPanelCollapsedRef.current = isVideoPanelCollapsed;

  useEffect(() => {
    if (activeRightTab === "chat" && !isVideoPanelCollapsed) {
      setUnreadCount(0);
      chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [chatMessages.length, activeRightTab, isVideoPanelCollapsed]);

  useEffect(() => {
    return () => {
      if (chatToastTimerRef.current) clearTimeout(chatToastTimerRef.current);
    };
  }, []);

  const openChatFromToast = useCallback(() => {
    setActiveRightTab("chat");
    setUnreadCount(0);
    setChatToast(null);
    if (isVideoPanelCollapsed) {
      toggleVideoPanelCollapsed();
    }
    if (chatToastTimerRef.current) {
      clearTimeout(chatToastTimerRef.current);
      chatToastTimerRef.current = null;
    }
  }, [isVideoPanelCollapsed, toggleVideoPanelCollapsed]);

  const virtualBg = useVirtualBackground({
    room,
    localParticipant,
    isCameraEnabled,
  });

  // Planlanan süre + 30 dakikalık tampon (grace period) takibi
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [isAutoArchiving, setIsAutoArchiving] = useState<boolean>(false);
  const [isGraceBannerDismissed, setIsGraceBannerDismissed] = useState<boolean>(false);
  const graceAutoCollapsedRef = useRef<boolean>(false);
  const autoCloseTriggeredRef = useRef<boolean>(false);

  const scheduledMs = useMemo(() => {
    const parsed = Date.parse(event.scheduled_at || "");
    return Number.isFinite(parsed) ? parsed : null;
  }, [event.scheduled_at]);

  const durationMs = Math.max(1, Number(event.duration_minutes || 45)) * 60 * 1000;
  const plannedEndMs = scheduledMs !== null ? scheduledMs + durationMs : null;
  const hardEndMs = plannedEndMs !== null ? plannedEndMs + 30 * 60 * 1000 : null;
  const isOvertime = plannedEndMs !== null && nowMs >= plannedEndMs;
  const isHardExpired = hardEndMs !== null && nowMs >= hardEndMs;
  const remainingGraceMin =
    hardEndMs !== null ? Math.max(0, Math.ceil((hardEndMs - nowMs) / 60000)) : 30;

  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Uyarı şeridi ilk açıldığında 8 saniye sonra otomatik olarak kompakt rozete küçülsün
  useEffect(() => {
    if (!isOvertime || isAutoArchiving || graceAutoCollapsedRef.current) return;
    const collapseTimer = setTimeout(() => {
      graceAutoCollapsedRef.current = true;
      setIsGraceBannerDismissed(true);
    }, 8000);
    return () => clearTimeout(collapseTimer);
  }, [isOvertime, isAutoArchiving]);

  // 30 dakikalık tampon süre tamamen dolduğunda oturumu 'completed' yapıp /events'e yönlendir
  useEffect(() => {
    if (!isHardExpired || autoCloseTriggeredRef.current) return;
    autoCloseTriggeredRef.current = true;
    setIsAutoArchiving(true);
    onAutoArchiveStart?.();

    const finalizeAndRedirect = async () => {
      try {
        const cleanBase = API_BASE.replace(/\/+$/, "");
        const token = getAuthToken();
        await fetch(`${cleanBase}/api/v1/events/${encodeURIComponent(event.id)}/complete`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(isHost ? { host_id: userId } : {}),
        });
        onEventUpdated({ visibility_status: "completed" });
      } catch {}
      try {
        await room.disconnect();
      } catch {}
      setTimeout(() => {
        router.push("/events");
      }, 1500);
    };

    void finalizeAndRedirect();
  }, [isHardExpired, event.id, isHost, userId, onAutoArchiveStart, onEventUpdated, room, router]);

  const showToast = useCallback((msg: string) => {
    setRoomToast(msg);
    setTimeout(() => {
      setRoomToast((prev) => (prev === msg ? null : prev));
    }, 3500);
  }, []);

  const publishRoomCommand = useCallback(
    async (dataObj: Record<string, any>) => {
      try {
        const encoded = new TextEncoder().encode(JSON.stringify(dataObj));
        await room.localParticipant.publishData(encoded, { reliable: true });
      } catch {}
    },
    [room]
  );

  // DataChannel dinleyicisi: soru senkronizasyonu & organizatör moderasyon komutları (mute / kick)
  useEffect(() => {
    if (!room) return;
    const handleData = (payload: Uint8Array, participant?: { identity?: string }) => {
      try {
        const text = new TextDecoder().decode(payload);
        const msg = JSON.parse(text);
        if (!msg || typeof msg !== "object") return;

        if (msg.type === "CHAT_MESSAGE") {
          const msgText = String(msg.text || "").trim();
          if (!msgText) return;
          const myId = String(localParticipant?.identity || userId || "");
          const senderId = String(msg.senderId || msg.senderIdentity || participant?.identity || "");
          const senderName = String(msg.senderName || t("ev_room_participant", "Katılımcı"));
          const msgIsHost = Boolean(msg.isHost || msg.isTeacher);
          const item: LiveRoomChatMessage = {
            id: String(msg.id || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`),
            senderId,
            senderName,
            isHost: msgIsHost,
            text: msgText,
            timestamp: typeof msg.timestamp === "number" ? msg.timestamp : Date.now(),
          };
          setChatMessages((prev) => (prev.some((m) => m.id === item.id) ? prev : [...prev, item]));
          const isFromOther = !myId || senderId !== myId;
          if (isFromOther && (activeRightTabRef.current !== "chat" || isVideoPanelCollapsedRef.current)) {
            playChatPing();
            setUnreadCount((c) => c + 1);
            setChatToast({
              senderName,
              text: msgText.slice(0, 60),
              isHost: msgIsHost,
            });
            if (chatToastTimerRef.current) clearTimeout(chatToastTimerRef.current);
            chatToastTimerRef.current = setTimeout(() => {
              setChatToast(null);
            }, 4000);
          }
          return;
        }

        if (msg.type === "PROMPT_INDEX" && typeof msg.index === "number") {
          setPromptIndex(Math.max(0, Math.min(Math.max(0, prompts.length - 1), msg.index)));
        } else if (msg.type === "TOGGLE_EVENT_BOARD") {
          const nextActive = Boolean(msg.active);
          setIsBoardActive(nextActive);
          showToast(
            nextActive
              ? `🎨 ${t("ev_room_board_opened", "Organizatör Akıllı Tahta modunu açtı.")}`
              : `📋 ${t("ev_room_board_closed", "Organizatör standart kulüp sahnesine döndü.")}`
          );
        } else if (msg.type === "REQUEST_EVENT_BOARD_SYNC" && isHost && isBoardActive) {
          void publishRoomCommand({ type: "TOGGLE_EVENT_BOARD", active: true });
        } else if (msg.type === "HOST_MUTE" && msg.targetIdentity === userId) {
          void localParticipant?.setMicrophoneEnabled(false);
          showToast(t("ev_room_host_muted_you", "Organizatör mikrofonunuzu sessize aldı."));
        } else if (msg.type === "HOST_KICK" && msg.targetIdentity === userId) {
          const isPermanentBan = Boolean(msg.banned);
          showToast(
            isPermanentBan
              ? t(
                  "ev_room_banned_desc",
                  "Bu etkinlikten organizatör tarafından çıkarıldınız ve tekrar katılamazsınız."
                )
              : t("ev_room_host_kicked_you", "Organizatör sizi odadan çıkardı.")
          );
          void room.disconnect();
          onLeaveRoom(false, isPermanentBan);
        } else if (msg.type === "RAISE_HAND" && msg.userId) {
          const senderId = String(msg.userId);
          const senderName = String(msg.userName || t("ev_room_participant", "Katılımcı"));
          setRaisedHands((prev) => ({
            ...prev,
            [senderId]: { userId: senderId, userName: senderName, at: Date.now() },
          }));
          if (isHost && senderId !== userId) {
            showToast(`✋ ${senderName} ${t("ev_room_user_raised_hand", "söz istiyor!")}`);
          }
        } else if (msg.type === "LOWER_HAND" && msg.userId) {
          const senderId = String(msg.userId);
          setRaisedHands((prev) => {
            if (!prev[senderId]) return prev;
            const next = { ...prev };
            delete next[senderId];
            return next;
          });
        } else if (msg.type === "EVENT_ENDED") {
          if (eventEndedHandledRef.current) return;
          eventEndedHandledRef.current = true;
          onAutoArchiveStart?.();
          onEventUpdated({ visibility_status: "completed" });
          try {
            void room.disconnect();
          } catch {}
          onEventEndedByHost?.();
        } else if (msg.type === "ROLE_CHANGED" && msg.targetUserId) {
          const targetId = String(msg.targetUserId);
          const nextRole: "speaker" | "listener" =
            msg.newRole === "listener" ? "listener" : "speaker";
          setRaisedHands((prev) => {
            if (!prev[targetId]) return prev;
            const next = { ...prev };
            delete next[targetId];
            return next;
          });
          setParticipantRoles((prev) => ({ ...prev, [targetId]: nextRole }));
          if (targetId === userId && msg.token) {
            setHandRaised(false);
            showToast(
              nextRole === "speaker"
                ? `🎙️ ${t("ev_room_promoted_self", "Organizatör size söz verdi! Mikrofon ve kameranız aktifleşiyor...")}`
                : `🎧 ${t("ev_room_demoted_self", "Organizatör sizi dinleyici moduna aldı.")}`
            );
            onRoleChanged(
              nextRole,
              String(msg.token),
              msg.serverUrl ? String(msg.serverUrl) : undefined
            );
          }
        }
      } catch {}
    };
    room.on(RoomEvent.DataReceived, handleData);
    return () => {
      room.off(RoomEvent.DataReceived, handleData);
    };
  }, [room, prompts.length, userId, localParticipant, onLeaveRoom, onRoleChanged, showToast, isHost, isBoardActive, publishRoomCommand, onAutoArchiveStart, onEventUpdated, onEventEndedByHost, t]);

  // Etkinlik durumu harici olarak 'completed' olduğunda katılımcı bağlantısını temizce kapat
  useEffect(() => {
    if (isHost || eventEndedHandledRef.current) return;
    if (event.visibility_status === "completed") {
      eventEndedHandledRef.current = true;
      onAutoArchiveStart?.();
      try {
        void room.disconnect();
      } catch {}
      onEventEndedByHost?.();
    }
  }, [event.visibility_status, isHost, onAutoArchiveStart, onEventEndedByHost, room]);

  // Odadan ayrılan katılımcıların el kaldırma işaretini temizle
  useEffect(() => {
    const activeIds = new Set(participants.map((p) => p.identity));
    setRaisedHands((prev) => {
      const keys = Object.keys(prev);
      if (keys.every((k) => activeIds.has(k))) return prev;
      const next: typeof prev = {};
      for (const k of keys) {
        if (activeIds.has(k)) next[k] = prev[k];
      }
      return next;
    });
  }, [participants]);

  const handleKickAndBanParticipant = async (targetUserId: string, targetName: string) => {
    if (!isHost || kickingUserId) return;
    setKickingUserId(targetUserId);
    try {
      const cleanBase = API_BASE.replace(/\/+$/, "");
      const token = getAuthToken();
      // 1. DataChannel üzerinden hedef istemciye anında kalıcı yasak bilgisini gönder
      await publishRoomCommand({
        type: "HOST_KICK",
        targetIdentity: targetUserId,
        banned: true,
      });
      // 2. Backend'de is_banned=True kaydet ve LiveKit Server API ile odadan düşür
      const res = await fetch(
        `${cleanBase}/api/v1/events/${encodeURIComponent(event.id)}/kick`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            host_id: userId,
            target_user_id: targetUserId,
          }),
        }
      );
      if (res.ok) {
        const data = await res.json();
        setRaisedHands((prev) => {
          if (!prev[targetUserId]) return prev;
          const next = { ...prev };
          delete next[targetUserId];
          return next;
        });
        onEventUpdated({
          speaker_count: Number(data?.speaker_count ?? event.speaker_count),
          listener_count: Number(data?.listener_count ?? event.listener_count),
          total_attendees: Number(data?.total_attendees ?? event.total_attendees ?? 0),
        });
      }
      showToast(
        `🚫 ${targetName} ${t("ev_room_kicked_ban_toast", "odadan atıldı ve kalıcı olarak engellendi.")}`
      );
    } catch {
      showToast(t("ev_lobby_load_err", "İşlem sırasında bir hata oluştu. Lütfen tekrar deneyin."));
    } finally {
      setKickingUserId(null);
    }
  };

  const handleToggleRaiseHand = () => {
    if (canPublish) return;
    if (!handRaised) {
      setHandRaised(true);
      setRaisedHands((prev) => ({
        ...prev,
        [userId]: { userId, userName, at: Date.now() },
      }));
      void publishRoomCommand({
        type: "RAISE_HAND",
        userId,
        userName,
      });
      showToast(
        `✋ ${t(
          "ev_room_hand_raised_toast",
          "El kaldırdınız. Organizatör söz verdiğinde mikrofon ve kameranız açılacak."
        )}`
      );
    } else {
      setHandRaised(false);
      setRaisedHands((prev) => {
        if (!prev[userId]) return prev;
        const next = { ...prev };
        delete next[userId];
        return next;
      });
      void publishRoomCommand({
        type: "LOWER_HAND",
        userId,
      });
    }
  };

  const handlePromoteParticipant = async (
    targetUserId: string,
    targetName: string,
    newRole: "speaker" | "listener"
  ) => {
    if (!isHost || promotingUserId) return;
    setPromotingUserId(targetUserId);
    try {
      const cleanBase = API_BASE.replace(/\/+$/, "");
      const token = getAuthToken();
      const res = await fetch(
        `${cleanBase}/api/v1/events/${encodeURIComponent(event.id)}/promote`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            host_id: userId,
            target_user_id: targetUserId,
            new_role: newRole,
          }),
        }
      );
      if (!res.ok) {
        showToast(`HTTP ${res.status}`);
        return;
      }
      const data = await res.json();
      setParticipantRoles((prev) => ({ ...prev, [targetUserId]: newRole }));
      setRaisedHands((prev) => {
        if (!prev[targetUserId]) return prev;
        const next = { ...prev };
        delete next[targetUserId];
        return next;
      });
      if (
        typeof data?.speaker_count === "number" ||
        typeof data?.listener_count === "number"
      ) {
        onEventUpdated({
          speaker_count: Number(data.speaker_count ?? event.speaker_count),
          listener_count: Number(data.listener_count ?? event.listener_count),
          total_attendees: Number(data.total_attendees ?? event.total_attendees ?? 0),
        });
      }
      await publishRoomCommand({
        type: "ROLE_CHANGED",
        targetUserId,
        newRole,
        token: String(data.token || ""),
        serverUrl: String(data.server_url || ""),
      });
      showToast(
        newRole === "speaker"
          ? `🎙️ ${targetName} ${t("ev_room_promoted_host_toast", "konuşmacı yapıldı.")}`
          : `🎧 ${targetName} ${t("ev_room_demoted_host_toast", "dinleyici moduna alındı.")}`
      );
    } catch {
      showToast(t("ev_lobby_load_err", "İşlem sırasında bir hata oluştu. Lütfen tekrar deneyin."));
    } finally {
      setPromotingUserId(null);
    }
  };

  const handleCopyRoomInvite = async () => {
    if (typeof window === "undefined") return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedRoomInvite(true);
      setTimeout(() => setCopiedRoomInvite(false), 2000);
    } catch {}
  };

  // Geç katılan katılımcı odaya girdiğinde aktif tahta durumunu organizatörden iste
  useEffect(() => {
    if (!room || isHost) return;
    const timer = setTimeout(() => {
      void publishRoomCommand({ type: "REQUEST_EVENT_BOARD_SYNC" });
    }, 900);
    return () => clearTimeout(timer);
  }, [room, isHost, publishRoomCommand]);

  const handleSwitchStageMode = (mode: "prompts" | "whiteboard") => {
    const next = mode === "whiteboard";
    setIsBoardActive(next);
    if (isHost) {
      void publishRoomCommand({ type: "TOGGLE_EVENT_BOARD", active: next });
    }
  };

  const handleChangePrompt = (nextIdx: number) => {
    if (prompts.length === 0) return;
    const clamped = Math.max(0, Math.min(prompts.length - 1, nextIdx));
    setPromptIndex(clamped);
    if (isHost) {
      void publishRoomCommand({ type: "PROMPT_INDEX", index: clamped });
    }
  };

  const handleSendChat = useCallback(() => {
    const trimmed = chatInput.trim();
    if (!trimmed) return;
    const myId = String(localParticipant?.identity || userId || "");
    const myName = String(
      localParticipant?.name || userName || t("ev_room_participant", "Katılımcı")
    );
    const msg: LiveRoomChatMessage = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      senderId: myId,
      senderName: myName,
      isHost,
      text: trimmed,
      timestamp: Date.now(),
    };
    setChatMessages((prev) => [...prev, msg]);
    setChatInput("");
    void publishRoomCommand({ type: "CHAT_MESSAGE", ...msg });
  }, [chatInput, localParticipant, userId, userName, isHost, publishRoomCommand, t]);

  const handleToggleMic = async () => {
    if (!canPublish) return;
    try {
      await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
    } catch {
      showToast(t("ev_room_mic_err", "Mikrofon erişimi sağlanamadı. Tarayıcı izinlerini kontrol edin."));
    }
  };

  const handleToggleCamera = async () => {
    if (!canPublish) return;
    try {
      await localParticipant.setCameraEnabled(!isCameraEnabled);
    } catch {
      showToast(t("ev_room_cam_err", "Kamera erişimi sağlanamadı. Tarayıcı izinlerini kontrol edin."));
    }
  };

  const handleStartEvent = async () => {
    if (!isHost || statusLoading) return;
    setStatusLoading("start");
    try {
      const cleanBase = API_BASE.replace(/\/+$/, "");
      const token = getAuthToken();
      const res = await fetch(`${cleanBase}/api/v1/events/${encodeURIComponent(event.id)}/start`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ host_id: userId }),
      });
      if (res.ok) {
        onEventUpdated({ visibility_status: "live" });
        showToast(`🔴 ${t("ev_room_went_live", "Kulüp canlı yayına alındı!")}`);
      } else {
        const errBody = await res.json().catch(() => ({}));
        showToast(
          String(
            errBody?.detail ||
              t(
                "ev_room_early_start_err",
                "Etkinlik planlanan başlama saatine 15 dakikadan az kaldığında canlı yayına alınabilir."
              )
          )
        );
      }
    } finally {
      setStatusLoading(null);
    }
  };

  const handleTemporaryLeave = async () => {
    if (statusLoading) return;
    setShowEndSessionModal(false);
    onAutoArchiveStart?.();
    try {
      await room.disconnect();
    } catch {}
    router.push("/events");
  };

  const handleCompleteEvent = async () => {
    if (!isHost || statusLoading) return;
    setStatusLoading("complete");
    try {
      const cleanBase = API_BASE.replace(/\/+$/, "");
      const token = getAuthToken();
      const res = await fetch(`${cleanBase}/api/v1/events/${encodeURIComponent(event.id)}/end`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ host_id: userId, user_id: userId }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        showToast(
          String(
            errBody?.detail ||
              t("ev_end_error_toast", "Etkinlik sonlandırılamadı. Lütfen tekrar deneyin.")
          )
        );
        return;
      }

      eventEndedHandledRef.current = true;
      setShowEndSessionModal(false);

      // Tüm bağlı katılımcılara LiveKit DataChannel üzerinden EVENT_ENDED sinyali yayınla
      await publishRoomCommand({
        type: "EVENT_ENDED",
        eventId: event.id,
        endedBy: userId,
      });

      if (typeof window !== "undefined") {
        try {
          window.sessionStorage.removeItem(`vocaship_timeline_cache_v1_${userId}`);
        } catch {}
        window.dispatchEvent(new Event("vocaship-schedule-updated"));
      }

      onEventUpdated({ visibility_status: "completed" });
      showToast(`✅ ${t("ev_end_success_toast", "Etkinlik sonlandırıldı ve arşive taşındı.")}`);

      // Sinyalin katılımcılara ulaşması için kısa bekleme, ardından temiz disconnect
      await new Promise((resolve) => setTimeout(resolve, 250));
      try {
        await room.disconnect();
      } catch {}
      onLeaveRoom(true);
    } catch {
      showToast(t("ev_end_error_toast", "Etkinlik sonlandırılamadı. Lütfen tekrar deneyin."));
    } finally {
      setStatusLoading(null);
    }
  };

  const handleSubmitReport = async () => {
    if (reportSubmitting) return;
    setReportSubmitting(true);
    try {
      const cleanBase = API_BASE.replace(/\/+$/, "");
      const token = getAuthToken();
      const res = await fetch(`${cleanBase}/api/v1/reports`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          event_id: event.id,
          reporter_id: userId || user?.id || null,
          reporter_email: user?.email || null,
          reported_user_id: reportTargetUserId || null,
          category: reportCategory,
          details: reportReason.trim() || null,
        }),
      });
      if (res.ok) {
        setReportOpen(false);
        setReportReason("");
        setReportTargetUserId("");
        setReportCategory("audio_disruption");
        showToast(
          t(
            "ev_room_report_received",
            "Raporunuz incelenmek üzere ekibimize iletildi."
          )
        );
      } else {
        showToast(
          t("ev_room_report_error", "Rapor gönderilemedi. Lütfen tekrar deneyin.")
        );
      }
    } catch {
      showToast(
        t("ev_room_report_error", "Rapor gönderilemedi. Lütfen tekrar deneyin.")
      );
    } finally {
      setReportSubmitting(false);
    }
  };

  const handleWordClick = (rawWord: string) => {
    setActiveSpokenWord(rawWord);
    onWordPronounced?.(rawWord);
    speakWord(rawWord, event.target_lang, () => setActiveSpokenWord(null));
  };

  const clubBadge = CLUB_BADGES[event.club_type] || CLUB_BADGES.speaking;
  const isReadingOrWriting = event.club_type === "reading" || event.club_type === "writing";

  // Kamera track'lerini participant identity ile eşle
  const trackByIdentity = useMemo(() => {
    const map = new Map<string, (typeof cameraTracks)[number]>();
    for (const tr of cameraTracks) {
      if (isTrackReference(tr) && tr.participant?.identity) {
        map.set(tr.participant.identity, tr);
      }
    }
    return map;
  }, [cameraTracks]);

  return (
    <div
      className={`h-screen flex flex-col overflow-hidden transition-colors ${
        isDark ? "bg-[#0B0F19] text-slate-100" : "bg-[#dce3ec] text-slate-900"
      }`}
    >
      <RoomAudioRenderer />

      {/* ÜST CANLI ODA BARI */}
      <header
        className={`sticky top-0 z-30 border-b backdrop-blur-md px-4 sm:px-6 py-3 ${
          isDark
            ? "border-slate-800/90 bg-[#0B0F19]/95"
            : "border-slate-300 bg-[#f8fafc]/95 shadow-xs"
        }`}
      >
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold border shrink-0 ${
                isDark ? clubBadge.badgeDark : clubBadge.badgeLight
              }`}
            >
              {clubBadge.emoji}{" "}
              {event.club_type === "custom"
                ? event.custom_club_type?.trim() || t(clubBadge.labelKey, clubBadge.fallback)
                : t(clubBadge.labelKey, clubBadge.fallback)}
            </span>
            <h1
              className={`text-sm sm:text-base font-black truncate max-w-[180px] sm:max-w-[260px] ${
                isDark ? "text-white" : "text-slate-900"
              }`}
            >
              {event.title}
            </h1>
            {isEventTrulyLive(event) && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-black animate-pulse shrink-0 ${
                  isDark
                    ? "bg-rose-500/20 border-rose-500/50 text-rose-300"
                    : "bg-rose-100 border-rose-300 text-rose-700"
                }`}
              >
                🔴 {t("ev_room_live_badge", "CANLI")}
              </span>
            )}
          </div>

          {/* ORTA ALAN: SAHNE MODU ANAHTARI [ 💬 Amaç & Sorular | 🎨 Akıllı Tahta ] */}
          <div
            className={`inline-flex items-center p-0.5 rounded-xl border text-xs font-bold shrink-0 ${
              isDark
                ? "bg-slate-900/95 border-slate-800 shadow-inner"
                : "bg-white border-slate-300 shadow-xs"
            }`}
          >
            <button
              type="button"
              onClick={() => handleSwitchStageMode("prompts")}
              className={`px-3 py-1 rounded-lg transition cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                !isBoardActive
                  ? "bg-indigo-600 text-white shadow-sm shadow-indigo-600/30"
                  : isDark
                  ? "text-slate-400 hover:text-white"
                  : "text-slate-600 hover:text-slate-950"
              }`}
            >
              <span>💬 {t("ev_stage_tab_prompts", "Amaç & Sorular")}</span>
            </button>

            <button
              type="button"
              onClick={() => handleSwitchStageMode("whiteboard")}
              className={`px-3 py-1 rounded-lg transition cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                isBoardActive
                  ? "bg-indigo-600 text-white shadow-sm shadow-indigo-600/30"
                  : isDark
                  ? "text-slate-400 hover:text-white"
                  : "text-slate-600 hover:text-slate-950"
              }`}
            >
              <span>🎨 {t("ev_stage_tab_board", "Akıllı Tahta")}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`px-2.5 py-1 rounded-xl border text-[11px] font-bold ${
                isDark
                  ? "bg-slate-900 border-slate-800 text-slate-300"
                  : "bg-white border-slate-300 text-slate-800"
              }`}
            >
              {isHost
                ? `👑 ${t("ev_room_role_host", "Organizatör")}`
                : role === "speaker"
                ? `🎙️ ${t("ev_room_role_speaker", "Konuşmacı")}`
                : `🎧 ${t("ev_room_role_listener", "Dinleyici")}`}
            </span>

            {!isAutoArchiving && isOvertime && isGraceBannerDismissed && (
              <button
                type="button"
                onClick={() => setIsGraceBannerDismissed(false)}
                title={t("ev_room_show_grace_banner", "Süre sonu uyarısını göster")}
                aria-label={t("ev_room_show_grace_banner", "Süre sonu uyarısını göster")}
                className={`px-2.5 py-1.5 rounded-xl border text-xs font-mono font-black flex items-center gap-1 transition cursor-pointer shadow-sm shrink-0 ${
                  isDark
                    ? "bg-amber-950/80 hover:bg-amber-900/80 border-amber-500/50 text-amber-200"
                    : "bg-amber-100 hover:bg-amber-200 border-amber-400 text-amber-900"
                }`}
              >
                <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span>
                  {remainingGraceMin} {t("events_min_short", "dk")}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleCopyRoomInvite()}
              title={t("ev_create_copy_link", "Davet Linkini Kopyala")}
              className={`px-2.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                copiedRoomInvite
                  ? isDark
                    ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300"
                    : "bg-emerald-100 border-emerald-400 text-emerald-800"
                  : isDark
                  ? "bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200"
                  : "bg-white hover:bg-slate-100 border-slate-300 text-slate-900"
              }`}
            >
              {copiedRoomInvite ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>
                {copiedRoomInvite
                  ? t("ev_lobby_copied_short", "Kopyalandı!")
                  : `🔗 ${t("events_btn_invite_link", "Davet Linki")}`}
              </span>
            </button>

            {isHost && event.visibility_status !== "live" && (
              <button
                type="button"
                disabled={statusLoading !== null}
                onClick={() => void handleStartEvent()}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center gap-1.5 shadow-md shadow-emerald-600/20 transition cursor-pointer disabled:opacity-50"
              >
                {statusLoading === "start" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5 fill-current" />
                )}
                <span>▶️ {t("ev_room_go_live", "Kulübü Canlıya Al")}</span>
              </button>
            )}

            {isHost && (
              <button
                type="button"
                disabled={statusLoading !== null}
                onClick={() => setShowEndSessionModal(true)}
                className="px-3 py-1.5 rounded-xl bg-rose-600/90 hover:bg-rose-500 text-white text-xs font-black flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
              >
                {statusLoading === "complete" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Square className="w-3.5 h-3.5 fill-current" />
                )}
                <span>⏹️ {t("ev_room_end_session", "Oturumu Bitir")}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* 30 DAKİKALIK TAMPON SÜRE UYARISI / OTOMATİK ARŞİVLEME ŞERİDİ */}
      {isAutoArchiving ? (
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 pt-3">
          <div
            className={`px-4 py-3 rounded-2xl border text-xs sm:text-sm font-black flex items-center justify-center gap-2.5 shadow-lg ${
              isDark
                ? "bg-rose-950/90 border-rose-500/60 text-rose-100"
                : "bg-rose-100 border-rose-400 text-rose-900"
            }`}
          >
            <Loader2 className="w-4 h-4 animate-spin shrink-0 text-rose-500" />
            <span>
              ⏱️ {t("ev_room_auto_archiving", "Etkinlik süresi sona erdi, arşive taşınıyor...")}
            </span>
          </div>
        </div>
      ) : isOvertime && !isGraceBannerDismissed ? (
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 pt-3">
          <div
            className={`px-4 py-3 rounded-2xl border text-xs sm:text-sm font-bold flex flex-wrap items-center justify-between gap-3 shadow-md ${
              isDark
                ? "bg-gradient-to-r from-amber-950/90 via-rose-950/85 to-amber-950/90 border-amber-500/55 text-amber-100"
                : "bg-gradient-to-r from-amber-100 via-rose-50 to-amber-100 border-amber-400 text-amber-950"
            }`}
          >
            <div className="flex items-center gap-2 flex-1 min-w-[220px]">
              <span className="leading-snug">
                ⏱️{" "}
                {t(
                  "ev_room_overtime_warn",
                  "Planlanan kulüp süresi doldu. Oturum en fazla 30 dakika içinde otomatik olarak sona erecektir."
                )}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-black border shrink-0 ${
                  isDark
                    ? "bg-rose-500/25 border-rose-400/50 text-rose-200"
                    : "bg-rose-100 border-rose-300 text-rose-800"
                }`}
              >
                {remainingGraceMin} {t("events_min_short", "dk")}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {isHost && (
                <button
                  type="button"
                  disabled={statusLoading !== null}
                  onClick={() => setShowEndSessionModal(true)}
                  className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black flex items-center gap-1.5 shadow-md shadow-rose-600/25 transition cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {statusLoading === "complete" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <span>🏁</span>
                  )}
                  <span>{t("ev_room_end_now_btn", "Etkinliği Şimdi Bitir")}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  graceAutoCollapsedRef.current = true;
                  setIsGraceBannerDismissed(true);
                }}
                title={t("ev_room_hide_banner", "Şeridi gizle")}
                aria-label={t("ev_room_close_warning", "Uyarıyı kapat")}
                className={`p-1.5 rounded-xl border transition cursor-pointer shrink-0 ${
                  isDark
                    ? "bg-amber-950/60 hover:bg-amber-900/80 border-amber-500/40 text-amber-200 hover:text-white"
                    : "bg-amber-200/70 hover:bg-amber-300/80 border-amber-400/70 text-amber-950"
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* TIKLANABİLİR CANLI SOHBET TOAST BİLDİRİMİ (Tam ekran tahtanın üzerinde z-[70]) */}
      {chatToast && (
        <button
          type="button"
          onClick={openChatFromToast}
          className="fixed top-20 right-4 z-[70] w-72 max-w-[calc(100vw-2rem)] p-3 rounded-2xl bg-slate-900/95 border border-indigo-400/60 ring-2 ring-indigo-500/20 shadow-2xl backdrop-blur-md cursor-pointer hover:bg-slate-800/95 transition animate-in fade-in slide-in-from-top-2 duration-200 text-left"
        >
          <div className="flex items-center gap-1.5 mb-0.5">
            <MessageSquare className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
            <span className="text-[11px] font-bold text-indigo-200 truncate">
              {t("board_chat_new_message", "Yeni mesaj")} • {chatToast.senderName}
            </span>
            {chatToast.isHost && (
              <span className="px-1 py-0.5 rounded bg-indigo-500/30 text-indigo-200 text-[8px] font-bold uppercase leading-none shrink-0">
                {t("board_chat_teacher_badge", "Eğitmen")}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-200 truncate">{chatToast.text}</p>
        </button>
      )}

      {/* BİLDİRİM TOAST */}
      {roomToast && (
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 pt-3">
          <div
            className={`px-4 py-2.5 rounded-2xl border text-xs font-bold flex items-center justify-between ${
              isDark
                ? "bg-indigo-950/90 border-indigo-500/40 text-indigo-200"
                : "bg-indigo-100 border-indigo-300 text-indigo-900"
            }`}
          >
            <span>{roomToast}</span>
            <button type="button" onClick={() => setRoomToast(null)} className="opacity-75 hover:opacity-100 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* ANA 4 YÖNLÜ ESNEK CANLI SAHNE (TAHTA & KAMERA GALERİSİ) */}
      <main
        className={`flex-1 max-w-[1600px] mx-auto w-full px-2.5 sm:px-4 py-2 ${getDockContainerFlexClass(
          videoDockPosition
        )} gap-2 min-h-0 overflow-hidden`}
      >
        {/* MERKEZ SAHNE (AMAÇ & SORULAR / AKILLI TAHTA) */}
        <section className="relative flex-1 min-w-0 min-h-0 flex flex-col gap-2 overflow-hidden">
          {/* Kamera Paneli Daraltıldığında Tek Tıkla Geri Açma Kapsülü */}
          {isVideoPanelCollapsed && (
            <CollapsedVideoPanelPill
              participantCount={participants.length}
              onExpand={toggleVideoPanelCollapsed}
              isDark={isDark}
              className="fixed bottom-20 right-4 z-30"
            />
          )}

          {isBoardActive ? (
            <EventSmartBoard
              eventId={event.id}
              hostId={event.host_id}
              isHost={isHost}
              canPublish={canPublish}
              onNotify={showToast}
            />
          ) : (
            <div className="flex flex-col gap-5">
              {/* AMAÇ & TARTIŞMA SORULARI KARŞILAMA KARTI */}
              <div
                className={`rounded-3xl border p-5 sm:p-7 flex flex-col justify-between gap-5 ${
                  isDark
                    ? "bg-slate-900/95 border-slate-800 text-slate-100 shadow-2xl"
                    : "bg-white border-slate-300 text-slate-900 shadow-md"
                }`}
              >
                {/* ÜST BÖLÜM: 🎯 ETKİNLİĞİN AMACI */}
                <div
                  className={`p-4 rounded-2xl border space-y-1.5 ${
                    isDark
                      ? "bg-indigo-950/45 border-indigo-500/35"
                      : "bg-indigo-50/90 border-indigo-200"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 ${
                        isDark ? "text-indigo-300" : "text-indigo-800"
                      }`}
                    >
                      <span>🎯</span>
                      <span>{t("ev_stage_goal_title", "Etkinliğin Amacı")}</span>
                    </span>
                    <span
                      className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${
                        isDark
                          ? "bg-slate-900/80 border-slate-700 text-slate-300"
                          : "bg-white border-indigo-200 text-indigo-800"
                      }`}
                    >
                      {event.target_lang} • {event.cefr_level}
                    </span>
                  </div>
                  <p
                    className={`text-xs sm:text-sm font-medium leading-relaxed ${
                      isDark ? "text-slate-200" : "text-slate-800"
                    }`}
                  >
                    {(event.description || event.topic || "").trim() ||
                      t(
                        "ev_stage_goal_fallback",
                        "{title} — {lang} ({level}) seviyesinde etkileşimli dil pratiği ve canlı tartışma oturumu.",
                        {
                          title: event.title,
                          lang: event.target_lang,
                          level: event.cefr_level,
                        }
                      )}
                  </p>
                </div>

                {/* ORTA BÖLÜM: ❓ AKTİF TARTIŞMA SORUSU & NUMARALI ÖZET LİSTESİ */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-bold ${
                        isDark
                          ? "bg-indigo-500/15 border-indigo-400/35 text-indigo-300"
                          : "bg-indigo-100 border-indigo-300 text-indigo-800"
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>❓ {t("ev_stage_all_prompts_title", "Tartışma Soruları")}</span>
                    </span>
                    {prompts.length > 0 && (
                      <span
                        className={`text-xs font-mono font-bold ${
                          isDark ? "text-slate-400" : "text-slate-600"
                        }`}
                      >
                        {t("ev_room_question_label", "Soru")} {promptIndex + 1} / {prompts.length}
                      </span>
                    )}
                  </div>

                  {/* Aktif Seçili Soru */}
                  <div className="py-2">
                    {prompts.length > 0 ? (
                      <p
                        className={`text-xl sm:text-2xl md:text-[26px] font-black leading-snug tracking-tight ${
                          isDark ? "text-white" : "text-slate-900"
                        }`}
                      >
                        &ldquo;{prompts[promptIndex]}&rdquo;
                      </p>
                    ) : (
                      <p className={`text-base ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                        {t("ev_room_no_prompts", "Bu oturum için tartışma sorusu eklenmemiş.")}
                      </p>
                    )}
                  </div>

                  {/* Tüm Soruların Tıklanabilir Numaralı Özet Listesi */}
                  {prompts.length > 0 && (
                    <div className="space-y-1.5">
                      {prompts.map((q, idx) => {
                        const isActivePrompt = idx === promptIndex;
                        return (
                          <button
                            key={`prompt-item-${idx}`}
                            type="button"
                            onClick={() => handleChangePrompt(idx)}
                            className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm flex items-start gap-2.5 transition cursor-pointer ${
                              isActivePrompt
                                ? isDark
                                  ? "bg-indigo-600/20 border-indigo-400/60 text-white font-bold shadow-sm"
                                  : "bg-indigo-50 border-indigo-400 text-indigo-950 font-bold shadow-xs"
                                : isDark
                                ? "bg-slate-950/60 hover:bg-slate-800/80 border-slate-800 text-slate-300"
                                : "bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700"
                            }`}
                          >
                            <span
                              className={`font-mono font-black text-[11px] px-1.5 py-0.5 rounded-md shrink-0 ${
                                isActivePrompt
                                  ? "bg-indigo-600 text-white"
                                  : isDark
                                  ? "bg-slate-800 text-slate-400"
                                  : "bg-slate-200 text-slate-700"
                              }`}
                            >
                              {String(idx + 1).padStart(2, "0")}
                            </span>
                            <span className="leading-snug">{q}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* ALT BÖLÜM: ÖNCEKİ / SONRAKİ SORU + AKILLI TAHTAYA BAĞLAN */}
                <div
                  className={`flex flex-wrap items-center justify-between gap-2.5 pt-4 border-t ${
                    isDark ? "border-slate-800/80" : "border-slate-200"
                  }`}
                >
                  <button
                    type="button"
                    disabled={promptIndex <= 0}
                    onClick={() => handleChangePrompt(promptIndex - 1)}
                    className={`px-3.5 py-2.5 rounded-xl border disabled:opacity-40 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer disabled:cursor-not-allowed ${
                      isDark
                        ? "bg-slate-800 hover:bg-slate-700 border-slate-700 text-white"
                        : "bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-900"
                    }`}
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>◀ {t("ev_room_prev_question", "Önceki Soru")}</span>
                  </button>

                  <div className="flex flex-wrap items-center gap-2">
                    {promptIndex < prompts.length - 1 && (
                      <button
                        type="button"
                        onClick={() => handleChangePrompt(promptIndex + 1)}
                        className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black flex items-center gap-1.5 shadow-md shadow-indigo-600/25 transition cursor-pointer"
                      >
                        <span>{t("ev_room_next_question", "Sonraki Soru")} ▶</span>
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleSwitchStageMode("whiteboard")}
                      className={`px-4 py-2.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition cursor-pointer shadow-md ${
                        promptIndex >= prompts.length - 1
                          ? "bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white shadow-indigo-600/30"
                          : isDark
                          ? "bg-violet-600/25 hover:bg-violet-600/40 border border-violet-400/50 text-violet-200"
                          : "bg-violet-100 hover:bg-violet-200 border border-violet-300 text-violet-900"
                      }`}
                    >
                      <span>🎨 {t("ev_stage_connect_board", "Akıllı Tahtaya Bağlan")}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* OKUMA / YAZMA KULÜBÜ ORTAK METİN KARTI (VARSA) */}
              {isReadingOrWriting && event.reading_text && (
                <div
                  className={`rounded-3xl border p-6 sm:p-8 space-y-5 ${
                    isDark
                      ? "bg-slate-900/95 border-slate-800 text-slate-100 shadow-2xl"
                      : "bg-white border-slate-300 text-slate-900 shadow-md"
                  }`}
                >
                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 pb-3 border-b ${
                      isDark ? "border-slate-800" : "border-slate-200"
                    }`}
                  >
                    <div
                      className={`flex items-center gap-2 text-xs font-black uppercase tracking-wider ${
                        isDark ? "text-emerald-300" : "text-emerald-700"
                      }`}
                    >
                      <BookOpen className="w-4 h-4" />
                      <span>{t("ev_room_shared_text", "Ortak Çalışma Metni")}</span>
                    </div>
                    <span className={`inline-flex items-center gap-1 text-[11px] ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                      <Volume2 className={`w-3.5 h-3.5 ${isDark ? "text-emerald-400" : "text-emerald-600"}`} />
                      <span>{t("ev_room_click_pronounce", "Telaffuz için herhangi bir kelimeye tıkla")}</span>
                    </span>
                  </div>

                  <div
                    className={`text-base sm:text-lg leading-loose font-normal space-y-4 ${
                      isDark ? "text-slate-100" : "text-slate-900"
                    }`}
                  >
                    {event.reading_text.split(/\n+/).map((paragraph, pIdx) => (
                      <p key={pIdx} className="leading-8">
                        {paragraph.split(/(\s+)/).map((token, tIdx) => {
                          if (/^\s+$/.test(token)) {
                            return <React.Fragment key={tIdx}>{token}</React.Fragment>;
                          }
                          const isSpeakingThis = activeSpokenWord === token;
                          return (
                            <span
                              key={tIdx}
                              onClick={() => handleWordClick(token)}
                              title={t("ev_room_listen_pronunciation", "Telaffuzu dinle")}
                              className={`inline-block rounded-md px-0.5 transition cursor-pointer ${
                                isSpeakingThis
                                  ? isDark
                                    ? "bg-emerald-500/30 text-emerald-200 ring-1 ring-emerald-400"
                                    : "bg-emerald-200 text-emerald-950 ring-1 ring-emerald-500"
                                  : isDark
                                  ? "hover:bg-indigo-500/25 hover:text-indigo-200"
                                  : "hover:bg-indigo-100 hover:text-indigo-900"
                              }`}
                            >
                              {token}
                            </span>
                          );
                        })}
                      </p>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* HEDEF KELİMELER ALT ŞERİDİ */}
          {vocabList.length > 0 && (
            <div
              className={`p-4 rounded-2xl border space-y-2.5 ${
                isDark ? "bg-slate-900/90 border-slate-800" : "bg-[#f8fafc] border-slate-300 shadow-sm"
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`text-xs font-bold flex items-center gap-1.5 ${
                    isDark ? "text-cyan-300" : "text-cyan-800"
                  }`}
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>{t("ev_room_target_words_hdr", "Hedef Kelimeler (Telaffuz için tıkla)")}</span>
                </span>
                <span className="text-[10px] font-mono text-slate-500">
                  {vocabList.length} {t("ev_room_words_unit", "kelime")}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {vocabList.map((word) => (
                  <button
                    key={word}
                    type="button"
                    onClick={() => handleWordClick(word)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer inline-flex items-center gap-1.5 ${
                      activeSpokenWord === word
                        ? isDark
                          ? "bg-emerald-500/25 border-emerald-400 text-emerald-200"
                          : "bg-emerald-100 border-emerald-400 text-emerald-900"
                        : isDark
                        ? "bg-slate-950/80 border-slate-800 hover:border-cyan-500/50 text-cyan-200"
                        : "bg-white border-slate-300 hover:border-cyan-500 text-cyan-900"
                    }`}
                  >
                    <Volume2 className={`w-3 h-3 ${isDark ? "text-cyan-400" : "text-cyan-600"}`} />
                    <span>{word}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* SÜRÜKLENEBİLİR AYRAÇ (TAHTA ↔ KATILIMCI KAMERA PANELİ) */}
        {!isVideoPanelCollapsed && (
          <VideoDockSplitter
            dockPosition={videoDockPosition}
            videoPanelWidth={videoPanelWidth}
            videoPanelHeight={videoPanelHeight}
            onResizeWidth={setVideoPanelWidth}
            onResizeHeight={setVideoPanelHeight}
            onResetSize={resetVideoPanelSize}
          />
        )}

        {/* 4 YÖNLÜ KONUMLANDIRILABİLİR KAMERA GALERİSİ & MODERASYON PANELİ */}
        <aside
          style={
            isVideoPanelCollapsed
              ? undefined
              : isVideoDockHorizontal
              ? { height: `${videoPanelHeight}px` }
              : { width: `${videoPanelWidth}px` }
          }
          className={`${
            isVideoPanelCollapsed ? "hidden" : "flex"
          } shrink-0 flex-col gap-2.5 min-w-0 min-h-0 h-full overflow-hidden ${
            isVideoDockHorizontal ? "w-full" : ""
          }`}
        >
          <div
            className={`rounded-3xl border flex flex-col overflow-hidden ${
              isVideoDockHorizontal
                ? "p-2.5 h-full gap-2 shrink-0"
                : activeRightTab === "chat"
                ? "p-2.5 flex-1 min-h-0 gap-2"
                : "p-3 space-y-2.5 shrink-0"
            } ${
              isDark ? "bg-slate-900/90 border-slate-800 shadow-xl" : "bg-[#f8fafc] border-slate-300 shadow-sm"
            }`}
          >
            {/* Katılımcılar / Sohbet Sekme Çubuğu */}
            <div className="grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-slate-100 border border-slate-300 dark:bg-slate-950/90 dark:border-slate-800 shrink-0">
              <button
                type="button"
                onClick={() => setActiveRightTab("participants")}
                className={`flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                  activeRightTab === "participants"
                    ? "bg-white text-indigo-700 shadow-sm dark:bg-slate-800 dark:text-white"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                <Users className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {t("board_tab_participants", "Katılımcılar")} ({participants.length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveRightTab("chat");
                  setUnreadCount(0);
                  setChatToast(null);
                }}
                className={`relative flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                  activeRightTab === "chat"
                    ? "bg-white text-indigo-700 shadow-sm dark:bg-slate-800 dark:text-white"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t("board_tab_chat", "Sohbet")}</span>
                {unreadCount > 0 && activeRightTab !== "chat" && (
                  <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[9px] font-black leading-none animate-pulse">
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </button>
            </div>

            {activeRightTab === "chat" ? (
              <LiveRoomChatPanel
                messages={chatMessages}
                localIdentity={String(localParticipant?.identity || userId || "")}
                input={chatInput}
                onInputChange={setChatInput}
                onSend={handleSendChat}
                chatEndRef={chatEndRef}
              />
            ) : (
              <>
            <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <h2
                  className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 truncate ${
                    isDark ? "text-white" : "text-slate-900"
                  }`}
                >
                  <Users className={`w-3.5 h-3.5 shrink-0 ${isDark ? "text-indigo-400" : "text-indigo-600"}`} />
                  <span className="truncate">{t("ev_room_live_participants", "Canlı Katılımcılar")}</span>
                </h2>
                <span className="text-[11px] font-mono font-bold text-slate-400 shrink-0">
                  ({participants.length})
                </span>
              </div>
              <VideoDockSwitcher
                position={videoDockPosition}
                onChange={setVideoDockPosition}
                onToggleCollapse={toggleVideoPanelCollapsed}
                isDark={isDark}
                compact
              />
            </div>

            <div
              className={
                isVideoDockHorizontal
                  ? "flex-1 min-h-0 flex flex-row items-center gap-2.5 overflow-x-auto overflow-y-hidden no-scrollbar"
                  : `grid gap-2.5 ${
                      participants.length > 2 ? "max-h-[65vh] overflow-y-auto no-scrollbar" : "overflow-visible"
                    } ${participants.length <= 3 ? "grid-cols-1" : "grid-cols-2"}`
              }
            >
              {participants.map((p) => {
                const trackRef = trackByIdentity.get(p.identity);
                const speaking = p.isSpeaking;
                const isSelf = p.identity === localParticipant?.identity;
                const isParticipantHost = p.identity === event.host_id;
                const hasRaisedHand = Boolean(raisedHands[p.identity]);
                const pIsListener =
                  !isParticipantHost &&
                  (participantRoles[p.identity] === "listener" ||
                    (participantRoles[p.identity] !== "speaker" && p.permissions?.canPublish === false));

                return (
                  <div
                    key={p.identity}
                    className={`relative aspect-video rounded-2xl bg-slate-950 overflow-hidden border-2 transition-all ${
                      isVideoDockHorizontal ? "h-full min-w-[120px] shrink-0" : "w-full"
                    } ${
                      hasRaisedHand
                        ? "border-amber-400 ring-2 ring-amber-400/50 shadow-lg shadow-amber-500/25"
                        : speaking
                        ? "border-emerald-400 ring-2 ring-emerald-400/40 shadow-lg shadow-emerald-500/25"
                        : "border-slate-800"
                    }`}
                  >
                    {hasRaisedHand && (
                      <div className="absolute top-1.5 right-1.5 z-10 px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black shadow-lg animate-pulse">
                        ✋
                      </div>
                    )}
                    {trackRef && isTrackReference(trackRef) ? (
                      <VideoTrack
                        trackRef={trackRef}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center gap-1 bg-gradient-to-br from-slate-900 to-slate-950">
                        <div
                          className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-black ${
                            speaking
                              ? "bg-emerald-500/25 text-emerald-300 border border-emerald-400"
                              : pIsListener
                              ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40"
                              : "bg-slate-800 text-indigo-300 border border-slate-700"
                          }`}
                        >
                          {(p.name || p.identity || "K").slice(0, 1).toUpperCase()}
                        </div>
                      </div>
                    )}

                    {/* İsim & Durum Rozeti */}
                    <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1 px-2 py-0.5 rounded-lg bg-black/70 backdrop-blur-sm">
                      <span className="text-[10px] font-bold text-white truncate flex items-center gap-1">
                        {isParticipantHost && <Crown className="w-2.5 h-2.5 text-amber-400 shrink-0" />}
                        {pIsListener && <Headphones className="w-2.5 h-2.5 text-cyan-300 shrink-0" />}
                        <span className="truncate">
                          {p.name || t("ev_room_participant", "Katılımcı")}
                          {isSelf ? ` (${t("ev_room_you", "Sen")})` : ""}
                        </span>
                      </span>
                      {!pIsListener && !p.isMicrophoneEnabled && (
                        <MicOff className="w-3 h-3 text-rose-400 shrink-0" />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Organizatör Katılımcı Moderasyonu (Söz Ver / Dinleyiciye Al / Sessize Al / Çıkar) */}
            {isHost && participants.filter((p) => p.identity !== userId).length > 0 && (
              <div className={`pt-2 border-t space-y-1.5 ${isDark ? "border-slate-800/80" : "border-slate-200"}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    {t("ev_room_host_controls", "Organizatör Kontrolleri")}
                  </span>
                  {Object.keys(raisedHands).length > 0 && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-black border animate-pulse ${
                        isDark
                          ? "bg-amber-500/20 border-amber-400/50 text-amber-300"
                          : "bg-amber-100 border-amber-400 text-amber-900"
                      }`}
                    >
                      ✋ {Object.keys(raisedHands).length}
                    </span>
                  )}
                </div>
                <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                  {participants
                    .filter((p) => p.identity !== userId)
                    .sort((a, b) => Number(Boolean(raisedHands[b.identity])) - Number(Boolean(raisedHands[a.identity])))
                    .map((p) => {
                      const hasRaisedHand = Boolean(raisedHands[p.identity]);
                      const pIsListener =
                        participantRoles[p.identity] === "listener" ||
                        (participantRoles[p.identity] !== "speaker" &&
                          p.permissions?.canPublish === false);
                      const isUpdating = promotingUserId === p.identity;
                      const displayLabel = p.name || p.identity;

                      return (
                        <div
                          key={`ctrl-${p.identity}`}
                          className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-xs transition ${
                            hasRaisedHand
                              ? isDark
                                ? "bg-amber-500/15 border-amber-400/50"
                                : "bg-amber-50 border-amber-400"
                              : isDark
                              ? "bg-slate-950/70 border-slate-800"
                              : "bg-white border-slate-300"
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            {hasRaisedHand && (
                              <span
                                className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-amber-400 text-slate-950 text-[11px] font-black shrink-0 animate-pulse shadow-sm shadow-amber-400/40"
                                title={t("ev_room_user_raised_hand", "söz istiyor!")}
                              >
                                ✋
                              </span>
                            )}
                            <span className={`font-semibold truncate ${isDark ? "text-slate-200" : "text-slate-800"}`}>
                              {displayLabel}
                            </span>
                            {pIsListener && (
                              <span
                                className={`px-1.5 py-0.2 rounded-md text-[9px] font-bold shrink-0 ${
                                  isDark
                                    ? "bg-cyan-500/15 text-cyan-300"
                                    : "bg-cyan-100 text-cyan-800"
                                }`}
                              >
                                🎧
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0 flex-wrap justify-end">
                            {pIsListener || hasRaisedHand ? (
                              <button
                                type="button"
                                disabled={isUpdating || kickingUserId === p.identity}
                                onClick={() =>
                                  void handlePromoteParticipant(p.identity, displayLabel, "speaker")
                                }
                                className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-50 shadow-sm"
                              >
                                {isUpdating ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <span>🎙️</span>
                                )}
                                <span>{t("ev_room_give_stage", "Söz Ver")}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isUpdating || kickingUserId === p.identity}
                                title={t("ev_room_move_listener", "Dinleyiciye Al")}
                                onClick={() =>
                                  void handlePromoteParticipant(p.identity, displayLabel, "listener")
                                }
                                className={`px-2 py-1 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-50 ${
                                  isDark
                                    ? "bg-slate-800 hover:bg-cyan-500/20 text-slate-300 hover:text-cyan-300"
                                    : "bg-slate-100 hover:bg-cyan-100 text-slate-700 hover:text-cyan-900"
                                }`}
                              >
                                {isUpdating ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Headphones className="w-3 h-3" />
                                )}
                                <span className="hidden xl:inline">
                                  {t("ev_room_move_listener", "Dinleyiciye Al")}
                                </span>
                              </button>
                            )}

                            <button
                              type="button"
                              title={t("ev_room_mute_user", "Sessize Al")}
                              onClick={() => {
                                void publishRoomCommand({
                                  type: "HOST_MUTE",
                                  targetIdentity: p.identity,
                                });
                                showToast(
                                  `${displayLabel} ${t("ev_room_muted_toast", "sessize alındı.")}`
                                );
                              }}
                              className={`px-2 py-1 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 transition cursor-pointer ${
                                isDark
                                  ? "bg-slate-800 hover:bg-amber-500/20 text-slate-300 hover:text-amber-300"
                                  : "bg-slate-100 hover:bg-amber-100 text-slate-700 hover:text-amber-800"
                              }`}
                            >
                              <span>🔇</span>
                              <span className="hidden sm:inline">{t("ev_room_mute_short", "Sustur")}</span>
                            </button>

                            <button
                              type="button"
                              disabled={kickingUserId === p.identity}
                              title={t("ev_room_kick_user", "Odadan Çıkar ve Yasakla")}
                              onClick={() => void handleKickAndBanParticipant(p.identity, displayLabel)}
                              className={`px-2 py-1 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-50 ${
                                isDark
                                  ? "bg-rose-500/15 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/35"
                                  : "bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-300"
                              }`}
                            >
                              {kickingUserId === p.identity ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <span>🚫</span>
                              )}
                              <span className="hidden sm:inline">{t("ev_room_kick_short", "Odadan At")}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            )}
              </>
            )}
          </div>

          {/* ÖĞRENCİ BULMA HUNİSİ KARTI (linked_class_slug varsa) */}
          {event.linked_class_slug && (
            <Link
              href={`/join/${encodeURIComponent(event.linked_class_slug)}`}
              target="_blank"
              rel="noopener noreferrer"
              className={`group p-4 rounded-3xl border shadow-xl transition space-y-2.5 block ${
                isDark
                  ? "bg-gradient-to-br from-indigo-950/80 via-slate-900 to-violet-950/60 border-indigo-500/45 hover:border-indigo-400"
                  : "bg-gradient-to-br from-indigo-50 via-white to-violet-50 border-indigo-300 hover:border-indigo-500 shadow-sm"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 text-[11px] font-black ${
                    isDark ? "text-indigo-300" : "text-indigo-700"
                  }`}
                >
                  <School className="w-4 h-4" />
                  <span>🏫 {t("ev_room_teacher_private_class", "Eğitmenin Özel Sınıfı")}</span>
                </span>
                <ArrowUpRight
                  className={`w-4 h-4 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform ${
                    isDark ? "text-indigo-300" : "text-indigo-600"
                  }`}
                />
              </div>
              <p className={`text-sm font-black leading-snug ${isDark ? "text-white" : "text-slate-900"}`}>
                {event.linked_class_title || t("ev_room_private_class", "Özel Sınıf")}
              </p>
              <p className={`text-xs leading-relaxed ${isDark ? "text-slate-300" : "text-slate-600"}`}>
                {t("ev_room_explore_regular_lessons", "Düzenli derslere katılmak için incele →")}
              </p>
            </Link>
          )}
        </aside>
      </main>

      {/* ŞİKAYET MODAL ŞERİDİ */}
      {reportOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div
            className={`w-full max-w-md rounded-3xl border p-5 space-y-4 shadow-2xl ${
              isDark
                ? "bg-slate-900 border-rose-500/40 text-slate-100"
                : "bg-white border-rose-300 text-slate-900"
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className={`text-sm font-black flex items-center gap-2 ${isDark ? "text-white" : "text-slate-900"}`}>
                <Flag className="w-4 h-4 text-rose-500" />
                <span>{t("ev_room_report_title", "Etkinliği Şikayet Et")}</span>
              </h3>
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                className={`p-1.5 rounded-lg cursor-pointer ${
                  isDark ? "bg-slate-800 text-slate-400 hover:text-white" : "bg-slate-200 text-slate-600 hover:text-slate-900"
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              {/* Kategori Seçimi */}
              <div className="space-y-1">
                <label className={`text-[11px] font-bold block ${isDark ? "text-slate-300" : "text-slate-700"}`}>
                  {t("ev_room_report_category_lbl", "Kategori")}
                </label>
                <select
                  value={reportCategory}
                  onChange={(e) => setReportCategory(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border text-xs font-semibold focus:border-rose-500 focus:outline-none ${
                    isDark
                      ? "bg-slate-950 border-slate-800 text-white"
                      : "bg-slate-50 border-slate-300 text-slate-900"
                  }`}
                >
                  <option value="audio_disruption">{t("ev_report_cat_audio", "Ses / Gürültü Rahatsızlığı")}</option>
                  <option value="off_topic">{t("ev_report_cat_off_topic", "Konu Dışı Davranış")}</option>
                  <option value="disrespect">{t("ev_report_cat_disrespect", "Saygısızlık")}</option>
                  <option value="spam">{t("ev_report_cat_spam", "Spam / Reklam")}</option>
                  <option value="harassment">{t("ev_report_cat_harassment", "Taciz / Tehdit (Kritik)")}</option>
                  <option value="inappropriate_media">{t("ev_report_cat_media", "Uygunsuz Medya / Ekran (Kritik)")}</option>
                  <option value="other">{t("ev_report_cat_other", "Diğer")}</option>
                </select>
              </div>

              {/* Opsiyonel Hedef Kişi Seçimi */}
              <div className="space-y-1">
                <label className={`text-[11px] font-bold block ${isDark ? "text-slate-300" : "text-slate-700"}`}>
                  {t("ev_room_report_target_lbl", "İlgili Katılımcı (İsteğe Bağlı)")}
                </label>
                <select
                  value={reportTargetUserId}
                  onChange={(e) => setReportTargetUserId(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border text-xs font-semibold focus:border-rose-500 focus:outline-none ${
                    isDark
                      ? "bg-slate-950 border-slate-800 text-white"
                      : "bg-slate-50 border-slate-300 text-slate-900"
                  }`}
                >
                  <option value="">{t("ev_room_report_target_general", "Genel / Oda Raporu")}</option>
                  {participants
                    .filter((p) => p.identity && p.identity !== userId)
                    .map((p) => (
                      <option key={p.identity} value={p.identity}>
                        {p.name || p.identity}
                      </option>
                    ))}
                </select>
              </div>

              {/* Kısa Açıklama */}
              <div className="space-y-1">
                <label className={`text-[11px] font-bold block ${isDark ? "text-slate-300" : "text-slate-700"}`}>
                  {t("ev_room_report_details_lbl", "Kısa Açıklama")}
                </label>
                <textarea
                  rows={3}
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  placeholder={t("ev_room_report_placeholder", "Şikayet nedeninizi kısaca yazın (spam, uygunsuz davranış vb.)...")}
                  className={`w-full px-3.5 py-2.5 rounded-xl border focus:border-rose-500 text-xs focus:outline-none ${
                    isDark
                      ? "bg-slate-950 border-slate-800 text-white placeholder-slate-500"
                      : "bg-slate-50 border-slate-300 text-slate-900 placeholder-slate-400"
                  }`}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                  isDark ? "bg-slate-800 text-slate-300" : "bg-slate-200 text-slate-800"
                }`}
              >
                {t("ev_room_report_cancel", "Vazgeç")}
              </button>
              <button
                type="button"
                disabled={reportSubmitting}
                onClick={() => void handleSubmitReport()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {reportSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{t("ev_room_report_submit", "Şikayeti Gönder")}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ALT KONTROL BARI */}
      <footer
        className={`sticky bottom-0 z-30 border-t backdrop-blur-md px-4 py-3 ${
          isDark
            ? "border-slate-800/90 bg-[#0B0F19]/95"
            : "border-slate-300 bg-[#f8fafc]/95"
        }`}
      >
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-center sm:justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {canPublish ? (
              <>
                <button
                  type="button"
                  onClick={() => void handleToggleMic()}
                  className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 border transition cursor-pointer ${
                    isMicrophoneEnabled
                      ? isDark
                        ? "bg-slate-800 hover:bg-slate-700 border-slate-700 text-white"
                        : "bg-white hover:bg-slate-100 border-slate-300 text-slate-900"
                      : isDark
                      ? "bg-rose-500/20 hover:bg-rose-500/30 border-rose-500/50 text-rose-200"
                      : "bg-rose-100 hover:bg-rose-200 border-rose-300 text-rose-800"
                  }`}
                >
                  {isMicrophoneEnabled ? <Mic className="w-4 h-4 text-emerald-500" /> : <MicOff className="w-4 h-4 text-rose-500" />}
                  <span>{isMicrophoneEnabled ? t("ev_room_mic_on", "Mikrofon Açık") : t("ev_room_mic_off", "Mikrofon Kapalı")}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleToggleCamera()}
                  className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 border transition cursor-pointer ${
                    isCameraEnabled
                      ? isDark
                        ? "bg-slate-800 hover:bg-slate-700 border-slate-700 text-white"
                        : "bg-white hover:bg-slate-100 border-slate-300 text-slate-900"
                      : isDark
                      ? "bg-slate-900 hover:bg-slate-800 border-slate-800 text-slate-300"
                      : "bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700"
                  }`}
                >
                  {isCameraEnabled ? <Video className="w-4 h-4 text-emerald-500" /> : <VideoOff className="w-4 h-4 text-slate-500" />}
                  <span>{isCameraEnabled ? t("ev_room_cam_on", "Kamera Açık") : t("ev_room_cam_off", "Kamera Kapalı")}</span>
                </button>
              </>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleToggleRaiseHand}
                  className={`px-4 py-2.5 rounded-xl text-xs font-black flex items-center gap-2 border transition cursor-pointer shadow-sm ${
                    handRaised
                      ? isDark
                        ? "bg-amber-500/25 hover:bg-amber-500/35 border-amber-400 text-amber-200 animate-pulse"
                        : "bg-amber-100 hover:bg-amber-200 border-amber-400 text-amber-900 animate-pulse"
                      : "bg-indigo-600 hover:bg-indigo-500 border-indigo-500 text-white shadow-indigo-600/25"
                  }`}
                >
                  <Hand className="w-4 h-4" />
                  <span>
                    {handRaised
                      ? `✋ ${t("ev_room_hand_raised", "El Kaldırıldı (İndir)")}`
                      : `✋ ${t("ev_room_raise_hand", "Söz İste (El Kaldır)")}`}
                  </span>
                </button>

                <div
                  className={`hidden sm:flex px-3 py-2 rounded-xl border text-[11px] font-bold items-center gap-1.5 ${
                    isDark
                      ? "bg-cyan-500/15 border-cyan-500/35 text-cyan-200"
                      : "bg-cyan-100 border-cyan-300 text-cyan-900"
                  }`}
                >
                  <Headphones className="w-3.5 h-3.5" />
                  <span>{t("ev_room_role_listener", "Dinleyici")}</span>
                </div>
              </div>
            )}

            {/* Tüm Katılımcılar İçin Sanal Arka Plan Ayarı (isHost / canPublish kısıtı yok) */}
            <button
              type="button"
              onClick={() => setIsVirtualBgOpen((prev) => !prev)}
              className={`relative px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 border transition cursor-pointer ${
                virtualBg.isActive || isVirtualBgOpen
                  ? "bg-indigo-600/25 hover:bg-indigo-600/35 border-indigo-400/60 text-indigo-200 ring-1 ring-indigo-400/40"
                  : isDark
                  ? "bg-slate-900 hover:bg-slate-800 border-slate-800 text-slate-200"
                  : "bg-white hover:bg-slate-100 border-slate-300 text-slate-800"
              }`}
              title={t("vbg_btn_title", "Sanal Arka Plan (Tarayıcı Tabanlı AI)")}
            >
              <ImageIcon className="w-4 h-4 text-indigo-400" />
              <span className="hidden sm:inline">{t("vbg_btn_label", "Arka Plan")}</span>
              {virtualBg.isActive && (
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              )}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setReportOpen(true)}
              className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                isDark
                  ? "bg-slate-900 hover:bg-rose-950/50 border-slate-800 hover:border-rose-500/40 text-slate-300 hover:text-rose-300"
                  : "bg-white hover:bg-rose-50 border-slate-300 hover:border-rose-300 text-slate-700 hover:text-rose-700"
              }`}
            >
              <Flag className="w-3.5 h-3.5" />
              <span>🚩 {t("ev_room_btn_report", "Şikayet Et")}</span>
            </button>

            <button
              type="button"
              onClick={async () => {
                if (isHost) {
                  setShowEndSessionModal(true);
                  return;
                }
                try {
                  await room.disconnect();
                } catch {}
                onLeaveRoom(true);
              }}
              className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black flex items-center gap-1.5 shadow-md shadow-rose-600/25 transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>🚪 {t("ev_room_btn_leave", "Odadan Ayrıl")}</span>
            </button>
          </div>
        </div>
      </footer>

      <VirtualBackgroundModal
        isOpen={isVirtualBgOpen}
        onClose={() => setIsVirtualBgOpen(false)}
        virtualBg={virtualBg}
        isCameraEnabled={isCameraEnabled}
        onEnableCamera={canPublish && !isCameraEnabled ? handleToggleCamera : undefined}
        positionClassName="fixed bottom-20 left-3 sm:left-6 z-50 bg-slate-900/95 border border-slate-700/80 backdrop-blur-md rounded-2xl shadow-2xl w-[360px] max-w-[92vw] text-slate-100 overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      />

      {/* ORGANİZATÖR 2 SEÇENEKLİ OTURUMU BİTİR ONAY MODALI */}
      {isHost && showEndSessionModal && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && statusLoading !== "complete") {
              setShowEndSessionModal(false);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150"
        >
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 shadow-2xl text-slate-900 dark:text-slate-100 space-y-5 animate-in zoom-in-95 duration-150"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                  {t("ev_end_modal_title", "Oturumu Nasıl Sonlandırmak İstiyorsunuz?")}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {t(
                    "ev_end_modal_desc",
                    "Geçici olarak ayrılabilir veya etkinliği tüm katılımcılar için kalıcı olarak bitirip arşive taşıyabilirsiniz."
                  )}
                </p>
              </div>
              <button
                type="button"
                disabled={statusLoading === "complete"}
                onClick={() => setShowEndSessionModal(false)}
                className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 dark:hover:text-white dark:border-slate-700 transition cursor-pointer disabled:opacity-40"
                aria-label={t("close", "Kapat")}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              {/* SEÇENEK 1: GEÇİCİ AYRIL (ETKİNLİK AÇIK KALIR) */}
              <button
                type="button"
                data-theme-preserve="dark"
                disabled={statusLoading === "complete"}
                onClick={() => void handleTemporaryLeave()}
                className="w-full text-left p-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-indigo-400/70 transition cursor-pointer disabled:opacity-50 space-y-1"
              >
                <div className="text-xs sm:text-sm font-bold text-white flex items-center gap-2">
                  <span>🚪 {t("ev_end_temp_leave_btn", "Geçici Ayrıl (Etkinlik Açık Kalır)")}</span>
                </div>
                <p className="text-[11px] text-slate-300 leading-snug">
                  {t(
                    "ev_end_temp_leave_sub",
                    "Yalnızca siz odadan çıkarsınız; internet kopması veya geri dönmek için kulüp aktif kalır."
                  )}
                </p>
              </button>

              {/* SEÇENEK 2: HERKES İÇİN BİTİR & ARŞİVLE */}
              <button
                type="button"
                disabled={statusLoading === "complete"}
                onClick={() => void handleCompleteEvent()}
                className="w-full text-left p-3.5 rounded-2xl bg-rose-100 hover:bg-rose-200 border border-rose-300 text-rose-950 font-bold dark:bg-rose-600/25 dark:hover:bg-rose-600/35 dark:border-rose-500/50 dark:text-rose-100 transition cursor-pointer disabled:opacity-60 space-y-1"
              >
                <div className="text-xs sm:text-sm font-bold text-rose-950 dark:text-rose-100 flex items-center gap-2">
                  {statusLoading === "complete" ? (
                    <Loader2 className="w-4 h-4 animate-spin text-rose-700 dark:text-rose-300 shrink-0" />
                  ) : (
                    <span>🛑</span>
                  )}
                  <span>{t("ev_end_all_archive_btn", "Herkes İçin Bitir & Arşivle")}</span>
                </div>
                <p className="text-[11px] font-medium text-rose-800 dark:text-rose-200 leading-snug">
                  {t(
                    "ev_end_all_archive_sub",
                    "Tüm katılımcıların bağlantısı kapanır, aktif kulüp kotanız boşalır ve etkinlik Pasif Arşive düşer."
                  )}
                </p>
              </button>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                data-theme-preserve="dark"
                disabled={statusLoading === "complete"}
                onClick={() => setShowEndSessionModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer disabled:opacity-50"
              >
                {t("ev_room_report_cancel", "Vazgeç")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function EventRoomPage() {
  const params = useParams();
  const slug = String(params?.slug || "").trim();

  const { user, isGuest, openRegistrationGate, openProUpgradeModal, handleQuotaErrorResponse, refreshQuotaProfile } = useAuth();
  const { userProfile } = useProfile();
  const { t, language } = useLanguage();
  const { isDark } = useAppTheme();

  const currentUserId = String(user?.id || userProfile?.id || "").trim();
  const currentUserName = String(
    userProfile?.full_name ||
      userProfile?.username ||
      user?.email?.split("@")[0] ||
      t("ev_room_participant", "Katılımcı")
  ).trim();
  const isSwitchingRoleRef = useRef(false);

  const [event, setEvent] = useState<EventItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFoundError, setNotFoundError] = useState<string | null>(null);
  const [bannedMessage, setBannedMessage] = useState<string | null>(null);
  const [endedByHost, setEndedByHost] = useState<boolean>(false);

  // Lobi -> Canlı Oda geçiş state'leri
  const [inRoom, setInRoom] = useState(false);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [showCompletionModal, setShowCompletionModal] = useState(false);
  const [sessionClickedWords, setSessionClickedWords] = useState<string[]>([]);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [inCalendar, setInCalendar] = useState(false);
  const [calendarToggling, setCalendarToggling] = useState(false);

  // Ön Ödemeli Cüzdan Bilet Kapısı
  const [userHasPaidEvent, setUserHasPaidEvent] = useState<boolean>(false);
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [walletCurrency, setWalletCurrency] = useState<string>("TRY");
  const [walletLoaded, setWalletLoaded] = useState<boolean>(false);
  const [walletBooking, setWalletBooking] = useState<boolean>(false);
  const [isWalletModalOpen, setIsWalletModalOpen] = useState<boolean>(false);

  // LiveKit bağlantı bilgileri
  const [lkToken, setLkToken] = useState<string>("");
  const [lkServerUrl, setLkServerUrl] = useState<string>("");
  const [lkRole, setLkRole] = useState<"speaker" | "listener">("speaker");
  const [lkIsHost, setLkIsHost] = useState<boolean>(false);

  const loadEventDetails = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    setNotFoundError(null);
    try {
      const cleanBase = API_BASE.replace(/\/+$/, "");
      const querySuffix = currentUserId
        ? `?user_id=${encodeURIComponent(currentUserId)}`
        : "";
      const res = await fetch(
        `${cleanBase}/api/v1/events/invite/${encodeURIComponent(slug)}${querySuffix}`,
        { cache: "no-store" }
      );
      if (res.status === 403) {
        const errBody = await res.json().catch(() => ({}));
        setBannedMessage(
          String(
            errBody?.detail ||
              t(
                "ev_room_banned_desc",
                "Bu etkinlikten organizatör tarafından çıkarıldınız ve tekrar katılamazsınız."
              )
          )
        );
        setEvent(null);
        return;
      }
      if (res.status === 404) {
        setNotFoundError(t("ev_lobby_not_found_desc", "Bu davet koduna ait bir kulüp etkinliği bulunamadı."));
        setEvent(null);
        return;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      const norm = normalizeEventItem(data);
      setEvent(norm);
      const alreadyPaid = Boolean(
        norm.user_has_paid ||
          norm.payment_status === "paid" ||
          norm.payment_status === "subscription_active" ||
          Number(norm.price || 0) <= 0
      );
      setUserHasPaidEvent(alreadyPaid);
    } catch {
      setNotFoundError(t("ev_lobby_load_err", "Etkinlik bilgileri yüklenemedi. Lütfen tekrar deneyin."));
      setEvent(null);
    } finally {
      setLoading(false);
    }
  }, [slug, currentUserId, t]);

  useEffect(() => {
    void loadEventDetails();
  }, [loadEventDetails]);

  // Canlı kulüp odası açıkken genel VocaShip Navbar'ını gizle, kapanınca geri aç
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (inRoom) {
      document.documentElement.dataset.liveClubRoom = "1";
    } else {
      delete document.documentElement.dataset.liveClubRoom;
    }
    window.dispatchEvent(new Event("vocaship_live_club_room_change"));
    return () => {
      delete document.documentElement.dataset.liveClubRoom;
      window.dispatchEvent(new Event("vocaship_live_club_room_change"));
    };
  }, [inRoom]);

  const isHost = Boolean(
    event && currentUserId && event.host_id.toLowerCase() === currentUserId.toLowerCase()
  );
  const eventPrice = Number(event?.price || 0);
  const eventCurrency = String(event?.currency || "TRY").toUpperCase();
  const hasActivePaidTicket = Boolean(
    userHasPaidEvent ||
      event?.user_has_paid ||
      event?.payment_status === "paid" ||
      event?.payment_status === "subscription_active"
  );
  const isAlreadyRegisteredParticipant = Boolean(
    event &&
      !isHost &&
      (event.is_registered ||
        event.payment_status === "paid" ||
        event.payment_status === "subscription_active" ||
        (eventPrice > 0 && hasActivePaidTicket))
  );
  const requiresWalletTicket = Boolean(
    event && !isHost && eventPrice > 0 && !hasActivePaidTicket
  );
  const hasEnoughWalletForEvent = Boolean(
    currentUserId && walletBalance >= eventPrice && eventPrice > 0
  );
  const missingWalletForEvent = Math.max(
    0,
    Math.round((eventPrice - walletBalance) * 100) / 100
  );

  useEffect(() => {
    if (!currentUserId || isGuest) {
      setWalletBalance(0);
      setWalletLoaded(false);
      return;
    }
    let cancelled = false;
    const loadWallet = async () => {
      try {
        const cleanBase = API_BASE.replace(/\/+$/, "");
        const res = await fetch(
          `${cleanBase}/api/v1/wallet/me?user_id=${encodeURIComponent(currentUserId)}&currency=${encodeURIComponent(eventCurrency)}`,
          { cache: "no-store" }
        );
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (!cancelled && data?.wallet) {
          setWalletBalance(Number(data.wallet.available_balance || 0));
          setWalletCurrency(String(data.wallet.currency || eventCurrency));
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
  }, [currentUserId, isGuest, eventCurrency]);

  const lobbyIsClosed = Boolean(
    event &&
      (event.visibility_status === "expired" ||
        event.visibility_status === "completed" ||
        event.visibility_status === "cancelled" ||
        event.visibility_status === "no_show")
  );
  const lobbyIsTrulyLive = Boolean(event && isEventTrulyLive(event));
  const lobbyCountdown = useSessionCountdown({
    scheduledAt: !event || lobbyIsClosed ? null : event.scheduled_at,
    durationMinutes: event?.duration_minutes || 45,
    isHost,
    isLive: lobbyIsTrulyLive,
  });

  const handleBookEventWithWallet = async () => {
    if (!event) return;
    setJoinError(null);
    if (!user && isGuest) {
      openRegistrationGate(
        t("cls_reg_gate", "Sınıfa veya kulübe katılmak için ücretsiz hesabını oluştur.")
      );
      return;
    }
    if (!currentUserId) {
      setJoinError(t("ev_create_err_no_user", "Oturum kimliği bulunamadı. Lütfen yeniden giriş yapın."));
      return;
    }
    setWalletBooking(true);
    try {
      const cleanBase = API_BASE.replace(/\/+$/, "");
      const res = await fetch(`${cleanBase}/api/v1/wallet/book-with-balance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: currentUserId,
          target_type: "event",
          target_id: event.id,
          amount: eventPrice,
          currency: eventCurrency,
        }),
      });
      if (res.status === 402) {
        setIsWalletModalOpen(true);
        return;
      }
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setJoinError(err.detail || t("ev_room_wallet_ticket_err", "Cüzdan bileti alınamadı."));
        return;
      }
      const data = await res.json();
      if (data?.wallet) {
        setWalletBalance(Number(data.wallet.available_balance || 0));
        dispatchWalletUpdated(data.wallet);
      }
      setUserHasPaidEvent(true);
      await loadEventDetails();
      if (!lobbyCountdown.isLocked) {
        void handleJoinClub();
      }
    } catch {
      setJoinError(t("ev_create_err_network", "Sunucuya bağlanılamadı. Lütfen internet bağlantınızı kontrol edin."));
    } finally {
      setWalletBooking(false);
    }
  };

  useEffect(() => {
    if (!event) return;
    if (isHost) {
      setInCalendar(true);
    } else if (typeof event.in_calendar === "boolean") {
      setInCalendar(event.in_calendar);
    } else {
      setInCalendar(Boolean(event.is_registered));
    }
  }, [event, isHost]);

  const handleToggleLobbyCalendar = async () => {
    if (!event || calendarToggling || isHost) return;
    if (!user && isGuest) {
      openRegistrationGate(
        t("events_reg_gate_calendar", "Kulüp etkinliklerini haftalık takvimine eklemek için ücretsiz hesabını oluştur.")
      );
      return;
    }
    if (!currentUserId) return;
    setCalendarToggling(true);
    try {
      const cleanBase = API_BASE.replace(/\/+$/, "");
      const token = getAuthToken();
      if (inCalendar) {
        const res = await fetch(
          `${cleanBase}/api/v1/events/${encodeURIComponent(
            event.id
          )}/calendar?user_id=${encodeURIComponent(currentUserId)}`,
          {
            method: "DELETE",
            headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          }
        );
        if (res.ok) {
          setInCalendar(false);
          if (typeof window !== "undefined") {
            window.dispatchEvent(
              new CustomEvent("vocaship-event-calendar-toggled", {
                detail: { eventId: event.id, inCalendar: false },
              })
            );
          }
        }
      } else {
        void requestSessionNotificationPermission(false);
        const res = await fetch(
          `${cleanBase}/api/v1/events/${encodeURIComponent(event.id)}/calendar`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({ user_id: currentUserId }),
          }
        );
        if (res.ok) {
          setInCalendar(true);
          if (typeof window !== "undefined") {
            window.dispatchEvent(
              new CustomEvent("vocaship-event-calendar-toggled", {
                detail: { eventId: event.id, inCalendar: true, event: { ...event, in_calendar: true, is_favorite: true } },
              })
            );
          }
        }
      }
      if (typeof window !== "undefined") {
        try {
          window.sessionStorage.removeItem(`vocaship_timeline_cache_v1_${currentUserId}`);
        } catch {}
        window.dispatchEvent(new Event("vocaship-schedule-updated"));
      }
    } finally {
      setCalendarToggling(false);
    }
  };

  const handleCopyInviteLink = async () => {
    if (typeof window === "undefined") return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2000);
    } catch {}
  };

  const handleJoinClub = async () => {
    if (!event) return;
    setJoinError(null);

    if (!user && isGuest) {
      openRegistrationGate(
        t("cls_reg_gate", "Sınıfa veya kulübe katılmak için ücretsiz hesabını oluştur.")
      );
      return;
    }
    if (!currentUserId) {
      setJoinError(t("ev_create_err_no_user", "Oturum kimliği bulunamadı. Lütfen yeniden giriş yapın."));
      return;
    }

    setJoining(true);
    const cleanBase = API_BASE.replace(/\/+$/, "");
    const token = getAuthToken();

    try {
      // 1. Organizatör veya zaten kayıtlı/biletli katılımcı değilse önce /register çağır (mevcut koltuğu ve ödemeyi koru)
      if (!isHost && !isAlreadyRegisteredParticipant) {
        const regRes = await fetch(
          `${cleanBase}/api/v1/events/${encodeURIComponent(event.id)}/register`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({ user_id: currentUserId }),
          }
        );
        if (regRes.status === 403) {
          const errBody = await regRes.json().catch(() => ({}));
          if (handleQuotaErrorResponse(403, errBody)) {
            const qMsg =
              (typeof errBody?.detail === "object" && errBody.detail?.message) ||
              t(
                "events_monthly_quota_exhausted_msg",
                "Bu ayki ücretsiz kulüp hakkınızı (1/1) kullandınız. Sınırsız kulüp katılımı için PRO'ya geçin."
              );
            setJoinError(String(qMsg));
            void refreshQuotaProfile();
            return;
          }
          setBannedMessage(
            String(
              (typeof errBody?.detail === "string" ? errBody.detail : errBody?.detail?.message) ||
                t(
                  "ev_room_banned_desc",
                  "Bu etkinlikten organizatör tarafından çıkarıldınız ve tekrar katılamazsınız."
                )
            )
          );
          return;
        }
        if (regRes.status === 429) {
          const errBody = await regRes.json().catch(() => ({}));
          const capMsg =
            (typeof errBody?.detail === "object" && errBody.detail?.message) ||
            (typeof errBody?.detail === "string" && errBody.detail) ||
            t("events_room_listener_cap_full", "Bu odanın dinleyici kapasitesi doldu.");
          setJoinError(String(capMsg));
          await loadEventDetails();
          return;
        }
        if (regRes.ok) {
          const regData = await regRes.json();
          setEvent((prev) =>
            prev
              ? {
                  ...prev,
                  speaker_count: Number(regData.speaker_count ?? prev.speaker_count),
                  listener_count: Number(regData.listener_count ?? prev.listener_count),
                  total_attendees: Number(regData.total_attendees ?? prev.total_attendees ?? 0),
                  visibility_status: regData.visibility_status || prev.visibility_status,
                }
              : prev
          );
        }
      }

      // 2. LiveKit Oda Token'ı al
      const lkRes = await fetch(
        `${cleanBase}/api/v1/events/${encodeURIComponent(event.id)}/livekit-token`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ user_id: currentUserId }),
        }
      );

      if (lkRes.status === 403) {
        const errBody = await lkRes.json().catch(() => ({}));
        if (handleQuotaErrorResponse(403, errBody)) {
          const qMsg =
            (typeof errBody?.detail === "object" && errBody.detail?.message) ||
            t(
              "events_monthly_quota_exhausted_msg",
              "Bu ayki ücretsiz kulüp hakkınızı (1/1) kullandınız. Sınırsız kulüp katılımı için PRO'ya geçin."
            );
          setJoinError(String(qMsg));
          void refreshQuotaProfile();
          return;
        }
        setBannedMessage(
          String(
            (typeof errBody?.detail === "string" ? errBody.detail : errBody?.detail?.message) ||
              t(
                "ev_room_banned_desc",
                "Bu etkinlikten organizatör tarafından çıkarıldınız ve tekrar katılamazsınız."
              )
          )
        );
        return;
      }
      if (lkRes.status === 429) {
        const errBody = await lkRes.json().catch(() => ({}));
        const capMsg =
          (typeof errBody?.detail === "object" && errBody.detail?.message) ||
          (typeof errBody?.detail === "string" && errBody.detail) ||
          t("events_room_listener_cap_full", "Bu odanın dinleyici kapasitesi doldu.");
        setJoinError(String(capMsg));
        await loadEventDetails();
        return;
      }
      if (!lkRes.ok) {
        const errBody = await lkRes.json().catch(() => ({}));
        const detailStr = String(errBody?.detail || "");
        if (lkRes.status === 402 || detailStr === "PAYMENT_REQUIRED") {
          setUserHasPaidEvent(false);
          await loadEventDetails();
          return;
        }
        if (detailStr.startsWith("EVENT_CLOSED")) {
          await loadEventDetails();
          setJoinError(t("ev_lobby_cancelled_msg", "Bu kulüp etkinliği sona erdi veya iptal edildi."));
          return;
        }
        setJoinError(
          detailStr || `${t("ev_room_livekit_err", "Canlı oda bağlantısı kurulamadı")} (HTTP ${lkRes.status}).`
        );
        return;
      }

      const lkData = await lkRes.json();
      setLkToken(String(lkData.token || ""));
      setLkServerUrl(String(lkData.server_url || ""));
      setLkRole(lkData.role === "listener" ? "listener" : "speaker");
      setLkIsHost(Boolean(lkData.is_host || isHost));
      if (lkData.visibility_status) {
        setEvent((prev) =>
          prev ? { ...prev, visibility_status: lkData.visibility_status } : prev
        );
      }
      setInRoom(true);
      void refreshQuotaProfile();
    } catch {
      setJoinError(t("ev_room_server_err", "Sunucuya bağlanırken bir hata oluştu. Lütfen tekrar deneyin."));
    } finally {
      setJoining(false);
    }
  };

  // =========================================================================
  // AŞAMA B: LIVEKIT CANLI KULÜP ODASI (inRoom === true)
  // =========================================================================
  if (inRoom && event && lkToken && lkServerUrl) {
    const canPublishMedia = lkIsHost || lkRole === "speaker";
    return (
      <LiveKitRoom
        key={`${lkRole}-${lkToken.slice(-12)}`}
        token={lkToken}
        serverUrl={lkServerUrl}
        connect={true}
        audio={canPublishMedia}
        video={canPublishMedia}
        onDisconnected={() => {
          if (isSwitchingRoleRef.current) return;
          setInRoom(false);
          setShowCompletionModal(true);
          void loadEventDetails();
        }}
        className="min-h-screen"
      >
        <ClubLiveStage
          event={event}
          userId={currentUserId}
          userName={currentUserName}
          role={lkRole}
          isHost={lkIsHost}
          onEventUpdated={(patch) =>
            setEvent((prev) => (prev ? { ...prev, ...patch } : prev))
          }
          onRoleChanged={(nextRole, nextToken, nextServerUrl) => {
            isSwitchingRoleRef.current = true;
            setLkRole(nextRole);
            setLkToken(nextToken);
            if (nextServerUrl) setLkServerUrl(nextServerUrl);
            setTimeout(() => {
              isSwitchingRoleRef.current = false;
            }, 1800);
          }}
          onAutoArchiveStart={() => {
            isSwitchingRoleRef.current = true;
          }}
          onEventEndedByHost={() => {
            setInRoom(false);
            setEndedByHost(true);
            setEvent((prev) => (prev ? { ...prev, visibility_status: "completed" } : prev));
            void loadEventDetails();
          }}
          onWordPronounced={(w) =>
            setSessionClickedWords((prev) =>
              prev.includes(w) ? prev : [...prev, w]
            )
          }
          onLeaveRoom={(openCompletion = true, wasBanned = false) => {
            setInRoom(false);
            if (wasBanned) {
              setBannedMessage(
                t(
                  "ev_room_banned_desc",
                  "Bu etkinlikten organizatör tarafından çıkarıldınız ve tekrar katılamazsınız."
                )
              );
              return;
            }
            if (openCompletion) setShowCompletionModal(true);
            void loadEventDetails();
          }}
        />
      </LiveKitRoom>
    );
  }

  // =========================================================================
  // AŞAMA A: LOBİ GÖRÜNÜMÜ (inRoom === false)
  // =========================================================================
  if (loading) {
    return (
      <div
        className={`min-h-screen flex flex-col items-center justify-center gap-3 p-6 ${
          isDark ? "bg-[#0B0F19] text-slate-100" : "bg-[#dce3ec] text-slate-900"
        }`}
      >
        <Loader2 className="w-8 h-8 text-indigo-500 animate-spin" />
        <p className={`text-xs font-semibold ${isDark ? "text-slate-400" : "text-slate-600"}`}>
          {t("ev_lobby_loading", "Kulüp lobisi yükleniyor...")}
        </p>
      </div>
    );
  }

  if (endedByHost && event) {
    return (
      <div
        className={`min-h-screen flex items-center justify-center p-6 ${
          isDark ? "bg-[#0B0F19] text-slate-100" : "bg-[#dce3ec] text-slate-900"
        }`}
      >
        <div
          className={`max-w-md w-full rounded-3xl border p-8 text-center space-y-5 shadow-2xl ${
            isDark ? "bg-slate-900 border-indigo-500/35" : "bg-white border-slate-300"
          }`}
        >
          <div
            className={`w-14 h-14 mx-auto rounded-2xl border flex items-center justify-center text-2xl ${
              isDark
                ? "bg-indigo-500/15 border-indigo-500/40"
                : "bg-indigo-100 border-indigo-300"
            }`}
          >
            🏁
          </div>
          <div className="space-y-1.5">
            <h1 className={`text-lg font-black ${isDark ? "text-white" : "text-slate-900"}`}>
              {t("ev_ended_by_host_title", "Etkinlik Sonlandırıldı")}
            </h1>
            <p className={`text-xs sm:text-sm leading-relaxed ${isDark ? "text-slate-300" : "text-slate-700"}`}>
              {t("ev_ended_by_host_desc", "Bu etkinlik organizatör tarafından sonlandırıldı.")}
            </p>
          </div>

          <div className="flex flex-col gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setShowCompletionModal(true)}
              className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-md shadow-indigo-600/25 transition cursor-pointer"
            >
              <span>⭐ {t("ev_ended_rate_btn", "Oturumu Değerlendir & Kelimeleri Aktar")}</span>
            </button>

            <Link
              href="/events"
              className={`w-full py-2.5 px-4 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 transition ${
                isDark
                  ? "bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200"
                  : "bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-900"
              }`}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{t("ev_lobby_back_clubs", "Küresel Kulüplere Dön")}</span>
            </Link>
          </div>
        </div>

        <EventCompletionModal
          isOpen={showCompletionModal}
          onClose={() => setShowCompletionModal(false)}
          event={event}
          userId={currentUserId}
          isHost={lkIsHost || isHost}
          extraWords={sessionClickedWords}
        />
      </div>
    );
  }

  if (bannedMessage) {
    return (
      <div
        className={`min-h-screen flex items-center justify-center p-6 ${
          isDark ? "bg-[#0B0F19] text-slate-100" : "bg-[#dce3ec] text-slate-900"
        }`}
      >
        <div
          className={`max-w-md w-full rounded-3xl border p-8 text-center space-y-4 shadow-2xl ${
            isDark
              ? "bg-slate-900 border-rose-500/45"
              : "bg-white border-rose-300"
          }`}
        >
          <div
            className={`w-14 h-14 mx-auto rounded-2xl border flex items-center justify-center ${
              isDark
                ? "bg-rose-500/15 border-rose-500/40 text-rose-400"
                : "bg-rose-100 border-rose-300 text-rose-600"
            }`}
          >
            <Ban className="w-7 h-7" />
          </div>
          <h1 className={`text-lg font-black ${isDark ? "text-white" : "text-slate-900"}`}>
            {t("ev_room_banned_title", "Etkinliğe Erişim Engellendi")}
          </h1>
          <p className={`text-xs leading-relaxed ${isDark ? "text-slate-300" : "text-slate-700"}`}>
            {t(
              "ev_room_banned_desc",
              "Bu etkinlikten organizatör tarafından çıkarıldınız ve tekrar katılamazsınız."
            )}
          </p>
          <Link
            href="/events"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t("ev_lobby_back_clubs", "Küresel Kulüplere Dön")}</span>
          </Link>
        </div>
      </div>
    );
  }

  if (notFoundError || !event) {
    return (
      <div
        className={`min-h-screen flex items-center justify-center p-6 ${
          isDark ? "bg-[#0B0F19] text-slate-100" : "bg-[#dce3ec] text-slate-900"
        }`}
      >
        <div
          className={`max-w-md w-full rounded-3xl border p-8 text-center space-y-4 shadow-2xl ${
            isDark ? "bg-slate-900 border-slate-800" : "bg-white border-slate-300"
          }`}
        >
          <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto" />
          <h1 className={`text-lg font-black ${isDark ? "text-white" : "text-slate-900"}`}>
            {t("ev_lobby_not_found_title", "Kulüp Bulunamadı")}
          </h1>
          <p className={`text-xs leading-relaxed ${isDark ? "text-slate-400" : "text-slate-600"}`}>
            {notFoundError || t("ev_lobby_not_found_desc", "Bu davet bağlantısı geçersiz veya süresi dolmuş olabilir.")}
          </p>
          <Link
            href="/events"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t("ev_lobby_back_clubs", "Küresel Kulüplere Dön")}</span>
          </Link>
        </div>
      </div>
    );
  }

  const clubBadge = CLUB_BADGES[event.club_type] || CLUB_BADGES.speaking;
  const maxSpeakers = Math.max(1, Number(event.max_participants || 12));
  const speakerCount = Math.max(0, Number(event.speaker_count || 0));
  const totalAttendees = Number(event.total_attendees ?? speakerCount + Number(event.listener_count || 0));
  const fillPercent = Math.min(100, Math.round((speakerCount / maxSpeakers) * 100));
  const isSpeakerFull = speakerCount >= maxSpeakers;
  const isClosed = lobbyIsClosed;
  const isTrulyLive = isEventTrulyLive(event);
  const effectiveTimezone = getEffectiveTimezone(userProfile?.country_code);
  const localTimeStr = formatLocalEventDateTime(event.scheduled_at, language, effectiveTimezone);
  const localClockStr = formatLocalEventClock(event.scheduled_at, language, effectiveTimezone);

  return (
    <div
      className={`min-h-[calc(100vh-72px)] lg:h-[calc(100vh-72px)] lg:overflow-hidden flex flex-col transition-colors ${
        isDark ? "bg-[#0B0F19] text-slate-100" : "bg-[#dce3ec] text-slate-900"
      }`}
    >
      <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-3 flex-1 min-h-0 flex flex-col gap-3">
        {/* ÜST GERİ DÖN BAĞLANTISI */}
        <div className="flex items-center justify-between gap-2 shrink-0 mb-0.5">
          <Link
            href="/events"
            className={`inline-flex items-center gap-1.5 text-xs font-semibold transition ${
              isDark ? "text-slate-400 hover:text-white" : "text-slate-700 hover:text-slate-950"
            }`}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{t("ev_lobby_back_global", "Küresel Dil Kulüplerine Dön")}</span>
          </Link>
        </div>

        {/* ORGANİZATÖR İÇİN 2 KATILIMCI VİTRİN EŞİĞİ BANNER'I */}
        {isHost && event.visibility_status === "draft_invite_only" && (
          <div
            className={`px-4 py-2.5 rounded-2xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shrink-0 ${
              isDark
                ? "bg-amber-500/10 border-amber-500/40"
                : "bg-amber-50 border-amber-300"
            }`}
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
              <div className={`inline-flex items-center gap-1.5 text-xs font-black shrink-0 ${isDark ? "text-amber-300" : "text-amber-800"}`}>
                <Lock className="w-3.5 h-3.5" />
                <span>
                  {t("ev_lobby_invite_only_status", "Şu An Davete Özel • Kayıtlı Katılımcı:")}{" "}
                  {Math.min(totalAttendees, 2)} / 2
                </span>
              </div>
              <p className={`text-xs leading-snug ${isDark ? "text-amber-100/80" : "text-amber-900/80"}`}>
                {t(
                  "ev_lobby_invite_only_desc",
                  "Davet linkini paylaşarak en az 2 katılımcı topladığında kulübün otomatik olarak genel vitrinde yayınlanır."
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyInviteLink()}
              className="w-full sm:w-auto px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 shrink-0 transition cursor-pointer"
            >
              {copiedInvite ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>
                {copiedInvite
                  ? t("ev_lobby_copied_short", "Kopyalandı!")
                  : `📋 ${t("ev_create_copy_link", "Davet Linkini Kopyala")}`}
              </span>
            </button>
          </div>
        )}

        {/* 2 SÜTUNLU DENGELİ MASAÜSTÜ YERLEŞİMİ (NO-SCROLL) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 min-h-0">
          {/* SOL SÜTUN (7/12): BAŞLIK + KONTENJAN & DAVET + ANA AKSİYONLAR */}
          <div className="lg:col-span-7 flex flex-col gap-3 min-h-0">
            {/* 1. ÜST BAŞLIK KARTI (KOMPAKT p-4) */}
            <div
              className={`rounded-3xl border p-4 space-y-3 shrink-0 ${
                isDark
                  ? "bg-slate-900/95 border-slate-800 shadow-xl"
                  : "bg-[#f8fafc] border-slate-300 shadow-sm"
              }`}
            >
              {/* Üst Rozetler & Sağda Kod / Favori Butonları */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                      isDark ? clubBadge.badgeDark : clubBadge.badgeLight
                    }`}
                  >
                    {clubBadge.emoji}{" "}
              {event.club_type === "custom"
                ? event.custom_club_type?.trim() || t(clubBadge.labelKey, clubBadge.fallback)
                : t(clubBadge.labelKey, clubBadge.fallback)}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-mono font-bold border ${
                      isDark
                        ? "bg-slate-800 border-slate-700 text-slate-200"
                        : "bg-slate-200 border-slate-300 text-slate-800"
                    }`}
                  >
                    {event.cefr_level}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-mono font-bold border ${
                      isDark
                        ? "bg-slate-950 border-slate-800 text-slate-300"
                        : "bg-white border-slate-300 text-slate-700"
                    }`}
                  >
                    {event.target_lang}
                  </span>
                  {isTrulyLive ? (
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-black border animate-pulse ${
                        isDark
                          ? "bg-rose-500/20 border-rose-500/50 text-rose-300"
                          : "bg-rose-100 border-rose-300 text-rose-700"
                      }`}
                    >
                      🔴 {t("events_time_live", "Şu An Canlı").toUpperCase()}
                    </span>
                  ) : !isClosed ? (
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                        isDark
                          ? "bg-slate-800 border-slate-700 text-slate-200"
                          : "bg-slate-100 border-slate-300 text-slate-800"
                      }`}
                    >
                      📅 {t("events_badge_scheduled", "Planlandı")}
                      {localClockStr ? ` • ${localClockStr}` : ""}
                    </span>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {!isClosed && event.scheduled_at && (
                    <button
                      type="button"
                      disabled={calendarToggling || isHost}
                      onClick={() => void handleToggleLobbyCalendar()}
                      title={
                        isHost
                          ? t("cal_in_my_calendar_badge", "✓ Takviminde")
                          : inCalendar
                          ? t("event_fav_remove", "Favori & Takvimden Çıkar")
                          : t("event_fav_add", "Favoriye & Takvime Ekle")
                      }
                      className={`px-2.5 py-1 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition ${
                        isHost ? "cursor-default opacity-85" : "cursor-pointer disabled:opacity-60"
                      } ${
                        inCalendar || isHost
                          ? isDark
                            ? "bg-emerald-500/15 hover:bg-rose-500/15 border-emerald-500/50 hover:border-rose-500/45 text-emerald-200 hover:text-rose-200"
                            : "bg-emerald-50 hover:bg-rose-50 border-emerald-400 hover:border-rose-400 text-emerald-900 hover:text-rose-800"
                          : isDark
                          ? "bg-slate-800 hover:bg-slate-700 border-slate-700 text-indigo-300"
                          : "bg-slate-100 hover:bg-indigo-50 border-slate-300 text-indigo-700"
                      }`}
                    >
                      {calendarToggling ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : inCalendar || isHost ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Calendar className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isHost
                          ? t("cal_in_my_calendar_badge", "✓ Takviminde")
                          : inCalendar
                          ? `⭐ ✓ ${t("event_fav_added", "Favoride • Takvimde")}`
                          : `⭐ ${t("event_fav_add", "Favoriye & Takvime Ekle")}`}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCopyInviteLink()}
                    className={`px-2.5 py-1 rounded-xl border text-xs font-mono font-bold flex items-center gap-1.5 transition cursor-pointer ${
                      isDark
                        ? "bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200"
                        : "bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-900"
                    }`}
                  >
                    {copiedInvite ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedInvite ? t("ev_lobby_link_copied", "Link Kopyalandı") : event.invite_slug}</span>
                  </button>
                </div>
              </div>

              {/* Başlık & Tarih / Süre / Puan */}
              <div className="space-y-2">
                <h1 className={`text-xl sm:text-2xl font-black tracking-tight leading-snug ${isDark ? "text-white" : "text-slate-900"}`}>
                  {event.title}
                </h1>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs sm:text-sm">
                  <span className={`inline-flex items-center gap-1.5 font-semibold ${isDark ? "text-white" : "text-slate-900"}`}>
                    <Calendar className={`w-3.5 h-3.5 ${isDark ? "text-indigo-400" : "text-indigo-600"}`} />
                    <span>{localTimeStr || t("events_soon", "Yakında")}</span>
                  </span>
                  <span className={`inline-flex items-center gap-1.5 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                    <Clock className="w-3.5 h-3.5 text-slate-500" />
                    <span>
                      {event.duration_minutes} {t("ev_lobby_minutes_full", "dakika")}
                    </span>
                  </span>
                  {event.is_recurring && (
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-extrabold ${
                        isDark
                          ? "bg-violet-500/20 border-violet-400/45 text-violet-200"
                          : "bg-violet-100 border-violet-300 text-violet-900"
                      }`}
                    >
                      🔁 {t("events_badge_weekly", "Haftalık")}
                    </span>
                  )}
                  <span className={`inline-flex items-center gap-1 font-bold ${isDark ? "text-amber-300" : "text-amber-700"}`}>
                    <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                    <span>
                      {event.host_name || event.host_username || t("events_default_host", "Organizatör")} • ★{" "}
                      {Number(event.host_rating || 0).toFixed(1)}
                    </span>
                  </span>
                </div>

                {!isClosed && lobbyCountdown.countdownText && (
                  <div className="pt-0.5 max-w-md">
                    <SessionCountdownBadge countdown={lobbyCountdown} compact />
                  </div>
                )}
              </div>
            </div>

            {/* 2. KONTENJAN, AKILLI DAVET PAYLAŞIMI & ANA AKSİYON KARTI (KOMPAKT p-4) */}
            <div
              className={`rounded-3xl border p-4 flex flex-col justify-between gap-3.5 flex-1 min-h-0 ${
                isDark
                  ? "bg-slate-900/95 border-slate-800 shadow-xl"
                  : "bg-[#f8fafc] border-slate-300 shadow-sm"
              }`}
            >
              <div className="space-y-3">
                {/* Katılımcı Doluluğu & İlerleme Çubuğu */}
                <div
                  className={`p-3.5 rounded-2xl border space-y-2.5 ${
                    isDark ? "bg-slate-950/80 border-slate-800" : "bg-white border-slate-300"
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className={`font-bold flex items-center gap-1.5 ${isDark ? "text-slate-200" : "text-slate-800"}`}>
                      <Users className={`w-4 h-4 ${isDark ? "text-indigo-400" : "text-indigo-600"}`} />
                      <span>
                        {speakerCount} / {maxSpeakers} {t("events_speakers_label", "Konuşmacı")}
                        {Number(event.listener_count || 0) > 0
                          ? ` • ${event.listener_count} ${t("ev_lobby_listeners_unit", "Dinleyici")}`
                          : ""}
                      </span>
                    </span>
                    {isSpeakerFull ? (
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[11px] font-bold ${
                          isDark
                            ? "bg-cyan-500/15 border-cyan-500/35 text-cyan-300"
                            : "bg-cyan-100 border-cyan-300 text-cyan-800"
                        }`}
                      >
                        🎧 {t("events_listener_mode_open", "Dinleyici Modu Açık")}
                      </span>
                    ) : (
                      <span className={`font-bold text-[11px] ${isDark ? "text-emerald-300" : "text-emerald-700"}`}>
                        {maxSpeakers - speakerCount} {t("ev_lobby_spots_open", "konuşmacı yeri açık")}
                      </span>
                    )}
                  </div>
                  <div className={`w-full h-2 rounded-full overflow-hidden ${isDark ? "bg-slate-800" : "bg-slate-200"}`}>
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-400 transition-all"
                      style={{ width: `${Math.max(5, fillPercent)}%` }}
                    />
                  </div>

                  {/* Akıllı Davet Paylaşım Alanı */}
                  <div
                    className={`pt-2.5 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                      isDark ? "border-slate-800/80" : "border-slate-200"
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`text-[11px] font-black ${isDark ? "text-indigo-300" : "text-indigo-700"}`}>
                          🔗 {t("ev_room_invite_share_title", "Akıllı Davet Paylaşımı")}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            isDark
                              ? "bg-cyan-500/10 border-cyan-500/35 text-cyan-300"
                              : "bg-cyan-50 border-cyan-300 text-cyan-800"
                          }`}
                        >
                          🎧 {t("events_listener_mode_open", "Dinleyici Modu Açık")}
                        </span>
                      </div>
                      <p className={`text-[11px] leading-snug ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                        {t(
                          "ev_room_invite_capacity_note",
                          "İlk {max} kişi kameralı konuşmacı olarak katılır; sonraki davetlileriniz otomatik olarak Dinleyici modunda yayını ve tahtayı izleyebilir.",
                          { max: maxSpeakers }
                        )}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyInviteLink()}
                      className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 transition cursor-pointer ${
                        copiedInvite
                          ? isDark
                            ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300"
                            : "bg-emerald-100 border-emerald-400 text-emerald-800"
                          : isDark
                          ? "bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-100"
                          : "bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-900"
                      }`}
                    >
                      {copiedInvite ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>
                        {copiedInvite
                          ? t("ev_lobby_copied_short", "Kopyalandı!")
                          : `📋 ${t("ev_create_copy_link", "Davet Linkini Kopyala")}`}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Hata Mesajı */}
                {joinError && (
                  <div
                    className={`p-3 rounded-2xl border text-xs font-semibold flex items-center gap-2 ${
                      isDark
                        ? "bg-rose-500/15 border-rose-500/40 text-rose-200"
                        : "bg-rose-50 border-rose-300 text-rose-800"
                    }`}
                  >
                    <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
                    <span>{joinError}</span>
                  </div>
                )}

                {/* ÖĞRENCİ BULMA HUNİSİ KARTI (VARSA KOMPAKT ŞERİT) */}
                {event.linked_class_slug && (
                  <Link
                    href={`/join/${encodeURIComponent(event.linked_class_slug)}`}
                    className={`group px-3.5 py-2.5 rounded-2xl border flex items-center justify-between gap-3 transition ${
                      isDark
                        ? "bg-gradient-to-r from-indigo-950/75 via-slate-900 to-violet-950/60 border-indigo-500/40 hover:border-indigo-400"
                        : "bg-indigo-50 border-indigo-300 hover:border-indigo-500"
                    }`}
                  >
                    <div className="min-w-0">
                      <span className={`text-xs font-black flex items-center gap-1.5 truncate ${isDark ? "text-indigo-300" : "text-indigo-800"}`}>
                        <School className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">
                          🏫 {t("ev_room_teacher_private_class", "Eğitmenin Özel Sınıfı")}:{" "}
                          {event.linked_class_title || t("ev_room_private_class", "Özel Sınıf")}
                        </span>
                      </span>
                      <p className={`text-[11px] truncate ${isDark ? "text-slate-300" : "text-slate-700"}`}>
                        {t("ev_lobby_funnel_desc", "Düzenli derslere katılmak için eğitmeninin özel sınıfını tek tıkla incele.")}
                      </p>
                    </div>
                    <ArrowUpRight className={`w-4 h-4 shrink-0 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform ${isDark ? "text-indigo-300" : "text-indigo-700"}`} />
                  </Link>
                )}
              </div>

              {/* KATILIM BUTONU (Ücretli Kulüplerde Cüzdan 1-Tık Ödeme Kapısı Dahil) */}
              <div className="space-y-2 shrink-0">
                {!isClosed && requiresWalletTicket && (
                  <div
                    className={`px-3.5 py-2.5 rounded-2xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
                      isDark
                        ? "bg-slate-950/85 border-emerald-500/35 text-slate-200"
                        : "bg-emerald-50 border-emerald-300 text-slate-900"
                    }`}
                  >
                    <span className="font-bold">
                      💳 {t("wallet_balance_short", "Cüzdan Bakiyen:")}{" "}
                      <span className="font-mono font-black text-emerald-500">
                        {walletLoaded ? formatWalletAmount(walletBalance, walletCurrency) : "..."}
                      </span>
                    </span>
                    {walletLoaded && !hasEnoughWalletForEvent && (
                      <span className="font-bold text-amber-500 font-mono">
                        {t("wallet_missing_lbl", "Eksik tutar:")}{" "}
                        {formatWalletAmount(missingWalletForEvent, eventCurrency)}
                      </span>
                    )}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  {isClosed ? (
                    <div
                      className={`flex-1 py-3 px-5 rounded-2xl border text-sm font-bold text-center ${
                        isDark
                          ? "bg-slate-800 border-slate-700 text-slate-300"
                          : "bg-slate-200 border-slate-300 text-slate-700"
                      }`}
                    >
                      {event.visibility_status === "completed"
                        ? t("ev_lobby_completed_msg", "Bu kulüp oturumu tamamlandı.")
                        : event.visibility_status === "cancelled" || event.visibility_status === "no_show"
                        ? t("ev_lobby_cancelled_msg", "Bu kulüp etkinliği iptal edildi veya gerçekleştirilemedi.")
                        : t("ev_lobby_expired_msg", "Bu kulüp etkinliğinin süresi doldu.")}
                    </div>
                  ) : requiresWalletTicket ? (
                    hasEnoughWalletForEvent ? (
                      <button
                        type="button"
                        disabled={walletBooking}
                        onClick={() => void handleBookEventWithWallet()}
                        className="flex-1 py-3 px-5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-sm flex items-center justify-center gap-2 shadow-xl shadow-emerald-500/25 transition active:scale-[0.99] disabled:opacity-60 cursor-pointer"
                      >
                        {walletBooking ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>{t("wallet_btn_loading", "Yükleniyor...")}</span>
                          </>
                        ) : (
                          <span>
                            💳 {t("wallet_one_click_join", "Cüzdan Bakiyemle Tek Tıkla Katıl")} (
                            {formatWalletAmount(eventPrice, eventCurrency)})
                          </span>
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (!user && isGuest) {
                            openRegistrationGate(
                              t("cls_reg_gate", "Sınıfa veya kulübe katılmak için ücretsiz hesabını oluştur.")
                            );
                            return;
                          }
                          setIsWalletModalOpen(true);
                        }}
                        className="flex-1 py-3 px-5 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white font-black text-sm flex items-center justify-center gap-2 shadow-xl shadow-indigo-600/30 transition active:scale-[0.99] cursor-pointer"
                      >
                        <span>+ {t("wallet_topup_and_join", "Cüzdana Bakiye Yükle ve Katıl")}</span>
                      </button>
                    )
                  ) : lobbyCountdown.isLocked ? (
                    <button
                      type="button"
                      disabled
                      className={`flex-1 py-3 px-5 rounded-2xl border font-bold text-sm flex items-center justify-center gap-2 cursor-not-allowed opacity-90 ${
                        isAlreadyRegisteredParticipant
                          ? isDark
                            ? "bg-emerald-500/15 border-emerald-500/45 text-emerald-200"
                            : "bg-emerald-100 border-emerald-400 text-emerald-900"
                          : isDark
                          ? "bg-slate-800/80 border-slate-700 text-slate-400"
                          : "bg-slate-200 border-slate-300 text-slate-500"
                      }`}
                    >
                      {isAlreadyRegisteredParticipant ? (
                        <Check className="w-4 h-4 shrink-0" />
                      ) : (
                        <Lock className="w-4 h-4 shrink-0" />
                      )}
                      <span>
                        {isAlreadyRegisteredParticipant
                          ? `${t("event_registered_wait_btn", "Kayıtlısın • Başlamasını Bekle")} • ${lobbyCountdown.lockLabel}`
                          : lobbyCountdown.lockLabel}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={joining}
                      onClick={() => void handleJoinClub()}
                      className={`flex-1 py-3 px-5 rounded-2xl text-white font-black text-sm flex items-center justify-center gap-2 shadow-xl transition active:scale-[0.99] disabled:opacity-60 cursor-pointer ${
                        isAlreadyRegisteredParticipant
                          ? "bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 shadow-emerald-600/30"
                          : "bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 shadow-indigo-600/30"
                      }`}
                    >
                      {joining ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>{t("ev_lobby_connecting", "Canlı Odaya Bağlanılıyor...")}</span>
                        </>
                      ) : isHost ? (
                        <span>
                          🚀{" "}
                          {isTrulyLive
                            ? t("event_return_room_btn", "Odaya Dön")
                            : t("event_start_btn", "Etkinliği Başlat")}
                        </span>
                      ) : isAlreadyRegisteredParticipant ? (
                        <span>
                          🚀 {t("event_rejoin_room_btn", "Kulübe Dön")}
                        </span>
                      ) : isSpeakerFull ? (
                        <>
                          <Headphones className="w-4 h-4" />
                          <span>🎧 {t("ev_lobby_join_listener", "Dinleyici Olarak Katıl")}</span>
                        </>
                      ) : (
                        <>
                          <Mic className="w-4 h-4" />
                          <span>🎙️ {t("event_join_btn", "Kulübe Katıl")}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* SAĞ SÜTUN (5/12): OTURUM TARTIŞMA SORULARI KARTI */}
          <div className="lg:col-span-5 flex flex-col min-h-0">
            <div
              className={`h-full rounded-3xl border p-4 flex flex-col gap-3 min-h-0 ${
                isDark
                  ? "bg-slate-900/95 border-slate-800 shadow-xl"
                  : "bg-[#f8fafc] border-slate-300 shadow-sm"
              }`}
            >
              <div className="flex items-center justify-between gap-2 shrink-0 pb-2 border-b border-slate-800/50">
                <h2 className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 ${isDark ? "text-indigo-300" : "text-indigo-800"}`}>
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>{t("ev_lobby_prompts_preview", "Oturum Tartışma Soruları")}</span>
                </h2>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-bold border shrink-0 ${
                    isDark
                      ? "bg-slate-800 border-slate-700 text-slate-300"
                      : "bg-white border-slate-300 text-slate-700"
                  }`}
                >
                  {Array.isArray(event.discussion_prompts) ? event.discussion_prompts.length : 0}
                </span>
              </div>

              {(event.description || event.topic) && (
                <div
                  className={`p-3 rounded-2xl border text-xs leading-relaxed shrink-0 ${
                    isDark
                      ? "bg-indigo-950/40 border-indigo-500/30 text-slate-200"
                      : "bg-indigo-50/80 border-indigo-200 text-slate-800"
                  }`}
                >
                  <span className={`font-black uppercase tracking-wider text-[10px] block mb-1 ${isDark ? "text-indigo-300" : "text-indigo-800"}`}>
                    🎯 {t("ev_stage_goal_title", "Etkinliğin Amacı")}
                  </span>
                  <p>{(event.description || event.topic || "").trim()}</p>
                </div>
              )}

              {Array.isArray(event.discussion_prompts) && event.discussion_prompts.length > 0 ? (
                <ul className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-0.5">
                  {event.discussion_prompts.map((q, i) => (
                    <li
                      key={i}
                      className={`py-2 px-3 rounded-xl border text-sm flex items-start gap-2 ${
                        isDark
                          ? "bg-slate-950/75 border-slate-800/90 text-slate-200"
                          : "bg-white border-slate-300 text-slate-800"
                      }`}
                    >
                      <span className={`font-mono font-black text-xs pt-0.5 shrink-0 ${isDark ? "text-indigo-400" : "text-indigo-600"}`}>
                        {String(i + 1).padStart(2, "0")}.
                      </span>
                      <span className="leading-snug">{q}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div
                  className={`flex-1 min-h-0 rounded-2xl border border-dashed p-5 flex flex-col items-center justify-center text-center gap-2 ${
                    isDark
                      ? "border-slate-800 bg-slate-950/40 text-slate-400"
                      : "border-slate-300 bg-white/70 text-slate-600"
                  }`}
                >
                  <Sparkles className={`w-6 h-6 ${isDark ? "text-indigo-400/70" : "text-indigo-500"}`} />
                  <p className="text-xs leading-relaxed max-w-xs">
                    {t(
                      "ev_stage_goal_fallback",
                      "{title} — {lang} ({level}) seviyesinde etkileşimli dil pratiği ve canlı tartışma oturumu.",
                      {
                        title: event.title,
                        lang: event.target_lang,
                        level: event.cefr_level,
                      }
                    )}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Oturum Sonu Karnesi, 5 Yıldızlı Puanlama & SM-2 Kelime Aktarım Modalı */}
      <EventCompletionModal
        isOpen={showCompletionModal}
        onClose={() => setShowCompletionModal(false)}
        event={event}
        userId={currentUserId}
        isHost={lkIsHost || isHost}
        extraWords={sessionClickedWords}
      />

      <WalletTopUpModal
        isOpen={isWalletModalOpen}
        onClose={() => setIsWalletModalOpen(false)}
        suggestedAmount={missingWalletForEvent > 0 ? missingWalletForEvent : eventPrice}
        currency={eventCurrency}
        onTopUpSuccess={(updated) => {
          setWalletBalance(Number(updated.available_balance || 0));
          setWalletCurrency(String(updated.currency || eventCurrency));
          setWalletLoaded(true);
          if (Number(updated.available_balance || 0) >= eventPrice) {
            setIsWalletModalOpen(false);
          }
        }}
      />
    </div>
  );
}
