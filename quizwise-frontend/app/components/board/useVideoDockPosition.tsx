"use client";

import React, { useCallback, useEffect, useState } from "react";
import { PanelBottom, PanelLeft, PanelRight, PanelTop } from "lucide-react";
import { useLanguage } from "../../context/LanguageContext";

export type VideoDockPosition = "right" | "left" | "top" | "bottom";

const VIDEO_DOCK_STORAGE_KEY = "vocaship_video_dock_pos";

function isValidDockPosition(val: string | null): val is VideoDockPosition {
  return val === "right" || val === "left" || val === "top" || val === "bottom";
}

export function useVideoDockPosition(defaultPos: VideoDockPosition = "right") {
  const [dockPosition, setDockPositionState] = useState<VideoDockPosition>(defaultPos);
  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = window.localStorage.getItem(VIDEO_DOCK_STORAGE_KEY);
      if (isValidDockPosition(saved)) {
        setDockPositionState(saved);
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

  // Küçük/dikey ekranlarda (< 1024px) Sol/Sağ PDF alanını daraltacağından otomatik Üst/Alt yatay şeride düşür
  const effectiveDockPosition: VideoDockPosition =
    isCompactViewport && (dockPosition === "left" || dockPosition === "right")
      ? "top"
      : dockPosition;

  const isHorizontal = effectiveDockPosition === "top" || effectiveDockPosition === "bottom";

  return {
    dockPosition,
    effectiveDockPosition,
    setDockPosition,
    isHorizontal,
    isCompactViewport,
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
