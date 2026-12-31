"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  Check,
  Image as ImageIcon,
  Loader2,
  Save,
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
  VIRTUAL_BG_PRESETS,
  VIRTUAL_BACKGROUND_PRESET_IDS,
  type UseVirtualBackgroundResult,
  type VirtualBackgroundMode,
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
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  // Taslak state'leri: kullanıcı "Kaydet ve Uygula" diyene kadar aktif kamerayı değiştirmez
  const [draftMode, setDraftMode] = useState<VirtualBackgroundMode>(virtualBg.mode);
  const [draftPreset, setDraftPreset] = useState<VirtualBackgroundPresetId>(virtualBg.presetId);
  const [draftStrength, setDraftStrength] = useState<number>(virtualBg.blendStrength);
  const [draftCustomUrl, setDraftCustomUrl] = useState<string | null>(virtualBg.customImageUrl);
  const [draftCustomName, setDraftCustomName] = useState<string | null>(virtualBg.customImageName);

  // Modal her açıldığında taslağı mevcut kayıtlı/aktif ayarlardan yükle
  useEffect(() => {
    if (!isOpen) return;
    setDraftMode(virtualBg.mode);
    setDraftPreset(virtualBg.presetId);
    setDraftStrength(virtualBg.blendStrength);
    setDraftCustomUrl(virtualBg.customImageUrl);
    setDraftCustomName(virtualBg.customImageName);
    setActiveTab(virtualBg.mode === "custom" ? "custom" : "presets");
  }, [
    isOpen,
    virtualBg.mode,
    virtualBg.presetId,
    virtualBg.blendStrength,
    virtualBg.customImageUrl,
    virtualBg.customImageName,
  ]);

  const fallbackPreviews = useMemo<Partial<Record<VirtualBackgroundPresetId, string>>>(() => {
    if (!isOpen) return {};
    const map: Partial<Record<VirtualBackgroundPresetId, string>> = {};
    for (const id of VIRTUAL_BACKGROUND_PRESET_IDS) {
      if (failedImages[id]) {
        map[id] = getPresetPreviewDataUrl(id);
      }
    }
    return map;
  }, [isOpen, failedImages]);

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
    mode: activeMode,
    presetId: activePreset,
    blendStrength: activeStrength,
    isLoadingModel,
    isActive,
    error,
    applySettings,
    uploadCustomBackground,
    removeCustomBackground,
    clearBackground,
    clearError,
  } = virtualBg;

  const hasUnsavedChanges =
    draftMode !== activeMode ||
    (draftMode === "preset" && draftPreset !== activePreset) ||
    draftStrength !== activeStrength;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      const res = await uploadCustomBackground(file, { activate: false });
      if (res.ok && res.dataUrl) {
        setDraftCustomUrl(res.dataUrl);
        setDraftCustomName(res.name || file.name);
        setDraftMode("custom");
      }
    } finally {
      setUploading(false);
    }
  };

  const handleSaveAndApply = () => {
    applySettings({
      mode: draftMode,
      presetId: draftPreset,
      blendStrength: draftStrength,
      customImageUrl: draftCustomUrl,
      customImageName: draftCustomName,
    });
    onClose();
  };

  const handleRemoveBg = () => {
    setDraftMode("none");
    clearBackground();
    onClose();
  };

  const triggerFilePicker = () => {
    fileInputRef.current?.click();
  };

  const renderBadge = (isCurrentActive: boolean) => (
    <span
      className={`absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-md text-[9px] font-black tracking-wide uppercase shadow flex items-center gap-0.5 ${
        isCurrentActive
          ? "bg-emerald-500 text-slate-950"
          : "bg-indigo-500 text-white"
      }`}
    >
      <Check className="w-2.5 h-2.5 stroke-[3]" />
      {isCurrentActive
        ? t("vbg_active_badge", "AKTİF")
        : t("vbg_preview_badge", "SEÇİLİ")}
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
          "fixed top-16 right-3 sm:right-6 z-50 bg-slate-900/95 border border-slate-700/80 backdrop-blur-md rounded-2xl shadow-2xl w-[400px] max-w-[94vw] text-slate-100 overflow-hidden animate-in fade-in zoom-in-95 duration-150"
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
            <div className="space-y-2.5">
              {/* 10'lu Hazır Fon Izgarası (Orijinal + Bulanık + 8 Gerçek HD Fotoğraf) */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-[320px] overflow-y-auto pr-1">
                {VIRTUAL_BG_PRESETS.map((opt) => {
                  const isSelected =
                    opt.kind === "none"
                      ? draftMode === "none"
                      : opt.kind === "blur"
                      ? draftMode === "blur"
                      : draftMode === "preset" && draftPreset === opt.id;
                  const isCurrentActive =
                    opt.kind === "none"
                      ? activeMode === "none"
                      : opt.kind === "blur"
                      ? activeMode === "blur"
                      : activeMode === "preset" && activePreset === opt.id;
                  const label = t(opt.labelKey, opt.fallbackLabel);
                  const previewUrl =
                    opt.kind === "preset"
                      ? failedImages[opt.id]
                        ? fallbackPreviews[opt.id as VirtualBackgroundPresetId]
                        : opt.imagePath
                      : "";

                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        if (opt.kind === "none") {
                          setDraftMode("none");
                        } else if (opt.kind === "blur") {
                          setDraftMode("blur");
                        } else {
                          setDraftPreset(opt.id as VirtualBackgroundPresetId);
                          setDraftMode("preset");
                        }
                      }}
                      title={label}
                      className={`group relative rounded-xl overflow-hidden border transition-all cursor-pointer text-left flex flex-col ${
                        isSelected
                          ? isCurrentActive
                            ? "border-emerald-400 ring-2 ring-emerald-400/35 bg-slate-800"
                            : "border-indigo-400 ring-2 ring-indigo-400/45 bg-slate-800"
                          : "border-slate-700/80 hover:border-indigo-400/60 bg-slate-950/80"
                      }`}
                    >
                      {opt.kind === "none" ? (
                        <div className="relative h-16 w-full bg-gradient-to-br from-slate-800 via-slate-900 to-slate-950 flex items-center justify-center">
                          <Camera className="w-5 h-5 text-slate-300 group-hover:scale-110 transition" />
                          {isSelected && renderBadge(isCurrentActive)}
                        </div>
                      ) : opt.kind === "blur" ? (
                        <div className="relative h-16 w-full bg-gradient-to-br from-indigo-500/40 via-sky-500/30 to-violet-600/40 flex items-center justify-center overflow-hidden">
                          <div className="absolute inset-0 backdrop-blur-md bg-white/10" />
                          <div className="relative z-10 w-8 h-8 rounded-full bg-white/20 border border-white/30 flex items-center justify-center">
                            <Sparkles className="w-4 h-4 text-white" />
                          </div>
                          {isSelected && renderBadge(isCurrentActive)}
                        </div>
                      ) : (
                        <div className="relative h-16 w-full bg-slate-800 overflow-hidden">
                          {previewUrl && (
                            <img
                              src={previewUrl}
                              alt={label}
                              loading="lazy"
                              onError={() => {
                                if (!failedImages[opt.id]) {
                                  setFailedImages((prev) => ({ ...prev, [opt.id]: true }));
                                }
                              }}
                              className="w-full h-full object-cover brightness-105 contrast-105 group-hover:scale-105 transition"
                            />
                          )}
                          {isSelected && renderBadge(isCurrentActive)}
                        </div>
                      )}
                      <div className="px-1.5 py-1.5 bg-slate-900/95 text-[10px] font-bold text-slate-200 truncate text-center">
                        {label}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Kayıtlı Özel Fon Varsa Hızlı Seçim Şeridi */}
              {draftCustomUrl && (
                <div
                  className={`flex items-center justify-between gap-2 p-2 rounded-xl border transition ${
                    draftMode === "custom"
                      ? activeMode === "custom"
                        ? "border-emerald-400 ring-2 ring-emerald-400/30 bg-emerald-950/30"
                        : "border-indigo-400 ring-2 ring-indigo-400/35 bg-indigo-950/30"
                      : "border-slate-700/80 bg-slate-950/80"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setDraftMode("custom")}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <img
                      src={draftCustomUrl}
                      alt={draftCustomName || t("vbg_preset_custom_saved", "Kendi Fonum")}
                      className="w-11 h-7 rounded-lg object-cover brightness-105 border border-slate-700 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold text-slate-100 truncate">
                        {t("vbg_preset_custom_saved", "Kendi Fonum")}
                      </p>
                      <p className="text-[9px] text-slate-400 truncate">
                        {draftCustomName || "custom-bg.jpg"}
                      </p>
                    </div>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {draftMode === "custom" && (
                      <span
                        className={`px-1.5 py-0.5 rounded-md text-[9px] font-black tracking-wide uppercase flex items-center gap-0.5 ${
                          activeMode === "custom"
                            ? "bg-emerald-500 text-slate-950"
                            : "bg-indigo-500 text-white"
                        }`}
                      >
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                        {activeMode === "custom"
                          ? t("vbg_active_badge", "AKTİF")
                          : t("vbg_preview_badge", "SEÇİLİ")}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setDraftCustomUrl(null);
                        setDraftCustomName(null);
                        if (draftMode === "custom") setDraftMode("none");
                        void removeCustomBackground();
                      }}
                      className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 cursor-pointer transition"
                      title={t("vbg_delete_custom", "Özel Fonu Sil")}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              )}

              {/* Tam Genişlikte + Kendi Fonunu Yükle Butonu */}
              <button
                type="button"
                onClick={triggerFilePicker}
                disabled={uploading}
                className="w-full py-2.5 px-3 rounded-xl border border-dashed border-indigo-400/55 hover:border-indigo-400 bg-indigo-950/30 hover:bg-indigo-950/50 text-indigo-200 hover:text-white text-[11px] font-bold flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60"
              >
                {uploading ? (
                  <Loader2 className="w-3.5 h-3.5 text-indigo-300 animate-spin shrink-0" />
                ) : (
                  <Upload className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                )}
                <span className="truncate">
                  {t(
                    "vbg_upload_full_btn",
                    "+ Kendi Fonunu Yükle (PNG / JPG / WebP — Maks. 5 MB)"
                  )}
                </span>
              </button>
            </div>
          ) : (
            /* Custom Background Tab */
            <div className="space-y-2.5">
              {draftCustomUrl && (
                <div
                  onClick={() => setDraftMode("custom")}
                  className={`relative rounded-xl overflow-hidden border cursor-pointer ${
                    draftMode === "custom"
                      ? activeMode === "custom"
                        ? "border-emerald-400 ring-2 ring-emerald-400/35"
                        : "border-indigo-400 ring-2 ring-indigo-400/45"
                      : "border-slate-700"
                  }`}
                >
                  <img
                    src={draftCustomUrl}
                    alt={draftCustomName || "Custom Background"}
                    className="w-full h-32 object-cover brightness-105 contrast-105"
                  />
                  {draftMode === "custom" && renderBadge(activeMode === "custom")}
                  <div className="p-2 bg-slate-950/90 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-300 truncate">
                      {draftCustomName || "custom-bg.jpg"}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDraftCustomUrl(null);
                        setDraftCustomName(null);
                        if (draftMode === "custom") setDraftMode("none");
                        void removeCustomBackground();
                      }}
                      className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 cursor-pointer transition"
                      title={t("vbg_delete_custom", "Özel Fonu Sil")}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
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
                  {draftCustomUrl
                    ? t("vbg_replace_custom_btn", "Farklı Bir Görsel Yükle")
                    : t("vbg_upload_custom_btn", "Kendi Arka Planını Yükle")}
                </span>
                <span className="text-[10px] text-slate-400">
                  {t("vbg_upload_hint", "PNG, JPG veya WebP • En fazla 5 MB • Tarayıcıda saklanır")}
                </span>
              </button>
            </div>
          )}

          {/* Blend Strength / Naturalness Slider (Draft) */}
          <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-bold text-slate-200">
                {t("vbg_blend_strength", "Arka Plan Doğallığı / Yoğunluk")}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-indigo-500/20 border border-indigo-400/40 text-indigo-200 font-mono font-bold text-[10px]">
                {draftStrength}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={draftStrength}
              onChange={(e) => setDraftStrength(Number(e.target.value))}
              className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-500"
            />
            <div className="flex items-center justify-between text-[9px] text-slate-400 font-semibold">
              <span>{t("vbg_blend_low", "Keskin Kenar (0%)")}</span>
              <span>{t("vbg_blend_high", "Yumuşak & Doğal (100%)")}</span>
            </div>
          </div>

          {/* Bottom Action Bar: Kaydet ve Uygula + İptal / Kaldır */}
          <div className="space-y-2 pt-0.5">
            <button
              type="button"
              onClick={handleSaveAndApply}
              className={`w-full py-2.5 px-3 rounded-xl text-white text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer shadow-lg active:scale-95 ${
                hasUnsavedChanges
                  ? "bg-emerald-600 hover:bg-emerald-500 shadow-emerald-600/30 ring-1 ring-emerald-400/50"
                  : "bg-indigo-600 hover:bg-indigo-500 shadow-indigo-600/25"
              }`}
            >
              <Save className="w-3.5 h-3.5 shrink-0" />
              <span>{t("vbg_save_apply_btn", "Kaydet ve Uygula")}</span>
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onClose}
                className="py-1.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-bold flex items-center justify-center gap-1 transition cursor-pointer active:scale-95"
              >
                <span>{t("cancel", "İptal")}</span>
              </button>
              <button
                type="button"
                onClick={handleRemoveBg}
                disabled={!isActive && draftMode === "none"}
                className="py-1.5 px-3 rounded-xl bg-rose-950/60 hover:bg-rose-900/70 disabled:opacity-45 disabled:cursor-not-allowed text-rose-200 border border-rose-500/40 text-[11px] font-bold flex items-center justify-center gap-1 transition cursor-pointer active:scale-95"
              >
                <X className="w-3.5 h-3.5 shrink-0" />
                <span>{t("vbg_remove_short_btn", "Kaldır")}</span>
              </button>
            </div>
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
