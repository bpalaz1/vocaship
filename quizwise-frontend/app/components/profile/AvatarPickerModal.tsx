"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  X,
  Sparkles,
  Camera,
  Upload,
  Check,
  RefreshCw,
  Loader2,
  AlertCircle,
  Crop,
} from "lucide-react";
import { useProfile } from "../../context/ProfileContext";
import { useLanguage } from "../../context/LanguageContext";
import { useAppTheme } from "../../context/ThemeContext";

export interface AvatarPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectAvatar?: (avatarUrl: string) => void;
}

// 10 Standart İsimsiz Avatar (5 Kadın, 5 Erkek/Karakter)
// KESİNLİKLE hiçbir isim veya unvan içermez; yalnızca 1-10 arası sıra numarası taşır.
const STANDARD_AVATARS = [
  { id: 1, path: "/avatars/presets/avatar_01.svg" },
  { id: 2, path: "/avatars/presets/avatar_02.svg" },
  { id: 3, path: "/avatars/presets/avatar_03.svg" },
  { id: 4, path: "/avatars/presets/avatar_04.svg" },
  { id: 5, path: "/avatars/presets/avatar_05.svg" },
  { id: 6, path: "/avatars/presets/avatar_06.svg" },
  { id: 7, path: "/avatars/presets/avatar_07.svg" },
  { id: 8, path: "/avatars/presets/avatar_08.svg" },
  { id: 9, path: "/avatars/presets/avatar_09.svg" },
  { id: 10, path: "/avatars/presets/avatar_10.svg" },
];

export default function AvatarPickerModal({
  isOpen,
  onClose,
  onSelectAvatar,
}: AvatarPickerModalProps) {
  const { userProfile, updateAvatar } = useProfile();
  const { t } = useLanguage();
  const { isDark } = useAppTheme();

  const [activeTab, setActiveTab] = useState<"standard" | "upload" | "camera">("standard");
  const [selectedAvatar, setSelectedAvatar] = useState<string>("/avatars/presets/avatar_01.svg");
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveSuccess, setSaveSuccess] = useState<boolean>(false);

  // Kamera Durumları
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isCameraActive, setIsCameraActive] = useState<boolean>(false);
  const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);

  // Yükleme Durumları
  const [uploadedPhoto, setUploadedPhoto] = useState<string | null>(null);

  // Referanslar
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Modal açıldığında mevcut avatarı seç
  useEffect(() => {
    if (isOpen) {
      if (userProfile.avatar_url) {
        setSelectedAvatar(userProfile.avatar_url);
      }
      setSaveSuccess(false);
      setCameraError(null);
    } else {
      stopCamera();
    }
  }, [isOpen, userProfile.avatar_url]);

  // Sekme değiştiğinde kamerayı durdur
  useEffect(() => {
    if (activeTab !== "camera") {
      stopCamera();
    }
  }, [activeTab]);

  // Bileşen kapandığında kamerayı kesinlikle durdur
  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const stopCamera = () => {
    if (cameraStream) {
      cameraStream.getTracks().forEach((track) => track.stop());
      setCameraStream(null);
    }
    setIsCameraActive(false);
  };

  const startCamera = async () => {
    setCameraError(null);
    setCapturedPhoto(null);
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error(t("av_cam_unsup", "Tarayıcınız kamera erişimini desteklemiyor."));
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 640 },
          facingMode: "user",
        },
        audio: false,
      });
      setCameraStream(stream);
      setIsCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }
    } catch (err: any) {
      console.warn("Kamera başlatma hatası:", err);
      if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
        setCameraError(t("av_cam_denied", "Kamera izni reddedildi. Lütfen tarayıcı izinlerinden kameraya izin verin."));
      } else if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
        setCameraError(t("av_cam_not_found", "Cihazınızda kullanılabilir kamera bulunamadı."));
      } else {
        setCameraError(err.message || t("av_cam_fail", "Kamera başlatılamadı. Lütfen tekrar deneyin."));
      }
      setIsCameraActive(false);
    }
  };

  // Video elementine stream bağlama
  useEffect(() => {
    if (isCameraActive && cameraStream && videoRef.current) {
      videoRef.current.srcObject = cameraStream;
      videoRef.current.play().catch(() => {});
    }
  }, [isCameraActive, cameraStream]);

  // Selfie Yakalama (Kare ve dairesel merkezli kırpma)
  const capturePhoto = () => {
    if (!videoRef.current || !canvasRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const size = Math.min(video.videoWidth || 480, video.videoHeight || 480);
    canvas.width = 400;
    canvas.height = 400;

    const startX = ((video.videoWidth || size) - size) / 2;
    const startY = ((video.videoHeight || size) - size) / 2;

    // Dairesel kırpma için kareyi orantılı al
    ctx.drawImage(video, startX, startY, size, size, 0, 0, 400, 400);

    const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
    setCapturedPhoto(dataUrl);
    setSelectedAvatar(dataUrl);
    stopCamera();
  };

  // Dosyadan Fotoğraf Yükleme
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      alert(t("av_invalid_img", "Lütfen geçerli bir görsel dosyası seçin (PNG, JPG, WebP)."));
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result as string;
      if (result) {
        setUploadedPhoto(result);
        setSelectedAvatar(result);
      }
    };
    reader.readAsDataURL(file);
  };

  // Avatarı Kaydet
  const handleSaveAvatar = async () => {
    if (!selectedAvatar) return;
    setIsSaving(true);
    try {
      await updateAvatar(selectedAvatar);
      onSelectAvatar?.(selectedAvatar);
      setSaveSuccess(true);
      setTimeout(() => {
        setSaveSuccess(false);
        onClose();
      }, 900);
    } catch (err) {
      console.warn("Avatar kayıt hatası:", err);
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-md animate-in fade-in duration-150 overflow-y-auto"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`relative w-full max-w-xl rounded-3xl border shadow-2xl overflow-hidden my-auto ${
          isDark
            ? "bg-slate-900 border-slate-800 text-slate-100"
            : "bg-white border-slate-300 text-slate-900"
        }`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Dekoratif Işıltı Efektleri */}
        <div className="absolute -top-24 -right-24 w-60 h-60 rounded-full bg-indigo-500/15 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-60 h-60 rounded-full bg-violet-500/10 blur-3xl pointer-events-none" />

        {/* Modal Başlığı */}
        <div
          className={`relative z-10 flex items-center justify-between px-6 pt-6 pb-4 border-b ${
            isDark ? "border-slate-800/80" : "border-slate-200 bg-white"
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-indigo-600 to-violet-500 flex items-center justify-center text-white shadow-lg shadow-indigo-500/30">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2
                className={`text-base font-bold tracking-tight ${
                  isDark ? "text-white font-black" : "text-slate-900 font-bold"
                }`}
              >
                {t("av_studio_title", "Avatar Stüdyosu")}
              </h2>
              <p className={`text-[11px] ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                {t("av_studio_sub", "10 standart portreden birini seçin veya kendi fotoğrafınızı yükleyin")}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className={`p-2 rounded-xl transition cursor-pointer ${
              isDark
                ? "bg-slate-800/80 hover:bg-slate-800 text-slate-400 hover:text-white"
                : "bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900"
            }`}
            aria-label={t("close", "Kapat")}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Canlı Dairesel Önizleme Alanı */}
        <div
          className={`relative z-10 px-6 pt-5 pb-3 flex flex-col sm:flex-row items-center justify-between gap-4 border-b ${
            isDark
              ? "border-slate-800/60 bg-slate-950/40"
              : "border-slate-200 bg-slate-50"
          }`}
        >
          <div className="flex items-center gap-3.5">
            {/* 36x36 / 72x72 Yuvarlak Önizleme */}
            <div className="w-16 h-16 sm:w-18 sm:h-18 rounded-full bg-gradient-to-tr from-indigo-600/30 to-violet-600/20 border-2 border-indigo-400/60 shadow-xl flex items-center justify-center overflow-hidden shrink-0 relative group">
              {selectedAvatar && (selectedAvatar.startsWith("http") || selectedAvatar.startsWith("/") || selectedAvatar.startsWith("data:")) ? (
                <img
                  src={selectedAvatar}
                  alt={t("badge_active_avatar", "Seçili Avatar")}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-2xl">{selectedAvatar || "🦊"}</span>
              )}
            </div>

            {/* Kullanıcı Bilgi Etiketi (Profil adı daima kendi username değeri kalır) */}
            <div className="flex flex-col">
              <span className={`text-xs font-bold tracking-tight ${isDark ? "text-white" : "text-slate-900"}`}>
                {userProfile.full_name || t("av_user_default", "Kullanıcı")}
              </span>
              <span className={`text-[11px] font-mono font-semibold ${isDark ? "text-indigo-400" : "text-indigo-700"}`}>
                @{userProfile.username || "user"}
              </span>
              <span className={`text-[10px] ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                {t("av_name_unaffected", "Profil adınız seçtiğiniz avatardan etkilenmez")}
              </span>
            </div>
          </div>

          {/* Sekme Seçici Butonları */}
          <div
            className={`flex items-center gap-1.5 p-1 rounded-2xl border shrink-0 ${
              isDark
                ? "bg-slate-950 border-slate-800"
                : "bg-slate-200/70 border-slate-300"
            }`}
          >
            <button
              type="button"
              onClick={() => setActiveTab("standard")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeTab === "standard"
                  ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                  : isDark
                  ? "text-slate-400 hover:text-white"
                  : "text-slate-700 hover:text-slate-900"
              }`}
            >
              {t("av_tab_std", "10 Standart")}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("upload")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                activeTab === "upload"
                  ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                  : isDark
                  ? "text-slate-400 hover:text-white"
                  : "text-slate-700 hover:text-slate-900"
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{t("av_tab_upload", "Yükle")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab("camera");
                startCamera();
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                activeTab === "camera"
                  ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                  : isDark
                  ? "text-slate-400 hover:text-white"
                  : "text-slate-700 hover:text-slate-900"
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Selfie</span>
            </button>
          </div>
        </div>

        {/* Gövde İçeriği */}
        <div className="relative z-10 p-6 min-h-[290px] flex flex-col justify-center">
          {/* ========================================================================= */}
          {/* 1. SEKME: 10 STANDART İSİMSİZ AVATAR VİTRİNİ                             */}
          {/* ========================================================================= */}
          {activeTab === "standard" && (
            <div className="space-y-3">
              <div className={`flex items-center justify-between text-xs ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                <span className={`font-semibold ${isDark ? "text-slate-300" : "text-slate-800"}`}>
                  {t("av_std_portraits", "Modern 2D Portreler (5 Kadın • 5 Erkek)")}
                </span>
                <span className="text-[11px] text-slate-500 font-mono">{t("av_10_opts", "10 Seçenek")}</span>
              </div>

              {/* 10 İsimsiz Şık Kutu Grid'i (Yalnızca 1-10 numara, ASLA isim yazmaz) */}
              <div className="grid grid-cols-5 gap-2.5 sm:gap-3">
                {STANDARD_AVATARS.map((avatar) => {
                  const isSelected = selectedAvatar === avatar.path;
                  return (
                    <button
                      key={avatar.id}
                      type="button"
                      onClick={() => setSelectedAvatar(avatar.path)}
                      className={`relative aspect-square rounded-2xl p-1.5 border transition-all duration-200 cursor-pointer flex flex-col items-center justify-center group ${
                        isSelected
                          ? isDark
                            ? "bg-indigo-600/20 border-indigo-400 ring-2 ring-indigo-400/50 shadow-lg shadow-indigo-500/20 scale-105"
                            : "bg-indigo-50 border-indigo-500 ring-2 ring-indigo-400/50 shadow-md scale-105"
                          : isDark
                          ? "bg-slate-950/70 hover:bg-slate-800/80 border-slate-800 hover:border-slate-700"
                          : "bg-slate-50 hover:bg-slate-100 border-slate-200 hover:border-slate-300"
                      }`}
                      title={`#${avatar.id}`}
                    >
                      {/* Numara Rozeti (1 - 10) */}
                      <span
                        className={`absolute top-1.5 left-1.5 px-1.5 py-0.2 rounded-md border text-[9px] font-mono font-bold ${
                          isDark
                            ? "bg-slate-900/80 border-slate-800 text-slate-400"
                            : "bg-white/95 border-slate-200 text-slate-700"
                        }`}
                      >
                        #{avatar.id}
                      </span>

                      {/* Seçili İkon Onayı */}
                      {isSelected && (
                        <div className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-indigo-500 text-white flex items-center justify-center shadow-md">
                          <Check className="w-2.5 h-2.5" />
                        </div>
                      )}

                      {/* 2D Vektörel Portre */}
                      <div className="w-full h-full rounded-full overflow-hidden flex items-center justify-center p-1">
                        <img
                          src={avatar.path}
                          alt=""
                          className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* 2. SEKME: DOSYADAN / GALERİDEN FOTOĞRAF YÜKLE                             */}
          {/* ========================================================================= */}
          {activeTab === "upload" && (
            <div className="flex flex-col items-center justify-center py-4 text-center space-y-4">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileUpload}
                className="hidden"
              />

              {uploadedPhoto ? (
                <div className="flex flex-col items-center space-y-3">
                  <div className="w-32 h-32 rounded-full overflow-hidden border-4 border-indigo-500/60 shadow-2xl relative">
                    <img
                      src={uploadedPhoto}
                      alt="Uploaded avatar"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-750 text-slate-200 text-xs font-semibold transition cursor-pointer flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>{t("av_choose_other", "Farklı Fotoğraf Seç")}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className={`w-full max-w-sm border-2 border-dashed hover:border-indigo-500 rounded-3xl p-8 flex flex-col items-center justify-center gap-3 transition cursor-pointer group ${
                    isDark
                      ? "border-slate-700 bg-slate-950/40 hover:bg-slate-950/80"
                      : "border-slate-300 bg-slate-50 hover:bg-indigo-50/40"
                  }`}
                >
                  <div className="w-14 h-14 rounded-2xl bg-indigo-500/10 group-hover:bg-indigo-500/20 text-indigo-500 flex items-center justify-center transition">
                    <Upload className="w-6 h-6" />
                  </div>
                  <div>
                    <p className={`text-sm font-bold ${isDark ? "text-white" : "text-slate-900"}`}>
                      {t("av_tap_upload", "Fotoğraf Yüklemek İçin Dokunun")}
                    </p>
                    <p className={`text-xs mt-1 ${isDark ? "text-slate-400" : "text-slate-600"}`}>
                      {t("av_upload_hint", "PNG, JPG veya WebP • Otomatik dairesel ortalanır")}
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ========================================================================= */}
          {/* 3. SEKME: CANLI SELFIE ÇEK                                                */}
          {/* ========================================================================= */}
          {activeTab === "camera" && (
            <div className="flex flex-col items-center justify-center py-2 text-center space-y-3">
              {/* Kamera Hata Durumu */}
              {cameraError && (
                <div className="w-full max-w-md p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2.5 text-left">
                  <AlertCircle className="w-5 h-5 shrink-0 text-rose-400" />
                  <span>{cameraError}</span>
                </div>
              )}

              {/* Canlı Video veya Çekilen Fotoğraf */}
              {capturedPhoto ? (
                <div className="flex flex-col items-center space-y-3">
                  <div className="w-32 h-32 rounded-full overflow-hidden border-4 border-emerald-500/60 shadow-2xl relative">
                    <img
                      src={capturedPhoto}
                      alt="Captured selfie"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setCapturedPhoto(null);
                        startCamera();
                      }}
                      className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-750 text-slate-200 text-xs font-semibold transition cursor-pointer flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>{t("av_retake", "Tekrar Çek")}</span>
                    </button>
                  </div>
                </div>
              ) : isCameraActive ? (
                <div className="flex flex-col items-center space-y-3">
                  {/* Dairesel Kılavuz Çerçeveli Video Akışı */}
                  <div className="relative w-44 h-44 sm:w-48 sm:h-48 rounded-full overflow-hidden border-4 border-indigo-500/80 shadow-2xl bg-black">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      autoPlay
                      className="w-full h-full object-cover transform -scale-x-100"
                    />
                    {/* Dairesel Hizalama Kılavuzu */}
                    <div className="absolute inset-0 rounded-full border-2 border-white/20 pointer-events-none" />
                  </div>

                  <button
                    type="button"
                    onClick={capturePhoto}
                    className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-slate-950 text-xs font-black shadow-lg shadow-emerald-500/30 transition cursor-pointer flex items-center gap-2 active:scale-95"
                  >
                    <Camera className="w-4 h-4" />
                    <span>{t("av_snap_photo", "Fotoğrafı Yakala (Snap)")}</span>
                  </button>
                </div>
              ) : (
                <div className="flex flex-col items-center space-y-3 py-4">
                  <button
                    type="button"
                    onClick={startCamera}
                    className="px-5 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition flex items-center gap-2 shadow-lg shadow-indigo-600/30 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>{t("av_start_cam", "Kamerayı Başlat")}</span>
                  </button>
                  <p className="text-xs text-slate-400">
                    {t("av_selfie_perm", "Selfie çekmek için tarayıcınızın kamera iznini onaylayın")}
                  </p>
                </div>
              )}

              {/* Gizli Canvas (Kare ortalama ve snapshot için) */}
              <canvas ref={canvasRef} className="hidden" />
            </div>
          )}
        </div>

        {/* Alt Çubuk / Kaydet Butonu */}
        <div
          className={`relative z-10 px-6 py-4 border-t flex items-center justify-between ${
            isDark
              ? "border-slate-800/80 bg-slate-950/60"
              : "border-slate-200 bg-slate-50"
          }`}
        >
          <span className={`text-[11px] ${isDark ? "text-slate-400" : "text-slate-600"}`}>
            {saveSuccess ? (
              <span className={`${isDark ? "text-emerald-400" : "text-emerald-600"} font-bold flex items-center gap-1`}>
                <Check className="w-3.5 h-3.5" /> {t("av_saved_ok", "Avatar başarıyla kaydedildi!")}
              </span>
            ) : (
              t("av_sync_hint", "Seçtiğiniz avatar anında tüm platforma yansır")
            )}
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                isDark
                  ? "bg-slate-800 hover:bg-slate-700 text-slate-300"
                  : "bg-slate-200 hover:bg-slate-300 text-slate-800"
              }`}
            >
              {t("cancel", "Vazgeç")}
            </button>
            <button
              type="button"
              onClick={handleSaveAvatar}
              disabled={isSaving || !selectedAvatar}
              className="px-5 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-40 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-lg shadow-indigo-600/30 cursor-pointer active:scale-95"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{t("saving", "Kaydediliyor...")}</span>
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>{t("av_save_btn", "Avatarı Kaydet")}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

