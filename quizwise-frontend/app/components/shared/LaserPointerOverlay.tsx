"use client";

import React, { useEffect, useRef, useState } from "react";

export interface LaserTrailPoint {
  nx: number;
  ny: number;
  ts: number;
  color?: string;
}

export interface LaserPingItem {
  id: string;
  nx: number;
  ny: number;
  ts: number;
  color?: string;
}

export interface LaserPointerOverlayProps {
  trail: LaserTrailPoint[];
  pings?: LaserPingItem[];
  trailDurationMs?: number;
  headFadeMs?: number;
  pingDurationMs?: number;
  defaultColor?: string;
}

const DEFAULT_LASER_RED = "#ff1744";

function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || DEFAULT_LASER_RED).trim().replace("#", "");
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }
  return `rgba(255, 23, 68, ${alpha})`;
}

/**
 * Gerçekçi Akıllı Tahta Lazer İşaretçi Katmanı:
 * - 3 katmanlı parlayan nokta (beyaz çekirdek + yoğun neon glow + nefes alan dış hale)
 * - requestAnimationFrame ile 350ms'de yumuşakça sönümlenen kuyruklu hareket izi (comet trail)
 * - Tıklama anında 500ms genişleyen parlak ping halkası (ripple)
 * - Tamamen pointer-events-none (altındaki PDF/çizim etkileşimlerini asla engellemez)
 */
export default function LaserPointerOverlay({
  trail,
  pings = [],
  trailDurationMs = 350,
  headFadeMs = 1200,
  pingDurationMs = 500,
  defaultColor = DEFAULT_LASER_RED,
}: LaserPointerOverlayProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const trailRef = useRef<LaserTrailPoint[]>(trail);
  const rafIdRef = useRef<number | null>(null);

  const [headAlpha, setHeadAlpha] = useState<number>(0);

  useEffect(() => {
    trailRef.current = trail;
  }, [trail]);

  // Canvas boyutunu kapsayıcıya DPR-duyarlı senkronize et
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const syncSize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      const targetW = Math.max(1, Math.round(rect.width * dpr));
      const targetH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    };

    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(container);
    return () => ro.disconnect();
  }, []);

  // requestAnimationFrame ile 350ms sönümlenen kuyruklu iz + yumuşak kafa görünürlüğü
  useEffect(() => {
    if (trail.length === 0) {
      setHeadAlpha(0);
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }

    let running = true;

    const drawFrame = () => {
      if (!running) return;
      const now = Date.now();
      const pts = trailRef.current;
      const canvas = canvasRef.current;

      if (canvas) {
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
          const w = canvas.width;
          const h = canvas.height;

          // Son 15 noktayı 350ms kuyruk sönümlemesiyle (kalınlık 6px -> 0px, opaklık 1 -> 0) çiz
          const recent = pts.slice(-15);
          for (let i = 1; i < recent.length; i++) {
            const prev = recent[i - 1];
            const curr = recent[i];
            // Yeni dokunuş sıçramasında çizgi birleştirme
            if (curr.ts - prev.ts > 260) continue;

            const ageMs = now - curr.ts;
            if (ageMs >= trailDurationMs || ageMs < 0) continue;

            const life = Math.max(0, 1 - ageMs / trailDurationMs); // 1 -> 0
            const smoothLife = life * life; // yumuşak kuyruk sönümlemesi
            const segColor = curr.color || defaultColor;

            const x1 = prev.nx * w;
            const y1 = prev.ny * h;
            const x2 = curr.nx * w;
            const y2 = curr.ny * h;

            // Dış neon iz katmanı (6px -> 0px)
            ctx.save();
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            ctx.strokeStyle = segColor;
            ctx.globalAlpha = Math.min(0.95, smoothLife);
            ctx.lineWidth = Math.max(0.5, 6 * life * dpr);
            ctx.shadowBlur = 22 * dpr;
            ctx.shadowColor = segColor;
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();

            // İç parlak beyaz çekirdek izi
            ctx.shadowBlur = 6 * dpr;
            ctx.shadowColor = "#ffffff";
            ctx.strokeStyle = "#ffffff";
            ctx.globalAlpha = Math.min(0.85, smoothLife * 0.85);
            ctx.lineWidth = Math.max(0.35, 2.2 * life * dpr);
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      const latest = pts[pts.length - 1];
      if (!latest) {
        setHeadAlpha(0);
        return;
      }

      const headAge = now - latest.ts;
      // İlk 750ms tam parlaklık, ardından headFadeMs'ye kadar yumuşak sönümleme
      const holdMs = Math.min(750, headFadeMs * 0.65);
      let nextAlpha = 1;
      if (headAge > holdMs) {
        nextAlpha = Math.max(0, 1 - (headAge - holdMs) / Math.max(1, headFadeMs - holdMs));
      }
      setHeadAlpha(nextAlpha);

      const hasLiveTrail = pts.some((p) => now - p.ts < trailDurationMs);
      if (hasLiveTrail || nextAlpha > 0.01) {
        rafIdRef.current = window.requestAnimationFrame(drawFrame);
      } else {
        rafIdRef.current = null;
      }
    };

    rafIdRef.current = window.requestAnimationFrame(drawFrame);

    return () => {
      running = false;
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [trail, trailDurationMs, headFadeMs, defaultColor]);

  const now = Date.now();
  const head = trail.length > 0 ? trail[trail.length - 1] : null;
  const headColor = head?.color || defaultColor;
  const activePings = pings.filter((p) => now - p.ts <= pingDurationMs + 80);

  if (!head && activePings.length === 0) return null;

  return (
    <div
      ref={containerRef}
      data-theme-preserve="dark"
      className="pointer-events-none select-none absolute inset-0 w-full h-full overflow-hidden z-30"
    >
      {/* 1. Kaybolan Hareket İzi (350ms Comet Trail Canvas) */}
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute inset-0 w-full h-full"
      />

      {/* 2. Tıklama Dalgası (500ms Ping Ripple) */}
      {activePings.map((ping) => {
        const pingColor = ping.color || defaultColor;
        return (
          <React.Fragment key={ping.id}>
            <span
              className="pointer-events-none absolute rounded-full animate-laser-ping"
              style={{
                left: `${ping.nx * 100}%`,
                top: `${ping.ny * 100}%`,
                width: "26px",
                height: "26px",
                border: `2.5px solid ${pingColor}`,
                boxShadow: `0 0 12px ${pingColor}, 0 0 26px ${hexToRgba(pingColor, 0.75)}, inset 0 0 10px ${hexToRgba(pingColor, 0.45)}`,
              }}
            />
            <span
              className="pointer-events-none absolute rounded-full animate-laser-ping"
              style={{
                left: `${ping.nx * 100}%`,
                top: `${ping.ny * 100}%`,
                width: "16px",
                height: "16px",
                border: "1.5px solid rgba(255, 255, 255, 0.9)",
                boxShadow: `0 0 10px ${pingColor}`,
                animationDelay: "60ms",
              }}
            />
          </React.Fragment>
        );
      })}

      {/* 3. Gerçekçi 3 Katmanlı Parlayan Lazer Noktası */}
      {head && headAlpha > 0.01 && (
        <div
          className="pointer-events-none absolute"
          style={{
            left: `${head.nx * 100}%`,
            top: `${head.ny * 100}%`,
            opacity: headAlpha,
            transition: "opacity 90ms linear",
          }}
        >
          {/* Katman 3: Dış Yanıp Sönen / Nefes Alan Hale (36px) */}
          <span
            className="pointer-events-none absolute rounded-full animate-laser-halo"
            style={{
              width: "36px",
              height: "36px",
              background: `radial-gradient(circle, ${hexToRgba(headColor, 0.55)} 0%, ${hexToRgba(headColor, 0.22)} 48%, ${hexToRgba(headColor, 0)} 75%)`,
              boxShadow: `0 0 28px ${hexToRgba(headColor, 0.55)}`,
            }}
          />

          {/* Katman 2: Orta Neon Halka (18px yoğun glow) */}
          <span
            className="pointer-events-none absolute rounded-full -translate-x-1/2 -translate-y-1/2"
            style={{
              width: "18px",
              height: "18px",
              background: `radial-gradient(circle, #ffffff 0%, ${headColor} 52%, ${hexToRgba(headColor, 0.35)} 100%)`,
              boxShadow: `0 0 10px ${headColor}, 0 0 24px ${headColor}, 0 0 42px ${hexToRgba(headColor, 0.72)}`,
            }}
          />

          {/* Katman 1: İç Sıcak Beyaz Çekirdek (7px saf beyaz / açık pembe merkez) */}
          <span
            className="pointer-events-none absolute rounded-full animate-laser-core"
            style={{
              width: "7px",
              height: "7px",
              backgroundColor: "#ffffff",
              boxShadow: `0 0 6px #ffffff, 0 0 10px #ffcdd2, 0 0 14px ${headColor}`,
            }}
          />
        </div>
      )}
    </div>
  );
}
