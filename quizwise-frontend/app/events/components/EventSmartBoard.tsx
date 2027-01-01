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
  Hand,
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
  Camera,
  GripVertical,
  Upload,
  PenTool,
  Shapes,
  Minus,
  Circle,
  Square,
  ArrowUpRight,
  Focus,
  StickyNote,
  EyeOff,
  LayoutGrid,
} from "lucide-react";
import { API_BASE } from "../../config";
import { useLanguage } from "../../context/LanguageContext";
import { useAppTheme } from "../../context/ThemeContext";
import LaserPointerOverlay, {
  type LaserPingItem,
  type LaserTrailPoint,
} from "../../components/shared/LaserPointerOverlay";
import BoardInteractiveStageOverlay from "../../classroom/board/components/BoardInteractiveStageOverlay";
import {
  BoardBackgroundLayer,
  BoardDiagramTemplateLayer,
} from "../../classroom/board/components/BoardSvgTemplates";
import {
  type BoardBackgroundType,
  type BoardTemplateType,
  type SpotlightState,
  type StickyNoteItem,
  type ClozeMaskItem,
  type PageStateMap,
  DEFAULT_SPOTLIGHT_STATE,
  getPageLayer,
} from "../../classroom/board/components/boardToolsTypes";
import {
  BOARD_FILE_ACCEPT,
  PPT_VIRTUAL_WIDTH,
  PPT_VIRTUAL_HEIGHT,
  DOC_VIRTUAL_WIDTH,
  DOC_VIRTUAL_MIN_HEIGHT,
  type BoardFileType,
  type PptSlideItem,
  type ExcelSheetData,
  detectBoardFileType,
  parseNonPdfBoardFile,
  UniversalFileStageContent,
} from "../../classroom/board/components/UniversalFileViewer";

const ALLOWED_EVENT_FILE_EXTENSIONS = [
  ".pdf",
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
  ".ppt",
  ".pptx",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
];

export interface EventSmartBoardProps {
  eventId: string;
  hostId?: string;
  isHost: boolean;
  canPublish: boolean;
  onNotify?: (msg: string) => void;
}

type ShapeTool = "line" | "circle" | "rect" | "arrow";
type BoardTool = "pan" | "pen" | "highlighter" | "eraser" | "text" | "laser" | ShapeTool;
type ToolbarDrawer = "none" | "color" | "shapes" | "helpers" | "templates";

interface BoardStroke {
  tool: "pen" | "highlighter" | "eraser" | ShapeTool;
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
  const [activeTool, setActiveTool] = useState<BoardTool>("pan");
  const [penColor, setPenColor] = useState<string>("#ef4444");
  const [zoom, setZoom] = useState<number>(100);
  const [isMagnifierActive, setIsMagnifierActive] = useState<boolean>(false);
  const [allowParticipantDraw, setAllowParticipantDraw] = useState<boolean>(false);

  // Evrensel Dosya (PDF, PowerPoint, Word, Excel) Durumları
  const [activeFileType, setActiveFileType] = useState<BoardFileType>("pdf");
  const [pdfPages, setPdfPages] = useState<string[]>([]);
  const [pdfAspectRatio, setPdfAspectRatio] = useState<number | null>(null);
  const [wordHtml, setWordHtml] = useState<string>("");
  const [excelSheets, setExcelSheets] = useState<string[]>([]);
  const [excelSheetsHtml, setExcelSheetsHtml] = useState<Record<string, string>>({});
  const [excelSheetsData, setExcelSheetsData] = useState<Record<string, ExcelSheetData>>({});
  const [activeExcelSheet, setActiveExcelSheet] = useState<string>("");
  const [isDocEditMode, setIsDocEditMode] = useState<boolean>(false);
  const [pptSlides, setPptSlides] = useState<PptSlideItem[]>([]);
  const [imageFileUrl, setImageFileUrl] = useState<string | null>(null);
  const [pdfFilename, setPdfFilename] = useState<string>("");
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [uploadingPdf, setUploadingPdf] = useState<boolean>(false);
  const [loadingPdf, setLoadingPdf] = useState<boolean>(false);
  const [pendingCanvasText, setPendingCanvasText] = useState<{ x: number; y: number; value: string } | null>(null);
  const [viewportWidth, setViewportWidth] = useState<number>(CANVAS_W);

  // Viewport & Stage referansları (gerçek zoom boyutlandırma ve kaydırma için)
  const boardRootRef = useRef<HTMLDivElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const [toolbarPos, setToolbarPos] = useState<{ x: number; y: number } | null>(null);
  const [isToolbarCollapsed, setIsToolbarCollapsed] = useState<boolean>(false);
  const [openDrawer, setOpenDrawer] = useState<ToolbarDrawer>("none");
  const isColorPopoverOpen = openDrawer === "color";
  const setIsColorPopoverOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    setOpenDrawer((prev) => {
      const target = typeof next === "function" ? next(prev === "color") : next;
      return target ? "color" : prev === "color" ? "none" : prev;
    });
  };
  const [boardBackground, setBoardBackground] = useState<BoardBackgroundType>("blank_light");
  const [boardTemplate, setBoardTemplate] = useState<BoardTemplateType>("none");
  const [spotlight, setSpotlight] = useState<SpotlightState>(DEFAULT_SPOTLIGHT_STATE);
  const [pageStateMap, setPageStateMap] = useState<PageStateMap>({});
  const [isClozeDrawMode, setIsClozeDrawMode] = useState<boolean>(false);
  const toolbarDragRef = useRef<{
    active: boolean;
    offsetX: number;
    offsetY: number;
  }>({ active: false, offsetX: 0, offsetY: 0 });
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const docScrollRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const panStartRef = useRef<{
    startX: number;
    startY: number;
    startScrollLeft: number;
    startScrollTop: number;
    targetEl: HTMLDivElement | null;
  }>({
    startX: 0,
    startY: 0,
    startScrollLeft: 0,
    startScrollTop: 0,
    targetEl: null,
  });
  const lastViewportSendRef = useRef<number>(0);
  const lastLoadedBoardPdfUrlRef = useRef<string>("");
  const lastProcessedPdfUrlRef = useRef<string>("");
  const lastLoadedBoardPdfVersionRef = useRef<string>("");
  const inFlightBoardPdfUrlRef = useRef<string>("");
  const [activeRemotePdfUrl, setActiveRemotePdfUrl] = useState<string>("");
  const pendingRemoteFileMetaRef = useRef<{
    fileName?: string;
    fileType?: BoardFileType;
    pageNum?: number;
    activeSheet?: string;
    version?: string;
  } | null>(null);
  const pdfPagesCountRef = useRef<number>(0);
  const hasLoadedFileContentRef = useRef<boolean>(false);
  const activeFileTypeRef = useRef<BoardFileType>("pdf");
  const activeExcelSheetRef = useRef<string>("");
  const onNotifyRef = useRef(onNotify);
  const tRef = useRef(t);
  pdfPagesCountRef.current = pdfPages.length;
  activeFileTypeRef.current = activeFileType;
  activeExcelSheetRef.current = activeExcelSheet;
  hasLoadedFileContentRef.current =
    activeFileType === "pdf"
      ? pdfPages.length > 0
      : activeFileType === "ppt"
      ? pptSlides.length > 0
      : activeFileType === "word"
      ? Boolean(wordHtml)
      : activeFileType === "excel"
      ? excelSheets.length > 0
      : Boolean(imageFileUrl);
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
      const last = s.points[s.points.length - 1];
      const x1 = first.x * canvas.width;
      const y1 = first.y * canvas.height;
      const x2 = last.x * canvas.width;
      const y2 = last.y * canvas.height;
      if (s.tool === "line") {
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      } else if (s.tool === "rect") {
        ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
      } else if (s.tool === "circle") {
        const cx = (x1 + x2) / 2;
        const cy = (y1 + y2) / 2;
        const rx = Math.max(2, Math.abs(x2 - x1) / 2);
        const ry = Math.max(2, Math.abs(y2 - y1) / 2);
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (s.tool === "arrow") {
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        const angle = Math.atan2(y2 - y1, x2 - x1);
        const headLen = Math.max(12, s.width * 4);
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
        ctx.stroke();
      } else {
        ctx.moveTo(x1, y1);
        for (let i = 1; i < s.points.length; i++) {
          ctx.lineTo(s.points[i].x * canvas.width, s.points[i].y * canvas.height);
        }
        if (s.points.length === 1) {
          ctx.lineTo(x1 + 0.5, y1 + 0.5);
        }
        ctx.stroke();
      }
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

  // Evrensel dosya temizleme yardımcısı
  const clearUploadedFileStates = useCallback(() => {
    pdfPagesCountRef.current = 0;
    hasLoadedFileContentRef.current = false;
    setPdfPages([]);
    setPdfAspectRatio(null);
    setWordHtml("");
    setExcelSheets([]);
    setExcelSheetsHtml({});
    setExcelSheetsData({});
    setActiveExcelSheet("");
    setIsDocEditMode(false);
    setPptSlides([]);
    setImageFileUrl(null);
    setActiveFileType("pdf");
  }, []);

  // ArrayBuffer'dan PDF sayfalarını DataURL olarak render et (idempotent koruma)
  const renderPdfBuffer = useCallback(async (buffer: ArrayBuffer, sourceUrl = "") => {
    if (
      sourceUrl &&
      sourceUrl === lastProcessedPdfUrlRef.current &&
      hasLoadedFileContentRef.current
    ) {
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

      const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
      const renderScale = Math.min(3, Math.max(2.2, 1.5 * dpr));

      for (let p = 1; p <= maxPages; p++) {
        const page = await pdfDoc.getPage(p);
        const viewport = page.getViewport({ scale: renderScale });
        if (firstRatio === null && viewport.width > 0 && viewport.height > 0) {
          firstRatio = viewport.width / viewport.height;
        }
        const offCanvas = document.createElement("canvas");
        offCanvas.width = Math.ceil(viewport.width);
        offCanvas.height = Math.ceil(viewport.height);
        const ctx = offCanvas.getContext("2d", { alpha: false });
        if (ctx) {
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, offCanvas.width, offCanvas.height);
          await page.render({ canvasContext: ctx, viewport }).promise;
          rendered.push(offCanvas.toDataURL("image/jpeg", 0.94));
        }
      }
      setActiveFileType("pdf");
      setWordHtml("");
      setExcelSheets([]);
      setExcelSheetsHtml({});
      setActiveExcelSheet("");
      setPptSlides([]);
      setImageFileUrl(null);
      pdfPagesCountRef.current = rendered.length;
      hasLoadedFileContentRef.current = rendered.length > 0;
      if (sourceUrl && rendered.length > 0) {
        lastProcessedPdfUrlRef.current = sourceUrl;
      }
      setPdfAspectRatio(firstRatio);
      setPdfPages(rendered);
    } catch (err) {
      console.warn("[EventSmartBoard] PDF render error:", err);
      onNotifyRef.current?.(tRef.current("ev_board_pdf_err", "Dosya işlenirken bir sorun oluştu."));
    } finally {
      setLoadingPdf(false);
    }
  }, []);

  // ArrayBuffer'dan PDF, PowerPoint, Word veya Excel dosyasını bellekte ayrıştırıp çiz (asla iframe indirme tetiklemez)
  const renderUniversalFileBuffer = useCallback(
    async (
      buffer: ArrayBuffer,
      fileName: string,
      sourceUrl = "",
      explicitType?: BoardFileType,
      targetSheet?: string,
      mimeType?: string
    ): Promise<string> => {
      if (
        sourceUrl &&
        sourceUrl === lastProcessedPdfUrlRef.current &&
        hasLoadedFileContentRef.current
      ) {
        return activeExcelSheetRef.current;
      }

      const resolvedType = explicitType || detectBoardFileType(fileName, mimeType);
      if (resolvedType === "pdf") {
        await renderPdfBuffer(buffer, sourceUrl);
        return "";
      }

      setLoadingPdf(true);
      try {
        const parsed = await parseNonPdfBoardFile(buffer, fileName, mimeType);
        setActiveFileType(parsed.fileType);
        pdfPagesCountRef.current = 0;
        setPdfPages([]);
        setPdfAspectRatio(null);
        setWordHtml(parsed.wordHtml || "");
        setExcelSheets(parsed.excelSheets || []);
        setExcelSheetsHtml(parsed.excelSheetsHtml || {});
        setExcelSheetsData(parsed.excelSheetsData || {});
        setIsDocEditMode(false);
        const resolvedSheet =
          targetSheet && (parsed.excelSheetsHtml?.[targetSheet] || parsed.excelSheetsData?.[targetSheet])
            ? targetSheet
            : parsed.excelSheets?.[0] || "";
        setActiveExcelSheet(resolvedSheet);
        setPptSlides(parsed.pptSlides || []);
        setImageFileUrl(parsed.imageDataUrl || null);
        hasLoadedFileContentRef.current = true;
        if (sourceUrl) {
          lastProcessedPdfUrlRef.current = sourceUrl;
        }
        return resolvedSheet;
      } catch (err) {
        console.warn("[EventSmartBoard] Universal file parse error:", err);
        onNotifyRef.current?.(tRef.current("ev_board_pdf_err", "Dosya işlenirken bir sorun oluştu."));
        return "";
      } finally {
        setLoadingPdf(false);
      }
    },
    [renderPdfBuffer]
  );

  // Backend'den kayıtlı tahta dosyasını çek (aynı URL/versiyon zaten yüklüyse ASLA tekrar fetch/render etme)
  const fetchRemoteBoardFile = useCallback(
    async (
      targetUrl: string,
      versionTag?: string,
      meta?: {
        fileName?: string;
        fileType?: BoardFileType;
        activeSheet?: string;
      }
    ) => {
      const cleanVersion = String(versionTag || "").trim();
      const url = targetUrl.trim();
      if (!url) return;

      // Aynı URL veya versiyon zaten işlendiyse kesinlikle tekrar yükleme / loadingPdf açma
      if (
        (url === lastProcessedPdfUrlRef.current && hasLoadedFileContentRef.current) ||
        (cleanVersion &&
          cleanVersion === lastLoadedBoardPdfVersionRef.current &&
          hasLoadedFileContentRef.current) ||
        (!cleanVersion &&
          lastProcessedPdfUrlRef.current !== "" &&
          hasLoadedFileContentRef.current) ||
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
          const headerType = res.headers.get("X-Board-File-Type") as BoardFileType | null;
          const headerExt = res.headers.get("X-Board-File-Ext") || "";
          const contentType = res.headers.get("content-type") || "";
          const resolvedName = meta?.fileName || `document${headerExt || ".pdf"}`;
          const resolvedType =
            meta?.fileType || headerType || detectBoardFileType(resolvedName, contentType);
          lastLoadedBoardPdfUrlRef.current = url;
          if (cleanVersion) {
            lastLoadedBoardPdfVersionRef.current = cleanVersion;
          }
          await renderUniversalFileBuffer(
            buf,
            resolvedName,
            url,
            resolvedType,
            meta?.activeSheet,
            contentType
          );
        }
      } catch {
      } finally {
        if (inFlightBoardPdfUrlRef.current === url) {
          inFlightBoardPdfUrlRef.current = "";
        }
      }
    },
    [renderUniversalFileBuffer]
  );

  const fetchRemoteBoardFileRef = useRef(fetchRemoteBoardFile);
  fetchRemoteBoardFileRef.current = fetchRemoteBoardFile;

  // İlk açılışta backend /board-state üzerinden mevcut tahta dosyasını tek sefer öğren
  useEffect(() => {
    let cancelled = false;
    const cleanBase = API_BASE.replace(/\/+$/, "");
    const loadInitialState = async () => {
      try {
        const res = await fetch(
          `${cleanBase}/api/v1/events/${encodeURIComponent(eventId)}/board-state`,
          { cache: "no-store" }
        );
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (!data?.has_file || !data?.file_url || cancelled) return;
        const rawUrl = String(data.file_url);
        const fullUrl = /^https?:\/\//i.test(rawUrl)
          ? rawUrl
          : `${cleanBase}${rawUrl.startsWith("/") ? "" : "/"}${rawUrl}`;
        const ver = data.version ? String(data.version) : "";
        pendingRemoteFileMetaRef.current = {
          fileName: data.filename || undefined,
          fileType: (data.file_type as BoardFileType) || undefined,
          pageNum: Number(data.page_num || 1),
          activeSheet: data.active_sheet || undefined,
          version: ver,
        };
        if (data.filename) setPdfFilename(String(data.filename));
        if (typeof data.page_num === "number" && data.page_num >= 1) {
          setCurrentPage(data.page_num);
        }
        setActiveRemotePdfUrl((prev) => (prev === fullUrl ? prev : fullUrl));
      } catch {}
    };
    void loadInitialState();
    return () => {
      cancelled = true;
    };
  }, [eventId]);

  // Yalnızca activeRemotePdfUrl değiştiğinde dosyayı indirip bellekte işle
  useEffect(() => {
    if (!activeRemotePdfUrl) return;
    if (
      activeRemotePdfUrl === lastProcessedPdfUrlRef.current &&
      hasLoadedFileContentRef.current
    ) {
      return;
    }
    const meta = pendingRemoteFileMetaRef.current;
    const qMatch = activeRemotePdfUrl.match(/[?&]v=([^&]+)/);
    const vTag = meta?.version || (qMatch ? decodeURIComponent(qMatch[1]) : "");
    void fetchRemoteBoardFileRef.current(activeRemotePdfUrl, vTag, {
      fileName: meta?.fileName,
      fileType: meta?.fileType,
      activeSheet: meta?.activeSheet,
    });
  }, [activeRemotePdfUrl]);

  // LiveKit DataChannel dinleyicisi (Dosya, sayfa, Excel sekmesi, çizim, lazer, temizleme, ortak çizim izni)
  useEffect(() => {
    if (!room) return;
    const handleData = (payload: Uint8Array, participant?: { identity?: string }) => {
      try {
        const msg = JSON.parse(new TextDecoder().decode(payload));
        if (!msg || typeof msg !== "object") return;
        const myIdentity = String(localParticipant?.identity || "").trim();
        const remoteSender = String(msg.senderId || participant?.identity || "").trim();

        if (msg.type === "FILE_UPDATED" || msg.type === "EVENT_BOARD_PDF") {
          const incomingVersion =
            msg.version !== undefined && msg.version !== null ? String(msg.version).trim() : "";
          const incomingPage = Math.max(1, Number(msg.pageNum || 1));
          const incomingName = String(
            msg.filename || msg.fileName || tRef.current("ev_board_shared_pdf", "Paylaşılan Dosya")
          );
          const incomingType = (msg.fileType as BoardFileType | undefined) ||
            detectBoardFileType(incomingName);
          const incomingSheet = typeof msg.activeSheet === "string" ? msg.activeSheet : undefined;
          const cleanBase = API_BASE.replace(/\/+$/, "");
          const rawUrl = String(msg.fileUrl || msg.pdfUrl || "").trim();
          const nextUrl = rawUrl
            ? /^https?:\/\//i.test(rawUrl)
              ? rawUrl
              : `${cleanBase}${rawUrl.startsWith("/") ? "" : "/"}${rawUrl}`
            : `${cleanBase}/api/v1/events/${encodeURIComponent(eventId)}/board-file${
                incomingVersion ? `?v=${encodeURIComponent(incomingVersion)}` : ""
              }`;

          // Aynı dosya URL/versiyonu zaten yüklüyse yeniden indirme/titreme yapma; yalnızca sayfa/sekme güncelle
          if (
            (nextUrl === lastProcessedPdfUrlRef.current ||
              (incomingVersion && incomingVersion === lastLoadedBoardPdfVersionRef.current)) &&
            hasLoadedFileContentRef.current
          ) {
            if (incomingPage !== currentPageRef.current) {
              setCurrentPage(incomingPage);
            }
            if (incomingSheet && incomingSheet !== activeExcelSheetRef.current) {
              setActiveExcelSheet(incomingSheet);
            }
            return;
          }

          pendingRemoteFileMetaRef.current = {
            fileName: incomingName,
            fileType: incomingType,
            pageNum: incomingPage,
            activeSheet: incomingSheet,
            version: incomingVersion,
          };
          setPdfFilename(incomingName);
          setCurrentPage(incomingPage);
          setActiveTool("pan");
          strokesByPageRef.current = {};
          setActiveRemotePdfUrl(nextUrl);
          onNotifyRef.current?.(
            tRef.current("ev_board_pdf_uploaded_ok", "📂 Dosya akıllı tahtaya yüklendi ve tüm katılımcılarla paylaşıldı.")
          );
        } else if (
          (msg.type === "EVENT_BOARD_PAGE" || msg.type === "PAGE_CHANGED") &&
          typeof msg.pageNum === "number"
        ) {
          setCurrentPage(Math.max(1, msg.pageNum));
        } else if (msg.type === "EVENT_BOARD_SHEET" && typeof msg.activeSheet === "string") {
          setActiveExcelSheet(msg.activeSheet);
        } else if (msg.type === "EVENT_BOARD_DOC_EDIT") {
          if (myIdentity && remoteSender && remoteSender === myIdentity) return;
          if (msg.docKind === "excel" && typeof msg.sheetName === "string") {
            const r = Number(msg.row);
            const c = Number(msg.col);
            const v = String(msg.value ?? "");
            setExcelSheetsData((prev) => {
              const sheet = prev[msg.sheetName];
              if (!sheet || !sheet.rows[r]) return prev;
              const nextRows = sheet.rows.map((rowArr, ri) =>
                ri === r ? rowArr.map((cell, ci) => (ci === c ? v : cell)) : rowArr
              );
              return { ...prev, [msg.sheetName]: { ...sheet, rows: nextRows } };
            });
          } else if (msg.docKind === "word" && typeof msg.html === "string") {
            setWordHtml(msg.html);
          } else if (msg.docKind === "ppt" && typeof msg.slideIndex === "number") {
            const sIdx = Number(msg.slideIndex);
            const tIdx = Number(msg.textIndex);
            const val = String(msg.value ?? "");
            setPptSlides((prev) =>
              prev.map((slide, si) => {
                if (si !== sIdx) return slide;
                if (tIdx === -1) return { ...slide, title: val };
                const nextBullets = [...slide.bullets];
                nextBullets[tIdx] = val;
                return { ...slide, bullets: nextBullets };
              })
            );
          }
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
          setPageStateMap((prev) => ({
            ...prev,
            [pg]: { stickyNotes: [], clozeMasks: [] },
          }));
          if (pg === currentPageRef.current) {
            redrawCanvas(pg);
          }
        } else if (msg.type === "EVENT_BOARD_SURFACE") {
          if (msg.background) setBoardBackground(msg.background as BoardBackgroundType);
          if (msg.template) setBoardTemplate(msg.template as BoardTemplateType);
        } else if (msg.type === "EVENT_BOARD_SPOTLIGHT" && msg.spotlight) {
          setSpotlight(msg.spotlight as SpotlightState);
        } else if (msg.type === "EVENT_BOARD_STICKY_UPDATE" && msg.note) {
          const pg = Number(msg.pageNum || currentPageRef.current || 1);
          const incoming = msg.note as StickyNoteItem;
          setPageStateMap((prev) => {
            const layer = getPageLayer(prev, pg);
            const exists = layer.stickyNotes.some((n) => n.id === incoming.id);
            const stickyNotes = exists
              ? layer.stickyNotes.map((n) => (n.id === incoming.id ? incoming : n))
              : [...layer.stickyNotes, incoming];
            return { ...prev, [pg]: { ...layer, stickyNotes } };
          });
        } else if (msg.type === "EVENT_BOARD_STICKY_DELETE" && msg.id) {
          const pg = Number(msg.pageNum || currentPageRef.current || 1);
          const delId = String(msg.id);
          setPageStateMap((prev) => {
            const layer = getPageLayer(prev, pg);
            return {
              ...prev,
              [pg]: { ...layer, stickyNotes: layer.stickyNotes.filter((n) => n.id !== delId) },
            };
          });
        } else if (msg.type === "EVENT_BOARD_CLOZE_ADD" && msg.mask) {
          const pg = Number(msg.pageNum || currentPageRef.current || 1);
          const incoming = msg.mask as ClozeMaskItem;
          setPageStateMap((prev) => {
            const layer = getPageLayer(prev, pg);
            if (layer.clozeMasks.some((m) => m.id === incoming.id)) return prev;
            return { ...prev, [pg]: { ...layer, clozeMasks: [...layer.clozeMasks, incoming] } };
          });
        } else if (msg.type === "EVENT_BOARD_CLOZE_TOGGLE" && msg.id) {
          const pg = Number(msg.pageNum || currentPageRef.current || 1);
          const tid = String(msg.id);
          setPageStateMap((prev) => {
            const layer = getPageLayer(prev, pg);
            return {
              ...prev,
              [pg]: {
                ...layer,
                clozeMasks: layer.clozeMasks.map((m) =>
                  m.id === tid ? { ...m, revealed: !m.revealed } : m
                ),
              },
            };
          });
        } else if (msg.type === "EVENT_BOARD_CLOZE_MOVE" && msg.mask) {
          const pg = Number(msg.pageNum || currentPageRef.current || 1);
          const incoming = msg.mask as ClozeMaskItem;
          setPageStateMap((prev) => {
            const layer = getPageLayer(prev, pg);
            return {
              ...prev,
              [pg]: {
                ...layer,
                clozeMasks: layer.clozeMasks.map((m) => (m.id === incoming.id ? incoming : m)),
              },
            };
          });
        } else if (msg.type === "EVENT_BOARD_CLOZE_DELETE" && msg.id) {
          const pg = Number(msg.pageNum || currentPageRef.current || 1);
          const delId = String(msg.id);
          setPageStateMap((prev) => {
            const layer = getPageLayer(prev, pg);
            return {
              ...prev,
              [pg]: { ...layer, clozeMasks: layer.clozeMasks.filter((m) => m.id !== delId) },
            };
          });
        } else if (msg.type === "EVENT_BOARD_TEXT" && msg.item) {
          const pg = Number(msg.pageNum || currentPageRef.current || 1);
          const list = textsByPageRef.current[pg] || [];
          textsByPageRef.current[pg] = [...list, msg.item as BoardTextItem];
          if (pg === currentPageRef.current) {
            redrawCanvas(pg);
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
        } else if (msg.type === "EVENT_BOARD_VIEWPORT") {
          if (myIdentity && remoteSender && remoteSender === myIdentity) return;
          const vp = viewportRef.current;
          if (!vp) return;
          const ratioX = typeof msg.scrollRatioX === "number" ? msg.scrollRatioX : null;
          const ratioY = typeof msg.scrollRatioY === "number" ? msg.scrollRatioY : null;
          if (ratioX !== null && Number.isFinite(ratioX)) {
            const maxX = Math.max(0, vp.scrollWidth - vp.clientWidth);
            vp.scrollLeft = Math.max(0, Math.min(maxX, ratioX * maxX));
          }
          if (ratioY !== null && Number.isFinite(ratioY)) {
            const maxY = Math.max(0, vp.scrollHeight - vp.clientHeight);
            vp.scrollTop = Math.max(0, Math.min(maxY, ratioY * maxY));
          }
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
  }, [room, eventId, localParticipant?.identity, redrawCanvas, pushBoardLaserPoint, clearUploadedFileStates]);

  // Organizatör Evrensel Dosya Yükleme (PDF, PowerPoint, Word, Excel)
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !isHost) return;
    const lowerName = file.name.toLowerCase();
    const isSupported = ALLOWED_EVENT_FILE_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
    if (!isSupported) {
      onNotify?.(
        t(
          "ev_board_only_pdf",
          "Desteklenen dosya türleri: PDF, DOC/DOCX, XLS/XLSX, PPT/PPTX, PNG/JPG/WEBP."
        )
      );
      return;
    }

    setUploadingPdf(true);
    try {
      const localBuffer = await file.arrayBuffer();
      const formData = new FormData();
      formData.append("file", file);

      const cleanBase = API_BASE.replace(/\/+$/, "");
      const res = await fetch(
        `${cleanBase}/api/v1/events/${encodeURIComponent(eventId)}/board-file`,
        {
          method: "POST",
          body: formData,
        }
      );

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        onNotify?.(errBody?.detail || t("ev_board_pdf_upload_err", "Dosya yüklenemedi."));
        return;
      }

      const data = await res.json();
      const uploadedVersion = String(data.version || Date.now());
      const rawServedUrl = String(
        data.file_url || data.pdf_url || `/api/v1/events/${encodeURIComponent(eventId)}/board-file?v=${encodeURIComponent(uploadedVersion)}`
      );
      const uploadedUrl = /^https?:\/\//i.test(rawServedUrl)
        ? rawServedUrl
        : `${cleanBase}${rawServedUrl.startsWith("/") ? "" : "/"}${rawServedUrl}`;
      const resolvedType: BoardFileType =
        (data.file_type as BoardFileType) || detectBoardFileType(file.name, file.type);
      const resolvedExt =
        data.file_ext || (file.name.includes(".") ? `.${file.name.split(".").pop()?.toLowerCase()}` : ".pdf");

      lastLoadedBoardPdfVersionRef.current = uploadedVersion;
      lastLoadedBoardPdfUrlRef.current = uploadedUrl;
      setPdfFilename(file.name);
      setCurrentPage(1);
      setActiveTool("pan");
      setIsMagnifierActive(false);
      strokesByPageRef.current = {};
      textsByPageRef.current = {};
      const resolvedSheet = await renderUniversalFileBuffer(
        localBuffer,
        file.name,
        uploadedUrl,
        resolvedType,
        undefined,
        file.type
      );
      pendingRemoteFileMetaRef.current = {
        fileName: file.name,
        fileType: resolvedType,
        pageNum: 1,
        activeSheet: resolvedSheet,
        version: uploadedVersion,
      };
      setActiveRemotePdfUrl(uploadedUrl);
      redrawCanvas(1);

      await publishBoardData({
        type: "FILE_UPDATED",
        version: uploadedVersion,
        fileUrl: rawServedUrl,
        pdfUrl: rawServedUrl,
        fileType: resolvedType,
        fileExt: resolvedExt,
        filename: file.name,
        fileName: file.name,
        pageNum: 1,
        activeSheet: resolvedSheet || undefined,
      });
      onNotify?.(
        t("ev_board_pdf_uploaded_ok", "📂 Dosya akıllı tahtaya yüklendi ve tüm katılımcılarla paylaşıldı.")
      );
    } catch {
      onNotify?.(t("ev_board_pdf_conn_err", "Dosya yüklenirken bağlantı hatası oluştu."));
    } finally {
      setUploadingPdf(false);
    }
  };

  const totalBoardPages = activeFileType === "ppt" ? pptSlides.length : pdfPages.length;

  const handleChangePage = useCallback(
    (nextPage: number) => {
      if (!isHost || totalBoardPages === 0) return;
      const clamped = Math.max(1, Math.min(totalBoardPages, nextPage));
      setCurrentPage(clamped);
      void publishBoardData({ type: "EVENT_BOARD_PAGE", pageNum: clamped }, true);
    },
    [isHost, totalBoardPages, publishBoardData]
  );

  // Klavye ok tuşlarıyla slayt / sayfa değiştirme (input/textarea odakta değilken)
  useEffect(() => {
    if (!isHost || totalBoardPages <= 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        handleChangePage(currentPage - 1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleChangePage(currentPage + 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isHost, totalBoardPages, currentPage, handleChangePage]);

  const handleSelectExcelSheet = (sheetName: string) => {
    if (!sheetName) return;
    setActiveExcelSheet(sheetName);
    if (isHost) {
      void publishBoardData({ type: "EVENT_BOARD_SHEET", activeSheet: sheetName });
    }
  };

  const handleExcelCellChange = (sheetName: string, row: number, col: number, value: string) => {
    setExcelSheetsData((prev) => {
      const sheet = prev[sheetName];
      if (!sheet || !sheet.rows[row]) return prev;
      const nextRows = sheet.rows.map((rArr, ri) =>
        ri === row ? rArr.map((cell, ci) => (ci === col ? value : cell)) : rArr
      );
      return { ...prev, [sheetName]: { ...sheet, rows: nextRows } };
    });
    void publishBoardData({
      type: "EVENT_BOARD_DOC_EDIT",
      docKind: "excel",
      senderId: localParticipant?.identity || undefined,
      sheetName,
      row,
      col,
      value,
    });
  };

  const handleWordHtmlChange = (html: string) => {
    setWordHtml(html);
    void publishBoardData({
      type: "EVENT_BOARD_DOC_EDIT",
      docKind: "word",
      senderId: localParticipant?.identity || undefined,
      html,
    });
  };

  const handlePptxTextChange = (slideIndex: number, textIndex: number, value: string) => {
    setPptSlides((prev) =>
      prev.map((slide, si) => {
        if (si !== slideIndex) return slide;
        if (textIndex === -1) return { ...slide, title: value };
        const nextBullets = [...slide.bullets];
        nextBullets[textIndex] = value;
        return { ...slide, bullets: nextBullets };
      })
    );
    void publishBoardData({
      type: "EVENT_BOARD_DOC_EDIT",
      docKind: "ppt",
      senderId: localParticipant?.identity || undefined,
      slideIndex,
      textIndex,
      value,
    });
  };

  const handleExportDoc = async () => {
    try {
      const baseName = (pdfFilename || "document").replace(/\.[^.]+$/, "");
      if (activeFileType === "excel" && excelSheets.length > 0) {
        const XLSX = await import("xlsx");
        const wb = XLSX.utils.book_new();
        for (const sName of excelSheets) {
          const rows = excelSheetsData[sName]?.rows || [];
          const ws = XLSX.utils.aoa_to_sheet(rows);
          XLSX.utils.book_append_sheet(wb, ws, sName.slice(0, 31));
        }
        XLSX.writeFile(wb, `${baseName}.xlsx`);
        return;
      }
      if (activeFileType === "word" && wordHtml) {
        const docBlob = new Blob(
          [`<html><head><meta charset="utf-8" /></head><body>${wordHtml}</body></html>`],
          { type: "application/msword" }
        );
        const url = URL.createObjectURL(docBlob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${baseName}.doc`;
        a.click();
        URL.revokeObjectURL(url);
        return;
      }
      if (activeRemotePdfUrl) {
        const a = document.createElement("a");
        a.href = activeRemotePdfUrl;
        a.download = pdfFilename || "document";
        a.click();
      }
    } catch {
      onNotify?.(t("ev_board_pdf_err", "Dosya dışa aktarılamadı."));
    }
  };

  const handleSnapshot = () => {
    try {
      const drawCanvas = canvasRef.current;
      if (!drawCanvas) return;
      const out = document.createElement("canvas");
      out.width = drawCanvas.width;
      out.height = drawCanvas.height;
      const ctx = out.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, out.width, out.height);
      const stageImg = stageRef.current?.querySelector("img") as HTMLImageElement | null;
      if (stageImg && stageImg.complete && stageImg.naturalWidth > 0) {
        ctx.drawImage(stageImg, 0, 0, out.width, out.height);
      }
      ctx.drawImage(drawCanvas, 0, 0, out.width, out.height);
      const link = document.createElement("a");
      link.download = `club-board-${eventId.slice(0, 8)}-p${currentPage}.png`;
      link.href = out.toDataURL("image/png");
      link.click();
    } catch {
      onNotify?.(t("ev_board_pdf_err", "Görüntü alınamadı."));
    }
  };

  const handleClearCanvas = () => {
    if (!canDraw) return;
    strokesByPageRef.current[currentPage] = [];
    textsByPageRef.current[currentPage] = [];
    setPageStateMap((prev) => ({
      ...prev,
      [currentPage]: { stickyNotes: [], clozeMasks: [] },
    }));
    redrawCanvas(currentPage);
    void publishBoardData({ type: "EVENT_BOARD_CLEAR", pageNum: currentPage });
  };

  const handleSetBoardBackground = (nextBg: BoardBackgroundType) => {
    setBoardBackground(nextBg);
    void publishBoardData({ type: "EVENT_BOARD_SURFACE", background: nextBg, template: boardTemplate });
  };

  const handleSetBoardTemplate = (nextTpl: BoardTemplateType) => {
    setBoardTemplate(nextTpl);
    void publishBoardData({ type: "EVENT_BOARD_SURFACE", background: boardBackground, template: nextTpl });
  };

  const handleSpotlightChange = (next: SpotlightState, reliable = false) => {
    setSpotlight(next);
    void publishBoardData({ type: "EVENT_BOARD_SPOTLIGHT", spotlight: next }, reliable);
  };

  const handleAddStickyNote = (color: StickyNoteItem["color"] = "yellow") => {
    if (!canDraw) return;
    const note: StickyNoteItem = {
      id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      x: 0.14 + Math.random() * 0.25,
      y: 0.14 + Math.random() * 0.25,
      text: "",
      color,
    };
    setPageStateMap((prev) => {
      const layer = getPageLayer(prev, currentPage);
      return { ...prev, [currentPage]: { ...layer, stickyNotes: [...layer.stickyNotes, note] } };
    });
    void publishBoardData({ type: "EVENT_BOARD_STICKY_UPDATE", pageNum: currentPage, note }, true);
  };

  const handleUpdateStickyNote = (note: StickyNoteItem, reliable = false) => {
    setPageStateMap((prev) => {
      const layer = getPageLayer(prev, currentPage);
      return {
        ...prev,
        [currentPage]: {
          ...layer,
          stickyNotes: layer.stickyNotes.map((n) => (n.id === note.id ? note : n)),
        },
      };
    });
    void publishBoardData({ type: "EVENT_BOARD_STICKY_UPDATE", pageNum: currentPage, note }, reliable);
  };

  const handleDeleteStickyNote = (id: string) => {
    setPageStateMap((prev) => {
      const layer = getPageLayer(prev, currentPage);
      return {
        ...prev,
        [currentPage]: { ...layer, stickyNotes: layer.stickyNotes.filter((n) => n.id !== id) },
      };
    });
    void publishBoardData({ type: "EVENT_BOARD_STICKY_DELETE", pageNum: currentPage, id }, true);
  };

  const handleAddClozeMask = (mask: ClozeMaskItem) => {
    setPageStateMap((prev) => {
      const layer = getPageLayer(prev, currentPage);
      return { ...prev, [currentPage]: { ...layer, clozeMasks: [...layer.clozeMasks, mask] } };
    });
    void publishBoardData({ type: "EVENT_BOARD_CLOZE_ADD", pageNum: currentPage, mask }, true);
  };

  const handleToggleClozeMask = (id: string) => {
    setPageStateMap((prev) => {
      const layer = getPageLayer(prev, currentPage);
      return {
        ...prev,
        [currentPage]: {
          ...layer,
          clozeMasks: layer.clozeMasks.map((m) => (m.id === id ? { ...m, revealed: !m.revealed } : m)),
        },
      };
    });
    void publishBoardData({ type: "EVENT_BOARD_CLOZE_TOGGLE", pageNum: currentPage, id }, true);
  };

  const handleMoveClozeMask = (mask: ClozeMaskItem, reliable = false) => {
    setPageStateMap((prev) => {
      const layer = getPageLayer(prev, currentPage);
      return {
        ...prev,
        [currentPage]: {
          ...layer,
          clozeMasks: layer.clozeMasks.map((m) => (m.id === mask.id ? mask : m)),
        },
      };
    });
    void publishBoardData({ type: "EVENT_BOARD_CLOZE_MOVE", pageNum: currentPage, mask }, reliable);
  };

  const handleDeleteClozeMask = (id: string) => {
    setPageStateMap((prev) => {
      const layer = getPageLayer(prev, currentPage);
      return {
        ...prev,
        [currentPage]: { ...layer, clozeMasks: layer.clozeMasks.filter((m) => m.id !== id) },
      };
    });
    void publishBoardData({ type: "EVENT_BOARD_CLOZE_DELETE", pageNum: currentPage, id }, true);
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

  const emitBoardViewport = useCallback(() => {
    if (!isHost) return;
    const now = Date.now();
    if (now - lastViewportSendRef.current < 80) return;
    const vp = viewportRef.current;
    if (!vp) return;
    const maxX = Math.max(1, vp.scrollWidth - vp.clientWidth);
    const maxY = Math.max(1, vp.scrollHeight - vp.clientHeight);
    const scrollRatioX = Math.max(0, Math.min(1, vp.scrollLeft / maxX));
    const scrollRatioY = Math.max(0, Math.min(1, vp.scrollTop / maxY));
    lastViewportSendRef.current = now;
    void publishBoardData(
      {
        type: "EVENT_BOARD_VIEWPORT",
        senderId: localParticipant?.identity || undefined,
        scrollRatioX,
        scrollRatioY,
      },
      false
    );
  }, [isHost, localParticipant?.identity, publishBoardData]);

  // El / Pan aracı ile sürükleyerek kaydırma (Drag-to-Scroll)
  const handlePanPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTool !== "pan" || isMagnifierActive) return;
    if ((e.target as HTMLElement).closest("button, input, select, a")) return;
    const vp = viewportRef.current;
    if (!vp) return;
    const docEl = docScrollRef.current;
    const useDocScroll =
      Boolean(docEl) &&
      docEl!.scrollHeight > docEl!.clientHeight + 2 &&
      vp.scrollHeight <= vp.clientHeight + 2 &&
      vp.scrollWidth <= vp.clientWidth + 2;
    const targetEl = useDocScroll ? docEl : vp;
    if (!targetEl) return;

    setIsPanning(true);
    panStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startScrollLeft: targetEl.scrollLeft,
      startScrollTop: targetEl.scrollTop,
      targetEl,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handlePanPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isPanning || activeTool !== "pan" || isMagnifierActive) return;
    const targetEl = panStartRef.current.targetEl || viewportRef.current;
    if (!targetEl) return;
    e.preventDefault();
    targetEl.scrollLeft = panStartRef.current.startScrollLeft - (e.clientX - panStartRef.current.startX);
    targetEl.scrollTop = panStartRef.current.startScrollTop - (e.clientY - panStartRef.current.startY);
    if (targetEl === viewportRef.current) {
      emitBoardViewport();
    }
  };

  const handlePanPointerUp = () => {
    if (isPanning) {
      setIsPanning(false);
      emitBoardViewport();
    }
  };

  useEffect(() => {
    if (!isPanning) return;
    const onWinUp = () => setIsPanning(false);
    window.addEventListener("pointerup", onWinUp);
    window.addEventListener("pointercancel", onWinUp);
    return () => {
      window.removeEventListener("pointerup", onWinUp);
      window.removeEventListener("pointercancel", onWinUp);
    };
  }, [isPanning]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDraw || isMagnifierActive || activeTool === "pan") return;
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
    if (!canDraw || isMagnifierActive || activeTool === "pan") return;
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
    const tool = currentStrokeRef.current.tool;
    if (tool === "line" || tool === "rect" || tool === "circle" || tool === "arrow") {
      currentStrokeRef.current.points = [currentStrokeRef.current.points[0], pt];
    } else {
      currentStrokeRef.current.points.push(pt);
    }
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

  const handleToolbarDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    const root = boardRootRef.current;
    const bar = toolbarRef.current;
    if (!root || !bar) return;
    if ((e.target as HTMLElement).closest("button")) return;
    const rootRect = root.getBoundingClientRect();
    const barRect = bar.getBoundingClientRect();
    toolbarDragRef.current = {
      active: true,
      offsetX: e.clientX - barRect.left,
      offsetY: e.clientY - barRect.top,
    };
    if (!toolbarPos) {
      setToolbarPos({
        x: Math.max(8, barRect.left - rootRect.left),
        y: Math.max(8, barRect.top - rootRect.top),
      });
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handleToolbarDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!toolbarDragRef.current.active) return;
    const root = boardRootRef.current;
    const bar = toolbarRef.current;
    if (!root || !bar) return;
    const rootRect = root.getBoundingClientRect();
    const barRect = bar.getBoundingClientRect();
    const maxX = Math.max(8, rootRect.width - barRect.width - 8);
    const maxY = Math.max(8, rootRect.height - barRect.height - 8);
    const nextX = Math.max(8, Math.min(maxX, e.clientX - rootRect.left - toolbarDragRef.current.offsetX));
    const nextY = Math.max(8, Math.min(maxY, e.clientY - rootRect.top - toolbarDragRef.current.offsetY));
    setToolbarPos({ x: Math.round(nextX), y: Math.round(nextY) });
  };

  const handleToolbarDragEnd = () => {
    toolbarDragRef.current.active = false;
  };

  return (
    <div
      ref={boardRootRef}
      className={
        isBoardFullscreen
          ? "fixed inset-0 z-50 bg-slate-950 flex flex-col h-full min-h-0 overflow-hidden"
          : `relative rounded-3xl border shadow-2xl overflow-hidden flex flex-col h-full min-h-0 ${
              isDark
                ? "bg-slate-900/95 border-indigo-500/35"
                : "bg-white border-indigo-300 shadow-md"
            }`
      }
    >
      {/* Gizli Evrensel Dosya Input */}
      {isHost && (
        <input
          ref={fileInputRef}
          type="file"
          accept={BOARD_FILE_ACCEPT}
          onChange={(e) => void handleFileUpload(e)}
          className="hidden"
        />
      )}

      {/* SOL DİKEY HAREKETLİ & DARALTILABİLİR YÜZEN ARAÇ ÇUBUĞU */}
      <div
        ref={toolbarRef}
        style={
          toolbarPos
            ? { left: `${toolbarPos.x}px`, top: `${toolbarPos.y}px` }
            : { left: "12px", top: "16px" }
        }
        className="absolute z-30 select-none"
      >
        <div
          className={`flex flex-col items-center gap-1 p-1.5 rounded-2xl border shadow-2xl backdrop-blur-md transition-colors ${
            isDark || isBoardFullscreen
              ? "bg-slate-950/90 border-slate-700/80 text-slate-200"
              : "bg-white/95 border-slate-300 text-slate-800"
          }`}
        >
          {/* Üst Sürükleme Tutamacı + Daralt/Genişlet */}
          <div
            onPointerDown={handleToolbarDragStart}
            onPointerMove={handleToolbarDragMove}
            onPointerUp={handleToolbarDragEnd}
            onPointerCancel={handleToolbarDragEnd}
            className="w-full flex items-center justify-center gap-0.5 cursor-grab active:cursor-grabbing py-0.5"
            title={t("ev_board_drag_toolbar", "Araç çubuğunu sürükle")}
          >
            <GripVertical className="w-3.5 h-3.5 text-slate-400" />
            <button
              type="button"
              onClick={() => {
                setIsToolbarCollapsed((prev) => !prev);
                setIsColorPopoverOpen(false);
              }}
              title={
                isToolbarCollapsed
                  ? t("ev_board_expand_toolbar", "Araç çubuğunu aç")
                  : t("ev_board_collapse_toolbar", "Araç çubuğunu daralt")
              }
              className={`p-0.5 rounded-md transition cursor-pointer ${
                isDark || isBoardFullscreen
                  ? "text-slate-400 hover:text-white hover:bg-slate-800"
                  : "text-slate-500 hover:text-slate-900 hover:bg-slate-200"
              }`}
            >
              {isToolbarCollapsed ? (
                <ChevronRight className="w-3 h-3" />
              ) : (
                <ChevronLeft className="w-3 h-3" />
              )}
            </button>
          </div>

          {!isToolbarCollapsed && (
            <div className="flex flex-col items-center gap-1 pt-0.5 border-t border-slate-700/40 w-full">
              {/* 1. Upload File */}
              {isHost && (
                <button
                  type="button"
                  disabled={uploadingPdf}
                  onClick={() => fileInputRef.current?.click()}
                  title={t("ev_board_upload_file", "Dosya Yükle")}
                  className="w-8 h-8 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white flex items-center justify-center shadow-sm transition cursor-pointer disabled:opacity-60"
                >
                  {uploadingPdf ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4" />
                  )}
                </button>
              )}

              {canDraw ? (
                <>
                  {/* 2. Hand / Pan */}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTool("pan");
                      setIsMagnifierActive(false);
                      setIsColorPopoverOpen(false);
                    }}
                    title={t("ev_board_tool_pan", "El Aracı / Dokümanı Kaydır (Pan)")}
                    className={`w-8 h-8 rounded-xl flex items-center justify-center cursor-pointer transition ${
                      activeTool === "pan"
                        ? "bg-sky-600 text-white shadow-sm shadow-sky-600/30"
                        : isDark || isBoardFullscreen
                        ? "text-slate-300 hover:bg-slate-800 hover:text-white"
                        : "text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                    }`}
                  >
                    <Hand className="w-4 h-4" />
                  </button>

                  {/* 3. Pen */}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTool("pen");
                      setIsColorPopoverOpen(false);
                    }}
                    title={t("ev_board_tool_pen", "Kalem")}
                    className={`w-8 h-8 rounded-xl flex items-center justify-center cursor-pointer transition ${
                      activeTool === "pen"
                        ? "bg-indigo-600 text-white shadow-sm"
                        : isDark || isBoardFullscreen
                        ? "text-slate-300 hover:bg-slate-800 hover:text-white"
                        : "text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                    }`}
                  >
                    <PenTool className="w-4 h-4" />
                  </button>

                  {/* 4. Highlighter */}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTool("highlighter");
                      setIsColorPopoverOpen(false);
                    }}
                    title={t("ev_board_tool_highlighter", "Fosforlu")}
                    className={`w-8 h-8 rounded-xl flex items-center justify-center cursor-pointer transition ${
                      activeTool === "highlighter"
                        ? "bg-amber-500 text-slate-950 shadow-sm"
                        : isDark || isBoardFullscreen
                        ? "text-slate-300 hover:bg-slate-800 hover:text-white"
                        : "text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                    }`}
                  >
                    <Highlighter className="w-4 h-4" />
                  </button>

                  {/* 5. Eraser */}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTool("eraser");
                      setIsColorPopoverOpen(false);
                    }}
                    title={t("ev_board_tool_eraser", "Silgi")}
                    className={`w-8 h-8 rounded-xl flex items-center justify-center cursor-pointer transition ${
                      activeTool === "eraser"
                        ? "bg-slate-700 text-white shadow-sm"
                        : isDark || isBoardFullscreen
                        ? "text-slate-300 hover:bg-slate-800 hover:text-white"
                        : "text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                    }`}
                  >
                    <Eraser className="w-4 h-4" />
                  </button>

                  {/* 6. Text */}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTool("text");
                      setIsColorPopoverOpen(false);
                    }}
                    title={t("ev_board_tool_text", "Metin")}
                    className={`w-8 h-8 rounded-xl flex items-center justify-center cursor-pointer transition ${
                      activeTool === "text"
                        ? "bg-emerald-600 text-white shadow-sm"
                        : isDark || isBoardFullscreen
                        ? "text-slate-300 hover:bg-slate-800 hover:text-white"
                        : "text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                    }`}
                  >
                    <Type className="w-4 h-4" />
                  </button>

                  {/* 7. Laser */}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTool("laser");
                      setIsColorPopoverOpen(false);
                    }}
                    title={t("ev_board_tool_laser", "Lazer")}
                    className={`w-8 h-8 rounded-xl flex items-center justify-center cursor-pointer transition ${
                      activeTool === "laser"
                        ? "bg-rose-600 text-white shadow-sm"
                        : isDark || isBoardFullscreen
                        ? "text-slate-300 hover:bg-slate-800 hover:text-white"
                        : "text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                    }`}
                  >
                    <Sparkles className="w-4 h-4" />
                  </button>

                  {/* 8. Renk Paleti (Sağa açılır pop-over) */}
                  <div className="relative flex items-center justify-center w-8 h-8">
                    <button
                      type="button"
                      onClick={() => setIsColorPopoverOpen((prev) => !prev)}
                      title={t("ev_board_color_palette", "Renk Seç")}
                      className={`w-7 h-7 rounded-full flex items-center justify-center border cursor-pointer transition ${
                        isColorPopoverOpen
                          ? "border-indigo-400 ring-2 ring-indigo-500/40"
                          : "border-slate-500/60 hover:border-white"
                      }`}
                    >
                      <span
                        className="w-4 h-4 rounded-full border border-white/60"
                        style={{ backgroundColor: penColor }}
                      />
                    </button>

                    {isColorPopoverOpen && (
                      <div
                        className={`absolute left-10 top-1/2 -translate-y-1/2 z-40 flex items-center gap-1.5 px-2 py-1.5 rounded-xl border shadow-2xl backdrop-blur-md ${
                          isDark || isBoardFullscreen
                            ? "bg-slate-950/95 border-slate-700"
                            : "bg-white/95 border-slate-300"
                        }`}
                      >
                        {PEN_COLORS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => {
                              setPenColor(hex);
                              setIsColorPopoverOpen(false);
                            }}
                            style={{ backgroundColor: hex }}
                            className={`w-5 h-5 rounded-full border transition cursor-pointer shrink-0 ${
                              penColor === hex
                                ? "border-white scale-110 ring-2 ring-indigo-400/70"
                                : "border-slate-500 opacity-85 hover:opacity-100"
                            }`}
                            aria-label={hex}
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  {/* 9. Şekiller Çekmecesi (Çizgi, Daire, Kare, Ok) */}
                  <div className="relative flex items-center justify-center w-8 h-8">
                    <button
                      type="button"
                      onClick={() => setOpenDrawer((p) => (p === "shapes" ? "none" : "shapes"))}
                      title={t("board_shapes_tool", "Şekiller")}
                      className={`w-8 h-8 rounded-xl flex items-center justify-center transition cursor-pointer ${
                        openDrawer === "shapes" ||
                        activeTool === "line" ||
                        activeTool === "circle" ||
                        activeTool === "rect" ||
                        activeTool === "arrow"
                          ? "bg-indigo-600 text-white shadow-sm"
                          : isDark || isBoardFullscreen
                          ? "text-slate-300 hover:bg-slate-800 hover:text-white"
                          : "text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                      }`}
                    >
                      <Shapes className="w-4 h-4" />
                    </button>
                    {openDrawer === "shapes" && (
                      <div
                        className={`absolute left-10 top-1/2 -translate-y-1/2 z-40 flex items-center gap-1 px-1.5 py-1.5 rounded-xl border shadow-2xl backdrop-blur-md ${
                          isDark || isBoardFullscreen
                            ? "bg-slate-950/95 border-slate-700"
                            : "bg-white/95 border-slate-300"
                        }`}
                      >
                        {([
                          { tool: "line", icon: Minus, label: "Çizgi" },
                          { tool: "circle", icon: Circle, label: "Daire" },
                          { tool: "rect", icon: Square, label: "Kare" },
                          { tool: "arrow", icon: ArrowUpRight, label: "Ok" },
                        ] as const).map(({ tool, icon: Icon, label }) => (
                          <button
                            key={tool}
                            type="button"
                            onClick={() => {
                              setActiveTool(tool);
                              setIsClozeDrawMode(false);
                              setOpenDrawer("none");
                            }}
                            title={label}
                            className={`w-7 h-7 rounded-lg flex items-center justify-center transition cursor-pointer ${
                              activeTool === tool
                                ? "bg-indigo-600 text-white"
                                : isDark || isBoardFullscreen
                                ? "text-slate-300 hover:bg-slate-800"
                                : "text-slate-700 hover:bg-slate-200"
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* 10. Odak & Yardımcılar Çekmecesi (Spotlight, Yapışkan Not, Cloze Mask) */}
                  <div className="relative flex items-center justify-center w-8 h-8">
                    <button
                      type="button"
                      onClick={() => setOpenDrawer((p) => (p === "helpers" ? "none" : "helpers"))}
                      title={t("board_tool_drawer_tooltip", "Araçlar: Odak, Not, Maske")}
                      className={`w-8 h-8 rounded-xl flex items-center justify-center transition cursor-pointer ${
                        openDrawer === "helpers" || spotlight.active || isClozeDrawMode
                          ? "bg-amber-500 text-slate-950 shadow-sm"
                          : isDark || isBoardFullscreen
                          ? "text-slate-300 hover:bg-slate-800 hover:text-white"
                          : "text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                      }`}
                    >
                      <Focus className="w-4 h-4" />
                    </button>
                    {openDrawer === "helpers" && (
                      <div
                        className={`absolute left-10 top-1/2 -translate-y-1/2 z-40 flex items-center gap-1 px-1.5 py-1.5 rounded-xl border shadow-2xl backdrop-blur-md whitespace-nowrap ${
                          isDark || isBoardFullscreen
                            ? "bg-slate-950/95 border-slate-700"
                            : "bg-white/95 border-slate-300"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            handleSpotlightChange({ ...spotlight, active: !spotlight.active }, true);
                            setOpenDrawer("none");
                          }}
                          title="Spotlight"
                          className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition ${
                            spotlight.active
                              ? "bg-amber-500 text-slate-950"
                              : isDark || isBoardFullscreen
                              ? "text-slate-200 hover:bg-slate-800"
                              : "text-slate-700 hover:bg-slate-200"
                          }`}
                        >
                          <Focus className="w-3.5 h-3.5" />
                          <span>Spotlight</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            handleAddStickyNote("yellow");
                            setOpenDrawer("none");
                          }}
                          title="Yapışkan Not"
                          className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition ${
                            isDark || isBoardFullscreen
                              ? "text-slate-200 hover:bg-slate-800"
                              : "text-slate-700 hover:bg-slate-200"
                          }`}
                        >
                          <StickyNote className="w-3.5 h-3.5 text-amber-400" />
                          <span>Not</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsClozeDrawMode((prev) => !prev);
                            setOpenDrawer("none");
                          }}
                          title="Kelime Gizle / Göster"
                          className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition ${
                            isClozeDrawMode
                              ? "bg-indigo-600 text-white"
                              : isDark || isBoardFullscreen
                              ? "text-slate-200 hover:bg-slate-800"
                              : "text-slate-700 hover:bg-slate-200"
                          }`}
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>Maske</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* 11. Zemin & Şablonlar Çekmecesi */}
                  <div className="relative flex items-center justify-center w-8 h-8">
                    <button
                      type="button"
                      onClick={() => setOpenDrawer((p) => (p === "templates" ? "none" : "templates"))}
                      title="Zemin & Şablonlar"
                      className={`w-8 h-8 rounded-xl flex items-center justify-center transition cursor-pointer ${
                        openDrawer === "templates" || boardTemplate !== "none" || boardBackground === "grid" || boardBackground === "handwriting"
                          ? "bg-emerald-600 text-white shadow-sm"
                          : isDark || isBoardFullscreen
                          ? "text-slate-300 hover:bg-slate-800 hover:text-white"
                          : "text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                      }`}
                    >
                      <LayoutGrid className="w-4 h-4" />
                    </button>
                    {openDrawer === "templates" && (
                      <div
                        className={`absolute left-10 top-1/2 -translate-y-1/2 z-40 p-2 rounded-xl border shadow-2xl backdrop-blur-md space-y-1.5 min-w-[180px] ${
                          isDark || isBoardFullscreen
                            ? "bg-slate-950/95 border-slate-700 text-slate-200"
                            : "bg-white/95 border-slate-300 text-slate-800"
                        }`}
                      >
                        <div className="grid grid-cols-2 gap-1 text-[10px] font-bold">
                          {([
                            { id: "blank_light", label: "Beyaz" },
                            { id: "blank_dark", label: "Koyu" },
                            { id: "grid", label: "Kareli" },
                            { id: "handwriting", label: "Çizgili" },
                          ] as const).map((bg) => (
                            <button
                              key={bg.id}
                              type="button"
                              onClick={() => {
                                handleSetBoardBackground(bg.id);
                                setOpenDrawer("none");
                              }}
                              className={`px-2 py-1 rounded-lg border cursor-pointer transition ${
                                boardBackground === bg.id
                                  ? "bg-emerald-600 border-emerald-500 text-white"
                                  : isDark || isBoardFullscreen
                                  ? "border-slate-700 hover:bg-slate-800"
                                  : "border-slate-300 hover:bg-slate-100"
                              }`}
                            >
                              {bg.label}
                            </button>
                          ))}
                        </div>
                        <div className="border-t border-slate-700/40 pt-1.5 grid grid-cols-2 gap-1 text-[10px] font-bold">
                          {([
                            { id: "none", label: "Şablon Yok" },
                            { id: "t_chart", label: "T-Chart" },
                            { id: "venn", label: "Venn" },
                            { id: "timeline", label: "Zaman Çizelgesi" },
                          ] as const).map((tpl) => (
                            <button
                              key={tpl.id}
                              type="button"
                              onClick={() => {
                                handleSetBoardTemplate(tpl.id);
                                setOpenDrawer("none");
                              }}
                              className={`px-2 py-1 rounded-lg border cursor-pointer transition ${
                                boardTemplate === tpl.id
                                  ? "bg-indigo-600 border-indigo-500 text-white"
                                  : isDark || isBoardFullscreen
                                  ? "border-slate-700 hover:bg-slate-800"
                                  : "border-slate-300 hover:bg-slate-100"
                              }`}
                            >
                              {tpl.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 12. Clear */}
                  <button
                    type="button"
                    onClick={() => {
                      handleClearCanvas();
                      setOpenDrawer("none");
                    }}
                    title={t("ev_board_clear", "Temizle")}
                    className={`w-8 h-8 rounded-xl flex items-center justify-center transition cursor-pointer ${
                      isDark || isBoardFullscreen
                        ? "text-slate-400 hover:bg-rose-950/60 hover:text-rose-300"
                        : "text-slate-600 hover:bg-rose-50 hover:text-rose-600"
                    }`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </>
              ) : (
                <div
                  title={t("ev_board_readonly", "İzleme Modu")}
                  className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                    isDark || isBoardFullscreen ? "text-slate-400" : "text-slate-500"
                  }`}
                >
                  <Lock className="w-3.5 h-3.5" />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* SAĞ ALT KOMPAKT GÖRÜNÜM & PAYLAŞIM KAPSÜLÜ */}
      <div
        className={`absolute bottom-3 right-3 z-30 flex items-center gap-1 px-2 py-1 rounded-2xl border shadow-2xl backdrop-blur-md ${
          isDark || isBoardFullscreen
            ? "bg-slate-950/85 border-slate-700/80 text-slate-200"
            : "bg-white/90 border-slate-300 text-slate-800"
        }`}
      >
        {/* Sayfa / Slayt Hızlı Geçişi (PPTX & PDF) */}
        {totalBoardPages > 1 && (
          <>
            <div className="flex items-center gap-0.5 text-[11px] font-mono shrink-0">
              {isHost ? (
                <>
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => handleChangePage(currentPage - 1)}
                    className="p-1 rounded-lg hover:bg-slate-800/50 hover:text-indigo-400 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                    title="←"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-1 tabular-nums whitespace-nowrap font-bold">
                    {currentPage} / {totalBoardPages}
                  </span>
                  <button
                    type="button"
                    disabled={currentPage >= totalBoardPages}
                    onClick={() => handleChangePage(currentPage + 1)}
                    className="p-1 rounded-lg hover:bg-slate-800/50 hover:text-indigo-400 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                    title="→"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <span className="px-1.5 tabular-nums whitespace-nowrap font-bold text-slate-400">
                  {currentPage} / {totalBoardPages}
                </span>
              )}
            </div>
            <div className="w-px h-4 bg-slate-600/50 mx-0.5" />
          </>
        )}

        {/* Zoom (- 100% +) */}
        <div className="flex items-center gap-0.5 text-[11px] font-mono shrink-0">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(75, z - 25))}
            className="p-1 rounded-lg hover:bg-slate-800/50 hover:text-indigo-400 cursor-pointer"
            title="-25%"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(100)}
            className="px-1 hover:text-indigo-400 cursor-pointer tabular-nums"
            title="100%"
          >
            {zoom}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(250, z + 25))}
            className="p-1 rounded-lg hover:bg-slate-800/50 hover:text-indigo-400 cursor-pointer"
            title="+25%"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="w-px h-4 bg-slate-600/50 mx-0.5" />

        <button
          type="button"
          onClick={handleSnapshot}
          title="Snapshot (PNG)"
          className="p-1.5 rounded-lg hover:bg-slate-800/50 hover:text-indigo-400 transition cursor-pointer shrink-0"
        >
          <Camera className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setIsMagnifierActive((prev) => !prev)}
          title="🔍 2x"
          className={`px-1.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-0.5 transition cursor-pointer shrink-0 ${
            isMagnifierActive
              ? "bg-indigo-600 text-white shadow-sm"
              : "hover:bg-slate-800/50 hover:text-indigo-400"
          }`}
        >
          <Search className="w-3.5 h-3.5" />
          <span className="font-mono">2x</span>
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
              className={`p-1.5 rounded-lg transition cursor-pointer shrink-0 ${
                allowParticipantDraw
                  ? "bg-emerald-500/25 text-emerald-400 border border-emerald-500/40"
                  : "hover:bg-slate-800/50 hover:text-indigo-400"
              }`}
            >
              {allowParticipantDraw ? (
                <Unlock className="w-3.5 h-3.5" />
              ) : (
                <Lock className="w-3.5 h-3.5" />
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
              className={`p-1.5 rounded-lg transition cursor-pointer shrink-0 ${
                isScreenShareEnabled
                  ? "bg-rose-600 text-white"
                  : "text-cyan-400 hover:bg-slate-800/50"
              }`}
            >
              {isScreenShareEnabled ? (
                <MonitorOff className="w-3.5 h-3.5" />
              ) : (
                <MonitorUp className="w-3.5 h-3.5" />
              )}
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => setIsBoardFullscreen((prev) => !prev)}
          title={
            isBoardFullscreen
              ? t("ev_board_exit_fullscreen", "Küçült")
              : t("ev_board_fullscreen", "Tam Ekran")
          }
          className={`p-1.5 rounded-lg transition cursor-pointer shrink-0 ${
            isBoardFullscreen
              ? "bg-indigo-600 text-white"
              : "text-indigo-400 hover:bg-slate-800/50"
          }`}
        >
          {isBoardFullscreen ? (
            <Minimize2 className="w-3.5 h-3.5" />
          ) : (
            <Maximize2 className="w-3.5 h-3.5" />
          )}
        </button>
      </div>

      {/* ANA TAHTA SAHNESİ: EKRAN PAYLAŞIMI VEYA PDF + ŞEFFAF ÇİZİM TUVALİ */}
      <div
        ref={viewportRef}
        onScroll={emitBoardViewport}
        onPointerDown={handlePanPointerDown}
        onPointerMove={handlePanPointerMove}
        onPointerUp={handlePanPointerUp}
        onPointerLeave={handlePanPointerUp}
        onPointerCancel={handlePanPointerUp}
        className={`relative flex-1 min-h-0 w-full bg-slate-950/90 overflow-auto p-3 sm:p-4 flex flex-col items-start justify-start ${
          isBoardFullscreen ? "" : "min-h-[460px] max-h-[calc(100vh-11rem)]"
        } ${
          activeTool === "pan" && !isMagnifierActive
            ? isPanning
              ? "cursor-grabbing select-none"
              : "cursor-grab select-none"
            : ""
        }`}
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
          !(hasLoadedFileContentRef.current && activeRemotePdfUrl === lastProcessedPdfUrlRef.current) ? (
          <div className="py-16 w-full flex flex-col items-center justify-center gap-3">
            <Loader2 className="w-7 h-7 text-indigo-400 animate-spin" />
            <p className="text-xs text-slate-400 font-semibold">
              {t("ev_board_pdf_preparing", "Dosya hazırlanıyor...")}
            </p>
          </div>
        ) : (
          (() => {
            const isPpt = activeFileType === "ppt" && pptSlides.length > 0;
            const isDocOrSheet =
              (activeFileType === "word" && Boolean(wordHtml)) ||
              (activeFileType === "excel" && excelSheets.length > 0);
            const isImage = activeFileType === "image" && Boolean(imageFileUrl);
            const baseStageW = isDocOrSheet
              ? Math.max(280, Math.min(DOC_VIRTUAL_WIDTH, viewportWidth - 32))
              : isPpt
              ? Math.max(280, Math.min(PPT_VIRTUAL_WIDTH, viewportWidth - 32))
              : Math.max(280, Math.min(CANVAS_W, viewportWidth - 32));
            const effectiveAspect = isPpt
              ? PPT_VIRTUAL_WIDTH / PPT_VIRTUAL_HEIGHT
              : isDocOrSheet
              ? DOC_VIRTUAL_WIDTH / DOC_VIRTUAL_MIN_HEIGHT
              : pdfPages.length > 0 && pdfAspectRatio
              ? pdfAspectRatio
              : CANVAS_W / CANVAS_H;
            const scaledW = Math.round(baseStageW * (zoom / 100));
            const scaledH = Math.round(scaledW / effectiveAspect);
            const pptScaleFactor = scaledW / PPT_VIRTUAL_WIDTH;
            const docScaleFactor = scaledW / DOC_VIRTUAL_WIDTH;

            return (
              <div
                ref={stageRef}
                data-document-stage="true"
                className={`relative shrink-0 rounded-2xl overflow-hidden shadow-2xl border border-slate-700/80 bg-white opacity-100 select-none ${
                  zoom <= 100 ? "mx-auto" : ""
                }`}
                style={{
                  width: `${scaledW}px`,
                  height: `${scaledH}px`,
                }}
              >
                {/* Zemin: Yüklü PDF, PowerPoint, Word, Excel, Görsel veya Temiz Beyaz Akıllı Tahta */}
                {isPpt ? (
                  <div
                    key={activeRemotePdfUrl || pdfFilename || "ev-ppt"}
                    className={`w-full h-full overflow-hidden select-none ${
                      isDocEditMode ? "pointer-events-auto" : "pointer-events-none"
                    }`}
                  >
                    <div
                      style={{
                        width: PPT_VIRTUAL_WIDTH,
                        height: PPT_VIRTUAL_HEIGHT,
                        transform: `scale(${pptScaleFactor})`,
                        transformOrigin: "top left",
                      }}
                    >
                      <UniversalFileStageContent
                        fileType="ppt"
                        fileName={pdfFilename || "Sunum"}
                        wordHtml=""
                        excelSheets={[]}
                        excelSheetsHtml={{}}
                        activeExcelSheet=""
                        onSelectExcelSheet={handleSelectExcelSheet}
                        pptSlides={pptSlides}
                        currentPage={currentPage}
                        onChangePage={isHost ? handleChangePage : undefined}
                        imageUrl={null}
                        isTeacher={isHost}
                        canEditDoc={canDraw}
                        isDocEditMode={isDocEditMode}
                        onToggleDocEditMode={() => setIsDocEditMode((prev) => !prev)}
                        onExportDoc={() => void handleExportDoc()}
                        onPptxTextChange={handlePptxTextChange}
                      />
                    </div>
                  </div>
                ) : isDocOrSheet ? (
                  <div
                    ref={docScrollRef}
                    key={activeRemotePdfUrl || pdfFilename || "ev-doc"}
                    className="w-full h-full overflow-y-auto overflow-x-hidden bg-white select-none"
                  >
                    <div
                      style={{
                        width: DOC_VIRTUAL_WIDTH,
                        minHeight: DOC_VIRTUAL_MIN_HEIGHT,
                        transform: `scale(${docScaleFactor})`,
                        transformOrigin: "top left",
                      }}
                    >
                      <UniversalFileStageContent
                        fileType={activeFileType}
                        fileName={pdfFilename || t("ev_board_default_doc", "Doküman")}
                        wordHtml={wordHtml}
                        excelSheets={excelSheets}
                        excelSheetsHtml={excelSheetsHtml}
                        excelSheetsData={excelSheetsData}
                        activeExcelSheet={activeExcelSheet}
                        onSelectExcelSheet={handleSelectExcelSheet}
                        pptSlides={[]}
                        currentPage={currentPage}
                        imageUrl={imageFileUrl}
                        isTeacher={isHost}
                        canEditDoc={canDraw}
                        isDocEditMode={isDocEditMode}
                        onToggleDocEditMode={() => setIsDocEditMode((prev) => !prev)}
                        onExportDoc={() => void handleExportDoc()}
                        onExcelCellChange={handleExcelCellChange}
                        onWordHtmlChange={handleWordHtmlChange}
                      />
                    </div>
                  </div>
                ) : isImage ? (
                  <div
                    key={activeRemotePdfUrl || pdfFilename || "ev-img"}
                    className="w-full h-full bg-slate-950 flex items-center justify-center overflow-hidden pointer-events-none select-none"
                  >
                    <UniversalFileStageContent
                      fileType="image"
                      fileName={pdfFilename || "Görsel"}
                      wordHtml=""
                      excelSheets={[]}
                      excelSheetsHtml={{}}
                      activeExcelSheet=""
                      onSelectExcelSheet={handleSelectExcelSheet}
                      pptSlides={[]}
                      currentPage={1}
                      imageUrl={imageFileUrl}
                      isTeacher={isHost}
                    />
                  </div>
                ) : pdfPages.length > 0 && pdfPages[currentPage - 1] ? (
                  <img
                    key={activeRemotePdfUrl || pdfFilename || "ev-pdf"}
                    src={pdfPages[currentPage - 1]}
                    alt={`${t("ev_board_pdf_page", "PDF Sayfa")} ${currentPage}`}
                    draggable={false}
                    className="w-full h-full block bg-white opacity-100 pointer-events-none select-none"
                  />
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
                  : !canDraw || activeTool === "pan" || (isDocEditMode && (isDocOrSheet || isPpt))
                  ? "pointer-events-none"
                  : activeTool === "text"
                  ? "cursor-text"
                  : activeTool === "laser"
                  ? "cursor-none"
                  : "cursor-crosshair"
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

            {/* Zemin & Diyagram Şablon Katmanları */}
            <BoardBackgroundLayer
              background={boardBackground}
              hasPdf={hasLoadedFileContentRef.current}
            />
            <BoardDiagramTemplateLayer
              template={boardTemplate}
              isDarkSurface={boardBackground === "blank_dark"}
            />

            {/* Şeffaf Ufak Lazer Dairesi + 320ms Yumuşak Işın İzi */}
            <LaserPointerOverlay
              trail={laserTrail}
              pings={laserPings}
              trailDurationMs={320}
              headFadeMs={1200}
              pingDurationMs={500}
              defaultColor="#EF4444"
            />

            {/* Ortak Etkileşimli Sahne Katmanı (Spotlight, Yapışkan Not, Cloze Mask, 2x Büyüteç) */}
            <BoardInteractiveStageOverlay
              stageRef={stageRef}
              drawingCanvasRef={canvasRef}
              isTeacher={canDraw}
              isClozeDrawMode={isClozeDrawMode}
              isMagnifierActive={isMagnifierActive}
              onCloseMagnifier={() => setIsMagnifierActive(false)}
              spotlight={spotlight}
              onSpotlightChange={handleSpotlightChange}
              pageLayer={getPageLayer(pageStateMap, currentPage)}
              onUpdateStickyNote={handleUpdateStickyNote}
              onDeleteStickyNote={handleDeleteStickyNote}
              onAddClozeMask={handleAddClozeMask}
              onToggleClozeMask={handleToggleClozeMask}
              onMoveClozeMask={handleMoveClozeMask}
              onDeleteClozeMask={handleDeleteClozeMask}
            />
          </div>
            );
          })()
        )}
      </div>

      {/* ALT DOSYA / SLAYT / SAYFA / EXCEL SEKME GEZİNME ÇUBUĞU */}
      {(totalBoardPages > 0 ||
        (activeFileType === "word" && Boolean(wordHtml)) ||
        (activeFileType === "excel" && excelSheets.length > 0)) &&
        !activeScreenTrack && (
        <div className="px-4 py-2 bg-slate-950/90 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-slate-300 font-semibold truncate max-w-[240px]">
            {activeFileType === "ppt"
              ? "📊"
              : activeFileType === "word"
              ? "📝"
              : activeFileType === "excel"
              ? "📈"
              : "📄"}{" "}
            {pdfFilename || t("ev_board_shared_pdf", "Paylaşılan Dosya")}
          </span>

          {/* Excel Sekme Seçici */}
          {activeFileType === "excel" && excelSheets.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {excelSheets.map((sheetName) => {
                const isSel = sheetName === (activeExcelSheet || excelSheets[0]);
                return (
                  <button
                    key={sheetName}
                    type="button"
                    disabled={!isHost}
                    onClick={() => handleSelectExcelSheet(sheetName)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
                      isSel
                        ? "bg-emerald-600 border-emerald-400 text-white"
                        : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                    } ${isHost ? "cursor-pointer" : "cursor-default opacity-80"}`}
                  >
                    {sheetName}
                  </button>
                );
              })}
            </div>
          )}

          {/* PDF Sayfa / PowerPoint Slayt Gezinme */}
          {totalBoardPages > 0 && (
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
                    {currentPage} / {totalBoardPages}
                  </span>
                  <button
                    type="button"
                    disabled={currentPage >= totalBoardPages}
                    onClick={() => handleChangePage(currentPage + 1)}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <span>{t("ev_room_next", "Sonraki")}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <span className="font-mono font-bold text-slate-300">
                  {t("ev_board_page_lbl", "Sayfa")} {currentPage} / {totalBoardPages}
                </span>
              )}
            </div>
          )}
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
    </div>
  );
}
