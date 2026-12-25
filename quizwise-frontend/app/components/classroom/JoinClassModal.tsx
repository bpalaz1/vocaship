"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import jsQR from "jsqr";
import { X, Camera, Keyboard, RefreshCw, AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { useLanguage } from "../../context/LanguageContext";

export interface JoinClassModalProps {
  isOpen: boolean;
  onClose: () => void;
  studentPin: string;
  onStudentPinChange: (val: string) => void;
  onSubmitPin: (pinOverride?: string) => Promise<void> | void;
}

type JoinTabMode = "pin" | "qr";

/**
 * Yapıştırılan tam davet URL'sinden (?join=..., /join/..., /events/...) veya ham metinden
 * temiz PIN / slug kodunu ayıklar (örn. https://vocaship.vercel.app/join/CLS-7K9W -> CLS-7K9W).
 */
export function extractJoinPinFromInput(rawValue: string): string {
  const text = String(rawValue || "").trim();
  if (!text) return "";

  const looksLikeUrl =
    /^https?:\/\//i.test(text) ||
    text.includes("/join/") ||
    text.includes("/events/") ||
    text.includes("?join=") ||
    text.includes("&join=") ||
    text.includes("/");

  if (looksLikeUrl) {
    try {
      const normalizedUrl = /^https?:\/\//i.test(text)
        ? text
        : `https://vocaship.local${text.startsWith("/") ? text : `/${text}`}`;
      const parsed = new URL(normalizedUrl);

      const joinParam =
        parsed.searchParams.get("join") ||
        parsed.searchParams.get("pin") ||
        parsed.searchParams.get("code");
      if (joinParam && joinParam.trim()) {
        return decodeURIComponent(joinParam).trim().toUpperCase();
      }

      const pathMatch = parsed.pathname.match(/\/(?:join|events)\/([^/?#]+)/i);
      if (pathMatch && pathMatch[1]) {
        return decodeURIComponent(pathMatch[1]).trim().toUpperCase();
      }

      const segments = parsed.pathname
        .split("/")
        .map((s) => s.trim())
        .filter(Boolean);
      if (segments.length > 0) {
        return decodeURIComponent(segments[segments.length - 1]).trim().toUpperCase();
      }
    } catch {
      const fallbackMatch =
        text.match(/[?&](?:join|pin|code)=([^&#\s]+)/i) ||
        text.match(/\/(?:join|events)\/([^/?#\s]+)/i);
      if (fallbackMatch && fallbackMatch[1]) {
        return decodeURIComponent(fallbackMatch[1]).trim().toUpperCase();
      }
    }
  }

  return text.replace(/\s+/g, "").toUpperCase();
}

/**
 * Karekoddan okunan URL veya ham metni hedef rota ya da PIN koduna ayrıştırır.
 */
function parseScannedQrPayload(
  rawValue: string
): { type: "route"; path: string } | { type: "pin"; pin: string } | null {
  const text = String(rawValue || "").trim();
  if (!text) return null;

  // 1. Tam veya göreceli URL ayrıştırma
  try {
    const parsedUrl = new URL(
      text.startsWith("http://") || text.startsWith("https://")
        ? text
        : `https://vocaship.local${text.startsWith("/") ? text : `/${text}`}`
    );
    const pathname = parsedUrl.pathname || "";

    // /join/KOD formatı
    const joinMatch = pathname.match(/\/join\/([^/?#]+)/i);
    if (joinMatch && joinMatch[1]) {
      const slug = decodeURIComponent(joinMatch[1]).trim();
      if (slug) {
        return { type: "route", path: `/join/${encodeURIComponent(slug)}` };
      }
    }

    // ?classId=... parametresi (örn. /classroom/board?classId=...&sessionId=...)
    const classIdParam = parsedUrl.searchParams.get("classId")?.trim();
    if (classIdParam) {
      const sessionIdParam = parsedUrl.searchParams.get("sessionId")?.trim();
      const classNameParam = parsedUrl.searchParams.get("className")?.trim();
      const sidQuery = sessionIdParam ? `&sessionId=${encodeURIComponent(sessionIdParam)}` : "";
      const nameQuery = classNameParam ? `&className=${encodeURIComponent(classNameParam)}` : "";
      return {
        type: "route",
        path: `/classroom/board?classId=${encodeURIComponent(classIdParam)}${sidQuery}&live=1&role=student${nameQuery}`,
      };
    }

    // /classroom/<id> formatı (board/host/live/duel hariç)
    const classroomRoomMatch = pathname.match(/\/classroom\/([^/?#]+)/i);
    if (
      classroomRoomMatch &&
      classroomRoomMatch[1] &&
      !["board", "host", "live", "duel"].includes(classroomRoomMatch[1].toLowerCase())
    ) {
      const roomId = decodeURIComponent(classroomRoomMatch[1]).trim();
      if (roomId) {
        return { type: "route", path: `/classroom/${encodeURIComponent(roomId)}` };
      }
    }
  } catch {
    // URL değilse doğrudan PIN olarak devam et
  }

  // 2. Doğrudan PIN kodu (örn. CLS-7K9W veya CLS7K9W)
  const cleanedPin = text.replace(/\s+/g, "").toUpperCase();
  if (/^[A-Z0-9-]{4,20}$/.test(cleanedPin)) {
    return { type: "pin", pin: cleanedPin };
  }

  return null;
}

export default function JoinClassModal({
  isOpen,
  onClose,
  studentPin,
  onStudentPinChange,
  onSubmitPin,
}: JoinClassModalProps) {
  const router = useRouter();
  const { t } = useLanguage();

  const [mode, setMode] = useState<JoinTabMode>("pin");
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanSuccessMsg, setScanSuccessMsg] = useState<string | null>(null);
  const [isSubmittingPin, setIsSubmittingPin] = useState(false);
  const [retryCounter, setRetryCounter] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const scanHandledRef = useRef<boolean>(false);

  const stopCamera = useCallback(() => {
    if (scanIntervalRef.current) {
      clearInterval(scanIntervalRef.current);
      scanIntervalRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      try {
        videoRef.current.pause();
      } catch {}
      videoRef.current.srcObject = null;
    }
  }, []);

  const handleClose = useCallback(() => {
    stopCamera();
    setMode("pin");
    setCameraError(null);
    setScanSuccessMsg(null);
    onClose();
  }, [stopCamera, onClose]);

  const handleDecodedQr = useCallback(
    async (rawText: string) => {
      if (scanHandledRef.current) return;
      const parsed = parseScannedQrPayload(rawText);
      if (!parsed) return;

      scanHandledRef.current = true;
      stopCamera();

      if (parsed.type === "route") {
        setScanSuccessMsg(t("cls_qr_redirecting", "Karekod okundu, derse yönlendiriliyorsunuz..."));
        onClose();
        setMode("pin");
        router.push(parsed.path);
        return;
      }

      setScanSuccessMsg(t("cls_qr_pin_detected", "PIN algılandı ({pin}), bağlanılıyor...", { pin: parsed.pin }));
      onStudentPinChange(parsed.pin);
      try {
        await onSubmitPin(parsed.pin);
      } finally {
        setScanSuccessMsg(null);
      }
    },
    [stopCamera, onClose, router, onStudentPinChange, onSubmitPin]
  );

  // Modal kapandığında veya Sekme 1'e geçildiğinde kamerayı her zaman kapat
  useEffect(() => {
    if (!isOpen || mode !== "qr") {
      stopCamera();
      setCameraLoading(false);
      setCameraError(null);
      setScanSuccessMsg(null);
      scanHandledRef.current = false;
      return;
    }

    let cancelled = false;
    scanHandledRef.current = false;
    setCameraError(null);
    setScanSuccessMsg(null);
    setCameraLoading(true);

    const startCamera = async () => {
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== "function"
      ) {
        if (!cancelled) {
          setCameraLoading(false);
          setCameraError(
            t("cls_qr_no_https", "Tarayıcınız kamera erişimini desteklemiyor (güvenli HTTPS bağlantısı gereklidir). Lütfen 'PIN Kodu Gir' sekmesini kullanın.")
          );
        }
        return;
      }

      let stream: MediaStream | null = null;
      try {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: "environment" } },
            audio: false,
          });
        } catch (envErr: any) {
          const errName = String(envErr?.name || "");
          if (errName === "NotAllowedError" || errName === "PermissionDeniedError") {
            throw envErr;
          }
          // Masaüstü / tek kameralı cihazlarda varsayılan kameraya düş
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;
        const videoEl = videoRef.current;
        if (videoEl) {
          videoEl.srcObject = stream;
          await videoEl.play().catch(() => {});
        }
        setCameraLoading(false);

        // Saniyede 10 kare (100ms) jsQR taraması
        scanIntervalRef.current = setInterval(() => {
          if (cancelled || scanHandledRef.current) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (!v || !c || v.readyState < 2 || v.videoWidth === 0 || v.videoHeight === 0) {
            return;
          }
          const targetW = Math.min(v.videoWidth, 640);
          const scale = targetW / v.videoWidth;
          const targetH = Math.max(1, Math.round(v.videoHeight * scale));
          if (c.width !== targetW || c.height !== targetH) {
            c.width = targetW;
            c.height = targetH;
          }
          const ctx = c.getContext("2d", { willReadFrequently: true });
          if (!ctx) return;
          ctx.drawImage(v, 0, 0, targetW, targetH);
          const imageData = ctx.getImageData(0, 0, targetW, targetH);
          const qrResult = jsQR(imageData.data, imageData.width, imageData.height, {
            inversionAttempts: "attemptBoth",
          });
          if (qrResult?.data) {
            void handleDecodedQr(qrResult.data);
          }
        }, 100);
      } catch (err: any) {
        if (cancelled) return;
        stopCamera();
        setCameraLoading(false);
        const errName = String(err?.name || "");
        if (errName === "NotAllowedError" || errName === "PermissionDeniedError") {
          setCameraError(
            t("cls_qr_cam_denied", "Kamera izni reddedildi. Lütfen tarayıcı ayarlarından kamera erişimine izin verip tekrar deneyin veya 'PIN Kodu Gir' sekmesini kullanın.")
          );
        } else if (errName === "NotFoundError" || errName === "DevicesNotFoundError") {
          setCameraError(
            t("cls_qr_cam_not_found", "Bu cihazda kullanılabilir bir kamera bulunamadı. Lütfen 'PIN Kodu Gir' sekmesini kullanın.")
          );
        } else if (errName === "NotReadableError" || errName === "TrackStartError") {
          setCameraError(
            t("cls_qr_cam_in_use", "Kamera şu anda başka bir uygulama tarafından kullanılıyor. Diğer uygulamayı kapatıp tekrar deneyin.")
          );
        } else {
          setCameraError(
            t("cls_qr_cam_failed", "Kamera başlatılamadı. Lütfen izinleri kontrol edip tekrar deneyin veya 'PIN Kodu Gir' sekmesini kullanın.")
          );
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [isOpen, mode, retryCounter, stopCamera, handleDecodedQr]);

  // Component unmount güvencesi
  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  if (!isOpen) return null;

  const handlePinFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentPin.trim() || isSubmittingPin) return;
    setIsSubmittingPin(true);
    try {
      await onSubmitPin();
    } finally {
      setIsSubmittingPin(false);
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200"
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-3xl bg-slate-900 border border-slate-800 p-6 shadow-2xl space-y-4 animate-in zoom-in-95 duration-200 text-center relative"
      >
        {/* Kapat Butonu */}
        <button
          type="button"
          onClick={handleClose}
          className="absolute top-4 right-4 p-2 rounded-xl bg-slate-800/80 text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          title={t("close", "Kapat")}
        >
          <X className="w-4 h-4" />
        </button>

        {/* Başlık */}
        <div className="space-y-1 pt-1">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-indigo-600/20 text-indigo-400 border border-indigo-500/30 flex items-center justify-center text-xl">
            {mode === "qr" ? "📷" : "🔑"}
          </div>
          <h3 className="text-base font-bold text-white pt-1">
            {t("cls_pin_title", "PIN Kodu ile Derse Katıl")}
          </h3>
          <p className="text-xs text-slate-400">
            {mode === "qr"
              ? t("cls_qr_scan_modal_desc", "Öğretmeninizin paylaştığı karekodu kameraya okutun")
              : t("cls_pin_desc", "Öğretmeninizin tahtada paylaştığı 6 haneli kodu yazın")}
          </p>
        </div>

        {/* Sekme Değiştirici: PIN Kodu Gir / Kamerayla Karekod Tara */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-950 border border-slate-800">
          <button
            type="button"
            onClick={() => setMode("pin")}
            className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
              mode === "pin"
                ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-900"
            }`}
          >
            <Keyboard className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t("cls_join_tab_pin", "⌨️ PIN Kodu Gir")}</span>
          </button>

          <button
            type="button"
            onClick={() => setMode("qr")}
            className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
              mode === "qr"
                ? "bg-emerald-600 text-white shadow-md shadow-emerald-600/30"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-900"
            }`}
          >
            <Camera className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t("cls_join_tab_qr", "📷 Karekod Tara")}</span>
          </button>
        </div>

        {/* Sekme 1: PIN Kodu Girişi */}
        {mode === "pin" ? (
          <form onSubmit={handlePinFormSubmit} className="space-y-3 pt-1">
            <input
              type="text"
              placeholder={t("cls_pin_ph", "Örn: CLS-7K9W")}
              value={studentPin}
              onPaste={(e) => {
                e.preventDefault();
                const pastedText = e.clipboardData?.getData("text") || "";
                const extracted = extractJoinPinFromInput(pastedText).slice(0, 20);
                onStudentPinChange(extracted);
              }}
              onChange={(e) => {
                const rawVal = e.target.value;
                const looksLikeUrl =
                  /^https?:\/\//i.test(rawVal) ||
                  rawVal.includes("/join/") ||
                  rawVal.includes("?join=") ||
                  rawVal.includes("/");
                const cleaned = looksLikeUrl
                  ? extractJoinPinFromInput(rawVal).slice(0, 20)
                  : rawVal.toUpperCase().slice(0, 20);
                onStudentPinChange(cleaned);
              }}
              className="w-full bg-slate-950 border border-slate-800 focus:border-indigo-500 rounded-xl px-4 py-3 text-center font-mono font-extrabold text-xl tracking-[0.2em] text-white uppercase placeholder-slate-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!studentPin.trim() || isSubmittingPin}
              className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-xs shadow-md shadow-indigo-600/30 transition cursor-pointer flex items-center justify-center gap-2"
            >
              {isSubmittingPin && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{t("cls_pin_connect", "Derse Bağlan ➔")}</span>
            </button>
          </form>
        ) : (
          /* Sekme 2: Dahili Kamera QR Tarayıcı */
          <div className="space-y-3 pt-1">
            <div className="relative w-full aspect-square max-h-72 rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 flex items-center justify-center">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover ${cameraError ? "hidden" : "block"}`}
              />
              <canvas ref={canvasRef} className="hidden" />

              {/* Tarama Çerçevesi Overlay */}
              {!cameraError && !cameraLoading && !scanSuccessMsg && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="w-48 h-48 rounded-2xl border-2 border-emerald-400/90 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)] relative">
                    <span className="absolute -top-1 -left-1 w-5 h-5 border-t-4 border-l-4 border-emerald-400 rounded-tl-lg" />
                    <span className="absolute -top-1 -right-1 w-5 h-5 border-t-4 border-r-4 border-emerald-400 rounded-tr-lg" />
                    <span className="absolute -bottom-1 -left-1 w-5 h-5 border-b-4 border-l-4 border-emerald-400 rounded-bl-lg" />
                    <span className="absolute -bottom-1 -right-1 w-5 h-5 border-b-4 border-r-4 border-emerald-400 rounded-br-lg" />
                  </div>
                </div>
              )}

              {/* Kamera Başlatılıyor */}
              {cameraLoading && !cameraError && (
                <div className="absolute inset-0 bg-slate-950/90 flex flex-col items-center justify-center gap-2 text-slate-300 text-xs font-semibold p-4">
                  <Loader2 className="w-6 h-6 text-emerald-400 animate-spin" />
                  <span>{t("cls_qr_cam_opening", "Kamera açılıyor...")}</span>
                </div>
              )}

              {/* Başarılı Tarama Bildirimi */}
              {scanSuccessMsg && (
                <div className="absolute inset-0 bg-slate-950/90 flex flex-col items-center justify-center gap-2 text-emerald-300 text-xs font-bold p-4">
                  <CheckCircle2 className="w-8 h-8 text-emerald-400" />
                  <span>{scanSuccessMsg}</span>
                </div>
              )}

              {/* Kamera İzin / Donanım Hatası */}
              {cameraError && (
                <div className="p-5 flex flex-col items-center justify-center gap-3 text-center">
                  <div className="w-10 h-10 rounded-full bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400">
                    <AlertCircle className="w-5 h-5" />
                  </div>
                  <p className="text-xs text-rose-200 leading-relaxed">{cameraError}</p>
                  <button
                    type="button"
                    onClick={() => setRetryCounter((c) => c + 1)}
                    className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{t("retry", "Tekrar Dene")}</span>
                  </button>
                </div>
              )}
            </div>

            {!cameraError && !scanSuccessMsg && (
              <p className="text-[11px] text-slate-400">
                {t("cls_qr_align_hint", "Karekodu yeşil çerçevenin içine hizalayın; algılandığı anda derse otomatik bağlanacaksınız.")}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
