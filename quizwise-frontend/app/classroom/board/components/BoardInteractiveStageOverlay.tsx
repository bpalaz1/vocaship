"use client";

import React, { useState, useRef, useEffect } from "react";
import { Eye, EyeOff, X } from "lucide-react";
import confetti from "canvas-confetti";
import {
  type SpotlightState,
  type PageLayerState,
  type StickyNoteItem,
  type StickyNoteColor,
  type ClozeMaskItem,
  type StampItem,
  type WordLabelItem,
  type AnalogClockState,
  clockAnglesToDigital,
} from "./boardToolsTypes";
import { InlineSvgStamp } from "./BoardSvgTemplates";

const STICKY_COLOR_STYLES: Record<
  StickyNoteColor,
  { bg: string; border: string; header: string; text: string }
> = {
  yellow: {
    bg: "bg-amber-200/95",
    border: "border-amber-400",
    header: "bg-amber-300/90",
    text: "text-amber-950",
  },
  pink: {
    bg: "bg-pink-200/95",
    border: "border-pink-400",
    header: "bg-pink-300/90",
    text: "text-pink-950",
  },
  blue: {
    bg: "bg-sky-200/95",
    border: "border-sky-400",
    header: "bg-sky-300/90",
    text: "text-sky-950",
  },
  green: {
    bg: "bg-emerald-200/95",
    border: "border-emerald-400",
    header: "bg-emerald-300/90",
    text: "text-emerald-950",
  },
};

export interface BoardInteractiveStageOverlayProps {
  stageRef: React.RefObject<HTMLDivElement | null>;
  drawingCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  isTeacher: boolean;
  allowStudentStampDrag?: boolean;
  isClozeDrawMode: boolean;
  isMagnifierActive: boolean;
  spotlight: SpotlightState;
  onSpotlightChange: (next: SpotlightState, reliable?: boolean) => void;
  clock: AnalogClockState;
  onClockChange: (next: AnalogClockState, reliable?: boolean) => void;
  pageLayer: PageLayerState;
  onUpdateStickyNote: (note: StickyNoteItem, reliable?: boolean) => void;
  onDeleteStickyNote: (id: string) => void;
  onAddClozeMask: (mask: ClozeMaskItem) => void;
  onToggleClozeMask: (id: string) => void;
  onMoveClozeMask: (mask: ClozeMaskItem, reliable?: boolean) => void;
  onDeleteClozeMask: (id: string) => void;
  onMoveStamp: (stamp: StampItem, reliable?: boolean) => void;
  onDeleteStamp: (id: string) => void;
  onMoveWordLabel: (label: WordLabelItem, matchedStampId?: string, reliable?: boolean) => void;
  onDeleteWordLabel: (id: string) => void;
}

function clamp01(v: number, min = 0, max = 1): number {
  return Math.max(min, Math.min(max, v));
}

export default function BoardInteractiveStageOverlay({
  stageRef,
  drawingCanvasRef,
  isTeacher,
  allowStudentStampDrag = false,
  isClozeDrawMode,
  isMagnifierActive,
  spotlight,
  onSpotlightChange,
  clock,
  onClockChange,
  pageLayer,
  onUpdateStickyNote,
  onDeleteStickyNote,
  onAddClozeMask,
  onToggleClozeMask,
  onMoveClozeMask,
  onDeleteClozeMask,
  onMoveStamp,
  onDeleteStamp,
  onMoveWordLabel,
  onDeleteWordLabel,
}: BoardInteractiveStageOverlayProps) {
  // 1. Cloze maske çizim önizlemesi (normalize 0..1)
  const [clozeDraft, setClozeDraft] = useState<{
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  } | null>(null);

  // 2. Büyüteç imleç konumu & mini 2x canvas
  const [lensPos, setLensPos] = useState<{ x: number; y: number } | null>(null);
  const lensCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastEmitRef = useRef<number>(0);

  // 3. Çocuk modu eşleşme kutlama efekti (yıldız / alkış)
  const [celebrationBurst, setCelebrationBurst] = useState<{
    x: number;
    y: number;
    key: number;
  } | null>(null);

  // Sürükleme durumu (tek ref ile sıfır gereksiz re-render)
  const dragStateRef = useRef<
    | { kind: "spotlight-move"; startX: number; startY: number; orig: SpotlightState }
    | { kind: "spotlight-resize"; startX: number; startY: number; orig: SpotlightState }
    | { kind: "note"; id: string; startX: number; startY: number; origX: number; origY: number }
    | { kind: "mask"; id: string; startX: number; startY: number; origX: number; origY: number }
    | { kind: "stamp"; id: string; startX: number; startY: number; origX: number; origY: number }
    | { kind: "label"; id: string; startX: number; startY: number; origX: number; origY: number }
    | { kind: "clock-move"; startX: number; startY: number; origX: number; origY: number }
    | { kind: "clock-hand"; hand: "hour" | "minute"; cx: number; cy: number }
    | null
  >(null);

  const canDragStampsAndLabels = isTeacher || Boolean(allowStudentStampDrag);

  // Öğrenci izni kapatıldığı anda aktif sürüklemeyi derhal iptal et
  useEffect(() => {
    if (!canDragStampsAndLabels && dragStateRef.current) {
      if (dragStateRef.current.kind === "stamp" || dragStateRef.current.kind === "label") {
        dragStateRef.current = null;
      }
    }
  }, [canDragStampsAndLabels]);

  const canThrottleEmit = () => {
    const now = Date.now();
    if (now - lastEmitRef.current >= 42) {
      lastEmitRef.current = now;
      return true;
    }
    return false;
  };

  // 🔍 2x Akıllı Büyüteç çizimi
  useEffect(() => {
    if (!isMagnifierActive || !lensPos) return;
    const stage = stageRef.current;
    const lensCanvas = lensCanvasRef.current;
    if (!stage || !lensCanvas) return;
    const ctx = lensCanvas.getContext("2d");
    if (!ctx) return;

    const LENS_SIZE = 156;
    const ZOOM = 2;
    const stageRect = stage.getBoundingClientRect();
    if (stageRect.width <= 0 || stageRect.height <= 0) return;

    ctx.clearRect(0, 0, LENS_SIZE, LENS_SIZE);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, LENS_SIZE, LENS_SIZE);

    const viewHalf = LENS_SIZE / (2 * ZOOM);
    const leftInStage = lensPos.x - viewHalf;
    const topInStage = lensPos.y - viewHalf;

    // Görünür PDF <img> veya <video> katmanlarını 2x örnekle
    const mediaEls = stage.querySelectorAll("img, video");
    mediaEls.forEach((node) => {
      const el = node as HTMLImageElement | HTMLVideoElement;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      const elLeft = r.left - stageRect.left;
      const elTop = r.top - stageRect.top;
      if (
        elLeft + r.width < leftInStage ||
        elLeft > leftInStage + viewHalf * 2 ||
        elTop + r.height < topInStage ||
        elTop > topInStage + viewHalf * 2
      ) {
        return;
      }
      const natW = el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth;
      const natH = el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight;
      if (!natW || !natH) return;
      const dx = (elLeft - leftInStage) * ZOOM;
      const dy = (elTop - topInStage) * ZOOM;
      try {
        ctx.drawImage(el, 0, 0, natW, natH, dx, dy, r.width * ZOOM, r.height * ZOOM);
      } catch {}
    });

    // Üstüne çizim <canvas> katmanını 2x örnekle
    const drawCanvas = drawingCanvasRef.current;
    if (drawCanvas && drawCanvas.width > 0 && drawCanvas.height > 0) {
      const sx = (leftInStage / stageRect.width) * drawCanvas.width;
      const sy = (topInStage / stageRect.height) * drawCanvas.height;
      const sw = ((viewHalf * 2) / stageRect.width) * drawCanvas.width;
      const sh = ((viewHalf * 2) / stageRect.height) * drawCanvas.height;
      try {
        ctx.drawImage(drawCanvas, sx, sy, sw, sh, 0, 0, LENS_SIZE, LENS_SIZE);
      } catch {}
    }
  }, [isMagnifierActive, lensPos, stageRef, drawingCanvasRef]);

  // Global pointer move/up dinleyicisi (akıcı sürükleme)
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const d = dragStateRef.current;
      if (!d) return;
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const dx = (e.clientX - (d.kind === "clock-hand" ? 0 : d.startX)) / rect.width;
      const dy = (e.clientY - (d.kind === "clock-hand" ? 0 : d.startY)) / rect.height;
      const shouldSync = canThrottleEmit();

      if (d.kind === "spotlight-move") {
        const nx = clamp01(d.orig.x + dx, 0, Math.max(0, 1 - d.orig.w));
        const ny = clamp01(d.orig.y + dy, 0, Math.max(0, 1 - d.orig.h));
        onSpotlightChange({ ...d.orig, x: +nx.toFixed(4), y: +ny.toFixed(4) }, shouldSync ? false : undefined);
      } else if (d.kind === "spotlight-resize") {
        const nw = clamp01(d.orig.w + dx, 0.08, 1 - d.orig.x);
        const nh = clamp01(d.orig.h + dy, 0.08, 1 - d.orig.y);
        onSpotlightChange({ ...d.orig, w: +nw.toFixed(4), h: +nh.toFixed(4) }, shouldSync ? false : undefined);
      } else if (d.kind === "note") {
        const target = pageLayer.stickyNotes.find((n) => n.id === d.id);
        if (!target) return;
        onUpdateStickyNote(
          {
            ...target,
            x: +clamp01(d.origX + dx, 0.01, 0.82).toFixed(4),
            y: +clamp01(d.origY + dy, 0.01, 0.82).toFixed(4),
          },
          shouldSync ? false : undefined
        );
      } else if (d.kind === "mask") {
        const target = pageLayer.clozeMasks.find((m) => m.id === d.id);
        if (!target) return;
        onMoveClozeMask(
          {
            ...target,
            x: +clamp01(d.origX + dx, 0, 1 - target.w).toFixed(4),
            y: +clamp01(d.origY + dy, 0, 1 - target.h).toFixed(4),
          },
          shouldSync ? false : undefined
        );
      } else if (d.kind === "stamp") {
        const target = pageLayer.stamps.find((s) => s.id === d.id);
        if (!target) return;
        onMoveStamp(
          {
            ...target,
            x: +clamp01(d.origX + dx, 0.05, 0.95).toFixed(4),
            y: +clamp01(d.origY + dy, 0.06, 0.94).toFixed(4),
          },
          shouldSync ? false : undefined
        );
      } else if (d.kind === "label") {
        const target = pageLayer.wordLabels.find((l) => l.id === d.id);
        if (!target) return;
        onMoveWordLabel(
          {
            ...target,
            x: +clamp01(d.origX + dx, 0.06, 0.94).toFixed(4),
            y: +clamp01(d.origY + dy, 0.06, 0.94).toFixed(4),
            matched: false,
          },
          undefined,
          shouldSync ? false : undefined
        );
      } else if (d.kind === "clock-move") {
        onClockChange(
          {
            ...clock,
            x: +clamp01(d.origX + dx, 0.01, 0.78).toFixed(4),
            y: +clamp01(d.origY + dy, 0.01, 0.72).toFixed(4),
          },
          shouldSync ? false : undefined
        );
      } else if (d.kind === "clock-hand") {
        const rad = Math.atan2(e.clientY - d.cy, e.clientX - d.cx);
        let deg = Math.round(((rad * 180) / Math.PI + 90 + 360) % 360);
        if (d.hand === "minute") {
          // 5 dk'lık (30°) veya 1 dk'lık (6°) temiz hizalama
          deg = Math.round(deg / 6) * 6 % 360;
          const prevHourBase = Math.floor((((clock.hourAngle % 360) + 360) % 360) / 30) * 30;
          const nextHourAngle = (prevHourBase + deg / 12) % 360;
          onClockChange(
            { ...clock, minuteAngle: deg, hourAngle: +nextHourAngle.toFixed(1) },
            shouldSync ? false : undefined
          );
        } else {
          deg = Math.round(deg / 5) * 5 % 360;
          onClockChange({ ...clock, hourAngle: deg }, shouldSync ? false : undefined);
        }
      }
    };

    const onPointerUp = () => {
      const d = dragStateRef.current;
      if (!d) return;
      dragStateRef.current = null;

      if (d.kind === "spotlight-move" || d.kind === "spotlight-resize") {
        onSpotlightChange(spotlight, true);
      } else if (d.kind === "note") {
        const target = pageLayer.stickyNotes.find((n) => n.id === d.id);
        if (target) onUpdateStickyNote(target, true);
      } else if (d.kind === "mask") {
        const target = pageLayer.clozeMasks.find((m) => m.id === d.id);
        if (target) onMoveClozeMask(target, true);
      } else if (d.kind === "stamp") {
        const target = pageLayer.stamps.find((s) => s.id === d.id);
        if (target) onMoveStamp(target, true);
      } else if (d.kind === "label") {
        const target = pageLayer.wordLabels.find((l) => l.id === d.id);
        if (target) {
          // Eşleşen damgaya yakınsa altına oturt ve yıldız/alkış efekti oynat!
          const matchStamp = pageLayer.stamps.find(
            (s) =>
              s.stampId === target.targetStampId &&
              Math.hypot(s.x - target.x, s.y + 0.085 - target.y) < 0.11
          );
          if (matchStamp) {
            const snapped: WordLabelItem = {
              ...target,
              x: matchStamp.x,
              y: +clamp01(matchStamp.y + 0.095, 0.08, 0.95).toFixed(4),
              matched: true,
            };
            onMoveWordLabel(snapped, matchStamp.id, true);
            setCelebrationBurst({ x: matchStamp.x, y: matchStamp.y, key: Date.now() });
            setTimeout(() => setCelebrationBurst(null), 1300);
            try {
              confetti({ particleCount: 28, spread: 50, origin: { y: 0.55 }, scalar: 0.75 });
            } catch {}
          } else {
            onMoveWordLabel(target, undefined, true);
          }
        }
      } else if (d.kind === "clock-move" || d.kind === "clock-hand") {
        onClockChange(clock, true);
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, [
    stageRef,
    spotlight,
    clock,
    pageLayer,
    onSpotlightChange,
    onClockChange,
    onUpdateStickyNote,
    onMoveClozeMask,
    onMoveStamp,
    onMoveWordLabel,
  ]);

  const toNormalized = (clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return { nx: 0, ny: 0 };
    return {
      nx: clamp01((clientX - rect.left) / rect.width),
      ny: clamp01((clientY - rect.top) / rect.height),
    };
  };

  return (
    <div className="absolute inset-0 pointer-events-none z-20 overflow-hidden select-none">
      {/* 1. 👁️ CLOZE MASKE ÇİZİM KATMANI (yalnızca eğitmen Cloze aracındayken aktif) */}
      {isTeacher && isClozeDrawMode && (
        <div
          onPointerDown={(e) => {
            e.stopPropagation();
            const { nx, ny } = toNormalized(e.clientX, e.clientY);
            setClozeDraft({ x0: nx, y0: ny, x1: nx, y1: ny });
          }}
          onPointerMove={(e) => {
            if (!clozeDraft) return;
            const { nx, ny } = toNormalized(e.clientX, e.clientY);
            setClozeDraft((prev) => (prev ? { ...prev, x1: nx, y1: ny } : null));
          }}
          onPointerUp={() => {
            if (!clozeDraft) return;
            const x = Math.min(clozeDraft.x0, clozeDraft.x1);
            const y = Math.min(clozeDraft.y0, clozeDraft.y1);
            const w = Math.abs(clozeDraft.x1 - clozeDraft.x0);
            const h = Math.abs(clozeDraft.y1 - clozeDraft.y0);
            setClozeDraft(null);
            if (w >= 0.025 && h >= 0.018) {
              onAddClozeMask({
                id: `clz-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                x: +x.toFixed(4),
                y: +y.toFixed(4),
                w: +Math.max(0.06, w).toFixed(4),
                h: +Math.max(0.04, h).toFixed(4),
                revealed: false,
              });
            }
          }}
          className="absolute inset-0 z-30 pointer-events-auto cursor-crosshair bg-indigo-500/5"
        >
          {clozeDraft && (
            <div
              style={{
                left: `${Math.min(clozeDraft.x0, clozeDraft.x1) * 100}%`,
                top: `${Math.min(clozeDraft.y0, clozeDraft.y1) * 100}%`,
                width: `${Math.abs(clozeDraft.x1 - clozeDraft.x0) * 100}%`,
                height: `${Math.abs(clozeDraft.y1 - clozeDraft.y0) * 100}%`,
              }}
              className="absolute rounded-lg border-2 border-dashed border-indigo-400 bg-indigo-600/35"
            />
          )}
        </div>
      )}

      {/* 2. 👁️ AKTİF SAYFA KELİME GİZLEME (CLOZE) MASKELERİ */}
      {pageLayer.clozeMasks.map((mask) => (
        <div
          key={mask.id}
          style={{
            left: `${mask.x * 100}%`,
            top: `${mask.y * 100}%`,
            width: `${mask.w * 100}%`,
            height: `${mask.h * 100}%`,
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            if (isTeacher) onToggleClozeMask(mask.id);
          }}
          className={`absolute rounded-lg transition-all duration-200 flex items-center justify-center group ${
            isTeacher ? "pointer-events-auto cursor-pointer" : "pointer-events-none"
          } ${
            mask.revealed
              ? "bg-emerald-500/10 border-2 border-dashed border-emerald-500/75"
              : "bg-slate-900/96 border-2 border-indigo-400 shadow-lg"
          }`}
        >
          {!mask.revealed ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] sm:text-xs font-extrabold text-indigo-100 whitespace-nowrap overflow-hidden text-ellipsis max-w-full">
              <Eye className="w-3 h-3 text-indigo-300 shrink-0" />
              <span className="truncate">{isTeacher ? "Cevabı Göster" : "Gizli"}</span>
            </span>
          ) : (
            isTeacher && (
              <span className="absolute -top-5 left-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-bold shadow opacity-0 group-hover:opacity-100 transition whitespace-nowrap">
                <EyeOff className="w-2.5 h-2.5" />
                Gizle
              </span>
            )
          )}

          {isTeacher && (
            <>
              <button
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  dragStateRef.current = {
                    kind: "mask",
                    id: mask.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: mask.x,
                    origY: mask.y,
                  };
                }}
                onClick={(e) => e.stopPropagation()}
                title="Maskeyi taşı"
                className="absolute -bottom-2 -left-2 w-4 h-4 rounded-full bg-indigo-500 text-white text-[8px] font-bold flex items-center justify-center opacity-0 group-hover:opacity-100 cursor-move touch-none shadow"
              >
                ✥
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteClozeMask(mask.id);
                }}
                title="Maskeyi sil"
                className="absolute -top-2 -right-2 w-4 h-4 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 cursor-pointer shadow"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </>
          )}
        </div>
      ))}

      {/* 3. 🟨 AKTİF SAYFA YAPIŞKAN NOTLARI (STICKY NOTES) */}
      {pageLayer.stickyNotes.map((note) => {
        const st = STICKY_COLOR_STYLES[note.color] || STICKY_COLOR_STYLES.yellow;
        return (
          <div
            key={note.id}
            style={{ left: `${note.x * 100}%`, top: `${note.y * 100}%` }}
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            className={`absolute w-36 sm:w-44 rounded-xl border-2 shadow-xl overflow-hidden ${st.bg} ${st.border} ${
              isTeacher ? "pointer-events-auto" : "pointer-events-none"
            }`}
          >
            <div
              onPointerDown={
                isTeacher
                  ? (e) => {
                      e.stopPropagation();
                      dragStateRef.current = {
                        kind: "note",
                        id: note.id,
                        startX: e.clientX,
                        startY: e.clientY,
                        origX: note.x,
                        origY: note.y,
                      };
                    }
                  : undefined
              }
              className={`h-5 px-2 flex items-center justify-between ${st.header} ${
                isTeacher ? "cursor-grab active:cursor-grabbing touch-none" : ""
              }`}
            >
              <span className="text-[9px] font-black uppercase tracking-wider opacity-70 text-slate-900">
                Not
              </span>
              {isTeacher && (
                <button
                  type="button"
                  onClick={() => onDeleteStickyNote(note.id)}
                  className="text-slate-800 hover:text-rose-700 cursor-pointer"
                  aria-label="Notu sil"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
            {isTeacher ? (
              <textarea
                value={note.text}
                onChange={(e) => onUpdateStickyNote({ ...note, text: e.target.value }, true)}
                placeholder="Not yazın..."
                rows={3}
                className={`w-full resize-none bg-transparent p-2 text-xs font-semibold leading-snug focus:outline-none ${st.text} placeholder-slate-700/50`}
              />
            ) : (
              <div className={`p-2 text-xs font-semibold leading-snug whitespace-pre-wrap min-h-[48px] ${st.text}`}>
                {note.text || "..."}
              </div>
            )}
          </div>
        );
      })}

      {/* 4. 🎨 ÇOCUK MODU — SATIR İÇİ SVG RESİMLİ DAMGALAR */}
      {pageLayer.stamps.map((stamp) => (
        <div
          key={stamp.id}
          style={{
            left: `${stamp.x * 100}%`,
            top: `${stamp.y * 100}%`,
            transform: "translate(-50%, -50%)",
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onPointerDown={
            canDragStampsAndLabels
              ? (e) => {
                  e.stopPropagation();
                  dragStateRef.current = {
                    kind: "stamp",
                    id: stamp.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: stamp.x,
                    origY: stamp.y,
                  };
                }
              : undefined
          }
          className={`absolute group flex flex-col items-center ${
            canDragStampsAndLabels ? "pointer-events-auto cursor-grab active:cursor-grabbing touch-none" : "pointer-events-none"
          } ${stamp.matched ? "drop-shadow-[0_0_12px_rgba(250,204,21,0.85)]" : "drop-shadow-md"}`}
        >
          <div className="p-1.5 rounded-2xl bg-white/85 border border-slate-200/90 shadow">
            <InlineSvgStamp stampId={stamp.stampId} className="w-12 h-12 sm:w-16 sm:h-16" />
          </div>
          {stamp.matched && (
            <span className="absolute -top-2 -left-2 text-sm animate-bounce pointer-events-none">
              ⭐
            </span>
          )}
          {isTeacher && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteStamp(stamp.id);
              }}
              className="absolute -top-2 -right-2 w-4 h-4 rounded-full bg-rose-600 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 cursor-pointer shadow"
              title="Damgayı sil"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          )}
        </div>
      ))}

      {/* 5. 🏷️ ÇOCUK MODU — SÜRÜKLE-BIRAK İNGİLİZCE KELİME ETİKETLERİ */}
      {pageLayer.wordLabels.map((lbl) => (
        <div
          key={lbl.id}
          style={{
            left: `${lbl.x * 100}%`,
            top: `${lbl.y * 100}%`,
            transform: "translate(-50%, -50%)",
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onPointerDown={
            canDragStampsAndLabels
              ? (e) => {
                  e.stopPropagation();
                  dragStateRef.current = {
                    kind: "label",
                    id: lbl.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: lbl.x,
                    origY: lbl.y,
                  };
                }
              : undefined
          }
          className={`absolute group px-3 py-1 rounded-full border-2 font-extrabold text-xs sm:text-sm shadow-lg whitespace-nowrap transition-colors ${
            canDragStampsAndLabels ? "pointer-events-auto cursor-grab active:cursor-grabbing touch-none" : "pointer-events-none"
          } ${
            lbl.matched
              ? "bg-emerald-500 border-emerald-200 text-white ring-2 ring-amber-300/80"
              : "bg-indigo-600 border-indigo-200 text-white"
          }`}
        >
          <span>{lbl.matched ? `⭐ ${lbl.word} 👏` : lbl.word}</span>
          {isTeacher && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteWordLabel(lbl.id);
              }}
              className="absolute -top-2 -right-2 w-4 h-4 rounded-full bg-rose-600 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 cursor-pointer shadow"
              title="Etiketi sil"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          )}
        </div>
      ))}

      {/* Doğru eşleşme yıldız / alkış anlık patlama rozeti */}
      {celebrationBurst && (
        <div
          key={celebrationBurst.key}
          style={{
            left: `${celebrationBurst.x * 100}%`,
            top: `${Math.max(0.06, celebrationBurst.y - 0.1) * 100}%`,
            transform: "translate(-50%, -50%)",
          }}
          className="absolute z-40 pointer-events-none px-3 py-1 rounded-full bg-amber-400 text-slate-950 font-black text-xs shadow-xl animate-bounce"
        >
          ✨ Harika! 👏
        </div>
      )}

      {/* 6. 🕒 ÇOCUK MODU — HAREKETLİ SVG ANALOG SAAT (Akrep & Yelkovan Sürüklenebilir) */}
      {clock.visible && (
        <div
          style={{ left: `${clock.x * 100}%`, top: `${clock.y * 100}%` }}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          className={`absolute z-25 w-36 sm:w-44 p-2 rounded-3xl bg-white/95 border-2 border-indigo-400 shadow-2xl flex flex-col items-center gap-1 ${
            isTeacher ? "pointer-events-auto" : "pointer-events-none"
          }`}
        >
          {isTeacher && (
            <div
              onPointerDown={(e) => {
                e.stopPropagation();
                dragStateRef.current = {
                  kind: "clock-move",
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: clock.x,
                  origY: clock.y,
                };
              }}
              className="w-full flex items-center justify-between px-1 text-[10px] font-bold text-indigo-700 cursor-grab active:cursor-grabbing touch-none"
            >
              <span>🕒 Analog Saat</span>
              <button
                type="button"
                onClick={() => onClockChange({ ...clock, visible: false }, true)}
                className="p-0.5 rounded hover:bg-rose-100 text-slate-500 hover:text-rose-600 cursor-pointer"
                title="Saati gizle"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          <svg viewBox="0 0 160 160" className="w-28 h-28 sm:w-36 sm:h-36 overflow-visible">
            <circle cx="80" cy="80" r="72" fill="#f8fafc" stroke="#4f46e5" strokeWidth="5" />
            {/* Dakika & saat çentikleri */}
            {Array.from({ length: 60 }).map((_, i) => {
              const isHr = i % 5 === 0;
              return (
                <line
                  key={i}
                  x1="80"
                  y1={isHr ? 13 : 16}
                  x2="80"
                  y2="22"
                  stroke={isHr ? "#1e293b" : "#94a3b8"}
                  strokeWidth={isHr ? 2.5 : 1.1}
                  transform={`rotate(${i * 6} 80 80)`}
                />
              );
            })}
            {/* Saat sayıları 1-12 */}
            {Array.from({ length: 12 }).map((_, i) => {
              const num = i + 1;
              const rad = ((num * 30 - 90) * Math.PI) / 180;
              const tx = 80 + Math.cos(rad) * 48;
              const ty = 80 + Math.sin(rad) * 48 + 4;
              return (
                <text
                  key={num}
                  x={tx}
                  y={ty}
                  textAnchor="middle"
                  fontSize="12"
                  fontWeight="800"
                  fill="#0f172a"
                  fontFamily="Inter, sans-serif"
                >
                  {num}
                </text>
              );
            })}

            {/* Akrep (Saat kolu — kırmızı) */}
            <g
              transform={`rotate(${clock.hourAngle} 80 80)`}
              onPointerDown={
                isTeacher
                  ? (e) => {
                      e.stopPropagation();
                      const svg = e.currentTarget.ownerSVGElement;
                      const r = svg?.getBoundingClientRect();
                      if (!r) return;
                      dragStateRef.current = {
                        kind: "clock-hand",
                        hand: "hour",
                        cx: r.left + r.width / 2,
                        cy: r.top + r.height / 2,
                      };
                    }
                  : undefined
              }
              className={isTeacher ? "cursor-grab active:cursor-grabbing touch-none" : ""}
            >
              <line x1="80" y1="84" x2="80" y2="44" stroke="#ef4444" strokeWidth="6.5" strokeLinecap="round" />
              {isTeacher && <circle cx="80" cy="44" r="7" fill="#ef4444" fillOpacity="0.28" />}
            </g>

            {/* Yelkovan (Dakika kolu — mavi) */}
            <g
              transform={`rotate(${clock.minuteAngle} 80 80)`}
              onPointerDown={
                isTeacher
                  ? (e) => {
                      e.stopPropagation();
                      const svg = e.currentTarget.ownerSVGElement;
                      const r = svg?.getBoundingClientRect();
                      if (!r) return;
                      dragStateRef.current = {
                        kind: "clock-hand",
                        hand: "minute",
                        cx: r.left + r.width / 2,
                        cy: r.top + r.height / 2,
                      };
                    }
                  : undefined
              }
              className={isTeacher ? "cursor-grab active:cursor-grabbing touch-none" : ""}
            >
              <line x1="80" y1="86" x2="80" y2="26" stroke="#2563eb" strokeWidth="4.2" strokeLinecap="round" />
              {isTeacher && <circle cx="80" cy="26" r="7" fill="#2563eb" fillOpacity="0.28" />}
            </g>

            <circle cx="80" cy="80" r="5.5" fill="#0f172a" stroke="#fff" strokeWidth="1.5" />
          </svg>

          <button
            type="button"
            disabled={!isTeacher}
            onClick={() => onClockChange({ ...clock, showDigital: !clock.showDigital }, true)}
            className="px-2.5 py-0.5 rounded-full bg-indigo-950 text-amber-300 font-mono font-black text-xs tracking-wider cursor-pointer disabled:cursor-default"
            title={isTeacher ? "Dijital saati göster / gizle" : undefined}
          >
            {clock.showDigital ? clockAnglesToDigital(clock.hourAngle, clock.minuteAngle) : "?? : ??"}
          </button>
        </div>
      )}

      {/* 7. 🔦 ODAK PERDESİ (SPOTLIGHT / CURTAIN) — normalize (x, y, w, h) */}
      {spotlight.active && (
        <div className="absolute inset-0 z-30 pointer-events-none">
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="w-full h-full pointer-events-none"
          >
            <path
              fillRule="evenodd"
              fill="rgba(2, 6, 23, 0.72)"
              d={`M 0 0 H 100 V 100 H 0 Z M ${spotlight.x * 100} ${spotlight.y * 100} H ${
                (spotlight.x + spotlight.w) * 100
              } V ${(spotlight.y + spotlight.h) * 100} H ${spotlight.x * 100} Z`}
            />
          </svg>

          {/* Aydınlık pencere çerçevesi + sürükleme/boyutlandırma tutamaçları */}
          <div
            style={{
              left: `${spotlight.x * 100}%`,
              top: `${spotlight.y * 100}%`,
              width: `${spotlight.w * 100}%`,
              height: `${spotlight.h * 100}%`,
            }}
            className="absolute border-2 border-amber-400 shadow-[0_0_24px_rgba(251,191,36,0.45)] rounded-lg pointer-events-none"
          >
            {isTeacher && (
              <>
                <div
                  onMouseDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    dragStateRef.current = {
                      kind: "spotlight-move",
                      startX: e.clientX,
                      startY: e.clientY,
                      orig: { ...spotlight },
                    };
                  }}
                  className="pointer-events-auto absolute -top-7 left-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-t-lg bg-amber-400 text-slate-950 text-[10px] font-black cursor-grab active:cursor-grabbing touch-none shadow"
                >
                  <span>🔦 Odak Perdesi (Taşı)</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSpotlightChange({ ...spotlight, active: false }, true);
                    }}
                    className="p-0.5 rounded hover:bg-amber-500 cursor-pointer"
                    title="Odak perdesini kapat"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>

                {/* Sağ alt boyutlandırma kolu */}
                <div
                  onMouseDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    dragStateRef.current = {
                      kind: "spotlight-resize",
                      startX: e.clientX,
                      startY: e.clientY,
                      orig: { ...spotlight },
                    };
                  }}
                  title="Odak alanını boyutlandır"
                  className="pointer-events-auto absolute -bottom-2.5 -right-2.5 w-5 h-5 rounded-full bg-amber-400 border-2 border-slate-950 cursor-nwse-resize touch-none shadow-lg"
                />
              </>
            )}
          </div>
        </div>
      )}

      {/* 8. 🔍 AKILLI BÜYÜTEÇ (2x MERCEK — yalnızca eğitmen açtığında) */}
      {isTeacher && isMagnifierActive && (
        <div
          onPointerMove={(e) => {
            const rect = stageRef.current?.getBoundingClientRect();
            if (!rect) return;
            setLensPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
          }}
          onPointerLeave={() => setLensPos(null)}
          className="absolute inset-0 z-35 pointer-events-auto cursor-none"
        >
          {lensPos && (
            <div
              style={{
                left: lensPos.x - 78,
                top: lensPos.y - 78,
              }}
              className="pointer-events-none absolute w-[156px] h-[156px] rounded-full border-4 border-indigo-400 shadow-2xl overflow-hidden ring-2 ring-white/80 bg-white"
            >
              <canvas ref={lensCanvasRef} width={156} height={156} className="w-full h-full block" />
              <span className="absolute bottom-1 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-full bg-slate-900/80 text-white font-mono text-[9px] font-bold">
                2x
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
