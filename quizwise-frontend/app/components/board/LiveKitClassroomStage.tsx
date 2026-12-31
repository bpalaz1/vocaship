"use client";

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";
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
import { ConnectionState, RoomEvent, Track, type RoomOptions } from "livekit-client";
import {
  ChevronDown,
  ChevronUp,
  Monitor,
  MonitorUp,
  Users,
  Mic,
  MicOff,
  Video,
  VideoOff,
  Pin,
  PinOff,
  LayoutGrid,
  UserCheck,
  Maximize2,
  Minimize2,
  Hand,
  X,
  PenTool,
  Lock,
  Image as ImageIcon,
  MessageSquare,
  Send,
  Square,
  Columns2,
  Grid3X3,
  List,
} from "lucide-react";
import { API_BASE } from "../../config";
import { getAuthToken } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import {
  useVirtualBackground,
  type UseVirtualBackgroundResult,
} from "./useVirtualBackground";
import { VirtualBackgroundModal } from "./VirtualBackgroundModal";
import {
  VideoDockSwitcher,
  type VideoDockPosition,
} from "./useVideoDockPosition";

export interface RaisedHandEntry {
  identity: string;
  name: string;
  raisedAt: number;
}

export interface LiveKitBoardContextValue {
  isConnected: boolean;
  connectionState: ConnectionState;
  roomName: string;
  localIdentity: string;
  localName: string;
  isMicEnabled: boolean;
  isCameraEnabled: boolean;
  isScreenShareEnabled: boolean;
  participantsCount: number;
  hasRemoteTeacher: boolean;
  mediaError: string | null;
  connectionError: string | null;
  reconnectLiveKit: () => void;
  disconnectRoom: () => Promise<void>;
  toggleMicrophone: () => Promise<void>;
  enableMicrophone: () => Promise<void>;
  toggleCamera: () => Promise<void>;
  toggleScreenShare: () => Promise<void>;
  publishBoardData: (payload: Record<string, any>, options?: { reliable?: boolean }) => Promise<void>;
  subscribeBoardData: (listener: (payload: any, senderIdentity?: string) => void) => () => void;
  subscribeParticipantDisconnected: (listener: (identity: string) => void) => () => void;
  virtualBg: UseVirtualBackgroundResult;
  isVirtualBgOpen: boolean;
  setIsVirtualBgOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

const DEFAULT_VIRTUAL_BG: UseVirtualBackgroundResult = {
  mode: "none",
  presetId: "library",
  customImageUrl: null,
  customImageName: null,
  blendStrength: 65,
  isLoadingModel: false,
  isSupported: true,
  isActive: false,
  error: null,
  setMode: () => {},
  selectPreset: () => {},
  setBlendStrength: () => {},
  applySettings: () => {},
  uploadCustomBackground: async () => ({ ok: false }),
  removeCustomBackground: async () => {},
  clearBackground: () => {},
  cycleBackground: () => {},
  clearError: () => {},
};

const LiveKitBoardContext = createContext<LiveKitBoardContextValue>({
  isConnected: false,
  connectionState: ConnectionState.Disconnected,
  roomName: "",
  localIdentity: "",
  localName: "",
  isMicEnabled: false,
  isCameraEnabled: false,
  isScreenShareEnabled: false,
  participantsCount: 1,
  hasRemoteTeacher: false,
  mediaError: null,
  connectionError: null,
  reconnectLiveKit: () => {},
  disconnectRoom: async () => {},
  toggleMicrophone: async () => {},
  enableMicrophone: async () => {},
  toggleCamera: async () => {},
  toggleScreenShare: async () => {},
  publishBoardData: async () => {},
  subscribeBoardData: () => () => {},
  subscribeParticipantDisconnected: () => () => {},
  virtualBg: DEFAULT_VIRTUAL_BG,
  isVirtualBgOpen: false,
  setIsVirtualBgOpen: () => {},
});

export function useLiveKitBoard() {
  return useContext(LiveKitBoardContext);
}

const LIVEKIT_ROOM_OPTIONS: RoomOptions = {
  adaptiveStream: true,
  dynacast: true,
  publishDefaults: {
    simulcast: true,
    videoEncoding: {
      maxBitrate: 450_000,
      maxFramerate: 20,
    },
  },
};

function isTeacherIdentity(p: { identity?: string; name?: string; isLocal?: boolean }, localRole: "teacher" | "student") {
  const idStr = String(p?.identity || "").toLowerCase();
  const nameStr = String(p?.name || "").toLowerCase();
  return (
    idStr.startsWith("teacher") ||
    nameStr.includes("eğitmen") ||
    nameStr.includes("öğretmen") ||
    (localRole === "teacher" && Boolean(p?.isLocal))
  );
}

function LiveKitBoardBridge({
  role,
  roomName,
  fallbackIdentity,
  fallbackName,
  tokenError,
  roomError,
  hasTokenAndServer,
  onClearRoomError,
  onSetRoomError,
  onReconnect,
  children,
}: {
  role: "teacher" | "student";
  roomName: string;
  fallbackIdentity: string;
  fallbackName: string;
  tokenError?: string | null;
  roomError?: string | null;
  hasTokenAndServer?: boolean;
  onClearRoomError?: () => void;
  onSetRoomError?: (msg: string) => void;
  onReconnect?: () => void;
  children: React.ReactNode;
}) {
  const { t } = useLanguage();
  const room = useRoomContext();
  const { localParticipant } = useLocalParticipant();
  const participants = useParticipants();
  const [isMicEnabled, setIsMicEnabled] = useState(false);
  const [isCameraEnabled, setIsCameraEnabled] = useState(false);
  const [isScreenShareEnabled, setIsScreenShareEnabled] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>(
    ConnectionState.Disconnected
  );
  const [isConnected, setIsConnected] = useState(false);
  const [screenExpanded, setScreenExpanded] = useState(true);
  const [isVirtualBgOpen, setIsVirtualBgOpen] = useState(false);
  const isTogglingMicRef = useRef(false);
  const isTogglingCamRef = useRef(false);

  const virtualBg = useVirtualBackground({
    room,
    localParticipant,
    isCameraEnabled,
  });

  const dataListenersRef = useRef<Set<(payload: any, senderIdentity?: string) => void>>(new Set());
  const disconnectListenersRef = useRef<Set<(identity: string) => void>>(new Set());

  // LiveKit Room bağlantı ve DataChannel dinleyicisi
  useEffect(() => {
    if (!room) return;

    const syncConnState = (state: ConnectionState) => {
      setConnectionState(state);
      setIsConnected(state === ConnectionState.Connected);
    };
    const handleConnected = () => {
      syncConnState(ConnectionState.Connected);
      setMediaError(null);
      onClearRoomError?.();
    };
    const handleDisconnected = () => {
      syncConnState(ConnectionState.Disconnected);
      setIsMicEnabled(false);
      setIsCameraEnabled(false);
      setIsScreenShareEnabled(false);
    };
    const handleConnectionStateChanged = (nextState: ConnectionState) => {
      syncConnState(nextState);
    };
    const handleTrackChange = () => {
      if (!room.localParticipant) return;
      setIsMicEnabled(Boolean(room.localParticipant.isMicrophoneEnabled));
      setIsCameraEnabled(Boolean(room.localParticipant.isCameraEnabled));
      setIsScreenShareEnabled(Boolean(room.localParticipant.isScreenShareEnabled));
    };
    const handleDataReceived = (payload: Uint8Array, participant?: { identity?: string }) => {
      try {
        const text = new TextDecoder().decode(payload);
        const parsed = JSON.parse(text);
        const senderId = participant?.identity;
        dataListenersRef.current.forEach((cb) => {
          try {
            cb(parsed, senderId);
          } catch {}
        });
      } catch {}
    };
    const handleParticipantDisconnected = (participant: { identity?: string }) => {
      const id = participant?.identity;
      if (!id) return;
      disconnectListenersRef.current.forEach((cb) => {
        try {
          cb(id);
        } catch {}
      });
    };

    syncConnState(room.state);
    handleTrackChange();

    room.on(RoomEvent.Connected, handleConnected);
    room.on(RoomEvent.Disconnected, handleDisconnected);
    room.on(RoomEvent.ConnectionStateChanged, handleConnectionStateChanged);
    room.on(RoomEvent.LocalTrackPublished, handleTrackChange);
    room.on(RoomEvent.LocalTrackUnpublished, handleTrackChange);
    room.on(RoomEvent.TrackMuted, handleTrackChange);
    room.on(RoomEvent.TrackUnmuted, handleTrackChange);
    room.on(RoomEvent.DataReceived, handleDataReceived);
    room.on(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected);

    return () => {
      room.off(RoomEvent.Connected, handleConnected);
      room.off(RoomEvent.Disconnected, handleDisconnected);
      room.off(RoomEvent.ConnectionStateChanged, handleConnectionStateChanged);
      room.off(RoomEvent.LocalTrackPublished, handleTrackChange);
      room.off(RoomEvent.LocalTrackUnpublished, handleTrackChange);
      room.off(RoomEvent.TrackMuted, handleTrackChange);
      room.off(RoomEvent.TrackUnmuted, handleTrackChange);
      room.off(RoomEvent.DataReceived, handleDataReceived);
      room.off(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected);
    };
  }, [room]);

  // Token alındıktan sonra WebSocket 8 saniyede bağlanmazsa gerçek timeout uyarısını göster
  useEffect(() => {
    if (!hasTokenAndServer || isConnected) return;
    const wsTimer = setTimeout(() => {
      if (room?.state !== ConnectionState.Connected) {
        onSetRoomError?.(t("brd_lk_ws_timeout", "LiveKit WebSocket bağlantısı zaman aşımına uğradı (8s)."));
      }
    }, 8000);
    return () => clearTimeout(wsTimer);
  }, [hasTokenAndServer, isConnected, room, onSetRoomError, t]);

  const activeConnectionError = !isConnected ? tokenError || roomError || null : null;

  const toggleMicrophone = useCallback(async () => {
    if (isTogglingMicRef.current) return;
    setMediaError(null);
    const lp = localParticipant || room?.localParticipant;
    if (!room || room.state !== ConnectionState.Connected || !lp) {
      setMediaError(tokenError || t("brd_lk_connecting_audio", "Canlı ses odasına bağlanılıyor, lütfen birkaç saniye bekleyip tekrar dokunun."));
      return;
    }
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setMediaError(t("brd_lk_mic_https", "Mikrofon erişimi için güvenli HTTPS bağlantısı gereklidir."));
      return;
    }

    isTogglingMicRef.current = true;
    const next = !lp.isMicrophoneEnabled;
    try {
      await room.startAudio().catch(() => {});
      await lp.setMicrophoneEnabled(next);
      setIsMicEnabled(Boolean(lp.isMicrophoneEnabled));
    } catch (err: any) {
      console.warn("[LiveKit] Mikrofon hatası:", err);
      const errName = String(err?.name || "");
      setMediaError(
        errName === "NotAllowedError" || errName === "PermissionDeniedError"
          ? t("brd_lk_mic_denied", "Mikrofon izni reddedildi. Tarayıcı ayarlarından mikrofon izni verin.")
          : err?.message || t("brd_lk_mic_failed", "Mikrofon izni alınamadı.")
      );
    } finally {
      isTogglingMicRef.current = false;
    }
  }, [room, localParticipant, tokenError, t]);

  const enableMicrophone = useCallback(async () => {
    const lp = localParticipant || room?.localParticipant;
    if (!room || room.state !== ConnectionState.Connected || !lp) return;
    setMediaError(null);
    try {
      await room.startAudio().catch(() => {});
      if (!lp.isMicrophoneEnabled) {
        await lp.setMicrophoneEnabled(true);
      }
      setIsMicEnabled(Boolean(lp.isMicrophoneEnabled));
    } catch (err: any) {
      console.warn("[LiveKit] Mikrofon açma hatası:", err);
      setMediaError(err?.message || t("brd_lk_mic_failed", "Mikrofon izni alınamadı."));
    }
  }, [room, localParticipant, t]);

  const toggleCamera = useCallback(async () => {
    if (isTogglingCamRef.current) return;
    setMediaError(null);
    const lp = localParticipant || room?.localParticipant;
    if (!room || room.state !== ConnectionState.Connected || !lp) {
      setMediaError(tokenError || t("brd_lk_connecting_video", "Canlı video odasına bağlanılıyor, lütfen birkaç saniye bekleyip tekrar dokunun."));
      return;
    }
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setMediaError(t("brd_lk_cam_https", "Kamera erişimi için güvenli HTTPS bağlantısı gereklidir."));
      return;
    }

    isTogglingCamRef.current = true;
    const next = !lp.isCameraEnabled;
    try {
      await room.startAudio().catch(() => {});
      if (next) {
        try {
          await lp.setCameraEnabled(true, { facingMode: "user" });
        } catch (constraintErr: any) {
          console.warn("[LiveKit] Ön kamera kısıtı esnetiliyor:", constraintErr?.name || constraintErr);
          await lp.setCameraEnabled(true);
        }
      } else {
        await lp.setCameraEnabled(false);
      }
      setIsCameraEnabled(Boolean(lp.isCameraEnabled));
    } catch (err: any) {
      console.warn("[LiveKit] Kamera hatası:", err);
      const errName = String(err?.name || "");
      setMediaError(
        errName === "NotAllowedError" || errName === "PermissionDeniedError"
          ? t("brd_lk_cam_denied", "Kamera izni reddedildi. Tarayıcı/iOS ayarlarından kamera izni verin.")
          : err?.message || t("brd_lk_cam_failed", "Kamera izni alınamadı.")
      );
    } finally {
      isTogglingCamRef.current = false;
    }
  }, [room, localParticipant, tokenError, t]);

  const toggleScreenShare = useCallback(async () => {
    if (role !== "teacher" || !localParticipant) return;
    setMediaError(null);
    const next = !localParticipant.isScreenShareEnabled;
    try {
      await localParticipant.setScreenShareEnabled(next);
      setIsScreenShareEnabled(Boolean(localParticipant.isScreenShareEnabled));
    } catch (err: any) {
      console.warn("[LiveKit] Ekran paylaşımı hatası:", err);
      setIsScreenShareEnabled(false);
      setMediaError(err?.message || t("brd_lk_screen_failed", "Ekran paylaşımı başlatılamadı veya iptal edildi."));
    }
  }, [role, localParticipant, t]);

  const publishBoardData = useCallback(
    async (payload: Record<string, any>, options?: { reliable?: boolean }) => {
      if (!room?.localParticipant || room.state !== "connected") return;
      try {
        const bytes = new TextEncoder().encode(JSON.stringify(payload));
        await room.localParticipant.publishData(bytes, {
          reliable: options?.reliable ?? true,
        });
      } catch (err) {
        console.warn("[LiveKit] DataChannel yayın hatası:", err);
      }
    },
    [room]
  );

  const subscribeBoardData = useCallback((listener: (payload: any, senderIdentity?: string) => void) => {
    dataListenersRef.current.add(listener);
    return () => {
      dataListenersRef.current.delete(listener);
    };
  }, []);

  const subscribeParticipantDisconnected = useCallback(
    (listener: (identity: string) => void) => {
      disconnectListenersRef.current.add(listener);
      return () => {
        disconnectListenersRef.current.delete(listener);
      };
    },
    []
  );

  // Ekran Paylaşımı Track'i (Tüm katılımcılar için otomatik tam ekran sahne)
  const screenTracks = useTracks(
    [{ source: Track.Source.ScreenShare, withPlaceholder: false }],
    { onlySubscribed: false }
  );
  const activeScreenTrack = screenTracks.find(isTrackReference);

  useEffect(() => {
    if (activeScreenTrack) {
      setScreenExpanded(true);
    }
  }, [activeScreenTrack]);

  const localIdentity = localParticipant?.identity || fallbackIdentity;
  const localName = localParticipant?.name || fallbackName;
  const hasRemoteTeacher = useMemo(
    () => participants.some((p) => !p.isLocal && isTeacherIdentity(p, role)),
    [participants, role]
  );

  const disconnectRoom = useCallback(async () => {
    try {
      await room?.disconnect();
    } catch {}
  }, [room]);

  const ctxValue = useMemo<LiveKitBoardContextValue>(
    () => ({
      isConnected,
      connectionState,
      roomName,
      localIdentity,
      localName,
      isMicEnabled,
      isCameraEnabled,
      isScreenShareEnabled,
      participantsCount: Math.max(1, participants.length),
      hasRemoteTeacher,
      mediaError: mediaError || (!isConnected ? tokenError || roomError || null : null),
      connectionError: activeConnectionError,
      reconnectLiveKit: () => onReconnect?.(),
      disconnectRoom,
      toggleMicrophone,
      enableMicrophone,
      toggleCamera,
      toggleScreenShare,
      publishBoardData,
      subscribeBoardData,
      subscribeParticipantDisconnected,
      virtualBg,
      isVirtualBgOpen,
      setIsVirtualBgOpen,
    }),
    [
      isConnected,
      connectionState,
      roomName,
      localIdentity,
      localName,
      isMicEnabled,
      isCameraEnabled,
      isScreenShareEnabled,
      participants.length,
      hasRemoteTeacher,
      mediaError,
      tokenError,
      roomError,
      activeConnectionError,
      onReconnect,
      disconnectRoom,
      toggleMicrophone,
      enableMicrophone,
      toggleCamera,
      toggleScreenShare,
      publishBoardData,
      subscribeBoardData,
      subscribeParticipantDisconnected,
      virtualBg,
      isVirtualBgOpen,
    ]
  );

  return (
    <LiveKitBoardContext.Provider value={ctxValue}>
      <RoomAudioRenderer />
      {children}

      <VirtualBackgroundModal
        isOpen={isVirtualBgOpen}
        onClose={() => setIsVirtualBgOpen(false)}
        virtualBg={virtualBg}
        isCameraEnabled={isCameraEnabled}
        onEnableCamera={!isCameraEnabled ? toggleCamera : undefined}
      />

      {/* Canlı Ekran Paylaşımı Sahnesi (Track.Source.ScreenShare) */}
      {activeScreenTrack && screenExpanded && (
        <div className="fixed inset-x-0 top-[156px] lg:top-16 bottom-24 z-30 pointer-events-none flex items-center justify-center px-3 sm:px-6 lg:pr-[340px]">
          <div className="pointer-events-auto relative w-full h-full max-w-6xl rounded-2xl overflow-hidden border border-indigo-500/50 bg-slate-950 shadow-2xl flex items-center justify-center">
            <div className="absolute top-3 left-3 z-10 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-600/90 text-white text-[11px] font-bold shadow">
              <Monitor className="w-3.5 h-3.5" />
              <span>{t("brd_live_screen_share", "Canlı Ekran Paylaşımı")}</span>
            </div>
            <button
              type="button"
              onClick={() => setScreenExpanded(false)}
              className="absolute top-3 right-3 z-10 p-1.5 rounded-lg bg-slate-900/85 hover:bg-slate-800 border border-slate-700 text-slate-200 cursor-pointer"
              title={t("brd_minimize_screen_share", "Ekran paylaşımını küçült")}
            >
              <Minimize2 className="w-4 h-4" />
            </button>
            <VideoTrack
              trackRef={activeScreenTrack}
              className="w-full h-full object-contain bg-black"
            />
          </div>
        </div>
      )}

      {activeScreenTrack && !screenExpanded && (
        <button
          type="button"
          onClick={() => setScreenExpanded(true)}
          className="fixed top-20 left-1/2 -translate-x-1/2 z-40 px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg cursor-pointer"
        >
          <Maximize2 className="w-3.5 h-3.5" />
          <span>{t("brd_show_screen_share", "Ekran Paylaşımını Göster")}</span>
        </button>
      )}
    </LiveKitBoardContext.Provider>
  );
}

export interface TeamsParticipantGalleryProps {
  role: "teacher" | "student";
  raisedHands?: Record<string, RaisedHandEntry>;
  isHandRaised?: boolean;
  onToggleRaiseHand?: () => void;
  onGrantSpeak?: (identity: string) => void;
  onLowerHand?: (targetIdentity: string | "ALL") => void;
  allowAllStudentsDraw?: boolean;
  allowedStudentIdentities?: Record<string, boolean>;
  onToggleStudentDraw?: (identity: string) => void;
  dockPosition?: VideoDockPosition;
  onChangeDockPosition?: (pos: VideoDockPosition) => void;
  onToggleCollapsePanel?: () => void;
}

type ParticipantViewMode = "single" | "grid2" | "grid3" | "compact";
const PARTICIPANT_VIEW_STORAGE_KEY = "vocaship_participant_view_mode";

interface ClassroomChatMessage {
  id: string;
  senderName: string;
  senderIdentity?: string;
  isTeacher: boolean;
  text: string;
  timestamp: number;
}

function playChatPing() {
  try {
    if (typeof window === "undefined") return;
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(784, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1046.5, ctx.currentTime + 0.06);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.12);
    osc.onended = () => {
      try {
        void ctx.close();
      } catch {}
    };
  } catch {
    // Autoplay veya ses kısıtlarını sessizce yoksay
  }
}

export function TeamsParticipantGallery({
  role,
  raisedHands = {},
  isHandRaised = false,
  onToggleRaiseHand,
  onGrantSpeak,
  onLowerHand,
  allowAllStudentsDraw = false,
  allowedStudentIdentities = {},
  onToggleStudentDraw,
  dockPosition = "right",
  onChangeDockPosition,
  onToggleCollapsePanel,
}: TeamsParticipantGalleryProps) {
  const { t } = useLanguage();
  const isHorizontal = dockPosition === "top" || dockPosition === "bottom";
  const [manualViewMode, setManualViewMode] = useState<ParticipantViewMode | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = window.localStorage.getItem(PARTICIPANT_VIEW_STORAGE_KEY);
      if (saved === "single" || saved === "grid2" || saved === "grid3" || saved === "compact") {
        setManualViewMode(saved);
      }
    } catch {}
  }, []);

  const handleSelectParticipantViewMode = useCallback((nextMode: ParticipantViewMode) => {
    setManualViewMode(nextMode);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(PARTICIPANT_VIEW_STORAGE_KEY, nextMode);
      } catch {}
    }
  }, []);
  const [pinnedIdentity, setPinnedIdentity] = useState<string | null>(null);
  const [sidebarTab, setSidebarTab] = useState<"participants" | "chat">("participants");
  const [chatMessages, setChatMessages] = useState<ClassroomChatMessage[]>([]);
  const [chatInput, setChatInput] = useState<string>("");
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [chatToast, setChatToast] = useState<ClassroomChatMessage | null>(null);
  const chatToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const sidebarTabRef = useRef<"participants" | "chat">("participants");
  const collapsedRef = useRef<boolean>(false);
  sidebarTabRef.current = sidebarTab;
  collapsedRef.current = collapsed;
  const {
    localIdentity,
    localName,
    isMicEnabled,
    isCameraEnabled,
    isScreenShareEnabled,
    toggleMicrophone,
    toggleCamera,
    toggleScreenShare,
    publishBoardData,
    subscribeBoardData,
    virtualBg,
    isVirtualBgOpen,
    setIsVirtualBgOpen,
  } = useLiveKitBoard();

  useEffect(() => {
    return () => {
      if (chatToastTimerRef.current) {
        clearTimeout(chatToastTimerRef.current);
      }
    };
  }, []);

  // LiveKit DataChannel: Anlık sınıf içi sohbet dinleyicisi + toast & ses uyarısı ($0 maliyet)
  useEffect(() => {
    return subscribeBoardData((msg: any, senderIdentity?: string) => {
      if (!msg || msg.type !== "CHAT_MESSAGE") return;
      const text = typeof msg.text === "string" ? msg.text.trim() : "";
      if (!text) return;
      const msgId =
        typeof msg.id === "string" && msg.id
          ? msg.id
          : `${msg.timestamp || Date.now()}-${senderIdentity || "peer"}`;
      const resolvedSender =
        typeof msg.senderIdentity === "string" && msg.senderIdentity
          ? msg.senderIdentity
          : typeof msg.senderId === "string" && msg.senderId
          ? msg.senderId
          : senderIdentity;
      const item: ClassroomChatMessage = {
        id: msgId,
        senderName: typeof msg.senderName === "string" && msg.senderName ? msg.senderName : "Guest",
        senderIdentity: resolvedSender,
        isTeacher: Boolean(msg.isTeacher),
        text,
        timestamp: typeof msg.timestamp === "number" ? msg.timestamp : Date.now(),
      };
      setChatMessages((prev) => {
        if (prev.some((m) => m.id === item.id)) return prev;
        return [...prev.slice(-199), item];
      });
      const isFromOther = !(
        localIdentity &&
        (resolvedSender === localIdentity || msg.senderId === localIdentity)
      );
      if (isFromOther) {
        const isChatHidden =
          sidebarTabRef.current !== "chat" || collapsedRef.current || isHorizontal;
        const isTabHidden = typeof document !== "undefined" && document.hidden;
        if (isChatHidden || isTabHidden) {
          playChatPing();
        }
        if (isChatHidden) {
          setUnreadCount((c) => c + 1);
          setChatToast(item);
          if (chatToastTimerRef.current) {
            clearTimeout(chatToastTimerRef.current);
          }
          chatToastTimerRef.current = setTimeout(() => {
            setChatToast(null);
            chatToastTimerRef.current = null;
          }, 4000);
        }
      }
    });
  }, [subscribeBoardData, localIdentity, isHorizontal]);

  // Sohbet sekmesindeyken yeni mesaj geldiğinde otomatik en alta kaydır
  useEffect(() => {
    if (sidebarTab === "chat" && !collapsed) {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [chatMessages.length, sidebarTab, collapsed]);

  const handleSelectChatTab = () => {
    setSidebarTab("chat");
    setUnreadCount(0);
    setChatToast(null);
    if (chatToastTimerRef.current) {
      clearTimeout(chatToastTimerRef.current);
      chatToastTimerRef.current = null;
    }
    if (collapsed) setCollapsed(false);
  };

  const handleSendChat = () => {
    const trimmed = chatInput.trim();
    if (!trimmed) return;
    const item: ClassroomChatMessage = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      senderName:
        localName ||
        (role === "teacher" ? t("board_chat_teacher_badge", "Eğitmen") : t("brd_self_badge", "SEN")),
      senderIdentity: localIdentity || undefined,
      isTeacher: role === "teacher",
      text: trimmed,
      timestamp: Date.now(),
    };
    setChatMessages((prev) => [...prev.slice(-199), item]);
    setChatInput("");
    void publishBoardData(
      {
        type: "CHAT_MESSAGE",
        id: item.id,
        senderName: item.senderName,
        senderIdentity: item.senderIdentity,
        isTeacher: item.isTeacher,
        text: item.text,
        timestamp: item.timestamp,
      },
      { reliable: true }
    );
  };

  const participants = useParticipants();
  const cameraTracks = useTracks(
    [{ source: Track.Source.Camera, withPlaceholder: true }],
    { onlySubscribed: false }
  );

  const raisedCount = Object.keys(raisedHands).length;

  // Akıllı Teams Sıralaması:
  // 1) Eğitmen (en üstte)
  // 2) El kaldıran öğrenciler (raisedAt değerine göre ilk kaldıran en üstte)
  // 3) Aktif konuşanlar (isSpeaking)
  // 4) Diğer katılımcılar (kamerası açık olanlar önce)
  const sortedTracks = useMemo(() => {
    const rankOf = (tr: (typeof cameraTracks)[number]) => {
      const p = tr.participant;
      const isTeacher = isTeacherIdentity(p, role);
      const hand = raisedHands[p.identity];
      const isSpeaking = Boolean(p.isSpeaking);
      const hasCam = isTrackReference(tr) && !tr.publication.isMuted;

      if (isTeacher) return { tier: 0, ts: 0 };
      if (hand) return { tier: 1, ts: hand.raisedAt || 0 };
      if (isSpeaking) return { tier: 2, ts: 0 };
      if (hasCam) return { tier: 3, ts: 0 };
      return { tier: 4, ts: 0 };
    };

    return [...cameraTracks].sort((a, b) => {
      const ra = rankOf(a);
      const rb = rankOf(b);
      if (ra.tier !== rb.tier) return ra.tier - rb.tier;
      return ra.ts - rb.ts;
    });
  }, [cameraTracks, role, raisedHands]);

  const pinnedTrack = useMemo(
    () =>
      pinnedIdentity
        ? sortedTracks.find((tr) => tr.participant.identity === pinnedIdentity) || null
        : null,
    [sortedTracks, pinnedIdentity]
  );

  const visibleGridTracks = useMemo(() => {
    return pinnedTrack
      ? sortedTracks.filter((tr) => tr.participant.identity !== pinnedTrack.participant.identity)
      : sortedTracks;
  }, [sortedTracks, pinnedTrack]);

  const totalCount = Math.max(1, participants.length || sortedTracks.length);
  const participantViewMode: ParticipantViewMode =
    manualViewMode ?? (totalCount >= 3 ? "grid2" : "single");
  const isGrid2 = !isHorizontal && participantViewMode === "grid2";
  const isGrid3 = !isHorizontal && participantViewMode === "grid3";
  const isCompactList = !isHorizontal && participantViewMode === "compact";

  const renderTile = (
    trackRef: (typeof cameraTracks)[number],
    isLarge: boolean
  ) => {
    const p = trackRef.participant;
    const isTeacher = isTeacherIdentity(p, role);
    const isSpeaking = Boolean(p.isSpeaking);
    const hasVideo = isTrackReference(trackRef) && !trackRef.publication.isMuted;
    const displayName = p.name || p.identity || t("stage_participant_default", "Katılımcı");
    const isMutedAudio = !p.isMicrophoneEnabled;
    const isPinned = pinnedIdentity === p.identity;
    const handEntry = !isTeacher ? raisedHands[p.identity] : undefined;
    const isRaised = Boolean(handEntry);
    const hasDrawAccess =
      !isTeacher && Boolean(allowAllStudentsDraw || allowedStudentIdentities[p.identity]);
    const hasIndividualDraw = !isTeacher && Boolean(allowedStudentIdentities[p.identity]);

    // Kompakt tek satırlı liste görünümü (her katılımcı h-10)
    if (isCompactList && !isLarge) {
      return (
        <div
          key={`${p.identity}-${trackRef.source}`}
          className={`group h-10 px-2 rounded-lg bg-slate-950 border flex items-center justify-between gap-2 transition-all ${
            isRaised
              ? "ring-2 ring-amber-400 border-amber-400/80"
              : isSpeaking
              ? "ring-2 ring-emerald-400 border-emerald-400/70"
              : isTeacher
              ? "border-indigo-500/60"
              : "border-slate-800"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <div className="w-7 h-7 rounded-full bg-indigo-600/25 border border-indigo-500/40 flex items-center justify-center text-indigo-200 text-[10px] font-black shrink-0">
              {displayName.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex items-center gap-1 flex-1">
              <span className="text-[11px] font-semibold text-white truncate">
                {displayName}
              </span>
              {isTeacher && (
                <span className="px-1 py-0.5 rounded bg-indigo-600/90 text-[7px] font-black text-white leading-none shrink-0">
                  {t("brd_teacher_badge", "EĞİTMEN")}
                </span>
              )}
              {isRaised && <span className="text-[10px] shrink-0">✋</span>}
              {hasDrawAccess && <span className="text-[10px] shrink-0">✏️</span>}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {role === "teacher" && !isTeacher && onToggleStudentDraw && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleStudentDraw(p.identity);
                }}
                className={`p-1 rounded border transition cursor-pointer ${
                  hasIndividualDraw
                    ? "bg-emerald-500 border-emerald-300 text-slate-950"
                    : "bg-slate-900 border-slate-700 text-slate-300 hover:bg-emerald-600 hover:text-white"
                }`}
                title={
                  hasIndividualDraw
                    ? t("brd_revoke_student_pen", "Bu öğrencinin kalemini geri al")
                    : t("brd_grant_student_pen", "Bu öğrenciye özel kalem izni ver")
                }
              >
                {hasIndividualDraw ? <Lock className="w-2.5 h-2.5" /> : <PenTool className="w-2.5 h-2.5" />}
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                setPinnedIdentity((prev) => (prev === p.identity ? null : p.identity))
              }
              className={`p-1 rounded border border-slate-700 text-white transition cursor-pointer ${
                isPinned
                  ? "bg-indigo-600 opacity-100"
                  : "bg-slate-900 opacity-60 hover:opacity-100 hover:bg-indigo-600"
              }`}
              title={isPinned ? t("brd_unpin", "Sabitlemeyi Kaldır") : t("brd_pin_zoom", "Sabitle / Büyüt")}
            >
              {isPinned ? <PinOff className="w-2.5 h-2.5" /> : <Pin className="w-2.5 h-2.5" />}
            </button>
            {hasVideo ? (
              <Video className="w-3 h-3 text-emerald-400 shrink-0" />
            ) : (
              <VideoOff className="w-3 h-3 text-slate-500 shrink-0" />
            )}
            {isMutedAudio ? (
              <MicOff className="w-3 h-3 text-rose-400 shrink-0" />
            ) : (
              <Mic className={`w-3 h-3 shrink-0 ${isSpeaking ? "text-emerald-400" : "text-slate-300"}`} />
            )}
          </div>
        </div>
      );
    }

    const tileAspectClass = isHorizontal
      ? "h-full aspect-video min-w-[136px] shrink-0"
      : isLarge
      ? "aspect-video w-full"
      : isGrid3
      ? "aspect-square w-full"
      : isGrid2
      ? "aspect-[4/3] w-full"
      : "aspect-video w-full";

    const avatarSizeClass = isLarge
      ? "w-12 h-12 text-base"
      : isGrid3
      ? "w-7 h-7 text-[10px]"
      : isGrid2
      ? "w-8 h-8 text-xs"
      : "w-10 h-10 text-sm";

    return (
      <div
        key={`${p.identity}-${trackRef.source}`}
        className={`group relative rounded-xl overflow-hidden bg-slate-950 border transition-all ${tileAspectClass} ${
          isRaised
            ? "ring-2 ring-amber-400 border-amber-400/80 shadow-lg shadow-amber-500/20"
            : isSpeaking
            ? "ring-2 ring-emerald-400 border-emerald-400/70 shadow-lg shadow-emerald-500/20"
            : isTeacher
            ? "border-indigo-500/60"
            : "border-slate-800"
        }`}
      >
        {hasVideo ? (
          <VideoTrack
            trackRef={trackRef}
            className={`w-full h-full object-cover ${p.isLocal ? "scale-x-[-1]" : ""}`}
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-1 bg-gradient-to-br from-slate-900 to-slate-950 p-1.5">
            <div
              className={`${avatarSizeClass} rounded-full bg-indigo-600/25 border border-indigo-500/40 flex items-center justify-center text-indigo-200 font-black`}
            >
              {displayName.slice(0, 2).toUpperCase()}
            </div>
            <span className="text-[10px] text-slate-400 flex items-center gap-1">
              <VideoOff className={`${isGrid3 ? "w-2.5 h-2.5" : "w-3 h-3"} opacity-60`} />
              {!isGrid2 && !isGrid3 && <span>{t("brd_camera_off", "Kamera Kapalı")}</span>}
            </span>
          </div>
        )}

        {/* Üst Sol: Eğitmen Rozeti, El Kaldırma ve Kalem İzni Rozeti */}
        {isTeacher ? (
          <div
            className={`absolute ${
              isGrid3 ? "top-1 left-1 px-1 py-0.5 text-[7px]" : "top-1.5 left-1.5 px-1.5 py-0.5 text-[9px]"
            } rounded-md bg-indigo-600/90 font-black text-white tracking-wide shadow leading-none`}
          >
            {isGrid3 ? t("brd_teacher_badge", "EĞİTMEN").slice(0, 3) : t("brd_teacher_badge", "EĞİTMEN")}
          </div>
        ) : (
          <div className="absolute top-1.5 left-1.5 flex items-center gap-1 flex-wrap max-w-[70%]">
            {isRaised &&
              (role === "teacher" && !isGrid3 ? (
                <div className="px-1.5 py-0.5 rounded-md bg-amber-400 text-slate-950 text-[9px] font-black tracking-wide shadow-md flex items-center gap-1">
                  <span>✋</span>
                  {!isGrid2 && <span>{t("brd_wants_to_speak", "Söz İstiyor")}</span>}
                </div>
              ) : (
                <div
                  className="px-1 py-0.5 rounded-md bg-amber-400 text-slate-950 text-[9px] font-black shadow-md"
                  title={t("brd_raised_hand", "El Kaldırdı")}
                >
                  ✋
                </div>
              ))}
            {hasDrawAccess && (
              <div
                className="px-1 py-0.5 rounded-md bg-emerald-500/95 text-slate-950 text-[8px] font-black tracking-wide shadow-md flex items-center gap-0.5"
                title={t("brd_draw_access_on", "Tahtada çizme izni açık")}
              >
                <span>✏️</span>
                {!isGrid2 && !isGrid3 && <span>{t("brd_pen_short", "Kalem")}</span>}
              </div>
            )}
          </div>
        )}

        {/* Üst Sağ: Tekil Öğrenci Kalem İzni (Eğitmen) & Sabitle / Büyüt Butonu */}
        <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
          {role === "teacher" && !isTeacher && onToggleStudentDraw && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleStudentDraw(p.identity);
              }}
              className={`p-1 rounded-lg border transition cursor-pointer shadow ${
                hasIndividualDraw
                  ? "opacity-100 bg-emerald-500 hover:bg-rose-600 border-emerald-300 text-slate-950 hover:text-white"
                  : allowAllStudentsDraw
                  ? "opacity-90 group-hover:opacity-100 bg-emerald-600/80 hover:bg-indigo-600 border-emerald-400/70 text-white"
                  : "opacity-0 group-hover:opacity-100 bg-slate-900/85 hover:bg-emerald-600 border-slate-700 text-white"
              }`}
              title={
                hasIndividualDraw
                  ? t("brd_revoke_student_pen", "Bu öğrencinin kalemini geri al")
                  : allowAllStudentsDraw
                  ? t("brd_only_student_pen", "Sadece bu öğrenciye kalem bırak")
                  : t("brd_grant_student_pen", "Bu öğrenciye özel kalem izni ver")
              }
            >
              {hasIndividualDraw ? <Lock className="w-3 h-3" /> : <PenTool className="w-3 h-3" />}
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              setPinnedIdentity((prev) => (prev === p.identity ? null : p.identity))
            }
            className={`p-1 rounded-lg bg-slate-900/85 hover:bg-indigo-600 border border-slate-700 text-white transition cursor-pointer ${
              isPinned ? "opacity-100 bg-indigo-600/90" : "opacity-0 group-hover:opacity-100"
            }`}
            title={isPinned ? t("brd_unpin", "Sabitlemeyi Kaldır") : t("brd_pin_zoom", "Sabitle / Büyüt")}
          >
            {isPinned ? <PinOff className="w-3 h-3" /> : <Pin className="w-3 h-3" />}
          </button>
        </div>

        {/* Eğitmen Hızlı Aksiyonları: Söz Ver & Eli İndir */}
        {role === "teacher" && isRaised && (
          <div className="absolute inset-x-1.5 bottom-6 z-10 flex items-center gap-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onGrantSpeak?.(p.identity);
              }}
              className="flex-1 py-1 px-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[10px] font-black shadow-md transition cursor-pointer flex items-center justify-center gap-1 active:scale-95"
              title={t("stage_grant_speak_title", "Öğrenciye Söz Ver")}
            >
              <Mic className="w-3 h-3 shrink-0" />
              <span className="truncate">{t("stage_grant_speak_short", "Söz Ver")}</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onLowerHand?.(p.identity);
              }}
              className="p-1 rounded-lg bg-slate-900/90 hover:bg-rose-600 border border-slate-700 text-slate-200 hover:text-white transition cursor-pointer shadow-md active:scale-95"
              title={t("stage_lower_hand", "Eli İndir")}
              aria-label={t("stage_lower_hand", "Eli İndir")}
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* Alt İsim & Mikrofon Durumu */}
        <div
          className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent flex items-center justify-between gap-1 font-semibold text-white ${
            isGrid3 ? "px-1 py-0.5 text-[9px]" : isGrid2 ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-1 text-[10px]"
          }`}
        >
          <span className="truncate">{displayName}</span>
          {isMutedAudio ? (
            <MicOff className={`${isGrid3 ? "w-2.5 h-2.5" : "w-3 h-3"} text-rose-400 shrink-0`} />
          ) : (
            <Mic
              className={`${isGrid3 ? "w-2.5 h-2.5" : "w-3 h-3"} shrink-0 ${
                isSpeaking ? "text-emerald-400" : "text-slate-300"
              }`}
            />
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      className={`flex-1 min-h-0 min-w-0 flex rounded-2xl bg-slate-950/75 border border-slate-800/80 overflow-hidden ${
        isHorizontal ? "flex-row items-stretch h-full" : "flex-col"
      }`}
    >
      {/* Tıklanabilir Gelen Mesaj Toast Kartı (Sağ Üst — 4 sn, üst üste yığmaz) */}
      {chatToast && (
        <div
          role="button"
          tabIndex={0}
          onClick={handleSelectChatTab}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              handleSelectChatTab();
            }
          }}
          className="fixed top-20 right-4 z-[60] w-72 max-w-[calc(100vw-2rem)] p-3 rounded-2xl bg-slate-900/95 border border-indigo-400/60 ring-2 ring-indigo-500/20 shadow-2xl backdrop-blur-md cursor-pointer hover:bg-slate-800/95 transition animate-in fade-in slide-in-from-top-2 duration-200 text-left"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <MessageSquare className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span className="text-[11px] font-black text-indigo-200 truncate">
                {t("board_chat_new_message", "Yeni mesaj")} • {chatToast.senderName}
              </span>
              {chatToast.isTeacher && (
                <span className="px-1 py-0.5 rounded bg-indigo-500/30 border border-indigo-400/50 text-indigo-100 text-[8px] font-black uppercase leading-none shrink-0">
                  {t("board_chat_teacher_badge", "Eğitmen")}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setChatToast(null);
                if (chatToastTimerRef.current) {
                  clearTimeout(chatToastTimerRef.current);
                  chatToastTimerRef.current = null;
                }
              }}
              className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-700/70 transition cursor-pointer shrink-0"
              aria-label={t("close", "Kapat")}
            >
              <X className="w-3 h-3" />
            </button>
          </div>
          <p className="mt-1 text-xs text-slate-200 truncate">
            {chatToast.text.slice(0, 60)}
          </p>
        </div>
      )}
      {/* Başlık Barı + 4 Yönlü Yerleşim Seçici (Sohbet sekmesinde üst kontroller gizlenerek mesaj alanı maksimize edilir) */}
      <div
        className={`shrink-0 bg-slate-900/90 flex flex-col justify-center ${
          isHorizontal
            ? "px-2.5 py-1.5 gap-1.5 border-r border-slate-800/80 w-44 sm:w-48"
            : sidebarTab === "chat"
            ? "px-2 py-1.5 gap-1 border-b border-slate-800/80"
            : "px-2.5 py-2 gap-1.5 border-b border-slate-800/80"
        }`}
      >
        {(isHorizontal || sidebarTab === "participants") && (
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <Users className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span className="text-[11px] font-bold text-slate-100 truncate">
                {t("brd_participants", "Katılımcılar")} ({totalCount})
              </span>
              {raisedCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/60 text-amber-300 text-[10px] font-black shrink-0">
                  ✋ {raisedCount}
                </span>
              )}
            </div>

            {!isHorizontal && (
              <div className="flex items-center gap-0.5 shrink-0">
                {(
                  [
                    { id: "single", icon: Square, label: t("board_participants_view_single", "Tekli / 1 Sütun") },
                    { id: "grid2", icon: Columns2, label: t("board_participants_view_grid2", "Yan Yana / 2 Sütun") },
                    { id: "grid3", icon: Grid3X3, label: t("board_participants_view_grid3", "Çoklu / 3 Sütun") },
                    { id: "compact", icon: List, label: t("board_participants_view_compact", "Kompakt Liste") },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = participantViewMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectParticipantViewMode(opt.id)}
                      className={`p-1 rounded-md transition cursor-pointer ${
                        active
                          ? "bg-indigo-600 text-white shadow-sm"
                          : "text-slate-400 hover:text-white hover:bg-slate-800"
                      }`}
                      title={opt.label}
                      aria-label={opt.label}
                    >
                      <Icon className="w-3 h-3" />
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setCollapsed((prev) => !prev)}
                  className="p-1 ml-0.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                  title={
                    collapsed
                      ? t("stage_expand_gallery", "Galeriyi Aç")
                      : t("stage_collapse_gallery", "Galeriyi Daralt")
                  }
                >
                  {collapsed ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            )}
          </div>
        )}

        {/* 4 Yönlü Kamera Paneli Konum Seçicisi (Yalnızca Katılımcılar sekmesinde veya yatay modda) */}
        {onChangeDockPosition && (isHorizontal || sidebarTab === "participants") && (
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] font-semibold text-slate-400 truncate">
              {t("dock_pos_group", "Kamera Konumu")}
            </span>
            <VideoDockSwitcher
              position={dockPosition}
              onChange={onChangeDockPosition}
              onToggleCollapse={onToggleCollapsePanel}
              compact
            />
          </div>
        )}

        {/* Eğitmen İçin Toplu El İndirme Şeridi */}
        {role === "teacher" && raisedCount > 0 && (
          <div className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-amber-500/10 border border-amber-400/30">
            <span className="text-[10px] font-bold text-amber-200 truncate">
              ✋ {raisedCount}
            </span>
            <button
              type="button"
              onClick={() => onLowerHand?.("ALL")}
              className="px-2 py-0.5 rounded-md bg-amber-400/20 hover:bg-amber-400/35 border border-amber-400/50 text-amber-200 text-[10px] font-black transition cursor-pointer shrink-0 active:scale-95"
            >
              Eller İnsin
            </button>
          </div>
        )}

        {/* Dikey Sağ/Sol Sütun Sekmeleri: Katılımcılar | Sohbet (PDF tuvalini daraltmaz) */}
        {!isHorizontal && (
          <div className="grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-slate-100 border border-slate-300 dark:bg-slate-950/90 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setSidebarTab("participants")}
              className={`py-1 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap ${
                sidebarTab === "participants"
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "text-slate-700 hover:text-slate-950 hover:bg-slate-200/80 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800/70"
              }`}
            >
              <Users className="w-3 h-3 shrink-0" />
              <span className="truncate">
                {t("board_tab_participants", "Katılımcılar")} ({totalCount})
              </span>
            </button>
            <button
              type="button"
              onClick={handleSelectChatTab}
              className={`relative py-1 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap ${
                sidebarTab === "chat"
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "text-slate-700 hover:text-slate-950 hover:bg-slate-200/80 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800/70"
              }`}
            >
              <MessageSquare className="w-3 h-3 shrink-0" />
              <span className="truncate">{t("board_tab_chat", "Sohbet")}</span>
              {unreadCount > 0 && sidebarTab !== "chat" && (
                <span className="ml-0.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center leading-none shadow animate-pulse">
                  {unreadCount > 99 ? "99+" : unreadCount}
                </span>
              )}
            </button>
          </div>
        )}
      </div>

      {/* Kaydırılabilir İçerik Alanı: Katılımcı Galerisi veya Canlı Sohbet */}
      {(!collapsed || isHorizontal) &&
        (isHorizontal || sidebarTab === "participants" ? (
          <div
            className={`flex-1 min-h-0 min-w-0 scrollbar-thin ${
              isHorizontal
                ? "flex flex-row items-center gap-2 overflow-x-auto overflow-y-hidden px-2 py-1.5 h-full"
                : "overflow-y-auto p-2.5 space-y-2.5"
            }`}
          >
            {/* Sabitlenmiş (Pinned) Büyük Önizleme (Dikey modda) */}
            {!isHorizontal && pinnedTrack && (
              <div className="space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-300 px-0.5 block">
                  📌 Sabitlenen Görünüm
                </span>
                {renderTile(pinnedTrack, true)}
              </div>
            )}

            {/* Adaptif Izgara / Yatay Şerit */}
            {visibleGridTracks.length === 0 ? (
              <div className="py-4 px-3 text-center text-[11px] text-slate-400 whitespace-nowrap">
                Odaya bağlanılıyor...
              </div>
            ) : (
              <div
                className={
                  isHorizontal
                    ? "flex flex-row items-center gap-2 h-full"
                    : participantViewMode === "compact"
                    ? "flex flex-col gap-1"
                    : participantViewMode === "grid3"
                    ? "grid grid-cols-3 gap-1.5"
                    : participantViewMode === "grid2"
                    ? "grid grid-cols-2 gap-1.5"
                    : "grid grid-cols-1 gap-2"
                }
              >
                {isHorizontal && pinnedTrack && renderTile(pinnedTrack, false)}
                {visibleGridTracks.map((tr) => renderTile(tr, false))}
              </div>
            )}
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-white dark:bg-slate-950/50">
            {/* Mesaj Listesi (Tüm kalan dikey alanı doldurur) */}
            <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1.5 scrollbar-thin">
              {chatMessages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-4 py-8 text-slate-600 dark:text-slate-400 gap-2">
                  <MessageSquare className="w-6 h-6 text-slate-400 dark:text-slate-600" />
                  <p className="text-[11px] leading-snug">
                    {t("board_chat_empty", "Henüz mesaj yok. İlk mesajı siz yazın!")}
                  </p>
                </div>
              ) : (
                chatMessages.map((m) => {
                  const isSelf = Boolean(localIdentity && m.senderIdentity === localIdentity);
                  const timeStr = new Date(m.timestamp).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  });
                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col max-w-[92%] ${
                        isSelf ? "ml-auto items-end" : "mr-auto items-start"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 mb-0.5 px-0.5">
                        <span className="text-[10px] font-semibold truncate max-w-[140px] text-slate-900 dark:text-slate-100">
                          {m.senderName}
                        </span>
                        {m.isTeacher && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white dark:bg-indigo-500/30 dark:text-indigo-200 text-[8px] font-bold uppercase tracking-wide leading-none">
                            {t("board_chat_teacher_badge", "Eğitmen")}
                          </span>
                        )}
                        <span className="text-[9px] text-slate-500 dark:text-slate-400 font-mono">
                          {timeStr}
                        </span>
                      </div>
                      <div
                        className={`px-2.5 py-1.5 rounded-xl border text-xs leading-snug whitespace-pre-wrap break-words ${
                          m.isTeacher
                            ? "bg-indigo-100 border-indigo-300 text-indigo-950 font-medium dark:bg-indigo-600/30 dark:border-indigo-500/40 dark:text-indigo-50"
                            : isSelf
                            ? "bg-emerald-100 border-emerald-300 text-emerald-950 font-medium dark:bg-emerald-600/30 dark:border-emerald-500/40 dark:text-emerald-50"
                            : "bg-slate-200 border-slate-300 text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
                        }`}
                      >
                        {m.text}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Mesaj Yazma Kutusu (Enter gönder, Shift+Enter yeni satır) */}
            <div className="shrink-0 p-1.5 border-t border-slate-300 bg-slate-50 dark:border-slate-800/80 dark:bg-slate-900/90 flex items-end gap-1.5">
              <textarea
                rows={1}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSendChat();
                  }
                }}
                placeholder={t("board_chat_placeholder", "Mesaj yazın...")}
                className="flex-1 min-w-0 max-h-20 resize-none px-2.5 py-1.5 rounded-xl bg-white border border-slate-300 text-xs text-slate-900 placeholder:text-slate-500 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-100 dark:placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                onClick={handleSendChat}
                disabled={!chatInput.trim()}
                className="p-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed text-white transition cursor-pointer shrink-0 active:scale-95"
                title={t("board_chat_send", "Gönder")}
                aria-label={t("board_chat_send", "Gönder")}
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}

      {/* B) Canlı İletişim Kontrol Şeridi */}
      <div
        className={`shrink-0 flex items-center justify-center gap-1.5 bg-slate-50 dark:bg-slate-900/95 ${
          isHorizontal
            ? "flex-wrap px-2 py-1.5 border-l border-slate-300 dark:border-slate-800/80 max-w-[200px]"
            : "p-2 border-t border-slate-300 dark:border-slate-800/80"
        }`}
      >
        <button
          type="button"
          onClick={toggleMicrophone}
          className={`flex-1 py-1.5 px-2 rounded-xl transition cursor-pointer flex items-center justify-center gap-1 text-[11px] font-bold whitespace-nowrap ${
            isMicEnabled
              ? "bg-emerald-600 text-white border border-emerald-700 shadow-sm dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/50 dark:ring-1 dark:ring-emerald-400/40"
              : "bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-900 dark:bg-slate-800 dark:hover:bg-slate-700 dark:border-slate-700 dark:text-slate-100"
          }`}
          title={isMicEnabled ? t("mic_mute_tooltip", "Mikrofonu Kapat") : t("mic_unmute_tooltip", "Mikrofonu Aç")}
        >
          {isMicEnabled ? (
            <Mic className="w-3.5 h-3.5 text-white dark:text-emerald-400 shrink-0" />
          ) : (
            <MicOff className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{t("mic_label_short", "Mikrofon")}</span>
        </button>

        <button
          type="button"
          onClick={toggleCamera}
          className={`flex-1 py-1.5 px-2 rounded-xl transition cursor-pointer flex items-center justify-center gap-1 text-[11px] font-bold whitespace-nowrap ${
            isCameraEnabled
              ? "bg-emerald-600 text-white border border-emerald-700 shadow-sm dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/50 dark:ring-1 dark:ring-emerald-400/40"
              : "bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-900 dark:bg-slate-800 dark:hover:bg-slate-700 dark:border-slate-700 dark:text-slate-100"
          }`}
          title={isCameraEnabled ? t("cam_off_tooltip", "Kamerayı Kapat") : t("cam_on_tooltip", "Kamerayı Aç")}
        >
          {isCameraEnabled ? (
            <Video className="w-3.5 h-3.5 text-white dark:text-emerald-400 shrink-0" />
          ) : (
            <VideoOff className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{t("cam_label_short", "Kamera")}</span>
        </button>

        <button
          type="button"
          onClick={() => setIsVirtualBgOpen((prev) => !prev)}
          className={`relative py-1.5 px-2 rounded-xl transition cursor-pointer flex items-center justify-center gap-1 text-[11px] font-bold whitespace-nowrap shrink-0 ${
            virtualBg.isActive || isVirtualBgOpen
              ? "bg-indigo-600 text-white border border-indigo-700 shadow-sm dark:bg-indigo-600/25 dark:text-indigo-200 dark:border-indigo-400/60 dark:ring-1 dark:ring-indigo-400/40"
              : "bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-900 dark:bg-slate-800 dark:hover:bg-slate-700 dark:border-slate-700 dark:text-slate-100"
          }`}
          title={t("vbg_btn_title", "Sanal Arka Plan (Tarayıcı Tabanlı AI)")}
          aria-label={t("vbg_btn_label", "Arka Plan")}
        >
          <ImageIcon
            className={`w-3.5 h-3.5 shrink-0 ${
              virtualBg.isActive || isVirtualBgOpen
                ? "text-white dark:text-indigo-300"
                : "text-indigo-600 dark:text-indigo-300"
            }`}
          />
          <span className="hidden xl:inline">{t("vbg_btn_label", "Arka Plan")}</span>
          {virtualBg.isActive && (
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 absolute top-1 right-1" />
          )}
        </button>

        {role === "student" && onToggleRaiseHand && (
          <button
            type="button"
            onClick={onToggleRaiseHand}
            className={`flex-1 py-2 px-2 rounded-xl transition cursor-pointer flex items-center justify-center gap-1 text-[11px] font-bold whitespace-nowrap active:scale-95 ${
              isHandRaised
                ? "bg-amber-400 text-slate-950 border border-amber-500 ring-2 ring-amber-400/30 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-400/70"
                : "bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-900 dark:bg-slate-800 dark:hover:bg-slate-700 dark:border-slate-700 dark:text-slate-100"
            }`}
            title={isHandRaised ? t("brd_hand_lower", "Eli İndir") : t("brd_hand_raise", "El Kaldır")}
          >
            <Hand
              className={`w-3.5 h-3.5 shrink-0 ${
                isHandRaised
                  ? "text-slate-950 dark:text-amber-300"
                  : "text-amber-600 dark:text-amber-400/80"
              }`}
            />
            <span>{isHandRaised ? t("brd_hand_lower", "Eli İndir") : t("brd_hand_raise", "El Kaldır")}</span>
          </button>
        )}

        {role === "teacher" && (
          <button
            type="button"
            onClick={toggleScreenShare}
            className={`py-2 px-2.5 rounded-xl transition cursor-pointer flex items-center justify-center gap-1.5 text-xs font-bold ${
              isScreenShareEnabled
                ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30 ring-1 ring-indigo-400/50"
                : "bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-900 dark:bg-slate-800 dark:hover:bg-slate-700 dark:border-slate-700 dark:text-slate-100"
            }`}
            title={isScreenShareEnabled ? t("brd_stop_share", "Paylaşımı Bitir") : t("brd_share_screen", "Ekranı Paylaş")}
          >
            {isScreenShareEnabled ? (
              <MonitorUp className="w-4 h-4 text-white" />
            ) : (
              <Monitor className="w-4 h-4" />
            )}
          </button>
        )}
      </div>
    </div>
  );
}

export interface MobileLiveVideoStripProps {
  role: "teacher" | "student";
  raisedHands?: Record<string, RaisedHandEntry>;
}

/**
 * Mobil & tablet görünümlerde sağ panel gizlendiğinde üst header'ın hemen altında
 * eğitmen, kendi aynalanmış önizlemesi ve diğer katılımcıları yatay şeritte gösterir.
 */
export function MobileLiveVideoStrip({
  role,
  raisedHands = {},
}: MobileLiveVideoStripProps) {
  const { t } = useLanguage();
  const {
    isConnected,
    localIdentity,
    localName,
    mediaError,
    connectionError,
    reconnectLiveKit,
  } = useLiveKitBoard();
  const participants = useParticipants();
  const cameraTracks = useTracks(
    [{ source: Track.Source.Camera, withPlaceholder: true }],
    { onlySubscribed: false }
  );

  // Sıralama: 1) Eğitmen, 2) Sen (Self-View), 3) El kaldıranlar / Konuşanlar / Kamerası açık olanlar / Diğerleri
  const orderedTracks = useMemo(() => {
    const rankOf = (tr: (typeof cameraTracks)[number]) => {
      const p = tr.participant;
      const isTeacher = isTeacherIdentity(p, role);
      const isSelf = Boolean(p.isLocal || (localIdentity && p.identity === localIdentity));
      const hand = raisedHands[p.identity];
      const isSpeaking = Boolean(p.isSpeaking);
      const hasCam = isTrackReference(tr) && !tr.publication.isMuted;
      const hasMic = Boolean(p.isMicrophoneEnabled);

      if (isTeacher) return { tier: 0, ts: 0 };
      if (isSelf) return { tier: 1, ts: 0 };
      if (hand) return { tier: 2, ts: hand.raisedAt || 0 };
      if (hasCam) return { tier: 3, ts: 0 };
      if (isSpeaking || hasMic) return { tier: 4, ts: 0 };
      return { tier: 5, ts: 0 };
    };

    return [...cameraTracks].sort((a, b) => {
      const ra = rankOf(a);
      const rb = rankOf(b);
      if (ra.tier !== rb.tier) return ra.tier - rb.tier;
      return ra.ts - rb.ts;
    });
  }, [cameraTracks, role, raisedHands, localIdentity]);

  return (
    <div className="block lg:hidden shrink-0">
      <div className="flex items-center gap-2 overflow-x-auto px-3 py-2 bg-slate-900/95 border-b border-slate-800 shrink-0">
        {orderedTracks.length === 0 ? (
          <div className="w-28 h-20 rounded-xl shrink-0 relative overflow-hidden bg-slate-950 border-2 border-indigo-500/70 flex flex-col items-center justify-center gap-1 p-1.5">
            <div className="w-8 h-8 rounded-full bg-indigo-600/25 border border-indigo-500/40 flex items-center justify-center text-indigo-200 font-black text-xs">
              {(localName || (role === "teacher" ? "EĞ" : "SN")).slice(0, 2).toUpperCase()}
            </div>
            <span className="text-[10px] font-semibold text-slate-300 truncate max-w-full">
              {participants.length > 0 ? localName || "Katılımcı" : "Bağlanıyor..."}
            </span>
          </div>
        ) : (
          orderedTracks.map((trackRef) => {
            const p = trackRef.participant;
            const isTeacher = isTeacherIdentity(p, role);
            const isSelf = Boolean(p.isLocal || (localIdentity && p.identity === localIdentity));
            const isSpeaking = Boolean(p.isSpeaking);
            const hasVideo = isTrackReference(trackRef) && Boolean(trackRef.publication?.track) && !trackRef.publication.isMuted;
            const displayName = p.name || p.identity || (isSelf ? localName : "Katılımcı") || "Katılımcı";
            const isMutedAudio = !p.isMicrophoneEnabled;
            const isRaised = !isTeacher && Boolean(raisedHands[p.identity]);

            return (
              <div
                key={`mobile-${p.identity}-${trackRef.source}`}
                className={`relative w-28 h-20 rounded-xl shrink-0 overflow-hidden bg-slate-950 ${
                  isTeacher
                    ? "border-2 border-indigo-500 shadow-md shadow-indigo-500/20"
                    : isRaised
                    ? "border-2 border-amber-400"
                    : isSpeaking
                    ? "border-2 border-emerald-400"
                    : isSelf
                    ? "border-2 border-sky-500/70"
                    : "border border-slate-700"
                }`}
              >
                {hasVideo ? (
                  <VideoTrack
                    trackRef={trackRef}
                    className={`w-full h-full object-cover ${isSelf ? "scale-x-[-1]" : ""}`}
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-900 to-slate-950 pb-3">
                    <div className="w-8 h-8 rounded-full bg-indigo-600/25 border border-indigo-500/40 flex items-center justify-center text-indigo-200 font-black text-xs">
                      {displayName.slice(0, 2).toUpperCase()}
                    </div>
                  </div>
                )}

                {isTeacher ? (
                  <span className="absolute top-1 left-1 px-1 py-0.5 rounded bg-indigo-600/90 text-[8px] font-black text-white leading-none shadow">
                    {t("brd_teacher_badge", "EĞİTMEN")}
                  </span>
                ) : isSelf ? (
                  <span className="absolute top-1 left-1 px-1 py-0.5 rounded bg-sky-600/90 text-[8px] font-black text-white leading-none shadow">
                    {t("brd_self_badge", "SEN")}
                  </span>
                ) : isRaised ? (
                  <span className="absolute top-1 left-1 px-1 py-0.5 rounded bg-amber-400 text-[9px] font-black text-slate-950 leading-none shadow">
                    ✋
                  </span>
                ) : null}

                <div className="absolute inset-x-0 bottom-0 px-1.5 py-0.5 bg-gradient-to-t from-black/90 via-black/50 to-transparent flex items-center justify-between gap-1 text-[9px] font-semibold text-white">
                  <span className="truncate">{isSelf && !isTeacher ? `${displayName} (Sen)` : displayName}</span>
                  {isMutedAudio ? (
                    <MicOff className="w-2.5 h-2.5 text-rose-400 shrink-0" />
                  ) : (
                    <Mic className={`w-2.5 h-2.5 shrink-0 ${isSpeaking ? "text-emerald-400" : "text-slate-300"}`} />
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
      {(!isConnected && connectionError) ? (
        <div className="px-3 py-1.5 bg-amber-950/95 border-b border-amber-500/50 text-[11px] font-semibold text-amber-100 flex items-center justify-between gap-2">
          <span className="truncate">⚠️ {connectionError}</span>
          <button
            type="button"
            onClick={reconnectLiveKit}
            className="shrink-0 px-2.5 py-0.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-[10px] cursor-pointer active:scale-95"
          >
            Yeniden Bağlan
          </button>
        </div>
      ) : mediaError ? (
        <div className="px-3 py-1 bg-rose-950/90 border-b border-rose-500/40 text-[10px] font-semibold text-rose-200 truncate">
          📷 {mediaError}
        </div>
      ) : null}
    </div>
  );
}

export interface LiveKitBoardProviderProps {
  classId: string;
  userId?: string;
  userName?: string;
  role?: "teacher" | "student";
  children: React.ReactNode;
}

export function LiveKitBoardProvider({
  classId,
  userId,
  userName,
  role = "student",
  children,
}: LiveKitBoardProviderProps) {
  const [token, setToken] = useState<string | undefined>(undefined);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [connectAttempt, setConnectAttempt] = useState<number>(0);
  const [serverUrl, setServerUrl] = useState<string>(
    process.env.NEXT_PUBLIC_LIVEKIT_URL || ""
  );
  const [roomName, setRoomName] = useState<string>(
    classId ? `vocaship-room-${classId.trim().toLowerCase()}` : ""
  );

  const reconnectLiveKit = useCallback(() => {
    setToken(undefined);
    setTokenError(null);
    setRoomError(null);
    setConnectAttempt((k) => k + 1);
  }, []);

  const stableIdentity = useMemo(
    () => (userId ? `${role}-${userId}` : `${role}-${classId}-${Math.random().toString(36).slice(2, 6)}`),
    [userId, role, classId]
  );

  useEffect(() => {
    const cleanClassId = (classId || "").trim().toLowerCase();
    if (!cleanClassId) return;
    let active = true;

    const fetchToken = async () => {
      const MAX_ATTEMPTS = 10;
      let lastReason = "Token isteği zaman aşımına uğradı";
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        if (!active) return;
        const controller = new AbortController();
        const reqTimeout = setTimeout(() => controller.abort(), 8000);
        try {
          const authToken = getAuthToken();
          const res = await fetch(
            `${API_BASE}/api/v1/classroom/classes/${encodeURIComponent(cleanClassId)}/livekit-token`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
              },
              body: JSON.stringify({
                identity: stableIdentity,
                name: userName || (role === "teacher" ? "Eğitmen" : "Öğrenci"),
                role,
              }),
              signal: controller.signal,
            }
          );
          clearTimeout(reqTimeout);
          if (res.ok) {
            const data = await res.json();
            if (active && data?.token) {
              const resolvedRoom = data.room_name || `vocaship-room-${cleanClassId}`;
              const resolvedUrl = data.server_url || serverUrl;
              console.info(`[LiveKit] Bağlanılan oda: ${resolvedRoom}`);
              setTokenError(null);
              setRoomError(null);
              setRoomName(resolvedRoom);
              if (data.server_url) setServerUrl(data.server_url);
              if (!resolvedUrl) {
                setTokenError("LiveKit sunucu adresi (LIVEKIT_URL) yapılandırılmamış.");
                return;
              }
              setToken(data.token);
              return;
            }
            lastReason = "Oda token yanıtı eksik döndü";
          } else {
            const raw = await res.text().catch(() => "");
            let detail = raw.slice(0, 100);
            try {
              const j = JSON.parse(raw);
              if (j?.detail) detail = String(j.detail);
            } catch {}
            lastReason = `Oda token hatası: HTTP ${res.status}${detail ? ` (${detail})` : ""}`;
            if (active) setTokenError(lastReason);
            if (res.status < 500) {
              return;
            }
          }
        } catch (err: any) {
          clearTimeout(reqTimeout);
          lastReason =
            err?.name === "AbortError"
              ? "Oda token isteği zaman aşımı (8s)"
              : `Oda token ağ hatası: ${err?.message || "Bağlantı kurulamadı"}`;
          if (active) setTokenError(lastReason);
        }

        if (attempt < MAX_ATTEMPTS - 1 && active) {
          await new Promise((r) => setTimeout(r, 3000));
        }
      }
      if (active) {
        setTokenError(lastReason);
      }
    };

    fetchToken();
    return () => {
      active = false;
    };
  }, [classId, stableIdentity, userName, role, connectAttempt]);

  const canConnect = Boolean(token && serverUrl);

  return (
    <LiveKitRoom
      key={connectAttempt}
      token={token}
      serverUrl={serverUrl}
      connect={canConnect}
      audio={false}
      video={false}
      options={LIVEKIT_ROOM_OPTIONS}
      onError={(err) => {
        console.warn("[LiveKit] Oda bağlantı hatası:", err);
        setRoomError(err?.message ? `WebSocket hatası: ${err.message}` : "LiveKit WebSocket bağlantı hatası");
      }}
      data-lk-theme="default"
      className="h-full w-full"
    >
      <LiveKitBoardBridge
        role={role}
        roomName={roomName}
        fallbackIdentity={stableIdentity}
        fallbackName={userName || (role === "teacher" ? "Eğitmen" : "Öğrenci")}
        tokenError={tokenError}
        roomError={roomError}
        hasTokenAndServer={canConnect}
        onClearRoomError={() => {
          setTokenError(null);
          setRoomError(null);
        }}
        onSetRoomError={(msg) => setRoomError(msg)}
        onReconnect={reconnectLiveKit}
      >
        {children}
      </LiveKitBoardBridge>
    </LiveKitRoom>
  );
}

export default LiveKitBoardProvider;
