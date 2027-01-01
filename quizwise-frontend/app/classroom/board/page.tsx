"use client";

import React, { useState, useEffect, useRef, useCallback, Suspense } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Maximize2,
  Minimize2,
  Minus,
  FileText,
  Upload,
  Timer,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Highlighter,
  PenTool,
  Pencil,
  Eraser,
  Trash2,
  Hand,
  Check,
  Mic,
  MicOff,
  Video,
  VideoOff,
  Monitor,
  MonitorUp,
  AlertCircle,
  Send,
  Square,
  Circle,
  Ruler,
  ChevronDown,
  ChevronUp,
  Power,
  ArrowUpRight,
  Type,
  Camera,
  Crosshair,
  Download,
  Paperclip,
  BookOpen,
  Plus,
  Loader2,
  CheckCircle2,
  Flashlight,
  Search,
  Eye,
  LayoutGrid,
  Bookmark,
  StickyNote,
  Lock,
  Undo2,
  FolderOpen,
  CreditCard,
  GripHorizontal,
  GripVertical,
  Image as ImageIcon,
} from "lucide-react";
import BoardTimer from "./components/BoardTimer";
import {
  type BoardBackgroundType,
  type BoardTemplateType,
  type StickyNoteColor,
  type StickyNoteItem,
  type ClozeMaskItem,
  type SpotlightState,
  type CapturedTermItem,
  type PageStateMap,
  DEFAULT_SPOTLIGHT_STATE,
  createEmptyPageLayer,
  getPageLayer,
} from "./components/boardToolsTypes";
import {
  BoardBackgroundLayer,
  BoardDiagramTemplateLayer,
} from "./components/BoardSvgTemplates";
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
  buildExcelWorkbookBlob,
  buildPptxWithEditsBlob,
  buildWordDocBlob,
  exportExcelWorkbookToFile,
  exportWordHtmlToFile,
  exportPptxWithEditsToFile,
  drawDocumentDomFallbackToCanvas,
  UniversalFileStageContent,
} from "./components/UniversalFileViewer";
import BoardInteractiveStageOverlay from "./components/BoardInteractiveStageOverlay";

const FloatingRuler = dynamic(
  () => import("./components/BoardFloatingTools").then((m) => m.FloatingRuler),
  { ssr: false }
);
const LiveTermCatcherPanel = dynamic(
  () => import("./components/BoardFloatingTools").then((m) => m.LiveTermCatcherPanel),
  { ssr: false }
);
import SendMaterialModal, {
  type SharedMaterialPayload,
  type SharedDeckPayload,
} from "../../components/classroom/SendMaterialModal";
import ClassLiveQRModal from "../../components/classroom/ClassLiveQRModal";
import ClassCheckoutModal from "../../components/classroom/ClassCheckoutModal";
import {
  LiveKitBoardProvider,
  MobileLiveVideoStrip,
  TeamsParticipantGallery,
  useLiveKitBoard,
  type RaisedHandEntry,
} from "../../components/board/LiveKitClassroomStage";
import {
  useVideoDockPosition,
  getDockContainerFlexClass,
  VideoDockSplitter,
  CollapsedVideoPanelPill,
} from "../../components/board/useVideoDockPosition";
import { API_BASE } from "../../config";
import { useAuth, getAuthToken } from "../../context/AuthContext";
import { useProfile } from "../../context/ProfileContext";
import { useLanguage } from "../../context/LanguageContext";
import LaserPointerOverlay, {
  type LaserPingItem,
} from "../../components/shared/LaserPointerOverlay";
import {
  useBoardRealtimeSync,
  BoardStrokeEvent,
  BoardShapeEvent,
  BoardTextEvent,
  BoardPdfStateEvent,
} from "../../hooks/useBoardRealtimeSync";

export type BoardDrawingTool =
  | "pan"
  | "none"
  | "highlighter"
  | "pen_red"
  | "pen_blue"
  | "eraser"
  | "line"
  | "circle"
  | "rect"
  | "arrow"
  | "laser"
  | "text"
  | "cloze";

export interface BoardTerm {
  id?: string;
  word: string;
  phonetic?: string;
  academic_definition?: string;
  turkish_meaning?: string;
  example?: string;
  category?: string;
}

interface DrawAction {
  strokeId: string;
  kind: "freehand" | "shape" | "text";
  tool: BoardDrawingTool;
  color: string;
  lineWidthRatio: number;
  pageNum: number;
  authorRole?: "teacher" | "student";
  authorIdentity?: string;
  authorName?: string;
  points?: Array<{ x: number; y: number }>;
  start?: { x: number; y: number };
  end?: { x: number; y: number };
  text?: string;
  x?: number;
  y?: number;
}

function SmartBoardConsoleContent() {
  const { t } = useLanguage();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isLoading: authLoading, openAuthModal } = useAuth();
  const { userProfile } = useProfile();

  // Yalnızca URL'deki classId kullanılır (asla sessionId veya sahte oda kullanılmaz)
  const roomKey = (searchParams.get("classId") || "").trim();
  const effectiveUserId = user?.id || userProfile?.id || "";

  const [verifiedRole, setVerifiedRole] = useState<"teacher" | "student" | null>(null);
  const [initialAccessResolved, setInitialAccessResolved] = useState<boolean>(false);
  const [isLessonCompletedOnEntry, setIsLessonCompletedOnEntry] = useState<boolean>(false);
  const [showBoardPaymentModal, setShowBoardPaymentModal] = useState<boolean>(false);
  const [accessWarning, setAccessWarning] = useState<{
    message: string;
    inviteSlug?: string | null;
    requiresPayment?: boolean;
    className?: string | null;
    teacherName?: string | null;
    price?: number;
    monthlyPrice?: number;
    currency?: string;
    billingModel?: string;
  } | null>(null);
  const [showConnectingBadge, setShowConnectingBadge] = useState(false);
  const [verifyRetryKey, setVerifyRetryKey] = useState(0);

  // Öğrenci / ödeme kapısı erişim doğrulaması
  useEffect(() => {
    if (!roomKey || authLoading) return;
    let cancelled = false;
    setShowConnectingBadge(false);
    setInitialAccessResolved(false);

    const badgeTimer = setTimeout(() => {
      if (!cancelled) {
        setShowConnectingBadge(true);
      }
    }, 10000);

    const checkAccessWithRetry = async () => {
      const MAX_ATTEMPTS = 10;
      try {
        for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
          if (cancelled) return;
          const controller = new AbortController();
          const reqTimeout = setTimeout(() => controller.abort(), 8000);
          try {
            const res = await fetch(
              `${API_BASE}/api/v1/classroom/classes/${encodeURIComponent(
                roomKey
              )}/verify-access?user_id=${encodeURIComponent(effectiveUserId)}`,
              { cache: "no-store", signal: controller.signal }
            );
            clearTimeout(reqTimeout);

            if (res.ok) {
              const data = await res.json();
              if (cancelled) return;

              if (
                !isRoleParamTeacher &&
                (data?.status === "completed" || data?.session_status === "completed")
              ) {
                clearTimeout(badgeTimer);
                try {
                  localStorage.removeItem("vocaship_active_class");
                  sessionStorage.removeItem("vocaship_active_class");
                  localStorage.removeItem("vocaship_live_session");
                  window.dispatchEvent(new Event("vocaship_active_class_change"));
                } catch {}
                setShowConnectingBadge(false);
                setAccessWarning(null);
                setIsLessonCompletedOnEntry(true);
                setInitialAccessResolved(true);
                return;
              }

              if (data?.allowed === true) {
                clearTimeout(badgeTimer);
                if (data?.role === "teacher" || data?.role === "student") {
                  setVerifiedRole(data.role);
                }
                setShowConnectingBadge(false);
                setAccessWarning(null);
                setInitialAccessResolved(true);
                return;
              }

              if (data?.requires_payment === true) {
                clearTimeout(badgeTimer);
                setShowConnectingBadge(false);
                setVerifiedRole("student");
                setAccessWarning({
                  message: t(
                    "brd_payment_gate_warn",
                    "Bu ücretli derse katılabilmek için ödeme işlemini tamamlamanız gerekmektedir."
                  ),
                  inviteSlug: data?.invite_slug || null,
                  requiresPayment: true,
                  className: data?.class_name || null,
                  teacherName: data?.teacher_name || null,
                  price: Number(data?.price || 0),
                  monthlyPrice: Number(data?.monthly_price || 0),
                  currency: String(data?.currency || "TRY"),
                  billingModel: String(data?.billing_model || "per_session"),
                });
                setInitialAccessResolved(true);
                return;
              }

              if (data?.reason !== "NOT_FOUND") {
                clearTimeout(badgeTimer);
                setShowConnectingBadge(false);
                setAccessWarning({
                  message: t(
                    "brd_access_gate_warn",
                    "Bu sınıf için kayıt doğrulanamadı. Davet sayfasından katılımınızı onaylayabilirsiniz."
                  ),
                  inviteSlug: data?.invite_slug || null,
                  requiresPayment: false,
                });
                setInitialAccessResolved(true);
                return;
              }
              setInitialAccessResolved(true);
            } else if (res.status < 500) {
              clearTimeout(badgeTimer);
              setShowConnectingBadge(false);
              setInitialAccessResolved(true);
              return;
            }
          } catch {
            clearTimeout(reqTimeout);
          }

          if (attempt === 0 && !cancelled) {
            setInitialAccessResolved(true);
          }

          if (attempt < MAX_ATTEMPTS - 1 && !cancelled) {
            await new Promise((r) => setTimeout(r, 3000));
          }
        }
      } finally {
        clearTimeout(badgeTimer);
        if (!cancelled) {
          setShowConnectingBadge(false);
          setInitialAccessResolved(true);
        }
      }
    };

    checkAccessWithRetry();
    return () => {
      cancelled = true;
      clearTimeout(badgeTimer);
    };
  }, [roomKey, authLoading, effectiveUserId, verifyRetryKey, t]);

  if (!roomKey) {
    return (
      <div className="min-h-screen w-screen bg-slate-950 text-white flex flex-col items-center justify-center gap-4 p-6 text-center">
        <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400">
          <AlertCircle className="w-6 h-6" />
        </div>
        <h2 className="text-base sm:text-lg font-bold">{t("brd_no_class_title", "Sınıf kimliği (classId) bulunamadı")}</h2>
        <p className="text-xs sm:text-sm text-slate-400 max-w-md">
          {t("brd_no_class_desc", "Geçerli bir sınıf seçilmeden canlı ders odasına girilemez. Sınıflarım sayfasına geri dönebilirsiniz.")}
        </p>
        <Link
          href="/classroom"
          className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition"
        >
          {t("brd_back_classes", "← Sınıflarım Sayfasına Dön")}
        </Link>
      </div>
    );
  }

  const sessionId = searchParams.get("sessionId") || searchParams.get("session_id") || "";
  const activeClassName = searchParams.get("className") || searchParams.get("class_name") || t("brd_default_room", "Ders / Tahta Odası");
  const roleParam = searchParams.get("role");
  const teacherIdParam = searchParams.get("teacherId") || searchParams.get("teacher_id");
  const isOwnerMismatch = Boolean(
    teacherIdParam && effectiveUserId && String(teacherIdParam) !== String(effectiveUserId)
  );
  const isRoleParamTeacher = roleParam === "teacher" && !isOwnerMismatch;
  const isStudentViewer =
    verifiedRole === "student" ||
    (verifiedRole !== "teacher" &&
      !isRoleParamTeacher &&
      (roleParam === "student" || roleParam === "attendee" || isOwnerMismatch));
  const isTeacher = verifiedRole === "teacher" || isRoleParamTeacher || !isStudentViewer;

  return (
    <>
      {showConnectingBadge && !accessWarning && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 pointer-events-none">
          <div
            data-theme-preserve="dark"
            className="px-3 py-1 rounded-full bg-slate-900/90 border border-slate-700/70 text-[11px] font-medium text-slate-200 shadow-lg backdrop-blur-md"
          >
            ⏳ {t("brd_server_connecting", "Sunucu bağlanıyor...")}
          </div>
        </div>
      )}

      {accessWarning && !accessWarning.requiresPayment && (
        <div className="fixed top-16 inset-x-0 z-50 px-3 sm:px-6 pt-2 pointer-events-none flex justify-center">
          <div className="pointer-events-auto max-w-2xl w-full rounded-2xl bg-amber-950/95 border border-amber-500/60 px-4 py-2.5 shadow-2xl backdrop-blur-md flex flex-wrap items-center justify-between gap-2 text-xs text-amber-100">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="font-medium">{accessWarning.message}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {accessWarning.inviteSlug && (
                <button
                  type="button"
                  onClick={() => router.push(`/join/${encodeURIComponent(accessWarning.inviteSlug!)}`)}
                  className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-black cursor-pointer transition"
                >
                  {accessWarning.requiresPayment
                    ? t("brd_go_payment_gate", "Ödeme & Kayıt Kapısına Git")
                    : t("brd_go_invite_gate", "Davet Sayfasına Git")}
                </button>
              )}
              <button
                type="button"
                onClick={() => setVerifyRetryKey((k) => k + 1)}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold cursor-pointer transition"
              >
                {t("brd_retry_verify", "Tekrar Dene")}
              </button>
              {!accessWarning.requiresPayment && (
                <button
                  type="button"
                  onClick={() => setAccessWarning(null)}
                  className="p-1 rounded-lg text-amber-300 hover:text-white hover:bg-amber-500/20 cursor-pointer"
                  aria-label={t("close", "Kapat")}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {isLessonCompletedOnEntry ? (
        <div className="min-h-screen w-screen bg-slate-950 text-white flex flex-col items-center justify-center p-4 sm:p-6">
          <div className="w-full max-w-md rounded-3xl bg-slate-900 border border-slate-700/80 shadow-2xl p-6 sm:p-7 space-y-5 text-center">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-400">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-xl font-black text-white">
                {t("board_lesson_ended_title", "Ders sona erdi")}
              </h2>
              <p className="text-sm text-slate-300">
                {t("board_lesson_ended_desc", "Bu ders eğitmen tarafından sonlandırıldı.")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => router.replace("/classroom")}
              className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold transition cursor-pointer shadow-lg shadow-indigo-600/25"
            >
              {t("board_return_to_classes", "Sınıflara Dön")}
            </button>
          </div>
        </div>
      ) : !isRoleParamTeacher && !initialAccessResolved ? (
        <div className="min-h-screen w-screen bg-slate-950 text-white flex flex-col items-center justify-center gap-3 p-6 text-center">
          <Loader2 className="w-8 h-8 animate-spin text-indigo-400" />
          <p className="text-xs sm:text-sm text-slate-300 font-semibold">
            {t("brd_verifying_access", "Ders erişimi ve ödeme durumu doğrulanıyor...")}
          </p>
        </div>
      ) : accessWarning?.requiresPayment ? (
        (() => {
          const payIsMonthly =
            accessWarning.billingModel === "monthly" ||
            (Number(accessWarning.price || 0) <= 0 && Number(accessWarning.monthlyPrice || 0) > 0);
          const netPrice = payIsMonthly
            ? Number(accessWarning.monthlyPrice || 0)
            : Number(accessWarning.price || 0);
          const payCurrency = accessWarning.currency || "TRY";
          const displayClassName = accessWarning.className || activeClassName;
          const displayTeacherName = accessWarning.teacherName || t("cls_teacher_default", "Eğitmen");

          return (
            <div className="min-h-screen w-screen bg-slate-950 text-white flex flex-col items-center justify-center p-4 sm:p-6">
              <div className="w-full max-w-md rounded-3xl bg-slate-900 border border-amber-500/40 shadow-2xl p-6 sm:p-7 space-y-5 text-center">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400">
                  <Lock className="w-7 h-7" />
                </div>

                <div className="space-y-1">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-300 text-[11px] font-black uppercase tracking-wider">
                    💳 {t("brd_paid_gate_badge", "Ücretli Canlı Ders • Ödeme Gerekli")}
                  </span>
                  <h2 className="text-xl font-black text-white pt-1">{displayClassName}</h2>
                  <p className="text-xs text-slate-400">
                    👨‍🏫 {t("cls_teacher_lbl", "Eğitmen:")} <strong className="text-slate-200">{displayTeacherName}</strong>
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block">
                    {payIsMonthly
                      ? t("brd_monthly_net_fee", "Aylık Paket Net Ücreti")
                      : t("brd_lesson_net_fee", "Net Ders Ücreti")}
                  </span>
                  <div className="text-3xl font-black font-mono text-emerald-400">
                    {netPrice > 0 ? `${netPrice} ${payCurrency}` : t("brd_paid_lesson", "Ücretli Ders")}
                  </div>
                  <p className="text-[11px] text-slate-400 pt-1">
                    {accessWarning.message}
                  </p>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (!effectiveUserId) {
                        if (accessWarning.inviteSlug) {
                          router.push(`/join/${encodeURIComponent(accessWarning.inviteSlug)}?pay=1`);
                        } else {
                          openAuthModal("login");
                        }
                        return;
                      }
                      setShowBoardPaymentModal(true);
                    }}
                    className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs sm:text-sm font-black shadow-xl shadow-emerald-600/25 transition cursor-pointer flex items-center justify-center gap-2 active:scale-95"
                  >
                    <CreditCard className="w-4 h-4" />
                    <span>
                      {netPrice > 0
                        ? t("brd_pay_and_enter_price", "Ödemeyi Tamamla ({price} {currency}) & Derse Gir", {
                          price: netPrice,
                          currency: payCurrency,
                        })
                        : t("brd_pay_and_enter", "Ödemeyi Tamamla & Derse Gir")}
                    </span>
                  </button>

                  {accessWarning.inviteSlug && (
                    <button
                      type="button"
                      onClick={() =>
                        router.push(`/join/${encodeURIComponent(accessWarning.inviteSlug!)}?pay=1`)
                      }
                      className="w-full py-2.5 px-4 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/40 text-indigo-200 text-xs font-bold transition cursor-pointer"
                    >
                      {t("brd_goto_payment_page", "Ders Detayları & Ödeme Sayfasına Git")}
                    </button>
                  )}

                  <Link
                    href="/classroom"
                    className="block w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition"
                  >
                    {t("brd_back_classes", "← Sınıflarım")}
                  </Link>
                </div>
              </div>

              <ClassCheckoutModal
                isOpen={showBoardPaymentModal}
                onClose={() => setShowBoardPaymentModal(false)}
                userId={effectiveUserId}
                classInfo={{
                  classId: roomKey,
                  className: displayClassName,
                  inviteSlug: accessWarning.inviteSlug || roomKey,
                  teacherName: displayTeacherName,
                  price: netPrice,
                  currency: payCurrency,
                  paymentChoice: payIsMonthly ? "monthly" : "per_session",
                  sessionId: sessionId || null,
                }}
                onPaymentSuccess={() => {
                  setShowBoardPaymentModal(false);
                  setAccessWarning(null);
                  setInitialAccessResolved(false);
                  setVerifyRetryKey((k) => k + 1);
                }}
              />
            </div>
          );
        })()
      ) : (
        <LiveKitBoardProvider
          classId={roomKey}
          userId={effectiveUserId || undefined}
          userName={user?.fullName || userProfile.full_name || userProfile.username || undefined}
          role={isTeacher ? "teacher" : "student"}
        >
          <SmartBoardConsoleInner
            classId={roomKey}
            sessionId={sessionId}
            activeClassName={activeClassName}
            isTeacher={isTeacher}
          />
        </LiveKitBoardProvider>
      )}
    </>
  );
}

function SmartBoardConsoleInner({
  classId,
  sessionId,
  activeClassName,
  isTeacher,
}: {
  classId: string;
  sessionId: string;
  activeClassName: string;
  isTeacher: boolean;
}) {
  const { t } = useLanguage();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { userProfile } = useProfile();
  const {
    isConnected: isLiveKitConnected,
    roomName: liveKitRoomName,
    localIdentity,
    localName,
    isMicEnabled: isMicActive,
    isCameraEnabled: isCameraActive,
    isScreenShareEnabled: isScreenSharing,
    participantsCount: liveParticipantsCount,
    hasRemoteTeacher,
    mediaError: lkMediaError,
    toggleMicrophone,
    enableMicrophone,
    toggleCamera,
    toggleScreenShare,
    publishBoardData,
    subscribeBoardData,
    subscribeParticipantDisconnected,
    disconnectRoom,
    virtualBg,
    isVirtualBgOpen,
    setIsVirtualBgOpen,
  } = useLiveKitBoard();

  const [isInstructorPresent, setIsInstructorPresent] = useState(false);
  const [isLessonEndedByTeacher, setIsLessonEndedByTeacher] = useState(false);
  const instructorLive = isTeacher || isInstructorPresent || hasRemoteTeacher;

  const triggerLessonEndedForStudent = useCallback(() => {
    if (isEndingLessonRef.current) return;
    isEndingLessonRef.current = true;
    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem("vocaship_active_class");
        sessionStorage.removeItem("vocaship_active_class");
        localStorage.removeItem("vocaship_live_session");
        window.dispatchEvent(new Event("vocaship_active_class_change"));
      } catch {}
    }
    void disconnectRoom();
    setIsLessonEndedByTeacher(true);
  }, [disconnectRoom]);

  const [liveSessionId, setLiveSessionId] = useState<string>(sessionId);
  const [liveJoinCode, setLiveJoinCode] = useState<string | null>(null);
  const [isCodeCopied, setIsCodeCopied] = useState(false);
  const [isQRModalOpen, setIsQRModalOpen] = useState(false);
  const [currentPdfPage, setCurrentPdfPage] = useState<number>(1);
  const pdfPageRefs = useRef<(HTMLDivElement | null)[]>([]);
  const remoteScreenStreamRef = useRef<MediaStream | null>(null);
  const lastShapeEndRef = useRef<{ x: number; y: number } | null>(null);

  // 2. Ekran & PDF Materyali Durumları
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
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfFileName, setPdfFileName] = useState<string | null>(null);
  const [pdfTextContext, setPdfTextContext] = useState<string>("");
  const [pdfPageImages, setPdfPageImages] = useState<string[]>([]);
  const [isPdfLoading, setIsPdfLoading] = useState(false);
  const [activeFileType, setActiveFileType] = useState<BoardFileType>("pdf");
  const [wordHtml, setWordHtml] = useState<string>("");
  const [excelSheets, setExcelSheets] = useState<string[]>([]);
  const [excelSheetsHtml, setExcelSheetsHtml] = useState<Record<string, string>>({});
  const [excelSheetsData, setExcelSheetsData] = useState<Record<string, ExcelSheetData>>({});
  const [activeExcelSheet, setActiveExcelSheet] = useState<string>("");
  const [isDocEditMode, setIsDocEditMode] = useState<boolean>(false);
  const [isSavingDoc, setIsSavingDoc] = useState<boolean>(false);
  const [docSaveToast, setDocSaveToast] = useState<string | null>(null);
  const [isPptxFile, setIsPptxFile] = useState<boolean>(false);
  const [pptxConvertedPdfUrl, setPptxConvertedPdfUrl] = useState<string | null>(null);
  const [pptxOriginalUrl, setPptxOriginalUrl] = useState<string | null>(null);
  const [pptxViewMode, setPptxViewMode] = useState<"original" | "editable">("editable");
  const [pptxFallbackNotice, setPptxFallbackNotice] = useState<boolean>(false);
  const [pptxConversionError, setPptxConversionError] = useState<string | null>(null);
  const pptxViewModeRef = useRef<"original" | "editable">("editable");
  pptxViewModeRef.current = pptxViewMode;
  const pptxConvertedPdfPagesRef = useRef<string[]>([]);
  const pptxConvertedPdfUrlRef = useRef<string | null>(null);
  pptxConvertedPdfUrlRef.current = pptxConvertedPdfUrl;
  const excelSheetsDataRef = useRef<Record<string, ExcelSheetData>>({});
  excelSheetsDataRef.current = excelSheetsData;
  const wordHtmlRef = useRef<string>("");
  wordHtmlRef.current = wordHtml;
  const pptSlidesRef = useRef<PptSlideItem[]>([]);
  const lastPptxBufferRef = useRef<ArrayBuffer | null>(null);
  const appliedDocEditsStampRef = useRef<number>(0);
  const wordSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const docSaveToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pptSlides, setPptSlides] = useState<PptSlideItem[]>([]);
  const [imageFileUrl, setImageFileUrl] = useState<string | null>(null);
  const [stageViewportSize, setStageViewportSize] = useState<{ width: number; height: number }>({
    width: 960,
    height: 540,
  });
  const [docVirtualHeight, setDocVirtualHeight] = useState<number>(DOC_VIRTUAL_MIN_HEIGHT);
  const activeFileTypeRef = useRef<BoardFileType>("pdf");
  activeFileTypeRef.current = activeFileType;
  const activeExcelSheetRef = useRef<string>("");
  activeExcelSheetRef.current = activeExcelSheet;
  const pdfWrapperRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const redrawAllStrokesRef = useRef<() => void>(() => { });
  const [localMediaError, setLocalMediaError] = useState<string | null>(null);
  const mediaError = lkMediaError || localMediaError;
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);

  // 4. Zoom & Pan Durumları
  const [scale, setScale] = useState(1.0);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  // 5. Araç Durumu & 🖐️ Gezin (Pan / Grab & Drag) Referansları
  const [activeTool, setActiveTool] = useState<BoardDrawingTool>("pan");
  const [penColor, setPenColor] = useState<string>("#ef4444");
  const [isPenPopoverOpen, setIsPenPopoverOpen] = useState(false);
  const [isLaserPopoverOpen, setIsLaserPopoverOpen] = useState(false);
  const [laserColor, setLaserColor] = useState<string>("#ff1744");
  const [isShapePopoverOpen, setIsShapePopoverOpen] = useState(false);
  const [isFocusPopoverOpen, setIsFocusPopoverOpen] = useState(false);
  const [isToolsPopoverOpen, setIsToolsPopoverOpen] = useState(false);
  const [isTemplatePopoverOpen, setIsTemplatePopoverOpen] = useState(false);
  const templatePopoverRef = useRef<HTMLDivElement | null>(null);
  const templatePopoverContentRef = useRef<HTMLDivElement | null>(null);
  const [lastShapeTool, setLastShapeTool] = useState<"line" | "circle" | "rect" | "arrow">("rect");

  // 5a. Hafif Akıllı Tahta Araçları & Sayfa Bazlı Katman Haritası
  const [isWhiteboardOpen, setIsWhiteboardOpen] = useState(false);
  const [boardBackground, setBoardBackground] = useState<BoardBackgroundType>("none");
  const [boardTemplate, setBoardTemplate] = useState<BoardTemplateType>("none");
  const [spotlight, setSpotlight] = useState<SpotlightState>(DEFAULT_SPOTLIGHT_STATE);
  const [isMagnifierActive, setIsMagnifierActive] = useState(false);
  const [isRulerOpen, setIsRulerOpen] = useState(false);
  const [isTermCatcherOpen, setIsTermCatcherOpen] = useState(false);
  const [pageStateMap, setPageStateMap] = useState<PageStateMap>({});
  const [capturedTerms, setCapturedTerms] = useState<CapturedTermItem[]>([]);
  const [incomingSharedTerms, setIncomingSharedTerms] = useState<CapturedTermItem[] | null>(null);

  // 5a-2. Ortak Çalışma Modu (Eğitmen Kontrollü Öğrenci Kalem İzni — Varsayılan: false / salt-okunur)
  const [allowStudentDraw, setAllowStudentDraw] = useState<boolean>(false);
  const [allowStudentSnapshot, setAllowStudentSnapshot] = useState<boolean>(true);
  const [allowedStudentIdentities, setAllowedStudentIdentities] = useState<Record<string, boolean>>({});
  const [roomAllowAllDraw, setRoomAllowAllDraw] = useState<boolean>(false);
  const [studentDrawNotice, setStudentDrawNotice] = useState<boolean>(false);
  const [studentDrawRevokedNotice, setStudentDrawRevokedNotice] = useState<boolean>(false);
  const studentDrawRevokedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [strokeVersion, setStrokeVersion] = useState<number>(0);

  const allowStudentDrawRef = useRef<boolean>(false);
  allowStudentDrawRef.current = allowStudentDraw;
  const allowStudentSnapshotRef = useRef<boolean>(true);
  allowStudentSnapshotRef.current = allowStudentSnapshot;
  const allowedStudentIdentitiesRef = useRef<Record<string, boolean>>({});
  allowedStudentIdentitiesRef.current = allowedStudentIdentities;
  const roomAllowAllDrawRef = useRef<boolean>(false);
  roomAllowAllDrawRef.current = roomAllowAllDraw;

  const individualDrawCount = Object.keys(allowedStudentIdentities).length;
  const hasAnyStudentDrawAccess = isTeacher
    ? allowStudentDraw || individualDrawCount > 0
    : allowStudentDraw;
  const canDrawNow = isTeacher || allowStudentDraw;

  const pageStateMapRef = useRef<PageStateMap>({});
  pageStateMapRef.current = pageStateMap;
  const spotlightRef = useRef<SpotlightState>(DEFAULT_SPOTLIGHT_STATE);
  spotlightRef.current = spotlight;
  const boardBackgroundRef = useRef<BoardBackgroundType>("none");
  boardBackgroundRef.current = boardBackground;
  const boardTemplateRef = useRef<BoardTemplateType>("none");
  boardTemplateRef.current = boardTemplate;

  const [toolbarDock, setToolbarDock] = useState<"left" | "bottom">("left");
  const [isDraggingToolbar, setIsDraggingToolbar] = useState<boolean>(false);
  const [dragPreviewDock, setDragPreviewDock] = useState<"left" | "bottom" | null>(null);
  const [toolbarDragPos, setToolbarDragPos] = useState<{ x: number; y: number } | null>(null);
  const [popoverAnchor, setPopoverAnchor] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const toolbarScrollRef = useRef<HTMLDivElement | null>(null);
  const [canScrollUp, setCanScrollUp] = useState(false);
  const [canScrollDown, setCanScrollDown] = useState(false);

  const updateToolbarScrollState = useCallback(() => {
    const el = toolbarScrollRef.current;
    if (!el || toolbarDock !== "left") {
      setCanScrollUp(false);
      setCanScrollDown(false);
      return;
    }
    setCanScrollUp(el.scrollTop > 2);
    setCanScrollDown(el.scrollTop + el.clientHeight < el.scrollHeight - 2);
  }, [toolbarDock]);

  useEffect(() => {
    const el = toolbarScrollRef.current;
    if (!el || toolbarDock !== "left") {
      setCanScrollUp(false);
      setCanScrollDown(false);
      return;
    }
    updateToolbarScrollState();
    const ro = new ResizeObserver(updateToolbarScrollState);
    ro.observe(el);
    window.addEventListener("resize", updateToolbarScrollState);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", updateToolbarScrollState);
    };
  }, [toolbarDock, isTeacher, updateToolbarScrollState]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("vocaship_board_toolbar_dock");
      if (saved === "left" || saved === "bottom") {
        setToolbarDock(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const capturePopoverAnchor = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPopoverAnchor({ top: r.top, left: r.left, width: r.width, height: r.height });
  }, []);

  const getToolbarPopoverStyle = useCallback(
    (estimatedWidth: number, estimatedHeight: number): React.CSSProperties | undefined => {
      if (!popoverAnchor || typeof window === "undefined") return undefined;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (toolbarDock === "bottom") {
        const centerX = popoverAnchor.left + popoverAnchor.width / 2;
        const clampedLeft = Math.max(
          12 + estimatedWidth / 2,
          Math.min(vw - 12 - estimatedWidth / 2, centerX)
        );
        return {
          position: "fixed",
          left: `${clampedLeft}px`,
          bottom: `${Math.max(76, vh - popoverAnchor.top + 10)}px`,
          transform: "translateX(-50%)",
          zIndex: 60,
        };
      }
      const centerY = popoverAnchor.top + popoverAnchor.height / 2;
      const clampedTop = Math.max(
        72 + estimatedHeight / 2,
        Math.min(vh - 16 - estimatedHeight / 2, centerY)
      );
      return {
        position: "fixed",
        left: `${popoverAnchor.left + popoverAnchor.width + 10}px`,
        top: `${clampedTop}px`,
        transform: "translateY(-50%)",
        zIndex: 60,
      };
    },
    [popoverAnchor, toolbarDock]
  );

  const closeAllToolPopovers = useCallback(() => {
    setIsPenPopoverOpen(false);
    setIsLaserPopoverOpen(false);
    setIsShapePopoverOpen(false);
    setIsFocusPopoverOpen(false);
    setIsToolsPopoverOpen(false);
    setIsTemplatePopoverOpen(false);
  }, []);

  const handleToolbarGripPointerDown = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      closeAllToolPopovers();
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsDraggingToolbar(true);
      setDragPreviewDock(toolbarDock);
      setToolbarDragPos({ x: e.clientX, y: e.clientY });

      const computeDock = (clientX: number, clientY: number): "left" | "bottom" => {
        const vh = window.innerHeight;
        const vw = window.innerWidth;
        if (clientY >= vh * 0.8) return "bottom";
        if (clientX <= vw * 0.35) return "left";
        return toolbarDock;
      };

      const handleMove = (ev: PointerEvent) => {
        setToolbarDragPos({ x: ev.clientX, y: ev.clientY });
        setDragPreviewDock(computeDock(ev.clientX, ev.clientY));
      };

      const finish = (ev: PointerEvent) => {
        const nextDock = computeDock(ev.clientX, ev.clientY);
        setToolbarDock(nextDock);
        try {
          localStorage.setItem("vocaship_board_toolbar_dock", nextDock);
        } catch {
          // ignore storage errors
        }
        setIsDraggingToolbar(false);
        setDragPreviewDock(null);
        setToolbarDragPos(null);
        window.removeEventListener("pointermove", handleMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
      };

      window.addEventListener("pointermove", handleMove);
      window.addEventListener("pointerup", finish);
      window.addEventListener("pointercancel", finish);
    },
    [closeAllToolPopovers, toolbarDock]
  );

  const toolbarDividerClass =
    toolbarDock === "bottom"
      ? "w-px h-6 border-l border-slate-700/80 mx-0.5 shrink-0"
      : "h-px w-6 border-t border-slate-700/80 my-0.5 shrink-0";

  // Dışarı tıklandığında Zemin / Şablon popover'ını otomatik kapat
  useEffect(() => {
    if (!isTemplatePopoverOpen) return;
    const handleOutsideClick = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        templatePopoverRef.current &&
        !templatePopoverRef.current.contains(target) &&
        !(templatePopoverContentRef.current && templatePopoverContentRef.current.contains(target))
      ) {
        setIsTemplatePopoverOpen(false);
      }
    };
    document.addEventListener("pointerdown", handleOutsideClick);
    return () => document.removeEventListener("pointerdown", handleOutsideClick);
  }, [isTemplatePopoverOpen]);
  const [incomingMaterial, setIncomingMaterial] = useState<SharedMaterialPayload | null>(null);
  const [incomingDeck, setIncomingDeck] = useState<SharedDeckPayload | null>(null);
  const [isCloningIncomingDeck, setIsCloningIncomingDeck] = useState(false);
  const [clonedIncomingDeckId, setClonedIncomingDeckId] = useState<string | null>(null);
  const [cloneIncomingDeckError, setCloneIncomingDeckError] = useState<string | null>(null);

  const handleCloneIncomingDeck = useCallback(async (deck: SharedDeckPayload) => {
    const token = getAuthToken();
    if (!token) {
      setCloneIncomingDeckError(
        t("board_clone_login_err", "Desteyi eklemek için hesabınıza giriş yapmalısınız.")
      );
      return;
    }
    setIsCloningIncomingDeck(true);
    setCloneIncomingDeckError(null);
    try {
      const res = await fetch(
        `${API_BASE}/api/v1/decks/shared/${encodeURIComponent(deck.deckId)}/clone`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ folder_id: null }),
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || t("board_clone_err", "Deste eklenemedi."));
      }
      setClonedIncomingDeckId(deck.deckId);
    } catch (err: any) {
      setCloneIncomingDeckError(
        err?.message || t("board_clone_err", "Deste kütüphaneye eklenemedi.")
      );
    } finally {
      setIsCloningIncomingDeck(false);
    }
  }, [t]);

  // 5b. Canlı El Kaldırma (Raise Hand) ve Eğitmen Söz Verme Durumları
  const [raisedHands, setRaisedHands] = useState<Record<string, RaisedHandEntry>>({});
  const raisedHandsRef = useRef<Record<string, RaisedHandEntry>>({});
  raisedHandsRef.current = raisedHands;

  const [raiseHandToast, setRaiseHandToast] = useState<{ id: string; name: string } | null>(null);
  const [speakGrantToast, setSpeakGrantToast] = useState<{ teacherName: string } | null>(null);
  const raiseHandToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speakGrantToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isHandRaised = Boolean(localIdentity && raisedHands[localIdentity]);

  // Web Audio API ile çok hafif, rahatsız etmeyen tek nota uyarı tonu (harici mp3 kullanmaz)
  const playRaiseHandChime = useCallback(() => {
    if (typeof window === "undefined") return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.055, ctx.currentTime + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.26);
      osc.onended = () => {
        ctx.close().catch(() => { });
      };
    } catch { }
  }, []);

  const showTeacherRaiseHandToast = useCallback(
    (name: string) => {
      if (raiseHandToastTimerRef.current) {
        clearTimeout(raiseHandToastTimerRef.current);
      }
      setRaiseHandToast({ id: `${Date.now()}`, name });
      playRaiseHandChime();
      raiseHandToastTimerRef.current = setTimeout(() => {
        setRaiseHandToast(null);
      }, 4000);
    },
    [playRaiseHandChime]
  );

  const showStudentSpeakGrantToast = useCallback((teacherName: string) => {
    if (speakGrantToastTimerRef.current) {
      clearTimeout(speakGrantToastTimerRef.current);
    }
    setSpeakGrantToast({ teacherName });
    speakGrantToastTimerRef.current = setTimeout(() => {
      setSpeakGrantToast(null);
    }, 5000);
  }, []);

  useEffect(() => {
    return () => {
      if (raiseHandToastTimerRef.current) clearTimeout(raiseHandToastTimerRef.current);
      if (speakGrantToastTimerRef.current) clearTimeout(speakGrantToastTimerRef.current);
      if (studentDrawRevokedTimerRef.current) clearTimeout(studentDrawRevokedTimerRef.current);
    };
  }, []);

  const handleToggleRaiseHand = useCallback(() => {
    if (isTeacher || !localIdentity) return;
    const nextRaised = !Boolean(raisedHandsRef.current[localIdentity]);
    const now = Date.now();
    const displayName =
      localName || userProfile.full_name || userProfile.username || "Öğrenci";

    setRaisedHands((prev) => {
      const next = { ...prev };
      if (nextRaised) {
        next[localIdentity] = { identity: localIdentity, name: displayName, raisedAt: now };
      } else {
        delete next[localIdentity];
      }
      return next;
    });

    publishBoardData(
      {
        type: "RAISE_HAND_TOGGLE",
        identity: localIdentity,
        name: displayName,
        raised: nextRaised,
        raisedAt: now,
      },
      { reliable: true }
    );
  }, [isTeacher, localIdentity, localName, userProfile.full_name, userProfile.username, publishBoardData]);

  const handleLowerHand = useCallback(
    (targetIdentity: string | "ALL") => {
      if (!isTeacher) return;
      setRaisedHands((prev) => {
        if (targetIdentity === "ALL") return {};
        if (!prev[targetIdentity]) return prev;
        const next = { ...prev };
        delete next[targetIdentity];
        return next;
      });
      publishBoardData(
        {
          type: "LOWER_HAND",
          targetIdentity,
        },
        { reliable: true }
      );
    },
    [isTeacher, publishBoardData]
  );

  const handleGrantSpeak = useCallback(
    (targetIdentity: string) => {
      if (!isTeacher) return;
      const teacherDisplayName =
        localName || userProfile.full_name || userProfile.username || "Eğitmen";
      setRaisedHands((prev) => {
        if (!prev[targetIdentity]) return prev;
        const next = { ...prev };
        delete next[targetIdentity];
        return next;
      });
      publishBoardData(
        {
          type: "GRANT_SPEAK",
          targetIdentity,
          teacherName: teacherDisplayName,
        },
        { reliable: true }
      );
    },
    [isTeacher, localName, userProfile.full_name, userProfile.username, publishBoardData]
  );

  const handleDownloadIncomingMaterial = useCallback((mat: SharedMaterialPayload) => {
    if (mat.downloadUrl) {
      const fullUrl = mat.downloadUrl.startsWith("http")
        ? mat.downloadUrl
        : `${API_BASE}${mat.downloadUrl.startsWith("/") ? "" : "/"}${mat.downloadUrl}`;
      const a = document.createElement("a");
      a.href = fullUrl;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      if (mat.filename) a.download = mat.filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return;
    }
    // Yalnızca not gönderildiyse .txt olarak indir
    try {
      const textContent = `${mat.title}\n\n${mat.note || ""}\n`;
      const blob = new Blob([textContent], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const slug = (mat.title || "ders-notu").toLowerCase().replace(/[^a-z0-9ğüşöçıİĞÜŞÖÇ]+/gi, "-");
      a.download = `${slug}.txt`;
      a.click();
      URL.revokeObjectURL(url);
    } catch { }
  }, []);

  // Gerçekçi Lazer İşaretçi (15 noktalı kuyruk izi + 500ms tıklama ping halkaları)
  const [laserTrail, setLaserTrail] = useState<
    Array<{ nx: number; ny: number; ts: number; color: string }>
  >([]);
  const [laserPings, setLaserPings] = useState<LaserPingItem[]>([]);
  const isLaserDownRef = useRef(false);
  const lastLaserNetEmitRef = useRef(0);

  const triggerLaserPing = useCallback((nx: number, ny: number, color: string) => {
    const now = Date.now();
    const id = `ping-${now}-${Math.random().toString(36).slice(2, 7)}`;
    setLaserPings((prev) => [
      ...prev.filter((p) => now - p.ts < 560).slice(-6),
      { id, nx, ny, ts: now, color },
    ]);
  }, []);

  // Tahta Metin Kutusu
  const [textInputBox, setTextInputBox] = useState<{
    screenX: number;
    screenY: number;
    canvasX: number;
    canvasY: number;
    value: string;
  } | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{
    startX: number;
    startY: number;
    startScrollLeft: number;
    startScrollTop: number;
  }>({
    startX: 0,
    startY: 0,
    startScrollLeft: 0,
    startScrollTop: 0,
  });

  const handlePanMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (activeTool !== "pan") return;
    if ((e.target as HTMLElement).closest("button, input, select, a")) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    setIsPanning(true);
    panStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startScrollLeft: container.scrollLeft,
      startScrollTop: container.scrollTop,
    };
  };

  const handlePanMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isPanning || activeTool !== "pan") return;
    const container = scrollContainerRef.current;
    if (!container) return;

    e.preventDefault();
    const dx = e.clientX - panStartRef.current.startX;
    const dy = e.clientY - panStartRef.current.startY;
    container.scrollLeft = panStartRef.current.startScrollLeft - dx;
    container.scrollTop = panStartRef.current.startScrollTop - dy;
    if (isTeacher) emitViewportThrottled();
  };

  const handlePanMouseUp = () => {
    if (isPanning) {
      setIsPanning(false);
    }
  };

  const handlePanTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (activeTool !== "pan") return;
    if ((e.target as HTMLElement).closest("button, input, select, a")) return;
    if (e.touches.length === 1) {
      const container = scrollContainerRef.current;
      if (!container) return;
      setIsPanning(true);
      panStartRef.current = {
        startX: e.touches[0].clientX,
        startY: e.touches[0].clientY,
        startScrollLeft: container.scrollLeft,
        startScrollTop: container.scrollTop,
      };
    }
  };

  const handlePanTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!isPanning || activeTool !== "pan") return;
    if (e.touches.length === 1) {
      const container = scrollContainerRef.current;
      if (!container) return;
      if (e.cancelable) e.preventDefault();
      const dx = e.touches[0].clientX - panStartRef.current.startX;
      const dy = e.touches[0].clientY - panStartRef.current.startY;
      container.scrollLeft = panStartRef.current.startScrollLeft - dx;
      container.scrollTop = panStartRef.current.startScrollTop - dy;
      if (isTeacher) emitViewportThrottled();
    }
  };

  const handlePanTouchEnd = () => {
    if (isPanning) {
      setIsPanning(false);
    }
  };

  useEffect(() => {
    if (!isPanning) return;
    const handleGlobalMouseUp = () => setIsPanning(false);
    const handleGlobalMouseMove = (e: MouseEvent) => {
      if (activeTool !== "pan") return;
      const container = scrollContainerRef.current;
      if (!container) return;
      const dx = e.clientX - panStartRef.current.startX;
      const dy = e.clientY - panStartRef.current.startY;
      container.scrollLeft = panStartRef.current.startScrollLeft - dx;
      container.scrollTop = panStartRef.current.startScrollTop - dy;
    };

    window.addEventListener("mouseup", handleGlobalMouseUp);
    window.addEventListener("mousemove", handleGlobalMouseMove);
    return () => {
      window.removeEventListener("mouseup", handleGlobalMouseUp);
      window.removeEventListener("mousemove", handleGlobalMouseMove);
    };
  }, [isPanning, activeTool]);

  // 6. Şeffaf Çizim Katmanı (HTML5 Canvas Overlay)
  const [shapeColor, setShapeColor] = useState<string>("#ef4444");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const lastCoordRef = useRef<{ x: number; y: number } | null>(null);
  const startCoordRef = useRef<{ x: number; y: number } | null>(null);
  const shapeSnapshotRef = useRef<ImageData | null>(null);

  // Sürüklenebilir & Küçültülebilir Kamera Kartı Durumları
  const [cameraPos, setCameraPos] = useState<{ x: number; y: number } | null>(null);
  const [isCameraMinimized, setIsCameraMinimized] = useState<boolean>(false);
  const isDraggingCamRef = useRef<boolean>(false);
  const camDragOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const camWidgetRef = useRef<HTMLDivElement | null>(null);

  const handleCameraPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // İç butonlara basılmışsa sürüklemeyi tetikleme
    if ((e.target as HTMLElement).closest("button")) return;

    isDraggingCamRef.current = true;
    const el = camWidgetRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      camDragOffsetRef.current = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
    }

    const onPointerMove = (moveEvt: PointerEvent) => {
      if (!isDraggingCamRef.current) return;
      const w = camWidgetRef.current?.offsetWidth || 176;
      const h = camWidgetRef.current?.offsetHeight || 128;
      const maxX = Math.max(10, window.innerWidth - w - 10);
      const maxY = Math.max(10, window.innerHeight - h - 10);
      const nextX = Math.min(Math.max(10, moveEvt.clientX - camDragOffsetRef.current.x), maxX);
      const nextY = Math.min(Math.max(10, moveEvt.clientY - camDragOffsetRef.current.y), maxY);
      setCameraPos({ x: nextX, y: nextY });
    };

    const onPointerUp = () => {
      isDraggingCamRef.current = false;
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  };

  // 6. Araç & Tahta Yönetim Modalları
  const [isTimerOpen, setIsTimerOpen] = useState(false);
  const [isSendMaterialOpen, setIsSendMaterialOpen] = useState(false);
  const [isEndingLesson, setIsEndingLesson] = useState(false);
  const isEndingLessonRef = useRef<boolean>(false);
  const heartbeatIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const httpPollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [highlightedWords, setHighlightedWords] = useState<string[]>([]);

  // 7. Canlı Ses Dinleme & KVKK Tamponu (Web Speech API)
  const [spokenTranscript, setSpokenTranscript] = useState<string>("");
  const [transcriptBuffer, setTranscriptBuffer] = useState<string>("");
  const [micPermissionDenied, setMicPermissionDenied] = useState<boolean>(false);
  const spokenBufferRef = useRef<string>("");
  const recognitionRef = useRef<any>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);

  // Aktif Oturumu localStorage'a kaydet (Ders bitirilene kadar kalıcı oturum)
  useEffect(() => {
    if (isEndingLessonRef.current) return;
    const cleanClassId = String(classId || "").trim();
    if (typeof window === "undefined" || !cleanClassId || cleanClassId === "undefined" || cleanClassId === "null") {
      return;
    }
    let cancelled = false;
    const apiUrl = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/+$/, "");

    const boardRole: "teacher" | "student" = isTeacher ? "teacher" : "student";

    const syncLocalActiveClass = (resolvedSessionId: string) => {
      if (isEndingLessonRef.current) return;
      try {
        const activeSession = {
          classId: cleanClassId,
          sessionId: resolvedSessionId,
          className: activeClassName || t("brd_default_room", "Ders / Tahta Odası"),
          status: "live",
          role: boardRole,
          userId: userProfile?.id || undefined,
          startedAt: Date.now(),
        };
        if (isEndingLessonRef.current) return;
        localStorage.setItem("vocaship_active_class", JSON.stringify(activeSession));
        window.dispatchEvent(new Event("vocaship_active_class_change"));
      } catch (e) {
        console.warn("Aktif oturum kaydedilemedi:", e);
      }
    };

    syncLocalActiveClass(liveSessionId || sessionId || "");

    if (!isTeacher) {
      return () => {
        cancelled = true;
      };
    }

    const startLiveWithRetry = async () => {
      const MAX_ATTEMPTS = 20;
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        if (cancelled || isEndingLessonRef.current) return;
        const controller = new AbortController();
        const reqTimeout = setTimeout(() => controller.abort(), 8000);
        try {
          const res = await fetch(
            `${apiUrl}/api/v1/classroom/classes/${encodeURIComponent(cleanClassId)}/start-live`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                teacher_id: userProfile?.id || undefined,
                class_name: activeClassName || undefined,
              }),
              signal: controller.signal,
            }
          );
          clearTimeout(reqTimeout);
          if (res.ok) {
            const data = await res.json();
            if (cancelled || isEndingLessonRef.current || !data) return;
            if (data.session_id) {
              setLiveSessionId(data.session_id);
              syncLocalActiveClass(data.session_id);
            }
            const resolvedCode = data.invite_slug || data.pin || data.join_code;
            if (resolvedCode) {
              setLiveJoinCode(String(resolvedCode));
            }
            return;
          }
          if (res.status < 500) return;
        } catch {
          clearTimeout(reqTimeout);
        }

        if (attempt < MAX_ATTEMPTS - 1 && !cancelled && !isEndingLessonRef.current) {
          await new Promise((r) => setTimeout(r, 3000));
        }
      }
    };

    startLiveWithRetry();

    return () => {
      cancelled = true;
    };
  }, [classId, activeClassName, isTeacher]);

  // Dersi Bitir ve Kesin Oturum Kapatma (Kilit + Depolama + LiveKit + Backend end-live)
  const handleCompleteLesson = async () => {
    if (isEndingLessonRef.current) return;
    isEndingLessonRef.current = true;
    setIsEndingLesson(true);

    // 1. Arka plan heartbeat ve yoklama zamanlayıcılarını anında durdur
    if (heartbeatIntervalRef.current) {
      clearInterval(heartbeatIntervalRef.current);
      heartbeatIntervalRef.current = null;
    }
    if (httpPollTimerRef.current) {
      clearInterval(httpPollTimerRef.current);
      httpPollTimerRef.current = null;
    }

    try {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch { }
      }

      // 2. Yerel/oturum depolamasını anında temizle
      let computedDuration: number | undefined = undefined;
      if (typeof window !== "undefined") {
        try {
          const rawActive = localStorage.getItem("vocaship_active_class");
          if (rawActive) {
            const parsed = JSON.parse(rawActive);
            if (parsed?.startedAt) {
              const diffMs = Date.now() - new Date(parsed.startedAt).getTime();
              if (Number.isFinite(diffMs) && diffMs > 0) {
                computedDuration = Math.max(1, Math.round(diffMs / 60000));
              }
            }
          }
          localStorage.removeItem("vocaship_active_class");
          sessionStorage.removeItem("vocaship_active_class");
          localStorage.removeItem("vocaship_live_session");
          sessionStorage.removeItem("vocaship_last_board_snapshot");
          const keysToClear: string[] = [];
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (
              k &&
              (k.startsWith("vocaship_board_") ||
                k.startsWith("vocaship_pdf_") ||
                (k.startsWith("vocaship_cache_") && k.endsWith("_timeline")))
            ) {
              keysToClear.push(k);
            }
          }
          keysToClear.forEach((k) => localStorage.removeItem(k));
          window.dispatchEvent(new Event("vocaship_active_class_change"));
        } catch { }
      }

      const apiUrl = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/+$/, "");
      const roomKey = String(classId || "").trim();
      const effectiveSessionId = (liveSessionId || sessionId || "").trim() || null;

      // 3. DataChannel üzerinden LESSON_ENDED (+ geriye dönük SESSION_ENDED) ve PDF_CLEARED sinyali gönder
      try {
        broadcastPdfClear();
        await teacherPublish({ type: "PDF_CLEARED" }, { reliable: true });
        await teacherPublish(
          {
            type: "LESSON_ENDED",
            classId: roomKey,
            endedBy: localIdentity || undefined,
            endedAt: Date.now(),
          },
          { reliable: true }
        );
        await teacherPublish(
          { type: "SESSION_ENDED", classId: roomKey, sessionId: effectiveSessionId },
          { reliable: true }
        );
        // Paketin tüm istemcilere güvenle ulaşması için kısa bekleme
        await new Promise((resolve) => setTimeout(resolve, 250));
      } catch { }

      try {
        await disconnectRoom();
      } catch { }

      // 4. Backend'e sınıf bazlı kesin oturum kapatma isteğini await ile tamamla
      if (roomKey) {
        await fetch(`${apiUrl}/api/v1/classroom/classes/${encodeURIComponent(roomKey)}/end-live`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            session_id: effectiveSessionId,
            duration_minutes: computedDuration,
          }),
        }).catch((e) => console.warn("Class end-live error:", e));
      }

      // Yönlendirmeden hemen önce olası tüm yarış koşullarını tekrar temizle
      if (typeof window !== "undefined") {
        try {
          localStorage.removeItem("vocaship_active_class");
          sessionStorage.removeItem("vocaship_active_class");
          window.dispatchEvent(new Event("vocaship_active_class_change"));
        } catch { }
      }

      // 5. İstek bittikten sonra /classroom sayfasına kesin yönlendir
      router.replace("/classroom");
    } catch (err) {
      console.error("Ders sonlandırma hatası:", err);
      router.replace("/classroom");
    } finally {
      setIsEndingLesson(false);
    }
  };

  // Hata mesajını 4 saniye sonra otomatik kaldır
  useEffect(() => {
    if (!localMediaError) return;
    const timer = setTimeout(() => setLocalMediaError(null), 4000);
    return () => clearTimeout(timer);
  }, [localMediaError]);

  // Sayfadan çıkışta konuşma tanımayı temizle (Kamera/Mikrofon LiveKitRoom tarafından yönetilir)
  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch { }
      }
    };
  }, []);

  // Canvas boyutunu doğrudan render edilen PDF / sahne (stageRef) piksel boyutuna kilitle
  const syncCanvasSize = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const stage = stageRef.current || canvas.parentElement;
    if (!stage) return;

    const w = Math.round(stage.clientWidth);
    const h = Math.round(stage.clientHeight);
    if (w <= 0 || h <= 0) return;

    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    redrawAllStrokesRef.current();
  }, []);

  // Sabit sanal sahne (PPT 960x540, Word/Excel 800px) için dış kapsayıcı ve içerik yüksekliğini ResizeObserver ile ölç
  useEffect(() => {
    const container = scrollContainerRef.current;
    const stageEl = stageRef.current;

    const measure = () => {
      if (container) {
        const cw = Math.round(container.clientWidth);
        const ch = Math.round(container.clientHeight);
        if (cw > 0 && ch > 0) {
          setStageViewportSize((prev) =>
            prev.width === cw && prev.height === ch ? prev : { width: cw, height: ch }
          );
        }
      }
      if (stageEl && (activeFileType === "word" || activeFileType === "excel")) {
        const sh = Math.max(DOC_VIRTUAL_MIN_HEIGHT, Math.round(stageEl.scrollHeight || stageEl.clientHeight));
        if (sh > 0) {
          setDocVirtualHeight((prev) => (prev === sh ? prev : sh));
        }
      }
    };

    measure();
    const rafId = requestAnimationFrame(measure);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => {
        measure();
      });
      if (container) observer.observe(container);
      if (stageEl) observer.observe(stageEl);
    }
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [pdfUrl, activeFileType, wordHtml, activeExcelSheet, pptSlides, currentPdfPage, isTeacher, isFullscreen, isScreenSharing, isWhiteboardOpen, boardBackground]);

  useEffect(() => {
    syncCanvasSize();
    const stageEl = stageRef.current || canvasRef.current?.parentElement || null;
    let observer: ResizeObserver | null = null;
    if (stageEl && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => {
        syncCanvasSize();
      });
      observer.observe(stageEl);
    }
    window.addEventListener("resize", syncCanvasSize);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", syncCanvasSize);
    };
  }, [syncCanvasSize, pdfUrl, pdfPageImages, isScreenSharing, scale, isTeacher, instructorLive, isWhiteboardOpen, boardBackground, boardTemplate, allowStudentDraw, activeFileType, wordHtml, activeExcelSheet, pptSlides, imageFileUrl, docVirtualHeight, videoDockPosition, videoPanelWidth, videoPanelHeight, isVideoPanelCollapsed]);

  // Arka Planda Canlı Ses Dinleme (Web Speech API) - Kameraya ASLA dokunmaz!
  useEffect(() => {
    if (typeof window === "undefined") return;

    let isMounted = true;
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (SpeechRecognition) {
      try {
        const rec = new SpeechRecognition();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = "tr-TR";

        rec.onresult = (e: any) => {
          let chunk = "";
          for (let i = e.resultIndex; i < e.results.length; i++) {
            if (e.results[i].isFinal) {
              chunk += e.results[i][0].transcript + " ";
            }
          }
          if (chunk && isMounted) {
            spokenBufferRef.current += chunk;
            setTranscriptBuffer((prev) => prev + chunk);
            setSpokenTranscript((prev) => prev + chunk);
          }
        };

        rec.onerror = (err: any) => {
          if (err.error === "not-allowed" || err.error === "permission-denied") {
            if (isMounted) setMicPermissionDenied(true);
          }
        };

        rec.onend = () => {
          if (isMounted && recognitionRef.current && isMicActive) {
            try {
              rec.start();
            } catch { }
          }
        };

        recognitionRef.current = rec;
      } catch (e) {
        console.warn("Speech recognition initialization notice:", e);
      }
    }

    return () => {
      isMounted = false;
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch { }
      }
      // DİKKAT: Burada KESİNLİKLE cameraStreamRef veya screenStreamRef stop() çağrılmaz!
    };
  }, [isMicActive]);

  // Canlı medya kontrolleri artık %100 LiveKit (useLiveKitBoard) üzerinden yönetiliyor.

  // Lazer izini 1.2 saniye sonra otomatik temizle
  useEffect(() => {
    if (laserTrail.length === 0 && laserPings.length === 0) return;
    const timer = setInterval(() => {
      const now = Date.now();
      const trailCutoff = now - 1300;
      const pingCutoff = now - 600;
      setLaserTrail((prev) => {
        const next = prev.filter((p) => p.ts >= trailCutoff);
        return next.length === prev.length ? prev : next;
      });
      setLaserPings((prev) => {
        const next = prev.filter((p) => p.ts >= pingCutoff);
        return next.length === prev.length ? prev : next;
      });
    }, 120);
    return () => clearInterval(timer);
  }, [laserTrail.length, laserPings.length]);

  // Fullscreen Kontrolü
  const toggleFullscreen = () => {
    if (typeof document === "undefined") return;
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => { });
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => { });
      setIsFullscreen(false);
    }
  };

  useEffect(() => {
    const handleFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", handleFs);
    return () => document.removeEventListener("fullscreenchange", handleFs);
  }, []);

  // PDF.js Kütüphanesini Dinamik Olarak CDN'den Yükle (tekil Promise ile çift script enjeksiyonunu önler)
  const pdfJsPromiseRef = useRef<Promise<any> | null>(null);
  const loadPdfJs = useCallback(async (): Promise<any> => {
    if (typeof window === "undefined") return null;
    if ((window as any).pdfjsLib) return (window as any).pdfjsLib;
    if (pdfJsPromiseRef.current) return pdfJsPromiseRef.current;
    pdfJsPromiseRef.current = new Promise((resolve) => {
      const existing = document.querySelector('script[data-vocaship-pdfjs="1"]');
      if (existing) {
        existing.addEventListener(
          "load",
          () => {
            const lib = (window as any).pdfjsLib;
            if (lib) {
              lib.GlobalWorkerOptions.workerSrc =
                "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
            }
            resolve(lib || null);
          },
          { once: true }
        );
        existing.addEventListener("error", () => resolve(null), { once: true });
        return;
      }
      const script = document.createElement("script");
      script.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
      script.setAttribute("data-vocaship-pdfjs", "1");
      script.onload = () => {
        const lib = (window as any).pdfjsLib;
        if (lib) {
          lib.GlobalWorkerOptions.workerSrc =
            "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
        }
        resolve(lib);
      };
      script.onerror = () => {
        pdfJsPromiseRef.current = null;
        resolve(null);
      };
      document.head.appendChild(script);
    });
    return pdfJsPromiseRef.current;
  }, []);

  // PDF Metin Çıkarıcı (Client-side regex fallback)
  const extractTextFromPdf = async (file: File): Promise<string> => {
    try {
      const arrayBuffer = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      const textDecoder = new TextDecoder("utf-8");
      const raw = textDecoder.decode(bytes);

      const matches = raw.match(/\(([^()]{2,})\)\s*(?:Tj|TJ|'|")/g) || [];
      let cleanText = matches
        .map((m) => m.replace(/^\(/, "").replace(/\)\s*(?:Tj|TJ|'|")$/, "").trim())
        .filter((s) => s.length > 2 && !/^[\d\s.,/\\-]+$/.test(s))
        .join(" ");

      if (cleanText.length < 50) {
        const words = raw.match(/[a-zA-ZçğıöşüÇĞİÖŞÜ]{4,}/g) || [];
        const pdfIgnore = new Set([
          "stream", "endstream", "obj", "endobj", "xref", "trailer", "startxref",
          "Catalog", "Pages", "Page", "Parent", "MediaBox", "Contents", "Resources",
          "Font", "Type", "TrueType", "Encoding", "Widths", "BaseFont", "Length",
          "Filter", "FlateDecode", "Length1", "Subtype",
        ]);
        const valid = words.filter((w) => !pdfIgnore.has(w));
        if (valid.length > 5) {
          cleanText = valid.slice(0, 300).join(" ");
        }
      }

      const cleanFileName = file.name.replace(/\.pdf$/i, "").replace(/[_-]/g, " ");
      return `${cleanFileName}. ${cleanText}`.slice(0, 4000);
    } catch (e) {
      console.warn("PDF text parse notice:", e);
      return file.name.replace(/\.pdf$/i, "").replace(/[_-]/g, " ");
    }
  };

  const lastLoadedPdfVersionRef = useRef<number>(0);
  const lastLoadedFileUrlRef = useRef<string>("");
  const lastProcessedPdfUrlRef = useRef<string>("");
  const lastLoadedFileSignatureRef = useRef<string>("");
  const inFlightFileUrlRef = useRef<string>("");
  const inFlightFileSignatureRef = useRef<string>("");
  const failedPdfFetchRef = useRef<{ url: string; count: number; lastAttempt: number }>({
    url: "",
    count: 0,
    lastAttempt: 0,
  });
  const [activeRemoteFileUrl, setActiveRemoteFileUrl] = useState<string>("");
  const pendingRemoteFileMetaRef = useRef<{
    fileName: string;
    pageNum: number;
    version: number;
    fileType?: BoardFileType;
    activeSheet?: string;
    onAfterLoad?: () => void;
  } | null>(null);
  const pdfUrlRef = useRef<string | null>(null);
  const pdfFileNameRef = useRef<string | null>(null);
  const pdfPageImagesCountRef = useRef<number>(0);
  const isLiveKitConnectedRef = useRef<boolean>(false);
  const hasRemoteTeacherRef = useRef<boolean>(false);
  const consecutiveEmptyHttpPollsRef = useRef<number>(0);
  const hasRequestedInitialSyncRef = useRef<boolean>(false);
  const hasSyncedForTeacherRef = useRef<boolean>(false);
  pdfUrlRef.current = pdfUrl;
  pdfFileNameRef.current = pdfFileName;
  pdfPageImagesCountRef.current = pdfPageImages.length;

  const normalizeBoardFileUrl = useCallback((rawUrl?: string | null): string => {
    const trimmed = String(rawUrl || "").trim();
    if (!trimmed) return "";
    const cleanApiBase = API_BASE.replace(/\/+$/, "");
    const resolved = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `${cleanApiBase}${trimmed.startsWith("/") ? "" : "/"}${trimmed}`;
    const qIdx = resolved.indexOf("?");
    if (qIdx === -1) return resolved.replace(/\/+$/, "");
    const basePart = resolved.slice(0, qIdx).replace(/\/+$/, "");
    const queryPart = resolved.slice(qIdx);
    return `${basePart}${queryPart}`;
  }, []);

  const getBoardFileBaseSignature = useCallback(
    (normalizedUrl: string, fileName?: string | null): string => {
      const baseOnly = normalizedUrl.split("?")[0].replace(/\/+$/, "").toLowerCase();
      const nameOnly = String(fileName || "").trim().toLowerCase();
      return `${baseOnly}|${nameOnly}`;
    },
    []
  );

  const isBoardFileAlreadyLoaded = useCallback(
    (rawUrl?: string | null, version = 0, fileName?: string | null): boolean => {
      const fullUrl = normalizeBoardFileUrl(rawUrl);
      if (!fullUrl && !version) return false;
      const hasRenderedContent =
        activeFileTypeRef.current !== "pdf" || pdfPageImagesCountRef.current > 0;
      if (!hasRenderedContent) return false;
      if (fullUrl && fullUrl === lastProcessedPdfUrlRef.current) return true;
      if (version > 0 && version === lastLoadedPdfVersionRef.current) return true;
      if (fullUrl && fullUrl === lastLoadedFileUrlRef.current) return true;
      if (
        !version &&
        fullUrl &&
        lastLoadedFileSignatureRef.current !== "" &&
        getBoardFileBaseSignature(fullUrl, fileName) === lastLoadedFileSignatureRef.current
      ) {
        return true;
      }
      return false;
    },
    [normalizeBoardFileUrl, getBoardFileBaseSignature]
  );

  const serverPdfMetaRef = useRef<{
    pdfUrl: string;
    fileName: string;
    fileType: BoardFileType;
    fileExt?: string;
    version: number;
  } | null>(null);
  const strokesByPageRef = useRef<Record<number, DrawAction[]>>({});
  const activeStrokeRef = useRef<DrawAction | null>(null);
  const lastViewportEmitTsRef = useRef<number>(0);
  const viewportTrailingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestScaleRef = useRef<number>(1.0);
  const latestPageRef = useRef<number>(1);
  const broadcastViewportRef = useRef<
    | ((payload: {
      pageNum: number;
      zoom: number;
      scrollRatioX: number;
      scrollRatioY: number;
      pdfFileName?: string | null;
    }) => void)
    | null
  >(null);
  latestScaleRef.current = scale;
  latestPageRef.current = currentPdfPage;

  // Güvenli yayın sarmalayıcı: PDF/viewport/şablon/izin paketlerini yalnızca eğitmen yayınlayabilir
  const teacherPublish = useCallback(
    (payload: Record<string, any>, options?: { reliable?: boolean }) => {
      if (!isTeacher) return;
      publishBoardData(payload, options);
    },
    [isTeacher, publishBoardData]
  );

  // Ortak çalışma yayın sarmalayıcı: eğitmen her zaman, öğrenci yalnızca aktif izin varken çizim gönderir
  const boardDrawPublish = useCallback(
    (payload: Record<string, any>, options?: { reliable?: boolean }) => {
      if (!isTeacher && !allowStudentDrawRef.current) return;
      const authorRole: "teacher" | "student" = isTeacher ? "teacher" : "student";
      const authorName =
        localName || userProfile.full_name || userProfile.username || (isTeacher ? "Eğitmen" : "Öğrenci");
      publishBoardData(
        {
          ...payload,
          authorRole,
          authorIdentity: localIdentity,
          authorName,
        },
        options
      );
    },
    [isTeacher, localIdentity, localName, userProfile.full_name, userProfile.username, publishBoardData]
  );

  // Öğrenci kalem izni kapatıldığı anda aktif çizimi, lazeri ve metin kutusunu sıfırla
  const revokeLocalStudentDraw = useCallback(() => {
    allowStudentDrawRef.current = false;
    setAllowStudentDraw(false);
    setStudentDrawNotice(false);
    setTextInputBox(null);
    setActiveTool("pan");
    isDrawingRef.current = false;
    isLaserDownRef.current = false;
    activeStrokeRef.current = null;
    lastCoordRef.current = null;
    startCoordRef.current = null;
    lastShapeEndRef.current = null;
    shapeSnapshotRef.current = null;
    setLaserTrail([]);
    setLaserPings([]);
    redrawAllStrokesRef.current();
  }, []);

  // Normalize edilmiş (0..1) tek bir DrawAction'ı canvas'a çizer
  const renderNormalizedAction = useCallback(
    (ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, action: DrawAction) => {
      const w = canvas.width || 1;
      const h = canvas.height || 1;
      ctx.save();
      if (action.kind === "freehand" && action.points && action.points.length > 0) {
        if (action.tool === "highlighter") {
          ctx.globalCompositeOperation = "multiply";
          ctx.globalAlpha = 0.36;
          ctx.strokeStyle = action.color || "#facc15";
        } else if (action.tool === "eraser") {
          ctx.globalCompositeOperation = "destination-out";
          ctx.globalAlpha = 1.0;
          ctx.strokeStyle = "#000000";
        } else {
          ctx.globalCompositeOperation = "source-over";
          ctx.globalAlpha = 1.0;
          ctx.strokeStyle =
            action.color || (action.tool === "pen_blue" ? "#3b82f6" : "#ef4444");
        }
        ctx.lineWidth = Math.max(1.5, (action.lineWidthRatio || 0.004) * w);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        const p0 = action.points[0];
        ctx.moveTo(p0.x * w, p0.y * h);
        if (action.points.length === 1) {
          ctx.lineTo(p0.x * w + 0.1, p0.y * h + 0.1);
        } else {
          for (let i = 1; i < action.points.length; i++) {
            ctx.lineTo(action.points[i].x * w, action.points[i].y * h);
          }
        }
        ctx.stroke();
      } else if (action.kind === "shape" && action.start && action.end) {
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 0.92;
        ctx.strokeStyle = action.color || "#38bdf8";
        ctx.lineWidth = Math.max(2, (action.lineWidthRatio || 0.003) * w);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        const sx = action.start.x * w;
        const sy = action.start.y * h;
        const ex = action.end.x * w;
        const ey = action.end.y * h;
        if (action.tool === "line") {
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(ex, ey);
          ctx.stroke();
        } else if (action.tool === "rect") {
          ctx.strokeRect(sx, sy, ex - sx, ey - sy);
        } else if (action.tool === "arrow") {
          const headLen = Math.max(10, 0.014 * w);
          const angle = Math.atan2(ey - sy, ex - sx);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(ex, ey);
          ctx.lineTo(
            ex - headLen * Math.cos(angle - Math.PI / 6),
            ey - headLen * Math.sin(angle - Math.PI / 6)
          );
          ctx.moveTo(ex, ey);
          ctx.lineTo(
            ex - headLen * Math.cos(angle + Math.PI / 6),
            ey - headLen * Math.sin(angle + Math.PI / 6)
          );
          ctx.stroke();
        } else if (action.tool === "circle") {
          const rx = Math.abs(ex - sx) / 2;
          const ry = Math.abs(ey - sy) / 2;
          ctx.beginPath();
          ctx.ellipse(
            Math.min(sx, ex) + rx,
            Math.min(sy, ey) + ry,
            Math.max(rx, 1),
            Math.max(ry, 1),
            0,
            0,
            2 * Math.PI
          );
          ctx.stroke();
        }
      } else if (action.kind === "text" && action.text && typeof action.x === "number" && typeof action.y === "number") {
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 1.0;
        const fontPx = Math.max(14, Math.round((action.lineWidthRatio || 0.022) * w));
        ctx.font = `bold ${fontPx}px Inter, system-ui, sans-serif`;
        ctx.fillStyle = action.color || "#f8fafc";
        ctx.fillText(action.text, action.x * w, action.y * h);
      }
      ctx.restore();
    },
    []
  );

  // Sayfa bazlı katman optimizasyonu: yalnızca aktif sayfanın (currentPdfPage) çizimlerini render et
  const redrawAllStrokes = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const activePage = latestPageRef.current || 1;
    const actions = strokesByPageRef.current[activePage] || [];
    for (const act of actions) {
      renderNormalizedAction(ctx, canvas, act);
    }
  }, [renderNormalizedAction]);
  redrawAllStrokesRef.current = redrawAllStrokes;

  useEffect(() => {
    latestPageRef.current = currentPdfPage;
    redrawAllStrokes();
  }, [currentPdfPage, redrawAllStrokes]);

  // Eğitmen görünüm (scroll / pan / zoom / sayfa) oranlarını 50ms throttle ile yayınlar
  const emitViewportThrottled = useCallback(
    (overrides?: { pageNum?: number; zoom?: number }) => {
      if (!isTeacher) return;
      const sendNow = () => {
        const el = scrollContainerRef.current;
        const maxScrollY = el ? Math.max(1, el.scrollHeight - el.clientHeight) : 1;
        const maxScrollX = el ? Math.max(1, el.scrollWidth - el.clientWidth) : 1;
        const scrollRatioY = el ? Math.max(0, Math.min(1, el.scrollTop / maxScrollY)) : 0;
        const scrollRatioX = el ? Math.max(0, Math.min(1, el.scrollLeft / maxScrollX)) : 0;
        lastViewportEmitTsRef.current = Date.now();
        const payload = {
          pageNum: overrides?.pageNum ?? latestPageRef.current,
          zoom: overrides?.zoom ?? latestScaleRef.current,
          scrollRatioX,
          scrollRatioY,
        };
        teacherPublish(
          {
            type: "BOARD_VIEWPORT",
            ...payload,
          },
          { reliable: true }
        );
        broadcastViewportRef.current?.({
          ...payload,
          pdfFileName: pdfFileNameRef.current || null,
        });
      };

      const elapsed = Date.now() - lastViewportEmitTsRef.current;
      if (elapsed >= 50) {
        if (viewportTrailingTimerRef.current) {
          clearTimeout(viewportTrailingTimerRef.current);
          viewportTrailingTimerRef.current = null;
        }
        sendNow();
      } else {
        if (viewportTrailingTimerRef.current) {
          clearTimeout(viewportTrailingTimerRef.current);
        }
        viewportTrailingTimerRef.current = setTimeout(() => {
          viewportTrailingTimerRef.current = null;
          sendNow();
        }, 55);
      }
    },
    [isTeacher, teacherPublish]
  );

  // Öğrenci ekranında gelen viewport (scrollRatioX / scrollRatioY) konumunu uygular
  const applyStudentViewportScroll = useCallback(
    (scrollRatioX?: number, scrollRatioY?: number) => {
      const applyOnce = () => {
        const el = scrollContainerRef.current;
        if (!el) return;
        if (typeof scrollRatioY === "number" && Number.isFinite(scrollRatioY)) {
          const maxY = Math.max(0, el.scrollHeight - el.clientHeight);
          el.scrollTop = Math.max(0, Math.min(maxY, scrollRatioY * maxY));
        }
        if (typeof scrollRatioX === "number" && Number.isFinite(scrollRatioX)) {
          const maxX = Math.max(0, el.scrollWidth - el.clientWidth);
          el.scrollLeft = Math.max(0, Math.min(maxX, scrollRatioX * maxX));
        }
      };
      requestAnimationFrame(applyOnce);
      setTimeout(applyOnce, 80);
    },
    []
  );

  const renderPdfFromArrayBuffer = useCallback(
    async (arrayBuffer: ArrayBuffer, fileName: string, targetPage = 1, sourceUrl = "") => {
      const canonicalKey = sourceUrl ? normalizeBoardFileUrl(sourceUrl) : "";
      // Idempotent koruma: Gelen PDF URL halihazırda işlenmişse anında dön, overlay'i ASLA true yapma
      if (
        canonicalKey &&
        canonicalKey === lastProcessedPdfUrlRef.current &&
        pdfPageImagesCountRef.current > 0
      ) {
        return { pages: [] as string[], text: "" };
      }

      setPdfFileName(fileName);
      setPdfUrl(canonicalKey || "remote-synced");
      if (
        boardBackgroundRef.current === "blank_light" ||
        boardBackgroundRef.current === "blank_dark"
      ) {
        setBoardBackground("none");
      }
      setScale(1.0);
      setPan({ x: 0, y: 0 });
      setIsPdfLoading(true);
      try {
        const pdfjs = await loadPdfJs();
        if (!pdfjs) return { pages: [] as string[], text: "" };
        const loadingTask = pdfjs.getDocument({ data: arrayBuffer });
        const pdfDoc = await loadingTask.promise;
        const pages: string[] = [];
        let collectedText = "";
        const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
        const renderScale = Math.min(3, Math.max(2.0, 1.5 * dpr));

        for (let i = 1; i <= pdfDoc.numPages; i++) {
          const page = await pdfDoc.getPage(i);
          try {
            const textContent = await page.getTextContent();
            const pageStr = textContent.items
              .map((it: any) => it.str)
              .join(" ")
              .replace(/\s+/g, " ")
              .trim();
            if (pageStr) {
              collectedText += `\n[Sayfa ${i}]: ` + pageStr;
            }
          } catch { }

          const viewport = page.getViewport({ scale: renderScale });
          const tempCanvas = document.createElement("canvas");
          tempCanvas.width = Math.ceil(viewport.width);
          tempCanvas.height = Math.ceil(viewport.height);
          const tempCtx = tempCanvas.getContext("2d", { alpha: false });
          if (tempCtx) {
            tempCtx.fillStyle = "#ffffff";
            tempCtx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);
            await page.render({ canvasContext: tempCtx, viewport }).promise;
            pages.push(tempCanvas.toDataURL("image/jpeg", 0.94));
          }
        }

        if (pages.length > 0) {
          const clamped = Math.max(1, Math.min(pages.length, targetPage));
          pdfPageImagesCountRef.current = pages.length;
          if (canonicalKey) {
            lastProcessedPdfUrlRef.current = canonicalKey;
          }
          setPdfPageImages(pages);
          setCurrentPdfPage(clamped);
          setTimeout(() => {
            const el = pdfPageRefs.current[clamped - 1];
            if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
          }, 120);
        }
        return { pages, text: collectedText.trim() };
      } catch (err) {
        console.warn("PDF.js render hatası:", err);
        return { pages: [] as string[], text: "" };
      } finally {
        setIsPdfLoading(false);
      }
    },
    [loadPdfJs, normalizeBoardFileUrl]
  );

  const resetUniversalFileViewerState = useCallback(() => {
    pdfPageImagesCountRef.current = 0;
    setPdfPageImages([]);
    setWordHtml("");
    setExcelSheets([]);
    setExcelSheetsHtml({});
    setExcelSheetsData({});
    setActiveExcelSheet("");
    setIsDocEditMode(false);
    setPptSlides([]);
    pptSlidesRef.current = [];
    lastPptxBufferRef.current = null;
    appliedDocEditsStampRef.current = 0;
    setIsPptxFile(false);
    setPptxConvertedPdfUrl(null);
    setPptxOriginalUrl(null);
    setPptxViewMode("editable");
    setPptxFallbackNotice(false);
    setPptxConversionError(null);
    pptxConvertedPdfPagesRef.current = [];
    setImageFileUrl(null);
    setActiveFileType("pdf");
  }, []);

  const renderUniversalFileFromArrayBuffer = useCallback(
    async (
      arrayBuffer: ArrayBuffer,
      fileName: string,
      targetPage = 1,
      explicitFileType?: BoardFileType,
      targetSheet?: string,
      sourceUrl = ""
    ) => {
      const resolvedType = explicitFileType || detectBoardFileType(fileName);
      const canonicalKey = sourceUrl ? normalizeBoardFileUrl(sourceUrl) : "";
      if (
        canonicalKey &&
        canonicalKey === lastProcessedPdfUrlRef.current &&
        (resolvedType !== "pdf" || pdfPageImagesCountRef.current > 0)
      ) {
        return { pages: [] as string[], text: "" };
      }

      if (resolvedType === "pdf") {
        setActiveFileType("pdf");
        setWordHtml("");
        setExcelSheets([]);
        setExcelSheetsHtml({});
        setActiveExcelSheet("");
        setPptSlides([]);
        setImageFileUrl(null);
        return await renderPdfFromArrayBuffer(arrayBuffer, fileName, targetPage, canonicalKey);
      }

      // Önce activeFileType'ı güncelle ki yükleme sırasında asla PDF iframe dalına düşüp PPTX indirmesin
      setActiveFileType(resolvedType);
      setPdfFileName(fileName);
      setPdfUrl(canonicalKey || "remote-synced");
      pdfPageImagesCountRef.current = 0;
      setPdfPageImages([]);
      setScale(1.0);
      setPan({ x: 0, y: 0 });
      setIsPdfLoading(true);
      try {
        const parsed = await parseNonPdfBoardFile(arrayBuffer, fileName);
        setActiveFileType(parsed.fileType);
        setWordHtml(parsed.wordHtml || "");
        setExcelSheets(parsed.excelSheets || []);
        setExcelSheetsHtml(parsed.excelSheetsHtml || {});
        setExcelSheetsData(parsed.excelSheetsData || {});
        setIsDocEditMode(false);
        const firstSheet = parsed.excelSheets?.[0] || "";
        setActiveExcelSheet(
          targetSheet && (parsed.excelSheetsData?.[targetSheet] || parsed.excelSheetsHtml?.[targetSheet])
            ? targetSheet
            : firstSheet
        );
        setPptSlides(parsed.pptSlides || []);
        pptSlidesRef.current = parsed.pptSlides || [];
        if (parsed.fileType === "ppt") {
          lastPptxBufferRef.current = arrayBuffer.slice(0);
          setIsPptxFile(true);
        } else {
          lastPptxBufferRef.current = null;
          setIsPptxFile(false);
          setPptxConvertedPdfUrl(null);
          setPptxOriginalUrl(null);
          setPptxFallbackNotice(false);
    setPptxConversionError(null);
          pptxConvertedPdfPagesRef.current = [];
        }
        appliedDocEditsStampRef.current = 0;
        setImageFileUrl(parsed.imageDataUrl || null);
        const totalSlides = parsed.pptSlides?.length || 1;
        setCurrentPdfPage(Math.max(1, Math.min(totalSlides, targetPage || 1)));
        if (canonicalKey) {
          lastProcessedPdfUrlRef.current = canonicalKey;
        }
        setTimeout(() => syncCanvasSize(), 80);
        return { pages: [] as string[], text: parsed.textContext };
      } catch (err) {
        console.warn("Evrensel dosya çözümleme hatası:", err);
        return { pages: [] as string[], text: fileName };
      } finally {
        setIsPdfLoading(false);
      }
    },
    [normalizeBoardFileUrl, renderPdfFromArrayBuffer, syncCanvasSize]
  );

  const fetchAndRenderServerPdf = useCallback(
    async (
      pdfPathOrUrl: string,
      fileName: string,
      pageNum = 1,
      version = 0,
      fileType?: BoardFileType,
      activeSheet?: string
    ) => {
      const fullUrl = normalizeBoardFileUrl(pdfPathOrUrl);
      if (!fullUrl) return;
      const fileSig = getBoardFileBaseSignature(fullUrl, fileName);

      // Aynı PDF/dosya zaten yüklü ve işlenmişse ASLA yeniden indirme veya isPdfLoading(true) yapma
      if (
        fullUrl === lastProcessedPdfUrlRef.current ||
        isBoardFileAlreadyLoaded(fullUrl, version, fileName)
      ) {
        if (pageNum >= 1 && pageNum !== latestPageRef.current) {
          setCurrentPdfPage(pageNum);
          const el = pdfPageRefs.current[Math.max(0, pageNum - 1)];
          if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        if (activeSheet && activeSheet !== activeExcelSheetRef.current) {
          setActiveExcelSheet(activeSheet);
        }
        return;
      }

      // Aynı hatalı URL'de 3 sn'de bir overlay yanıp sönmesini önlemek için kısa bekleme koruması
      const failInfo = failedPdfFetchRef.current;
      if (
        failInfo.url === fullUrl &&
        failInfo.count >= 2 &&
        Date.now() - failInfo.lastAttempt < 15000
      ) {
        return;
      }

      if (
        inFlightFileUrlRef.current === fullUrl ||
        (inFlightFileSignatureRef.current !== "" && inFlightFileSignatureRef.current === fileSig)
      ) {
        return;
      }

      inFlightFileUrlRef.current = fullUrl;
      inFlightFileSignatureRef.current = fileSig;
      try {
        const res = await fetch(fullUrl);
        if (!res.ok) {
          failedPdfFetchRef.current = {
            url: fullUrl,
            count: failInfo.url === fullUrl ? failInfo.count + 1 : 1,
            lastAttempt: Date.now(),
          };
          return;
        }
        const buf = await res.arrayBuffer();
        const detectedType = fileType || detectBoardFileType(fileName, res.headers.get("content-type"));
        if (version) lastLoadedPdfVersionRef.current = version;
        lastLoadedFileUrlRef.current = fullUrl;
        lastLoadedFileSignatureRef.current = fileSig;
        const result = await renderUniversalFileFromArrayBuffer(
          buf,
          fileName || "Ders Dosyası",
          pageNum,
          detectedType,
          activeSheet,
          fullUrl
        );
        if (detectedType === "pdf" && (!result || result.pages.length === 0)) {
          failedPdfFetchRef.current = {
            url: fullUrl,
            count: failInfo.url === fullUrl ? failInfo.count + 1 : 1,
            lastAttempt: Date.now(),
          };
        } else {
          failedPdfFetchRef.current = { url: "", count: 0, lastAttempt: 0 };
        }
      } catch (err) {
        console.warn("Sunucu dosya indirme hatası:", err);
        failedPdfFetchRef.current = {
          url: fullUrl,
          count: failInfo.url === fullUrl ? failInfo.count + 1 : 1,
          lastAttempt: Date.now(),
        };
      } finally {
        if (inFlightFileUrlRef.current === fullUrl) {
          inFlightFileUrlRef.current = "";
        }
        if (inFlightFileSignatureRef.current === fileSig) {
          inFlightFileSignatureRef.current = "";
        }
      }
    },
    [
      normalizeBoardFileUrl,
      getBoardFileBaseSignature,
      isBoardFileAlreadyLoaded,
      renderUniversalFileFromArrayBuffer,
    ]
  );

  const fetchAndRenderServerPdfRef = useRef(fetchAndRenderServerPdf);
  fetchAndRenderServerPdfRef.current = fetchAndRenderServerPdf;

  // PDF/Dosya yükleme isteklerini tek noktadan kanonik URL ile planla: aynı URL ise state ve overlay asla tetiklenmez
  const scheduleRemoteBoardFileLoad = useCallback(
    (
      rawUrl: string,
      fileName: string,
      pageNum = 1,
      version = 0,
      fileType?: BoardFileType,
      activeSheet?: string,
      onAfterLoad?: () => void
    ) => {
      const normalizedUrl = normalizeBoardFileUrl(rawUrl);
      if (!normalizedUrl) return;

      if (
        normalizedUrl === lastProcessedPdfUrlRef.current ||
        isBoardFileAlreadyLoaded(normalizedUrl, version, fileName)
      ) {
        if (pageNum >= 1 && pageNum !== latestPageRef.current) {
          setCurrentPdfPage(pageNum);
          const el = pdfPageRefs.current[Math.max(0, pageNum - 1)];
          if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        if (activeSheet && activeSheet !== activeExcelSheetRef.current) {
          setActiveExcelSheet(activeSheet);
        }
        onAfterLoad?.();
        return;
      }

      pendingRemoteFileMetaRef.current = {
        fileName: fileName || "Ders Dosyası",
        pageNum,
        version,
        fileType,
        activeSheet,
        onAfterLoad,
      };
      setActiveRemoteFileUrl(normalizedUrl);
    },
    [normalizeBoardFileUrl, isBoardFileAlreadyLoaded]
  );

  // Yalnızca aktif belge URL'si (activeRemoteFileUrl) gerçekten değiştiğinde PDF'i indirip işler
  useEffect(() => {
    if (!activeRemoteFileUrl) return;
    if (
      activeRemoteFileUrl === lastProcessedPdfUrlRef.current &&
      (activeFileTypeRef.current !== "pdf" || pdfPageImagesCountRef.current > 0)
    ) {
      return;
    }
    const meta = pendingRemoteFileMetaRef.current;
    void fetchAndRenderServerPdfRef
      .current(
        activeRemoteFileUrl,
        meta?.fileName || "Ders Dosyası",
        meta?.pageNum || 1,
        meta?.version || 0,
        meta?.fileType,
        meta?.activeSheet
      )
      .then(() => {
        if (meta?.onAfterLoad) {
          setTimeout(meta.onAfterLoad, 140);
        }
      });
  }, [activeRemoteFileUrl]);

  const applyPptxViewModeLocally = useCallback(
    async (mode: "original" | "editable", convertedUrlOverride?: string | null) => {
      const targetConverted =
        convertedUrlOverride !== undefined ? convertedUrlOverride : pptxConvertedPdfUrlRef.current;

      if (mode === "original" && targetConverted) {
        setPptxViewMode("original");
        pptxViewModeRef.current = "original";
        setIsDocEditMode(false);
        setActiveFileType("pdf");
        if (pptxConvertedPdfPagesRef.current.length > 0) {
          pdfPageImagesCountRef.current = pptxConvertedPdfPagesRef.current.length;
          setPdfPageImages(pptxConvertedPdfPagesRef.current);
          setTimeout(() => syncCanvasSize(), 60);
          return;
        }
        try {
          const absUrl = normalizeBoardFileUrl(targetConverted);
          const res = await fetch(absUrl, { cache: "no-store" });
          if (res.ok) {
            const buf = await res.arrayBuffer();
            const rendered = await renderPdfFromArrayBuffer(
              buf,
              pdfFileNameRef.current || "presentation.pdf",
              latestPageRef.current || 1,
              absUrl
            );
            if (rendered.pages.length > 0) {
              pptxConvertedPdfPagesRef.current = rendered.pages;
              return;
            }
          }
        } catch (err) {
          console.warn("PPTX PDF önizleme yükleme hatası:", err);
        }
        // Dönüştürülmüş PDF yüklenemezse güvenli biçimde düzenlenebilir moda dön
        setPptxViewMode("editable");
        pptxViewModeRef.current = "editable";
        setPptxFallbackNotice(true);
        setActiveFileType("ppt");
        return;
      }

      setPptxViewMode("editable");
      pptxViewModeRef.current = "editable";
      setActiveFileType("ppt");
      setTimeout(() => syncCanvasSize(), 60);
    },
    [normalizeBoardFileUrl, renderPdfFromArrayBuffer, syncCanvasSize]
  );

  const handleSwitchPptxViewMode = useCallback(
    (mode: "original" | "editable") => {
      if (!isTeacher && !allowStudentDrawRef.current) return;
      void applyPptxViewModeLocally(mode);
      if (isTeacher && classId) {
        const roomKeyLower = classId.trim().toLowerCase();
        fetch(
          `${API_BASE}/api/v1/classroom/classes/${encodeURIComponent(roomKeyLower)}/board-state`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ pptxViewMode: mode }),
          }
        ).catch(() => {});
        teacherPublish(
          { type: "PPTX_VIEW_MODE", mode, senderId: localIdentity || undefined },
          { reliable: true }
        );
      }
    },
    [applyPptxViewModeLocally, classId, isTeacher, localIdentity, teacherPublish]
  );

  // Öğrenci hem ilk girişte hem de her 3 saniyede bir GET /board-state ile HTTP yedek senkronu yapar:
  // file_url/pdf_url veya has_active_session === true döndüğünde Waiting ekranını kaldırıp tahtayı açar
  useEffect(() => {
    if (isTeacher || !classId) return;
    let active = true;
    const syncBoardStateViaHttp = async () => {
      try {
        const roomKeyLower = classId.trim().toLowerCase();
        const activeSid = String(liveSessionId || sessionId || "").trim();
        const qs = activeSid ? `?session_id=${encodeURIComponent(activeSid)}` : "";
        const res = await fetch(
          `${API_BASE}/api/v1/classroom/classes/${encodeURIComponent(roomKeyLower)}/board-state${qs}`,
          { cache: "no-store" }
        );
        if (!res.ok || !active) return;
        const data = await res.json();
        if (data?.status === "completed" || data?.session_status === "completed") {
          triggerLessonEndedForStudent();
          return;
        }
        const remoteSid = String(data?.session_id || "").trim();
        const isStaleSession = Boolean(activeSid && remoteSid && remoteSid !== activeSid);
        const remoteUrl = data?.file_url || data?.pdf_url;
        const hasRemoteFile = Boolean((data?.has_file || data?.has_pdf) && remoteUrl);

        if (data?.has_active_session === true || (!isStaleSession && hasRemoteFile)) {
          setIsInstructorPresent(true);
        }

        if (!hasRemoteFile || isStaleSession) {
          // LiveKit bağlıyken veya eğitmen odadayken HTTP polling mevcut yüklü PDF'i ASLA silmesin
          // (dosya temizleme işlemi LiveKit FILE_CLEARED / PDF_CLEARED sinyaliyle güvenilir olarak yapılır).
          if (isLiveKitConnectedRef.current || hasRemoteTeacherRef.current) {
            consecutiveEmptyHttpPollsRef.current = 0;
            return;
          }
          consecutiveEmptyHttpPollsRef.current += 1;
          if (
            active &&
            consecutiveEmptyHttpPollsRef.current >= 2 &&
            (lastLoadedPdfVersionRef.current !== 0 || lastLoadedFileUrlRef.current !== "")
          ) {
            lastLoadedPdfVersionRef.current = 0;
            lastLoadedFileUrlRef.current = "";
            lastProcessedPdfUrlRef.current = "";
            lastLoadedFileSignatureRef.current = "";
            inFlightFileUrlRef.current = "";
            inFlightFileSignatureRef.current = "";
            setActiveRemoteFileUrl("");
            setPdfFile(null);
            setPdfUrl(null);
            setPdfFileName(null);
            resetUniversalFileViewerState();
            setCurrentPdfPage(1);
            serverPdfMetaRef.current = null;
          }
          return;
        }

        consecutiveEmptyHttpPollsRef.current = 0;

        if (active) {
          const incomingVersion = Number(data.version || 0);
          const incomingName = data.active_pdf_filename || "Ders Dosyası";
          const incomingPage = Number(data.page_num || 1);
          const incomingSheet = data.active_sheet || undefined;

          const applySavedDocEditsFromPayload = (edits: any) => {
            if (!edits || typeof edits !== "object") return;
            const stamp = Number(edits.updatedAt || 0);
            if (stamp <= appliedDocEditsStampRef.current) return;
            appliedDocEditsStampRef.current = stamp;
            if (edits.sheets && typeof edits.sheets === "object") {
              setExcelSheetsData(edits.sheets);
              excelSheetsDataRef.current = edits.sheets;
            }
            if (typeof edits.html === "string") {
              setWordHtml(edits.html);
              wordHtmlRef.current = edits.html;
            }
            if (edits.slideTexts && typeof edits.slideTexts === "object") {
              setPptSlides((prev) => {
                const next = prev.map((s, sIdx) => {
                  const slideMap =
                    edits.slideTexts[String(sIdx)] || edits.slideTexts[sIdx];
                  if (!slideMap || typeof slideMap !== "object") return s;
                  const nextTitle =
                    typeof slideMap["0"] === "string"
                      ? slideMap["0"]
                      : typeof slideMap[0] === "string"
                      ? slideMap[0]
                      : s.title;
                  const nextBullets = s.bullets.map((b, bIdx) => {
                    const key = String(bIdx + 1);
                    return typeof slideMap[key] === "string"
                      ? slideMap[key]
                      : typeof slideMap[bIdx + 1] === "string"
                      ? slideMap[bIdx + 1]
                      : b;
                  });
                  return { ...s, title: nextTitle, bullets: nextBullets };
                });
                pptSlidesRef.current = next;
                return next;
              });
            }
          };

          scheduleRemoteBoardFileLoad(
            remoteUrl,
            incomingName,
            incomingPage,
            incomingVersion,
            data.file_type || undefined,
            incomingSheet,
            () => applySavedDocEditsFromPayload(data?.savedDocEdits)
          );
          if (data?.savedDocEdits) {
            applySavedDocEditsFromPayload(data.savedDocEdits);
          }

          const incomingConverted = data?.convertedPdfUrl || null;
          const incomingOriginal = data?.originalUrl || null;
          const incomingMode: "original" | "editable" =
            data?.pptxViewMode === "editable" ? "editable" : "original";
          const isRemotePptx =
            data?.file_type === "ppt" ||
            data?.fileExt === "ppt" ||
            data?.fileExt === "pptx" ||
            String(incomingName || "").toLowerCase().endsWith(".pptx") ||
            String(incomingName || "").toLowerCase().endsWith(".ppt");
          if (isRemotePptx) {
            setIsPptxFile(true);
            setPptxOriginalUrl(incomingOriginal || remoteUrl);
            setPptxConvertedPdfUrl(incomingConverted);
            setPptxConversionError(data?.conversionError || null);
            if (!incomingConverted) {
              setPptxFallbackNotice(true);
              if (pptxViewModeRef.current !== "editable") {
                void applyPptxViewModeLocally("editable", null);
              }
            } else if (incomingMode !== pptxViewModeRef.current) {
              void applyPptxViewModeLocally(incomingMode, incomingConverted);
            }
          }
        }
      } catch { }
    };

    syncBoardStateViaHttp();
    const httpPollTimer = setInterval(() => {
      if (isEndingLessonRef.current) return;
      void syncBoardStateViaHttp();
    }, 3000);
    httpPollTimerRef.current = httpPollTimer;
    return () => {
      active = false;
      clearInterval(httpPollTimer);
      if (httpPollTimerRef.current === httpPollTimer) {
        httpPollTimerRef.current = null;
      }
    };
  }, [
    isTeacher,
    classId,
    liveSessionId,
    sessionId,
    scheduleRemoteBoardFileLoad,
    resetUniversalFileViewerState,
  ]);

  // Evrensel Dosya Yükleme (PDF, Word, Excel, PowerPoint, Görsel): Yerel render + Backend /board-file upload + LiveKit DataChannel broadcast
  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setPdfFile(file);

    const detectedType = detectBoardFileType(file.name, file.type);
    setActiveFileType(detectedType);
    setPdfFileName(file.name);
    // PPTX/DOCX/XLSX dosyalarını asla blob URL ile iframe'e verme (tarayıcı indirmesini tetikler)
    if (detectedType === "pdf") {
      const url = URL.createObjectURL(file);
      setPdfUrl(url);
    } else {
      setPdfUrl("local-parsed");
    }

    let extractedFullText = "";
    try {
      const arrayBuffer = await file.arrayBuffer();
      const rendered = await renderUniversalFileFromArrayBuffer(arrayBuffer, file.name, 1, detectedType);
      if (rendered.text.length > 10) {
        extractedFullText = rendered.text;
      }

      // Sunucuya dosyayı yükle ve LiveKit DataChannel ile tüm öğrencilere bildir
      const activeSid = String(liveSessionId || sessionId || "").trim();
      const formData = new FormData();
      formData.append("file", file);
      if (activeSid) {
        formData.append("session_id", activeSid);
      }
      const uploadRes = await fetch(
        `${API_BASE}/api/v1/classroom/classes/${encodeURIComponent(classId.trim().toLowerCase())}/board-file`,
        {
          method: "POST",
          body: formData,
        }
      );
      if (uploadRes.ok) {
        const data = await uploadRes.json();
        const ver = data.version || Date.now();
        const servedUrl = data.file_url || data.pdf_url;
        const servedType: BoardFileType = data.file_type || detectedType;
        const servedExt =
          data.file_ext ||
          (file.name.includes(".") ? `.${file.name.split(".").pop()?.toLowerCase()}` : undefined);
        lastLoadedPdfVersionRef.current = ver;
        if (servedUrl) {
          const normalizedServed = normalizeBoardFileUrl(servedUrl);
          lastLoadedFileUrlRef.current = normalizedServed;
          lastProcessedPdfUrlRef.current = normalizedServed;
          lastLoadedFileSignatureRef.current = getBoardFileBaseSignature(
            normalizedServed,
            data.active_pdf_filename || file.name
          );
        }
        serverPdfMetaRef.current = {
          pdfUrl: servedUrl,
          fileName: data.active_pdf_filename || file.name,
          fileType: servedType,
          fileExt: servedExt,
          version: ver,
        };
        if (detectedType === "ppt" || servedType === "ppt") {
          const convUrl = data.convertedPdfUrl || null;
          const origUrl = data.originalUrl || servedUrl;
          setIsPptxFile(true);
          setPptxOriginalUrl(origUrl);
          setPptxConvertedPdfUrl(convUrl);
          setPptxConversionError(data?.conversionError || null);
          pptxConvertedPdfPagesRef.current = [];
          if (convUrl) {
            setPptxFallbackNotice(false);
    setPptxConversionError(null);
            void applyPptxViewModeLocally("original", convUrl);
          } else {
            setPptxFallbackNotice(true);
            setPptxViewMode("editable");
            pptxViewModeRef.current = "editable";
          }
        }
        await publishBoardData(
          {
            type: "FILE_UPDATED",
            pdfUrl: servedUrl,
            fileUrl: servedUrl,
            originalUrl: data.originalUrl || servedUrl,
            convertedPdfUrl: data.convertedPdfUrl || null,
            pptxViewMode: data.pptxViewMode || (data.convertedPdfUrl ? "original" : "editable"),
            fileName: data.active_pdf_filename || file.name,
            fileType: servedType,
            fileExt: servedExt,
            pageNum: 1,
            activeSheet: activeExcelSheetRef.current || undefined,
            version: ver,
            sessionId: data.session_id || activeSid || undefined,
          },
          { reliable: true }
        );
      }
    } catch (err) {
      console.warn("Dosya yükleme/yayınlama hatası:", err);
    }

    if (!extractedFullText && detectedType === "pdf") {
      extractedFullText = await extractTextFromPdf(file);
    }
    setPdfTextContext(extractedFullText);
  };

  const handleClearPdf = () => {
    if (!isTeacher) return;
    if (pdfUrl && pdfUrl.startsWith("blob:")) {
      URL.revokeObjectURL(pdfUrl);
    }
    setPdfFile(null);
    setPdfUrl(null);
    setPdfFileName(null);
    setPdfTextContext("");
    resetUniversalFileViewerState();
    setCurrentPdfPage(1);
    setScale(1.0);
    setPan({ x: 0, y: 0 });
    strokesByPageRef.current = {};
    serverPdfMetaRef.current = null;
    lastLoadedPdfVersionRef.current = 0;
    lastLoadedFileUrlRef.current = "";
    lastProcessedPdfUrlRef.current = "";
    lastLoadedFileSignatureRef.current = "";
    inFlightFileUrlRef.current = "";
    inFlightFileSignatureRef.current = "";
    pdfPageImagesCountRef.current = 0;
    setActiveRemoteFileUrl("");
    handleClearCanvas();
    broadcastPdfClear();
    const roomKeyLower = String(classId || "").trim().toLowerCase();
    fetch(
      `${API_BASE}/api/v1/classroom/classes/${encodeURIComponent(roomKeyLower)}/board-state`,
      {
        method: "DELETE",
      }
    ).catch(() => { });
    teacherPublish({ type: "PDF_CLEARED" }, { reliable: true });
  };

  const handleGoToPdfPage = (pageNum: number) => {
    if (!isTeacher) return;
    const totalCount = activeFileType === "ppt" ? pptSlides.length : pdfPageImages.length;
    if (totalCount === 0) return;
    const clamped = Math.max(1, Math.min(totalCount, pageNum));
    setCurrentPdfPage(clamped);
    if (activeFileType === "pdf") {
      const el = pdfPageRefs.current[clamped - 1];
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    } else {
      setTimeout(() => syncCanvasSize(), 60);
    }
    broadcastPdfPage(clamped);
    fetch(
      `${API_BASE}/api/v1/classroom/classes/${encodeURIComponent(classId)}/board-state`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ page_num: clamped }),
      }
    ).catch(() => { });
    teacherPublish({ type: "PDF_PAGE", pageNum: clamped });
    emitViewportThrottled({ pageNum: clamped });
    if (serverPdfMetaRef.current) {
      teacherPublish({
        type: "FILE_UPDATED",
        pdfUrl: serverPdfMetaRef.current.pdfUrl,
        fileUrl: serverPdfMetaRef.current.pdfUrl,
        fileName: serverPdfMetaRef.current.fileName,
        fileType: serverPdfMetaRef.current.fileType,
        fileExt: serverPdfMetaRef.current.fileExt,
        pageNum: clamped,
        version: serverPdfMetaRef.current.version,
      });
    }
  };

  const handleSelectExcelSheet = useCallback(
    (sheetName: string) => {
      if (!isTeacher || !sheetName) return;
      setActiveExcelSheet(sheetName);
      setTimeout(() => syncCanvasSize(), 60);
      fetch(
        `${API_BASE}/api/v1/classroom/classes/${encodeURIComponent(classId)}/board-state`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ active_sheet: sheetName }),
        }
      ).catch(() => { });
      teacherPublish({ type: "FILE_SHEET", activeSheet: sheetName }, { reliable: true });
    },
    [isTeacher, classId, syncCanvasSize, teacherPublish]
  );

  // Zoom Kontrolleri (Yalnızca Eğitmen)
  const handleZoomIn = () => {
    if (!isTeacher) return;
    setScale((prev) => {
      const next = Math.min(2.5, +(prev + 0.15).toFixed(2));
      emitViewportThrottled({ zoom: next });
      return next;
    });
  };

  const handleZoomOut = () => {
    if (!isTeacher) return;
    setScale((prev) => {
      const next = Math.max(0.8, +(prev - 0.15).toFixed(2));
      emitViewportThrottled({ zoom: next });
      return next;
    });
  };

  const handleResetZoom = () => {
    if (!isTeacher) return;
    setScale(1.0);
    setPan({ x: 0, y: 0 });
    emitViewportThrottled({ zoom: 1.0 });
  };

  // Eğitmen için Ctrl + Wheel / Pinch ile pürüzsüz yakınlaştırma
  useEffect(() => {
    if (!isTeacher) return;
    const sc = scrollContainerRef.current;
    if (!sc) return;
    const handleCtrlWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const step = e.deltaY < 0 ? 0.15 : -0.15;
      setScale((prev) => {
        const next = Math.max(0.75, Math.min(2.5, +(prev + step).toFixed(2)));
        emitViewportThrottled({ zoom: next });
        return next;
      });
    };
    sc.addEventListener("wheel", handleCtrlWheel, { passive: false });
    return () => sc.removeEventListener("wheel", handleCtrlWheel);
  }, [isTeacher, pdfUrl, isScreenSharing, isWhiteboardOpen, boardBackground, emitViewportThrottled]);

  // Eğitmen: Son çizimi geri al (öğrencinin yaptığı çizimler dahil)
  const handleUndoCanvas = useCallback(() => {
    if (!isTeacher) return;
    const pNum = latestPageRef.current || 1;
    const existing = strokesByPageRef.current[pNum] || [];
    if (existing.length === 0) return;
    const removed = existing[existing.length - 1];
    strokesByPageRef.current[pNum] = existing.slice(0, -1);
    redrawAllStrokes();
    setStrokeVersion((v) => v + 1);
    teacherPublish(
      { type: "DRAW_UNDO", pageNum: pNum, strokeId: removed.strokeId },
      { reliable: true }
    );
  }, [isTeacher, redrawAllStrokes, teacherPublish]);

  // Eğitmen için Ctrl+Z / Cmd+Z geri alma kısayolu
  useEffect(() => {
    if (!isTeacher) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== "z") return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || (e.target as HTMLElement | null)?.isContentEditable) {
        return;
      }
      e.preventDefault();
      handleUndoCanvas();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isTeacher, handleUndoCanvas]);

  // Çizimleri ve aktif sayfa katmanını (not/maske — öğrenci çizimleri dahil) temizle
  const handleClearCanvas = () => {
    if (!isTeacher) return;
    strokesByPageRef.current[currentPdfPage] = [];
    setPageStateMap((prev) => {
      if (!prev[currentPdfPage]) return prev;
      const next = { ...prev };
      delete next[currentPdfPage];
      return next;
    });
    redrawAllStrokes();
    setStrokeVersion((v) => v + 1);
    broadcastClear();
    teacherPublish({ type: "CLEAR_PAGE", pageNum: currentPdfPage }, { reliable: true });
  };

  // =========================================================================
  // AKILLI ÇEKMECE & SAYFA BAZLI KATMAN YÖNETİMİ
  // =========================================================================
  const ensureInteractiveStage = useCallback(() => {
    if (!pdfUrl && !isScreenSharing) {
      setIsWhiteboardOpen(true);
    }
  }, [pdfUrl, isScreenSharing]);

  const mutateActivePageLayer = useCallback(
    (
      updater: (current: ReturnType<typeof createEmptyPageLayer>) => ReturnType<typeof createEmptyPageLayer>,
      reliable?: boolean
    ) => {
      const pNum = latestPageRef.current || 1;
      setPageStateMap((prev) => {
        const base = prev[pNum] || createEmptyPageLayer();
        const updated = updater(base);
        const nextMap = { ...prev, [pNum]: updated };
        pageStateMapRef.current = nextMap;
        if (isTeacher && reliable !== undefined) {
          teacherPublish(
            { type: "PAGE_LAYER_SYNC", pageNum: pNum, layer: updated },
            { reliable }
          );
        }
        return nextMap;
      });
    },
    [isTeacher, teacherPublish]
  );

  const handleSelectBackground = useCallback(
    (bg: BoardBackgroundType) => {
      setBoardBackground(bg);
      if (bg !== "none") ensureInteractiveStage();
      if (isTeacher) {
        teacherPublish(
          { type: "BOARD_BG_TEMPLATE", background: bg, template: boardTemplateRef.current },
          { reliable: true }
        );
      }
    },
    [ensureInteractiveStage, isTeacher, teacherPublish]
  );

  const handleSelectTemplate = useCallback(
    (tpl: BoardTemplateType) => {
      setBoardTemplate(tpl);
      if (tpl !== "none") ensureInteractiveStage();
      if (isTeacher) {
        teacherPublish(
          { type: "BOARD_BG_TEMPLATE", background: boardBackgroundRef.current, template: tpl },
          { reliable: true }
        );
      }
    },
    [ensureInteractiveStage, isTeacher, teacherPublish]
  );

  const handleSpotlightChange = useCallback(
    (next: SpotlightState, reliable?: boolean) => {
      const normalized: SpotlightState = {
        ...next,
        active: next.active === true,
      };
      setSpotlight(normalized);
      spotlightRef.current = normalized;
      if (normalized.active) ensureInteractiveStage();
      if (isTeacher && reliable !== undefined) {
        teacherPublish(
          { type: "SPOTLIGHT_UPDATE", active: normalized.active, spotlight: normalized },
          { reliable }
        );
      }
    },
    [ensureInteractiveStage, isTeacher, teacherPublish]
  );

  // Eğitmen: Tüm sınıfa kalem ver / tüm izinleri tek tıkla geri al
  const handleToggleAllStudentDraw = useCallback(() => {
    if (!isTeacher) return;
    const currentlyActive =
      allowStudentDrawRef.current || Object.keys(allowedStudentIdentitiesRef.current).length > 0;
    if (currentlyActive) {
      allowStudentDrawRef.current = false;
      allowedStudentIdentitiesRef.current = {};
      setAllowStudentDraw(false);
      setAllowedStudentIdentities({});
      teacherPublish({ type: "STUDENT_DRAW_PERMISSION", allowed: false }, { reliable: true });
    } else {
      // PDF açık değilse eğitmenin 16:9 boş tahtasını aç ki öğrenci çizimleri anında görünsün
      if (!pdfUrl && !isScreenSharing) {
        setIsWhiteboardOpen(true);
        if (boardBackgroundRef.current === "none") {
          handleSelectBackground("blank_light");
        }
      }
      allowStudentDrawRef.current = true;
      allowedStudentIdentitiesRef.current = {};
      setAllowStudentDraw(true);
      setAllowedStudentIdentities({});
      teacherPublish(
        { type: "STUDENT_DRAW_PERMISSION", allowed: true, targetIdentity: "ALL" },
        { reliable: true }
      );
    }
  }, [isTeacher, pdfUrl, isScreenSharing, handleSelectBackground, teacherPublish]);

  const handleToggleStudentSnapshot = useCallback(() => {
    if (!isTeacher) return;
    const next = !allowStudentSnapshotRef.current;
    allowStudentSnapshotRef.current = next;
    setAllowStudentSnapshot(next);
    teacherPublish({ type: "STUDENT_SNAPSHOT_PERMISSION", allowed: next }, { reliable: true });
  }, [isTeacher, teacherPublish]);

  // Eğitmen: Katılımcı listesinden tek bir öğrenciye özel kalem yetkisi ver / geri al
  const handleToggleSingleStudentDraw = useCallback(
    (targetIdentity: string) => {
      if (!isTeacher || !targetIdentity) return;
      if (allowStudentDrawRef.current) {
        // Tüm sınıf açıksa yalnızca seçili öğrenciye odakla
        allowStudentDrawRef.current = false;
        const nextMap = { [targetIdentity]: true };
        allowedStudentIdentitiesRef.current = nextMap;
        setAllowStudentDraw(false);
        setAllowedStudentIdentities(nextMap);
        teacherPublish({ type: "STUDENT_DRAW_PERMISSION", allowed: false }, { reliable: true });
        teacherPublish(
          { type: "STUDENT_DRAW_PERMISSION", allowed: true, targetIdentity },
          { reliable: true }
        );
        return;
      }

      const alreadyAllowed = Boolean(allowedStudentIdentitiesRef.current[targetIdentity]);
      const nextMap = { ...allowedStudentIdentitiesRef.current };
      if (alreadyAllowed) {
        delete nextMap[targetIdentity];
      } else {
        if (!pdfUrl && !isScreenSharing) {
          setIsWhiteboardOpen(true);
          if (boardBackgroundRef.current === "none") {
            handleSelectBackground("blank_light");
          }
        }
        nextMap[targetIdentity] = true;
      }
      allowedStudentIdentitiesRef.current = nextMap;
      setAllowedStudentIdentities(nextMap);
      teacherPublish(
        { type: "STUDENT_DRAW_PERMISSION", allowed: !alreadyAllowed, targetIdentity },
        { reliable: true }
      );
    },
    [isTeacher, pdfUrl, isScreenSharing, handleSelectBackground, teacherPublish]
  );

  const handleAddStickyNote = useCallback(
    (color: StickyNoteColor) => {
      ensureInteractiveStage();
      const offset = (getPageLayer(pageStateMapRef.current, latestPageRef.current || 1).stickyNotes.length % 5) * 0.04;
      const newNote: StickyNoteItem = {
        id: `sn-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        x: +(0.14 + offset).toFixed(4),
        y: +(0.18 + offset).toFixed(4),
        text: "",
        color,
      };
      mutateActivePageLayer((cur) => ({ ...cur, stickyNotes: [...cur.stickyNotes, newNote] }), true);
    },
    [ensureInteractiveStage, mutateActivePageLayer]
  );

  const handleUpdateStickyNote = useCallback(
    (note: StickyNoteItem, reliable?: boolean) => {
      mutateActivePageLayer(
        (cur) => ({
          ...cur,
          stickyNotes: cur.stickyNotes.map((n) => (n.id === note.id ? note : n)),
        }),
        reliable
      );
    },
    [mutateActivePageLayer]
  );

  const handleDeleteStickyNote = useCallback(
    (id: string) => {
      mutateActivePageLayer(
        (cur) => ({ ...cur, stickyNotes: cur.stickyNotes.filter((n) => n.id !== id) }),
        true
      );
    },
    [mutateActivePageLayer]
  );

  const handleAddClozeMask = useCallback(
    (mask: ClozeMaskItem) => {
      ensureInteractiveStage();
      mutateActivePageLayer((cur) => ({ ...cur, clozeMasks: [...cur.clozeMasks, mask] }), true);
    },
    [ensureInteractiveStage, mutateActivePageLayer]
  );

  const handleToggleClozeMask = useCallback(
    (id: string) => {
      const pNum = latestPageRef.current || 1;
      setPageStateMap((prev) => {
        const base = prev[pNum] || createEmptyPageLayer();
        let nextRevealed = false;
        const clozeMasks = base.clozeMasks.map((m) => {
          if (m.id === id) {
            nextRevealed = !m.revealed;
            return { ...m, revealed: nextRevealed };
          }
          return m;
        });
        const nextMap = { ...prev, [pNum]: { ...base, clozeMasks } };
        pageStateMapRef.current = nextMap;
        if (isTeacher) {
          teacherPublish(
            { type: "CLOZE_TOGGLE", pageNum: pNum, id, revealed: nextRevealed },
            { reliable: true }
          );
        }
        return nextMap;
      });
    },
    [isTeacher, teacherPublish]
  );

  const handleMoveClozeMask = useCallback(
    (mask: ClozeMaskItem, reliable?: boolean) => {
      mutateActivePageLayer(
        (cur) => ({
          ...cur,
          clozeMasks: cur.clozeMasks.map((m) => (m.id === mask.id ? mask : m)),
        }),
        reliable
      );
    },
    [mutateActivePageLayer]
  );

  const handleDeleteClozeMask = useCallback(
    (id: string) => {
      mutateActivePageLayer(
        (cur) => ({ ...cur, clozeMasks: cur.clozeMasks.filter((m) => m.id !== id) }),
        true
      );
    },
    [mutateActivePageLayer]
  );

  const handleAddCapturedTerm = useCallback((word: string, note?: string) => {
    const clean = word.trim();
    if (!clean) return;
    setCapturedTerms((prev) => {
      if (prev.some((t) => t.word.toLowerCase() === clean.toLowerCase())) return prev;
      return [
        {
          id: `trm-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          word: clean,
          note,
          pageNum: latestPageRef.current || 1,
          ts: Date.now(),
        },
        ...prev,
      ];
    });
    setHighlightedWords((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
  }, []);

  const handleRemoveCapturedTerm = useCallback((id: string) => {
    setCapturedTerms((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const handleShareCapturedTerms = useCallback(
    (terms: CapturedTermItem[]) => {
      if (!isTeacher || terms.length === 0) return;
      teacherPublish({ type: "TERMS_SHARED", terms: terms.slice(0, 40) }, { reliable: true });
    },
    [isTeacher, teacherPublish]
  );

  // Canvas Koordinat Dönüşümü (kesinlikle PDF sahne kutusu stageRef üzerinden 0..1 normalize uyumlu)
  const getCanvasCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    const stage = stageRef.current || canvas;
    if (!canvas || !stage) return { x: 0, y: 0 };
    const stageRect = stage.getBoundingClientRect();
    if (stageRect.width <= 0 || stageRect.height <= 0) return { x: 0, y: 0 };
    const offsetX = Math.max(0, Math.min(stageRect.width, clientX - stageRect.left));
    const offsetY = Math.max(0, Math.min(stageRect.height, clientY - stageRect.top));
    const x = (offsetX / stageRect.width) * (canvas.width || 1);
    const y = (offsetY / stageRect.height) * (canvas.height || 1);
    return { x, y };
  };

  // Çizim Konfigürasyonu (Kalınlık sahne genişliğine göre orantılı)
  const setupContextForTool = (ctx: CanvasRenderingContext2D, tool: BoardDrawingTool) => {
    const cw = canvasRef.current?.width || 896;
    if (tool === "highlighter") {
      ctx.globalCompositeOperation = "multiply";
      ctx.globalAlpha = 0.36;
      ctx.lineWidth = Math.max(10, (22 / 896) * cw);
      ctx.strokeStyle = "#facc15";
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
    } else if (tool === "pen_red") {
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1.0;
      ctx.lineWidth = Math.max(1.5, (4 / 896) * cw);
      ctx.strokeStyle = penColor || "#ef4444";
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
    } else if (tool === "pen_blue") {
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1.0;
      ctx.lineWidth = Math.max(1.5, (4 / 896) * cw);
      ctx.strokeStyle = "#3b82f6";
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
    } else if (tool === "eraser") {
      ctx.globalCompositeOperation = "destination-out";
      ctx.globalAlpha = 1.0;
      ctx.lineWidth = Math.max(16, (32 / 896) * cw);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
    } else if (tool === "line" || tool === "circle" || tool === "rect" || tool === "arrow") {
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = Math.max(2, (3 / 896) * cw);
      ctx.strokeStyle = shapeColor;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
    }
  };

  // Canlı Öğretmen -> Öğrenci Tahta Senkronizasyonu (Supabase Realtime: board-room-${classId})
  const {
    isRealtimeConnected,
    broadcastDrawStroke,
    broadcastDrawShape,
    broadcastDrawText,
    broadcastLaser,
    broadcastClear,
    broadcastPdfState,
    broadcastViewport,
    broadcastPdfPage,
    broadcastPdfClear,
    startWebRtcBroadcast,
    stopWebRtcBroadcast,
  } = useBoardRealtimeSync({
    classId,
    isTeacher,
    onRemoteStroke: (payload: BoardStrokeEvent) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const sx = payload.canvasWidth > 0 ? canvas.width / payload.canvasWidth : 1;
      const sy = payload.canvasHeight > 0 ? canvas.height / payload.canvasHeight : 1;
      ctx.save();
      setupContextForTool(ctx, payload.tool);
      ctx.beginPath();
      ctx.moveTo(payload.from.x * sx, payload.from.y * sy);
      ctx.lineTo(payload.to.x * sx, payload.to.y * sy);
      ctx.stroke();
      ctx.restore();
    },
    onRemoteShape: (payload: BoardShapeEvent) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const sx = payload.canvasWidth > 0 ? canvas.width / payload.canvasWidth : 1;
      const sy = payload.canvasHeight > 0 ? canvas.height / payload.canvasHeight : 1;
      const startX = payload.start.x * sx;
      const startY = payload.start.y * sy;
      const currX = payload.end.x * sx;
      const currY = payload.end.y * sy;

      ctx.save();
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = 3;
      ctx.strokeStyle = payload.color || "#ef4444";
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      if (payload.tool === "line") {
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(currX, currY);
        ctx.stroke();
      } else if (payload.tool === "rect") {
        ctx.beginPath();
        ctx.strokeRect(startX, startY, currX - startX, currY - startY);
      } else if (payload.tool === "arrow") {
        const headLen = 16;
        const angle = Math.atan2(currY - startY, currX - startX);
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(currX, currY);
        ctx.lineTo(currX - headLen * Math.cos(angle - Math.PI / 6), currY - headLen * Math.sin(angle - Math.PI / 6));
        ctx.moveTo(currX, currY);
        ctx.lineTo(currX - headLen * Math.cos(angle + Math.PI / 6), currY - headLen * Math.sin(angle + Math.PI / 6));
        ctx.stroke();
      } else if (payload.tool === "circle") {
        const radiusX = Math.abs(currX - startX) / 2;
        const radiusY = Math.abs(currY - startY) / 2;
        const centerX = Math.min(startX, currX) + radiusX;
        const centerY = Math.min(startY, currY) + radiusY;
        ctx.beginPath();
        ctx.ellipse(centerX, centerY, Math.max(radiusX, 1), Math.max(radiusY, 1), 0, 0, 2 * Math.PI);
        ctx.stroke();
      }
      ctx.restore();
    },
    onRemoteText: (payload: BoardTextEvent) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const sx = payload.canvasWidth > 0 ? canvas.width / payload.canvasWidth : 1;
      const sy = payload.canvasHeight > 0 ? canvas.height / payload.canvasHeight : 1;
      ctx.save();
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1.0;
      ctx.font = "bold 24px Inter, system-ui, sans-serif";
      ctx.fillStyle = payload.color || "#f8fafc";
      ctx.fillText(payload.text, payload.x * sx, payload.y * sy);
      ctx.restore();
    },
    onRemoteLaser: ({ nx, ny, color, ping, active, senderId, pageNum }) => {
      // Öğretmen kendi yerel lazerini zaten anlık çiziyor; Realtime yankı (echo) çift noktaya yol açmasın
      if (isTeacher) return;
      if (localIdentity && senderId && senderId === localIdentity) return;
      if (active === false) {
        setLaserTrail([]);
        return;
      }
      if (
        typeof pageNum === "number" &&
        Number.isFinite(pageNum) &&
        pageNum >= 1 &&
        pageNum !== latestPageRef.current
      ) {
        latestPageRef.current = pageNum;
        setCurrentPdfPage(pageNum);
        const pageEl = pdfPageRefs.current[Math.max(0, pageNum - 1)];
        if (pageEl) pageEl.scrollIntoView({ behavior: "auto", block: "start" });
      }
      if (typeof nx !== "number" || typeof ny !== "number") return;
      const clampedX = Math.max(0, Math.min(1, nx));
      const clampedY = Math.max(0, Math.min(1, ny));
      const resolvedColor = typeof color === "string" && color ? color : "#ff1744";
      setLaserTrail((prev) => [
        ...prev.slice(-14),
        {
          nx: clampedX,
          ny: clampedY,
          ts: Date.now(),
          color: resolvedColor,
        },
      ]);
      if (ping) {
        triggerLaserPing(clampedX, clampedY, resolvedColor);
      }
    },
    onRemoteClear: () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    },
    onRemoteCanvasSnapshot: (dataUrl: string) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const img = new Image();
      img.onload = () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      };
      img.src = dataUrl;
    },
    onRemotePdfState: (payload: BoardPdfStateEvent) => {
      const targetPage = payload.pageNum || payload.currentPage || 1;
      if (typeof payload.zoom === "number" && payload.zoom >= 0.5 && payload.zoom <= 3) {
        setScale(payload.zoom);
      }
      const hasViewportScroll =
        typeof payload.scrollRatioX === "number" || typeof payload.scrollRatioY === "number";
      // Sunucudan tam kaliteli PDF zaten yüklüyse veya indiriliyorsa Realtime önizleme paketiyle mevcut sayfaları ezme
      if (
        (lastLoadedFileUrlRef.current !== "" || lastProcessedPdfUrlRef.current !== "") &&
        pdfPageImagesCountRef.current > 0
      ) {
        if (targetPage >= 1 && targetPage !== latestPageRef.current) {
          setCurrentPdfPage(targetPage);
          if (!hasViewportScroll) {
            const el = pdfPageRefs.current[targetPage - 1];
            if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        }
        if (hasViewportScroll) {
          applyStudentViewportScroll(payload.scrollRatioX, payload.scrollRatioY);
        }
        return;
      }
      let nextPages = Array.isArray(payload.pdfPageImages) ? [...payload.pdfPageImages] : [];
      if (nextPages.length === 0 && payload.activePageImage) {
        nextPages = [payload.activePageImage];
      }
      // Boş getSyncState/viewport paketleri aktif/yüklenen PDF durumunu sıfırlamasın; ancak zoom/scroll uygulansın
      if (nextPages.length === 0) {
        if (targetPage >= 1 && targetPage !== latestPageRef.current) {
          setCurrentPdfPage(targetPage);
        }
        if (hasViewportScroll) {
          applyStudentViewportScroll(payload.scrollRatioX, payload.scrollRatioY);
        }
        return;
      }
      setPdfFileName(payload.pdfFileName || "Ders Dokümanı.pdf");
      pdfPageImagesCountRef.current = nextPages.length;
      setPdfPageImages(nextPages);
      setPdfUrl("remote-synced");
      setCurrentPdfPage(nextPages.length === 1 ? 1 : targetPage);
      setTimeout(() => {
        syncCanvasSize();
        if (hasViewportScroll) {
          applyStudentViewportScroll(payload.scrollRatioX, payload.scrollRatioY);
        } else {
          const el = pdfPageRefs.current[(nextPages.length === 1 ? 1 : targetPage) - 1];
          if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }, 100);
    },
    onRemotePdfPage: (page: number) => {
      setCurrentPdfPage(page);
      const el = pdfPageRefs.current[page - 1];
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    onRemotePdfClear: () => {
      setPdfFile(null);
      setPdfUrl(null);
      setPdfFileName(null);
      pdfPageImagesCountRef.current = 0;
      setPdfPageImages([]);
      setCurrentPdfPage(1);
      lastLoadedPdfVersionRef.current = 0;
      lastLoadedFileUrlRef.current = "";
      lastProcessedPdfUrlRef.current = "";
      lastLoadedFileSignatureRef.current = "";
      inFlightFileUrlRef.current = "";
      inFlightFileSignatureRef.current = "";
      setActiveRemoteFileUrl("");
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
      }
    },
    onRemoteScreenStream: () => { },
    getSyncState: () => {
      const el = scrollContainerRef.current;
      const maxY = el ? Math.max(1, el.scrollHeight - el.clientHeight) : 1;
      const maxX = el ? Math.max(1, el.scrollWidth - el.clientWidth) : 1;
      return {
        pdfFileName,
        pdfPageImages: [],
        currentPage: currentPdfPage,
        zoom: latestScaleRef.current,
        scrollRatioX: el ? Math.max(0, Math.min(1, el.scrollLeft / maxX)) : 0,
        scrollRatioY: el ? Math.max(0, Math.min(1, el.scrollTop / maxY)) : 0,
        canvasDataUrl: null,
        screenStream: null,
      };
    },
  });
  broadcastViewportRef.current = broadcastViewport;

  // LiveKit bağlantı ve eğitmen varlık ref'lerini güncel tut
  isLiveKitConnectedRef.current = isLiveKitConnected;
  hasRemoteTeacherRef.current = hasRemoteTeacher;

  // Öğrenci odaya bağlandığında yalnızca bağlantı başına BİR KEZ tam senkron ister (pdfUrl/pdfFileName değişimlerinde tekrar tetiklenmez)
  useEffect(() => {
    if (!isLiveKitConnected) {
      hasRequestedInitialSyncRef.current = false;
      return;
    }
    if (isTeacher) return;
    if (hasRequestedInitialSyncRef.current) return;
    hasRequestedInitialSyncRef.current = true;
    publishBoardData({ type: "SYNC_HANDS_REQUEST" }, { reliable: true });
    publishBoardData({ type: "REQUEST_FULL_SYNC" }, { reliable: true });
  }, [isTeacher, isLiveKitConnected, publishBoardData]);

  // Eğitmen odaya bağlandığında 4 sn aralıkla INSTRUCTOR_HEARTBEAT yayınlar (ref'ler üzerinden okur, state değişiminde yeniden kurulmaz)
  useEffect(() => {
    if (!isTeacher || !isLiveKitConnected) return;
    publishBoardData({ type: "SYNC_HANDS_REQUEST" }, { reliable: true });

    const emitHeartbeat = () => {
      if (isEndingLessonRef.current) return;
      publishBoardData(
        {
          type: "INSTRUCTOR_HEARTBEAT",
          teacherIdentity: localIdentity,
          hasPdf: Boolean(serverPdfMetaRef.current?.pdfUrl || pdfUrlRef.current),
          pdfUrl: serverPdfMetaRef.current?.pdfUrl || null,
          fileUrl: serverPdfMetaRef.current?.pdfUrl || null,
          fileType: serverPdfMetaRef.current?.fileType || activeFileTypeRef.current,
          activeSheet: activeExcelSheetRef.current || undefined,
          fileName: serverPdfMetaRef.current?.fileName || pdfFileNameRef.current,
          version: serverPdfMetaRef.current?.version || 0,
          pageNum: latestPageRef.current,
          zoom: latestScaleRef.current,
          sessionId: liveSessionId || sessionId || undefined,
          strokesByPage: strokesByPageRef.current,
          allowAllStudentsDraw: allowStudentDrawRef.current,
          allowStudentSnapshot: allowStudentSnapshotRef.current,
          allowedStudentIdentities: allowedStudentIdentitiesRef.current,
        },
        { reliable: true }
      );
    };

    emitHeartbeat();
    const hbInterval = setInterval(emitHeartbeat, 4000);
    heartbeatIntervalRef.current = hbInterval;
    return () => {
      clearInterval(hbInterval);
      if (heartbeatIntervalRef.current === hbInterval) {
        heartbeatIntervalRef.current = null;
      }
    };
  }, [
    isTeacher,
    isLiveKitConnected,
    localIdentity,
    liveSessionId,
    sessionId,
    publishBoardData,
  ]);

  // LiveKit katılımcı listesinde eğitmen göründüğünde bekleme ekranını anında kaldır ve gerekirse tek sefer senkron iste
  useEffect(() => {
    if (isTeacher) return;
    if (!hasRemoteTeacher) {
      hasSyncedForTeacherRef.current = false;
      return;
    }
    setIsInstructorPresent(true);
    if (isLiveKitConnected && !hasSyncedForTeacherRef.current) {
      hasSyncedForTeacherRef.current = true;
      publishBoardData({ type: "REQUEST_FULL_SYNC" }, { reliable: true });
    }
  }, [isTeacher, hasRemoteTeacher, isLiveKitConnected, publishBoardData]);

  // Katılımcı odadan ayrıldığında (ParticipantDisconnected) varsa el kaldırma ve özel kalem iznini temizle
  useEffect(() => {
    return subscribeParticipantDisconnected((disconnectedIdentity: string) => {
      if (!disconnectedIdentity) return;
      setRaisedHands((prev) => {
        if (!prev[disconnectedIdentity]) return prev;
        const next = { ...prev };
        delete next[disconnectedIdentity];
        return next;
      });
      setAllowedStudentIdentities((prev) => {
        if (!prev[disconnectedIdentity]) return prev;
        const next = { ...prev };
        delete next[disconnectedIdentity];
        allowedStudentIdentitiesRef.current = next;
        return next;
      });
    });
  }, [subscribeParticipantDisconnected]);

  // LiveKit DataChannel Dinleyicisi (El Kaldırma + Söz Verme + Ortak Çizim + Tahta Senkronizasyonu + Ders Bitişi)
  useEffect(() => {
    const isAuthorizedDrawSender = (msg: any, senderIdentity?: string): boolean => {
      const sid = String(
        senderIdentity || msg?.authorIdentity || msg?.action?.authorIdentity || ""
      ).trim();
      const senderLower = sid.toLowerCase();
      if (isTeacher) {
        return (
          allowStudentDrawRef.current ||
          Boolean(sid && allowedStudentIdentitiesRef.current[sid])
        );
      }
      // Öğrenci tarafı: eğitmenden gelen çizimler her zaman kabul edilir
      if (msg?.authorRole !== "student" && (!sid || senderLower.startsWith("teacher"))) {
        return true;
      }
      if (msg?.authorRole !== "student") {
        return true;
      }
      return (
        roomAllowAllDrawRef.current ||
        Boolean(sid && allowedStudentIdentitiesRef.current[sid])
      );
    };

    const syncLocalStudentPermission = (nextAllowed: boolean, showNoticeOnGrant: boolean) => {
      const wasAllowed = allowStudentDrawRef.current;
      if (nextAllowed && !wasAllowed) {
        allowStudentDrawRef.current = true;
        setAllowStudentDraw(true);
        setActiveTool("pen_red");
        if (showNoticeOnGrant) {
          setStudentDrawRevokedNotice(false);
          setStudentDrawNotice(true);
        }
      } else if (!nextAllowed && wasAllowed) {
        revokeLocalStudentDraw();
        if (showNoticeOnGrant) {
          setStudentDrawRevokedNotice(true);
          if (studentDrawRevokedTimerRef.current) {
            clearTimeout(studentDrawRevokedTimerRef.current);
          }
          studentDrawRevokedTimerRef.current = setTimeout(() => {
            setStudentDrawRevokedNotice(false);
          }, 3500);
        }
      } else if (nextAllowed !== wasAllowed) {
        allowStudentDrawRef.current = nextAllowed;
        setAllowStudentDraw(nextAllowed);
      }
    };

    return subscribeBoardData((msg: any, senderIdentity?: string) => {
      if (!msg || typeof msg !== "object") return;

      // 0a. CANLI LAZER İŞARETÇİ (Spotlight/PDF karartma katmanından tamamen izole — en başta erken dönüş)
      if (msg.type === "LASER_MOVE") {
        const msgSender = typeof msg.senderId === "string" ? msg.senderId : "";
        if (localIdentity && (senderIdentity === localIdentity || msgSender === localIdentity)) {
          return;
        }
        if (msg.authorRole === "student" && !isAuthorizedDrawSender(msg, senderIdentity)) {
          return;
        }
        if (msg.active === false || msg.visible === false) {
          setLaserTrail([]);
          return;
        }
        if (
          !isTeacher &&
          typeof msg.pageNum === "number" &&
          Number.isFinite(msg.pageNum) &&
          msg.pageNum >= 1 &&
          msg.pageNum !== latestPageRef.current
        ) {
          latestPageRef.current = msg.pageNum;
          setCurrentPdfPage(msg.pageNum);
          const pageEl = pdfPageRefs.current[Math.max(0, msg.pageNum - 1)];
          if (pageEl) pageEl.scrollIntoView({ behavior: "auto", block: "start" });
        }
        if (typeof msg.x === "number" && typeof msg.y === "number") {
          const clampedX = Math.max(0, Math.min(1, msg.x));
          const clampedY = Math.max(0, Math.min(1, msg.y));
          const remoteColor =
            typeof msg.color === "string" && msg.color.trim() ? msg.color.trim() : "#ff1744";
          setLaserTrail((prev) => [
            ...prev.slice(-14),
            {
              nx: clampedX,
              ny: clampedY,
              ts: Date.now(),
              color: remoteColor,
            },
          ]);
          if (msg.ping) {
            triggerLaserPing(clampedX, clampedY, remoteColor);
          }
        }
        return;
      }

      // 0a-2. İnteraktif Excel hücre ve Word metin canlı senkronizasyonu
      if (msg.type === "SHEET_CELL_UPDATE") {
        const msgSender = typeof msg.senderId === "string" ? msg.senderId : "";
        if (localIdentity && (senderIdentity === localIdentity || msgSender === localIdentity)) {
          return;
        }
        const sName = String(msg.sheetName || "");
        const rIdx = Number(msg.row);
        const cIdx = Number(msg.col);
        if (!sName || !Number.isInteger(rIdx) || !Number.isInteger(cIdx) || rIdx < 0 || cIdx < 0) {
          return;
        }
        const val = msg.value === null || msg.value === undefined ? "" : String(msg.value);
        setExcelSheetsData((prev) => {
          const currentSheet = prev[sName] || { rows: [], merges: [] };
          const nextRows = currentSheet.rows.map((r) => [...r]);
          while (nextRows.length <= rIdx) {
            nextRows.push([]);
          }
          while (nextRows[rIdx].length <= cIdx) {
            nextRows[rIdx].push("");
          }
          nextRows[rIdx][cIdx] = val;
          const next = {
            ...prev,
            [sName]: { ...currentSheet, rows: nextRows },
          };
          excelSheetsDataRef.current = next;
          return next;
        });
        return;
      }

      if (msg.type === "DOC_CONTENT_UPDATE" && typeof msg.html === "string") {
        const msgSender = typeof msg.senderId === "string" ? msg.senderId : "";
        if (localIdentity && (senderIdentity === localIdentity || msgSender === localIdentity)) {
          return;
        }
        wordHtmlRef.current = msg.html;
        setWordHtml(msg.html);
        return;
      }

      if (msg.type === "PPTX_VIEW_MODE") {
        const msgSender = typeof msg.senderId === "string" ? msg.senderId : "";
        if (localIdentity && (senderIdentity === localIdentity || msgSender === localIdentity)) {
          return;
        }
        const nextMode: "original" | "editable" =
          msg.mode === "editable" ? "editable" : "original";
        void applyPptxViewModeLocally(nextMode);
        return;
      }

      if (msg.type === "PPTX_TEXT_UPDATE") {
        const msgSender = typeof msg.senderId === "string" ? msg.senderId : "";
        if (localIdentity && (senderIdentity === localIdentity || msgSender === localIdentity)) {
          return;
        }
        const sIdx = Number(msg.slideIndex);
        const tIdx = Number(msg.textIndex);
        if (!Number.isInteger(sIdx) || !Number.isInteger(tIdx) || sIdx < 0 || tIdx < 0) {
          return;
        }
        const val = msg.value === null || msg.value === undefined ? "" : String(msg.value);
        setPptSlides((prev) => {
          if (sIdx >= prev.length) return prev;
          const next = prev.map((s, idx) => {
            if (idx !== sIdx) return s;
            if (tIdx === 0) return { ...s, title: val };
            const nextBullets = [...s.bullets];
            nextBullets[tIdx - 1] = val;
            return { ...s, bullets: nextBullets };
          });
          pptSlidesRef.current = next;
          return next;
        });
        return;
      }

      // Eğitmen dersi bitirdiğinde (LESSON_ENDED / SESSION_ENDED) bağlantıyı kapatıp bildirim kartını göster
      if ((msg.type === "LESSON_ENDED" || msg.type === "SESSION_ENDED") && !isTeacher) {
        triggerLessonEndedForStudent();
        return;
      }

      // 0. ORTAK OLAYLAR: El Kaldırma (RAISE_HAND_TOGGLE / LOWER_HAND / GRANT_SPEAK / SYNC_HANDS_*)
      if (msg.type === "RAISE_HAND_TOGGLE" && msg.identity) {
        const id = String(msg.identity);
        const name = String(msg.name || "Öğrenci");
        const raised = Boolean(msg.raised);
        const raisedAt = typeof msg.raisedAt === "number" ? msg.raisedAt : Date.now();
        setRaisedHands((prev) => {
          const next = { ...prev };
          if (raised) {
            next[id] = { identity: id, name, raisedAt };
          } else {
            delete next[id];
          }
          return next;
        });
        if (raised && isTeacher) {
          showTeacherRaiseHandToast(name);
        }
        return;
      }

      if (msg.type === "LOWER_HAND" && msg.targetIdentity) {
        const target = String(msg.targetIdentity);
        setRaisedHands((prev) => {
          if (target === "ALL") return {};
          if (!prev[target]) return prev;
          const next = { ...prev };
          delete next[target];
          return next;
        });
        return;
      }

      if (msg.type === "GRANT_SPEAK" && msg.targetIdentity) {
        const target = String(msg.targetIdentity);
        const teacherName = String(msg.teacherName || "Eğitmen");
        setRaisedHands((prev) => {
          if (!prev[target]) return prev;
          const next = { ...prev };
          delete next[target];
          return next;
        });
        if (!isTeacher && localIdentity && target === localIdentity) {
          showStudentSpeakGrantToast(teacherName);
        }
        return;
      }

      if (msg.type === "SYNC_HANDS_REQUEST") {
        const current = raisedHandsRef.current;
        if (isTeacher) {
          if (Object.keys(current).length > 0) {
            publishBoardData(
              { type: "SYNC_HANDS_STATE", raisedHands: current },
              { reliable: true }
            );
          }
        } else if (localIdentity && current[localIdentity]) {
          publishBoardData(
            {
              type: "SYNC_HANDS_STATE",
              raisedHands: { [localIdentity]: current[localIdentity] },
            },
            { reliable: true }
          );
        }
        return;
      }

      if (msg.type === "SYNC_HANDS_STATE" && msg.raisedHands && typeof msg.raisedHands === "object") {
        setRaisedHands((prev) => {
          const next = { ...prev };
          for (const [id, raw] of Object.entries(msg.raisedHands as Record<string, any>)) {
            if (!id || !raw || typeof raw !== "object") continue;
            const entry: RaisedHandEntry = {
              identity: String(raw.identity || id),
              name: String(raw.name || "Öğrenci"),
              raisedAt: typeof raw.raisedAt === "number" ? raw.raisedAt : Date.now(),
            };
            if (!next[id] || entry.raisedAt < next[id].raisedAt) {
              next[id] = entry;
            }
          }
          return next;
        });
        return;
      }

      // 0b. ÇİFT YÖNLÜ ORTAK ÇALIŞMA ÇİZİM AKIŞI (Normalize 0..1 — Eğitmen + Tüm Öğrenciler)
      if (msg.type === "DRAW_MOVE" && msg.from && msg.to) {
        if (!isAuthorizedDrawSender(msg, senderIdentity)) return;
        const targetPage = typeof msg.pageNum === "number" ? msg.pageNum : 1;
        if (targetPage !== (latestPageRef.current || 1)) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        renderNormalizedAction(ctx, canvas, {
          strokeId: msg.strokeId || "live",
          kind: "freehand",
          tool: msg.tool || "pen_red",
          color: msg.color || "#ef4444",
          lineWidthRatio: msg.lineWidthRatio || 0.0045,
          pageNum: targetPage,
          authorRole: msg.authorRole === "student" ? "student" : "teacher",
          points: [msg.from, msg.to],
        });
        return;
      }

      if (msg.type === "DRAW_COMMIT" && msg.action) {
        if (!isAuthorizedDrawSender(msg, senderIdentity)) return;
        const rawAct = msg.action as DrawAction;
        const act: DrawAction = {
          ...rawAct,
          authorRole:
            rawAct.authorRole || (msg.authorRole === "student" ? "student" : "teacher"),
          authorIdentity: rawAct.authorIdentity || senderIdentity || msg.authorIdentity,
          authorName: rawAct.authorName || msg.authorName,
        };
        const pNum = act.pageNum || 1;
        const existing = strokesByPageRef.current[pNum] || [];
        if (!existing.some((x) => x.strokeId === act.strokeId)) {
          strokesByPageRef.current[pNum] = [...existing, act];
          setStrokeVersion((v) => v + 1);
        }
        redrawAllStrokes();
        return;
      }

      // 1. EĞİTMEN: Geç katılan öğrencinin tam senkronizasyon isteğini yanıtla
      if (isTeacher) {
        if (msg.type === "REQUEST_FULL_SYNC") {
          const el = scrollContainerRef.current;
          const maxY = el ? Math.max(1, el.scrollHeight - el.clientHeight) : 1;
          const maxX = el ? Math.max(1, el.scrollWidth - el.clientWidth) : 1;
          teacherPublish(
            {
              type: "FULL_SYNC_STATE",
              pdfUrl: serverPdfMetaRef.current?.pdfUrl || null,
              fileUrl: serverPdfMetaRef.current?.pdfUrl || null,
              fileType: serverPdfMetaRef.current?.fileType || activeFileTypeRef.current,
              activeSheet: activeExcelSheetRef.current || undefined,
              fileName: serverPdfMetaRef.current?.fileName || pdfFileNameRef.current,
              version: serverPdfMetaRef.current?.version || 0,
              pageNum: latestPageRef.current,
              zoom: latestScaleRef.current,
              scrollRatioX: el ? Math.max(0, Math.min(1, el.scrollLeft / maxX)) : 0,
              scrollRatioY: el ? Math.max(0, Math.min(1, el.scrollTop / maxY)) : 0,
              strokesByPage: strokesByPageRef.current,
              pageStateMap: pageStateMapRef.current,
              spotlight: spotlightRef.current,
              background: boardBackgroundRef.current,
              template: boardTemplateRef.current,
              allowAllStudentsDraw: allowStudentDrawRef.current,
              allowStudentSnapshot: allowStudentSnapshotRef.current,
              allowedStudentIdentities: allowedStudentIdentitiesRef.current,
            },
            { reliable: true }
          );
        }
        return;
      }

      // 2. ÖĞRENCİ: Eğitmenden gelen tüm canlı komutları uygula
      if (msg.type === "STUDENT_SNAPSHOT_PERMISSION" && msg.authorRole !== "student") {
        const allowed = Boolean(msg.allowed);
        allowStudentSnapshotRef.current = allowed;
        setAllowStudentSnapshot(allowed);
        return;
      }

      if (msg.type === "STUDENT_DRAW_PERMISSION" && msg.authorRole !== "student") {
        const allowed = Boolean(msg.allowed);
        const target = msg.targetIdentity ? String(msg.targetIdentity) : "ALL";
        if (target === "ALL") {
          roomAllowAllDrawRef.current = allowed;
          setRoomAllowAllDraw(allowed);
          if (!allowed) {
            allowedStudentIdentitiesRef.current = {};
            setAllowedStudentIdentities({});
          }
          syncLocalStudentPermission(allowed, true);
        } else {
          const nextMap = { ...allowedStudentIdentitiesRef.current };
          if (allowed) {
            nextMap[target] = true;
          } else {
            delete nextMap[target];
          }
          allowedStudentIdentitiesRef.current = nextMap;
          setAllowedStudentIdentities(nextMap);
          if (localIdentity && target === localIdentity) {
            const effective = roomAllowAllDrawRef.current || Boolean(nextMap[localIdentity]);
            syncLocalStudentPermission(effective, true);
          }
        }
        return;
      }

      if (msg.type === "INSTRUCTOR_HEARTBEAT") {
        setIsInstructorPresent(true);
        if (typeof msg.allowStudentSnapshot === "boolean") {
          allowStudentSnapshotRef.current = msg.allowStudentSnapshot;
          setAllowStudentSnapshot(msg.allowStudentSnapshot);
        }
        if (typeof msg.allowAllStudentsDraw === "boolean") {
          const nextAll = msg.allowAllStudentsDraw;
          const nextIds: Record<string, boolean> =
            msg.allowedStudentIdentities && typeof msg.allowedStudentIdentities === "object"
              ? msg.allowedStudentIdentities
              : {};
          roomAllowAllDrawRef.current = nextAll;
          setRoomAllowAllDraw(nextAll);
          allowedStudentIdentitiesRef.current = nextIds;
          setAllowedStudentIdentities(nextIds);
          const effective = nextAll || Boolean(localIdentity && nextIds[localIdentity]);
          syncLocalStudentPermission(effective, true);
        }
        if (msg.strokesByPage && typeof msg.strokesByPage === "object") {
          const incomingKeys = Object.keys(msg.strokesByPage);
          if (incomingKeys.length > 0 && Object.keys(strokesByPageRef.current).length === 0) {
            strokesByPageRef.current = msg.strokesByPage;
            setStrokeVersion((v) => v + 1);
            redrawAllStrokes();
          }
        }
        const hbUrl = msg.fileUrl || msg.pdfUrl;
        const hbVersion = Number(msg.version || 0);
        const hbFileName = msg.fileName || "Ders Dosyası";
        const hbPage = Number(msg.pageNum || 1);
        const hbSheet = msg.activeSheet || undefined;

        if (msg.hasPdf && hbUrl) {
          scheduleRemoteBoardFileLoad(
            hbUrl,
            hbFileName,
            hbPage,
            hbVersion,
            msg.fileType || undefined,
            hbSheet,
            () => redrawAllStrokes()
          );
        }
        return;
      }

      if (msg.type === "FULL_SYNC_STATE") {
        setIsInstructorPresent(true);
        if (msg.strokesByPage && typeof msg.strokesByPage === "object") {
          strokesByPageRef.current = msg.strokesByPage;
        }
        if (msg.pageStateMap && typeof msg.pageStateMap === "object") {
          setPageStateMap(msg.pageStateMap);
        }
        if (msg.spotlight && typeof msg.spotlight === "object") {
          const sp = msg.spotlight as SpotlightState;
          setSpotlight({
            active: sp.active === true,
            x: typeof sp.x === "number" ? sp.x : DEFAULT_SPOTLIGHT_STATE.x,
            y: typeof sp.y === "number" ? sp.y : DEFAULT_SPOTLIGHT_STATE.y,
            w: typeof sp.w === "number" ? sp.w : DEFAULT_SPOTLIGHT_STATE.w,
            h: typeof sp.h === "number" ? sp.h : DEFAULT_SPOTLIGHT_STATE.h,
          });
        }
        if (typeof msg.background === "string") {
          setBoardBackground(msg.background as BoardBackgroundType);
        }
        if (
          msg.template === "none" ||
          msg.template === "t_chart" ||
          msg.template === "venn" ||
          msg.template === "timeline"
        ) {
          setBoardTemplate(msg.template);
        }
        if (typeof msg.allowStudentSnapshot === "boolean") {
          allowStudentSnapshotRef.current = msg.allowStudentSnapshot;
          setAllowStudentSnapshot(msg.allowStudentSnapshot);
        }
        if (typeof msg.allowAllStudentsDraw === "boolean") {
          const nextAll = msg.allowAllStudentsDraw;
          const nextIds: Record<string, boolean> =
            msg.allowedStudentIdentities && typeof msg.allowedStudentIdentities === "object"
              ? msg.allowedStudentIdentities
              : {};
          roomAllowAllDrawRef.current = nextAll;
          setRoomAllowAllDraw(nextAll);
          allowedStudentIdentitiesRef.current = nextIds;
          setAllowedStudentIdentities(nextIds);
          const effective = nextAll || Boolean(localIdentity && nextIds[localIdentity]);
          syncLocalStudentPermission(effective, true);
        }
        setStrokeVersion((v) => v + 1);
        if (typeof msg.zoom === "number" && msg.zoom >= 0.5 && msg.zoom <= 3) {
          setScale(msg.zoom);
        }
        if (
          typeof msg.pageNum === "number" &&
          msg.pageNum >= 1 &&
          msg.pageNum !== latestPageRef.current
        ) {
          setCurrentPdfPage(msg.pageNum);
        }
        const finishSync = () => {
          syncCanvasSize();
          redrawAllStrokes();
          applyStudentViewportScroll(msg.scrollRatioX, msg.scrollRatioY);
        };
        const syncUrl = msg.fileUrl || msg.pdfUrl;
        const syncVer = Number(msg.version || 0);
        const syncFileName = msg.fileName || "Ders Dosyası";
        if (syncUrl) {
          scheduleRemoteBoardFileLoad(
            syncUrl,
            syncFileName,
            msg.pageNum || 1,
            syncVer,
            msg.fileType || undefined,
            msg.activeSheet || undefined,
            finishSync
          );
        } else {
          setTimeout(finishSync, 60);
        }
      } else if (msg.type === "BOARD_VIEWPORT") {
        if (
          typeof msg.pageNum === "number" &&
          msg.pageNum >= 1 &&
          msg.pageNum !== latestPageRef.current
        ) {
          setCurrentPdfPage(msg.pageNum);
        }
        if (typeof msg.zoom === "number" && msg.zoom >= 0.5 && msg.zoom <= 3) {
          setScale(msg.zoom);
        }
        applyStudentViewportScroll(msg.scrollRatioX, msg.scrollRatioY);
      } else if ((msg.type === "FILE_UPDATED" || msg.type === "PDF_UPDATED") && (msg.fileUrl || msg.pdfUrl)) {
        const updUrl = msg.fileUrl || msg.pdfUrl;
        const updVer = Number(msg.version || 0);
        const updName = msg.fileName || "Ders Dosyası";
        scheduleRemoteBoardFileLoad(
          updUrl,
          updName,
          msg.pageNum || 1,
          updVer,
          msg.fileType || undefined,
          msg.activeSheet || undefined,
          () => redrawAllStrokes()
        );
      } else if ((msg.type === "FILE_PAGE" || msg.type === "PDF_PAGE") && typeof msg.pageNum === "number") {
        setCurrentPdfPage(msg.pageNum);
        const el = pdfPageRefs.current[Math.max(0, msg.pageNum - 1)];
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      } else if (msg.type === "FILE_SHEET" && typeof msg.activeSheet === "string") {
        setActiveExcelSheet(msg.activeSheet);
        setTimeout(() => syncCanvasSize(), 60);
      } else if (msg.type === "FILE_CLEARED" || msg.type === "PDF_CLEARED") {
        setPdfFile(null);
        setPdfUrl(null);
        setPdfFileName(null);
        resetUniversalFileViewerState();
        setCurrentPdfPage(1);
        strokesByPageRef.current = {};
        serverPdfMetaRef.current = null;
        lastLoadedPdfVersionRef.current = 0;
        lastLoadedFileUrlRef.current = "";
        lastProcessedPdfUrlRef.current = "";
        lastLoadedFileSignatureRef.current = "";
        inFlightFileUrlRef.current = "";
        inFlightFileSignatureRef.current = "";
        setActiveRemoteFileUrl("");
        redrawAllStrokes();
      } else if (msg.type === "MATERIAL_SHARED") {
        setIncomingMaterial({
          materialId: String(msg.materialId || Date.now()),
          title: String(msg.title || "Ders Materyali"),
          note: String(msg.note || ""),
          filename: msg.filename ? String(msg.filename) : null,
          downloadUrl: msg.downloadUrl ? String(msg.downloadUrl) : null,
          sentAt: String(msg.sentAt || new Date().toISOString()),
        });
      } else if (msg.type === "DECK_SHARED" && msg.deckId) {
        setClonedIncomingDeckId(null);
        setCloneIncomingDeckError(null);
        setIncomingDeck({
          deckId: String(msg.deckId),
          shareCode: String(
            msg.shareCode || `VS-${String(msg.deckId).replace(/-/g, "").slice(0, 6).toUpperCase()}`
          ),
          title: String(msg.title || "Kelime Destesi"),
          cardCount: typeof msg.cardCount === "number" ? msg.cardCount : 0,
          note: String(msg.note || ""),
          sentAt: String(msg.sentAt || new Date().toISOString()),
        });
      } else if (msg.type === "DRAW_UNDO" && msg.authorRole !== "student") {
        const pNum = typeof msg.pageNum === "number" ? msg.pageNum : latestPageRef.current || 1;
        const existing = strokesByPageRef.current[pNum] || [];
        if (msg.strokeId) {
          strokesByPageRef.current[pNum] = existing.filter((x) => x.strokeId !== msg.strokeId);
        } else if (existing.length > 0) {
          strokesByPageRef.current[pNum] = existing.slice(0, -1);
        }
        setStrokeVersion((v) => v + 1);
        redrawAllStrokes();
      } else if (msg.type === "CLEAR_PAGE") {
        const pNum = typeof msg.pageNum === "number" ? msg.pageNum : 1;
        strokesByPageRef.current[pNum] = [];
        setPageStateMap((prev) => {
          if (!prev[pNum]) return prev;
          const next = { ...prev };
          delete next[pNum];
          return next;
        });
        redrawAllStrokes();
      } else if (msg.type === "BOARD_CLEAR") {
        strokesByPageRef.current = {};
        setPageStateMap({});
        redrawAllStrokes();
      } else if (msg.type === "SPOTLIGHT_UPDATE") {
        setIsInstructorPresent(true);
        if (msg.active === false) {
          setSpotlight((prev) => ({ ...prev, active: false }));
        } else if (msg.active === true && msg.spotlight && typeof msg.spotlight === "object") {
          const sp = msg.spotlight as SpotlightState;
          setSpotlight({
            active: true,
            x: typeof sp.x === "number" ? sp.x : DEFAULT_SPOTLIGHT_STATE.x,
            y: typeof sp.y === "number" ? sp.y : DEFAULT_SPOTLIGHT_STATE.y,
            w: typeof sp.w === "number" ? sp.w : DEFAULT_SPOTLIGHT_STATE.w,
            h: typeof sp.h === "number" ? sp.h : DEFAULT_SPOTLIGHT_STATE.h,
          });
        }
      } else if (msg.type === "SPOTLIGHT_SYNC" && msg.spotlight && typeof msg.spotlight === "object") {
        setIsInstructorPresent(true);
        const sp = msg.spotlight as SpotlightState;
        setSpotlight({
          active: sp.active === true,
          x: typeof sp.x === "number" ? sp.x : DEFAULT_SPOTLIGHT_STATE.x,
          y: typeof sp.y === "number" ? sp.y : DEFAULT_SPOTLIGHT_STATE.y,
          w: typeof sp.w === "number" ? sp.w : DEFAULT_SPOTLIGHT_STATE.w,
          h: typeof sp.h === "number" ? sp.h : DEFAULT_SPOTLIGHT_STATE.h,
        });
      } else if (msg.type === "BOARD_BG_TEMPLATE") {
        setIsInstructorPresent(true);
        if (typeof msg.background === "string") {
          setBoardBackground(msg.background as BoardBackgroundType);
        }
        if (
          msg.template === "none" ||
          msg.template === "t_chart" ||
          msg.template === "venn" ||
          msg.template === "timeline"
        ) {
          setBoardTemplate(msg.template);
        }
      } else if (msg.type === "PAGE_LAYER_SYNC" && typeof msg.pageNum === "number" && msg.layer) {
        setIsInstructorPresent(true);
        const pNum = msg.pageNum;
        setPageStateMap((prev) => ({
          ...prev,
          [pNum]: {
            stickyNotes: Array.isArray(msg.layer.stickyNotes) ? msg.layer.stickyNotes : [],
            clozeMasks: Array.isArray(msg.layer.clozeMasks) ? msg.layer.clozeMasks : [],
          },
        }));
      } else if (msg.type === "CLOZE_TOGGLE" && typeof msg.pageNum === "number" && msg.id) {
        const pNum = msg.pageNum;
        setPageStateMap((prev) => {
          const base = prev[pNum];
          if (!base) return prev;
          return {
            ...prev,
            [pNum]: {
              ...base,
              clozeMasks: base.clozeMasks.map((m) =>
                m.id === msg.id ? { ...m, revealed: Boolean(msg.revealed) } : m
              ),
            },
          };
        });
      } else if (msg.type === "TERMS_SHARED" && Array.isArray(msg.terms)) {
        setIncomingSharedTerms(msg.terms as CapturedTermItem[]);
      } else if (msg.type === "DRAW_STROKE" && msg.stroke) {
        const payload = msg.stroke as BoardStrokeEvent;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const scaleX = payload.canvasWidth ? canvas.width / payload.canvasWidth : 1;
        const scaleY = payload.canvasHeight ? canvas.height / payload.canvasHeight : 1;
        ctx.save();
        ctx.beginPath();
        setupContextForTool(ctx, payload.tool);
        ctx.moveTo(payload.from.x * scaleX, payload.from.y * scaleY);
        ctx.lineTo(payload.to.x * scaleX, payload.to.y * scaleY);
        ctx.stroke();
        ctx.restore();
      }
    });
  }, [
    isTeacher,
    localIdentity,
    publishBoardData,
    subscribeBoardData,
    teacherPublish,
    scheduleRemoteBoardFileLoad,
    syncCanvasSize,
    redrawAllStrokes,
    renderNormalizedAction,
    applyStudentViewportScroll,
    showTeacherRaiseHandToast,
    showStudentSpeakGrantToast,
    revokeLocalStudentDraw,
  ]);

  const commitTextToCanvas = () => {
    if (!textInputBox) return;
    if (!isTeacher && !allowStudentDrawRef.current) {
      setTextInputBox(null);
      return;
    }
    const text = textInputBox.value.trim();
    if (text && canvasRef.current) {
      const ctx = canvasRef.current.getContext("2d");
      if (ctx) {
        const w = canvasRef.current.width || 1;
        const h = canvasRef.current.height || 1;
        const fontPx = Math.max(14, Math.round(0.022 * w));
        const textColor = isTeacher ? shapeColor || "#f8fafc" : penColor || "#ef4444";
        ctx.save();
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 1.0;
        ctx.font = `bold ${fontPx}px Inter, system-ui, sans-serif`;
        ctx.fillStyle = textColor;
        ctx.fillText(text, textInputBox.canvasX, textInputBox.canvasY);
        ctx.restore();
        const authorRole: "teacher" | "student" = isTeacher ? "teacher" : "student";
        const textAction: DrawAction = {
          strokeId: `txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: "text",
          tool: "text",
          color: textColor,
          lineWidthRatio: 0.022,
          pageNum: currentPdfPage,
          authorRole,
          authorIdentity: localIdentity,
          authorName:
            localName || userProfile.full_name || userProfile.username || (isTeacher ? "Eğitmen" : "Öğrenci"),
          text,
          x: textInputBox.canvasX / w,
          y: textInputBox.canvasY / h,
        };
        const existing = strokesByPageRef.current[currentPdfPage] || [];
        strokesByPageRef.current[currentPdfPage] = [...existing, textAction];
        setStrokeVersion((v) => v + 1);
        boardDrawPublish({ type: "DRAW_COMMIT", action: textAction }, { reliable: true });
        // Terim yakalayıcı için eğitmenin kısa tahta metinlerini otomatik kaydet
        if (isTeacher && text.length >= 2 && text.length <= 48) {
          handleAddCapturedTerm(text);
        }
      }
    }
    setTextInputBox(null);
  };

  const handleSnapshot = () => {
    if (!isTeacher && !allowStudentSnapshotRef.current) return;

    const drawingCanvas = canvasRef.current;

    try {
      const compositeCanvas = document.createElement("canvas");
      const ctx = compositeCanvas.getContext("2d");
      if (!ctx) return;

      // 🎓 ÖĞRENCİ: Yalnızca ekranda o an görünen (viewport) alanı + çizimleri kırp
      if (!isTeacher) {
        const viewportEl = scrollContainerRef.current || workspaceRef.current;
        const viewW = Math.max(1, Math.round(viewportEl?.clientWidth || drawingCanvas?.clientWidth || 1280));
        const viewH = Math.max(1, Math.round(viewportEl?.clientHeight || drawingCanvas?.clientHeight || 720));
        const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);

        compositeCanvas.width = Math.round(viewW * dpr);
        compositeCanvas.height = Math.round(viewH * dpr);
        ctx.scale(dpr, dpr);

        // 1. Katman (Görünür pencere zemini)
        ctx.fillStyle = pdfUrl
          ? "#ffffff"
          : boardBackground === "blank_dark"
            ? "#0f172a"
            : "#ffffff";
        ctx.fillRect(0, 0, viewW, viewH);

        const vpRect = viewportEl?.getBoundingClientRect();
        const stageContainer = stageRef.current || pdfWrapperRef.current;
        const stageRect = stageContainer?.getBoundingClientRect();

        // 2. Katman (Arka plan içeriğinin yalnızca görünür bölümü)
        if (isScreenSharing && screenVideoRef.current && screenVideoRef.current.readyState >= 2 && vpRect) {
          const vRect = screenVideoRef.current.getBoundingClientRect();
          if (vRect.width > 0 && vRect.height > 0) {
            ctx.drawImage(
              screenVideoRef.current,
              vRect.left - vpRect.left,
              vRect.top - vpRect.top,
              vRect.width,
              vRect.height
            );
          }
        } else if (pdfUrl && stageContainer && vpRect && stageRect && stageRect.width > 0 && stageRect.height > 0) {
          if (activeFileType === "word" || activeFileType === "excel" || activeFileType === "ppt") {
            ctx.save();
            ctx.translate(stageRect.left - vpRect.left, stageRect.top - vpRect.top);
            drawDocumentDomFallbackToCanvas(
              ctx,
              stageContainer,
              stageRect.width,
              stageRect.height,
              activeFileType,
              pdfFileName || "Ders Dosyası"
            );
            ctx.restore();
          } else {
            const mediaNodes = stageContainer.querySelectorAll("img, canvas");
            mediaNodes.forEach((node) => {
              const el = node as HTMLImageElement | HTMLCanvasElement;
              if (el === drawingCanvas) return;
              const r = el.getBoundingClientRect();
              if (r.width > 0 && r.height > 0) {
                try {
                  ctx.drawImage(
                    el,
                    r.left - vpRect.left,
                    r.top - vpRect.top,
                    r.width,
                    r.height
                  );
                } catch { }
              }
            });
          }
        }

        // 3. Katman (Çizim tuvalinin yalnızca scrollLeft/scrollTop + clientWidth/clientHeight ile kesişen kısmı)
        if (drawingCanvas && vpRect && stageRect && stageRect.width > 0 && stageRect.height > 0) {
          const sx = Math.max(0, ((vpRect.left - stageRect.left) / stageRect.width) * drawingCanvas.width);
          const sy = Math.max(0, ((vpRect.top - stageRect.top) / stageRect.height) * drawingCanvas.height);
          const sxEnd = Math.min(
            drawingCanvas.width,
            ((vpRect.right - stageRect.left) / stageRect.width) * drawingCanvas.width
          );
          const syEnd = Math.min(
            drawingCanvas.height,
            ((vpRect.bottom - stageRect.top) / stageRect.height) * drawingCanvas.height
          );
          const sw = Math.max(0, sxEnd - sx);
          const sh = Math.max(0, syEnd - sy);
          if (sw > 0 && sh > 0) {
            const dx = Math.max(0, stageRect.left - vpRect.left);
            const dy = Math.max(0, stageRect.top - vpRect.top);
            const dw = (sw / drawingCanvas.width) * stageRect.width;
            const dh = (sh / drawingCanvas.height) * stageRect.height;
            ctx.drawImage(drawingCanvas, sx, sy, sw, sh, dx, dy, dw, dh);
          }
        }

        const dataUrl = compositeCanvas.toDataURL("image/png");
        try {
          sessionStorage.setItem("vocaship_last_board_snapshot", dataUrl);
        } catch { }

        const link = document.createElement("a");
        link.download = "vocaship-board-viewport-snapshot.png";
        link.href = dataUrl;
        link.click();
        return;
      }

      // 👨‍🏫 EĞİTMEN: Mevcut tam sayfa / tam sahne snapshot davranışı korunur
      const w = drawingCanvas?.width || 1280;
      const h = drawingCanvas?.height || 720;
      compositeCanvas.width = w;
      compositeCanvas.height = h;

      // 1. Katman (Zemin)
      ctx.fillStyle = pdfUrl ? "#ffffff" : "#0f172a";
      ctx.fillRect(0, 0, w, h);

      // 2. Katman (Arka Plan İçeriği: Canlı Video, PDF/Görsel veya Word/Excel/PowerPoint DOM)
      if (isScreenSharing && screenVideoRef.current && screenVideoRef.current.readyState >= 2) {
        ctx.drawImage(screenVideoRef.current, 0, 0, w, h);
      } else if (pdfUrl && (stageRef.current || pdfWrapperRef.current)) {
        const stageContainer = stageRef.current || pdfWrapperRef.current!;
        if (activeFileType === "word" || activeFileType === "excel" || activeFileType === "ppt") {
          drawDocumentDomFallbackToCanvas(
            ctx,
            stageContainer,
            w,
            h,
            activeFileType,
            pdfFileName || "Ders Dosyası"
          );
        } else {
          const wrapperRect = stageContainer.getBoundingClientRect();
          const mediaNodes = stageContainer.querySelectorAll("img, canvas");
          mediaNodes.forEach((node) => {
            const el = node as HTMLImageElement | HTMLCanvasElement;
            if (el === drawingCanvas) return;
            const r = el.getBoundingClientRect();
            if (wrapperRect.width > 0 && wrapperRect.height > 0 && r.width > 0 && r.height > 0) {
              const dx = ((r.left - wrapperRect.left) / wrapperRect.width) * w;
              const dy = ((r.top - wrapperRect.top) / wrapperRect.height) * h;
              const dw = (r.width / wrapperRect.width) * w;
              const dh = (r.height / wrapperRect.height) * h;
              try {
                ctx.drawImage(el, dx, dy, dw, dh);
              } catch { }
            }
          });
        }
      }

      // 3. Katman (Çizimler)
      if (drawingCanvas) {
        ctx.drawImage(drawingCanvas, 0, 0, w, h);
      }

      const dataUrl = compositeCanvas.toDataURL("image/png");
      try {
        sessionStorage.setItem("vocaship_last_board_snapshot", dataUrl);
      } catch { }

      const link = document.createElement("a");
      link.download = "vocaship-board-snapshot.png";
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.warn("Snapshot alınamadı:", err);
    }
  };

  const pushLaserPoint = (clientX: number, clientY: number, isPing = false) => {
    if (!isTeacher && !allowStudentDrawRef.current) return;
    const targetEl = stageRef.current || workspaceRef.current;
    if (!targetEl) return;
    const rect = targetEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const activeLaserColor = laserColor || "#EF4444";
    const now = Date.now();
    setLaserTrail((prev) => [
      ...prev.slice(-14),
      { nx, ny, ts: now, color: activeLaserColor },
    ]);
    if (isPing) {
      triggerLaserPing(nx, ny, activeLaserColor);
    }
    if (isPing || now - lastLaserNetEmitRef.current >= 28) {
      lastLaserNetEmitRef.current = now;
      const activePageNum = latestPageRef.current || currentPdfPage || 1;
      if (isTeacher) {
        broadcastLaser(nx, ny, activeLaserColor, isPing, activePageNum, true, localIdentity || undefined);
        teacherPublish(
          {
            type: "LASER_MOVE",
            senderId: localIdentity || undefined,
            x: nx,
            y: ny,
            color: activeLaserColor,
            ping: isPing,
            pageNum: activePageNum,
            active: true,
            visible: true,
          },
          { reliable: isPing }
        );
      } else if (allowStudentDrawRef.current) {
        boardDrawPublish(
          {
            type: "LASER_MOVE",
            senderId: localIdentity || undefined,
            x: nx,
            y: ny,
            color: activeLaserColor,
            ping: isPing,
            pageNum: activePageNum,
            active: true,
            visible: true,
            authorRole: "student",
          },
          { reliable: false }
        );
      }
    }
  };

  // Mouse & Touch Çizim Olayları (Canlı Önizleme / Snapshot Buffer + Çift Yönlü Ortak Çalışma)
  const isStudentAllowedTool = (tool: BoardDrawingTool) =>
    tool === "highlighter" ||
    tool === "pen_red" ||
    tool === "pen_blue" ||
    tool === "eraser" ||
    tool === "text" ||
    tool === "laser";

  const startDrawing = (clientX: number, clientY: number) => {
    if (!isTeacher && !allowStudentDrawRef.current) return;
    if (activeTool === "none" || activeTool === "pan" || activeTool === "cloze") return;
    if (!isTeacher && !isStudentAllowedTool(activeTool)) return;

    if (activeTool === "laser") {
      isLaserDownRef.current = true;
      pushLaserPoint(clientX, clientY, true);
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const coords = getCanvasCoords(clientX, clientY);

    if (activeTool === "text") {
      const ws = workspaceRef.current;
      const wsRect = ws?.getBoundingClientRect();
      setTextInputBox({
        screenX: wsRect ? Math.max(12, Math.min(wsRect.width - 220, clientX - wsRect.left)) : 40,
        screenY: wsRect ? Math.max(12, Math.min(wsRect.height - 60, clientY - wsRect.top)) : 40,
        canvasX: coords.x,
        canvasY: coords.y,
        value: "",
      });
      return;
    }

    startCoordRef.current = coords;
    isDrawingRef.current = true;

    const isShapeTool =
      activeTool === "line" ||
      activeTool === "circle" ||
      activeTool === "rect" ||
      activeTool === "arrow";
    if (isShapeTool) {
      try {
        shapeSnapshotRef.current = ctx.getImageData(0, 0, canvas.width, canvas.height);
      } catch {
        shapeSnapshotRef.current = null;
      }
    } else {
      setupContextForTool(ctx, activeTool);
      ctx.beginPath();
      ctx.moveTo(coords.x, coords.y);
      ctx.lineTo(coords.x, coords.y);
      ctx.stroke();
      lastCoordRef.current = coords;

      const w = canvas.width || 1;
      const h = canvas.height || 1;
      const toolColor =
        activeTool === "highlighter"
          ? "#facc15"
          : activeTool === "pen_blue"
            ? "#3b82f6"
            : penColor || "#ef4444";
      const baseWidth =
        activeTool === "highlighter"
          ? 22
          : activeTool === "eraser"
            ? 32
            : 4;
      const lineWidthRatio = baseWidth / 896;
      const normPt = { x: coords.x / w, y: coords.y / h };
      const authorRole: "teacher" | "student" = isTeacher ? "teacher" : "student";
      activeStrokeRef.current = {
        strokeId: `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: "freehand",
        tool: activeTool,
        color: toolColor,
        lineWidthRatio,
        pageNum: currentPdfPage,
        authorRole,
        authorIdentity: localIdentity,
        authorName:
          localName || userProfile.full_name || userProfile.username || (isTeacher ? "Eğitmen" : "Öğrenci"),
        points: [normPt],
      };
      boardDrawPublish(
        {
          type: "DRAW_MOVE",
          strokeId: activeStrokeRef.current.strokeId,
          tool: activeTool,
          color: toolColor,
          lineWidthRatio,
          pageNum: currentPdfPage,
          from: normPt,
          to: normPt,
        },
        { reliable: false }
      );
    }
  };

  const drawMove = (clientX: number, clientY: number) => {
    if (activeTool === "laser") {
      pushLaserPoint(clientX, clientY);
      return;
    }
    if (!isDrawingRef.current || activeTool === "none" || activeTool === "pan" || activeTool === "text") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const coords = getCanvasCoords(clientX, clientY);
    const isShapeTool =
      activeTool === "line" ||
      activeTool === "circle" ||
      activeTool === "rect" ||
      activeTool === "arrow";

    if (isShapeTool) {
      if (!startCoordRef.current) return;
      // 1. Önceki çizimleri bozmadan snapshot buffer'ı geri yükle
      if (shapeSnapshotRef.current) {
        ctx.putImageData(shapeSnapshotRef.current, 0, 0);
      }

      // 2. Canlı şekil önizlemesini çiz
      ctx.save();
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = 3;
      ctx.strokeStyle = shapeColor;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      const startX = startCoordRef.current.x;
      const startY = startCoordRef.current.y;
      const currX = coords.x;
      const currY = coords.y;
      lastShapeEndRef.current = coords;

      if (activeTool === "line") {
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(currX, currY);
        ctx.stroke();
      } else if (activeTool === "rect") {
        ctx.beginPath();
        ctx.strokeRect(startX, startY, currX - startX, currY - startY);
      } else if (activeTool === "arrow") {
        const headLen = 16;
        const angle = Math.atan2(currY - startY, currX - startX);
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(currX, currY);
        ctx.lineTo(currX - headLen * Math.cos(angle - Math.PI / 6), currY - headLen * Math.sin(angle - Math.PI / 6));
        ctx.moveTo(currX, currY);
        ctx.lineTo(currX - headLen * Math.cos(angle + Math.PI / 6), currY - headLen * Math.sin(angle + Math.PI / 6));
        ctx.stroke();
      } else if (activeTool === "circle") {
        const radiusX = Math.abs(currX - startX) / 2;
        const radiusY = Math.abs(currY - startY) / 2;
        const centerX = Math.min(startX, currX) + radiusX;
        const centerY = Math.min(startY, currY) + radiusY;
        ctx.beginPath();
        ctx.ellipse(centerX, centerY, Math.max(radiusX, 1), Math.max(radiusY, 1), 0, 0, 2 * Math.PI);
        ctx.stroke();
      }
      ctx.restore();
    } else {
      if (!lastCoordRef.current) {
        lastCoordRef.current = coords;
        return;
      }

      // Tek bir sürekli adım: moveTo önceki nokta, lineTo yeni nokta, stroke (üst üste binmeyi ve koyulaşmayı engeller)
      ctx.beginPath();
      setupContextForTool(ctx, activeTool);
      ctx.moveTo(lastCoordRef.current.x, lastCoordRef.current.y);
      ctx.lineTo(coords.x, coords.y);
      ctx.stroke();

      const w = canvas.width || 1;
      const h = canvas.height || 1;
      const fromNorm = { x: lastCoordRef.current.x / w, y: lastCoordRef.current.y / h };
      const toNorm = { x: coords.x / w, y: coords.y / h };
      if (activeStrokeRef.current) {
        activeStrokeRef.current.points = [
          ...(activeStrokeRef.current.points || []),
          toNorm,
        ];
        boardDrawPublish(
          {
            type: "DRAW_MOVE",
            strokeId: activeStrokeRef.current.strokeId,
            tool: activeStrokeRef.current.tool,
            color: activeStrokeRef.current.color,
            lineWidthRatio: activeStrokeRef.current.lineWidthRatio,
            pageNum: currentPdfPage,
            from: fromNorm,
            to: toNorm,
          },
          { reliable: false }
        );
      }

      lastCoordRef.current = coords;
    }
  };

  const stopDrawing = () => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.closePath();
      }
      const w = canvas.width || 1;
      const h = canvas.height || 1;

      if ((isTeacher || allowStudentDrawRef.current) && activeStrokeRef.current) {
        const committed = activeStrokeRef.current;
        const pNum = committed.pageNum || currentPdfPage;
        const existing = strokesByPageRef.current[pNum] || [];
        strokesByPageRef.current[pNum] = [...existing, committed];
        setStrokeVersion((v) => v + 1);
        boardDrawPublish({ type: "DRAW_COMMIT", action: committed }, { reliable: true });
        activeStrokeRef.current = null;
      } else if (
        isTeacher &&
        startCoordRef.current &&
        lastShapeEndRef.current &&
        (activeTool === "line" ||
          activeTool === "circle" ||
          activeTool === "rect" ||
          activeTool === "arrow")
      ) {
        const shapeAction: DrawAction = {
          strokeId: `sh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: "shape",
          tool: activeTool,
          color: shapeColor,
          lineWidthRatio: 3 / 896,
          pageNum: currentPdfPage,
          authorRole: "teacher",
          authorIdentity: localIdentity,
          start: { x: startCoordRef.current.x / w, y: startCoordRef.current.y / h },
          end: { x: lastShapeEndRef.current.x / w, y: lastShapeEndRef.current.y / h },
        };
        const existing = strokesByPageRef.current[currentPdfPage] || [];
        strokesByPageRef.current[currentPdfPage] = [...existing, shapeAction];
        setStrokeVersion((v) => v + 1);
        boardDrawPublish({ type: "DRAW_COMMIT", action: shapeAction }, { reliable: true });
      }
    }
    isDrawingRef.current = false;
    lastCoordRef.current = null;
    startCoordRef.current = null;
    lastShapeEndRef.current = null;
    shapeSnapshotRef.current = null;
  };

  // 🔴 Ufak keskin lazer dairesi + 320ms yumuşakça sönümlenen şeffaf ışın izi
  const renderLaserSvg = () => {
    if (laserTrail.length === 0 && laserPings.length === 0) return null;
    return (
      <LaserPointerOverlay
        trail={laserTrail}
        pings={laserPings}
        trailDurationMs={320}
        headFadeMs={1200}
        pingDurationMs={500}
        defaultColor="#EF4444"
      />
    );
  };

  const activePageLayer = getPageLayer(pageStateMap, currentPdfPage);
  const activePageStrokeCount =
    strokeVersion >= 0 ? (strokesByPageRef.current[currentPdfPage] || []).length : 0;
  const hasOverlayContent =
    activeTool === "cloze" ||
    isMagnifierActive ||
    spotlight.active ||
    activePageLayer.stickyNotes.length > 0 ||
    activePageLayer.clozeMasks.length > 0;

  const hasActiveTemplateStage =
    isWhiteboardOpen ||
    boardBackground !== "none" ||
    boardTemplate !== "none" ||
    hasOverlayContent;

  const isDarkStageSurface = boardBackground === "blank_dark";

  const renderStageBackgroundAndTemplate = (hasPdfSurface: boolean) => (
    <>
      <BoardBackgroundLayer background={boardBackground} hasPdf={hasPdfSurface} />
      <BoardDiagramTemplateLayer
        template={boardTemplate}
        isDarkSurface={hasPdfSurface ? false : isDarkStageSurface}
      />
    </>
  );

  const renderInteractiveOverlay = () =>
    hasOverlayContent ? (
      <BoardInteractiveStageOverlay
        stageRef={stageRef}
        drawingCanvasRef={canvasRef}
        isTeacher={isTeacher}
        isClozeDrawMode={isTeacher && activeTool === "cloze"}
        isMagnifierActive={isTeacher && isMagnifierActive}
        onCloseMagnifier={() => setIsMagnifierActive(false)}
        spotlight={spotlight}
        onSpotlightChange={handleSpotlightChange}
        pageLayer={activePageLayer}
        onUpdateStickyNote={handleUpdateStickyNote}
        onDeleteStickyNote={handleDeleteStickyNote}
        onAddClozeMask={handleAddClozeMask}
        onToggleClozeMask={handleToggleClozeMask}
        onMoveClozeMask={handleMoveClozeMask}
        onDeleteClozeMask={handleDeleteClozeMask}
      />
    ) : null;

  const isEditableDocType =
    activeFileType === "excel" || activeFileType === "word" || activeFileType === "ppt";
  const isDocEditingActive = isEditableDocType && isDocEditMode && canDrawNow;

  pptSlidesRef.current = pptSlides;

  const showDocSaveToast = useCallback((label: string) => {
    setDocSaveToast(label);
    if (docSaveToastTimerRef.current) clearTimeout(docSaveToastTimerRef.current);
    docSaveToastTimerRef.current = setTimeout(() => setDocSaveToast(null), 2500);
  }, []);

  const handlePptxTextChange = useCallback(
    (slideIndex: number, textIndex: number, value: string) => {
      if (!isTeacher && !allowStudentDrawRef.current) return;
      setPptSlides((prev) => {
        if (slideIndex < 0 || slideIndex >= prev.length) return prev;
        const next = prev.map((s, idx) => {
          if (idx !== slideIndex) return s;
          if (textIndex === 0) return { ...s, title: value };
          const nextBullets = [...s.bullets];
          nextBullets[textIndex - 1] = value;
          return { ...s, bullets: nextBullets };
        });
        pptSlidesRef.current = next;
        return next;
      });
      publishBoardData(
        {
          type: "PPTX_TEXT_UPDATE",
          slideIndex,
          textIndex,
          value,
          senderId: localIdentity || undefined,
        },
        { reliable: true }
      );
    },
    [isTeacher, localIdentity, publishBoardData]
  );

  const handleSaveDoc = useCallback(async () => {
    if (!classId || (!isTeacher && !allowStudentDrawRef.current) || isSavingDoc) return;
    setIsSavingDoc(true);
    try {
      const roomKeyLower = classId.trim().toLowerCase();
      const slideTexts: Record<string, Record<string, string>> = {};
      if (activeFileType === "ppt") {
        pptSlidesRef.current.forEach((s, sIdx) => {
          const map: Record<string, string> = { "0": s.title };
          s.bullets.forEach((b, bIdx) => {
            map[String(bIdx + 1)] = b;
          });
          slideTexts[String(sIdx)] = map;
        });
      }
      const docTypeMap: Record<string, string> = {
        excel: "xlsx",
        word: "docx",
        ppt: "pptx",
      };
      const updatedAt = Date.now();
      const payload = {
        docType: docTypeMap[activeFileType] || activeFileType,
        filename: pdfFileName || undefined,
        sheets: activeFileType === "excel" ? excelSheetsDataRef.current : undefined,
        html: activeFileType === "word" ? wordHtmlRef.current || wordHtml : undefined,
        slideTexts: activeFileType === "ppt" ? slideTexts : undefined,
        updatedAt,
      };

      // 1) JSON düzenlemelerini (özellikle Word HTML & hızlı yükleme için) savedDocEdits olarak kaydet
      const metaRes = await fetch(
        `${API_BASE}/api/v1/classroom/classes/${encodeURIComponent(roomKeyLower)}/board-doc-save`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );

      // 2) Güncel gerçek .xlsx / .pptx / .doc dosyasını üretip sunucudaki dosyanın üzerine yaz (original_ yedeği korunur)
      let fileSaved = false;
      try {
        let uploadBlob: Blob | null = null;
        let uploadName = (pdfFileName || "document").trim();

        if (activeFileType === "excel") {
          uploadBlob = await buildExcelWorkbookBlob(excelSheets, excelSheetsDataRef.current);
          uploadName = `${uploadName.replace(/\.(xlsx|xls)$/i, "")}.xlsx`;
        } else if (activeFileType === "ppt" && lastPptxBufferRef.current) {
          uploadBlob = await buildPptxWithEditsBlob(
            lastPptxBufferRef.current,
            pptSlidesRef.current
          );
          uploadName = `${uploadName.replace(/\.(pptx|ppt)$/i, "")}.pptx`;
        } else if (activeFileType === "word") {
          uploadBlob = buildWordDocBlob(uploadName, wordHtmlRef.current || wordHtml);
          uploadName = `${uploadName.replace(/\.(docx|doc|html)$/i, "")}.doc`;
        }

        if (uploadBlob) {
          const fd = new FormData();
          fd.append("file", uploadBlob, uploadName);
          fd.append("is_doc_save", "true");
          const activeSid = String(liveSessionId || sessionId || "").trim();
          if (activeSid) fd.append("session_id", activeSid);

          const upRes = await fetch(
            `${API_BASE}/api/v1/classroom/classes/${encodeURIComponent(roomKeyLower)}/board-file`,
            { method: "POST", body: fd }
          );
          if (upRes.ok) {
            const upData = await upRes.json();
            const newVer = Number(upData?.version || updatedAt);
            const newUrl = upData?.file_url || upData?.pdf_url || "";
            lastLoadedPdfVersionRef.current = newVer;
            if (newUrl) {
              const normUrl = normalizeBoardFileUrl(newUrl);
              lastLoadedFileUrlRef.current = normUrl;
              lastProcessedPdfUrlRef.current = normUrl;
            }
            if (serverPdfMetaRef.current) {
              serverPdfMetaRef.current = {
                ...serverPdfMetaRef.current,
                version: newVer,
                pdfUrl: newUrl || serverPdfMetaRef.current.pdfUrl,
              };
            }
            fileSaved = true;
          }
        }
      } catch (err) {
        console.warn("Sunucu dosya üzerine yazma uyarısı:", err);
      }

      if (metaRes.ok || fileSaved) {
        appliedDocEditsStampRef.current = updatedAt;
        showDocSaveToast("Kaydedildi");
      } else {
        showDocSaveToast("Kaydedilemedi");
      }
    } catch {
      showDocSaveToast("Kaydedilemedi");
    } finally {
      setIsSavingDoc(false);
    }
  }, [
    activeFileType,
    classId,
    excelSheets,
    isSavingDoc,
    isTeacher,
    liveSessionId,
    normalizeBoardFileUrl,
    pdfFileName,
    sessionId,
    showDocSaveToast,
    wordHtml,
  ]);

  const handleExcelCellChange = useCallback(
    (sheetName: string, row: number, col: number, value: string) => {
      if (!isTeacher && !allowStudentDrawRef.current) return;
      setExcelSheetsData((prev) => {
        const currentSheet = prev[sheetName] || { rows: [], merges: [] };
        const nextRows = currentSheet.rows.map((r) => [...r]);
        while (nextRows.length <= row) {
          nextRows.push([]);
        }
        while (nextRows[row].length <= col) {
          nextRows[row].push("");
        }
        nextRows[row][col] = value;
        const next = {
          ...prev,
          [sheetName]: {
            ...currentSheet,
            rows: nextRows,
          },
        };
        excelSheetsDataRef.current = next;
        return next;
      });
      publishBoardData(
        {
          type: "SHEET_CELL_UPDATE",
          sheetName,
          row,
          col,
          value,
          senderId: localIdentity || undefined,
        },
        { reliable: true }
      );
    },
    [isTeacher, localIdentity, publishBoardData]
  );

  const handleWordHtmlChange = useCallback(
    (html: string) => {
      if (!isTeacher && !allowStudentDrawRef.current) return;
      wordHtmlRef.current = html;
      setWordHtml(html);
      if (wordSyncTimerRef.current) {
        clearTimeout(wordSyncTimerRef.current);
      }
      wordSyncTimerRef.current = setTimeout(() => {
        publishBoardData(
          {
            type: "DOC_CONTENT_UPDATE",
            html,
            senderId: localIdentity || undefined,
          },
          { reliable: true }
        );
      }, 300);
    },
    [isTeacher, localIdentity, publishBoardData]
  );

  const handleExportDoc = useCallback(() => {
    if (activeFileType === "excel") {
      void exportExcelWorkbookToFile(
        pdfFileName || "workbook.xlsx",
        excelSheets,
        excelSheetsDataRef.current
      );
    } else if (activeFileType === "word") {
      exportWordHtmlToFile(pdfFileName || "document.doc", wordHtmlRef.current || wordHtml);
    } else if (activeFileType === "ppt") {
      void exportPptxWithEditsToFile(
        pdfFileName || "presentation.pptx",
        lastPptxBufferRef.current,
        pptSlidesRef.current
      ).catch(() => showDocSaveToast("İndirilemedi"));
    }
  }, [activeFileType, pdfFileName, excelSheets, wordHtml, showDocSaveToast]);

  useEffect(() => {
    return () => {
      if (wordSyncTimerRef.current) clearTimeout(wordSyncTimerRef.current);
      if (docSaveToastTimerRef.current) clearTimeout(docSaveToastTimerRef.current);
    };
  }, []);

  // 🎨 Şeffaf Çizim Tuvali - Yalnızca DocumentStageWrapper (stageRef) içine mutlak bağlı
  const isCanvasInteractive =
    !isDocEditingActive &&
    canDrawNow &&
    activeTool !== "none" &&
    activeTool !== "pan" &&
    activeTool !== "cloze" &&
    !(isTeacher && isMagnifierActive) &&
    (isTeacher || isStudentAllowedTool(activeTool));

  const renderDrawingCanvas = () => (
    <canvas
      ref={canvasRef}
      onMouseDown={(e) => {
        if (isCanvasInteractive) {
          e.stopPropagation();
          closeAllToolPopovers();
          startDrawing(e.clientX, e.clientY);
        }
      }}
      onMouseMove={(e) => {
        if (isCanvasInteractive) {
          drawMove(e.clientX, e.clientY);
        }
      }}
      onMouseUp={canDrawNow ? stopDrawing : undefined}
      onMouseLeave={() => {
        if (!canDrawNow) return;
        if (activeTool === "laser") {
          isLaserDownRef.current = false;
          setLaserTrail([]);
          const activePageNum = latestPageRef.current || currentPdfPage || 1;
          if (isTeacher) {
            broadcastLaser(0, 0, laserColor || "#EF4444", false, activePageNum, false, localIdentity || undefined);
            teacherPublish(
              {
                type: "LASER_MOVE",
                senderId: localIdentity || undefined,
                active: false,
                visible: false,
                pageNum: activePageNum,
              },
              { reliable: false }
            );
          } else if (allowStudentDrawRef.current) {
            boardDrawPublish(
              {
                type: "LASER_MOVE",
                senderId: localIdentity || undefined,
                active: false,
                visible: false,
                pageNum: activePageNum,
                authorRole: "student",
              },
              { reliable: false }
            );
          }
          return;
        }
        stopDrawing();
      }}
      onTouchStart={(e) => {
        if (isCanvasInteractive && e.touches.length === 1) {
          e.preventDefault();
          e.stopPropagation();
          closeAllToolPopovers();
          startDrawing(e.touches[0].clientX, e.touches[0].clientY);
        }
      }}
      onTouchMove={(e) => {
        if (isCanvasInteractive && e.touches.length === 1) {
          e.preventDefault();
          drawMove(e.touches[0].clientX, e.touches[0].clientY);
        }
      }}
      onTouchEnd={canDrawNow ? stopDrawing : undefined}
      onTouchCancel={canDrawNow ? stopDrawing : undefined}
      className={`absolute inset-0 w-full h-full z-10 mix-blend-normal ${!isCanvasInteractive
        ? "pointer-events-none"
        : activeTool === "text"
          ? "pointer-events-auto touch-none cursor-text"
          : activeTool === "laser"
            ? "pointer-events-auto touch-none cursor-none"
            : "pointer-events-auto touch-none cursor-crosshair"
        }`}
    />
  );

  return (
    <div
      data-testid="smartboard-console"
      id="classroom-board-workspace"
      data-board-stage="true"
      className="w-full h-screen overflow-hidden bg-slate-950 text-slate-100 flex flex-col font-sans select-none relative"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept={BOARD_FILE_ACCEPT}
        className="hidden"
        onChange={handlePdfUpload}
      />

      {/* ========================================================================= */}
      {/* 1. ÜST KONSOL ŞERİDİ (SADELEŞTİRİLMİŞ TEK SATIR)                            */}
      {/* ========================================================================= */}
      <header className="h-14 sm:h-16 shrink-0 bg-slate-900 border-b border-slate-800 px-2.5 sm:px-6 flex items-center justify-between gap-2 sm:gap-3 z-20">
        {/* Sol: Geri Dönüş, Aktif Sınıf Başlığı & Mobil/Masaüstü Oda Sayacı */}
        <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 flex-1 overflow-hidden">
          <Link
            href="/classroom"
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-750 border border-slate-700/80 text-xs font-bold text-slate-200 transition cursor-pointer active:scale-95 shadow-sm shrink-0"
            title={t("brd_back_tip", "Sınıflarıma Dön (Ders arka planda devam eder)")}
          >
            <ArrowLeft className="w-4 h-4 text-indigo-400" />
            <span className="hidden sm:inline">{t("brd_back_btn", "← Sınıflarım")}</span>
          </Link>

          <div className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-2xl bg-indigo-950/70 border border-indigo-500/40 text-indigo-300 min-w-0">
            <span className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-emerald-400 animate-pulse shadow-sm shadow-emerald-400 shrink-0" />
            <span className="text-[11px] sm:text-xs font-black tracking-wider uppercase font-mono truncate max-w-[115px] sm:max-w-xs md:max-w-md">
              {activeClassName}
            </span>
          </div>

          {!isTeacher && (
            <div
              className={`hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-2xl text-xs font-black tracking-wide shrink-0 ${allowStudentDraw
                ? "bg-emerald-500/25 border border-emerald-400/70 text-emerald-200 ring-1 ring-emerald-400/30"
                : "bg-emerald-500/15 border border-emerald-500/40 text-emerald-300"
                }`}
            >
              <span>
                {allowStudentDraw
                  ? t("board_drawing_enabled", "✏️ Ortak Çalışma Açık")
                  : t("brd_watching_live", "🟢 Canlı Ders İzleniyor")}
              </span>
              {isRealtimeConnected && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />}
            </div>
          )}

          <div
            className="flex items-center gap-1 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-2xl bg-slate-800/90 border border-slate-700/80 text-slate-200 text-[11px] sm:text-xs font-bold shrink-0 whitespace-nowrap"
            title={`${liveKitRoomName || `vocaship-room-${classId.toLowerCase()}`}`}
          >
            <span className="sm:hidden font-mono">
              👥 {liveParticipantsCount}
            </span>
            <span className="hidden sm:inline">
              {t("brd_people_in_room", "👥 {count} Kişi Odada", {
                count: liveParticipantsCount,
              })}
            </span>
          </div>

          {isTeacher && liveJoinCode && (
            <button
              type="button"
              onClick={() => {
                try {
                  void navigator.clipboard?.writeText(liveJoinCode);
                } catch { }
                setIsCodeCopied(true);
                setTimeout(() => setIsCodeCopied(false), 1800);
              }}
              className={`flex items-center gap-1 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-2xl border text-[11px] sm:text-xs font-mono font-bold transition cursor-pointer shrink-0 whitespace-nowrap active:scale-95 ${isCodeCopied
                ? "bg-emerald-500/20 border-emerald-400/60 text-emerald-200"
                : "bg-indigo-500/15 hover:bg-indigo-500/25 border-indigo-400/40 text-indigo-200"
                }`}
              title={t("brd_copy_class_code_tip", "Katılım kodunu kopyalamak için tıklayın")}
            >
              {isCodeCopied ? (
                <>
                  <Check className="w-3 h-3 text-emerald-300 shrink-0" />
                  <span>{t("settings_email_copied", "Kopyalandı")}</span>
                </>
              ) : (
                <span>
                  {t("brd_class_code_label", "Kod")}: {liveJoinCode}
                </span>
              )}
            </button>
          )}
        </div>

        {/* Sağ: Ortak Çalışma İzni, Ders PDF Durumu & Tam Ekran */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {isTeacher && (
            <>
              {/* İsteğe Bağlı Öğretmen İzni: Öğrenci Tahta Görüntüsü (PNG) Aç/Kapat */}
              <button
                type="button"
                onClick={handleToggleStudentSnapshot}
                aria-pressed={allowStudentSnapshot}
                className={`flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer shadow-sm active:scale-95 shrink-0 whitespace-nowrap ${allowStudentSnapshot
                  ? "bg-slate-800 hover:bg-rose-600/20 text-emerald-300 hover:text-rose-200 border-emerald-500/40 hover:border-rose-400/60"
                  : "bg-rose-950/60 hover:bg-emerald-600/20 text-rose-300 hover:text-emerald-200 border-rose-500/50 hover:border-emerald-400/60"
                  }`}
                title={
                  allowStudentSnapshot
                    ? t("board_snapshot_tooltip_on", "Öğrenciler ekranda görünen tahta alanını PNG olarak indirebilir. Kapatmak için tıklayın.")
                    : t("board_snapshot_tooltip_off", "Öğrencilerin tahta görüntüsünü PNG olarak indirme izni kapalı. Açmak için tıklayın.")
                }
                aria-label={
                  allowStudentSnapshot
                    ? t("board_snapshot_tooltip_on", "Öğrenciler ekranda görünen tahta alanını PNG olarak indirebilir. Kapatmak için tıklayın.")
                    : t("board_snapshot_tooltip_off", "Öğrencilerin tahta görüntüsünü PNG olarak indirme izni kapalı. Açmak için tıklayın.")
                }
              >
                <Camera className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden 2xl:inline">
                  {allowStudentSnapshot
                    ? t("board_snapshot_on", "Öğrenci Görüntü İzni: Açık")
                    : t("board_snapshot_off", "Öğrenci Görüntü İzni: Kapalı")}
                </span>
              </button>

              {/* Ekran Paylaşımı VEYA PDF Materyal Durumu */}
              {isScreenSharing ? (
                <div className="flex items-center gap-1.5 bg-indigo-950/90 border border-indigo-500/50 py-1.5 px-3 rounded-xl text-xs text-indigo-200">
                  <MonitorUp className="w-3.5 h-3.5 text-indigo-400 animate-pulse shrink-0" />
                  <span className="font-bold hidden sm:inline">{t("brd_screen_sharing", "🖥️ Canlı Pencere Yansıtılıyor")}</span>
                  <button
                    type="button"
                    onClick={toggleScreenShare}
                    className="ml-1.5 px-2 py-0.5 rounded-lg bg-rose-500/20 border border-rose-500/40 text-[11px] font-bold text-rose-300 hover:text-white hover:bg-rose-600 transition cursor-pointer"
                  >
                    {t("brd_stop_share", "⏹️ Paylaşımı Bitir")}
                  </button>
                </div>
              ) : pdfFileName ? (
                <div className="flex items-center gap-1.5 bg-slate-950/90 border border-slate-800 py-1 px-2.5 rounded-xl text-xs">
                  <FileText className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="text-white font-medium truncate max-w-[100px] sm:max-w-[140px]">
                    {pdfFileName}
                  </span>
                  {isPptxFile && canDrawNow && (
                    <div className="flex items-center gap-0.5 pl-1 ml-0.5 border-l border-slate-700/80 shrink-0">
                      <button
                        type="button"
                        disabled={!pptxConvertedPdfUrl}
                        onClick={() => handleSwitchPptxViewMode("original")}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap ${
                          pptxViewMode === "original" && pptxConvertedPdfUrl
                            ? "bg-indigo-600 text-white"
                            : "text-slate-300 hover:bg-slate-800"
                        }`}
                        title={
                          pptxConvertedPdfUrl
                            ? "Orijinal Görünüm (PDF)"
                            : pptxConversionError === "FILE_TOO_LARGE_FOR_SERVER_PDF"
                            ? "Dosya sunucu PDF dönüşümü için çok büyük (>12 MB). Düzenlenebilir Mod'da açıldı."
                            : pptxConversionError === "CONVERTER_BUSY"
                            ? "PDF dönüştürücü şu an meşgul. Biraz sonra tekrar deneyin veya dosyayı PDF olarak yükleyin."
                            : "Sunucu PDF dönüştürücüsü hazır değil, dosyayı PDF olarak yükleyebilirsiniz"
                        }
                      >
                        Orijinal Görünüm
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSwitchPptxViewMode("editable")}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition cursor-pointer whitespace-nowrap ${
                          pptxViewMode === "editable" || !pptxConvertedPdfUrl
                            ? "bg-emerald-600 text-white"
                            : "text-slate-300 hover:bg-slate-800"
                        }`}
                        title="Metni Düzenle (JSZip)"
                      >
                        Metni Düzenle
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={handleClearPdf}
                    className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition cursor-pointer"
                    title={t("brd_close_mat_tip", "Materyali Kapat")}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : null}
            </>
          )}

          {/* Gerçek Tarayıcı Tam Ekran Butonu */}
          <button
            type="button"
            onClick={toggleFullscreen}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer shadow-sm active:scale-95 shrink-0 whitespace-nowrap ${isFullscreen
              ? "bg-amber-500/20 text-amber-300 border-amber-500/40 hover:bg-amber-500/30 ring-1 ring-amber-500/30"
              : "bg-slate-800 hover:bg-slate-750 text-slate-200 hover:text-white border-slate-700"
              }`}
            title={isFullscreen ? t("brd_fs_exit_tip", "Tam Ekrandan Çık") : t("brd_fs_enter_tip", "Gerçek Tarayıcı Tam Ekran Moduna Geç")}
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span className="hidden xl:inline">{t("brd_fs_exit", "🗗 Tam Ekrandan Çık")}</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <span className="hidden xl:inline">{t("brd_fs_enter", "⛶ Tam Ekran")}</span>
              </>
            )}
          </button>

          {/* Eğitmen: Dersi Bitir (Timer ve Material sol dikey araç çubuğuna taşındı) */}
          {isTeacher && (
            <div className="flex items-center pl-2 ml-0.5 border-l border-slate-700/80 shrink-0">
              <button
                type="button"
                disabled={isEndingLesson}
                onClick={handleCompleteLesson}
                className="px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-white text-xs font-black flex items-center gap-1.5 shadow-md shadow-emerald-600/20 transition cursor-pointer whitespace-nowrap shrink-0 active:scale-95"
                title={t("brd_end_lesson", "⚡ Dersi Bitir")}
                aria-label={t("brd_end_lesson", "⚡ Dersi Bitir")}
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span className="hidden xl:inline">
                  {isEndingLesson ? t("brd_ending", "Tamamlanıyor...") : t("brd_end_lesson", "⚡ Dersi Bitir")}
                </span>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* MOBİL YATAY CANLI KAMERA ŞERİDİ (lg altı ekranlarda görünür) */}
      <MobileLiveVideoStrip
        role={isTeacher ? "teacher" : "student"}
        raisedHands={raisedHands}
      />

      {/* ========================================================================= */}
      {/* 2. ANA ÇALIŞMA ALANI (PDF VEYA EKRAN PAYLAŞIMI + ŞEFFAF CANVAS) & 4 YÖNLÜ KAMERA PANELİ */}
      {/* ========================================================================= */}
      <main
        className={`flex-1 min-h-0 ${getDockContainerFlexClass(
          videoDockPosition
        )} overflow-hidden relative w-full`}
      >
        {/* DERS ÇALIŞMA SAHNESİ */}
        <section
          ref={workspaceRef}
          className="flex-1 min-w-0 min-h-0 bg-slate-950 flex flex-col relative overflow-hidden p-1.5 select-none"
        >
          {/* Kamera Paneli Daraltıldığında Tek Tıkla Geri Açma Kapsülü */}
          {isVideoPanelCollapsed && (
            <CollapsedVideoPanelPill
              participantCount={liveParticipantsCount}
              onExpand={toggleVideoPanelCollapsed}
              className="hidden lg:inline-flex absolute top-3 right-3 z-30"
            />
          )}
          <div className="w-full h-full flex flex-col relative min-w-0">
            {/* A) DOCKABLE PEDAGOJİK ÇİZİM ÇUBUĞU (Sol Dikey / Alt Yatay — Yalnızca Eğitmen) */}
            {isTeacher && isDraggingToolbar && (
              <>
                <div
                  className={`fixed left-3 top-1/2 -translate-y-1/2 w-12 h-64 rounded-2xl border-2 border-dashed pointer-events-none z-40 transition ${dragPreviewDock === "left"
                    ? "border-indigo-400 bg-indigo-500/20 shadow-lg shadow-indigo-500/20"
                    : "border-slate-600/60 bg-slate-900/25"
                    }`}
                />
                <div
                  className={`fixed bottom-[64px] left-1/2 -translate-x-1/2 ${isVideoPanelCollapsed ? "" : "lg:left-[calc(50%-160px)]"} w-80 max-w-[80vw] h-12 rounded-2xl border-2 border-dashed pointer-events-none z-40 transition ${dragPreviewDock === "bottom"
                    ? "border-indigo-400 bg-indigo-500/20 shadow-lg shadow-indigo-500/20"
                    : "border-slate-600/60 bg-slate-900/25"
                    }`}
                />
                {toolbarDragPos && (
                  <div
                    className="fixed z-50 pointer-events-none -translate-x-1/2 -translate-y-1/2 p-2 rounded-xl bg-indigo-600/90 text-white shadow-2xl border border-indigo-300/60 flex items-center justify-center"
                    style={{ left: `${toolbarDragPos.x}px`, top: `${toolbarDragPos.y}px` }}
                  >
                    {dragPreviewDock === "bottom" ? (
                      <GripVertical className="w-4 h-4" />
                    ) : (
                      <GripHorizontal className="w-4 h-4" />
                    )}
                  </div>
                )}
              </>
            )}
            {isTeacher && (
              <div
                className={
                  toolbarDock === "bottom"
                    ? `fixed bottom-[64px] left-1/2 -translate-x-1/2 ${isVideoPanelCollapsed ? "" : "lg:left-[calc(50%-160px)]"} z-30 max-w-[95vw] overflow-hidden rounded-2xl bg-slate-900/92 border border-slate-700/75 backdrop-blur-md shadow-xl p-1 flex flex-row items-center gap-1`
                    : "absolute left-3 top-1/2 -translate-y-1/2 z-30 max-h-[calc(100vh-80px)] overflow-hidden rounded-2xl bg-slate-900/92 border border-slate-700/75 backdrop-blur-md shadow-xl p-1 flex flex-col items-center gap-1"
                }
              >
                {/* Sürükle-Taşı Tutamacı (Sabit Üst/Sol) */}
                <button
                  type="button"
                  onPointerDown={handleToolbarGripPointerDown}
                  className={`${toolbarDock === "bottom" ? "w-5 h-8" : "w-8 h-5"} rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800/80 transition cursor-grab active:cursor-grabbing touch-none shrink-0`}
                  title={t("board_toolbar_drag_tip", "Araç çubuğunu taşı (Sol veya alt kenara bırak)")}
                  aria-label={t("board_toolbar_drag_tip", "Araç çubuğunu taşı (Sol veya alt kenara bırak)")}
                >
                  {toolbarDock === "bottom" ? (
                    <GripVertical className="w-3.5 h-3.5" />
                  ) : (
                    <GripHorizontal className="w-3.5 h-3.5" />
                  )}
                </button>

                {/* Dikey mod yukarı kaydırma oku */}
                {toolbarDock === "left" && canScrollUp && (
                  <button
                    type="button"
                    onClick={() => toolbarScrollRef.current?.scrollBy({ top: -120, behavior: "smooth" })}
                    className="w-8 h-5 rounded-lg flex items-center justify-center bg-slate-800/85 hover:bg-indigo-600/35 text-indigo-300 border border-slate-700/80 hover:border-indigo-400/50 transition cursor-pointer shrink-0"
                    title="Scroll up"
                    aria-label="Scroll up"
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                  </button>
                )}

                {/* İç Kaydırılabilir İkon Listesi */}
                <div
                  ref={toolbarScrollRef}
                  onScroll={() => {
                    closeAllToolPopovers();
                    updateToolbarScrollState();
                  }}
                  className={
                    toolbarDock === "bottom"
                      ? "flex-1 min-w-0 overflow-x-auto no-scrollbar scroll-smooth flex flex-row items-center gap-1"
                      : "flex-1 min-h-0 overflow-y-auto no-scrollbar scroll-smooth flex flex-col items-center gap-1"
                  }
                >

                {/* Grup 1: Gezinme & Odak (Pan + Lazer + Odak Perdesi & Büyüteç Çekmecesi) */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveTool("pan");
                    setIsMagnifierActive(false);
                    closeAllToolPopovers();
                  }}
                  className={`w-8 h-8 p-1.5 rounded-xl flex items-center justify-center transition cursor-pointer shrink-0 ${(activeTool === "pan" || activeTool === "none") && !isMagnifierActive
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                    : "text-slate-400 hover:text-white hover:bg-slate-800"
                    }`}
                  title={t("brd_tool_pan", "🖐️ Gezinme & Pan Modu")}
                >
                  <Hand className="w-4 h-4" />
                </button>
                <div className="relative shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      capturePopoverAnchor(e.currentTarget);
                      const next = activeTool === "laser" ? !isLaserPopoverOpen : true;
                      closeAllToolPopovers();
                      setActiveTool("laser");
                      setIsMagnifierActive(false);
                      setIsLaserPopoverOpen(next);
                    }}
                    className={`w-8 h-8 p-1.5 rounded-xl flex items-center justify-center transition cursor-pointer relative ${activeTool === "laser"
                      ? "bg-slate-800 text-white border border-rose-400/60 shadow-md"
                      : "text-slate-400 hover:text-rose-400 hover:bg-slate-800"
                      }`}
                    title={t("brd_tool_laser", "🔴 Lazer İşaretçi (Renk Seç)")}
                  >
                    <Crosshair className="w-4 h-4" />
                    <span
                      style={{ backgroundColor: laserColor }}
                      className="w-2.5 h-2.5 rounded-full border border-white/80 absolute bottom-1 right-1 shadow-sm"
                    />
                  </button>
                </div>

                {/* Grup 1 Akıllı Çekmece: Odak Perdesi & Akıllı Büyüteç */}
                <div className="relative shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      capturePopoverAnchor(e.currentTarget);
                      if (isMagnifierActive && !isFocusPopoverOpen) {
                        setIsMagnifierActive(false);
                        return;
                      }
                      const next = !isFocusPopoverOpen;
                      closeAllToolPopovers();
                      setIsFocusPopoverOpen(next);
                    }}
                    className={`w-8 h-8 p-1.5 rounded-xl flex items-center justify-center transition cursor-pointer relative ${isMagnifierActive
                      ? "bg-indigo-600 text-white border border-indigo-400 shadow-md shadow-indigo-600/35"
                      : spotlight.active || isFocusPopoverOpen
                        ? "bg-amber-400/20 text-amber-300 border border-amber-400/50 shadow-md"
                        : "text-slate-400 hover:text-amber-300 hover:bg-slate-800"
                      }`}
                    title={
                      isMagnifierActive
                        ? t("brd_focus_magnifier_active_tip", "🔍 Büyüteç Aktif (Kapatmak için tıkla veya Esc)")
                        : t("brd_focus_drawer_tip", "🔦 Odak Perdesi & 🔍 Büyüteç")
                    }
                  >
                    {isMagnifierActive ? (
                      <Search className="w-4 h-4" />
                    ) : (
                      <Flashlight className="w-4 h-4" />
                    )}
                    <span
                      className={`w-1.5 h-1.5 rounded-full absolute bottom-1 right-1 ${isMagnifierActive ? "bg-emerald-300 animate-pulse" : "bg-amber-400/80"
                        }`}
                    />
                  </button>
                </div>

                <div className={toolbarDividerClass} />

                {/* Grup 2: Yazma & Araçlar (Fosforlu + Kalem + Metin + Cloze/Cetvel/Notlar) */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveTool("highlighter");
                    setIsMagnifierActive(false);
                    closeAllToolPopovers();
                  }}
                  className={`w-8 h-8 p-1.5 rounded-xl flex items-center justify-center transition cursor-pointer shrink-0 ${activeTool === "highlighter"
                    ? "bg-amber-400/20 text-amber-300 border border-amber-400/50 shadow-md"
                    : "text-slate-400 hover:text-amber-300 hover:bg-slate-800"
                    }`}
                  title={t("brd_tool_highlight", "🟡 Fosforlu Kalem")}
                >
                  <Highlighter className="w-4 h-4" />
                </button>

                <div className="relative shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      capturePopoverAnchor(e.currentTarget);
                      const next = !isPenPopoverOpen;
                      closeAllToolPopovers();
                      setIsMagnifierActive(false);
                      setActiveTool("pen_red");
                      setIsPenPopoverOpen(next);
                    }}
                    className={`w-8 h-8 p-1.5 rounded-xl flex items-center justify-center transition cursor-pointer relative ${activeTool === "pen_red" || activeTool === "pen_blue"
                      ? "bg-slate-800 text-white border border-indigo-400/60 shadow-md"
                      : "text-slate-400 hover:text-white hover:bg-slate-800"
                      }`}
                    title={t("brd_tool_pen", "✏️ Kalem (Renk Seç)")}
                  >
                    <PenTool className="w-4 h-4" />
                    <span
                      style={{ backgroundColor: penColor }}
                      className="w-2.5 h-2.5 rounded-full border border-white/80 absolute bottom-1 right-1"
                    />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTool("text");
                    setIsMagnifierActive(false);
                    closeAllToolPopovers();
                  }}
                  className={`w-8 h-8 p-1.5 rounded-xl flex items-center justify-center transition cursor-pointer shrink-0 ${activeTool === "text"
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                    : "text-slate-400 hover:text-white hover:bg-slate-800"
                    }`}
                  title={t("brd_tool_text", "🔤 Metin Kutusu (T)")}
                >
                  <Type className="w-4 h-4" />
                </button>

                {/* Grup 2 Akıllı Çekmece: Yapışkan Notlar, Cloze Maske, Cetvel */}
                <div className="relative shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      capturePopoverAnchor(e.currentTarget);
                      const next = !isToolsPopoverOpen;
                      closeAllToolPopovers();
                      setIsToolsPopoverOpen(next);
                    }}
                    className={`w-8 h-8 p-1.5 rounded-xl flex items-center justify-center transition cursor-pointer relative ${activeTool === "cloze" || isRulerOpen || isTermCatcherOpen || isToolsPopoverOpen
                      ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/50 shadow-md"
                      : "text-slate-400 hover:text-emerald-300 hover:bg-slate-800"
                      }`}
                    title={t("board_tool_drawer_tooltip", "🧰 Araçlar: Kelime Gizle, Yapışkan Not, Cetvel")}
                    aria-label={t("board_tool_drawer_tooltip", "🧰 Araçlar: Kelime Gizle, Yapışkan Not, Cetvel")}
                  >
                    <StickyNote className="w-4 h-4" />
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400/80 absolute bottom-1 right-1" />
                  </button>
                </div>

                <div className={toolbarDividerClass} />

                {/* Grup 3: Şekiller & Sahne Şablonları */}
                <div className="relative shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      capturePopoverAnchor(e.currentTarget);
                      const next = !isShapePopoverOpen;
                      closeAllToolPopovers();
                      setIsMagnifierActive(false);
                      setActiveTool(lastShapeTool);
                      setIsShapePopoverOpen(next);
                    }}
                    className={`w-8 h-8 p-1.5 rounded-xl flex items-center justify-center transition cursor-pointer ${activeTool === "line" ||
                      activeTool === "circle" ||
                      activeTool === "rect" ||
                      activeTool === "arrow"
                      ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                      : "text-slate-400 hover:text-white hover:bg-slate-800"
                      }`}
                    title={t("brd_tool_shapes", "⬜ Şekiller (Çizgi, Daire, Kare, Ok)")}
                  >
                    {lastShapeTool === "line" && <Ruler className="w-4 h-4" />}
                    {lastShapeTool === "circle" && <Circle className="w-4 h-4" />}
                    {lastShapeTool === "rect" && <Square className="w-4 h-4" />}
                    {lastShapeTool === "arrow" && <ArrowUpRight className="w-4 h-4" />}
                  </button>
                </div>

                {/* Grup 3 Akıllı Çekmece: Defter Zeminleri & Diyagram Şablonları */}
                <div ref={templatePopoverRef} className="relative shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      capturePopoverAnchor(e.currentTarget);
                      const next = !isTemplatePopoverOpen;
                      closeAllToolPopovers();
                      setIsTemplatePopoverOpen(next);
                    }}
                    className={`w-8 h-8 p-1.5 rounded-xl flex items-center justify-center transition cursor-pointer relative ${boardBackground !== "none" || boardTemplate !== "none" || isTemplatePopoverOpen
                      ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                      : "text-slate-400 hover:text-indigo-300 hover:bg-slate-800"
                      }`}
                    title={t("brd_bg_template_title", "Zemin / Şablon")}
                    aria-label={t("brd_bg_template_title", "Zemin / Şablon")}
                  >
                    <LayoutGrid className="w-4 h-4" />
                    <span className="w-1.5 h-1.5 rounded-full bg-sky-400/90 absolute bottom-1 right-1" />
                  </button>
                </div>

                <div className={toolbarDividerClass} />

                {/* Grup 4: Temizlik (Silgi + Geri Al + Sayfayı Temizle) */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveTool("eraser");
                    setIsMagnifierActive(false);
                    closeAllToolPopovers();
                  }}
                  className={`w-8 h-8 p-1.5 rounded-xl flex items-center justify-center transition cursor-pointer shrink-0 ${activeTool === "eraser"
                    ? "bg-slate-700 text-white border border-slate-500 shadow-md"
                    : "text-slate-400 hover:text-white hover:bg-slate-800"
                    }`}
                  title={t("brd_tool_eraser", "🧹 Silgi")}
                >
                  <Eraser className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleUndoCanvas}
                  disabled={activePageStrokeCount === 0}
                  className="w-8 h-8 p-1.5 rounded-xl flex items-center justify-center text-slate-400 hover:text-amber-300 hover:bg-amber-500/15 disabled:opacity-35 disabled:cursor-not-allowed transition cursor-pointer shrink-0"
                  title={t("brd_undo_ctrl_z", "↩️ Geri Al (Ctrl+Z — Öğrenci çizimleri dahil)")}
                >
                  <Undo2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleClearCanvas}
                  className="w-8 h-8 p-1.5 rounded-xl flex items-center justify-center text-slate-400 hover:text-rose-400 hover:bg-rose-500/15 transition cursor-pointer shrink-0"
                  title={t("brd_tool_clear", "🗑️ Sayfayı Temizle (Öğrenci çizimleri dahil)")}
                >
                  <Trash2 className="w-4 h-4" />
                </button>

                {/* Grup 5: Ders Yardımcıları (Öğrenci Kalem İzni, Süre / Sayaç ve Materyal Gönder) */}
                <div className={toolbarDividerClass} />
                <button
                  type="button"
                  onClick={() => {
                    closeAllToolPopovers();
                    handleToggleAllStudentDraw();
                  }}
                  aria-pressed={hasAnyStudentDrawAccess}
                  className={`relative w-8 h-8 p-1.5 rounded-xl flex items-center justify-center transition cursor-pointer shrink-0 ${hasAnyStudentDrawAccess
                    ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
                    : "text-slate-400 hover:text-white hover:bg-slate-800 border border-transparent"
                    }`}
                  title={
                    hasAnyStudentDrawAccess
                      ? `${t("board_revoke_pen_btn", "Kalemi Geri Al")}${!allowStudentDraw && individualDrawCount > 0 ? ` (${individualDrawCount})` : ""}`
                      : t("board_give_pen_btn", "Öğrenciye Kalem Ver")
                  }
                  aria-label={
                    hasAnyStudentDrawAccess
                      ? `${t("board_revoke_pen_btn", "Kalemi Geri Al")}${!allowStudentDraw && individualDrawCount > 0 ? ` (${individualDrawCount})` : ""}`
                      : t("board_give_pen_btn", "Öğrenciye Kalem Ver")
                  }
                >
                  {hasAnyStudentDrawAccess && (
                    <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  )}
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    closeAllToolPopovers();
                    setIsTimerOpen((prev) => !prev);
                  }}
                  className={`w-8 h-8 p-1.5 rounded-xl flex items-center justify-center transition cursor-pointer shrink-0 ${isTimerOpen
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                    : "text-slate-400 hover:text-indigo-300 hover:bg-slate-800"
                    }`}
                  title={t("board_timer_btn", "Süre / Sayaç")}
                  aria-label={t("board_timer_btn", "Süre / Sayaç")}
                >
                  <Timer className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    closeAllToolPopovers();
                    setIsSendMaterialOpen(true);
                  }}
                  className={`w-8 h-8 p-1.5 rounded-xl flex items-center justify-center transition cursor-pointer shrink-0 ${isSendMaterialOpen
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                    : "text-slate-400 hover:text-indigo-300 hover:bg-slate-800"
                    }`}
                  title={t("board_material_btn", "Materyal Gönder")}
                  aria-label={t("board_material_btn", "Materyal Gönder")}
                >
                  <Send className="w-4 h-4" />
                </button>

                {/* Grup 6: Yakınlaştırma & Anlık Görüntü (Snapshot) */}
                <div
                  className={`flex items-center gap-1 shrink-0 ${toolbarDock === "bottom"
                    ? "flex-row border-l border-slate-700/80 pl-1.5 ml-1"
                    : "flex-col border-t border-slate-700/80 pt-1.5 mt-1"
                    }`}
                >
                  <button
                    type="button"
                    onClick={handleZoomIn}
                    disabled={scale >= 2.5}
                    className="w-8 h-8 p-1.5 rounded-xl flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed transition cursor-pointer shrink-0"
                    title={t("board_zoom_in", "Yakınlaştır (+)")}
                    aria-label={t("board_zoom_in", "Yakınlaştır (+)")}
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleResetZoom}
                    className={`${toolbarDock === "bottom" ? "px-1.5 h-7" : "w-8 h-5"} rounded-lg flex items-center justify-center text-[10px] font-bold tabular-nums text-indigo-300 bg-slate-800/80 hover:bg-slate-700/80 hover:text-white transition cursor-pointer shrink-0`}
                    title={t("board_zoom_reset", "Yakınlaştırmayı Sıfırla (%100)")}
                    aria-label={t("board_zoom_reset", "Yakınlaştırmayı Sıfırla (%100)")}
                  >
                    %{Math.round(scale * 100)}
                  </button>
                  <button
                    type="button"
                    onClick={handleZoomOut}
                    disabled={scale <= 0.8}
                    className="w-8 h-8 p-1.5 rounded-xl flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed transition cursor-pointer shrink-0"
                    title={t("board_zoom_out", "Uzaklaştır (−)")}
                    aria-label={t("board_zoom_out", "Uzaklaştır (−)")}
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleSnapshot}
                    className="w-8 h-8 p-1.5 rounded-xl flex items-center justify-center text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/15 transition cursor-pointer shrink-0"
                    title={t("board_snapshot_btn", "Tahta Görüntüsünü PNG İndir")}
                    aria-label={t("board_snapshot_btn", "Tahta Görüntüsünü PNG İndir")}
                  >
                    <Camera className="w-4 h-4" />
                  </button>
                </div>
                </div>

                {/* Dikey mod aşağı kaydırma oku (en altta gizlenir) */}
                {toolbarDock === "left" && canScrollDown && (
                  <button
                    type="button"
                    onClick={() => toolbarScrollRef.current?.scrollBy({ top: 120, behavior: "smooth" })}
                    className="w-8 h-5 rounded-lg flex items-center justify-center bg-indigo-600/25 hover:bg-indigo-600/45 text-indigo-200 border border-indigo-400/50 shadow-[0_0_8px_rgba(99,102,241,0.45)] animate-pulse transition cursor-pointer shrink-0"
                    title="Scroll down"
                    aria-label="Scroll down"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            {/* Araç Çubuğu Popover'ları (overflow/backdrop-blur kırpmasından bağımsız) */}
            {isTeacher && (
              <>
                {isLaserPopoverOpen && (
                  <div
                    style={getToolbarPopoverStyle(132, 42)}
                    className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-900/95 border border-slate-700 shadow-2xl backdrop-blur-md"
                  >
                    {[
                      { color: "#ff1744", label: t("brd_laser_red", "Kırmızı Lazer") },
                      { color: "#10B981", label: t("brd_laser_green", "Yeşil Lazer") },
                      { color: "#3B82F6", label: t("brd_laser_blue", "Mavi Lazer") },
                      { color: "#F59E0B", label: t("brd_laser_yellow", "Sarı Lazer") },
                    ].map((c) => (
                      <button
                        key={c.color}
                        type="button"
                        onClick={() => {
                          setLaserColor(c.color);
                          setActiveTool("laser");
                          setIsLaserPopoverOpen(false);
                        }}
                        style={{ backgroundColor: c.color }}
                        className={`w-5 h-5 rounded-full border-2 transition cursor-pointer ${laserColor === c.color
                          ? "border-white scale-115 shadow"
                          : "border-slate-500 hover:scale-110"
                          }`}
                        title={c.label}
                        aria-label={c.label}
                      />
                    ))}
                  </div>
                )}

                {isFocusPopoverOpen && (
                  <div
                    style={getToolbarPopoverStyle(224, 130)}
                    className="w-56 p-2.5 rounded-2xl bg-slate-900/95 border border-slate-700 shadow-2xl backdrop-blur-md space-y-1.5 text-left"
                  >
                    <div className="px-1.5 pb-1 border-b border-slate-800 text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400">
                      {t("brd_focus_drawer_header", "Gezinme & Odak")}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        handleSpotlightChange({ ...spotlight, active: !spotlight.active }, true);
                        setIsFocusPopoverOpen(false);
                      }}
                      className={`w-full px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition cursor-pointer ${spotlight.active
                        ? "bg-amber-400 text-slate-950"
                        : "bg-slate-800/80 hover:bg-slate-800 text-slate-100"
                        }`}
                    >
                      <span className="flex items-center gap-2">
                        <Flashlight className="w-3.5 h-3.5" />
                        {t("brd_focus_spotlight_label", "🔦 Odak Perdesi")}
                      </span>
                      <span className="text-[10px] font-mono">
                        {spotlight.active ? t("brd_state_on", "AÇIK") : t("brd_state_off", "KAPALI")}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMagnifierActive((prev) => !prev);
                        ensureInteractiveStage();
                        setIsFocusPopoverOpen(false);
                      }}
                      className={`w-full px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition cursor-pointer ${isMagnifierActive
                        ? "bg-indigo-600 text-white"
                        : "bg-slate-800/80 hover:bg-slate-800 text-slate-100"
                        }`}
                    >
                      <span className="flex items-center gap-2">
                        <Search className="w-3.5 h-3.5" />
                        {t("brd_focus_magnifier_label", "🔍 Büyüteç (2x)")}
                      </span>
                      <span className="text-[10px] font-mono">
                        {isMagnifierActive ? t("brd_state_on", "AÇIK") : t("brd_state_off", "KAPALI")}
                      </span>
                    </button>
                  </div>
                )}

                {isPenPopoverOpen && (
                  <div
                    style={getToolbarPopoverStyle(132, 42)}
                    className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-900/95 border border-slate-700 shadow-2xl backdrop-blur-md"
                  >
                    {[
                      { color: "#ef4444", label: t("brd_color_red", "Kırmızı") },
                      { color: "#3b82f6", label: t("brd_color_blue", "Mavi") },
                      { color: "#0f172a", label: t("brd_color_black", "Siyah") },
                      { color: "#10b981", label: t("brd_color_green", "Yeşil") },
                    ].map((c) => (
                      <button
                        key={c.color}
                        type="button"
                        onClick={() => {
                          setPenColor(c.color);
                          setActiveTool("pen_red");
                          setIsPenPopoverOpen(false);
                        }}
                        style={{ backgroundColor: c.color }}
                        className={`w-5 h-5 rounded-full border-2 transition cursor-pointer ${penColor === c.color
                          ? "border-white scale-115 shadow"
                          : "border-slate-500 hover:scale-110"
                          }`}
                        title={c.label}
                      />
                    ))}
                  </div>
                )}

                {isToolsPopoverOpen && (
                  <div
                    style={getToolbarPopoverStyle(240, 260)}
                    className="w-60 p-3 rounded-2xl bg-slate-900/95 border border-slate-700 shadow-2xl backdrop-blur-md space-y-2.5 text-left"
                  >
                    <div className="pb-1 border-b border-slate-800 text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400">
                      {t("brd_tools_drawer_header", "Yazma & Akıllı Araçlar")}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMagnifierActive(false);
                        setActiveTool(activeTool === "cloze" ? "pan" : "cloze");
                        ensureInteractiveStage();
                        setIsToolsPopoverOpen(false);
                      }}
                      className={`w-full px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition cursor-pointer ${activeTool === "cloze"
                        ? "bg-indigo-600 text-white shadow"
                        : "bg-slate-800/85 hover:bg-slate-800 text-slate-100"
                        }`}
                    >
                      <span className="flex items-center gap-1.5">
                        <Eye className="w-3.5 h-3.5 text-indigo-300" />
                        {t("brd_tool_cloze_label", "👁️ Kelime Gizle (Cloze)")}
                      </span>
                      <span className="text-[9px] font-mono">
                        {activeTool === "cloze" ? t("brd_state_draw", "ÇİZ") : t("brd_state_select", "SEÇ")}
                      </span>
                    </button>

                    <div className="space-y-1">
                      <div className="text-[10px] font-bold text-slate-300">
                        {t("brd_sticky_add_header", "🟨 Yapışkan Not Ekle")}
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {(
                          [
                            { id: "yellow", label: t("brd_sticky_color_yellow", "Sarı"), cls: "bg-amber-300 hover:bg-amber-200 text-amber-950" },
                            { id: "pink", label: t("brd_sticky_color_pink", "Pembe"), cls: "bg-pink-300 hover:bg-pink-200 text-pink-950" },
                            { id: "blue", label: t("brd_sticky_color_blue", "Mavi"), cls: "bg-sky-300 hover:bg-sky-200 text-sky-950" },
                            { id: "green", label: t("brd_sticky_color_green", "Yeşil"), cls: "bg-emerald-300 hover:bg-emerald-200 text-emerald-950" },
                          ] as Array<{ id: StickyNoteColor; label: string; cls: string }>
                        ).map((nc) => (
                          <button
                            key={nc.id}
                            type="button"
                            onClick={() => {
                              handleAddStickyNote(nc.id);
                              setIsToolsPopoverOpen(false);
                            }}
                            className={`py-1.5 rounded-lg text-[10px] font-black transition active:scale-95 cursor-pointer shadow ${nc.cls}`}
                            title={t("brd_sticky_add_tip", "{color} yapışkan not ekle", { color: nc.label })}
                          >
                            +
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="pt-1 border-t border-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          setIsRulerOpen((prev) => !prev);
                          setIsToolsPopoverOpen(false);
                        }}
                        className={`w-full px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition cursor-pointer ${isRulerOpen
                          ? "bg-amber-500 text-slate-950"
                          : "bg-slate-800/85 hover:bg-slate-800 text-slate-200"
                          }`}
                      >
                        <span className="flex items-center gap-1.5">
                          <Ruler className="w-3.5 h-3.5" />
                          <span>{t("brd_tool_ruler_label", "📏 Sanal Cetvel")}</span>
                        </span>
                        <span className="text-[9px] font-mono">
                          {isRulerOpen ? t("brd_state_on", "AÇIK") : t("brd_state_open", "AÇ")}
                        </span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setIsTermCatcherOpen((prev) => !prev);
                        setIsToolsPopoverOpen(false);
                      }}
                      className={`w-full px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition cursor-pointer ${isTermCatcherOpen
                        ? "bg-indigo-600 text-white"
                        : "bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-200 border border-indigo-400/30"
                        }`}
                    >
                      <span className="flex items-center gap-1.5">
                        <Bookmark className="w-3.5 h-3.5" />
                        {t("brd_tool_term_catcher_label", "🔖 Terim Yakalayıcı")}
                      </span>
                      <span className="px-1.5 py-0.5 rounded-full bg-slate-950/70 text-[10px] font-mono">
                        {capturedTerms.length}
                      </span>
                    </button>
                  </div>
                )}

                {isShapePopoverOpen && (
                  <div
                    style={getToolbarPopoverStyle(164, 90)}
                    className="flex flex-col gap-2 p-2.5 rounded-xl bg-slate-900/95 border border-slate-700 shadow-2xl backdrop-blur-md"
                  >
                    <div className="flex items-center gap-1">
                      {[
                        { id: "line" as const, icon: Ruler, label: t("brd_shape_line", "Çizgi") },
                        { id: "circle" as const, icon: Circle, label: t("brd_shape_circle", "Daire") },
                        { id: "rect" as const, icon: Square, label: t("brd_shape_rect", "Kare") },
                        { id: "arrow" as const, icon: ArrowUpRight, label: t("brd_shape_arrow", "Ok") },
                      ].map((sh) => {
                        const Icon = sh.icon;
                        return (
                          <button
                            key={sh.id}
                            type="button"
                            onClick={() => {
                              setLastShapeTool(sh.id);
                              setActiveTool(sh.id);
                              setIsShapePopoverOpen(false);
                            }}
                            className={`w-8 h-8 rounded-lg flex items-center justify-center transition cursor-pointer ${activeTool === sh.id
                              ? "bg-indigo-600 text-white"
                              : "text-slate-300 hover:bg-slate-800"
                              }`}
                            title={sh.label}
                          >
                            <Icon className="w-4 h-4" />
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex items-center justify-center gap-1.5 pt-1 border-t border-slate-800">
                      {["#ef4444", "#3b82f6", "#10b981", "#facc15"].map((col) => (
                        <button
                          key={col}
                          type="button"
                          onClick={() => setShapeColor(col)}
                          style={{ backgroundColor: col }}
                          className={`w-4 h-4 rounded-full border transition cursor-pointer ${shapeColor === col ? "border-white scale-120" : "border-slate-600 opacity-75"
                            }`}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {isTemplatePopoverOpen && (
                  <div
                    ref={templatePopoverContentRef}
                    style={getToolbarPopoverStyle(288, 250)}
                    className="w-72 max-h-[75vh] overflow-y-auto p-3 rounded-xl bg-slate-900/95 border border-slate-700/80 shadow-2xl backdrop-blur-md space-y-3 text-left"
                  >
                    <div className="pb-1 border-b border-slate-800">
                      <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-300">
                        📐 {t("brd_bg_template_title", "Zemin / Şablon")}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <div className="text-[10px] font-bold text-slate-400">
                        {t("brd_tpl_section_bg", "Defter Zeminleri")}
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            { id: "none", label: t("brd_bg_none", "Yok") },
                            { id: "blank_light", label: t("brd_bg_light", "Beyaz") },
                            { id: "blank_dark", label: t("brd_bg_dark", "Koyu") },
                            { id: "grid", label: t("brd_bg_grid", "Kareli") },
                            { id: "handwriting", label: t("brd_bg_handwriting", "4 Çizgi") },
                          ] as Array<{ id: BoardBackgroundType; label: string }>
                        ).map((bg) => (
                          <button
                            key={bg.id}
                            type="button"
                            onClick={() => {
                              handleSelectBackground(bg.id);
                              setIsTemplatePopoverOpen(false);
                            }}
                            className={`px-2 py-1.5 rounded-lg text-[10px] font-bold border transition cursor-pointer ${boardBackground === bg.id
                              ? "bg-indigo-600 border-indigo-400 text-white"
                              : "bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800"
                              }`}
                          >
                            {bg.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1 pt-1 border-t border-slate-800">
                      <div className="text-[10px] font-bold text-slate-400">
                        {t("brd_tpl_section_diagram", "Diyagram Şablonları")}
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        {(
                          [
                            { id: "none", label: t("brd_tpl_clear", "Temizle") },
                            { id: "t_chart", label: t("brd_tpl_tchart", "T-Chart (Pros/Cons)") },
                            { id: "venn", label: t("brd_tpl_venn", "Venn Şeması") },
                            { id: "timeline", label: t("brd_tpl_timeline", "Zaman Çizelgesi") },
                          ] as Array<{ id: BoardTemplateType; label: string }>
                        ).map((tpl) => (
                          <button
                            key={tpl.id}
                            type="button"
                            onClick={() => {
                              handleSelectTemplate(tpl.id);
                              setIsTemplatePopoverOpen(false);
                            }}
                            className={`px-2 py-1.5 rounded-lg text-[10px] font-bold border text-left transition cursor-pointer truncate ${boardTemplate === tpl.id
                              ? "bg-emerald-600 border-emerald-400 text-white"
                              : "bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800"
                              }`}
                          >
                            {tpl.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* Öğrenci Ortak Çalışma İzni Bildirim Rozeti (STUDENT_DRAW_PERMISSION) */}
            {!isTeacher && allowStudentDraw && studentDrawNotice && (
              <div className="absolute top-3 left-1/2 -translate-x-1/2 z-40 max-w-[92%] px-3.5 py-2 rounded-full bg-emerald-950/95 border border-emerald-400/70 ring-2 ring-emerald-400/25 shadow-2xl backdrop-blur-md flex items-center gap-2 text-emerald-100 animate-in fade-in slide-in-from-top-2 duration-200">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                <span className="text-[11px] sm:text-xs font-extrabold leading-tight">
                  {t("board_pen_permission_granted", "✏️ Eğitmen size tahtada yazma/çizme izni verdi")}
                </span>
                <button
                  type="button"
                  onClick={() => setStudentDrawNotice(false)}
                  className="p-0.5 rounded-full text-emerald-300 hover:text-white hover:bg-emerald-800/70 transition cursor-pointer shrink-0"
                  aria-label={t("close", "Kapat")}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {!isTeacher && !allowStudentDraw && studentDrawRevokedNotice && (
              <div className="absolute top-3 left-1/2 -translate-x-1/2 z-40 max-w-[92%] px-3.5 py-2 rounded-full bg-slate-900/95 border border-rose-400/70 ring-2 ring-rose-400/20 shadow-2xl backdrop-blur-md flex items-center gap-2 text-rose-100 animate-in fade-in slide-in-from-top-2 duration-200">
                <Lock className="w-3.5 h-3.5 text-rose-300 shrink-0" />
                <span className="text-[11px] sm:text-xs font-extrabold leading-tight">
                  {t("board_pen_permission_revoked", "🔒 Eğitmen tahta yazma/çizme iznini geri aldı")}
                </span>
                <button
                  type="button"
                  onClick={() => setStudentDrawRevokedNotice(false)}
                  className="p-0.5 rounded-full text-rose-300 hover:text-white hover:bg-rose-800/70 transition cursor-pointer shrink-0"
                  aria-label={t("close", "Kapat")}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Eğitmen Köşe Bildirimi: Öğrenci El Kaldırdı (RAISE_HAND_TOGGLE) */}
            {isTeacher && raiseHandToast && (
              <div className="fixed top-20 right-4 sm:right-6 md:right-[340px] z-50 px-4 py-2.5 rounded-2xl bg-slate-900/95 border border-amber-400/60 shadow-2xl backdrop-blur-md flex items-center gap-2.5 animate-in fade-in slide-in-from-top-2 duration-200">
                <span className="text-base leading-none">✋</span>
                <span className="text-xs font-bold text-amber-200">
                  {t("brd_raise_hand_msg", "{name} söz istiyor", { name: raiseHandToast.name })}
                </span>
                <button
                  type="button"
                  onClick={() => setRaiseHandToast(null)}
                  className="p-0.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                  aria-label={t("close", "Kapat")}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Öğrenci Söz Verildi Bildirimi (GRANT_SPEAK — 5 saniye) */}
            {!isTeacher && speakGrantToast && (
              <div className="fixed top-20 left-1/2 -translate-x-1/2 md:left-[calc(50%-160px)] z-50 w-[92vw] max-w-md rounded-2xl bg-slate-900/95 border border-emerald-400/70 ring-2 ring-emerald-400/25 shadow-2xl backdrop-blur-md p-3.5 flex items-center justify-between gap-3 animate-in fade-in slide-in-from-top-2 duration-200">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center shrink-0 text-emerald-300">
                    <Mic className="w-4 h-4" />
                  </div>
                  <p className="text-xs font-bold text-white leading-snug">
                    {t("brd_speak_granted", "🎤 Eğitmen size söz verdi — Mikrofonunuzu açıp konuşabilirsiniz.")}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      await enableMicrophone();
                      setSpeakGrantToast(null);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black flex items-center gap-1.5 shadow-md transition cursor-pointer active:scale-95 whitespace-nowrap"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>{t("brd_mic_on", "Mikrofonu Aç")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSpeakGrantToast(null)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                    aria-label={t("close", "Kapat")}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Öğrenci Canlı Materyal Bildirim Kartı (MATERIAL_SHARED) */}
            {!isTeacher && incomingMaterial && (
              <div className="fixed top-20 right-4 sm:right-6 md:right-[340px] z-50 w-80 max-w-[92vw] rounded-2xl bg-slate-900/95 border border-indigo-500/50 shadow-2xl backdrop-blur-md p-4 space-y-2.5 animate-in fade-in slide-in-from-top-2 duration-200">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 text-indigo-300 font-bold text-xs">
                    <Paperclip className="w-4 h-4 shrink-0" />
                    <span>{t("brd_mat_shared_hdr", "📎 Eğitmen Materyal Paylaştı")}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIncomingMaterial(null)}
                    className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                    aria-label={t("close", "Kapat")}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-1">
                  <div className="text-sm font-bold text-white truncate">
                    {incomingMaterial.title}
                  </div>
                  {incomingMaterial.filename && (
                    <div className="text-[11px] font-mono text-emerald-300 truncate">
                      📄 {incomingMaterial.filename}
                    </div>
                  )}
                  {incomingMaterial.note && (
                    <p className="text-xs text-slate-300 leading-relaxed line-clamp-3">
                      {incomingMaterial.note}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleDownloadIncomingMaterial(incomingMaterial)}
                    className="flex-1 py-2 px-3 rounded-xl bg-gradient-to-r from-indigo-600 to-emerald-600 hover:from-indigo-500 hover:to-emerald-500 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-md transition cursor-pointer active:scale-95"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{t("brd_download", "⬇️ İndir")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIncomingMaterial(null)}
                    className="py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
              </div>
            )}

            {/* Öğrenci Canlı Kelime Destesi Bildirim Kartı (DECK_SHARED) */}
            {!isTeacher && incomingDeck && (
              <div
                className={`fixed ${incomingMaterial ? "top-64" : "top-20"
                  } right-4 sm:right-6 md:right-[340px] z-50 w-80 max-w-[92vw] rounded-2xl bg-slate-900/95 border border-emerald-500/50 shadow-2xl backdrop-blur-md p-4 space-y-2.5 animate-in fade-in slide-in-from-top-2 duration-200`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 text-emerald-300 font-bold text-xs">
                    <BookOpen className="w-4 h-4 shrink-0" />
                    <span>{t("brd_deck_shared_hdr", "📚 Eğitmen Kelime Destesi Paylaştı")}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIncomingDeck(null)}
                    className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                    aria-label={t("close", "Kapat")}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-1">
                  <div className="text-sm font-bold text-white truncate">
                    {incomingDeck.title}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-mono font-bold text-emerald-300">
                      {incomingDeck.cardCount} {t("lib_word_unit", "Kelime")}
                    </span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-indigo-300">
                      {incomingDeck.shareCode}
                    </span>
                  </div>
                  {incomingDeck.note && (
                    <p className="text-xs text-slate-300 leading-relaxed line-clamp-3 pt-0.5">
                      {incomingDeck.note}
                    </p>
                  )}
                  {cloneIncomingDeckError && (
                    <p className="text-[11px] text-rose-300 font-medium pt-0.5">
                      {cloneIncomingDeckError}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  {clonedIncomingDeckId === incomingDeck.deckId ? (
                    <div className="flex-1 py-2 px-3 rounded-xl bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 text-xs font-black flex items-center justify-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{t("brd_added_to_lib", "✓ Kütüphanene Eklendi")}</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isCloningIncomingDeck}
                      onClick={() => handleCloneIncomingDeck(incomingDeck)}
                      className="flex-1 py-2 px-3 rounded-xl bg-gradient-to-r from-indigo-600 to-emerald-600 hover:from-indigo-500 hover:to-emerald-500 disabled:opacity-50 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-md transition cursor-pointer active:scale-95"
                    >
                      {isCloningIncomingDeck ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>{t("brd_adding", "Ekleniyor...")}</span>
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5" />
                          <span>{t("brd_add_my_deck", "+ Desteme Ekle")}</span>
                        </>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIncomingDeck(null)}
                    className="py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
              </div>
            )}

            {/* 🔴 Yalnızca hiçbir aktif sahne (PDF/Ekran/Boş Şablon) yokken dış fallback lazer katmanı — çift lazeri önler */}
            {!isScreenSharing &&
              !pdfUrl &&
              !(isTeacher ? hasActiveTemplateStage : instructorLive) &&
              renderLaserSvg()}

            {/* 🔤 Tahta Metin Kutusu */}
            {textInputBox && (
              <div
                style={{ left: textInputBox.screenX, top: textInputBox.screenY }}
                className="absolute z-40 flex items-center gap-1.5 bg-slate-900/95 border border-indigo-500 rounded-xl p-1.5 shadow-2xl"
              >
                <input
                  type="text"
                  autoFocus
                  value={textInputBox.value}
                  onChange={(e) =>
                    setTextInputBox((prev) => (prev ? { ...prev, value: e.target.value } : null))
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitTextToCanvas();
                    } else if (e.key === "Escape") {
                      setTextInputBox(null);
                    }
                  }}
                  placeholder={t("brd_text_placeholder", "Metin yazın...")}
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-white focus:outline-none w-44"
                />
                <button
                  type="button"
                  onClick={commitTextToCanvas}
                  className="p-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setTextInputBox(null)}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {isScreenSharing ? (
              <div
                ref={scrollContainerRef}
                onScroll={() => {
                  if (isTeacher) emitViewportThrottled();
                }}
                onMouseDown={handlePanMouseDown}
                onMouseMove={handlePanMouseMove}
                onMouseUp={handlePanMouseUp}
                onMouseLeave={handlePanMouseUp}
                onTouchStart={handlePanTouchStart}
                onTouchMove={handlePanTouchMove}
                onTouchEnd={handlePanTouchEnd}
                className={`w-full flex-1 min-h-0 overflow-auto relative rounded-2xl border border-indigo-500/40 shadow-2xl bg-black select-none ${activeTool === "pan"
                  ? isPanning
                    ? "cursor-grabbing"
                    : "cursor-grab"
                  : ""
                  }`}
              >
                <div
                  className={`relative min-h-full flex p-1 sm:p-3 ${isTeacher && scale > 1
                    ? "min-w-fit items-start justify-start"
                    : "w-full items-center justify-center"
                    }`}
                >
                  {/* DocumentStageWrapper: Ekran paylaşımı video sınırlarına kilitli sahne (gerçek zoom boyutlu) */}
                  <div
                    ref={stageRef}
                    data-document-stage="true"
                    style={
                      isTeacher
                        ? {
                          width: `${Math.round(
                            Math.max(320, Math.min(1024, (stageViewportSize.width || 1040) - 24)) *
                            scale
                          )}px`,
                          aspectRatio: "16 / 9",
                          flexShrink: 0,
                        }
                        : undefined
                    }
                    className={`relative shrink-0 aspect-video bg-black overflow-hidden rounded-lg select-none ${!isTeacher ? "w-full max-w-5xl mx-auto my-auto" : scale <= 1 ? "mx-auto" : ""
                      }`}
                  >
                    <video
                      ref={screenVideoRef}
                      autoPlay
                      playsInline
                      onLoadedMetadata={syncCanvasSize}
                      className="w-full h-full object-contain block bg-black"
                    />
                    {renderDrawingCanvas()}
                    {renderInteractiveOverlay()}
                    {renderLaserSvg()}
                  </div>
                </div>
              </div>
            ) : pdfUrl ? (
              <div
                ref={scrollContainerRef}
                onScroll={() => {
                  if (isTeacher) emitViewportThrottled();
                }}
                onMouseDown={isTeacher && !isDocEditingActive ? handlePanMouseDown : undefined}
                onMouseMove={isTeacher && !isDocEditingActive ? handlePanMouseMove : undefined}
                onMouseUp={isTeacher && !isDocEditingActive ? handlePanMouseUp : undefined}
                onMouseLeave={isTeacher && !isDocEditingActive ? handlePanMouseUp : undefined}
                onTouchStart={isTeacher && !isDocEditingActive ? handlePanTouchStart : undefined}
                onTouchMove={isTeacher && !isDocEditingActive ? handlePanTouchMove : undefined}
                onTouchEnd={isTeacher && !isDocEditingActive ? handlePanTouchEnd : undefined}
                className={`w-full flex-1 min-h-0 relative rounded-2xl border border-slate-800 shadow-2xl bg-slate-900 select-none ${!isTeacher
                  ? isDocEditingActive
                    ? "overflow-auto pointer-events-auto"
                    : "overflow-hidden pointer-events-none"
                  : isDocEditingActive
                    ? "overflow-auto"
                    : activeTool === "pan"
                      ? isPanning
                        ? "overflow-auto cursor-grabbing"
                        : "overflow-auto cursor-grab"
                      : "overflow-auto"
                  }`}
              >
                {isPdfLoading &&
                  !(
                    activeFileType === "pdf" &&
                    pdfPageImages.length > 0 &&
                    pdfUrl &&
                    pdfUrl === lastProcessedPdfUrlRef.current
                  ) && (
                    <div className="absolute inset-0 bg-slate-950/70 z-30 flex flex-col items-center justify-center gap-3 backdrop-blur-sm pointer-events-none">
                      <div className="w-8 h-8 rounded-full border-2 border-indigo-400 border-t-transparent animate-spin" />
                      <span className="text-xs text-indigo-300 font-mono">{t("brd_processing_pages", "Ders sayfaları işleniyor ve hizalanıyor...")}</span>
                    </div>
                  )}
                {/* Dış Zoom & Scroll Kapsayıcısı (PPT 960x540 & Word/Excel 800px Sabit Sanal Sahne + Uniform CSS Scale) */}
                {(() => {
                  const isFixedPpt = activeFileType === "ppt";
                  const isFixedDoc = activeFileType === "word" || activeFileType === "excel";
                  const availW = Math.max(160, stageViewportSize.width - 16);
                  const availH = Math.max(160, stageViewportSize.height - 16);
                  const pptFitScale = Math.min(availW / PPT_VIRTUAL_WIDTH, availH / PPT_VIRTUAL_HEIGHT);
                  const effectivePptScale = Math.max(0.15, pptFitScale * scale);
                  const docFitScale = Math.min(1, availW / DOC_VIRTUAL_WIDTH);
                  const effectiveDocScale = Math.max(0.15, docFitScale * scale);

                  if (isFixedPpt) {
                    return (
                      <div
                        ref={pdfWrapperRef}
                        className={`relative min-h-full flex p-2 ${scale > 1
                          ? "min-w-fit items-start justify-start"
                          : "w-full items-center justify-center"
                          }`}
                      >
                        <div
                          className={scale <= 1 ? "mx-auto" : ""}
                          style={{
                            width: Math.round(PPT_VIRTUAL_WIDTH * effectivePptScale),
                            height: Math.round(PPT_VIRTUAL_HEIGHT * effectivePptScale),
                            position: "relative",
                            flexShrink: 0,
                          }}
                        >
                          <div
                            ref={stageRef}
                            data-document-stage="true"
                            style={{
                              width: PPT_VIRTUAL_WIDTH,
                              height: PPT_VIRTUAL_HEIGHT,
                              flexShrink: 0,
                              position: "absolute",
                              left: "50%",
                              top: "50%",
                              transform: `translate(-50%, -50%) scale(${effectivePptScale})`,
                              transformOrigin: "center center",
                              transition: isPanning ? "none" : "transform 0.12s ease-out",
                            }}
                            className="bg-white opacity-100 shadow-2xl rounded-xl overflow-hidden select-none"
                          >
                            <UniversalFileStageContent
                              fileType={activeFileType}
                              fileName={pdfFileName || "Ders Dosyası"}
                              wordHtml={wordHtml}
                              excelSheets={excelSheets}
                              excelSheetsHtml={excelSheetsHtml}
                              excelSheetsData={excelSheetsData}
                              activeExcelSheet={activeExcelSheet}
                              onSelectExcelSheet={handleSelectExcelSheet}
                              pptSlides={pptSlides}
                              currentPage={currentPdfPage}
                              imageUrl={imageFileUrl}
                              isTeacher={isTeacher}
                              isDocEditMode={isDocEditMode}
                              canEditDoc={canDrawNow}
                              isSavingDoc={isSavingDoc}
                              onToggleDocEditMode={() => setIsDocEditMode((prev) => !prev)}
                              onSaveDoc={handleSaveDoc}
                              onExportDoc={handleExportDoc}
                              onExcelCellChange={handleExcelCellChange}
                              onWordHtmlChange={handleWordHtmlChange}
                              onPptxTextChange={handlePptxTextChange}
                              pptxFallbackNotice={pptxFallbackNotice}
                              pptxConversionError={pptxConversionError}
                              hasConvertedPdf={Boolean(pptxConvertedPdfUrl)}
                              pptxViewMode={pptxViewMode}
                              onSwitchPptxViewMode={handleSwitchPptxViewMode}
                              onContentLoaded={syncCanvasSize}
                            />
                            {renderStageBackgroundAndTemplate(true)}
                            {renderDrawingCanvas()}
                            {renderInteractiveOverlay()}
                            {renderLaserSvg()}
                          </div>
                        </div>
                      </div>
                    );
                  }

                  if (isFixedDoc) {
                    return (
                      <div
                        ref={pdfWrapperRef}
                        className={`relative flex flex-col py-3 px-2 ${scale > 1
                          ? "min-w-fit items-start justify-start"
                          : "w-full items-center"
                          }`}
                      >
                        <div
                          className={scale <= 1 ? "mx-auto" : ""}
                          style={{
                            width: Math.round(DOC_VIRTUAL_WIDTH * effectiveDocScale),
                            height: Math.round(docVirtualHeight * effectiveDocScale),
                            position: "relative",
                            flexShrink: 0,
                          }}
                        >
                          <div
                            ref={stageRef}
                            data-document-stage="true"
                            style={{
                              width: DOC_VIRTUAL_WIDTH,
                              minHeight: DOC_VIRTUAL_MIN_HEIGHT,
                              flexShrink: 0,
                              position: "absolute",
                              top: 0,
                              left: 0,
                              transform: `scale(${effectiveDocScale})`,
                              transformOrigin: "top left",
                              transition: isPanning ? "none" : "transform 0.12s ease-out",
                            }}
                            className="bg-white opacity-100 shadow-2xl rounded-xl overflow-hidden select-none"
                          >
                            <UniversalFileStageContent
                              fileType={activeFileType}
                              fileName={pdfFileName || "Ders Dosyası"}
                              wordHtml={wordHtml}
                              excelSheets={excelSheets}
                              excelSheetsHtml={excelSheetsHtml}
                              excelSheetsData={excelSheetsData}
                              activeExcelSheet={activeExcelSheet}
                              onSelectExcelSheet={handleSelectExcelSheet}
                              pptSlides={pptSlides}
                              currentPage={currentPdfPage}
                              imageUrl={imageFileUrl}
                              isTeacher={isTeacher}
                              isDocEditMode={isDocEditMode}
                              canEditDoc={canDrawNow}
                              isSavingDoc={isSavingDoc}
                              onToggleDocEditMode={() => setIsDocEditMode((prev) => !prev)}
                              onSaveDoc={handleSaveDoc}
                              onExportDoc={handleExportDoc}
                              onExcelCellChange={handleExcelCellChange}
                              onWordHtmlChange={handleWordHtmlChange}
                              onPptxTextChange={handlePptxTextChange}
                              pptxFallbackNotice={pptxFallbackNotice}
                              pptxConversionError={pptxConversionError}
                              hasConvertedPdf={Boolean(pptxConvertedPdfUrl)}
                              pptxViewMode={pptxViewMode}
                              onSwitchPptxViewMode={handleSwitchPptxViewMode}
                              onContentLoaded={syncCanvasSize}
                            />
                            {renderStageBackgroundAndTemplate(true)}
                            {renderDrawingCanvas()}
                            {renderInteractiveOverlay()}
                            {renderLaserSvg()}
                          </div>
                        </div>
                      </div>
                    );
                  }

                  const basePdfW = Math.max(
                    320,
                    Math.min(896, (stageViewportSize.width || 920) - 32)
                  );
                  const scaledPdfW = Math.round(basePdfW * scale);

                  return (
                    <div
                      ref={pdfWrapperRef}
                      className={`relative flex flex-col ${scale > 1
                        ? "min-w-fit items-start justify-start"
                        : "w-full items-center"
                        } ${isTeacher ? "py-4 px-2 sm:px-4" : "py-2 px-1 sm:px-3"}`}
                    >
                      {/* DocumentStageWrapper: Gerçek zoom boyutlu PDF + şeffaf çizim & lazer katmanı */}
                      <div
                        ref={stageRef}
                        data-document-stage="true"
                        style={{
                          width: `${scaledPdfW}px`,
                          flexShrink: 0,
                        }}
                        className={`relative shrink-0 bg-white opacity-100 shadow-2xl rounded-xl overflow-hidden select-none ${scale <= 1 ? "mx-auto" : ""
                          }`}
                      >
                        {activeFileType !== "pdf" ? (
                          <UniversalFileStageContent
                            fileType={activeFileType}
                            fileName={pdfFileName || "Ders Dosyası"}
                            wordHtml={wordHtml}
                            excelSheets={excelSheets}
                            excelSheetsHtml={excelSheetsHtml}
                            excelSheetsData={excelSheetsData}
                            activeExcelSheet={activeExcelSheet}
                            onSelectExcelSheet={handleSelectExcelSheet}
                            pptSlides={pptSlides}
                            currentPage={currentPdfPage}
                            imageUrl={imageFileUrl}
                            isTeacher={isTeacher}
                            isDocEditMode={isDocEditMode}
                            canEditDoc={canDrawNow}
                            isSavingDoc={isSavingDoc}
                            onToggleDocEditMode={() => setIsDocEditMode((prev) => !prev)}
                            onSaveDoc={handleSaveDoc}
                            onExportDoc={handleExportDoc}
                            onExcelCellChange={handleExcelCellChange}
                            onWordHtmlChange={handleWordHtmlChange}
                            onPptxTextChange={handlePptxTextChange}
                            pptxFallbackNotice={pptxFallbackNotice}
                            pptxConversionError={pptxConversionError}
                            hasConvertedPdf={Boolean(pptxConvertedPdfUrl)}
                            pptxViewMode={pptxViewMode}
                            onSwitchPptxViewMode={handleSwitchPptxViewMode}
                            onContentLoaded={syncCanvasSize}
                          />
                        ) : pdfPageImages.length > 0 ? (
                          <div key={pdfUrl || "pdf-viewer"} className="flex flex-col w-full opacity-100">
                            {pdfPageImages.map((pageSrc, idx) => (
                              <div
                                key={`${pdfUrl || "pdf"}-p-${idx + 1}`}
                                ref={(el) => {
                                  pdfPageRefs.current[idx] = el;
                                }}
                                className="relative w-full bg-white opacity-100 border-b border-slate-200/70 last:border-b-0 select-none"
                              >
                                <img
                                  src={pageSrc}
                                  alt={`Ders Sayfası ${idx + 1}`}
                                  className="w-full h-auto block opacity-100 select-none pointer-events-none"
                                  onLoad={syncCanvasSize}
                                />
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="w-full min-h-[420px] bg-white flex flex-col items-center justify-center gap-3 p-8 text-slate-600 select-none">
                            <div className="w-8 h-8 rounded-full border-2 border-indigo-500 border-t-transparent animate-spin" />
                            <span className="text-xs font-semibold">
                              {t("brd_processing_pages", "Ders sayfaları işleniyor ve hizalanıyor...")}
                            </span>
                          </div>
                        )}

                        {renderStageBackgroundAndTemplate(true)}
                        {renderDrawingCanvas()}
                        {renderInteractiveOverlay()}
                        {renderLaserSvg()}
                      </div>
                    </div>
                  );
                })()}
              </div>
            ) : !isTeacher && instructorLive ? (
              /* Eğitmen bağlı ancak henüz PDF açılmadıysa öğrenciye ortak boş beyaz tahta sahnesini aç */
              <div className="w-full flex-1 min-h-0 overflow-hidden pointer-events-none relative rounded-2xl border border-slate-800 shadow-2xl bg-slate-900 flex items-center justify-center p-2 sm:p-4 select-none">
                <div
                  ref={stageRef}
                  data-document-stage="true"
                  className={`relative inline-block mx-auto my-auto w-full max-w-4xl aspect-video rounded-2xl border border-slate-300 dark:border-slate-700 shadow-2xl overflow-hidden select-none ${isDarkStageSurface ? "bg-[#0f172a]" : "bg-white"
                    }`}
                >
                  <div className="absolute top-3 left-3 z-25 px-2.5 py-1 rounded-full bg-emerald-600/90 text-white text-[10px] font-bold shadow pointer-events-none">
                    🟢 {t("brd_live_board_ready", "Eğitmen Tahtası Açık")}
                  </div>
                  {renderStageBackgroundAndTemplate(false)}
                  {renderDrawingCanvas()}
                  {renderInteractiveOverlay()}
                  {renderLaserSvg()}
                </div>
              </div>
            ) : isTeacher && hasActiveTemplateStage ? (
              /* Eğitmen boş tahta / şablon / defter zemini sahnesi (gerçek zoom boyutlu, kaydırılabilir) */
              <div
                ref={scrollContainerRef}
                onScroll={() => {
                  if (isTeacher) emitViewportThrottled();
                }}
                onMouseDown={handlePanMouseDown}
                onMouseMove={handlePanMouseMove}
                onMouseUp={handlePanMouseUp}
                onMouseLeave={handlePanMouseUp}
                className={`w-full flex-1 min-h-0 overflow-auto relative rounded-2xl border border-slate-800 shadow-2xl bg-slate-900 flex p-2 sm:p-4 select-none ${scale > 1 ? "items-start justify-start" : "items-center justify-center"
                  }`}
              >
                <div
                  ref={stageRef}
                  data-document-stage="true"
                  style={{
                    width: `${Math.round(
                      Math.max(320, Math.min(1024, (stageViewportSize.width || 1040) - 32)) *
                      scale
                    )}px`,
                    aspectRatio: "16 / 9",
                    flexShrink: 0,
                  }}
                  className={`relative shrink-0 rounded-2xl border border-slate-300 dark:border-slate-700 shadow-2xl overflow-hidden select-none ${scale <= 1 ? "mx-auto my-auto" : ""
                    } ${isDarkStageSurface ? "bg-[#0f172a]" : "bg-white"}`}
                >
                  {renderStageBackgroundAndTemplate(false)}
                  {renderDrawingCanvas()}
                  {renderInteractiveOverlay()}
                  {renderLaserSvg()}
                </div>
              </div>
            ) : (
              /* Boş Çalışma Alanı / PDF veya Pencere Yansıtma Çağrısı */
              <div className="w-full h-full rounded-3xl border-2 border-dashed border-slate-800 bg-slate-900/30 flex flex-col items-center justify-center p-8 text-center">
                <div className="w-20 h-20 rounded-3xl bg-indigo-600/10 text-indigo-400 border border-indigo-500/30 flex items-center justify-center mb-4 shadow-inner">
                  <FileText className="w-10 h-10" />
                </div>

                <h2 className="text-xl sm:text-2xl font-black text-white">
                  {isTeacher
                    ? t("brd_empty_title", "Dosya (File) Aç veya Pencere Yansıt")
                    : t("brd_wait_teacher_title", "Eğitmen Tahta Paylaşımı Bekleniyor")}
                </h2>
                <p className="text-xs sm:text-sm text-slate-400 max-w-md mt-2">
                  {isTeacher
                    ? t("brd_empty_desc", "PDF, PowerPoint, Word veya Excel dosyanızı doğrudan açın ya da canlı pencere yansıtıp üzerine çizim yapın.")
                    : t("brd_wait_teacher_desc", "Eğitmeniniz bir dosya yüklediğinde, çizim yaptığında veya ekranını yansıttığında bu alanda canlı olarak görünecektir.")}
                </p>

                {isTeacher && (
                  <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs shadow-lg shadow-indigo-600/30 transition flex items-center gap-2 cursor-pointer active:scale-95"
                    >
                      <FolderOpen className="w-4 h-4" />
                      <span>{t("board_file_btn", "Dosya")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={toggleScreenShare}
                      className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-bold text-xs shadow-lg transition flex items-center gap-2 cursor-pointer active:scale-95"
                    >
                      <MonitorUp className="w-4 h-4 text-emerald-400" />
                      <span>{t("brd_share_screen", "Ekranı Paylaş")}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Lazy-Loaded Yüzen Araçlar (yalnızca açıldığında DOM'a girer — sıfır boşta yük) */}
            {isTeacher && isRulerOpen && (
              <FloatingRuler onClose={() => setIsRulerOpen(false)} />
            )}
            {isTeacher && isTermCatcherOpen && (
              <LiveTermCatcherPanel
                terms={capturedTerms}
                currentPage={currentPdfPage}
                classNameTitle={activeClassName}
                onAddTerm={handleAddCapturedTerm}
                onRemoveTerm={handleRemoveCapturedTerm}
                onShareTerms={handleShareCapturedTerms}
                onClose={() => setIsTermCatcherOpen(false)}
              />
            )}

            {/* Öğrenci: Eğitmenin paylaştığı Canlı Terim Özeti Kartı */}
            {!isTeacher && incomingSharedTerms && incomingSharedTerms.length > 0 && (
              <div className="fixed bottom-16 right-4 z-50 w-72 max-w-[90vw] rounded-2xl bg-slate-900/95 border border-emerald-500/50 shadow-2xl backdrop-blur-md p-3.5 space-y-2 text-white">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-emerald-300">
                    🔖 Ders Terimleri ({incomingSharedTerms.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setIncomingSharedTerms(null)}
                    className="p-0.5 rounded text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="max-h-36 overflow-y-auto space-y-1 text-[11px]">
                  {incomingSharedTerms.map((trm) => (
                    <div key={trm.id} className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-800">
                      <b className="text-indigo-200">{trm.word}</b>
                      {trm.note && <span className="text-slate-400"> — {trm.note}</span>}
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      const prev = JSON.parse(localStorage.getItem("vocaship_student_sm2_queue") || "[]");
                      const list = Array.isArray(prev) ? prev : [];
                      incomingSharedTerms.forEach((trm) => {
                        if (!list.some((x: any) => String(x?.word || "").toLowerCase() === trm.word.toLowerCase())) {
                          list.push({
                            id: `st-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                            word: trm.word,
                            meaning: trm.note || activeClassName,
                            source: activeClassName,
                            createdAt: new Date().toISOString(),
                          });
                        }
                      });
                      localStorage.setItem("vocaship_student_sm2_queue", JSON.stringify(list));
                    } catch { }
                    setIncomingSharedTerms(null);
                  }}
                  className="w-full py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black cursor-pointer"
                >
                  + Kelime Kartlarıma Kaydet
                </button>
              </div>
            )}
          </div>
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
            hideBelowLg
          />
        )}

        {/* 4 YÖNLÜ KONUMLANDIRILABİLİR TEAMS KATILIMCI GALERİSİ & DERS EYLEMLERİ */}
        <aside
          style={
            isVideoPanelCollapsed
              ? undefined
              : isVideoDockHorizontal
                ? { height: `${videoPanelHeight}px` }
                : { width: `${videoPanelWidth}px` }
          }
          className={`${isVideoPanelCollapsed ? "hidden" : "hidden lg:flex"
            } shrink-0 bg-slate-900 border-slate-800 overflow-hidden select-none z-20 ${isVideoDockHorizontal
              ? `w-full flex-row items-center gap-2.5 px-3 py-1.5 ${videoDockPosition === "top" ? "border-b" : "border-t"
              }`
              : `flex-col gap-2 p-2.5 h-full min-h-0 ${videoDockPosition === "left" ? "border-r" : "border-l"
              }`
            }`}
        >
          {/* TEK BİRLEŞİK TEAMS KATILIMCI GALERİSİ & CANLI SOHBET (Tam Yükseklik — 4 Yönlü Yerleşim) */}
          <TeamsParticipantGallery
            role={isTeacher ? "teacher" : "student"}
            raisedHands={raisedHands}
            isHandRaised={isHandRaised}
            onToggleRaiseHand={handleToggleRaiseHand}
            onGrantSpeak={handleGrantSpeak}
            onLowerHand={handleLowerHand}
            allowAllStudentsDraw={isTeacher ? allowStudentDraw : roomAllowAllDraw}
            allowedStudentIdentities={allowedStudentIdentities}
            onToggleStudentDraw={isTeacher ? handleToggleSingleStudentDraw : undefined}
            dockPosition={videoDockPosition}
            onChangeDockPosition={setVideoDockPosition}
            onToggleCollapsePanel={toggleVideoPanelCollapsed}
          />

          {/* 3. ALT DURUM BİLGİSİ (Yalnızca Dikey Modda) */}
          {!isVideoDockHorizontal && (
            <div className="shrink-0 px-2 py-1.5 rounded-xl bg-slate-100 border border-slate-300 text-[10px] text-slate-600 dark:bg-slate-950/80 dark:border-slate-800/80 dark:text-slate-400 flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400 animate-pulse shrink-0" />
              <span>{t("brd_zero_audio_badge", "🔒 Sıfır Ses Kaydı • LiveKit SFU Aktif")}</span>
            </div>
          )}
        </aside>
      </main>



      {/* ========================================================================= */}
      {/* 4. B) ÖĞRENCİ ORTAK ÇALIŞMA MİNİ ARAÇ ÇUBUĞU (Yalnızca izin açıkken)      */}
      {/* ========================================================================= */}
      {!isTeacher && allowStudentDraw && (
        <div className="fixed bottom-[60px] left-1/2 -translate-x-1/2 lg:left-[calc(50%-160px)] z-40 pointer-events-auto max-w-[96vw]">
          <div className="flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-slate-900/95 border border-emerald-400/70 ring-2 ring-emerald-500/20 shadow-2xl backdrop-blur-md overflow-x-auto">
            {/* Kalem + 3 Renk (Kırmızı / Mavi / Yeşil) */}
            <div className="flex items-center gap-1 pr-1.5 border-r border-slate-700/80 shrink-0">
              <PenTool
                className={`w-3.5 h-3.5 mr-0.5 ${activeTool === "pen_red" || activeTool === "pen_blue"
                  ? "text-emerald-300"
                  : "text-slate-400"
                  }`}
              />
              {(
                [
                  { color: "#ef4444", label: t("brd_student_pen_red", "Kırmızı Kalem") },
                  { color: "#3b82f6", label: t("brd_student_pen_blue", "Mavi Kalem") },
                  { color: "#10b981", label: t("brd_student_pen_green", "Yeşil Kalem") },
                ] as const
              ).map((c) => {
                const isSelected =
                  (activeTool === "pen_red" || activeTool === "pen_blue") && penColor === c.color;
                return (
                  <button
                    key={c.color}
                    type="button"
                    onClick={() => {
                      setPenColor(c.color);
                      setActiveTool("pen_red");
                    }}
                    style={{ backgroundColor: c.color }}
                    className={`w-5 h-5 rounded-full border-2 transition cursor-pointer touch-manipulation active:scale-90 ${isSelected
                      ? "border-white scale-115 ring-2 ring-white/50 shadow"
                      : "border-slate-600 opacity-85 hover:opacity-100"
                      }`}
                    title={c.label}
                    aria-label={c.label}
                  />
                );
              })}
            </div>

            {/* Fosforlu Kalem */}
            <button
              type="button"
              onClick={() => setActiveTool("highlighter")}
              className={`px-2 py-1 rounded-full text-[11px] font-bold flex items-center gap-1 transition cursor-pointer touch-manipulation shrink-0 ${activeTool === "highlighter"
                ? "bg-amber-400 text-slate-950 shadow"
                : "text-slate-200 hover:bg-slate-800"
                }`}
              title={t("brd_tool_highlight", "🟡 Fosforlu Kalem")}
            >
              <Highlighter className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t("brd_student_highlighter", "Fosforlu")}</span>
            </button>

            {/* Metin */}
            <button
              type="button"
              onClick={() => setActiveTool("text")}
              className={`px-2 py-1 rounded-full text-[11px] font-bold flex items-center gap-1 transition cursor-pointer touch-manipulation shrink-0 ${activeTool === "text"
                ? "bg-indigo-500 text-white shadow"
                : "text-slate-200 hover:bg-slate-800"
                }`}
              title={t("brd_student_text", "Metin")}
            >
              <Type className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t("brd_student_text", "Metin")}</span>
            </button>

            {/* Silgi */}
            <button
              type="button"
              onClick={() => setActiveTool("eraser")}
              className={`px-2 py-1 rounded-full text-[11px] font-bold flex items-center gap-1 transition cursor-pointer touch-manipulation shrink-0 ${activeTool === "eraser"
                ? "bg-slate-200 text-slate-950 shadow"
                : "text-slate-200 hover:bg-slate-800"
                }`}
              title={t("brd_student_eraser", "Silgi")}
            >
              <Eraser className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t("brd_student_eraser", "Silgi")}</span>
            </button>

            {/* Lazer İşaretçi + Kompakt Renk Paleti (Yalnızca allowStudentDraw === true iken) */}
            <div className="flex items-center gap-1 pl-1.5 border-l border-slate-700/80 shrink-0">
              <button
                type="button"
                onClick={() => setActiveTool("laser")}
                className={`px-2 py-1 rounded-full text-[11px] font-bold flex items-center gap-1 transition cursor-pointer touch-manipulation shrink-0 ${activeTool === "laser"
                  ? "bg-rose-500 text-white shadow"
                  : "text-slate-200 hover:bg-slate-800"
                  }`}
                title={t("brd_tool_laser", "🔴 Lazer İşaretçi (Renk Seç)")}
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t("brd_tool_laser_short", "Lazer")}</span>
              </button>
              {activeTool === "laser" && (
                <div className="flex items-center gap-1 pr-0.5">
                  {(
                    [
                      { color: "#EF4444", label: t("brd_laser_red", "Kırmızı Lazer") },
                      { color: "#10B981", label: t("brd_laser_green", "Yeşil Lazer") },
                      { color: "#3B82F6", label: t("brd_laser_blue", "Mavi Lazer") },
                      { color: "#F59E0B", label: t("brd_laser_yellow", "Sarı Lazer") },
                    ] as const
                  ).map((c) => {
                    const isSelected =
                      laserColor.toUpperCase() === c.color.toUpperCase() ||
                      (c.color === "#EF4444" && laserColor.toLowerCase() === "#ff1744");
                    return (
                      <button
                        key={c.color}
                        type="button"
                        onClick={() => {
                          setLaserColor(c.color);
                          setActiveTool("laser");
                        }}
                        style={{ backgroundColor: c.color }}
                        className={`w-4.5 h-4.5 rounded-full border-2 transition cursor-pointer touch-manipulation active:scale-90 ${isSelected
                          ? "border-white scale-115 ring-2 ring-white/50 shadow"
                          : "border-slate-600 opacity-85 hover:opacity-100"
                          }`}
                        title={c.label}
                        aria-label={c.label}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 4. C) ALT MİNİ KONTROL HAPI (Yalnızca mobil medya / çok sayfa / öğrenci snapshot) */}
      {/* ========================================================================= */}
      <div
        className={`fixed bottom-3 left-1/2 -translate-x-1/2 lg:left-[calc(50%-160px)] z-40 flex items-center gap-1.5 px-2.5 py-1.5 bg-white/95 dark:bg-slate-900/95 border border-slate-300 dark:border-slate-700/80 shadow-xl rounded-full backdrop-blur-md pointer-events-auto max-w-[96vw] ${(isTeacher && (activeFileType === "ppt" ? pptSlides.length > 1 : pdfPageImages.length > 1)) || (!isTeacher && allowStudentSnapshot)
          ? ""
          : "lg:hidden"
          }`}
      >
        {/* Mobil ekranlarda (< lg) sağ sütun gizliyken öğrenci/eğitmen ses & kamera erişimi */}
        <div
          className={`flex lg:hidden items-center gap-1 pointer-events-auto ${(isTeacher && (activeFileType === "ppt" ? pptSlides.length > 1 : pdfPageImages.length > 1)) || (!isTeacher && allowStudentSnapshot)
            ? "pr-1.5 border-r border-slate-300 dark:border-slate-700/70"
            : ""
            }`}
        >
          <button
            type="button"
            onClick={toggleMicrophone}
            className={`px-2.5 py-1.5 rounded-full transition cursor-pointer flex items-center gap-1 text-[11px] whitespace-nowrap pointer-events-auto touch-manipulation active:scale-95 ${isMicActive
              ? "bg-emerald-600 text-white font-bold shadow-md shadow-emerald-600/25 ring-1 ring-emerald-400/50"
              : "text-slate-800 dark:text-slate-100 font-semibold hover:bg-slate-200/80 dark:hover:bg-slate-800"
              }`}
            title={
              !isLiveKitConnected
                ? "Odaya bağlanılıyor..."
                : isMicActive
                  ? t("brd_mic_off", "Mikrofonu Kapat")
                  : t("brd_mic_on", "Mikrofonu Aç")
            }
          >
            {isMicActive ? <Mic className="w-3.5 h-3.5 shrink-0" /> : <MicOff className="w-3.5 h-3.5 shrink-0" />}
            <span>Mikrofon</span>
          </button>
          <button
            type="button"
            onClick={toggleCamera}
            className={`px-2.5 py-1.5 rounded-full transition cursor-pointer flex items-center gap-1 text-[11px] whitespace-nowrap pointer-events-auto touch-manipulation active:scale-95 ${isCameraActive
              ? "bg-emerald-600 text-white font-bold shadow-md shadow-emerald-600/25 ring-1 ring-emerald-400/50"
              : "text-slate-800 dark:text-slate-100 font-semibold hover:bg-slate-200/80 dark:hover:bg-slate-800"
              }`}
            title={
              !isLiveKitConnected
                ? "Odaya bağlanılıyor..."
                : isCameraActive
                  ? t("brd_cam_off", "Kamerayı Kapat")
                  : t("brd_cam_on", "Kamerayı Aç")
            }
          >
            {isCameraActive ? <Video className="w-3.5 h-3.5 shrink-0" /> : <VideoOff className="w-3.5 h-3.5 shrink-0" />}
            <span>Kamera</span>
          </button>
          <button
            type="button"
            onClick={() => setIsVirtualBgOpen((prev) => !prev)}
            className={`relative px-2.5 py-1.5 rounded-full transition cursor-pointer flex items-center gap-1 text-[11px] whitespace-nowrap pointer-events-auto touch-manipulation active:scale-95 ${virtualBg.isActive || isVirtualBgOpen
              ? "bg-indigo-600 text-white font-bold ring-1 ring-indigo-400/60"
              : "text-slate-800 dark:text-slate-100 font-semibold hover:bg-slate-200/80 dark:hover:bg-slate-800"
              }`}
            title={t("vbg_btn_title", "Sanal Arka Plan (Tarayıcı Tabanlı AI)")}
            aria-label={t("vbg_btn_label", "Arka Plan")}
          >
            <ImageIcon className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">{t("vbg_btn_label", "Arka Plan")}</span>
            {virtualBg.isActive && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 absolute top-0.5 right-0.5" />
            )}
          </button>
          {!isTeacher && (
            <button
              type="button"
              onClick={handleToggleRaiseHand}
              className={`p-1.5 rounded-full transition cursor-pointer pointer-events-auto touch-manipulation active:scale-95 ${isHandRaised
                ? "bg-amber-500 text-slate-950 font-bold ring-1 ring-amber-400/60"
                : "text-slate-800 dark:text-slate-100 font-semibold hover:bg-slate-200/80 dark:hover:bg-slate-800"
                }`}
              title={isHandRaised ? t("brd_hand_lower", "Eli İndir") : t("brd_hand_raise", "El Kaldır")}
            >
              <Hand className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* PDF Sayfa / PowerPoint Slayt Kontrolü (Yalnızca Eğitmen) */}
        {isTeacher && (activeFileType === "ppt" ? pptSlides.length > 1 : pdfPageImages.length > 1) && (
          <div className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800/90 border border-slate-300 dark:border-slate-700/70 text-[11px] font-mono font-semibold text-slate-800 dark:text-slate-100">
            <button
              type="button"
              onClick={() => handleGoToPdfPage(currentPdfPage - 1)}
              disabled={currentPdfPage <= 1}
              className="px-1 rounded text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:text-slate-400 cursor-pointer"
            >
              ‹
            </button>
            <span>
              {currentPdfPage}/{activeFileType === "ppt" ? pptSlides.length : pdfPageImages.length}
            </span>
            <button
              type="button"
              onClick={() => handleGoToPdfPage(currentPdfPage + 1)}
              disabled={currentPdfPage >= (activeFileType === "ppt" ? pptSlides.length : pdfPageImages.length)}
              className="px-1 rounded text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:text-slate-400 cursor-pointer"
            >
              ›
            </button>
          </div>
        )}

        {/* 📸 Öğrenci Snapshot (Yalnızca görünür viewport & izin açıkken — eğitmenin butonu araç çubuğunda) */}
        {!isTeacher && allowStudentSnapshot && (
          <button
            type="button"
            onClick={handleSnapshot}
            className="px-2.5 py-1 rounded-full text-slate-800 dark:text-slate-100 font-semibold hover:bg-slate-200/80 dark:hover:bg-slate-800 pointer-events-auto touch-manipulation transition cursor-pointer flex items-center gap-1.5 text-[11px]"
            title={t("brd_student_snapshot_viewport_tip", "📸 Ekranda Görünen Alanı PNG Olarak İndir")}
          >
            <Camera className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
            <span>Snapshot</span>
          </button>
        )}
      </div>

      {docSaveToast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-[80] px-4 py-2 rounded-full bg-emerald-600 text-white text-xs font-bold shadow-2xl border border-emerald-400/50 animate-in fade-in slide-in-from-top-2 duration-150">
          ✅ {docSaveToast}
        </div>
      )}

      {isLessonEndedByTeacher && (
        <div className="fixed inset-0 z-[120] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4 sm:p-6">
          <div className="w-full max-w-md rounded-3xl bg-slate-900 border border-slate-700/80 shadow-2xl p-6 sm:p-7 space-y-5 text-center animate-in fade-in zoom-in-95 duration-200">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-400">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-xl font-black text-white">
                {t("board_lesson_ended_title", "Ders sona erdi")}
              </h2>
              <p className="text-sm text-slate-300">
                {t("board_lesson_ended_desc", "Bu ders eğitmen tarafından sonlandırıldı.")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                try {
                  localStorage.removeItem("vocaship_active_class");
                  sessionStorage.removeItem("vocaship_active_class");
                  window.dispatchEvent(new Event("vocaship_active_class_change"));
                } catch {}
                router.replace("/classroom");
              }}
              className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold transition cursor-pointer shadow-lg shadow-indigo-600/25"
            >
              {t("board_return_to_classes", "Sınıflara Dön")}
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 5. MODALLAR: ESNEK SAYAÇ & ANLIK CANLI MATERYAL PAYLAŞIMI                  */}
      {/* ========================================================================= */}
      <BoardTimer
        isOpen={isTimerOpen}
        onClose={() => setIsTimerOpen(false)}
      />

      {isSendMaterialOpen && (
        <SendMaterialModal
          isOpen={isSendMaterialOpen}
          onClose={() => setIsSendMaterialOpen(false)}
          classId={classId}
          className={activeClassName}
          teacherId={userProfile.id || "00000000-0000-0000-0000-000000000001"}
          activeBoardPdfName={pdfFileName}
          onMaterialShared={(payload) => {
            teacherPublish({ type: "MATERIAL_SHARED", ...payload }, { reliable: true });
          }}
          onDeckShared={(payload) => {
            teacherPublish({ type: "DECK_SHARED", ...payload }, { reliable: true });
          }}
        />
      )}

      <ClassLiveQRModal
        isOpen={isQRModalOpen}
        onClose={() => setIsQRModalOpen(false)}
        classId={classId}
        classCode={liveJoinCode || classId}
        className={activeClassName}
        activeSessionId={liveSessionId || sessionId || undefined}
      />
    </div>
  );
}

export default function SmartBoardConsolePage() {
  return (
    <Suspense
      fallback={
        <div className="h-screen w-screen bg-slate-950 text-white flex flex-col overflow-hidden">
          <div className="h-14 sm:h-16 border-b border-slate-800 bg-slate-900 px-4 flex items-center justify-between">
            <div className="h-8 w-44 rounded-xl bg-slate-800 animate-pulse" />
            <div className="h-8 w-28 rounded-xl bg-slate-800 animate-pulse" />
          </div>
          <div className="flex-1 flex p-3 gap-3">
            <div className="flex-1 rounded-3xl border border-slate-800 bg-slate-900/50 animate-pulse" />
            <div className="hidden lg:block w-80 rounded-3xl border border-slate-800 bg-slate-900/50 animate-pulse" />
          </div>
        </div>
      }
    >
      <SmartBoardConsoleContent />
    </Suspense>
  );
}
