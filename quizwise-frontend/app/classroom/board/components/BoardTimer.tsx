"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { Timer, GripVertical, X, Play, Pause, RotateCcw, Pencil, Check } from "lucide-react";
import confetti from "canvas-confetti";
import { useLanguage } from "../../../context/LanguageContext";

const TIMER_POS_STORAGE_KEY = "vocaship_board_timer_pos";

const QUICK_PRESETS = [
  { label: "30s", val: 30 },
  { label: "1m", val: 60 },
  { label: "5m", val: 300 },
  { label: "15m", val: 900 },
  { label: "30m", val: 1800 },
  { label: "1h", val: 3600 },
] as const;

interface TimerPos {
  x: number;
  y: number;
}

export interface BoardTimerProps {
  isOpen: boolean;
  onClose: () => void;
}

function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (safe >= 3600) {
    return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function BoardTimer({ isOpen, onClose }: BoardTimerProps) {
  const { t } = useLanguage();
  const [secondsRemaining, setSecondsRemaining] = useState<number>(60);
  const [overtimeSeconds, setOvertimeSeconds] = useState<number>(0);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [selectedPreset, setSelectedPreset] = useState<number>(60);
  const [timerPos, setTimerPos] = useState<TimerPos | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  // Süre ayar popover state'leri
  const [isConfigOpen, setIsConfigOpen] = useState<boolean>(false);
  const [openBelow, setOpenBelow] = useState<boolean>(false);
  const [inputHours, setInputHours] = useState<string>("0");
  const [inputMinutes, setInputMinutes] = useState<string>("1");
  const [inputSeconds, setInputSeconds] = useState<string>("0");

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

  // Dışarı tıklama veya Escape ile popover'ı kapat
  useEffect(() => {
    if (!isConfigOpen) return;
    const handleOutside = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsConfigOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsConfigOpen(false);
    };
    document.addEventListener("pointerdown", handleOutside);
    window.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handleOutside);
      window.removeEventListener("keydown", handleKey);
    };
  }, [isConfigOpen]);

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

  const syncInputsFromSeconds = (secs: number) => {
    const safe = Math.max(0, Math.floor(secs));
    setInputHours(String(Math.floor(safe / 3600)));
    setInputMinutes(String(Math.floor((safe % 3600) / 60)));
    setInputSeconds(String(safe % 60));
  };

  const handleToggleConfig = () => {
    setIsConfigOpen((prev) => {
      const next = !prev;
      if (next) {
        const rect = containerRef.current?.getBoundingClientRect();
        setOpenBelow(Boolean(rect && rect.top < 205));
        syncInputsFromSeconds(secondsRemaining > 0 ? secondsRemaining : selectedPreset);
      }
      return next;
    });
  };

  // Önce ayarla, sonra manuel başlat (otomatik başlamaz)
  const applyDuration = (secs: number, closePopover = true) => {
    const clamped = Math.max(1, Math.min(23 * 3600 + 59 * 60 + 59, Math.round(secs)));
    setIsRunning(false);
    setSelectedPreset(clamped);
    setSecondsRemaining(clamped);
    setOvertimeSeconds(0);
    syncInputsFromSeconds(clamped);
    if (closePopover) setIsConfigOpen(false);
  };

  const handleApplyCustom = () => {
    const h = Math.max(0, Math.min(23, Number.parseInt(inputHours || "0", 10) || 0));
    const m = Math.max(0, Math.min(59, Number.parseInt(inputMinutes || "0", 10) || 0));
    const s = Math.max(0, Math.min(59, Number.parseInt(inputSeconds || "0", 10) || 0));
    const total = h * 3600 + m * 60 + s;
    if (total <= 0) return;
    applyDuration(total, true);
  };

  const handleAddOneMinute = () => {
    if (overtimeSeconds > 0) {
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
  const displayTime = isOvertime
    ? `+${formatDuration(overtimeSeconds)}`
    : formatDuration(secondsRemaining);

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
      {/* Süre Ayarla Popover */}
      {isConfigOpen && (
        <div
          className={`absolute left-0 ${
            openBelow ? "top-full mt-2" : "bottom-full mb-2"
          } w-64 p-3 rounded-2xl bg-slate-900/95 border border-slate-700/90 shadow-2xl backdrop-blur-md space-y-2.5 z-50`}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between pb-1 border-b border-slate-800">
            <span className="text-[11px] font-bold text-slate-200">
              {t("brd_timer_set_title", "Süre Ayarla")}
            </span>
            <button
              type="button"
              onClick={() => setIsConfigOpen(false)}
              className="p-0.5 rounded text-slate-400 hover:text-white cursor-pointer"
              aria-label={t("close", "Kapat")}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Saat / Dakika / Saniye Girişi */}
          <div className="grid grid-cols-3 gap-1.5">
            {[
              { label: t("brd_timer_unit_h", "sa"), val: inputHours, set: setInputHours, max: 23 },
              { label: t("brd_timer_unit_m", "dk"), val: inputMinutes, set: setInputMinutes, max: 59 },
              { label: t("brd_timer_unit_s", "sn"), val: inputSeconds, set: setInputSeconds, max: 59 },
            ].map((field) => (
              <label key={field.label} className="flex flex-col gap-0.5">
                <span className="text-[10px] font-semibold text-slate-400 text-center">
                  {field.label}
                </span>
                <input
                  type="number"
                  min={0}
                  max={field.max}
                  value={field.val}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleApplyCustom();
                    }
                  }}
                  onChange={(e) => field.set(e.target.value)}
                  className="w-full px-1.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-center text-sm font-mono font-bold text-white focus:outline-none focus:border-indigo-400"
                />
              </label>
            ))}
          </div>

          {/* Hızlı Kısayol Hapları */}
          <div className="grid grid-cols-3 gap-1">
            {QUICK_PRESETS.map((preset) => (
              <button
                key={preset.val}
                type="button"
                onClick={() => applyDuration(preset.val, true)}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold font-mono transition cursor-pointer ${
                  selectedPreset === preset.val && !isOvertime
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-800 hover:bg-slate-700 text-slate-200"
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleApplyCustom}
            className="w-full py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-95"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{t("brd_timer_apply_btn", "Ayarla")}</span>
          </button>
        </div>
      )}

      {/* Ana Kompakt Sayaç Çubuğu */}
      <div
        className={`px-3 py-2 rounded-2xl border shadow-xl backdrop-blur-md flex flex-wrap items-center gap-2 select-none transition-colors ${
          isDragging ? "ring-2 ring-indigo-400/60" : ""
        } ${
          isOvertime
            ? "bg-rose-950/95 border-rose-500/70"
            : "bg-slate-900/95 border-slate-700/80"
        }`}
      >
        {/* Sürükleme Tutamacı */}
        <div
          onPointerDown={handleDragPointerDown}
          onPointerMove={handleDragPointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          title={t("brd_timer_drag_tip", "Sayacı taşımak için sürükleyin")}
          className="flex items-center gap-1 cursor-grab active:cursor-grabbing select-none touch-none"
        >
          <GripVertical className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <Timer
            className={`w-4 h-4 shrink-0 ${
              isOvertime ? "text-rose-400 animate-spin" : "text-amber-400"
            }`}
          />
        </div>

        {/* Tıklanabilir Süre Göstergesi + Kalem İkonu (Süre Ayarla Popover) */}
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={handleToggleConfig}
          title={t("brd_timer_set_tip", "Süreyi ayarlamak için tıklayın")}
          className={`flex items-center gap-1 px-1.5 py-0.5 rounded-lg transition cursor-pointer ${
            isConfigOpen ? "bg-slate-800 ring-1 ring-indigo-400/60" : "hover:bg-slate-800/80"
          }`}
        >
          <span
            className={`text-lg font-mono font-bold tracking-tight ${
              isOvertime
                ? "text-rose-300 animate-pulse"
                : secondsRemaining <= 10 && secondsRemaining > 0
                ? "text-amber-400 animate-pulse"
                : "text-white"
            }`}
          >
            {displayTime}
          </span>
          <Pencil className="w-3 h-3 text-slate-400 shrink-0" />
        </button>

        {/* Hızlı Kısayollar + Ek Süre (Otomatik başlatmaz) */}
        <div className="flex items-center gap-1">
          {[
            { label: "30s", val: 30 },
            { label: "1m", val: 60 },
            { label: "5m", val: 300 },
          ].map((preset) => (
            <button
              key={preset.val}
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => applyDuration(preset.val, true)}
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


