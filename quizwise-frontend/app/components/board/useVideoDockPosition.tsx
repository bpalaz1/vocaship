"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { PanelBottom, PanelLeft, PanelRight, PanelTop } from "lucide-react";
import { useLanguage } from "../../context/LanguageContext";

export type VideoDockPosition = "right" | "left" | "top" | "bottom";

const VIDEO_DOCK_STORAGE_KEY = "vocaship_video_dock_pos";
const VIDEO_WIDTH_STORAGE_KEY = "vocaship_video_panel_width";
const VIDEO_HEIGHT_STORAGE_KEY = "vocaship_video_panel_height";

export const DEFAULT_VIDEO_PANEL_WIDTH = 280;
export const MIN_VIDEO_PANEL_WIDTH = 200;
export const MAX_VIDEO_PANEL_WIDTH = 480;

export const DEFAULT_VIDEO_PANEL_HEIGHT = 128;
export const MIN_VIDEO_PANEL_HEIGHT = 96;
export const MAX_VIDEO_PANEL_HEIGHT = 260;

function clampPanelWidth(val: number): number {
  return Math.min(MAX_VIDEO_PANEL_WIDTH, Math.max(MIN_VIDEO_PANEL_WIDTH, Math.round(val)));
}

function clampPanelHeight(val: number): number {
  return Math.min(MAX_VIDEO_PANEL_HEIGHT, Math.max(MIN_VIDEO_PANEL_HEIGHT, Math.round(val)));
}

function isValidDockPosition(val: string | null): val is VideoDockPosition {
  return val === "right" || val === "left" || val === "top" || val === "bottom";
}

export function useVideoDockPosition(defaultPos: VideoDockPosition = "right") {
  const [dockPosition, setDockPositionState] = useState<VideoDockPosition>(defaultPos);
  const [videoPanelWidth, setVideoPanelWidthState] = useState<number>(DEFAULT_VIDEO_PANEL_WIDTH);
  const [videoPanelHeight, setVideoPanelHeightState] = useState<number>(DEFAULT_VIDEO_PANEL_HEIGHT);
  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = window.localStorage.getItem(VIDEO_DOCK_STORAGE_KEY);
      if (isValidDockPosition(saved)) {
        setDockPositionState(saved);
      }
      const savedW = Number(window.localStorage.getItem(VIDEO_WIDTH_STORAGE_KEY));
      if (Number.isFinite(savedW) && savedW >= MIN_VIDEO_PANEL_WIDTH && savedW <= MAX_VIDEO_PANEL_WIDTH) {
        setVideoPanelWidthState(clampPanelWidth(savedW));
      }
      const savedH = Number(window.localStorage.getItem(VIDEO_HEIGHT_STORAGE_KEY));
      if (Number.isFinite(savedH) && savedH >= MIN_VIDEO_PANEL_HEIGHT && savedH <= MAX_VIDEO_PANEL_HEIGHT) {
        setVideoPanelHeightState(clampPanelHeight(savedH));
      }
    } catch {}

    const checkViewport = () => {
      setIsCompactViewport(window.innerWidth < 1024);
    };
    checkViewport();
    window.addEventListener("resize", checkViewport);
    return () => window.removeEventListener("resize", checkViewport);
  }, []);

  const setDockPosition = useCallback((next: VideoDockPosition) => {
    setDockPositionState(next);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(VIDEO_DOCK_STORAGE_KEY, next);
      } catch {}
    }
  }, []);

  const setVideoPanelWidth = useCallback((nextWidth: number) => {
    const clamped = clampPanelWidth(nextWidth);
    setVideoPanelWidthState(clamped);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(VIDEO_WIDTH_STORAGE_KEY, String(clamped));
      } catch {}
    }
  }, []);

  const setVideoPanelHeight = useCallback((nextHeight: number) => {
    const clamped = clampPanelHeight(nextHeight);
    setVideoPanelHeightState(clamped);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(VIDEO_HEIGHT_STORAGE_KEY, String(clamped));
      } catch {}
    }
  }, []);

  // Küçük/dikey ekranlarda (< 1024px) Sol/Sağ PDF alanını daraltacağından otomatik Üst/Alt yatay şeride düşür
  const effectiveDockPosition: VideoDockPosition =
    isCompactViewport && (dockPosition === "left" || dockPosition === "right")
      ? "top"
      : dockPosition;

  const isHorizontal = effectiveDockPosition === "top" || effectiveDockPosition === "bottom";

  const resetVideoPanelSize = useCallback(() => {
    if (isHorizontal) {
      setVideoPanelHeight(DEFAULT_VIDEO_PANEL_HEIGHT);
    } else {
      setVideoPanelWidth(DEFAULT_VIDEO_PANEL_WIDTH);
    }
  }, [isHorizontal, setVideoPanelHeight, setVideoPanelWidth]);

  return {
    dockPosition,
    effectiveDockPosition,
    setDockPosition,
    isHorizontal,
    isCompactViewport,
    videoPanelWidth,
    videoPanelHeight,
    setVideoPanelWidth,
    setVideoPanelHeight,
    resetVideoPanelSize,
  };
}

export function getDockContainerFlexClass(pos: VideoDockPosition): string {
  switch (pos) {
    case "left":
      return "flex flex-row-reverse";
    case "top":
      return "flex flex-col-reverse";
    case "bottom":
      return "flex flex-col";
    case "right":
    default:
      return "flex flex-row";
  }
}

export interface VideoDockSwitcherProps {
  position: VideoDockPosition;
  onChange: (pos: VideoDockPosition) => void;
  isDark?: boolean;
  compact?: boolean;
}

export function VideoDockSwitcher({
  position,
  onChange,
  isDark = true,
  compact = false,
}: VideoDockSwitcherProps) {
  const { t } = useLanguage();

  const items: Array<{
    pos: VideoDockPosition;
    icon: React.ComponentType<{ className?: string }>;
    label: string;
    desktopOnly?: boolean;
  }> = [
    { pos: "left", icon: PanelLeft, label: t("dock_pos_left", "Sol"), desktopOnly: true },
    { pos: "right", icon: PanelRight, label: t("dock_pos_right", "Sağ"), desktopOnly: true },
    { pos: "top", icon: PanelTop, label: t("dock_pos_top", "Üst") },
    { pos: "bottom", icon: PanelBottom, label: t("dock_pos_bottom", "Alt") },
  ];

  return (
    <div
      className={`inline-flex items-center gap-0.5 p-0.5 rounded-lg border shrink-0 ${
        isDark
          ? "bg-slate-950/90 border-slate-800"
          : "bg-slate-200/80 border-slate-300"
      }`}
      role="group"
      aria-label={t("dock_pos_group", "Kamera Konumu")}
    >
      {items.map(({ pos, icon: Icon, label, desktopOnly }) => {
        const active = position === pos;
        return (
          <button
            key={pos}
            type="button"
            onClick={() => onChange(pos)}
            title={label}
            aria-label={label}
            aria-pressed={active}
            className={`${desktopOnly ? "hidden lg:inline-flex" : "inline-flex"} items-center justify-center rounded-md transition cursor-pointer ${
              compact ? "p-1" : "p-1.5"
            } ${
              active
                ? "bg-indigo-600 text-white shadow-sm"
                : isDark
                ? "text-slate-400 hover:text-white hover:bg-slate-800"
                : "text-slate-600 hover:text-slate-950 hover:bg-white"
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
          </button>
        );
      })}
    </div>
  );
}

export interface VideoDockSplitterProps {
  dockPosition: VideoDockPosition;
  videoPanelWidth: number;
  videoPanelHeight: number;
  onResizeWidth: (nextWidth: number) => void;
  onResizeHeight: (nextHeight: number) => void;
  onResetSize: () => void;
  /** True olduğunda yatay modda da < lg ekranlarda gizler (ör. /classroom/board masaüstü aside'ı için) */
  hideBelowLg?: boolean;
  className?: string;
}

export function VideoDockSplitter({
  dockPosition,
  videoPanelWidth,
  videoPanelHeight,
  onResizeWidth,
  onResizeHeight,
  onResetSize,
  hideBelowLg = false,
  className = "",
}: VideoDockSplitterProps) {
  const { t } = useLanguage();
  const isHorizontal = dockPosition === "top" || dockPosition === "bottom";
  const [dragging, setDragging] = useState(false);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();
    e.stopPropagation();

    const target = e.currentTarget;
    const pointerId = e.pointerId;
    const startX = e.clientX;
    const startY = e.clientY;
    const startWidth = videoPanelWidth;
    const startHeight = videoPanelHeight;

    try {
      target.setPointerCapture(pointerId);
    } catch {}

    setDragging(true);
    if (typeof document !== "undefined") {
      document.body.classList.add("select-none");
      document.body.style.cursor = isHorizontal ? "row-resize" : "col-resize";
    }

    const handleMove = (ev: PointerEvent) => {
      if (dockPosition === "right") {
        onResizeWidth(startWidth - (ev.clientX - startX));
      } else if (dockPosition === "left") {
        onResizeWidth(startWidth + (ev.clientX - startX));
      } else if (dockPosition === "bottom") {
        onResizeHeight(startHeight - (ev.clientY - startY));
      } else {
        onResizeHeight(startHeight + (ev.clientY - startY));
      }
    };

    const finish = () => {
      setDragging(false);
      try {
        if (target.hasPointerCapture(pointerId)) {
          target.releasePointerCapture(pointerId);
        }
      } catch {}
      if (typeof document !== "undefined") {
        document.body.classList.remove("select-none");
        document.body.style.cursor = "";
      }
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      cleanupRef.current = null;
    };

    cleanupRef.current = finish;
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  };

  const tip = t(
    "dock_splitter_tip",
    "Boyutlandırmak için sürükleyin • Sıfırlamak için çift tıklayın"
  );

  if (isHorizontal) {
    return (
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label={tip}
        title={tip}
        onPointerDown={handlePointerDown}
        onDoubleClick={(e) => {
          e.preventDefault();
          onResetSize();
        }}
        className={`${
          hideBelowLg ? "hidden lg:flex" : "flex"
        } h-1.5 w-full cursor-row-resize items-center justify-center rounded-full transition-colors shrink-0 touch-none select-none z-20 group ${
          dragging ? "bg-indigo-500" : "hover:bg-indigo-500/70 active:bg-indigo-500"
        } ${className}`}
      >
        <span
          className={`h-0.5 w-12 rounded-full pointer-events-none transition-colors ${
            dragging ? "bg-white" : "bg-slate-600/70 group-hover:bg-white/90"
          }`}
        />
      </div>
    );
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={tip}
      title={tip}
      onPointerDown={handlePointerDown}
      onDoubleClick={(e) => {
        e.preventDefault();
        onResetSize();
      }}
      className={`hidden lg:flex w-1.5 cursor-col-resize items-center justify-center rounded-full transition-colors shrink-0 touch-none select-none z-20 group ${
        dragging ? "bg-indigo-500" : "hover:bg-indigo-500/70 active:bg-indigo-500"
      } ${className}`}
    >
      <span
        className={`w-0.5 h-10 rounded-full pointer-events-none transition-colors ${
          dragging ? "bg-white" : "bg-slate-600/70 group-hover:bg-white/90"
        }`}
      />
    </div>
  );
}
