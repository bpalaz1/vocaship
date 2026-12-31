"use client";

import React, { useEffect, useState } from "react";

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

const DEFAULT_LASER_RED = "#ef4444";

/**
 * Şeffaf Akıllı Tahta Lazer İşaretçi Katmanı:
 * - Kesinlikle arka plan, overlay, karartma, blur veya data-theme-preserve="dark" içermez.
 * - Yalnızca pointer-events-none tekil parlak bir nokta çizer.
 */
export default function LaserPointerOverlay({
  trail,
  headFadeMs = 1200,
  defaultColor = DEFAULT_LASER_RED,
}: LaserPointerOverlayProps) {
  const [visible, setVisible] = useState(false);

  const head = trail.length > 0 ? trail[trail.length - 1] : null;
  const headTs = head?.ts ?? 0;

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

  if (!head || !visible) return null;

  const dotColor = head.color || defaultColor;

  return (
    <div
      className="pointer-events-none select-none absolute z-40 -translate-x-1/2 -translate-y-1/2"
      style={{
        left: `${head.nx * 100}%`,
        top: `${head.ny * 100}%`,
        background: "transparent",
      }}
    >
      <div
        className="h-3.5 w-3.5 rounded-full bg-red-500 shadow-[0_0_12px_4px_rgba(239,68,68,0.85)] ring-2 ring-white/80"
        style={{ backgroundColor: dotColor }}
      />
    </div>
  );
}
