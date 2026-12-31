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

const DEFAULT_LASER_RED = "#EF4444";

function hexWithAlpha(hex: string, alphaHex = "80"): string {
  const clean = (hex || DEFAULT_LASER_RED).trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) {
    return `${clean}${alphaHex}`;
  }
  if (/^#[0-9a-fA-F]{3}$/.test(clean)) {
    const r = clean[1];
    const g = clean[2];
    const b = clean[3];
    return `#${r}${r}${g}${g}${b}${b}${alphaHex}`;
  }
  return `rgba(239, 68, 68, 0.5)`;
}

/**
 * Şeffaf Akıllı Tahta Lazer İşaretçi Katmanı:
 * - Kesinlikle arka plan, overlay, karartma, blur, radial-gradient veya data-theme-preserve="dark" içermez.
 * - Ufak keskin daire (3.5px beyaz çekirdek + 8px neon renkli nokta).
 * - Hareket ettikçe 2.5px -> 0px incelerek 320ms içinde sönümlenen şeffaf kuyruklu ışın izi (canvas).
 * - requestAnimationFrame yalnızca izde aktif nokta varken çalışır.
 */
export default function LaserPointerOverlay({
  trail,
  trailDurationMs = 320,
  headFadeMs = 1200,
  defaultColor = DEFAULT_LASER_RED,
}: LaserPointerOverlayProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const laserTrailRef = useRef<LaserTrailPoint[]>([]);
  const rafIdRef = useRef<number | null>(null);
  const [visible, setVisible] = useState(false);

  const head = trail.length > 0 ? trail[trail.length - 1] : null;
  const headTs = head?.ts ?? 0;

  // Keep latest trail points within window in ref
  useEffect(() => {
    const now = Date.now();
    laserTrailRef.current = trail.filter((p) => now - p.ts <= trailDurationMs + 80);
  }, [trail, trailDurationMs]);

  // Head dot visibility auto-hide after headFadeMs
  useEffect(() => {
    if (!headTs) {
      setVisible(false);
      return;
    }
    const elapsed = Date.now() - headTs;
    const remaining = Math.max(0, headFadeMs - elapsed);
    if (remaining <= 0) {
      setVisible(false);
      return;
    }
    setVisible(true);
    const timer = window.setTimeout(() => {
      setVisible(false);
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [headTs, headFadeMs]);

  // Sync DPR-aware transparent canvas size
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
  }, [visible]);

  // Run rAF ONLY while there are active trail points
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const clearCanvas = () => {
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    };

    if (trail.length < 2) {
      clearCanvas();
      return;
    }

    let running = true;

    const drawFrame = () => {
      if (!running) return;
      const now = Date.now();
      const pts = laserTrailRef.current.filter((p) => now - p.ts < trailDurationMs);
      laserTrailRef.current = pts;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      const w = canvas.width;
      const h = canvas.height;

      ctx.clearRect(0, 0, w, h);

      if (pts.length >= 2) {
        for (let i = 1; i < pts.length; i++) {
          const prev = pts[i - 1];
          const curr = pts[i];
          // Avoid connecting across separate pointer drags / pauses
          if (curr.ts - prev.ts > 220) continue;

          const age = now - curr.ts;
          if (age < 0 || age >= trailDurationMs) continue;

          const life = Math.max(0, 1 - age / trailDurationMs); // 1 -> 0
          const segColor = curr.color || defaultColor;

          ctx.save();
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.strokeStyle = segColor;
          ctx.globalAlpha = life;
          ctx.lineWidth = Math.max(0.25, 2.5 * life * dpr);
          ctx.beginPath();
          ctx.moveTo(prev.nx * w, prev.ny * h);
          ctx.lineTo(curr.nx * w, curr.ny * h);
          ctx.stroke();
          ctx.restore();
        }
      }

      if (pts.length >= 2) {
        rafIdRef.current = window.requestAnimationFrame(drawFrame);
      } else {
        ctx.clearRect(0, 0, w, h);
        rafIdRef.current = null;
      }
    };

    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    rafIdRef.current = window.requestAnimationFrame(drawFrame);

    return () => {
      running = false;
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [trail, trailDurationMs, defaultColor]);

  if (!head || !visible) return null;

  const dotColor = head.color || defaultColor;

  return (
    <div
      ref={containerRef}
      className="pointer-events-none select-none absolute inset-0 w-full h-full overflow-hidden z-40"
      style={{ background: "transparent" }}
    >
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute inset-0 w-full h-full"
        style={{ background: "transparent" }}
      />
      <div
        className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full flex items-center justify-center"
        style={{
          left: `${head.nx * 100}%`,
          top: `${head.ny * 100}%`,
          width: "8px",
          height: "8px",
          backgroundColor: dotColor,
          boxShadow: `0 0 4px ${dotColor}, 0 0 8px ${hexWithAlpha(dotColor, "80")}`,
        }}
      >
        <div
          className="rounded-full pointer-events-none"
          style={{
            width: "3.5px",
            height: "3.5px",
            backgroundColor: "#FFFFFF",
          }}
        />
      </div>
    </div>
  );
}
