"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { Timer, GripVertical, X, Play, Pause, RotateCcw } from "lucide-react";
import confetti from "canvas-confetti";
import { useLanguage } from "../../../context/LanguageContext";

const TIMER_POS_STORAGE_KEY = "vocaship_board_timer_pos";

interface TimerPos {
  x: number;
  y: number;
}

export interface BoardTimerProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function BoardTimer({ isOpen, onClose }: BoardTimerProps) {
  const { t } = useLanguage();
  const [secondsRemaining, setSecondsRemaining] = useState<number>(60);
  const [overtimeSeconds, setOvertimeSeconds] = useState<number>(0);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [selectedPreset, setSelectedPreset] = useState<number>(60);
  const [timerPos, setTimerPos] = useState<TimerPos | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const latestPosRef = useRef<TimerPos | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  latestPosRef.current = timerPos;

  const clampTimerPosition = useCallback((x: number, y: number): TimerPos => {
    if (typeof window === "undefined") return { x, y };
    const rect = containerRef.current?.getBoundingClientRect();
    const w = rect?.width || 340;
    const h = rect?.height || 52;
    const maxX = Math.max(0, window.innerWidth - w);
    const maxY = Math.max(0, window.innerHeight - h);
    return {
      x: Math.round(Math.max(0, Math.min(maxX, x))),
      y: Math.round(Math.max(0, Math.min(maxY, y))),
    };
  }, []);

  // Kayıtlı konumu yükle ve ekran boyutu değiştiğinde viewport sınırlarına sığdır
  useEffect(() => {
    if (!isOpen || typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem(TIMER_POS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (
          parsed &&
          typeof parsed.x === "number" &&
          Number.isFinite(parsed.x) &&
          typeof parsed.y === "number" &&
          Number.isFinite(parsed.y)
        ) {
          requestAnimationFrame(() => {
            setTimerPos(clampTimerPosition(parsed.x, parsed.y));
          });
        }
      }
    } catch {}
  }, [isOpen, clampTimerPosition]);

  useEffect(() => {
    if (!isOpen || typeof window === "undefined") return;
    const handleResize = () => {
      setTimerPos((prev) => (prev ? clampTimerPosition(prev.x, prev.y) : null));
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [isOpen, clampTimerPosition]);

  const handleDragPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
    };
    setIsDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handleDragPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const next = clampTimerPosition(drag.originX + dx, drag.originY + dy);
    latestPosRef.current = next;
    setTimerPos(next);
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    dragRef.current = null;
    setIsDragging(false);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}
    const pos = latestPosRef.current;
    if (pos) {
      try {
        localStorage.setItem(TIMER_POS_STORAGE_KEY, JSON.stringify(pos));
      } catch {}
    }
  };

  const stopBubble = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  useEffect(() => {
    if (isRunning) {
      intervalRef.current = setInterval(() => {
        setSecondsRemaining((prev) => {
          if (prev > 0) {
            if (prev === 1) {
              confetti({ particleCount: 25, spread: 60 });
            }
            return prev - 1;
          } else {
            // Süre doldu (00:00): Sayfa KAPANMAZ! Yukarı doğru ek süre sayılır.
            setOvertimeSeconds((over) => over + 1);
            return 0;
          }
        });
      }, 1000);
    } else if (intervalRef.current) {
      clearInterval(intervalRef.current);
    }

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [isRunning]);

  if (!isOpen) return null;

  const handleStartPreset = (secs: number) => {
    setIsRunning(false);
    setSelectedPreset(secs);
    setSecondsRemaining(secs);
    setOvertimeSeconds(0);
    setTimeout(() => setIsRunning(true), 50);
  };

  const handleAddOneMinute = () => {
    if (overtimeSeconds > 0) {
      // Ek süre modundaysa 60 saniye normale döndür
      const remainingAfterOffset = 60 - overtimeSeconds;
      if (remainingAfterOffset > 0) {
        setSecondsRemaining(remainingAfterOffset);
        setOvertimeSeconds(0);
      } else {
        setOvertimeSeconds((prev) => Math.max(0, prev - 60));
      }
    } else {
      setSecondsRemaining((prev) => prev + 60);
    }
  };

  const handleReset = () => {
    setIsRunning(false);
    setSecondsRemaining(selectedPreset);
    setOvertimeSeconds(0);
  };

  const isOvertime = secondsRemaining === 0 && overtimeSeconds > 0;

  const formatDisplayTime = () => {
    if (isOvertime) {
      const mins = Math.floor(overtimeSeconds / 60);
      const secs = overtimeSeconds % 60;
      return `+${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    }
    const mins = Math.floor(secondsRemaining / 60);
    const secs = secondsRemaining % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  return (
    <div
      ref={containerRef}
      onPointerDown={stopBubble}
      onMouseDown={stopBubble}
      onTouchStart={stopBubble}
      style={
        timerPos !== null
          ? { position: "fixed", left: timerPos.x, top: timerPos.y }
          : undefined
      }
      className={`${
        timerPos !== null
          ? "fixed z-40"
          : "fixed bottom-20 right-6 z-40 animate-in slide-in-from-bottom-3 duration-200"
      } max-w-[calc(100vw-2rem)]`}
    >
      <div
        className={`px-3.5 py-2 rounded-2xl border shadow-xl backdrop-blur-md flex flex-wrap items-center gap-2.5 select-none transition-colors ${
          isDragging ? "ring-2 ring-indigo-400/60" : ""
        } ${
          isOvertime
            ? "bg-rose-950/95 border-rose-500/70"
            : "bg-slate-900/95 border-slate-700/80"
        }`}
      >
        <div
          onPointerDown={handleDragPointerDown}
          onPointerMove={handleDragPointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          title={t("brd_timer_drag_tip", "Sayacı taşımak için sürükleyin")}
          className="flex items-center gap-1 pr-1 cursor-grab active:cursor-grabbing select-none touch-none"
        >
          <GripVertical className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <Timer
            className={`w-4 h-4 shrink-0 ${
              isOvertime ? "text-rose-400 animate-spin" : "text-amber-400"
            }`}
          />
          <span
            className={`text-lg font-mono font-bold tracking-tight ${
              isOvertime
                ? "text-rose-300 animate-pulse"
                : secondsRemaining <= 10 && secondsRemaining > 0
                ? "text-amber-400 animate-pulse"
                : "text-white"
            }`}
          >
            {formatDisplayTime()}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {[
            { label: "30s", val: 30 },
            { label: "1m", val: 60 },
            { label: "3m", val: 180 },
          ].map((preset) => (
            <button
              key={preset.val}
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => handleStartPreset(preset.val)}
              className={`px-2 py-1 rounded-lg text-[11px] font-bold font-mono transition cursor-pointer ${
                selectedPreset === preset.val && !isOvertime
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-800/90 hover:bg-slate-700 text-slate-300"
              }`}
            >
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={handleAddOneMinute}
            className="px-2 py-1 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-emerald-300 text-[11px] font-bold font-mono transition cursor-pointer"
            title={t("brd_timer_add1m_tip", "1 Dakika Ek Süre Ver")}
          >
            +1m
          </button>
        </div>

        <div className="flex items-center gap-1 pl-1 border-l border-slate-700/80">
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setIsRunning((prev) => !prev)}
            className="p-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white transition cursor-pointer"
            title={isRunning ? t("brd_timer_pause", "Durdur") : t("brd_timer_start", "Başlat")}
          >
            {isRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={handleReset}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
            title={t("brd_timer_reset", "Sıfırla")}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            title={t("close", "Kapat")}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

