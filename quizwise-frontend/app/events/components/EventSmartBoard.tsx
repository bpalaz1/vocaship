"use client";

import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  VideoTrack,
  useTracks,
  useParticipants,
  useLocalParticipant,
  useRoomContext,
  isTrackReference,
} from "@livekit/components-react";
import { RoomEvent, Track } from "livekit-client";
import {
  FileUp,
  Pencil,
  Highlighter,
  Eraser,
  Type,
  Sparkles,
  Trash2,
  ZoomIn,
  ZoomOut,
  Search,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  MonitorUp,
  MonitorOff,
  Maximize2,
  Minimize2,
  Crown,
  MicOff,
  Lock,
  Unlock,
  Loader2,
  FileText,
  Check,
  X,
} from "lucide-react";
import { API_BASE } from "../../config";
import { useLanguage } from "../../context/LanguageContext";
import { useAppTheme } from "../../context/ThemeContext";
import LaserPointerOverlay, {
  type LaserPingItem,
  type LaserTrailPoint,
} from "../../components/shared/LaserPointerOverlay";
import SmartMagnifierLens from "../../components/shared/SmartMagnifierLens";

export interface EventSmartBoardProps {
  eventId: string;
  hostId?: string;
  isHost: boolean;
  canPublish: boolean;
  onNotify?: (msg: string) => void;
  initialSharedText?: string | null;
}

type BoardTool = "pen" | "highlighter" | "eraser" | "text" | "laser";

interface BoardStroke {
  tool: "pen" | "highlighter" | "eraser";
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
}

interface BoardTextItem {
  x: number;
  y: number;
  text: string;
  color: string;
}

const PEN_COLORS = [
  "#ef4444",
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#a855f7",
  "#0f172a",
];

const CANVAS_W = 960;
const CANVAS_H = 600;

async function loadPdfJsLib(): Promise<any> {
  if (typeof window === "undefined") return null;
  if ((window as any).pdfjsLib) return (window as any).pdfjsLib;

  return new Promise((resolve) => {
    const existing = document.querySelector('script[data-vocaship-pdfjs="1"]');
    if (existing) {
      existing.addEventListener("load", () => resolve((window as any).pdfjsLib || null));
      return;
    }
    const script = document.createElement("script");
    script.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
    script.async = true;
    script.setAttribute("data-vocaship-pdfjs", "1");
    script.onload = () => {
      const lib = (window as any).pdfjsLib;
      if (lib) {
        lib.GlobalWorkerOptions.workerSrc =
          "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
      }
      resolve(lib || null);
    };
    script.onerror = () => resolve(null);
    document.head.appendChild(script);
  });
}

export default function EventSmartBoard({
  eventId,
  hostId,
  isHost,
  canPublish,
  onNotify,
  initialSharedText,
}: EventSmartBoardProps) {
  const { t } = useLanguage();
  const { isDark } = useAppTheme();
  const room = useRoomContext();
  const { localParticipant, isScreenShareEnabled } = useLocalParticipant();
  const participants = useParticipants();
  const cameraTracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: false }]);
  const screenTracks = useTracks([{ source: Track.Source.ScreenShare, withPlaceholder: false }]);
  const activeScreenTrack = screenTracks.find((tr) => isTrackReference(tr));

  const [isBoardFullscreen, setIsBoardFullscreen] = useState<boolean>(false);
  const [camerasCollapsed, setCamerasCollapsed] = useState<boolean>(false);

  const cameraTrackByIdentity = useMemo(() => {
    const map = new Map<string, (typeof cameraTracks)[number]>();
    for (const tr of cameraTracks) {
      if (isTrackReference(tr) && tr.participant?.identity) {
        map.set(tr.participant.identity, tr);
      }
    }
    return map;
  }, [cameraTracks]);

  useEffect(() => {
    if (!isBoardFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsBoardFullscreen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isBoardFullscreen]);

  // Araç & Yetki Durumları
  const [activeTool, setActiveTool] = useState<BoardTool>("pen");
  const [penColor, setPenColor] = useState<string>("#ef4444");
  const [zoom, setZoom] = useState<number>(100);
  const [isMagnifierActive, setIsMagnifierActive] = useState<boolean>(false);
  const [allowParticipantDraw, setAllowParticipantDraw] = useState<boolean>(false);

  // PDF & Ortak Metin Durumları
  const [pdfPages, setPdfPages] = useState<string[]>([]);
  const [pdfAspectRatio, setPdfAspectRatio] = useState<number | null>(null);
  const [pdfFilename, setPdfFilename] = useState<string>("");
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [uploadingPdf, setUploadingPdf] = useState<boolean>(false);
  const [loadingPdf, setLoadingPdf] = useState<boolean>(false);
  const [sharedBoardText, setSharedBoardText] = useState<string>(initialSharedText || "");
  const [showTextNoteModal, setShowTextNoteModal] = useState<boolean>(false);
  const [draftSharedText, setDraftSharedText] = useState<string>(initialSharedText || "");
  const [pendingCanvasText, setPendingCanvasText] = useState<{ x: number; y: number; value: string } | null>(null);
  const [viewportWidth, setViewportWidth] = useState<number>(CANVAS_W);

  // Viewport & Stage referansları (gerçek zoom boyutlandırma ve kaydırma için)
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const lastLoadedBoardPdfUrlRef = useRef<string>("");
  const lastProcessedPdfUrlRef = useRef<string>("");
  const lastLoadedBoardPdfVersionRef = useRef<string>("");
  const inFlightBoardPdfUrlRef = useRef<string>("");
  const [activeRemotePdfUrl, setActiveRemotePdfUrl] = useState<string>("");
  const pdfPagesCountRef = useRef<number>(0);
  const onNotifyRef = useRef(onNotify);
  const tRef = useRef(t);
  pdfPagesCountRef.current = pdfPages.length;
  onNotifyRef.current = onNotify;
  tRef.current = t;

  // Gerçekçi Lazer İşaretçi (15 noktalı kuyruk izi + 500ms tıklama ping halkaları)
  const [laserTrail, setLaserTrail] = useState<LaserTrailPoint[]>([]);
  const [laserPings, setLaserPings] = useState<LaserPingItem[]>([]);
  const lastLaserSendRef = useRef<number>(0);

  const pushBoardLaserPoint = useCallback(
    (nx: number, ny: number, color: string, isPing = false) => {
      const now = Date.now();
      const clampedX = Math.max(0, Math.min(1, nx));
      const clampedY = Math.max(0, Math.min(1, ny));
      const laserHex = color.toLowerCase() === "#ef4444" ? "#ff1744" : color || "#ff1744";
      setLaserTrail((prev) => [
        ...prev.slice(-14),
        { nx: clampedX, ny: clampedY, ts: now, color: laserHex },
      ]);
      if (isPing) {
        const id = `ev-ping-${now}-${Math.random().toString(36).slice(2, 7)}`;
        setLaserPings((prev) => [
          ...prev.filter((p) => now - p.ts < 560).slice(-6),
          { id, nx: clampedX, ny: clampedY, ts: now, color: laserHex },
        ]);
      }
    },
    []
  );

  // Tuval & Sayfa Bazlı Çizim / Metin Deposu
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const strokesByPageRef = useRef<Record<number, BoardStroke[]>>({});
  const textsByPageRef = useRef<Record<number, BoardTextItem[]>>({});
  const isDrawingRef = useRef<boolean>(false);
  const currentStrokeRef = useRef<BoardStroke | null>(null);
  const currentPageRef = useRef<number>(1);

  useEffect(() => {
    currentPageRef.current = currentPage;
  }, [currentPage]);

  const canDraw = isHost || allowParticipantDraw;

  const publishBoardData = useCallback(
    async (payload: Record<string, any>, reliable = true) => {
      if (!room?.localParticipant) return;
      try {
        const bytes = new TextEncoder().encode(JSON.stringify(payload));
        await room.localParticipant.publishData(bytes, { reliable });
      } catch {}
    },
    [room]
  );

  // Çizim tuvalini mevcut sayfa çizgileriyle yeniden çiz
  const redrawCanvas = useCallback((pageNum: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const strokes = strokesByPageRef.current[pageNum] || [];
    for (const s of strokes) {
      if (!s.points || s.points.length === 0) continue;
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (s.tool === "eraser") {
        ctx.globalCompositeOperation = "destination-out";
        ctx.strokeStyle = "rgba(0,0,0,1)";
        ctx.lineWidth = s.width || 24;
        ctx.globalAlpha = 1.0;
      } else {
        ctx.globalCompositeOperation = "source-over";
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.width;
        ctx.globalAlpha = s.tool === "highlighter" ? 0.34 : 1.0;
      }
      ctx.beginPath();
      const first = s.points[0];
      ctx.moveTo(first.x * canvas.width, first.y * canvas.height);
      for (let i = 1; i < s.points.length; i++) {
        ctx.lineTo(s.points[i].x * canvas.width, s.points[i].y * canvas.height);
      }
      if (s.points.length === 1) {
        ctx.lineTo(first.x * canvas.width + 0.5, first.y * canvas.height + 0.5);
      }
      ctx.stroke();
      ctx.restore();
    }

    const texts = textsByPageRef.current[pageNum] || [];
    for (const item of texts) {
      if (!item.text) continue;
      ctx.save();
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = item.color || "#0f172a";
      ctx.font = "700 20px system-ui, -apple-system, sans-serif";
      ctx.textBaseline = "top";
      ctx.fillText(item.text, item.x * canvas.width, item.y * canvas.height);
      ctx.restore();
    }
  }, []);

  useEffect(() => {
    redrawCanvas(currentPage);
  }, [currentPage, pdfPages.length, zoom, pdfAspectRatio, redrawCanvas]);

  // Viewport genişliğini ölç (zoom=100% taban boyutu için) ve Ctrl+Wheel zoom destekle
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;

    const measure = () => {
      const w = Math.round(vp.clientWidth);
      if (w > 120) {
        setViewportWidth((prev) => (Math.abs(prev - w) > 2 ? w : prev));
      }
    };
    measure();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(measure);
      ro.observe(vp);
    }

    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 15 : -15;
      setZoom((z) => Math.max(75, Math.min(250, z + delta)));
    };
    vp.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("resize", measure);
    return () => {
      ro?.disconnect();
      vp.removeEventListener("wheel", onWheel);
      window.removeEventListener("resize", measure);
    };
  }, [isBoardFullscreen]);

  // Eski lazer izi & ping halkalarını temizle
  useEffect(() => {
    if (laserTrail.length === 0 && laserPings.length === 0) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setLaserTrail((prev) => {
        const next = prev.filter((p) => now - p.ts < 1300);
        return next.length === prev.length ? prev : next;
      });
      setLaserPings((prev) => {
        const next = prev.filter((p) => now - p.ts < 600);
        return next.length === prev.length ? prev : next;
      });
    }, 120);
    return () => clearInterval(timer);
  }, [laserTrail.length, laserPings.length]);

  // ArrayBuffer'dan PDF sayfalarını DataURL olarak render et (idempotent koruma)
  const renderPdfBuffer = useCallback(async (buffer: ArrayBuffer, sourceUrl = "") => {
    if (sourceUrl && sourceUrl === lastProcessedPdfUrlRef.current && pdfPagesCountRef.current > 0) {
      return;
    }
    setLoadingPdf(true);
    try {
      const pdfjs = await loadPdfJsLib();
      if (!pdfjs) return;
      const loadingTask = pdfjs.getDocument({ data: buffer });
      const pdfDoc = await loadingTask.promise;
      const rendered: string[] = [];
      const maxPages = Math.min(pdfDoc.numPages || 0, 40);
      let firstRatio: number | null = null;

      for (let p = 1; p <= maxPages; p++) {
        const page = await pdfDoc.getPage(p);
        const viewport = page.getViewport({ scale: 2.2 });
        if (firstRatio === null && viewport.width > 0 && viewport.height > 0) {
          firstRatio = viewport.width / viewport.height;
        }
        const offCanvas = document.createElement("canvas");
        offCanvas.width = viewport.width;
        offCanvas.height = viewport.height;
        const ctx = offCanvas.getContext("2d");
        if (ctx) {
          await page.render({ canvasContext: ctx, viewport }).promise;
          rendered.push(offCanvas.toDataURL("image/jpeg", 0.9));
        }
      }
      pdfPagesCountRef.current = rendered.length;
      if (sourceUrl && rendered.length > 0) {
        lastProcessedPdfUrlRef.current = sourceUrl;
      }
      setPdfAspectRatio(firstRatio);
      setPdfPages(rendered);
    } catch (err) {
      console.warn("[EventSmartBoard] PDF render error:", err);
      onNotifyRef.current?.(tRef.current("ev_board_pdf_err", "PDF sayfaları işlenirken bir sorun oluştu."));
    } finally {
      setLoadingPdf(false);
    }
  }, []);

  // Backend'den kayıtlı PDF'i çek (aynı URL/versiyon zaten yüklüyse ASLA tekrar fetch/render etme)
  const fetchRemoteBoardPdf = useCallback(
    async (targetUrl: string, versionTag?: string) => {
      const cleanVersion = String(versionTag || "").trim();
      const url = targetUrl.trim();
      if (!url) return;

      // Aynı URL veya versiyon zaten işlendiyse kesinlikle tekrar yükleme / loadingPdf açma
      if (
        (url === lastProcessedPdfUrlRef.current && pdfPagesCountRef.current > 0) ||
        (cleanVersion &&
          cleanVersion === lastLoadedBoardPdfVersionRef.current &&
          pdfPagesCountRef.current > 0) ||
        (!cleanVersion &&
          lastProcessedPdfUrlRef.current !== "" &&
          pdfPagesCountRef.current > 0) ||
        url === inFlightBoardPdfUrlRef.current
      ) {
        return;
      }

      inFlightBoardPdfUrlRef.current = url;
      try {
        const res = await fetch(url);
        if (!res.ok) return;
        const buf = await res.arrayBuffer();
        if (buf.byteLength > 0) {
          lastLoadedBoardPdfUrlRef.current = url;
          if (cleanVersion) {
            lastLoadedBoardPdfVersionRef.current = cleanVersion;
          }
          await renderPdfBuffer(buf, url);
        }
      } catch {
      } finally {
        if (inFlightBoardPdfUrlRef.current === url) {
          inFlightBoardPdfUrlRef.current = "";
        }
      }
    },
    [renderPdfBuffer]
  );

  const fetchRemoteBoardPdfRef = useRef(fetchRemoteBoardPdf);
  fetchRemoteBoardPdfRef.current = fetchRemoteBoardPdf;

  // İlk açılışta mevcut PDF URL'sini tek sefer belirle
  useEffect(() => {
    const cleanBase = API_BASE.replace(/\/+$/, "");
    const initialUrl = `${cleanBase}/api/v1/events/${encodeURIComponent(eventId)}/board-pdf`;
    setActiveRemotePdfUrl((prev) => prev || initialUrl);
  }, [eventId]);

  // Yalnızca activeRemotePdfUrl değiştiğinde PDF'i indirip işle
  useEffect(() => {
    if (!activeRemotePdfUrl) return;
    if (
      activeRemotePdfUrl === lastProcessedPdfUrlRef.current &&
      pdfPagesCountRef.current > 0
    ) {
      return;
    }
    const qMatch = activeRemotePdfUrl.match(/[?&]v=([^&]+)/);
    const vTag = qMatch ? decodeURIComponent(qMatch[1]) : "";
    void fetchRemoteBoardPdfRef.current(activeRemotePdfUrl, vTag);
  }, [activeRemotePdfUrl]);

  // LiveKit DataChannel dinleyicisi (PDF, sayfa, çizim, lazer, temizleme, ortak çizim izni)
  useEffect(() => {
    if (!room) return;
    const handleData = (payload: Uint8Array, participant?: { identity?: string }) => {
      try {
        const msg = JSON.parse(new TextDecoder().decode(payload));
        if (!msg || typeof msg !== "object") return;
        const myIdentity = String(localParticipant?.identity || "").trim();
        const remoteSender = String(msg.senderId || participant?.identity || "").trim();

        if (msg.type === "EVENT_BOARD_PDF") {
          const incomingVersion =
            msg.version !== undefined && msg.version !== null ? String(msg.version).trim() : "";
          const incomingPage = Math.max(1, Number(msg.pageNum || 1));
          const cleanBase = API_BASE.replace(/\/+$/, "");
          const nextUrl = `${cleanBase}/api/v1/events/${encodeURIComponent(eventId)}/board-pdf${
            incomingVersion ? `?v=${encodeURIComponent(incomingVersion)}` : ""
          }`;

          // Aynı PDF URL/versiyonu zaten yüklüyse yeniden indirme/titreme yapma; yalnızca sayfayı sessizce güncelle
          if (
            (nextUrl === lastProcessedPdfUrlRef.current ||
              (incomingVersion && incomingVersion === lastLoadedBoardPdfVersionRef.current)) &&
            pdfPagesCountRef.current > 0
          ) {
            if (incomingPage !== currentPageRef.current) {
              setCurrentPage(incomingPage);
            }
            return;
          }

          setPdfFilename(String(msg.filename || tRef.current("ev_board_shared_pdf", "Paylaşılan PDF")));
          setCurrentPage(incomingPage);
          strokesByPageRef.current = {};
          setActiveRemotePdfUrl(nextUrl);
          onNotifyRef.current?.(
            tRef.current("ev_board_host_uploaded_pdf", "📄 Organizatör tahtaya yeni bir PDF yükledi.")
          );
        } else if (msg.type === "EVENT_BOARD_PAGE" && typeof msg.pageNum === "number") {
          setCurrentPage(Math.max(1, msg.pageNum));
        } else if (msg.type === "EVENT_BOARD_STROKE" && msg.stroke) {
          const pg = Number(msg.pageNum || currentPageRef.current || 1);
          const list = strokesByPageRef.current[pg] || [];
          strokesByPageRef.current[pg] = [...list, msg.stroke as BoardStroke];
          if (pg === currentPageRef.current) {
            redrawCanvas(pg);
          }
        } else if (msg.type === "EVENT_BOARD_CLEAR") {
          const pg = Number(msg.pageNum || currentPageRef.current || 1);
          strokesByPageRef.current[pg] = [];
          textsByPageRef.current[pg] = [];
          if (pg === currentPageRef.current) {
            redrawCanvas(pg);
          }
        } else if (msg.type === "EVENT_BOARD_TEXT" && msg.item) {
          const pg = Number(msg.pageNum || currentPageRef.current || 1);
          const list = textsByPageRef.current[pg] || [];
          textsByPageRef.current[pg] = [...list, msg.item as BoardTextItem];
          if (pg === currentPageRef.current) {
            redrawCanvas(pg);
          }
        } else if (msg.type === "EVENT_BOARD_SHARED_TEXT") {
          setSharedBoardText(String(msg.text || ""));
          if (msg.text) {
            pdfPagesCountRef.current = 0;
            setPdfPages([]);
            setPdfAspectRatio(null);
            lastLoadedBoardPdfUrlRef.current = "";
            lastProcessedPdfUrlRef.current = "";
            lastLoadedBoardPdfVersionRef.current = "";
          }
        } else if (msg.type === "EVENT_BOARD_LASER") {
          // Kendi lazer sinyali (echo) geldiyse ikinci nokta çizme
          if (myIdentity && remoteSender && remoteSender === myIdentity) return;
          pushBoardLaserPoint(
            Number(msg.x || 0),
            Number(msg.y || 0),
            String(msg.color || "#ff1744"),
            Boolean(msg.ping)
          );
        } else if (msg.type === "EVENT_BOARD_DRAW_PERM") {
          const allowed = Boolean(msg.allowed);
          setAllowParticipantDraw(allowed);
          onNotifyRef.current?.(
            allowed
              ? tRef.current("ev_board_collab_on_toast", "✏️ Organizatör katılımcı çizimine izin verdi!")
              : tRef.current("ev_board_collab_off_toast", "🔒 Organizatör katılımcı çizimini kapattı.")
          );
        }
      } catch {}
    };

    room.on(RoomEvent.DataReceived, handleData);
    return () => {
      room.off(RoomEvent.DataReceived, handleData);
    };
  }, [room, eventId, localParticipant?.identity, redrawCanvas, pushBoardLaserPoint]);

  // Organizatör PDF yükleme
  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !isHost) return;
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      onNotify?.(t("ev_board_only_pdf", "Lütfen yalnızca PDF formatında dosya seçin."));
      return;
    }

    setUploadingPdf(true);
    try {
      const localBuffer = await file.arrayBuffer();
      const formData = new FormData();
      formData.append("file", file);

      const cleanBase = API_BASE.replace(/\/+$/, "");
      const res = await fetch(
        `${cleanBase}/api/v1/events/${encodeURIComponent(eventId)}/board-pdf`,
        {
          method: "POST",
          body: formData,
        }
      );

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        onNotify?.(errBody?.detail || t("ev_board_pdf_upload_err", "PDF yüklenemedi."));
        return;
      }

      const data = await res.json();
      const uploadedVersion = String(data.version || Date.now());
      const uploadedUrl = `${cleanBase}/api/v1/events/${encodeURIComponent(
        eventId
      )}/board-pdf?v=${encodeURIComponent(uploadedVersion)}`;
      lastLoadedBoardPdfVersionRef.current = uploadedVersion;
      lastLoadedBoardPdfUrlRef.current = uploadedUrl;
      setPdfFilename(file.name);
      setCurrentPage(1);
      strokesByPageRef.current = {};
      await renderPdfBuffer(localBuffer, uploadedUrl);
      setActiveRemotePdfUrl(uploadedUrl);
      redrawCanvas(1);

      await publishBoardData({
        type: "EVENT_BOARD_PDF",
        version: uploadedVersion,
        filename: file.name,
        pageNum: 1,
      });
      onNotify?.(
        t("ev_board_pdf_uploaded_ok", "📄 PDF akıllı tahtaya yüklendi ve tüm katılımcılarla paylaşıldı.")
      );
    } catch {
      onNotify?.(t("ev_board_pdf_conn_err", "PDF yüklenirken bağlantı hatası oluştu."));
    } finally {
      setUploadingPdf(false);
    }
  };

  const handleChangePage = (nextPage: number) => {
    if (!isHost || pdfPages.length === 0) return;
    const clamped = Math.max(1, Math.min(pdfPages.length, nextPage));
    setCurrentPage(clamped);
    void publishBoardData({ type: "EVENT_BOARD_PAGE", pageNum: clamped });
  };

  const handleClearCanvas = () => {
    if (!canDraw) return;
    strokesByPageRef.current[currentPage] = [];
    textsByPageRef.current[currentPage] = [];
    redrawCanvas(currentPage);
    void publishBoardData({ type: "EVENT_BOARD_CLEAR", pageNum: currentPage });
  };

  const handleCommitCanvasText = () => {
    if (!pendingCanvasText) return;
    const clean = pendingCanvasText.value.trim();
    if (clean) {
      const item: BoardTextItem = {
        x: pendingCanvasText.x,
        y: pendingCanvasText.y,
        text: clean,
        color: penColor,
      };
      const list = textsByPageRef.current[currentPage] || [];
      textsByPageRef.current[currentPage] = [...list, item];
      redrawCanvas(currentPage);
      void publishBoardData({
        type: "EVENT_BOARD_TEXT",
        pageNum: currentPage,
        item,
      });
    }
    setPendingCanvasText(null);
  };

  const handleSaveSharedText = () => {
    const clean = draftSharedText.trim();
    setSharedBoardText(clean);
    if (clean) {
      setPdfPages([]);
      setPdfAspectRatio(null);
    }
    setShowTextNoteModal(false);
    void publishBoardData({ type: "EVENT_BOARD_SHARED_TEXT", text: clean });
    onNotify?.(
      clean
        ? `📄 ${t("ev_board_text_shared_toast", "Ortak çalışma metni tahtaya yansıtıldı.")}`
        : `🧹 ${t("ev_board_text_cleared_toast", "Ortak tahta metni temizlendi.")}`
    );
  };

  const handleToggleParticipantDraw = () => {
    if (!isHost) return;
    const next = !allowParticipantDraw;
    setAllowParticipantDraw(next);
    void publishBoardData({ type: "EVENT_BOARD_DRAW_PERM", allowed: next });
  };

  const handleToggleScreenShare = async () => {
    if (!canPublish) return;
    try {
      await localParticipant.setScreenShareEnabled(!isScreenShareEnabled);
    } catch {
      onNotify?.(t("ev_board_screen_err", "Ekran paylaşımı başlatılamadı veya iptal edildi."));
    }
  };

  // Pointer olayları (her zaman aynı stageRef kapsayıcısına normalize 0..1 koordinatlarla çizim ve lazer)
  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = (stageRef.current || e.currentTarget).getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDraw || isMagnifierActive) return;
    const pt = getNormalizedPoint(e);

    if (activeTool === "laser") {
      const laserHex = penColor.toLowerCase() === "#ef4444" ? "#ff1744" : penColor || "#ff1744";
      pushBoardLaserPoint(pt.x, pt.y, laserHex, true);
      lastLaserSendRef.current = Date.now();
      void publishBoardData(
        {
          type: "EVENT_BOARD_LASER",
          senderId: localParticipant?.identity || undefined,
          x: pt.x,
          y: pt.y,
          color: laserHex,
          ping: true,
        },
        true
      );
      return;
    }

    if (activeTool === "text") {
      setPendingCanvasText({ x: pt.x, y: pt.y, value: "" });
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    const stroke: BoardStroke = {
      tool: activeTool,
      color: penColor,
      width: activeTool === "eraser" ? 24 : activeTool === "highlighter" ? 18 : 3.5,
      points: [pt],
    };
    currentStrokeRef.current = stroke;
    const list = strokesByPageRef.current[currentPage] || [];
    strokesByPageRef.current[currentPage] = [...list, stroke];
    redrawCanvas(currentPage);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDraw || isMagnifierActive) return;
    const pt = getNormalizedPoint(e);

    if (activeTool === "laser") {
      const laserHex = penColor.toLowerCase() === "#ef4444" ? "#ff1744" : penColor || "#ff1744";
      pushBoardLaserPoint(pt.x, pt.y, laserHex, false);
      const now = Date.now();
      if (now - lastLaserSendRef.current > 32) {
        lastLaserSendRef.current = now;
        void publishBoardData(
          {
            type: "EVENT_BOARD_LASER",
            senderId: localParticipant?.identity || undefined,
            x: pt.x,
            y: pt.y,
            color: laserHex,
            ping: false,
          },
          false
        );
      }
      return;
    }

    if (!isDrawingRef.current || !currentStrokeRef.current) return;
    currentStrokeRef.current.points.push(pt);
    redrawCanvas(currentPage);
  };

  const handlePointerUp = () => {
    if (!isDrawingRef.current || !currentStrokeRef.current) return;
    isDrawingRef.current = false;
    const finished = currentStrokeRef.current;
    currentStrokeRef.current = null;
    void publishBoardData({
      type: "EVENT_BOARD_STROKE",
      pageNum: currentPage,
      stroke: finished,
    });
  };

  return (
    <div
      className={
        isBoardFullscreen
          ? "fixed inset-0 z-50 bg-slate-950 flex flex-col overflow-hidden"
          : `rounded-3xl border shadow-2xl overflow-hidden flex flex-col ${
              isDark
                ? "bg-slate-900/95 border-indigo-500/35"
                : "bg-white border-indigo-300 shadow-md"
            }`
      }
    >
      {/* TEK SATIRLIK KOMPAKT TAHTA ARAÇ ÇUBUĞU */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b shrink-0 ${
          isDark || isBoardFullscreen
            ? "bg-slate-950/95 border-slate-800"
            : "bg-slate-100 border-slate-300"
        }`}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Organizatör için PDF & Ortak Metin Yükleme */}
          {isHost && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                onChange={(e) => void handlePdfUpload(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploadingPdf}
                onClick={() => fileInputRef.current?.click()}
                title={t("ev_board_upload_pdf", "PDF Yükle")}
                className="px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold flex items-center gap-1 shadow-sm transition cursor-pointer disabled:opacity-60"
              >
                {uploadingPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileUp className="w-3.5 h-3.5" />
                )}
                <span>{t("ev_board_upload_pdf", "PDF Yükle")}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setDraftSharedText(sharedBoardText);
                  setShowTextNoteModal(true);
                }}
                title={t("ev_board_shared_text_btn", "Ortak Metin")}
                className={`px-2 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1 transition cursor-pointer ${
                  isDark || isBoardFullscreen
                    ? "bg-slate-900 hover:bg-slate-800 border-slate-700 text-emerald-300"
                    : "bg-white hover:bg-emerald-50 border-slate-300 text-emerald-800"
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">{t("ev_board_shared_text_btn", "Ortak Metin")}</span>
              </button>
            </>
          )}

          {/* Çizim Araçları (Host veya İzinli Katılımcı) */}
          {canDraw ? (
            <>
              <div
                className={`flex items-center p-0.5 rounded-xl border ${
                  isDark || isBoardFullscreen
                    ? "bg-slate-900 border-slate-800"
                    : "bg-white border-slate-300"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveTool("pen")}
                  title={t("ev_board_tool_pen", "Kalem")}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition ${
                    activeTool === "pen"
                      ? "bg-indigo-600 text-white"
                      : isDark || isBoardFullscreen
                      ? "text-slate-400 hover:text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span className="hidden 2xl:inline">{t("ev_board_tool_pen", "Kalem")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTool("highlighter")}
                  title={t("ev_board_tool_highlighter", "Fosforlu")}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition ${
                    activeTool === "highlighter"
                      ? "bg-amber-500 text-slate-950"
                      : isDark || isBoardFullscreen
                      ? "text-slate-400 hover:text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Highlighter className="w-3.5 h-3.5" />
                  <span className="hidden 2xl:inline">{t("ev_board_tool_highlighter", "Fosforlu")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTool("eraser")}
                  title={t("ev_board_tool_eraser", "Silgi")}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition ${
                    activeTool === "eraser"
                      ? "bg-slate-700 text-white"
                      : isDark || isBoardFullscreen
                      ? "text-slate-400 hover:text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Eraser className="w-3.5 h-3.5" />
                  <span className="hidden 2xl:inline">{t("ev_board_tool_eraser", "Silgi")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTool("text")}
                  title={t("ev_board_tool_text", "Metin")}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition ${
                    activeTool === "text"
                      ? "bg-emerald-600 text-white"
                      : isDark || isBoardFullscreen
                      ? "text-slate-400 hover:text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Type className="w-3.5 h-3.5" />
                  <span className="hidden 2xl:inline">{t("ev_board_tool_text", "Metin")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTool("laser")}
                  title={t("ev_board_tool_laser", "Lazer")}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition ${
                    activeTool === "laser"
                      ? "bg-rose-600 text-white"
                      : isDark || isBoardFullscreen
                      ? "text-slate-400 hover:text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span className="hidden 2xl:inline">{t("ev_board_tool_laser", "Lazer")}</span>
                </button>
              </div>

              {/* Renk Paleti */}
              <div className="flex items-center gap-1 px-1">
                {PEN_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setPenColor(hex)}
                    style={{ backgroundColor: hex }}
                    className={`w-3.5 h-3.5 rounded-full border transition cursor-pointer ${
                      penColor === hex
                        ? "border-white scale-125 ring-2 ring-indigo-400/60"
                        : "border-slate-500 opacity-80 hover:opacity-100"
                    }`}
                    aria-label={hex}
                  />
                ))}
              </div>

              <button
                type="button"
                onClick={handleClearCanvas}
                title={t("ev_board_clear", "Temizle")}
                className={`p-1.5 rounded-xl border transition cursor-pointer ${
                  isDark || isBoardFullscreen
                    ? "bg-slate-900 hover:bg-rose-950/60 border-slate-800 text-slate-400 hover:text-rose-300"
                    : "bg-white hover:bg-rose-50 border-slate-300 text-slate-600 hover:text-rose-600"
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          ) : (
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-[11px] font-semibold ${
                isDark || isBoardFullscreen
                  ? "bg-slate-900 border-slate-800 text-slate-400"
                  : "bg-white border-slate-300 text-slate-600"
              }`}
            >
              <Lock className="w-3 h-3" />
              <span>{t("ev_board_readonly", "İzleme Modu")}</span>
            </span>
          )}
        </div>

        {/* SAĞ: ZOOM, ORTAK ÇİZİM, EKRAN PAYLAŞIMI & TAM EKRAN */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Zoom Kontrolleri */}
          <div
            className={`flex items-center gap-0.5 px-1 py-0.5 rounded-xl border text-[11px] font-mono ${
              isDark || isBoardFullscreen
                ? "bg-slate-900 border-slate-800 text-slate-300"
                : "bg-white border-slate-300 text-slate-700"
            }`}
          >
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(75, z - 25))}
              className="p-1 hover:text-indigo-500 cursor-pointer"
              title="-25%"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(100)}
              className="px-1.5 hover:text-indigo-400 cursor-pointer"
              title="100%"
            >
              {zoom}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(250, z + 25))}
              className="p-1 hover:text-indigo-500 cursor-pointer"
              title="+25%"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* 2x Akıllı Büyüteç Anahtarı */}
          <button
            type="button"
            onClick={() => setIsMagnifierActive((prev) => !prev)}
            title="🔍 2x"
            className={`px-2 py-1.5 rounded-xl text-[11px] font-bold border flex items-center gap-1 transition cursor-pointer ${
              isMagnifierActive
                ? "bg-indigo-600 border-indigo-400 text-white shadow-md shadow-indigo-600/30"
                : isDark || isBoardFullscreen
                ? "bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300"
                : "bg-white hover:bg-slate-100 border-slate-300 text-slate-700"
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            <span className="font-mono text-[10px]">2x</span>
          </button>

          {isHost && (
            <>
              <button
                type="button"
                onClick={handleToggleParticipantDraw}
                title={
                  allowParticipantDraw
                    ? t("ev_board_collab_on", "Ortak Çizim")
                    : t("ev_board_collab_off", "Çizim İzni")
                }
                className={`px-2 py-1.5 rounded-xl text-[11px] font-bold border flex items-center gap-1 transition cursor-pointer ${
                  allowParticipantDraw
                    ? isDark || isBoardFullscreen
                      ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300"
                      : "bg-emerald-100 border-emerald-400 text-emerald-900"
                    : isDark || isBoardFullscreen
                    ? "bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300"
                    : "bg-white hover:bg-slate-100 border-slate-300 text-slate-700"
                }`}
              >
                {allowParticipantDraw ? (
                  <>
                    <Unlock className="w-3.5 h-3.5" />
                    <span className="hidden lg:inline">{t("ev_board_collab_on", "Ortak Çizim")}</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    <span className="hidden lg:inline">{t("ev_board_collab_off", "Çizim İzni")}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => void handleToggleScreenShare()}
                title={
                  isScreenShareEnabled
                    ? t("ev_board_screen_stop", "Durdur")
                    : t("ev_board_screen_share", "Ekran")
                }
                className={`px-2 py-1.5 rounded-xl text-[11px] font-bold border flex items-center gap-1 transition cursor-pointer ${
                  isScreenShareEnabled
                    ? "bg-rose-600 border-rose-500 text-white"
                    : isDark || isBoardFullscreen
                    ? "bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200"
                    : "bg-white hover:bg-slate-100 border-slate-300 text-slate-800"
                }`}
              >
                {isScreenShareEnabled ? (
                  <>
                    <MonitorOff className="w-3.5 h-3.5" />
                    <span className="hidden lg:inline">{t("ev_board_screen_stop", "Durdur")}</span>
                  </>
                ) : (
                  <>
                    <MonitorUp className="w-3.5 h-3.5 text-cyan-500" />
                    <span className="hidden lg:inline">{t("ev_board_screen_share", "Ekran")}</span>
                  </>
                )}
              </button>
            </>
          )}

          {/* TAM EKRAN / KÜÇÜLT ANAHTARI */}
          <button
            type="button"
            onClick={() => setIsBoardFullscreen((prev) => !prev)}
            title={
              isBoardFullscreen
                ? t("ev_board_exit_fullscreen", "Küçült")
                : t("ev_board_fullscreen", "Tam Ekran")
            }
            className={`px-2.5 py-1.5 rounded-xl text-[11px] font-black border flex items-center gap-1 transition cursor-pointer ${
              isBoardFullscreen
                ? "bg-indigo-600 hover:bg-indigo-500 border-indigo-400 text-white shadow-md"
                : isDark
                ? "bg-slate-900 hover:bg-slate-800 border-slate-700 text-indigo-300"
                : "bg-white hover:bg-indigo-50 border-indigo-300 text-indigo-700"
            }`}
          >
            {isBoardFullscreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                <span>{t("ev_board_exit_fullscreen", "Küçült")}</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" />
                <span>{t("ev_board_fullscreen", "Tam Ekran")}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* ANA TAHTA SAHNESİ: EKRAN PAYLAŞIMI VEYA PDF + ŞEFFAF ÇİZİM TUVALİ */}
      <div
        ref={viewportRef}
        className={`relative flex-1 w-full h-full bg-slate-950/90 overflow-auto p-3 sm:p-4 flex ${
          zoom > 100 ? "items-start justify-start" : "items-center justify-center"
        } ${isBoardFullscreen ? "min-h-0" : "min-h-[420px] max-h-[68vh]"}`}
      >
        {activeScreenTrack && isTrackReference(activeScreenTrack) ? (
          <div className="w-full space-y-2">
            <div className="flex items-center justify-between px-2 text-xs font-bold text-cyan-300">
              <span>
                {t("ev_board_live_screen", "🖥️ Canlı Ekran Paylaşımı")} ({activeScreenTrack.participant.name || t("ev_room_host", "Organizatör")})
              </span>
            </div>
            <div className="w-full rounded-2xl overflow-hidden border border-cyan-500/40 bg-black shadow-2xl">
              <VideoTrack
                trackRef={activeScreenTrack}
                className="w-full max-h-[540px] object-contain mx-auto"
              />
            </div>
          </div>
        ) : loadingPdf &&
          !(pdfPages.length > 0 && activeRemotePdfUrl === lastProcessedPdfUrlRef.current) ? (
          <div className="py-16 w-full flex flex-col items-center justify-center gap-3">
            <Loader2 className="w-7 h-7 text-indigo-400 animate-spin" />
            <p className="text-xs text-slate-400 font-semibold">
              {t("ev_board_pdf_preparing", "PDF sayfaları hazırlanıyor...")}
            </p>
          </div>
        ) : (
          (() => {
            const baseStageW = Math.max(280, Math.min(CANVAS_W, viewportWidth - 32));
            const effectiveAspect =
              pdfPages.length > 0 && pdfAspectRatio ? pdfAspectRatio : CANVAS_W / CANVAS_H;
            const scaledW = Math.round(baseStageW * (zoom / 100));
            const scaledH = Math.round(scaledW / effectiveAspect);

            return (
              <div
                ref={stageRef}
                className={`relative shrink-0 rounded-2xl overflow-hidden shadow-2xl border border-slate-700/80 bg-white select-none ${
                  zoom <= 100 ? "mx-auto" : ""
                }`}
                style={{
                  width: `${scaledW}px`,
                  height: `${scaledH}px`,
                }}
              >
                {/* Zemin: Yüklü PDF Sayfası, Ortak Metin veya Temiz Beyaz Akıllı Tahta */}
                {pdfPages.length > 0 && pdfPages[currentPage - 1] ? (
                  <img
                    key={activeRemotePdfUrl || pdfFilename || "ev-pdf"}
                    src={pdfPages[currentPage - 1]}
                    alt={`PDF Sayfa ${currentPage}`}
                    draggable={false}
                    className="w-full h-full block bg-white pointer-events-none select-none"
                  />
                ) : sharedBoardText ? (
                  <div className="w-full h-full bg-white p-6 sm:p-8 overflow-y-auto pointer-events-none select-none">
                    <p
                      className="text-slate-800 leading-relaxed whitespace-pre-wrap font-medium"
                      style={{ fontSize: `${Math.max(12, Math.round(15 * (zoom / 100)))}px` }}
                    >
                      {sharedBoardText}
                    </p>
                  </div>
                ) : (
              <div className="w-full h-full bg-white flex flex-col items-center justify-center text-slate-400 gap-2 pointer-events-none">
                <FileText className="w-10 h-10 text-slate-300" />
                <p className="text-xs sm:text-sm font-bold text-slate-500 px-4 text-center">
                  {isHost
                    ? t(
                        "ev_board_empty_host",
                        "Beyaz tahtaya doğrudan çizebilir, metin ekleyebilir veya yukarıdan PDF yükleyebilirsiniz"
                      )
                    : t(
                        "ev_board_empty_guest",
                        "Canlı Akıllı Tahta — Organizatörün çizimleri burada anlık görünür"
                      )}
                </p>
              </div>
            )}

            {/* Şeffaf HTML5 Çizim Katmanı */}
            <canvas
              ref={canvasRef}
              width={CANVAS_W}
              height={CANVAS_H}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
              className={`absolute inset-0 w-full h-full touch-none ${
                isMagnifierActive
                  ? "cursor-zoom-in"
                  : canDraw
                  ? activeTool === "text"
                    ? "cursor-text"
                    : activeTool === "laser"
                    ? "cursor-none"
                    : "cursor-crosshair"
                  : "pointer-events-none"
              }`}
            />

            {/* Tuval Üzeri Metin Ekleme Kutusu */}
            {pendingCanvasText && (
              <div
                className="absolute z-20 flex items-center gap-1 bg-white border-2 border-indigo-500 rounded-xl p-1 shadow-xl"
                style={{
                  left: `${Math.min(72, Math.max(2, pendingCanvasText.x * 100))}%`,
                  top: `${Math.min(82, Math.max(2, pendingCanvasText.y * 100))}%`,
                }}
              >
                <input
                  type="text"
                  autoFocus
                  value={pendingCanvasText.value}
                  onChange={(e) =>
                    setPendingCanvasText((prev) =>
                      prev ? { ...prev, value: e.target.value } : null
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleCommitCanvasText();
                    } else if (e.key === "Escape") {
                      setPendingCanvasText(null);
                    }
                  }}
                  placeholder={t("ev_board_type_placeholder", "Metin yaz...")}
                  className="px-2 py-1 text-xs font-bold text-slate-900 bg-transparent focus:outline-none w-36 sm:w-44"
                />
                <button
                  type="button"
                  onClick={handleCommitCanvasText}
                  className="p-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setPendingCanvasText(null)}
                  className="p-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Gerçekçi 3 Katmanlı Parlayan Lazer Noktası + Kuyruk İzi + Ping Halkası */}
            <LaserPointerOverlay
              trail={laserTrail}
              pings={laserPings}
              trailDurationMs={280}
              headFadeMs={1200}
              pingDurationMs={500}
              defaultColor="#ff1744"
            />

            {/* 2x Akıllı Büyüteç Merceği (pointer-events-none) */}
            <SmartMagnifierLens
              active={isMagnifierActive}
              stageRef={stageRef}
              drawingCanvasRef={canvasRef}
              onClose={() => setIsMagnifierActive(false)}
              lensSize={172}
              zoomFactor={2}
            />
          </div>
            );
          })()
        )}
      </div>

      {/* ALT PDF SAYFA GEZİNME ÇUBUĞU */}
      {pdfPages.length > 0 && !activeScreenTrack && (
        <div className="px-4 py-2 bg-slate-950/90 border-t border-slate-800 flex items-center justify-between gap-3 text-xs">
          <span className="text-slate-400 truncate max-w-[200px]">
            📄 {pdfFilename || t("ev_board_shared_pdf", "Paylaşılan PDF")}
          </span>

          <div className="flex items-center gap-2">
            {isHost ? (
              <>
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => handleChangePage(currentPage - 1)}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white font-bold flex items-center gap-1 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>{t("ev_room_prev", "Önceki")}</span>
                </button>
                <span className="font-mono font-bold text-slate-200 px-2">
                  {currentPage} / {pdfPages.length}
                </span>
                <button
                  type="button"
                  disabled={currentPage >= pdfPages.length}
                  onClick={() => handleChangePage(currentPage + 1)}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white font-bold flex items-center gap-1 cursor-pointer"
                >
                  <span>{t("ev_room_next", "Sonraki")}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </>
            ) : (
              <span className="font-mono font-bold text-slate-300">
                {t("ev_board_page_lbl", "Sayfa")} {currentPage} / {pdfPages.length}
              </span>
            )}
          </div>
        </div>
      )}
      {/* TAM EKRAN MODUNDA SAĞ ALT KOMPAKT DARALTILABİLİR MİNİ KAMERA ŞERİDİ */}
      {isBoardFullscreen && participants.length > 0 && (
        <div className="fixed bottom-4 right-4 z-[60] max-w-[92vw] rounded-2xl bg-slate-900/95 border border-slate-700/80 shadow-2xl backdrop-blur-md overflow-hidden">
          <button
            type="button"
            onClick={() => setCamerasCollapsed((prev) => !prev)}
            className="w-full px-3 py-1.5 flex items-center justify-between gap-3 text-[11px] font-bold text-slate-200 hover:bg-slate-800/80 transition cursor-pointer"
          >
            <span>
              📹 {t("ev_board_cameras_strip", "Kameralar")} ({participants.length})
            </span>
            {camerasCollapsed ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            )}
          </button>

          {!camerasCollapsed && (
            <div className="p-2 pt-1 flex items-center gap-2 overflow-x-auto max-w-[420px] sm:max-w-[540px]">
              {participants.map((p) => {
                const trackRef = cameraTrackByIdentity.get(p.identity);
                const speaking = p.isSpeaking;
                const isParticipantHost = Boolean(hostId && p.identity === hostId);
                return (
                  <div
                    key={`fs-cam-${p.identity}`}
                    className={`relative w-28 sm:w-32 aspect-video rounded-xl bg-slate-950 overflow-hidden border-2 shrink-0 ${
                      speaking
                        ? "border-emerald-400 ring-1 ring-emerald-400/50"
                        : "border-slate-800"
                    }`}
                  >
                    {trackRef && isTrackReference(trackRef) ? (
                      <VideoTrack trackRef={trackRef} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-slate-900 to-slate-950">
                        <span className="w-7 h-7 rounded-full bg-slate-800 border border-slate-700 text-indigo-300 text-xs font-black flex items-center justify-center">
                          {(p.name || p.identity || "K").slice(0, 1).toUpperCase()}
                        </span>
                      </div>
                    )}
                    <div className="absolute bottom-1 left-1 right-1 px-1.5 py-0.5 rounded bg-black/70 flex items-center justify-between gap-1">
                      <span className="text-[9px] font-bold text-white truncate flex items-center gap-1">
                        {isParticipantHost && <Crown className="w-2.5 h-2.5 text-amber-400 shrink-0" />}
                        <span className="truncate">{p.name || p.identity}</span>
                      </span>
                      {!p.isMicrophoneEnabled && (
                        <MicOff className="w-2.5 h-2.5 text-rose-400 shrink-0" />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ORTAK METİN EKLEME MODALI */}
      {showTextNoteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div
            className={`w-full max-w-lg rounded-3xl border p-5 space-y-4 shadow-2xl ${
              isDark
                ? "bg-slate-900 border-slate-700 text-slate-100"
                : "bg-white border-slate-300 text-slate-900"
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black flex items-center gap-2">
                <FileText className="w-4 h-4 text-emerald-500" />
                <span>{t("ev_board_shared_text_btn", "Ortak Metin")}</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowTextNoteModal(false)}
                className="p-1.5 rounded-lg opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              rows={6}
              value={draftSharedText}
              onChange={(e) => setDraftSharedText(e.target.value)}
              placeholder={t(
                "ev_board_shared_text_placeholder",
                "Tahtaya yansıtmak istediğiniz okuma parçasını, örnek cümleleri veya notları buraya yapıştırın..."
              )}
              className={`w-full px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm focus:outline-none focus:border-indigo-500 ${
                isDark
                  ? "bg-slate-950 border-slate-800 text-white placeholder-slate-500"
                  : "bg-slate-50 border-slate-300 text-slate-900 placeholder-slate-400"
              }`}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowTextNoteModal(false)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                  isDark ? "bg-slate-800 text-slate-300" : "bg-slate-200 text-slate-800"
                }`}
              >
                {t("ev_room_report_cancel", "Vazgeç")}
              </button>
              <button
                type="button"
                onClick={handleSaveSharedText}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black cursor-pointer"
              >
                {t("ev_board_apply_text", "Tahtaya Yansıt")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
