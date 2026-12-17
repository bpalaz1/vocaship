"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import { createPortal } from "react-dom";

export interface SmartMagnifierLensProps {
  active: boolean;
  stageRef: React.RefObject<HTMLDivElement | null>;
  drawingCanvasRef?: React.RefObject<HTMLCanvasElement | null>;
  onClose?: () => void;
  lensSize?: number;
  zoomFactor?: number;
}

interface ImageSlice {
  src: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

interface MagnifierSnapshot {
  clientX: number;
  clientY: number;
  stageLeft: number;
  stageTop: number;
  stageWidth: number;
  stageHeight: number;
  bgColor: string;
  images: ImageSlice[];
  hasMedia: boolean;
}

/**
 * Akıllı 2x Büyüteç Merceği (Zoom & Scroll & CORS Bağımsız):
 * - PDF / Görsel öğelerini doğrudan 2x ölçekli canlı ayna olarak kırpar (toDataURL / CORS riski sıfır).
 * - Çizim <canvas> ve canlı <video> katmanlarını aynı viewport koordinatlarında 2x kompozitler.
 * - Tamamen pointer-events-none olduğu için altındaki etkileşimleri veya kendi takibini asla bloke etmez.
 * - Tahta %100, %150, %200 veya %250 zoomdayken ve her scrollLeft/scrollTop konumunda imlecin tam altını büyütür.
 */
export default function SmartMagnifierLens({
  active,
  stageRef,
  drawingCanvasRef,
  onClose,
  lensSize = 172,
  zoomFactor = 2,
}: SmartMagnifierLensProps) {
  const [snap, setSnap] = useState<MagnifierSnapshot | null>(null);
  const lensCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastPointerRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const htmlCloneHostRef = useRef<HTMLDivElement | null>(null);
  const lastCloneHtmlRef = useRef<string>("");

  const halfLens = lensSize / 2;

  const computeSnapshot = useCallback(
    (clientX: number, clientY: number) => {
      const stage = stageRef.current;
      if (!stage) {
        setSnap(null);
        return;
      }

      const stageRect = stage.getBoundingClientRect();
      if (stageRect.width <= 0 || stageRect.height <= 0) {
        setSnap(null);
        return;
      }

      // Görünür kaydırılabilir viewport sınırlarıyla kesiştir (scroll container dışına çıkınca gizle)
      let visLeft = stageRect.left;
      let visTop = stageRect.top;
      let visRight = stageRect.right;
      let visBottom = stageRect.bottom;

      const scrollParent = stage.closest(".overflow-auto, .overflow-y-auto, .overflow-x-auto");
      if (scrollParent && scrollParent !== stage) {
        const pr = scrollParent.getBoundingClientRect();
        visLeft = Math.max(visLeft, pr.left);
        visTop = Math.max(visTop, pr.top);
        visRight = Math.min(visRight, pr.right);
        visBottom = Math.min(visBottom, pr.bottom);
      }

      if (
        clientX < visLeft ||
        clientX > visRight ||
        clientY < visTop ||
        clientY > visBottom
      ) {
        setSnap(null);
        return;
      }

      const sampleRadius = lensSize / (2 * zoomFactor) + 8;
      const images: ImageSlice[] = [];
      let hasMedia = false;

      const imgNodes = stage.querySelectorAll("img");
      imgNodes.forEach((node) => {
        const img = node as HTMLImageElement;
        if (!img.src) return;
        const r = img.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return;
        hasMedia = true;
        if (
          r.right < clientX - sampleRadius ||
          r.left > clientX + sampleRadius ||
          r.bottom < clientY - sampleRadius ||
          r.top > clientY + sampleRadius
        ) {
          return;
        }
        images.push({
          src: img.currentSrc || img.src,
          left: r.left,
          top: r.top,
          width: r.width,
          height: r.height,
        });
      });

      if (!hasMedia && stage.querySelector("video")) {
        hasMedia = true;
      }

      let bgColor = "#ffffff";
      try {
        const computedBg = window.getComputedStyle(stage).backgroundColor;
        if (computedBg && computedBg !== "rgba(0, 0, 0, 0)" && computedBg !== "transparent") {
          bgColor = computedBg;
        }
      } catch {}

      setSnap({
        clientX,
        clientY,
        stageLeft: stageRect.left,
        stageTop: stageRect.top,
        stageWidth: stageRect.width,
        stageHeight: stageRect.height,
        bgColor,
        images,
        hasMedia,
      });
    },
    [stageRef, lensSize, zoomFactor]
  );

  // Global pointer, scroll ve Escape dinleyicileri
  useEffect(() => {
    if (!active) {
      setSnap(null);
      lastPointerRef.current = null;
      return;
    }

    const onPointerMove = (e: PointerEvent) => {
      lastPointerRef.current = { clientX: e.clientX, clientY: e.clientY };
      computeSnapshot(e.clientX, e.clientY);
    };

    const onPointerOutWindow = (e: MouseEvent) => {
      if (!e.relatedTarget) {
        lastPointerRef.current = null;
        setSnap(null);
      }
    };

    const onScrollOrResize = () => {
      if (lastPointerRef.current) {
        computeSnapshot(lastPointerRef.current.clientX, lastPointerRef.current.clientY);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSnap(null);
        onClose?.();
      }
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("mouseout", onPointerOutWindow);
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("mouseout", onPointerOutWindow);
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [active, computeSnapshot, onClose]);

  // Çizim <canvas> & canlı <video> katmanlarını mercek canvas'ına 2x kompozitle (CORS güvenli)
  useEffect(() => {
    if (!active || !snap) return;
    const lensCanvas = lensCanvasRef.current;
    const stage = stageRef.current;
    if (!lensCanvas || !stage) return;

    const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    const targetPx = Math.round(lensSize * dpr);
    if (lensCanvas.width !== targetPx || lensCanvas.height !== targetPx) {
      lensCanvas.width = targetPx;
      lensCanvas.height = targetPx;
    }

    const ctx = lensCanvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, targetPx, targetPx);

    const viewHalf = lensSize / (2 * zoomFactor);

    // 1. Varsa canlı <video> (ekran paylaşımı) öğesini 2x örnekle
    const videoNodes = stage.querySelectorAll("video");
    videoNodes.forEach((vid) => {
      if (vid.videoWidth <= 0 || vid.videoHeight <= 0) return;
      const r = vid.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      const srcX = ((snap.clientX - viewHalf - r.left) / r.width) * vid.videoWidth;
      const srcY = ((snap.clientY - viewHalf - r.top) / r.height) * vid.videoHeight;
      const srcW = ((viewHalf * 2) / r.width) * vid.videoWidth;
      const srcH = ((viewHalf * 2) / r.height) * vid.videoHeight;
      try {
        ctx.drawImage(vid, srcX, srcY, srcW, srcH, 0, 0, targetPx, targetPx);
      } catch {}
    });

    // 2. Çizim <canvas> (kalem, fosforlu, şekil, metin) katmanını 2x örnekle
    const drawCanvas =
      drawingCanvasRef?.current ||
      (stage.querySelector("canvas") as HTMLCanvasElement | null);

    if (drawCanvas && drawCanvas.width > 0 && drawCanvas.height > 0) {
      const dr = drawCanvas.getBoundingClientRect();
      if (dr.width > 0 && dr.height > 0) {
        const srcX = ((snap.clientX - viewHalf - dr.left) / dr.width) * drawCanvas.width;
        const srcY = ((snap.clientY - viewHalf - dr.top) / dr.height) * drawCanvas.height;
        const srcW = ((viewHalf * 2) / dr.width) * drawCanvas.width;
        const srcH = ((viewHalf * 2) / dr.height) * drawCanvas.height;
        try {
          ctx.drawImage(drawCanvas, srcX, srcY, srcW, srcH, 0, 0, targetPx, targetPx);
        } catch {}
      }
    }
  }, [active, snap, stageRef, drawingCanvasRef, lensSize, zoomFactor]);

  // HTML / Metin tabanlı tahta (Word, Excel, PPT, Ortak Metin) için canlı 2x DOM aynası
  useEffect(() => {
    if (!active || !snap || snap.hasMedia) return;
    const stage = stageRef.current;
    const host = htmlCloneHostRef.current;
    if (!stage || !host) return;

    try {
      const rawHtml = stage.innerHTML;
      if (rawHtml !== lastCloneHtmlRef.current) {
        lastCloneHtmlRef.current = rawHtml;
        host.innerHTML = rawHtml;
        // Çizim/lazer canvas ve büyüteç merceğini klondan çıkar (canlı katmanlar üstte çiziliyor)
        host.querySelectorAll("canvas, [data-magnifier-lens='1']").forEach((c) => c.remove());
      }
    } catch {}
  }, [active, snap, stageRef]);

  if (!active || !snap || typeof document === "undefined") return null;

  const baseW = stageRef.current?.offsetWidth || snap.stageWidth;
  const baseH = stageRef.current?.offsetHeight || snap.stageHeight;
  const domScaleX = baseW > 0 ? snap.stageWidth / baseW : 1;

  return createPortal(
    <div
      data-magnifier-lens="1"
      data-theme-preserve="dark"
      style={{
        left: `${snap.clientX}px`,
        top: `${snap.clientY}px`,
        width: `${lensSize}px`,
        height: `${lensSize}px`,
        transform: "translate(-50%, -50%)",
        backgroundColor: snap.bgColor,
      }}
      className="pointer-events-none select-none fixed z-[70] rounded-full overflow-hidden border-2 border-indigo-400 shadow-2xl ring-2 ring-white/80"
    >
      {/* Katman 1A: PDF / Görsel için doğrudan 2x ölçekli canlı <img> aynası (CORS sıfır) */}
      {snap.images.map((img, idx) => (
        <img
          key={`${img.src.slice(0, 48)}-${idx}`}
          src={img.src}
          alt=""
          draggable={false}
          style={{
            position: "absolute",
            left: `${(img.left - snap.clientX) * zoomFactor + halfLens}px`,
            top: `${(img.top - snap.clientY) * zoomFactor + halfLens}px`,
            width: `${img.width * zoomFactor}px`,
            height: `${img.height * zoomFactor}px`,
            maxWidth: "none",
            maxHeight: "none",
          }}
          className="pointer-events-none select-none block"
        />
      ))}

      {/* Katman 1B: Metin / Word / Excel / PPT / Şablon zemini için 2x DOM aynası */}
      {!snap.hasMedia && (
        <div
          ref={htmlCloneHostRef}
          style={{
            position: "absolute",
            left: `${(snap.stageLeft - snap.clientX) * zoomFactor + halfLens}px`,
            top: `${(snap.stageTop - snap.clientY) * zoomFactor + halfLens}px`,
            width: `${baseW}px`,
            height: `${baseH}px`,
            transform: `scale(${domScaleX * zoomFactor})`,
            transformOrigin: "top left",
          }}
          className="pointer-events-none select-none overflow-hidden"
        />
      )}

      {/* Katman 2: Çizim <canvas> & Canlı <video> 2x kompozit katmanı */}
      <canvas
        ref={lensCanvasRef}
        className="pointer-events-none absolute inset-0 w-full h-full block"
      />

      {/* İnce Merkez Nişangahı & 2x Rozeti */}
      <span className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 rounded-full border border-indigo-400/70" />
      <span className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-slate-950/80 border border-indigo-400/40 text-white font-mono text-[9px] font-black tracking-wide shadow">
        {zoomFactor}x
      </span>
    </div>,
    document.body
  );
}
