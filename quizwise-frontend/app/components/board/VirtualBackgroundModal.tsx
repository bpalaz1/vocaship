"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  Check,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Video,
  X,
  AlertTriangle,
} from "lucide-react";
import { useLanguage } from "../../context/LanguageContext";
import {
  getPresetPreviewDataUrl,
  type UseVirtualBackgroundResult,
  type VirtualBackgroundPresetId,
} from "./useVirtualBackground";

export interface VirtualBackgroundModalProps {
  isOpen: boolean;
  onClose: () => void;
  virtualBg: UseVirtualBackgroundResult;
  isCameraEnabled: boolean;
  onEnableCamera?: () => void | Promise<void>;
  /** Positioning mode: anchored popover or centered floating panel */
  positionClassName?: string;
}

export function VirtualBackgroundModal({
  isOpen,
  onClose,
  virtualBg,
  isCameraEnabled,
  onEnableCamera,
  positionClassName,
}: VirtualBackgroundModalProps) {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<"presets" | "custom">("presets");
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const presetPreviews = useMemo<Record<VirtualBackgroundPresetId, string>>(() => {
    if (!isOpen) {
      return { library: "", nature: "", office: "" };
    }
    return {
      library: getPresetPreviewDataUrl("library"),
      nature: getPresetPreviewDataUrl("nature"),
      office: getPresetPreviewDataUrl("office"),
    };
  }, [isOpen]);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const {
    mode,
    presetId,
    customImageUrl,
    customImageName,
    blendStrength,
    isLoadingModel,
    isActive,
    error,
    setMode,
    selectPreset,
    setBlendStrength,
    uploadCustomBackground,
    removeCustomBackground,
    clearBackground,
    cycleBackground,
    clearError,
  } = virtualBg;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      await uploadCustomBackground(file);
    } finally {
      setUploading(false);
    }
  };

  const triggerFilePicker = () => {
    fileInputRef.current?.click();
  };

  const activeBadge = (
    <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-emerald-500 text-slate-950 text-[9px] font-black tracking-wide uppercase shadow flex items-center gap-0.5">
      <Check className="w-2.5 h-2.5 stroke-[3]" />
      {t("vbg_active_badge", "AKTİF")}
    </span>
  );

  return (
    <>
      {/* Subtle transparent backdrop to allow outside click dismissal */}
      <div
        className="fixed inset-0 z-40 bg-black/25 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        ref={panelRef}
        role="dialog"
        aria-label={t("vbg_title", "Sanal Arka Plan")}
        onClick={(e) => e.stopPropagation()}
        className={
          positionClassName ||
          "fixed top-16 right-3 sm:right-6 z-50 bg-slate-900/95 border border-slate-700/80 backdrop-blur-md rounded-2xl shadow-2xl w-[360px] max-w-[92vw] text-slate-100 overflow-hidden animate-in fade-in zoom-in-95 duration-150"
        }
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={handleFileChange}
        />

        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-800/90 bg-slate-950/60">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-xl bg-indigo-500/20 border border-indigo-400/40 flex items-center justify-center text-indigo-300 shrink-0">
              <ImageIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-xs font-black text-white tracking-wide truncate">
                {t("vbg_title", "Sanal Arka Plan • Virtual Background")}
              </h3>
              {isLoadingModel && (
                <p className="text-[10px] font-semibold text-indigo-300 flex items-center gap-1 mt-0.5">
                  <Loader2 className="w-2.5 h-2.5 animate-spin shrink-0" />
                  <span>{t("vbg_loading_ai", "AI modeli tarayıcıda hazırlanıyor...")}</span>
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer shrink-0"
            aria-label={t("close", "Kapat")}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 space-y-3 max-h-[calc(100dvh-130px)] overflow-y-auto">
          {/* Camera-off notice */}
          {!isCameraEnabled && (
            <div className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-400/35 flex items-center justify-between gap-2 text-[11px] text-amber-200">
              <span className="leading-snug">
                {t(
                  "vbg_camera_off_hint",
                  "Kamera şu an kapalı. Seçtiğiniz fon kamerayı açtığınızda otomatik uygulanır."
                )}
              </span>
              {onEnableCamera && (
                <button
                  type="button"
                  onClick={() => void onEnableCamera()}
                  className="px-2.5 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-[10px] whitespace-nowrap transition cursor-pointer shrink-0 flex items-center gap-1"
                >
                  <Video className="w-3 h-3" />
                  <span>{t("vbg_turn_on_cam", "Kamerayı Aç")}</span>
                </button>
              )}
            </div>
          )}

          {/* Error banner */}
          {error && (
            <div className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/40 flex items-start justify-between gap-2 text-[11px] text-rose-200">
              <div className="flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                <span className="leading-snug">{error}</span>
              </div>
              <button
                type="button"
                onClick={clearError}
                className="p-0.5 rounded text-rose-300 hover:text-white cursor-pointer shrink-0"
                aria-label={t("close", "Kapat")}
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* Tabs: Hazır Fonlar | Kendi Fonun */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-950/90 border border-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab("presets")}
              className={`py-1.5 px-2.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                activeTab === "presets"
                  ? "bg-indigo-600 text-white shadow"
                  : "text-slate-400 hover:text-white hover:bg-slate-800/70"
              }`}
            >
              {t("vbg_tab_presets", "Hazır Fonlar")}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("custom")}
              className={`py-1.5 px-2.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                activeTab === "custom"
                  ? "bg-indigo-600 text-white shadow"
                  : "text-slate-400 hover:text-white hover:bg-slate-800/70"
              }`}
            >
              {t("vbg_tab_custom", "Kendi Fonun")}
            </button>
          </div>

          {/* Tab Content */}
          {activeTab === "presets" ? (
            /* 3x2 Preset Grid */
            <div className="grid grid-cols-3 gap-2">
              {/* 1. Orijinal (Kamera) */}
              <button
                type="button"
                onClick={() => setMode("none")}
                className={`group relative rounded-xl overflow-hidden border transition-all cursor-pointer text-left flex flex-col ${
                  mode === "none"
                    ? "border-emerald-400 ring-2 ring-emerald-400/35 bg-slate-800"
                    : "border-slate-700/80 hover:border-indigo-400/60 bg-slate-950/80"
                }`}
              >
                <div className="relative h-16 w-full bg-gradient-to-br from-slate-800 via-slate-900 to-slate-950 flex items-center justify-center">
                  <Camera className="w-5 h-5 text-slate-300 group-hover:scale-110 transition" />
                  {mode === "none" && activeBadge}
                </div>
                <div className="px-1.5 py-1.5 bg-slate-900/95 text-[10px] font-bold text-slate-200 truncate text-center">
                  {t("vbg_preset_original", "Orijinal")}
                </div>
              </button>

              {/* 2. Hafif Bulanık (Blur) */}
              <button
                type="button"
                onClick={() => setMode("blur")}
                className={`group relative rounded-xl overflow-hidden border transition-all cursor-pointer text-left flex flex-col ${
                  mode === "blur"
                    ? "border-emerald-400 ring-2 ring-emerald-400/35 bg-slate-800"
                    : "border-slate-700/80 hover:border-indigo-400/60 bg-slate-950/80"
                }`}
              >
                <div className="relative h-16 w-full bg-gradient-to-br from-indigo-500/40 via-sky-500/30 to-violet-600/40 flex items-center justify-center overflow-hidden">
                  <div className="absolute inset-0 backdrop-blur-md bg-white/10" />
                  <div className="relative z-10 w-8 h-8 rounded-full bg-white/20 border border-white/30 flex items-center justify-center">
                    <Sparkles className="w-4 h-4 text-white" />
                  </div>
                  {mode === "blur" && activeBadge}
                </div>
                <div className="px-1.5 py-1.5 bg-slate-900/95 text-[10px] font-bold text-slate-200 truncate text-center">
                  {t("vbg_preset_blur", "Hafif Bulanık")}
                </div>
              </button>

              {/* 3. Sade Kütüphane */}
              <button
                type="button"
                onClick={() => selectPreset("library")}
                className={`group relative rounded-xl overflow-hidden border transition-all cursor-pointer text-left flex flex-col ${
                  mode === "preset" && presetId === "library"
                    ? "border-emerald-400 ring-2 ring-emerald-400/35 bg-slate-800"
                    : "border-slate-700/80 hover:border-indigo-400/60 bg-slate-950/80"
                }`}
              >
                <div className="relative h-16 w-full bg-amber-950 overflow-hidden">
                  {presetPreviews.library && (
                    <img
                      src={presetPreviews.library}
                      alt={t("vbg_preset_library", "Sade Kütüphane")}
                      className="w-full h-full object-cover group-hover:scale-105 transition"
                    />
                  )}
                  {mode === "preset" && presetId === "library" && activeBadge}
                </div>
                <div className="px-1.5 py-1.5 bg-slate-900/95 text-[10px] font-bold text-slate-200 truncate text-center">
                  {t("vbg_preset_library", "Kütüphane")}
                </div>
              </button>

              {/* 4. Doğa & Manzara */}
              <button
                type="button"
                onClick={() => selectPreset("nature")}
                className={`group relative rounded-xl overflow-hidden border transition-all cursor-pointer text-left flex flex-col ${
                  mode === "preset" && presetId === "nature"
                    ? "border-emerald-400 ring-2 ring-emerald-400/35 bg-slate-800"
                    : "border-slate-700/80 hover:border-indigo-400/60 bg-slate-950/80"
                }`}
              >
                <div className="relative h-16 w-full bg-emerald-950 overflow-hidden">
                  {presetPreviews.nature && (
                    <img
                      src={presetPreviews.nature}
                      alt={t("vbg_preset_nature", "Doğa & Manzara")}
                      className="w-full h-full object-cover group-hover:scale-105 transition"
                    />
                  )}
                  {mode === "preset" && presetId === "nature" && activeBadge}
                </div>
                <div className="px-1.5 py-1.5 bg-slate-900/95 text-[10px] font-bold text-slate-200 truncate text-center">
                  {t("vbg_preset_nature", "Doğa & Manzara")}
                </div>
              </button>

              {/* 5. Modern Ofis */}
              <button
                type="button"
                onClick={() => selectPreset("office")}
                className={`group relative rounded-xl overflow-hidden border transition-all cursor-pointer text-left flex flex-col ${
                  mode === "preset" && presetId === "office"
                    ? "border-emerald-400 ring-2 ring-emerald-400/35 bg-slate-800"
                    : "border-slate-700/80 hover:border-indigo-400/60 bg-slate-950/80"
                }`}
              >
                <div className="relative h-16 w-full bg-slate-800 overflow-hidden">
                  {presetPreviews.office && (
                    <img
                      src={presetPreviews.office}
                      alt={t("vbg_preset_office", "Modern Ofis")}
                      className="w-full h-full object-cover group-hover:scale-105 transition"
                    />
                  )}
                  {mode === "preset" && presetId === "office" && activeBadge}
                </div>
                <div className="px-1.5 py-1.5 bg-slate-900/95 text-[10px] font-bold text-slate-200 truncate text-center">
                  {t("vbg_preset_office", "Modern Ofis")}
                </div>
              </button>

              {/* 6. + Kendi Fonunu Yükle */}
              <button
                type="button"
                onClick={() => {
                  if (customImageUrl && mode !== "custom") {
                    setMode("custom");
                  } else {
                    triggerFilePicker();
                  }
                }}
                className={`group relative rounded-xl overflow-hidden border transition-all cursor-pointer text-left flex flex-col ${
                  mode === "custom"
                    ? "border-emerald-400 ring-2 ring-emerald-400/35 bg-slate-800"
                    : "border-dashed border-slate-600 hover:border-indigo-400 bg-slate-950/70"
                }`}
              >
                <div className="relative h-16 w-full flex items-center justify-center overflow-hidden bg-slate-900/90">
                  {customImageUrl ? (
                    <>
                      <img
                        src={customImageUrl}
                        alt={customImageName || t("vbg_preset_custom", "Özel Fon")}
                        className="w-full h-full object-cover group-hover:scale-105 transition"
                      />
                      {mode === "custom" && activeBadge}
                    </>
                  ) : uploading ? (
                    <Loader2 className="w-5 h-5 text-indigo-400 animate-spin" />
                  ) : (
                    <Upload className="w-5 h-5 text-indigo-400 group-hover:scale-110 transition" />
                  )}
                </div>
                <div className="px-1.5 py-1.5 bg-slate-900/95 text-[10px] font-bold text-indigo-300 truncate text-center">
                  {customImageUrl
                    ? t("vbg_preset_custom_saved", "Kendi Fonum")
                    : t("vbg_preset_upload", "+ Fon Yükle")}
                </div>
              </button>
            </div>
          ) : (
            /* Custom Background Tab */
            <div className="space-y-2.5">
              {customImageUrl && (
                <div
                  className={`relative rounded-xl overflow-hidden border ${
                    mode === "custom"
                      ? "border-emerald-400 ring-2 ring-emerald-400/35"
                      : "border-slate-700"
                  }`}
                >
                  <img
                    src={customImageUrl}
                    alt={customImageName || "Custom Background"}
                    className="w-full h-32 object-cover"
                  />
                  {mode === "custom" && activeBadge}
                  <div className="p-2 bg-slate-950/90 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-300 truncate">
                      {customImageName || "custom-bg.jpg"}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {mode !== "custom" && (
                        <button
                          type="button"
                          onClick={() => setMode("custom")}
                          className="px-2 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[10px] font-black cursor-pointer transition"
                        >
                          {t("vbg_apply_btn", "Uygula")}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void removeCustomBackground()}
                        className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 cursor-pointer transition"
                        title={t("vbg_delete_custom", "Özel Fonu Sil")}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={triggerFilePicker}
                disabled={uploading}
                className="w-full py-5 px-4 rounded-xl border-2 border-dashed border-slate-700 hover:border-indigo-400 bg-slate-950/60 hover:bg-indigo-950/20 transition flex flex-col items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {uploading ? (
                  <Loader2 className="w-6 h-6 text-indigo-400 animate-spin" />
                ) : (
                  <Upload className="w-6 h-6 text-indigo-400" />
                )}
                <span className="text-xs font-bold text-white">
                  {customImageUrl
                    ? t("vbg_replace_custom_btn", "Farklı Bir Görsel Yükle")
                    : t("vbg_upload_custom_btn", "Kendi Arka Planını Yükle")}
                </span>
                <span className="text-[10px] text-slate-400">
                  {t("vbg_upload_hint", "PNG, JPG veya WebP • En fazla 5 MB • Tarayıcıda saklanır")}
                </span>
              </button>
            </div>
          )}

          {/* Blend Strength / Naturalness Slider */}
          <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-bold text-slate-200">
                {t("vbg_blend_strength", "Arka Plan Doğallığı / Yoğunluk")}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-indigo-500/20 border border-indigo-400/40 text-indigo-200 font-mono font-bold text-[10px]">
                {blendStrength}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={blendStrength}
              onChange={(e) => setBlendStrength(Number(e.target.value))}
              className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-500"
            />
            <div className="flex items-center justify-between text-[9px] text-slate-400 font-semibold">
              <span>{t("vbg_blend_low", "Keskin Kenar (0%)")}</span>
              <span>{t("vbg_blend_high", "Yumuşak & Doğal (100%)")}</span>
            </div>
          </div>

          {/* Bottom Action Buttons */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                if (activeTab === "custom" && !customImageUrl) {
                  triggerFilePicker();
                } else {
                  cycleBackground();
                }
              }}
              className="py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 transition cursor-pointer shadow-md shadow-indigo-600/25 active:scale-95"
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              <span>{t("vbg_switch_btn", "Fon Değiştir")}</span>
            </button>
            <button
              type="button"
              onClick={clearBackground}
              disabled={!isActive}
              className="py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-45 disabled:cursor-not-allowed text-slate-200 border border-slate-700 text-[11px] font-bold flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-95"
            >
              <X className="w-3.5 h-3.5 shrink-0" />
              <span>{t("vbg_remove_btn", "Arka Planı Kaldır")}</span>
            </button>
          </div>
        </div>

        {/* Footer Info Line */}
        <div className="px-4 py-2.5 bg-slate-950/90 border-t border-slate-800/90 flex items-center gap-2 text-[10px] text-slate-400">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="leading-snug">
            {t(
              "vbg_privacy_note",
              "Sanal arka plan tarayıcıda yerel olarak uygulanır ($0 Maliyet / Tarayıcı Tabanlı AI)"
            )}
          </span>
        </div>
      </div>
    </>
  );
}
