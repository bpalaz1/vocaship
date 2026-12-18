"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import {
  LocalVideoTrack,
  Room,
  RoomEvent,
  Track,
  type LocalParticipant,
  type TrackProcessor,
  type VideoProcessorOptions,
} from "livekit-client";

export type VirtualBackgroundMode = "none" | "blur" | "preset" | "custom";
export type VirtualBackgroundPresetId = "library" | "nature" | "office";

export interface VirtualBackgroundConfig {
  mode: VirtualBackgroundMode;
  presetId: VirtualBackgroundPresetId;
  customImageUrl: string | null;
  blendStrength: number; // 0 - 100
}

export interface UseVirtualBackgroundOptions {
  room: Room | null | undefined;
  localParticipant: LocalParticipant | null | undefined;
  isCameraEnabled: boolean;
}

export interface UseVirtualBackgroundResult {
  mode: VirtualBackgroundMode;
  presetId: VirtualBackgroundPresetId;
  customImageUrl: string | null;
  customImageName: string | null;
  blendStrength: number;
  isLoadingModel: boolean;
  isSupported: boolean;
  isActive: boolean;
  error: string | null;
  setMode: (mode: VirtualBackgroundMode) => void;
  selectPreset: (presetId: VirtualBackgroundPresetId) => void;
  setBlendStrength: (value: number) => void;
  uploadCustomBackground: (file: File) => Promise<{ ok: boolean; error?: string }>;
  removeCustomBackground: () => Promise<void>;
  clearBackground: () => void;
  cycleBackground: () => void;
  clearError: () => void;
}

const MEDIAPIPE_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm";
const SELFIE_SEGMENTER_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite";

const IDB_NAME = "vocaship_virtual_bg_db";
const IDB_STORE = "backgrounds";
const IDB_KEY_CUSTOM = "custom_bg_v1";
const LS_FALLBACK_CUSTOM_KEY = "vocaship_vbg_custom_v1";
const MAX_CUSTOM_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

export const VIRTUAL_BACKGROUND_PRESET_IDS: VirtualBackgroundPresetId[] = [
  "library",
  "nature",
  "office",
];

// ---- IndexedDB / localStorage helpers for persisting user's custom image ----

interface StoredCustomBg {
  dataUrl: string;
  name: string;
  updatedAt: number;
}

function openBgDatabase(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function loadSavedCustomBg(): Promise<StoredCustomBg | null> {
  try {
    const db = await openBgDatabase();
    if (db) {
      const val = await new Promise<StoredCustomBg | null>((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE, "readonly");
          const store = tx.objectStore(IDB_STORE);
          const getReq = store.get(IDB_KEY_CUSTOM);
          getReq.onsuccess = () => resolve((getReq.result as StoredCustomBg) || null);
          getReq.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
      db.close();
      if (val?.dataUrl) return val;
    }
  } catch {}

  try {
    const raw = window.localStorage.getItem(LS_FALLBACK_CUSTOM_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StoredCustomBg;
      if (parsed?.dataUrl) return parsed;
    }
  } catch {}
  return null;
}

async function saveCustomBgToStorage(record: StoredCustomBg): Promise<void> {
  let savedToIdb = false;
  try {
    const db = await openBgDatabase();
    if (db) {
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE, "readwrite");
          tx.objectStore(IDB_STORE).put(record, IDB_KEY_CUSTOM);
          tx.oncomplete = () => {
            savedToIdb = true;
            resolve();
          };
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
      db.close();
    }
  } catch {}

  if (!savedToIdb) {
    try {
      window.localStorage.setItem(LS_FALLBACK_CUSTOM_KEY, JSON.stringify(record));
    } catch {
      // Ignore quota errors; in-memory image still works for current session
    }
  }
}

async function deleteCustomBgFromStorage(): Promise<void> {
  try {
    const db = await openBgDatabase();
    if (db) {
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE, "readwrite");
          tx.objectStore(IDB_STORE).delete(IDB_KEY_CUSTOM);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
      db.close();
    }
  } catch {}
  try {
    window.localStorage.removeItem(LS_FALLBACK_CUSTOM_KEY);
  } catch {}
}

function readFileAsCompressedDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Dosya okunamadı."));
    reader.onload = () => {
      const rawUrl = typeof reader.result === "string" ? reader.result : "";
      if (!rawUrl) {
        reject(new Error("Görsel verisi boş."));
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          const maxW = 1280;
          const maxH = 720;
          let targetW = img.naturalWidth || 1280;
          let targetH = img.naturalHeight || 720;
          if (targetW > maxW || targetH > maxH) {
            const ratio = Math.min(maxW / targetW, maxH / targetH);
            targetW = Math.max(1, Math.round(targetW * ratio));
            targetH = Math.max(1, Math.round(targetH * ratio));
          }
          const canvas = document.createElement("canvas");
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(rawUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, targetW, targetH);
          resolve(canvas.toDataURL("image/jpeg", 0.88));
        } catch {
          resolve(rawUrl);
        }
      };
      img.onerror = () => reject(new Error("Görsel yüklenemedi."));
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

// ---- Procedural High-Definition Studio Preset Renderer ($0 CDN / Instant Load) ----

const presetPreviewCache: Partial<Record<VirtualBackgroundPresetId, string>> = {};

export function drawPresetBackground(
  ctx: CanvasRenderingContext2D,
  presetId: VirtualBackgroundPresetId,
  width: number,
  height: number
) {
  ctx.save();
  ctx.clearRect(0, 0, width, height);

  if (presetId === "library") {
    // Warm architectural study library with soft wood bookshelves and warm reading lamp bokeh
    const wallGrad = ctx.createLinearGradient(0, 0, width, height);
    wallGrad.addColorStop(0, "#231b15");
    wallGrad.addColorStop(0.5, "#32251c");
    wallGrad.addColorStop(1, "#19130f");
    ctx.fillStyle = wallGrad;
    ctx.fillRect(0, 0, width, height);

    // Warm desk lamp glow (left & upper-right)
    const lampGlow = ctx.createRadialGradient(
      width * 0.2,
      height * 0.25,
      width * 0.02,
      width * 0.2,
      height * 0.25,
      width * 0.52
    );
    lampGlow.addColorStop(0, "rgba(251, 191, 36, 0.30)");
    lampGlow.addColorStop(0.45, "rgba(217, 119, 6, 0.14)");
    lampGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = lampGlow;
    ctx.fillRect(0, 0, width, height);

    // Subtle bookshelf bays
    const shelves = 4;
    const shelfGap = height / (shelves + 0.35);
    const bookColors = [
      "#7c2d12",
      "#1e3a5f",
      "#365314",
      "#581c87",
      "#78350f",
      "#334155",
      "#881337",
      "#475569",
      "#92400e",
      "#1f2937",
    ];

    for (let s = 0; s < shelves; s++) {
      const shelfY = Math.round((s + 0.85) * shelfGap);
      // Shelf cavity shadow
      ctx.fillStyle = "rgba(10, 8, 6, 0.45)";
      ctx.fillRect(width * 0.04, shelfY - shelfGap * 0.72, width * 0.92, shelfGap * 0.72);

      // Books along the shelf
      let bx = width * 0.06;
      let idx = s * 13 + 3;
      while (bx < width * 0.92) {
        const bw = Math.max(12, Math.round(width * (0.014 + ((idx * 7) % 10) * 0.0014)));
        const bh = Math.round(shelfGap * (0.44 + ((idx * 11) % 7) * 0.036));
        const gap = (idx % 9 === 0) ? width * 0.035 : 2;
        if (bx + bw < width * 0.93) {
          ctx.fillStyle = bookColors[idx % bookColors.length];
          ctx.fillRect(bx, shelfY - bh, bw, bh);
          // Spine highlight
          ctx.fillStyle = "rgba(255, 245, 225, 0.12)";
          ctx.fillRect(bx + 2, shelfY - bh + 6, 2, bh - 12);
          ctx.fillStyle = "rgba(251, 191, 36, 0.22)";
          ctx.fillRect(bx + 2, shelfY - bh * 0.75, bw - 4, 2);
        }
        bx += bw + gap;
        idx++;
      }

      // Solid oak shelf plank
      const plankGrad = ctx.createLinearGradient(0, shelfY, 0, shelfY + 14);
      plankGrad.addColorStop(0, "#6b4423");
      plankGrad.addColorStop(0.5, "#4a2e17");
      plankGrad.addColorStop(1, "#2a180b");
      ctx.fillStyle = plankGrad;
      ctx.fillRect(width * 0.03, shelfY, width * 0.94, Math.max(8, Math.round(height * 0.02)));
    }

    // Vertical walnut pillars
    ctx.fillStyle = "#3a2313";
    const pillarW = Math.max(10, Math.round(width * 0.022));
    [0.03, 0.34, 0.66, 0.95].forEach((pos) => {
      ctx.fillRect(width * pos, 0, pillarW, height);
    });

    // Soft studio depth-of-field vignette
    const vignette = ctx.createRadialGradient(
      width * 0.5,
      height * 0.45,
      width * 0.15,
      width * 0.5,
      height * 0.5,
      width * 0.72
    );
    vignette.addColorStop(0, "rgba(255, 232, 194, 0.05)");
    vignette.addColorStop(1, "rgba(9, 7, 5, 0.58)");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);
  } else if (presetId === "nature") {
    // Serene golden-hour alpine vista: soft pastel sky, misty layered mountains, calm lake
    const skyGrad = ctx.createLinearGradient(0, 0, 0, height * 0.68);
    skyGrad.addColorStop(0, "#0f2942");
    skyGrad.addColorStop(0.38, "#1e4e68");
    skyGrad.addColorStop(0.72, "#6fa3a0");
    skyGrad.addColorStop(1, "#f2c68b");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, width, height);

    // Warm sun glow near horizon
    const sunGrad = ctx.createRadialGradient(
      width * 0.72,
      height * 0.46,
      width * 0.01,
      width * 0.72,
      height * 0.46,
      width * 0.38
    );
    sunGrad.addColorStop(0, "rgba(255, 244, 214, 0.85)");
    sunGrad.addColorStop(0.28, "rgba(253, 211, 145, 0.38)");
    sunGrad.addColorStop(1, "rgba(253, 211, 145, 0)");
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, width, height);

    // Distant mountain range
    ctx.fillStyle = "rgba(38, 70, 92, 0.65)";
    ctx.beginPath();
    ctx.moveTo(0, height * 0.66);
    ctx.lineTo(width * 0.16, height * 0.38);
    ctx.lineTo(width * 0.32, height * 0.52);
    ctx.lineTo(width * 0.52, height * 0.32);
    ctx.lineTo(width * 0.71, height * 0.48);
    ctx.lineTo(width * 0.88, height * 0.36);
    ctx.lineTo(width, height * 0.50);
    ctx.lineTo(width, height * 0.72);
    ctx.lineTo(0, height * 0.72);
    ctx.closePath();
    ctx.fill();

    // Midground misty evergreen ridge
    ctx.fillStyle = "rgba(22, 56, 58, 0.85)";
    ctx.beginPath();
    ctx.moveTo(0, height * 0.72);
    ctx.lineTo(width * 0.12, height * 0.52);
    ctx.lineTo(width * 0.28, height * 0.61);
    ctx.lineTo(width * 0.46, height * 0.49);
    ctx.lineTo(width * 0.64, height * 0.62);
    ctx.lineTo(width * 0.84, height * 0.51);
    ctx.lineTo(width, height * 0.60);
    ctx.lineTo(width, height * 0.74);
    ctx.lineTo(0, height * 0.74);
    ctx.closePath();
    ctx.fill();

    // Calm alpine lake reflection
    const lakeGrad = ctx.createLinearGradient(0, height * 0.66, 0, height);
    lakeGrad.addColorStop(0, "#2f5f6d");
    lakeGrad.addColorStop(0.45, "#193a47");
    lakeGrad.addColorStop(1, "#0c1f29");
    ctx.fillStyle = lakeGrad;
    ctx.fillRect(0, height * 0.66, width, height * 0.34);

    // Subtle sunlit water shimmer
    const shimmer = ctx.createLinearGradient(width * 0.55, height * 0.66, width * 0.88, height);
    shimmer.addColorStop(0, "rgba(253, 224, 168, 0.28)");
    shimmer.addColorStop(1, "rgba(253, 224, 168, 0)");
    ctx.fillStyle = shimmer;
    ctx.fillRect(width * 0.48, height * 0.66, width * 0.44, height * 0.34);

    // Foreground soft foliage bokeh circles
    const bokehSpots = [
      { x: 0.08, y: 0.84, r: 0.07, c: "rgba(16, 185, 129, 0.16)" },
      { x: 0.15, y: 0.92, r: 0.09, c: "rgba(6, 78, 59, 0.35)" },
      { x: 0.91, y: 0.85, r: 0.08, c: "rgba(52, 211, 153, 0.14)" },
      { x: 0.84, y: 0.94, r: 0.10, c: "rgba(6, 78, 59, 0.35)" },
    ];
    for (const spot of bokehSpots) {
      const g = ctx.createRadialGradient(
        width * spot.x,
        height * spot.y,
        0,
        width * spot.x,
        height * spot.y,
        width * spot.r
      );
      g.addColorStop(0, spot.c);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(width * spot.x, height * spot.y, width * spot.r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Modern minimalist architectural office: bright daylight window, slate/warm acoustic panels, soft greenery
    const roomGrad = ctx.createLinearGradient(0, 0, width, height);
    roomGrad.addColorStop(0, "#1e293b");
    roomGrad.addColorStop(0.45, "#283548");
    roomGrad.addColorStop(1, "#0f172a");
    ctx.fillStyle = roomGrad;
    ctx.fillRect(0, 0, width, height);

    // Architectural daylight window on right
    const winX = width * 0.56;
    const winY = height * 0.08;
    const winW = width * 0.38;
    const winH = height * 0.68;
    const winGrad = ctx.createLinearGradient(winX, winY, winX + winW, winY + winH);
    winGrad.addColorStop(0, "#e2e8f0");
    winGrad.addColorStop(0.55, "#cbd5e1");
    winGrad.addColorStop(1, "#94a3b8");
    ctx.fillStyle = winGrad;
    ctx.fillRect(winX, winY, winW, winH);

    // Subtle frosted window mullions
    ctx.strokeStyle = "rgba(30, 41, 59, 0.55)";
    ctx.lineWidth = Math.max(4, Math.round(width * 0.008));
    ctx.strokeRect(winX, winY, winW, winH);
    ctx.beginPath();
    ctx.moveTo(winX + winW / 2, winY);
    ctx.lineTo(winX + winW / 2, winY + winH);
    ctx.moveTo(winX, winY + winH * 0.52);
    ctx.lineTo(winX + winW, winY + winH * 0.52);
    ctx.stroke();

    // Soft daylight spill across room
    const lightSpill = ctx.createRadialGradient(
      winX + winW * 0.4,
      winY + winH * 0.4,
      width * 0.05,
      winX + winW * 0.2,
      winY + winH * 0.5,
      width * 0.68
    );
    lightSpill.addColorStop(0, "rgba(226, 232, 240, 0.22)");
    lightSpill.addColorStop(1, "rgba(15, 23, 42, 0)");
    ctx.fillStyle = lightSpill;
    ctx.fillRect(0, 0, width, height);

    // Warm oak acoustic wall slats on left
    const slatCount = 10;
    const slatStart = width * 0.05;
    const slatSpan = width * 0.34;
    const slatStep = slatSpan / slatCount;
    for (let i = 0; i < slatCount; i++) {
      ctx.fillStyle = "rgba(180, 130, 82, 0.32)";
      ctx.fillRect(slatStart + i * slatStep, height * 0.06, slatStep * 0.56, height * 0.72);
    }

    // Minimal framed geometric artwork
    const artX = width * 0.16;
    const artY = height * 0.18;
    const artW = width * 0.16;
    const artH = height * 0.34;
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(artX, artY, artW, artH);
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = Math.max(3, Math.round(width * 0.005));
    ctx.strokeRect(artX, artY, artW, artH);
    ctx.fillStyle = "#6366f1";
    ctx.beginPath();
    ctx.arc(artX + artW * 0.5, artY + artH * 0.44, artW * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(artX + artW * 0.24, artY + artH * 0.74, artW * 0.52, Math.max(3, height * 0.01));

    // Credenza desk surface at bottom
    const deskGrad = ctx.createLinearGradient(0, height * 0.78, 0, height);
    deskGrad.addColorStop(0, "#334155");
    deskGrad.addColorStop(1, "#0f172a");
    ctx.fillStyle = deskGrad;
    ctx.fillRect(0, height * 0.78, width, height * 0.22);

    // Potted indoor plant silhouette (bottom-left)
    ctx.fillStyle = "rgba(16, 185, 129, 0.26)";
    ctx.beginPath();
    ctx.ellipse(width * 0.11, height * 0.72, width * 0.055, height * 0.11, -0.35, 0, Math.PI * 2);
    ctx.ellipse(width * 0.07, height * 0.76, width * 0.045, height * 0.09, -0.75, 0, Math.PI * 2);
    ctx.ellipse(width * 0.15, height * 0.76, width * 0.045, height * 0.085, 0.4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function getPresetPreviewDataUrl(presetId: VirtualBackgroundPresetId): string {
  if (typeof document === "undefined") return "";
  if (presetPreviewCache[presetId]) return presetPreviewCache[presetId]!;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 180;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      drawPresetBackground(ctx, presetId, 320, 180);
      const url = canvas.toDataURL("image/jpeg", 0.85);
      presetPreviewCache[presetId] = url;
      return url;
    }
  } catch {}
  return "";
}

// ---- MediaPipe Singleton Lazy Loader ($0 client-side AI) ----

type MediaPipeImageSegmenter = {
  segmentForVideo: (
    videoFrame: HTMLVideoElement,
    timestamp: number
  ) => {
    confidenceMasks?: Array<{
      width: number;
      height: number;
      getAsFloat32Array: () => Float32Array;
      close?: () => void;
    }>;
    close?: () => void;
  };
  getLabels?: () => string[];
  close?: () => void;
};

let sharedSegmenterPromise: Promise<{
  segmenter: MediaPipeImageSegmenter;
  personMaskIndex: number;
  invertSingleMask: boolean;
}> | null = null;

async function getOrCreateImageSegmenter() {
  if (sharedSegmenterPromise) return sharedSegmenterPromise;

  sharedSegmenterPromise = (async () => {
    const visionModule = await import("@mediapipe/tasks-vision");
    const { FilesetResolver, ImageSegmenter } = visionModule;
    const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);

    let segmenter: MediaPipeImageSegmenter;
    try {
      segmenter = (await ImageSegmenter.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: SELFIE_SEGMENTER_MODEL_URL,
          delegate: "GPU",
        },
        runningMode: "VIDEO",
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      })) as unknown as MediaPipeImageSegmenter;
    } catch {
      // Fallback to CPU delegate when WebGL2/GPU delegate is unavailable
      segmenter = (await ImageSegmenter.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: SELFIE_SEGMENTER_MODEL_URL,
          delegate: "CPU",
        },
        runningMode: "VIDEO",
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      })) as unknown as MediaPipeImageSegmenter;
    }

    let personMaskIndex = 1;
    let invertSingleMask = false;
    try {
      const labels = (segmenter.getLabels?.() || []).map((l) => String(l).toLowerCase());
      if (labels.length > 0) {
        const idx = labels.findIndex((l) => l.includes("person") || l.includes("selfie"));
        if (idx >= 0) {
          personMaskIndex = idx;
        } else if (labels.length === 1 && labels[0].includes("background")) {
          personMaskIndex = 0;
          invertSingleMask = true;
        }
      }
    } catch {}

    return { segmenter, personMaskIndex, invertSingleMask };
  })().catch((err) => {
    sharedSegmenterPromise = null;
    throw err;
  });

  return sharedSegmenterPromise;
}

function detectLowPowerOrMobileDevice(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  const uaMobile = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const lowCores =
    typeof navigator.hardwareConcurrency === "number" &&
    navigator.hardwareConcurrency > 0 &&
    navigator.hardwareConcurrency <= 4;
  return uaMobile || lowCores || window.innerWidth < 768;
}

function checkBrowserSupport(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return true;
  try {
    const testCanvas = document.createElement("canvas");
    const hasCapture = typeof testCanvas.captureStream === "function";
    const has2d = Boolean(testCanvas.getContext("2d"));
    return hasCapture && has2d;
  } catch {
    return false;
  }
}

// ---- LiveKit TrackProcessor Implementation ----

class ClientVirtualBackgroundProcessor
  implements TrackProcessor<Track.Kind.Video, VideoProcessorOptions>
{
  name = "vocaship-virtual-background";
  processedTrack?: MediaStreamTrack;

  private config: VirtualBackgroundConfig;
  private onFatalError?: (message: string) => void;

  private sourceVideo: HTMLVideoElement | null = null;
  private outputCanvas: HTMLCanvasElement | null = null;
  private outputCtx: CanvasRenderingContext2D | null = null;
  private personCanvas: HTMLCanvasElement | null = null;
  private personCtx: CanvasRenderingContext2D | null = null;
  private maskCanvas: HTMLCanvasElement | null = null;
  private maskCtx: CanvasRenderingContext2D | null = null;
  private maskImageData: ImageData | null = null;

  private presetCanvasCache = new Map<string, HTMLCanvasElement>();
  private customImg: HTMLImageElement | null = null;
  private customImgUrlLoaded: string | null = null;

  private segmenter: MediaPipeImageSegmenter | null = null;
  private personMaskIndex = 1;
  private invertSingleMask = false;

  private running = false;
  private rafId: number | null = null;
  private bgTimerId: ReturnType<typeof setTimeout> | null = null;
  private lastRenderTime = 0;
  private lastVideoTimestamp = 0;
  private targetFps = 24;

  constructor(
    initialConfig: VirtualBackgroundConfig,
    onFatalError?: (message: string) => void
  ) {
    this.config = { ...initialConfig };
    this.onFatalError = onFatalError;
    this.targetFps = detectLowPowerOrMobileDevice() ? 24 : 28;
    if (initialConfig.customImageUrl) {
      this.loadCustomImage(initialConfig.customImageUrl);
    }
  }

  updateConfig(next: VirtualBackgroundConfig) {
    this.config = { ...next };
    if (next.customImageUrl && next.customImageUrl !== this.customImgUrlLoaded) {
      this.loadCustomImage(next.customImageUrl);
    } else if (!next.customImageUrl) {
      this.customImg = null;
      this.customImgUrlLoaded = null;
    }
  }

  private loadCustomImage(url: string) {
    this.customImgUrlLoaded = url;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (this.customImgUrlLoaded === url) {
        this.customImg = img;
      }
    };
    img.onerror = () => {
      if (this.customImgUrlLoaded === url) {
        this.customImg = null;
      }
    };
    img.src = url;
  }

  private getPresetCanvas(presetId: VirtualBackgroundPresetId, w: number, h: number) {
    const key = `${presetId}_${w}x${h}`;
    const existing = this.presetCanvasCache.get(key);
    if (existing) return existing;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    if (ctx) {
      drawPresetBackground(ctx, presetId, w, h);
    }
    this.presetCanvasCache.set(key, c);
    return c;
  }

  async init(opts: VideoProcessorOptions): Promise<void> {
    await this.setupPipeline(opts.track);
  }

  async restart(opts: VideoProcessorOptions): Promise<void> {
    this.stopLoopOnly();
    await this.setupPipeline(opts.track);
  }

  private async setupPipeline(sourceTrack: MediaStreamTrack): Promise<void> {
    const { segmenter, personMaskIndex, invertSingleMask } =
      await getOrCreateImageSegmenter();
    this.segmenter = segmenter;
    this.personMaskIndex = personMaskIndex;
    this.invertSingleMask = invertSingleMask;

    const settings = sourceTrack.getSettings?.() || {};
    const lowPower = detectLowPowerOrMobileDevice();
    const maxW = lowPower ? 640 : 1280;
    const maxH = lowPower ? 480 : 720;

    let rawW = Number(settings.width) || maxW;
    let rawH = Number(settings.height) || maxH;
    const ratio = Math.min(1, maxW / rawW, maxH / rawH);
    const outW = Math.max(320, Math.round((rawW * ratio) / 2) * 2);
    const outH = Math.max(180, Math.round((rawH * ratio) / 2) * 2);

    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.srcObject = new MediaStream([sourceTrack]);
    try {
      await video.play();
    } catch {
      // Wait briefly for metadata if autoplay requires readiness
    }
    this.sourceVideo = video;

    const outCanvas = document.createElement("canvas");
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext("2d", { alpha: false });
    if (!outCtx) {
      throw new Error("Canvas 2D bağlamı oluşturulamadı.");
    }

    const personCanvas = document.createElement("canvas");
    personCanvas.width = outW;
    personCanvas.height = outH;
    const personCtx = personCanvas.getContext("2d");

    const maskCanvas = document.createElement("canvas");
    maskCanvas.width = 256;
    maskCanvas.height = 256;
    const maskCtx = maskCanvas.getContext("2d");

    this.outputCanvas = outCanvas;
    this.outputCtx = outCtx;
    this.personCanvas = personCanvas;
    this.personCtx = personCtx;
    this.maskCanvas = maskCanvas;
    this.maskCtx = maskCtx;
    this.maskImageData = null;

    // Paint initial frame so captureStream immediately delivers valid frames
    outCtx.fillStyle = "#0f172a";
    outCtx.fillRect(0, 0, outW, outH);

    const stream = outCanvas.captureStream(this.targetFps);
    const videoTrack = stream.getVideoTracks()[0];
    if (!videoTrack) {
      throw new Error("Sanal arka plan video akışı oluşturulamadı.");
    }
    this.processedTrack = videoTrack;

    this.running = true;
    this.lastRenderTime = 0;
    this.scheduleNextFrame();
  }

  private scheduleNextFrame() {
    if (!this.running) return;
    if (typeof document !== "undefined" && document.hidden) {
      this.bgTimerId = setTimeout(() => {
        this.bgTimerId = null;
        this.renderFrame();
      }, 80);
    } else {
      this.rafId = requestAnimationFrame(() => {
        this.rafId = null;
        this.renderFrame();
      });
    }
  }

  private renderFrame() {
    if (!this.running) return;
    const now = performance.now();
    const minInterval = 1000 / this.targetFps;

    if (now - this.lastRenderTime >= minInterval * 0.92) {
      this.lastRenderTime = now;
      try {
        this.processSingleFrame(now);
      } catch (err) {
        console.warn("[VirtualBackground] Kare işleme hatası:", err);
        this.onFatalError?.(
          "Sanal arka plan işlenirken bir tarayıcı hatası oluştu; orijinal kameraya dönülüyor."
        );
        this.stopLoopOnly();
        return;
      }
    }

    this.scheduleNextFrame();
  }

  private processSingleFrame(nowMs: number) {
    const video = this.sourceVideo;
    const outCanvas = this.outputCanvas;
    const outCtx = this.outputCtx;
    const personCanvas = this.personCanvas;
    const personCtx = this.personCtx;
    const maskCanvas = this.maskCanvas;
    const maskCtx = this.maskCtx;
    const segmenter = this.segmenter;

    if (!video || !outCanvas || !outCtx || !personCanvas || !personCtx || !maskCanvas || !maskCtx) {
      return;
    }
    if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      return;
    }

    // Keep output dimensions synchronized with video aspect ratio within cap
    const lowPower = detectLowPowerOrMobileDevice();
    const maxW = lowPower ? 640 : 1280;
    const maxH = lowPower ? 480 : 720;
    const ratio = Math.min(1, maxW / video.videoWidth, maxH / video.videoHeight);
    const desiredW = Math.max(320, Math.round((video.videoWidth * ratio) / 2) * 2);
    const desiredH = Math.max(180, Math.round((video.videoHeight * ratio) / 2) * 2);

    if (outCanvas.width !== desiredW || outCanvas.height !== desiredH) {
      outCanvas.width = desiredW;
      outCanvas.height = desiredH;
      personCanvas.width = desiredW;
      personCanvas.height = desiredH;
      this.presetCanvasCache.clear();
    }

    const w = outCanvas.width;
    const h = outCanvas.height;
    const cfg = this.config;

    if (cfg.mode === "none" || !segmenter) {
      outCtx.filter = "none";
      outCtx.drawImage(video, 0, 0, w, h);
      return;
    }

    // Strictly monotonic timestamp required by MediaPipe VIDEO mode
    const ts = nowMs > this.lastVideoTimestamp ? nowMs : this.lastVideoTimestamp + 1;
    this.lastVideoTimestamp = ts;

    const result = segmenter.segmentForVideo(video, ts);
    try {
      const masks = result?.confidenceMasks;
      if (!masks || masks.length === 0) {
        outCtx.filter = "none";
        outCtx.drawImage(video, 0, 0, w, h);
        return;
      }

      const maskObj =
        masks.length > this.personMaskIndex ? masks[this.personMaskIndex] : masks[0];
      const maskW = maskObj.width;
      const maskH = maskObj.height;
      const maskData = maskObj.getAsFloat32Array();
      const shouldInvert = masks.length === 1 && this.invertSingleMask;

      if (maskCanvas.width !== maskW || maskCanvas.height !== maskH) {
        maskCanvas.width = maskW;
        maskCanvas.height = maskH;
        this.maskImageData = null;
      }
      if (!this.maskImageData) {
        this.maskImageData = maskCtx.createImageData(maskW, maskH);
      }

      const imgBytes = this.maskImageData.data;
      const blendNorm = Math.max(0, Math.min(1, cfg.blendStrength / 100));
      // Smoothstep edge softness controlled by blendStrength (0 = tighter edge, 100 = softer/more natural)
      const edgeLow = 0.25 + (1 - blendNorm) * 0.16;
      const edgeHigh = 0.72 - (1 - blendNorm) * 0.14;
      const invSpan = 1 / Math.max(0.05, edgeHigh - edgeLow);

      const len = maskData.length;
      for (let i = 0; i < len; i++) {
        let conf = maskData[i];
        if (shouldInvert) conf = 1 - conf;
        let alpha: number;
        if (conf <= edgeLow) {
          alpha = 0;
        } else if (conf >= edgeHigh) {
          alpha = 255;
        } else {
          const t = (conf - edgeLow) * invSpan;
          // Hermite smoothstep for clean, natural hair/shoulder edges
          const smooth = t * t * (3 - 2 * t);
          alpha = Math.round(smooth * 255);
        }
        const offset = i * 4;
        imgBytes[offset] = 255;
        imgBytes[offset + 1] = 255;
        imgBytes[offset + 2] = 255;
        imgBytes[offset + 3] = alpha;
      }
      maskCtx.putImageData(this.maskImageData, 0, 0);

      // 1) Draw background layer onto outputCanvas
      this.drawBackgroundLayer(outCtx, video, w, h, cfg);

      // 2) Cut out foreground person onto personCanvas with soft edge feathering
      personCtx.save();
      personCtx.globalCompositeOperation = "source-over";
      personCtx.clearRect(0, 0, w, h);
      const featherPx = (1.5 + blendNorm * 3.5).toFixed(1);
      personCtx.filter = `blur(${featherPx}px)`;
      personCtx.drawImage(maskCanvas, 0, 0, w, h);
      personCtx.filter = "none";
      personCtx.globalCompositeOperation = "source-in";
      personCtx.drawImage(video, 0, 0, w, h);
      personCtx.restore();

      // 3) Composite person cleanly over the virtual background
      outCtx.save();
      outCtx.filter = "none";
      outCtx.drawImage(personCanvas, 0, 0, w, h);
      outCtx.restore();
    } finally {
      try {
        result?.close?.();
      } catch {}
    }
  }

  private drawBackgroundLayer(
    ctx: CanvasRenderingContext2D,
    video: HTMLVideoElement,
    w: number,
    h: number,
    cfg: VirtualBackgroundConfig
  ) {
    ctx.save();
    if (cfg.mode === "blur") {
      // Blend strength controls blur intensity smoothly around 12px default (6px - 20px)
      const blurPx = Math.max(4, Math.round(6 + (cfg.blendStrength / 100) * 14));
      ctx.filter = `blur(${blurPx}px)`;
      // Slight overscan (4%) hides dark edge borders produced by canvas CSS blur filter
      const padX = Math.round(w * 0.03);
      const padY = Math.round(h * 0.03);
      ctx.drawImage(video, -padX, -padY, w + padX * 2, h + padY * 2);
      ctx.filter = "none";
    } else if (cfg.mode === "custom" && this.customImg && this.customImg.complete && this.customImg.naturalWidth > 0) {
      const img = this.customImg;
      const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
      const drawW = img.naturalWidth * scale;
      const drawH = img.naturalHeight * scale;
      const dx = (w - drawW) / 2;
      const dy = (h - drawH) / 2;
      const subtleDepthBlur = cfg.blendStrength >= 75 ? Math.round(((cfg.blendStrength - 70) / 30) * 3) : 0;
      ctx.filter = subtleDepthBlur > 0 ? `blur(${subtleDepthBlur}px)` : "none";
      ctx.drawImage(img, dx, dy, drawW, drawH);
      ctx.filter = "none";
    } else {
      const presetCanvas = this.getPresetCanvas(cfg.presetId, w, h);
      const subtleDepthBlur = cfg.blendStrength >= 75 ? Math.round(((cfg.blendStrength - 70) / 30) * 2.5) : 0;
      ctx.filter = subtleDepthBlur > 0 ? `blur(${subtleDepthBlur}px)` : "none";
      ctx.drawImage(presetCanvas, 0, 0, w, h);
      ctx.filter = "none";
    }
    ctx.restore();
  }

  private stopLoopOnly() {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.bgTimerId !== null) {
      clearTimeout(this.bgTimerId);
      this.bgTimerId = null;
    }
  }

  async destroy(): Promise<void> {
    this.stopLoopOnly();
    try {
      this.processedTrack?.stop();
    } catch {}
    this.processedTrack = undefined;

    if (this.sourceVideo) {
      try {
        this.sourceVideo.pause();
        this.sourceVideo.srcObject = null;
      } catch {}
      this.sourceVideo = null;
    }
    this.presetCanvasCache.clear();
    this.maskImageData = null;
  }
}

// ---- React Hook ----

export function useVirtualBackground({
  room,
  localParticipant,
  isCameraEnabled,
}: UseVirtualBackgroundOptions): UseVirtualBackgroundResult {
  // Always start disabled ("none") by default to protect mobile & desktop CPU until chosen
  const [mode, setModeState] = useState<VirtualBackgroundMode>("none");
  const [presetId, setPresetIdState] = useState<VirtualBackgroundPresetId>("library");
  const [customImageUrl, setCustomImageUrl] = useState<string | null>(null);
  const [customImageName, setCustomImageName] = useState<string | null>(null);
  const [blendStrength, setBlendStrengthState] = useState<number>(65);
  const [isLoadingModel, setIsLoadingModel] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isSupported, setIsSupported] = useState<boolean>(true);
  const [trackSyncNonce, setTrackSyncNonce] = useState<number>(0);

  const processorRef = useRef<ClientVirtualBackgroundProcessor | null>(null);
  const attachedTrackSidRef = useRef<string | null>(null);
  const configRef = useRef<VirtualBackgroundConfig>({
    mode: "none",
    presetId: "library",
    customImageUrl: null,
    blendStrength: 65,
  });

  configRef.current = {
    mode,
    presetId,
    customImageUrl,
    blendStrength,
  };

  useEffect(() => {
    setIsSupported(checkBrowserSupport());
    let active = true;
    void loadSavedCustomBg().then((saved) => {
      if (active && saved?.dataUrl) {
        setCustomImageUrl(saved.dataUrl);
        setCustomImageName(saved.name || "custom-background.jpg");
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Watch LiveKit local camera publish/unpublish so turning camera off/on re-attaches cleanly
  useEffect(() => {
    if (!room) return;
    const handleTrackPublished = (pub: { source?: Track.Source }) => {
      if (pub?.source === Track.Source.Camera) {
        setTrackSyncNonce((n) => n + 1);
      }
    };
    const handleTrackUnpublished = (pub: { source?: Track.Source }) => {
      if (pub?.source === Track.Source.Camera) {
        attachedTrackSidRef.current = null;
        processorRef.current = null;
      }
    };
    room.on(RoomEvent.LocalTrackPublished, handleTrackPublished);
    room.on(RoomEvent.LocalTrackUnpublished, handleTrackUnpublished);
    return () => {
      room.off(RoomEvent.LocalTrackPublished, handleTrackPublished);
      room.off(RoomEvent.LocalTrackUnpublished, handleTrackUnpublished);
    };
  }, [room]);

  // Live-update running processor when user adjusts slider, switches preset, or changes custom image
  useEffect(() => {
    if (processorRef.current && mode !== "none") {
      processorRef.current.updateConfig({
        mode,
        presetId,
        customImageUrl,
        blendStrength,
      });
    }
  }, [mode, presetId, customImageUrl, blendStrength]);

  // Attach or detach LiveKit TrackProcessor when mode or camera track changes
  useEffect(() => {
    const lp = localParticipant || room?.localParticipant;
    if (!lp) return;

    const camPub = lp.getTrackPublication(Track.Source.Camera);
    const localVideoTrack = camPub?.videoTrack as LocalVideoTrack | undefined;

    let cancelled = false;

    const syncProcessor = async () => {
      if (mode === "none" || !isCameraEnabled || !localVideoTrack) {
        if (localVideoTrack && localVideoTrack.getProcessor?.()) {
          try {
            await localVideoTrack.stopProcessor();
          } catch {}
        }
        processorRef.current = null;
        attachedTrackSidRef.current = null;
        setIsLoadingModel(false);
        return;
      }

      if (!checkBrowserSupport()) {
        setError(
          "Tarayıcınız sanal arka plan (Canvas CaptureStream) özelliğini desteklemiyor. Orijinal kamera kullanılıyor."
        );
        setModeState("none");
        return;
      }

      const trackSid =
        camPub?.trackSid || localVideoTrack.mediaStreamTrack?.id || "cam";

      // If processor is already attached to this exact camera track, just update config
      if (
        processorRef.current &&
        attachedTrackSidRef.current === trackSid &&
        localVideoTrack.getProcessor?.() === processorRef.current
      ) {
        processorRef.current.updateConfig(configRef.current);
        return;
      }

      setIsLoadingModel(true);
      setError(null);

      try {
        const processor = new ClientVirtualBackgroundProcessor(
          configRef.current,
          (fatalMsg) => {
            setError(fatalMsg);
            setModeState("none");
          }
        );

        await localVideoTrack.setProcessor(processor, true);
        if (cancelled) {
          try {
            if (localVideoTrack.getProcessor?.() === processor) {
              await localVideoTrack.stopProcessor();
            } else {
              await processor.destroy();
            }
          } catch {}
          return;
        }
        processorRef.current = processor;
        attachedTrackSidRef.current = trackSid;
      } catch (err: any) {
        console.warn("[VirtualBackground] Başlatma hatası:", err);
        if (!cancelled) {
          setError(
            "Sanal arka plan AI modeli başlatılamadı (WebGL/CDN kısıtı). Orijinal kamera akışı kesintisiz devam ediyor."
          );
          setModeState("none");
          processorRef.current = null;
          attachedTrackSidRef.current = null;
        }
      } finally {
        if (!cancelled) {
          setIsLoadingModel(false);
        }
      }
    };

    void syncProcessor();

    return () => {
      cancelled = true;
    };
  }, [room, localParticipant, isCameraEnabled, mode, trackSyncNonce]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      const lp = localParticipant || room?.localParticipant;
      const camPub = lp?.getTrackPublication(Track.Source.Camera);
      const localVideoTrack = camPub?.videoTrack as LocalVideoTrack | undefined;
      if (localVideoTrack && localVideoTrack.getProcessor?.()) {
        void localVideoTrack.stopProcessor().catch(() => {});
      }
      if (processorRef.current) {
        void processorRef.current.destroy().catch(() => {});
        processorRef.current = null;
      }
    };
  }, [room, localParticipant]);

  const setMode = useCallback((nextMode: VirtualBackgroundMode) => {
    setError(null);
    setModeState(nextMode);
  }, []);

  const selectPreset = useCallback((nextPreset: VirtualBackgroundPresetId) => {
    setError(null);
    setPresetIdState(nextPreset);
    setModeState("preset");
  }, []);

  const setBlendStrength = useCallback((value: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(value)));
    setBlendStrengthState(clamped);
  }, []);

  const uploadCustomBackground = useCallback(async (file: File) => {
    setError(null);
    const allowed = ["image/png", "image/jpeg", "image/webp"];
    if (!allowed.includes(file.type)) {
      const msg = "Lütfen yalnızca PNG, JPG veya WebP görsel yükleyin.";
      setError(msg);
      return { ok: false, error: msg };
    }
    if (file.size > MAX_CUSTOM_FILE_BYTES) {
      const msg = "Görsel boyutu en fazla 5 MB olabilir.";
      setError(msg);
      return { ok: false, error: msg };
    }

    try {
      const dataUrl = await readFileAsCompressedDataUrl(file);
      setCustomImageUrl(dataUrl);
      setCustomImageName(file.name);
      setModeState("custom");
      await saveCustomBgToStorage({
        dataUrl,
        name: file.name,
        updatedAt: Date.now(),
      });
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || "Görsel yüklenirken bir sorun oluştu.";
      setError(msg);
      return { ok: false, error: msg };
    }
  }, []);

  const removeCustomBackground = useCallback(async () => {
    setCustomImageUrl(null);
    setCustomImageName(null);
    setModeState((prev) => (prev === "custom" ? "none" : prev));
    await deleteCustomBgFromStorage();
  }, []);

  const clearBackground = useCallback(() => {
    setError(null);
    setModeState("none");
  }, []);

  const cycleBackground = useCallback(() => {
    setError(null);
    const sequence: Array<
      | { mode: "blur" }
      | { mode: "preset"; presetId: VirtualBackgroundPresetId }
      | { mode: "custom" }
    > = [
      { mode: "blur" },
      { mode: "preset", presetId: "library" },
      { mode: "preset", presetId: "nature" },
      { mode: "preset", presetId: "office" },
      ...(customImageUrl ? [{ mode: "custom" as const }] : []),
    ];

    const currentIdx = sequence.findIndex((item) => {
      if (item.mode !== mode) return false;
      if (item.mode === "preset") return item.presetId === presetId;
      return true;
    });
    const nextItem = sequence[(currentIdx + 1) % sequence.length];
    if (nextItem.mode === "preset") {
      setPresetIdState(nextItem.presetId);
      setModeState("preset");
    } else {
      setModeState(nextItem.mode);
    }
  }, [mode, presetId, customImageUrl]);

  const clearError = useCallback(() => setError(null), []);

  return {
    mode,
    presetId,
    customImageUrl,
    customImageName,
    blendStrength,
    isLoadingModel,
    isSupported,
    isActive: mode !== "none",
    error,
    setMode,
    selectPreset,
    setBlendStrength,
    uploadCustomBackground,
    removeCustomBackground,
    clearBackground,
    cycleBackground,
    clearError,
  };
}
