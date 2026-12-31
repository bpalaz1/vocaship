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
export type VirtualBackgroundPresetId =
  | "mountain-lake"
  | "pine-forest"
  | "sunset-sea"
  | "autumn-park"
  | "snow-peaks"
  | "library"
  | "modern-office"
  | "minimal-classroom";

export interface VirtualBgPresetOption {
  id: "none" | "blur" | VirtualBackgroundPresetId;
  kind: "none" | "blur" | "preset";
  labelKey: string;
  fallbackLabel: string;
  imagePath?: string;
}

export const VIRTUAL_BG_PRESETS: VirtualBgPresetOption[] = [
  { id: "none", kind: "none", labelKey: "vbg_preset_original", fallbackLabel: "Orijinal (Kamera)" },
  { id: "blur", kind: "blur", labelKey: "vbg_preset_blur", fallbackLabel: "Hafif Bulanık (Blur)" },
  {
    id: "mountain-lake",
    kind: "preset",
    labelKey: "vbg_preset_mountain_lake",
    fallbackLabel: "Dağ & Göl Manzarası",
    imagePath: "/backgrounds/mountain-lake.jpg",
  },
  {
    id: "pine-forest",
    kind: "preset",
    labelKey: "vbg_preset_pine_forest",
    fallbackLabel: "Çam Ormanı",
    imagePath: "/backgrounds/pine-forest.jpg",
  },
  {
    id: "sunset-sea",
    kind: "preset",
    labelKey: "vbg_preset_sunset_sea",
    fallbackLabel: "Deniz & Gün Batımı",
    imagePath: "/backgrounds/sunset-sea.jpg",
  },
  {
    id: "autumn-park",
    kind: "preset",
    labelKey: "vbg_preset_autumn_park",
    fallbackLabel: "Sonbahar Parkı",
    imagePath: "/backgrounds/autumn-park.jpg",
  },
  {
    id: "snow-peaks",
    kind: "preset",
    labelKey: "vbg_preset_snow_peaks",
    fallbackLabel: "Karlı Zirveler",
    imagePath: "/backgrounds/snow-peaks.jpg",
  },
  {
    id: "library",
    kind: "preset",
    labelKey: "vbg_preset_library",
    fallbackLabel: "Sade Kütüphane",
    imagePath: "/backgrounds/library.jpg",
  },
  {
    id: "modern-office",
    kind: "preset",
    labelKey: "vbg_preset_modern_office",
    fallbackLabel: "Modern Ofis",
    imagePath: "/backgrounds/modern-office.jpg",
  },
  {
    id: "minimal-classroom",
    kind: "preset",
    labelKey: "vbg_preset_minimal_classroom",
    fallbackLabel: "Minimal Sınıf",
    imagePath: "/backgrounds/minimal-classroom.jpg",
  },
];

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
  applySettings: (next: {
    mode: VirtualBackgroundMode;
    presetId: VirtualBackgroundPresetId;
    blendStrength: number;
    customImageUrl?: string | null;
    customImageName?: string | null;
  }) => void;
  uploadCustomBackground: (
    file: File,
    options?: { activate?: boolean }
  ) => Promise<{ ok: boolean; error?: string; dataUrl?: string; name?: string }>;
  removeCustomBackground: () => Promise<void>;
  clearBackground: () => void;
  cycleBackground: () => void;
  clearError: () => void;
}

const LOCAL_MEDIAPIPE_WASM_URL = "/mediapipe/wasm";
const LOCAL_SELFIE_SEGMENTER_MODEL_URL = "/mediapipe/selfie_segmenter.tflite";
const MEDIAPIPE_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm";
const SELFIE_SEGMENTER_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite";

const IDB_NAME = "vocaship_virtual_bg_db";
const IDB_STORE = "backgrounds";
const IDB_KEY_CUSTOM = "custom_bg_v1";
const LS_FALLBACK_CUSTOM_KEY = "vocaship_vbg_custom_v1";
const LS_SETTINGS_KEY = "vocaship_virtual_bg_settings";
const MAX_CUSTOM_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

interface StoredVirtualBgSettings {
  mode: VirtualBackgroundMode;
  presetId: VirtualBackgroundPresetId;
  blendStrength: number;
}

function loadSavedBgSettings(): StoredVirtualBgSettings | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LS_SETTINGS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredVirtualBgSettings>;
    const validModes: VirtualBackgroundMode[] = ["none", "blur", "preset", "custom"];
    const mode = validModes.includes(parsed.mode as VirtualBackgroundMode)
      ? (parsed.mode as VirtualBackgroundMode)
      : "none";
    const presetId = VIRTUAL_BACKGROUND_PRESET_IDS.includes(
      parsed.presetId as VirtualBackgroundPresetId
    )
      ? (parsed.presetId as VirtualBackgroundPresetId)
      : "mountain-lake";
    const blendStrength =
      typeof parsed.blendStrength === "number" && Number.isFinite(parsed.blendStrength)
        ? Math.max(0, Math.min(100, Math.round(parsed.blendStrength)))
        : 65;
    return { mode, presetId, blendStrength };
  } catch {
    return null;
  }
}

function saveBgSettings(settings: StoredVirtualBgSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LS_SETTINGS_KEY, JSON.stringify(settings));
  } catch {}
}

export const VIRTUAL_BACKGROUND_PRESET_IDS: VirtualBackgroundPresetId[] = [
  "mountain-lake",
  "pine-forest",
  "sunset-sea",
  "autumn-park",
  "snow-peaks",
  "library",
  "modern-office",
  "minimal-classroom",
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

// ---- Procedural High-Definition Landscape & Studio Preset Renderer + Lazy Image Cache ($0 Cost) ----

const presetPreviewCache: Partial<Record<VirtualBackgroundPresetId, string>> = {};
const presetHtmlImageCache = new Map<string, HTMLImageElement>();
const presetExternalAttempted = new Set<string>();

export function getOrLazyLoadPresetImage(
  presetId: VirtualBackgroundPresetId,
  onReady?: () => void
): HTMLImageElement | null {
  if (typeof window === "undefined" || typeof document === "undefined") return null;
  const cached = presetHtmlImageCache.get(presetId);
  if (cached && cached.complete && cached.naturalWidth > 0) {
    return cached;
  }

  // 1. Öncelik: public/backgrounds/{presetId}.jpg gerçek 1280×720 fotoğrafını doğrudan yükle
  if (!presetExternalAttempted.has(presetId)) {
    presetExternalAttempted.add(presetId);
    const presetMeta = VIRTUAL_BG_PRESETS.find((p) => p.id === presetId);
    if (presetMeta?.imagePath) {
      const realImg = new Image();
      realImg.crossOrigin = "anonymous";
      realImg.onload = () => {
        if (realImg.naturalWidth > 0) {
          presetHtmlImageCache.set(presetId, realImg);
          onReady?.();
        }
      };
      realImg.onerror = () => {
        // Kırık/erişilemeyen görsel olursa yerel Canvas fallback devreye girer
        try {
          const c = document.createElement("canvas");
          c.width = 1280;
          c.height = 720;
          const ctx = c.getContext("2d");
          if (ctx) {
            drawPresetBackground(ctx, presetId, 1280, 720);
            const fallbackImg = new Image();
            fallbackImg.onload = () => onReady?.();
            fallbackImg.src = c.toDataURL("image/jpeg", 0.9);
            presetHtmlImageCache.set(presetId, fallbackImg);
          }
        } catch {}
      };
      realImg.src = presetMeta.imagePath;
      presetHtmlImageCache.set(presetId, realImg);
    }
  }

  return presetHtmlImageCache.get(presetId) || null;
}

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

    const shelves = 4;
    const shelfGap = height / (shelves + 0.35);
    const bookColors = [
      "#7c2d12", "#1e3a5f", "#365314", "#581c87", "#78350f",
      "#334155", "#881337", "#475569", "#92400e", "#1f2937",
    ];

    for (let s = 0; s < shelves; s++) {
      const shelfY = Math.round((s + 0.85) * shelfGap);
      ctx.fillStyle = "rgba(10, 8, 6, 0.45)";
      ctx.fillRect(width * 0.04, shelfY - shelfGap * 0.72, width * 0.92, shelfGap * 0.72);

      let bx = width * 0.06;
      let idx = s * 13 + 3;
      while (bx < width * 0.92) {
        const bw = Math.max(10, Math.round(width * (0.014 + ((idx * 7) % 10) * 0.0014)));
        const bh = Math.round(shelfGap * (0.44 + ((idx * 11) % 7) * 0.036));
        const gap = idx % 9 === 0 ? width * 0.035 : 2;
        if (bx + bw < width * 0.93) {
          ctx.fillStyle = bookColors[idx % bookColors.length];
          ctx.fillRect(bx, shelfY - bh, bw, bh);
          ctx.fillStyle = "rgba(255, 245, 225, 0.12)";
          ctx.fillRect(bx + 2, shelfY - bh + 6, 2, bh - 12);
          ctx.fillStyle = "rgba(251, 191, 36, 0.22)";
          ctx.fillRect(bx + 2, shelfY - bh * 0.75, bw - 4, 2);
        }
        bx += bw + gap;
        idx++;
      }

      const plankGrad = ctx.createLinearGradient(0, shelfY, 0, shelfY + 14);
      plankGrad.addColorStop(0, "#6b4423");
      plankGrad.addColorStop(0.5, "#4a2e17");
      plankGrad.addColorStop(1, "#2a180b");
      ctx.fillStyle = plankGrad;
      ctx.fillRect(width * 0.03, shelfY, width * 0.94, Math.max(6, Math.round(height * 0.02)));
    }

    ctx.fillStyle = "#3a2313";
    const pillarW = Math.max(8, Math.round(width * 0.022));
    [0.03, 0.34, 0.66, 0.95].forEach((pos) => {
      ctx.fillRect(width * pos, 0, pillarW, height);
    });

    const vignette = ctx.createRadialGradient(
      width * 0.5, height * 0.45, width * 0.15,
      width * 0.5, height * 0.5, width * 0.72
    );
    vignette.addColorStop(0, "rgba(255, 232, 194, 0.05)");
    vignette.addColorStop(1, "rgba(9, 7, 5, 0.58)");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);
  } else if (presetId === "mountain-lake") {
    // Serene golden-hour alpine vista: soft pastel sky, misty layered mountains, calm reflective lake
    const skyGrad = ctx.createLinearGradient(0, 0, 0, height * 0.68);
    skyGrad.addColorStop(0, "#0f2942");
    skyGrad.addColorStop(0.38, "#1e4e68");
    skyGrad.addColorStop(0.72, "#6fa3a0");
    skyGrad.addColorStop(1, "#f2c68b");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, width, height);

    const sunGrad = ctx.createRadialGradient(
      width * 0.72, height * 0.46, width * 0.01,
      width * 0.72, height * 0.46, width * 0.38
    );
    sunGrad.addColorStop(0, "rgba(255, 244, 214, 0.85)");
    sunGrad.addColorStop(0.28, "rgba(253, 211, 145, 0.38)");
    sunGrad.addColorStop(1, "rgba(253, 211, 145, 0)");
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = "rgba(38, 70, 92, 0.68)";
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

    ctx.fillStyle = "rgba(22, 56, 58, 0.88)";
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

    const lakeGrad = ctx.createLinearGradient(0, height * 0.66, 0, height);
    lakeGrad.addColorStop(0, "#2f5f6d");
    lakeGrad.addColorStop(0.45, "#193a47");
    lakeGrad.addColorStop(1, "#0c1f29");
    ctx.fillStyle = lakeGrad;
    ctx.fillRect(0, height * 0.66, width, height * 0.34);

    const shimmer = ctx.createLinearGradient(width * 0.55, height * 0.66, width * 0.88, height);
    shimmer.addColorStop(0, "rgba(253, 224, 168, 0.30)");
    shimmer.addColorStop(1, "rgba(253, 224, 168, 0)");
    ctx.fillStyle = shimmer;
    ctx.fillRect(width * 0.48, height * 0.66, width * 0.44, height * 0.34);
  } else if (presetId === "pine-forest") {
    // Misty emerald pine forest with warm morning sunbeams filtering through tall silhouettes
    const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
    bgGrad.addColorStop(0, "#0b241c");
    bgGrad.addColorStop(0.45, "#143d2d");
    bgGrad.addColorStop(0.78, "#1f533c");
    bgGrad.addColorStop(1, "#0a1d15");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // Sunbeam glow from upper left
    const mistGlow = ctx.createRadialGradient(
      width * 0.32, height * 0.18, width * 0.02,
      width * 0.42, height * 0.35, width * 0.62
    );
    mistGlow.addColorStop(0, "rgba(217, 249, 157, 0.38)");
    mistGlow.addColorStop(0.45, "rgba(110, 231, 183, 0.14)");
    mistGlow.addColorStop(1, "rgba(6, 78, 59, 0)");
    ctx.fillStyle = mistGlow;
    ctx.fillRect(0, 0, width, height);

    // Diagonal light rays
    ctx.fillStyle = "rgba(236, 253, 245, 0.07)";
    for (let r = 0; r < 4; r++) {
      ctx.beginPath();
      const startX = width * (0.14 + r * 0.16);
      ctx.moveTo(startX, 0);
      ctx.lineTo(startX + width * 0.07, 0);
      ctx.lineTo(startX + width * 0.28, height);
      ctx.lineTo(startX + width * 0.16, height);
      ctx.closePath();
      ctx.fill();
    }

    // Layered pine tree silhouettes (far -> near)
    const drawPineLayer = (color: string, count: number, baseY: number, scaleH: number, seed: number) => {
      ctx.fillStyle = color;
      for (let i = 0; i < count; i++) {
        const tx = (width / (count - 1)) * i + (((i * 37 + seed) % 17) - 8) * (width * 0.004);
        const th = height * (scaleH + (((i * 23 + seed) % 9) * 0.022));
        const tw = th * 0.34;
        const topY = baseY - th;
        ctx.beginPath();
        ctx.moveTo(tx, topY);
        ctx.lineTo(tx + tw * 0.5, baseY);
        ctx.lineTo(tx - tw * 0.5, baseY);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillRect(0, baseY - 2, width, height - baseY + 4);
    };

    drawPineLayer("rgba(15, 53, 39, 0.55)", 15, height * 0.78, 0.42, 3);
    drawPineLayer("rgba(10, 41, 30, 0.78)", 12, height * 0.88, 0.52, 11);
    drawPineLayer("rgba(6, 28, 20, 0.94)", 9, height * 1.0, 0.56, 19);

    // Soft emerald foliage bokeh
    [
      { x: 0.12, y: 0.25, r: 0.06, c: "rgba(167, 243, 208, 0.18)" },
      { x: 0.82, y: 0.34, r: 0.08, c: "rgba(52, 211, 153, 0.15)" },
      { x: 0.65, y: 0.72, r: 0.07, c: "rgba(134, 239, 172, 0.12)" },
    ].forEach((b) => {
      const g = ctx.createRadialGradient(width * b.x, height * b.y, 0, width * b.x, height * b.y, width * b.r);
      g.addColorStop(0, b.c);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(width * b.x, height * b.y, width * b.r, 0, Math.PI * 2);
      ctx.fill();
    });
  } else if (presetId === "sunset-sea") {
    // Warm coastal sunset over calm shimmering sea
    const skyGrad = ctx.createLinearGradient(0, 0, 0, height * 0.62);
    skyGrad.addColorStop(0, "#1e1b4b");
    skyGrad.addColorStop(0.32, "#6b21a8");
    skyGrad.addColorStop(0.64, "#db2777");
    skyGrad.addColorStop(0.86, "#f97316");
    skyGrad.addColorStop(1, "#fde68a");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, width, height * 0.62);

    // Glowing setting sun on horizon
    const sunX = width * 0.54;
    const sunY = height * 0.56;
    const sunHalo = ctx.createRadialGradient(sunX, sunY, width * 0.02, sunX, sunY, width * 0.35);
    sunHalo.addColorStop(0, "rgba(255, 251, 235, 0.95)");
    sunHalo.addColorStop(0.22, "rgba(253, 186, 116, 0.62)");
    sunHalo.addColorStop(0.6, "rgba(244, 114, 182, 0.18)");
    sunHalo.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = sunHalo;
    ctx.fillRect(0, 0, width, height * 0.65);

    ctx.fillStyle = "#fffbeb";
    ctx.beginPath();
    ctx.arc(sunX, sunY, width * 0.055, 0, Math.PI * 2);
    ctx.fill();

    // Ocean water
    const seaGrad = ctx.createLinearGradient(0, height * 0.60, 0, height);
    seaGrad.addColorStop(0, "#7c2d12");
    seaGrad.addColorStop(0.25, "#3b0764");
    seaGrad.addColorStop(0.65, "#1e1b4b");
    seaGrad.addColorStop(1, "#090d1f");
    ctx.fillStyle = seaGrad;
    ctx.fillRect(0, height * 0.60, width, height * 0.40);

    // Shimmering sun reflection ripples on the water
    for (let i = 0; i < 16; i++) {
      const ry = height * (0.62 + i * 0.023);
      const rw = width * Math.max(0.05, 0.24 - i * 0.01);
      ctx.fillStyle = `rgba(254, 215, 170, ${Math.max(0.08, 0.46 - i * 0.022)})`;
      ctx.fillRect(sunX - rw / 2, ry, rw, Math.max(2, height * 0.006));
    }

    // Distant coastal headland silhouette
    ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
    ctx.beginPath();
    ctx.moveTo(0, height * 0.61);
    ctx.quadraticCurveTo(width * 0.18, height * 0.51, width * 0.34, height * 0.61);
    ctx.closePath();
    ctx.fill();
  } else if (presetId === "autumn-park") {
    // Golden-hour autumn park with warm amber/copper canopy and sunlit path
    const skyGrad = ctx.createLinearGradient(0, 0, width, height);
    skyGrad.addColorStop(0, "#451a03");
    skyGrad.addColorStop(0.38, "#78350f");
    skyGrad.addColorStop(0.72, "#b45309");
    skyGrad.addColorStop(1, "#291205");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, width, height);

    const sunBurst = ctx.createRadialGradient(
      width * 0.62, height * 0.32, width * 0.02,
      width * 0.62, height * 0.32, width * 0.55
    );
    sunBurst.addColorStop(0, "rgba(254, 243, 199, 0.72)");
    sunBurst.addColorStop(0.35, "rgba(251, 191, 36, 0.32)");
    sunBurst.addColorStop(1, "rgba(120, 53, 15, 0)");
    ctx.fillStyle = sunBurst;
    ctx.fillRect(0, 0, width, height);

    // Park walkway & autumn lawn
    const groundGrad = ctx.createLinearGradient(0, height * 0.66, 0, height);
    groundGrad.addColorStop(0, "#7c2d12");
    groundGrad.addColorStop(1, "#2a1005");
    ctx.fillStyle = groundGrad;
    ctx.fillRect(0, height * 0.66, width, height * 0.34);

    // Tree trunks
    ctx.fillStyle = "rgba(41, 17, 7, 0.78)";
    [0.12, 0.28, 0.78, 0.91].forEach((tx, idx) => {
      const tw = width * (0.028 + (idx % 2) * 0.01);
      ctx.fillRect(width * tx, height * 0.22, tw, height * 0.58);
    });

    // Warm golden, crimson & ochre foliage canopy bokeh
    const autumnClusters = [
      { x: 0.14, y: 0.22, r: 0.20, c: "rgba(234, 88, 12, 0.48)" },
      { x: 0.30, y: 0.18, r: 0.22, c: "rgba(245, 158, 11, 0.45)" },
      { x: 0.50, y: 0.14, r: 0.18, c: "rgba(251, 191, 36, 0.36)" },
      { x: 0.76, y: 0.20, r: 0.24, c: "rgba(185, 28, 28, 0.42)" },
      { x: 0.90, y: 0.28, r: 0.20, c: "rgba(217, 119, 6, 0.46)" },
      { x: 0.22, y: 0.76, r: 0.12, c: "rgba(251, 191, 36, 0.22)" },
      { x: 0.80, y: 0.80, r: 0.14, c: "rgba(234, 88, 12, 0.24)" },
    ];
    for (const c of autumnClusters) {
      const g = ctx.createRadialGradient(width * c.x, height * c.y, 0, width * c.x, height * c.y, width * c.r);
      g.addColorStop(0, c.c);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(width * c.x, height * c.y, width * c.r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (presetId === "snow-peaks") {
    // Crisp Nordic snow-capped peaks with pink alpenglow & misty blue valleys
    const skyGrad = ctx.createLinearGradient(0, 0, 0, height * 0.72);
    skyGrad.addColorStop(0, "#0f172a");
    skyGrad.addColorStop(0.36, "#1e3a8a");
    skyGrad.addColorStop(0.72, "#7dd3fc");
    skyGrad.addColorStop(1, "#fce7f3");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, width, height);

    // Back snow ridge
    ctx.fillStyle = "#cbd5e1";
    ctx.beginPath();
    ctx.moveTo(0, height * 0.72);
    ctx.lineTo(width * 0.18, height * 0.34);
    ctx.lineTo(width * 0.36, height * 0.56);
    ctx.lineTo(width * 0.56, height * 0.24);
    ctx.lineTo(width * 0.76, height * 0.50);
    ctx.lineTo(width * 0.90, height * 0.30);
    ctx.lineTo(width, height * 0.46);
    ctx.lineTo(width, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.fill();

    // Shaded glacial blue mountain facets
    ctx.fillStyle = "rgba(30, 58, 138, 0.42)";
    [
      [0.18, 0.34, 0.04, 0.72, 0.22, 0.72],
      [0.56, 0.24, 0.38, 0.72, 0.58, 0.72],
      [0.90, 0.30, 0.76, 0.72, 0.92, 0.72],
    ].forEach(([px, py, lx, ly, mx, my]) => {
      ctx.beginPath();
      ctx.moveTo(width * px, height * py);
      ctx.lineTo(width * lx, height * ly);
      ctx.lineTo(width * mx, height * my);
      ctx.closePath();
      ctx.fill();
    });

    // Sunlit white & rose snow highlights
    ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
    [
      [0.18, 0.34, 0.24, 0.52, 0.14, 0.48],
      [0.56, 0.24, 0.65, 0.46, 0.52, 0.44],
      [0.90, 0.30, 0.98, 0.48, 0.86, 0.46],
    ].forEach(([px, py, rx, ry, bx, by]) => {
      ctx.beginPath();
      ctx.moveTo(width * px, height * py);
      ctx.lineTo(width * rx, height * ry);
      ctx.lineTo(width * bx, height * by);
      ctx.closePath();
      ctx.fill();
    });

    // Atmospheric valley mist
    const mist = ctx.createLinearGradient(0, height * 0.58, 0, height);
    mist.addColorStop(0, "rgba(224, 242, 254, 0)");
    mist.addColorStop(0.55, "rgba(186, 230, 253, 0.48)");
    mist.addColorStop(1, "#0f172a");
    ctx.fillStyle = mist;
    ctx.fillRect(0, height * 0.58, width, height * 0.42);
  } else if (presetId === "minimal-classroom") {
    // Bright serene minimalist classroom: soft slate-sage board wall, warm wood trim, natural window light
    const wallGrad = ctx.createLinearGradient(0, 0, width, height);
    wallGrad.addColorStop(0, "#f1f5f9");
    wallGrad.addColorStop(0.55, "#e2e8f0");
    wallGrad.addColorStop(1, "#cbd5e1");
    ctx.fillStyle = wallGrad;
    ctx.fillRect(0, 0, width, height);

    // Classic minimalist matte-green/slate teaching board in center-left
    const bx = width * 0.08;
    const by = height * 0.12;
    const bw = width * 0.54;
    const bh = height * 0.56;
    ctx.fillStyle = "#1e3a34";
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = "#b45309";
    ctx.lineWidth = Math.max(5, Math.round(width * 0.01));
    ctx.strokeRect(bx, by, bw, bh);

    // Subtle chalk grid accent lines
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.lineWidth = 1;
    for (let r = 1; r <= 4; r++) {
      ctx.beginPath();
      ctx.moveTo(bx + 18, by + (bh / 5) * r);
      ctx.lineTo(bx + bw - 18, by + (bh / 5) * r);
      ctx.stroke();
    }

    // Bright classroom window on right
    const wx = width * 0.70;
    const wy = height * 0.10;
    const ww = width * 0.24;
    const wh = height * 0.58;
    const wGrad = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
    wGrad.addColorStop(0, "#ffffff");
    wGrad.addColorStop(1, "#bae6fd");
    ctx.fillStyle = wGrad;
    ctx.fillRect(wx, wy, ww, wh);
    ctx.strokeStyle = "#94a3b8";
    ctx.lineWidth = Math.max(3, Math.round(width * 0.006));
    ctx.strokeRect(wx, wy, ww, wh);

    // Warm oak wainscoting / desk rail at bottom
    const woodGrad = ctx.createLinearGradient(0, height * 0.78, 0, height);
    woodGrad.addColorStop(0, "#d6b08c");
    woodGrad.addColorStop(1, "#9a6b42");
    ctx.fillStyle = woodGrad;
    ctx.fillRect(0, height * 0.78, width, height * 0.22);

    // Soft daylight bloom
    const bloom = ctx.createRadialGradient(
      wx + ww * 0.4, wy + wh * 0.35, width * 0.02,
      wx + ww * 0.2, wy + wh * 0.45, width * 0.55
    );
    bloom.addColorStop(0, "rgba(255, 255, 255, 0.35)");
    bloom.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = bloom;
    ctx.fillRect(0, 0, width, height);
  } else {
    // Modern minimalist architectural office ("modern-office"): bright daylight window, oak slats, artwork & plant
    const roomGrad = ctx.createLinearGradient(0, 0, width, height);
    roomGrad.addColorStop(0, "#1e293b");
    roomGrad.addColorStop(0.45, "#283548");
    roomGrad.addColorStop(1, "#0f172a");
    ctx.fillStyle = roomGrad;
    ctx.fillRect(0, 0, width, height);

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

    ctx.strokeStyle = "rgba(30, 41, 59, 0.55)";
    ctx.lineWidth = Math.max(4, Math.round(width * 0.008));
    ctx.strokeRect(winX, winY, winW, winH);
    ctx.beginPath();
    ctx.moveTo(winX + winW / 2, winY);
    ctx.lineTo(winX + winW / 2, winY + winH);
    ctx.moveTo(winX, winY + winH * 0.52);
    ctx.lineTo(winX + winW, winY + winH * 0.52);
    ctx.stroke();

    const lightSpill = ctx.createRadialGradient(
      winX + winW * 0.4, winY + winH * 0.4, width * 0.05,
      winX + winW * 0.2, winY + winH * 0.5, width * 0.68
    );
    lightSpill.addColorStop(0, "rgba(226, 232, 240, 0.22)");
    lightSpill.addColorStop(1, "rgba(15, 23, 42, 0)");
    ctx.fillStyle = lightSpill;
    ctx.fillRect(0, 0, width, height);

    const slatCount = 10;
    const slatStart = width * 0.05;
    const slatSpan = width * 0.34;
    const slatStep = slatSpan / slatCount;
    for (let i = 0; i < slatCount; i++) {
      ctx.fillStyle = "rgba(180, 130, 82, 0.32)";
      ctx.fillRect(slatStart + i * slatStep, height * 0.06, slatStep * 0.56, height * 0.72);
    }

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

    const deskGrad = ctx.createLinearGradient(0, height * 0.78, 0, height);
    deskGrad.addColorStop(0, "#334155");
    deskGrad.addColorStop(1, "#0f172a");
    ctx.fillStyle = deskGrad;
    ctx.fillRect(0, height * 0.78, width, height * 0.22);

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

    const sources = [
      {
        name: "local",
        wasmUrl: LOCAL_MEDIAPIPE_WASM_URL,
        modelUrl: LOCAL_SELFIE_SEGMENTER_MODEL_URL,
      },
      {
        name: "cdn",
        wasmUrl: MEDIAPIPE_WASM_URL,
        modelUrl: SELFIE_SEGMENTER_MODEL_URL,
      },
    ];

    let segmenter: MediaPipeImageSegmenter | null = null;
    let lastError: unknown = null;

    for (const src of sources) {
      let vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;
      try {
        vision = await FilesetResolver.forVisionTasks(src.wasmUrl);
      } catch (wasmErr) {
        lastError = wasmErr;
        console.warn(`[VirtualBG init error] WASM load failed (${src.name}):`, wasmErr);
        continue;
      }

      try {
        segmenter = (await ImageSegmenter.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: src.modelUrl,
            delegate: "GPU",
          },
          runningMode: "VIDEO",
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        })) as unknown as MediaPipeImageSegmenter;
        break;
      } catch (gpuErr) {
        lastError = gpuErr;
        console.warn(
          `[VirtualBG init warning] GPU delegate failed (${src.name}), falling back to CPU:`,
          gpuErr
        );
      }

      try {
        segmenter = (await ImageSegmenter.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: src.modelUrl,
            delegate: "CPU",
          },
          runningMode: "VIDEO",
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        })) as unknown as MediaPipeImageSegmenter;
        break;
      } catch (cpuErr) {
        lastError = cpuErr;
        console.warn(`[VirtualBG init error] CPU delegate failed (${src.name}):`, cpuErr);
      }
    }

    if (!segmenter) {
      throw lastError || new Error("ImageSegmenter could not be initialized.");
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
    if (initialConfig.mode === "preset") {
      getOrLazyLoadPresetImage(initialConfig.presetId);
    }
    if (initialConfig.customImageUrl) {
      this.loadCustomImage(initialConfig.customImageUrl);
    }
  }

  updateConfig(next: VirtualBackgroundConfig) {
    this.config = { ...next };
    if (next.mode === "preset") {
      getOrLazyLoadPresetImage(next.presetId);
    }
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
      const cachedImg = getOrLazyLoadPresetImage(cfg.presetId);
      const subtleDepthBlur = cfg.blendStrength >= 75 ? Math.round(((cfg.blendStrength - 70) / 30) * 2.5) : 0;
      ctx.filter = subtleDepthBlur > 0 ? `blur(${subtleDepthBlur}px)` : "none";
      if (cachedImg && cachedImg.complete && cachedImg.naturalWidth > 0) {
        const scale = Math.max(w / cachedImg.naturalWidth, h / cachedImg.naturalHeight);
        const drawW = cachedImg.naturalWidth * scale;
        const drawH = cachedImg.naturalHeight * scale;
        const dx = (w - drawW) / 2;
        const dy = (h - drawH) / 2;
        ctx.drawImage(cachedImg, dx, dy, drawW, drawH);
      } else {
        const presetCanvas = this.getPresetCanvas(cfg.presetId, w, h);
        ctx.drawImage(presetCanvas, 0, 0, w, h);
      }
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
  const [presetId, setPresetIdState] = useState<VirtualBackgroundPresetId>("mountain-lake");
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
    presetId: "mountain-lake",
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
    const savedSettings = loadSavedBgSettings();
    if (savedSettings) {
      setPresetIdState(savedSettings.presetId);
      setBlendStrengthState(savedSettings.blendStrength);
      if (savedSettings.mode === "preset") {
        getOrLazyLoadPresetImage(savedSettings.presetId);
        setModeState("preset");
      } else if (savedSettings.mode === "blur") {
        setModeState("blur");
      } else if (savedSettings.mode === "custom") {
        // Özel görsel IndexedDB'den geldikten sonra aktive et
      }
    }
    void loadSavedCustomBg().then((saved) => {
      if (!active) return;
      if (saved?.dataUrl) {
        setCustomImageUrl(saved.dataUrl);
        setCustomImageName(saved.name || "custom-background.jpg");
        if (savedSettings?.mode === "custom") {
          setModeState("custom");
        }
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
        console.warn("[VirtualBG init error]", err);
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
    getOrLazyLoadPresetImage(nextPreset);
    setPresetIdState(nextPreset);
    setModeState("preset");
  }, []);

  const setBlendStrength = useCallback((value: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(value)));
    setBlendStrengthState(clamped);
  }, []);

  const applySettings = useCallback(
    (next: {
      mode: VirtualBackgroundMode;
      presetId: VirtualBackgroundPresetId;
      blendStrength: number;
      customImageUrl?: string | null;
      customImageName?: string | null;
    }) => {
      setError(null);
      const clampedBlend = Math.max(0, Math.min(100, Math.round(next.blendStrength)));
      if (next.mode === "preset") {
        getOrLazyLoadPresetImage(next.presetId);
      }
      if (next.customImageUrl !== undefined) {
        setCustomImageUrl(next.customImageUrl);
      }
      if (next.customImageName !== undefined) {
        setCustomImageName(next.customImageName);
      }
      setPresetIdState(next.presetId);
      setBlendStrengthState(clampedBlend);
      setModeState(next.mode);
      saveBgSettings({
        mode: next.mode,
        presetId: next.presetId,
        blendStrength: clampedBlend,
      });
    },
    []
  );

  const uploadCustomBackground = useCallback(
    async (file: File, options?: { activate?: boolean }) => {
      setError(null);
      const activate = options?.activate !== false;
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
        if (activate) {
          setModeState("custom");
          saveBgSettings({
            mode: "custom",
            presetId: configRef.current.presetId,
            blendStrength: configRef.current.blendStrength,
          });
        }
        await saveCustomBgToStorage({
          dataUrl,
          name: file.name,
          updatedAt: Date.now(),
        });
        return { ok: true, dataUrl, name: file.name };
      } catch (err: any) {
        const msg = err?.message || "Görsel yüklenirken bir sorun oluştu.";
        setError(msg);
        return { ok: false, error: msg };
      }
    },
    []
  );

  const removeCustomBackground = useCallback(async () => {
    setCustomImageUrl(null);
    setCustomImageName(null);
    setModeState((prev) => {
      const next = prev === "custom" ? "none" : prev;
      if (next === "none") {
        saveBgSettings({
          mode: "none",
          presetId: configRef.current.presetId,
          blendStrength: configRef.current.blendStrength,
        });
      }
      return next;
    });
    await deleteCustomBgFromStorage();
  }, []);

  const clearBackground = useCallback(() => {
    setError(null);
    setModeState("none");
    saveBgSettings({
      mode: "none",
      presetId: configRef.current.presetId,
      blendStrength: configRef.current.blendStrength,
    });
  }, []);

  const cycleBackground = useCallback(() => {
    setError(null);
    const sequence: Array<
      | { mode: "blur" }
      | { mode: "preset"; presetId: VirtualBackgroundPresetId }
      | { mode: "custom" }
    > = [
      { mode: "blur" },
      ...VIRTUAL_BACKGROUND_PRESET_IDS.map((id) => ({ mode: "preset" as const, presetId: id })),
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
    applySettings,
    uploadCustomBackground,
    removeCustomBackground,
    clearBackground,
    cycleBackground,
    clearError,
  };
}
