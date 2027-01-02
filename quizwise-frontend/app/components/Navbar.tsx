"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BrainCircuit,
  BookOpen,
  Gamepad2,
  Layers,
  GraduationCap,
  Trophy,
  Menu,
  X,
  Mic,
  ChevronDown,
  User,
  LogOut,
  Settings,
  Volume2,
  Crown,
  PenTool,
  ShieldCheck,
  Globe2,
  Sparkles,
  Landmark,
  Wallet,
  Info,
} from "lucide-react";
import dynamic from "next/dynamic";
import LanguageSelector from "./LanguageSelector";
import { VocaShipLogo } from "./brand/VocaShipLogo";
import { useTranslation } from "../context/LanguageContext";
import { useAuth } from "../context/AuthContext";
import { useProfile } from "../context/ProfileContext";
import { API_BASE } from "../config";
import { detectDefaultCurrency } from "../utils/currency";
import {
  COUNTRY_CHANGE_EVENT,
  getEffectiveDisplayCurrency,
} from "../utils/countries";
import { getInitials, isImageAvatarUrl } from "../utils/avatarHelper";
import {
  formatWalletAmount,
  WALLET_UPDATED_EVENT,
  WalletState,
} from "./payments/WalletTopUpModal";

const AuthModal = dynamic(() => import("./auth/AuthModal"), { ssr: false });
const SettingsModal = dynamic(() => import("./auth/SettingsModal"), { ssr: false });
const CheckoutModal = dynamic(() => import("./payments/CheckoutModal"), { ssr: false });
const WalletTopUpModal = dynamic(() => import("./payments/WalletTopUpModal"), { ssr: false });
const WelcomeVoyageModal = dynamic(() => import("./auth/WelcomeVoyageModal"), { ssr: false });

export default function Navbar() {
  const pathname = usePathname();
  const { t } = useTranslation();
  const {
    user,
    isAuthReady,
    hasEntered,
    isGuest,
    enterGuestMode,
    logout,
    isAuthModalOpen,
    setIsAuthModalOpen,
    authModalTab,
    openAuthModal,
    isProUpgradeModalOpen,
    proUpgradeReason,
    closeProUpgradeModal,
  } = useAuth();
  const {
    userProfile,
    isSettingsModalOpen,
    setIsSettingsModalOpen,
    settingsInitialTab,
    setSettingsInitialTab,
  } = useProfile();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isUserDropdownOpen, setIsUserDropdownOpen] = useState(false);
  const [isProCheckoutOpen, setIsProCheckoutOpen] = useState(false);
  const [isWalletModalOpen, setIsWalletModalOpen] = useState(false);
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [walletCurrency, setWalletCurrency] = useState<string>(() =>
    getEffectiveDisplayCurrency(userProfile?.country_code) || detectDefaultCurrency()
  );
  const [isLiveClubRoomOpen, setIsLiveClubRoomOpen] = useState(false);

  const displayWalletCurrency = userProfile?.country_code
    ? getEffectiveDisplayCurrency(userProfile.country_code)
    : walletCurrency;

  useEffect(() => {
    const syncCountryCurrency = (ev?: Event) => {
      const detail = (ev as CustomEvent<{ displayCurrency?: string }> | undefined)?.detail;
      if (detail?.displayCurrency) {
        setWalletCurrency(detail.displayCurrency);
      } else if (userProfile?.country_code) {
        setWalletCurrency(getEffectiveDisplayCurrency(userProfile.country_code));
      }
    };
    syncCountryCurrency();
    window.addEventListener(COUNTRY_CHANGE_EVENT, syncCountryCurrency);
    return () => {
      window.removeEventListener(COUNTRY_CHANGE_EVENT, syncCountryCurrency);
    };
  }, [userProfile?.country_code]);

  const activeWalletUserId = String(user?.id || userProfile?.id || "").trim();

  useEffect(() => {
    if (!user || isGuest || !activeWalletUserId) {
      setWalletBalance(0);
      return;
    }
    let cancelled = false;
    const loadBalance = async () => {
      try {
        const cleanBase = API_BASE.replace(/\/+$/, "");
        const res = await fetch(
          `${cleanBase}/api/v1/wallet/me?user_id=${encodeURIComponent(activeWalletUserId)}`,
          { cache: "no-store" }
        );
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (!cancelled && data?.wallet) {
          setWalletBalance(Number(data.wallet.available_balance || 0));
          setWalletCurrency(String(data.wallet.currency || "TRY"));
        }
      } catch {}
    };
    void loadBalance();

    const handleWalletUpdate = (ev: Event) => {
      const detail = (ev as CustomEvent<WalletState>).detail;
      if (detail && typeof detail.available_balance === "number") {
        setWalletBalance(Number(detail.available_balance));
        if (detail.currency) setWalletCurrency(String(detail.currency));
      }
    };
    window.addEventListener(WALLET_UPDATED_EVENT, handleWalletUpdate);
    return () => {
      cancelled = true;
      window.removeEventListener(WALLET_UPDATED_EVENT, handleWalletUpdate);
    };
  }, [user, isGuest, activeWalletUserId]);

  useEffect(() => {
    const syncLiveClub = () => {
      if (typeof document === "undefined") return;
      setIsLiveClubRoomOpen(document.documentElement.dataset.liveClubRoom === "1");
    };
    syncLiveClub();
    window.addEventListener("vocaship_live_club_room_change", syncLiveClub);
    return () => {
      window.removeEventListener("vocaship_live_club_room_change", syncLiveClub);
    };
  }, [pathname]);

  const userDropdownRef = useRef<HTMLDivElement>(null);
  const mobileMenuRef = useRef<HTMLDivElement>(null);

  // Dropdown dışına tıklandığında menüyü kapat
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        userDropdownRef.current &&
        !userDropdownRef.current.contains(event.target as Node)
      ) {
        setIsUserDropdownOpen(false);
      }
      if (
        mobileMenuRef.current &&
        !mobileMenuRef.current.contains(event.target as Node)
      ) {
        setMobileMenuOpen(false);
      }
    };
    if (isUserDropdownOpen || mobileMenuOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isUserDropdownOpen, mobileMenuOpen]);

  // 7 Temel Menü Bağlantısı (Tüm 7 Dille %100 Senkronize)
  const navLinks = [
    {
      name: t("nav_word_pool", "Kelime Havuzu"),
      href: "/",
      icon: Layers,
      emoji: "📚",
      isActive: pathname === "/" || pathname.startsWith("/study"),
    },
    {
      name: t("nav_reading_room", "Okuma Odası"),
      href: "/reading",
      icon: BookOpen,
      emoji: "📖",
      isActive: pathname.startsWith("/reading"),
    },
    {
      name: t("nav_speaking_studio", "Konuşma Stüdyosu"),
      href: "/speaking",
      icon: Mic,
      emoji: "🎙️",
      isActive: pathname.startsWith("/speaking"),
    },
    {
      name: t("nav_writing_studio", "Yazma Stüdyosu"),
      href: "/writing",
      icon: PenTool,
      emoji: "✍️",
      isActive: pathname.startsWith("/writing"),
    },
    {
      name: t("nav_game_arena", "Oyun Arenası"),
      href: "/games",
      icon: Gamepad2,
      emoji: "🎮",
      isActive:
        pathname.startsWith("/games") ||
        pathname.startsWith("/classroom/host") ||
        pathname.includes("/lobby"),
    },
    {
      name: t("nav_classrooms", "Sınıflarım"),
      href: "/classroom",
      icon: GraduationCap,
      emoji: "🎓",
      isActive:
        pathname.startsWith("/classroom") &&
        !pathname.startsWith("/classroom/host") &&
        !pathname.includes("/lobby"),
    },
    {
      name: t("nav_clubs", "Kulüpler"),
      href: "/events",
      icon: Globe2,
      emoji: "🌍",
      isActive: pathname.startsWith("/events"),
    },
  ];

  const currentUsername = user ? (userProfile.username || user.username || "") : "";
  const isSuperAdmin = Boolean(
    user?.email && user.email.toLowerCase().trim() === "bpalaz1@gmail.com"
  );
  const isPro = Boolean(
    user &&
      (user.isPro ||
        user.planTier === "pro" ||
        user.role === "admin" ||
        userProfile.is_pro ||
        userProfile.planTier === "pro" ||
        userProfile.plan_tier === "pro")
  );
  const planTier: "free" | "pro" = isPro ? "pro" : "free";
  const avatarUrl = user ? (userProfile.avatar_url || "") : "";
  const userInitials = user
    ? getInitials(userProfile.full_name || user.fullName, currentUsername)
    : "";

  const rawSubscriptionStatus = (
    userProfile.subscription_status ||
    user?.subscriptionStatus ||
    ""
  )
    .toLowerCase()
    .trim();
  const trialEndsAt = userProfile.trial_ends_at || user?.trialEndsAt || null;
  const computedTrialDaysLeft: number | null = (() => {
    const serverDays =
      typeof userProfile.trial_days_left === "number"
        ? userProfile.trial_days_left
        : typeof user?.trialDaysLeft === "number"
        ? user.trialDaysLeft
        : null;
    if (serverDays !== null) return Math.max(0, serverDays);
    if (rawSubscriptionStatus === "trial" && trialEndsAt) {
      const diffMs = new Date(trialEndsAt).getTime() - Date.now();
      if (!isNaN(diffMs)) {
        return diffMs <= 0 ? 0 : Math.max(1, Math.ceil(diffMs / 86400000));
      }
    }
    return null;
  })();

  const isTrialActive =
    rawSubscriptionStatus === "trial" &&
    (computedTrialDaysLeft === null || computedTrialDaysLeft > 0);
  const isTrialExpired =
    rawSubscriptionStatus === "expired" ||
    (rawSubscriptionStatus === "trial" && computedTrialDaysLeft === 0);
  const isPaidPro = Boolean(user) && isPro && !isTrialActive && !isTrialExpired;

  // Akıllı tahta veya canlı kulüp odasında genel site üst menüsünü (Navbar) gizle; tüm ekran yüksekliği odaya ayrılsın
  if (pathname?.startsWith("/classroom/board") || isLiveClubRoomOpen) {
    return (
      <>
        <AuthModal
          isOpen={isAuthModalOpen}
          onClose={() => setIsAuthModalOpen(false)}
        />
        <SettingsModal
          isOpen={isSettingsModalOpen}
          onClose={() => setIsSettingsModalOpen(false)}
          initialTab={settingsInitialTab}
        />
      </>
    );
  }

  return (
    <>
      <header
        data-theme-preserve="dark"
        className="fixed top-0 inset-x-0 z-50 w-full max-w-full pt-[env(safe-area-inset-top)] bg-slate-950/90 backdrop-blur-md border-b border-slate-800/80 shadow-lg overflow-visible"
      >
        <div className="max-w-7xl mx-auto w-full max-w-full h-16 px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-2 overflow-visible">
            {/* SOL BÖLGE: LOGO (asla sıkışmaz) */}
            <div className="flex items-center shrink-0">
              <Link
                href="/"
                className="flex items-center group hover:scale-[1.02] active:scale-95 transition-all duration-150 shrink-0"
              >
                <VocaShipLogo
                  variant="horizontal"
                  className="[&>div>span:first-child]:text-white scale-90 sm:scale-100 origin-left"
                />
              </Link>
            </div>

            {/* ORTA BÖLGE: 7 ANA SEKME (yatay telefon & dar tabletlerde akıcı yatay kaydırma) */}
            <nav
              aria-label={t("nav_primary_aria", "Ana Gezinme")}
              className="hidden md:flex flex-1 min-w-0 items-center justify-start xl:justify-center gap-1 overflow-x-auto no-scrollbar whitespace-nowrap py-1"
            >
              {navLinks.map((item) => {
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`relative flex items-center space-x-1.5 px-2.5 lg:px-3 py-1.5 rounded-xl text-xs font-semibold hover:scale-[1.02] active:scale-95 transition-all duration-150 whitespace-nowrap shrink-0 ${
                      item.isActive
                        ? "bg-gradient-to-r from-indigo-500/20 to-emerald-500/15 border border-emerald-500/30 text-white shadow-sm font-bold"
                        : "text-slate-400 hover:bg-slate-800/60 hover:text-white transition-all border border-transparent"
                    }`}
                  >
                    <span className="text-sm leading-none">{item.emoji}</span>
                    <span>{item.name}</span>
                    {item.isActive && (
                      <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-4 h-0.5 bg-emerald-400 rounded-full" />
                    )}
                  </Link>
                );
              })}
            </nav>

            {/* SAĞ BÖLGE: DİL SEÇİCİ, CÜZDAN, PROFİL & HAMBURGER (her genişlikte sağda sabit) */}
            <div className="shrink-0 flex items-center gap-1.5 sm:gap-2 overflow-visible">
              {/* Dil Seçici (🇹🇷 TR, EN, DE, ES, FR, IT, RU) */}
              <LanguageSelector align="right" />

              {/* OTURUM YOKSA: Misafir Etiketi + Ücretsiz Kayıt Ol / Giriş Yap — OTURUM VARSA: Kullanıcı Kapsülü */}
              {!user ? (
                isGuest ? (
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      data-testid="navbar-guest-badge"
                      className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-slate-900 border border-slate-700/80 text-[11px] font-bold text-slate-300 whitespace-nowrap"
                    >
                      🧭 {t("header_guest_badge", "Misafir")}
                    </span>
                    <button
                      type="button"
                      data-testid="navbar-guest-register-btn"
                      onClick={() => openAuthModal("register")}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-gradient-to-r from-emerald-500 via-teal-500 to-sky-500 hover:from-emerald-400 hover:to-sky-400 text-slate-950 text-xs font-black shadow-lg shadow-emerald-500/20 transition active:scale-95 cursor-pointer whitespace-nowrap"
                    >
                      <span>🚀 {t("header_free_signup_btn", "Ücretsiz Kayıt Ol")}</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    data-testid="navbar-auth-cta-btn"
                    onClick={() => openAuthModal("login")}
                    className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-full bg-gradient-to-r from-indigo-600 via-sky-500 to-emerald-500 hover:from-indigo-500 hover:to-emerald-400 text-white text-xs font-black shadow-lg shadow-sky-500/25 transition active:scale-95 cursor-pointer whitespace-nowrap"
                  >
                    <span>🚀 {t("nav_auth_cta", "Giriş Yap / Kayıt Ol")}</span>
                  </button>
                )
              ) : (
                <div className="relative shrink-0 overflow-visible" ref={userDropdownRef}>
                  <button
                    type="button"
                    data-testid="navbar-user-capsule"
                    onClick={() => setIsUserDropdownOpen((prev) => !prev)}
                    className="flex items-center gap-2 px-1.5 py-1 sm:pr-3 rounded-full bg-slate-900/90 hover:bg-slate-850 border border-slate-800/90 hover:border-slate-700 transition-all cursor-pointer shadow-sm active:scale-95 select-none"
                    aria-expanded={isUserDropdownOpen}
                    title={t("nav_account_menu")}
                  >
                    {/* Seçili Avatar İkonu veya Baş Harf Monogramı (36x36 yuvarlak portre) */}
                    <div className="w-9 h-9 rounded-full bg-gradient-to-br from-emerald-500 to-indigo-600 border border-emerald-300/40 flex items-center justify-center text-xs font-black text-white shadow-inner shrink-0 overflow-hidden">
                      {isImageAvatarUrl(avatarUrl) ? (
                        <img
                          src={avatarUrl}
                          alt={currentUsername}
                          className="w-full h-full object-cover"
                        />
                      ) : avatarUrl ? (
                        <span className="text-base leading-none">{avatarUrl}</span>
                      ) : (
                        <span>{userInitials}</span>
                      )}
                    </div>

                    {/* Yanında yalnızca kullanıcı adı */}
                    <span className="text-xs font-bold text-slate-100 tracking-tight max-w-[60px] sm:max-w-[90px] xl:max-w-[140px] truncate">
                      {currentUsername.replace(/^@+/, "")}
                    </span>

                    <ChevronDown
                      className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 hidden sm:block ${
                        isUserDropdownOpen ? "rotate-180 text-white" : ""
                      }`}
                    />
                  </button>

                  {/* MİNİMAL DROPDOWN MENÜ (Yalnızca oturum açıkken — yatay/dikey mobilde kaydırmalı) */}
                  {isUserDropdownOpen && (
                    <div
                      data-theme-preserve="dark"
                      className="absolute right-0 top-full mt-2 w-64 max-w-[calc(100vw-16px)] max-h-[75vh] overflow-y-auto overscroll-contain z-[9999] bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl p-2 pb-5 space-y-1 animate-in fade-in zoom-in-95 duration-150"
                    >
                      {/* Kullanıcı Özeti Başlığı */}
                      <div className="px-3 py-2 border-b border-slate-800/80 flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-full bg-gradient-to-br from-emerald-500 to-indigo-600 border border-emerald-300/40 flex items-center justify-center text-xs font-black text-white shrink-0 overflow-hidden">
                          {isImageAvatarUrl(avatarUrl) ? (
                            <img
                              src={avatarUrl}
                              alt=""
                              className="w-full h-full object-cover rounded-full"
                            />
                          ) : avatarUrl ? (
                            <span className="text-sm leading-none">{avatarUrl}</span>
                          ) : (
                            <span>{userInitials}</span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-black text-white truncate">
                            {userProfile.full_name || user.fullName || currentUsername}
                          </p>
                          <p className="text-[11px] text-slate-400 truncate font-mono">
                            {currentUsername.replace(/^@+/, "")}
                          </p>
                          {isPro ? (
                            <p className="text-[11px] font-bold text-amber-300 mt-0.5">
                              👑 VocaShip PRO
                            </p>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setIsUserDropdownOpen(false);
                                setIsProCheckoutOpen(true);
                              }}
                              className="mt-1 text-[11px] font-bold text-amber-300 hover:text-amber-200 transition cursor-pointer text-left truncate block w-full"
                            >
                              {t("nav_free_upgrade_line", "Ücretsiz Plan • PRO'ya Yükselt")}
                            </button>
                          )}
                        </div>
                      </div>

                      {/* 🛡️ Gizli Admin Kontrol Merkezi & HQ Kısayolları (Yalnızca Admin) */}
                      {isSuperAdmin && (
                        <div className="space-y-1.5">
                          <Link
                            href="/admin"
                            onClick={() => setIsUserDropdownOpen(false)}
                            className="w-full px-3 py-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 text-xs font-black text-rose-300 hover:text-rose-200 transition flex items-center gap-2.5 cursor-pointer"
                          >
                            <span>🛡️ {t("nav_admin_center", "Admin Kontrol Merkezi")}</span>
                          </Link>
                          <Link
                            href="/hq"
                            onClick={() => setIsUserDropdownOpen(false)}
                            className="w-full px-3 py-2.5 rounded-xl bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/25 text-xs font-black text-indigo-300 hover:text-indigo-200 transition flex items-center gap-2.5 cursor-pointer"
                          >
                            <Sparkles className="w-3.5 h-3.5 shrink-0 text-indigo-300" />
                            <span>{t("nav_admin_hq", "AI Büyüme & Medya Stüdyosu (HQ)")}</span>
                          </Link>
                          <Link
                            href="/boardroom"
                            onClick={() => setIsUserDropdownOpen(false)}
                            className="w-full px-3 py-2.5 rounded-xl bg-fuchsia-500/10 hover:bg-fuchsia-500/20 border border-fuchsia-500/25 text-xs font-black text-fuchsia-300 hover:text-fuchsia-200 transition flex items-center gap-2.5 cursor-pointer"
                          >
                            <Landmark className="w-3.5 h-3.5 shrink-0 text-fuchsia-300" />
                            <span>{t("nav_admin_boardroom", "Yönetim Kurulu (AI Boardroom)")}</span>
                          </Link>
                        </div>
                      )}

                      {/* 🎁 Davet Et & Kazan (Referans Programı) */}
                      <Link
                        href="/referrals"
                        onClick={() => setIsUserDropdownOpen(false)}
                        className="w-full px-3 py-2.5 rounded-xl text-xs font-semibold text-emerald-300 hover:bg-emerald-500/15 hover:text-emerald-200 transition flex items-center gap-2.5 cursor-pointer text-left"
                      >
                        <span>🎁 {t("nav_refer_and_earn", "Davet Et & Kazan")}</span>
                      </Link>

                      {/* 💳 Cüzdan & Bakiye */}
                      <button
                        type="button"
                        data-testid="navbar-wallet-dropdown-item"
                        onClick={() => {
                          setIsUserDropdownOpen(false);
                          setIsWalletModalOpen(true);
                        }}
                        className="w-full px-3 py-2.5 rounded-xl text-xs font-semibold text-slate-200 hover:bg-emerald-500/15 hover:text-white transition flex items-center justify-between gap-2 cursor-pointer text-left"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Wallet className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
                          <span className="truncate">{t("wallet_title", "Cüzdan & Bakiye")}</span>
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-black font-mono tabular-nums shrink-0">
                          {formatWalletAmount(walletBalance, displayWalletCurrency)}
                        </span>
                      </button>

                      {/* 👤 Profil & Hesap Ayarları */}
                      <button
                        type="button"
                        onClick={() => {
                          setIsUserDropdownOpen(false);
                          setSettingsInitialTab("profile");
                          setIsSettingsModalOpen(true);
                        }}
                        className="w-full px-3 py-2.5 rounded-xl text-xs font-semibold text-slate-200 hover:bg-slate-800 hover:text-white transition flex items-center gap-2.5 cursor-pointer text-left"
                      >
                        <span>👤 {t("nav_profile_account")}</span>
                      </button>

                      {/* 📖 Öğrenme & Dil Tercihleri */}
                      <button
                        type="button"
                        onClick={() => {
                          setIsUserDropdownOpen(false);
                          setSettingsInitialTab("learning");
                          setIsSettingsModalOpen(true);
                        }}
                        className="w-full px-3 py-2.5 rounded-xl text-xs font-semibold text-slate-200 hover:bg-slate-800 hover:text-white transition flex items-center gap-2.5 cursor-pointer text-left"
                      >
                        <span>📖 {t("nav_learning_prefs")}</span>
                      </button>

                      {/* 🔊 Ses & Tema Ayarları */}
                      <button
                        type="button"
                        onClick={() => {
                          setIsUserDropdownOpen(false);
                          setSettingsInitialTab("audio_theme");
                          setIsSettingsModalOpen(true);
                        }}
                        className="w-full px-3 py-2.5 rounded-xl text-xs font-semibold text-slate-200 hover:bg-slate-800 hover:text-white transition flex items-center gap-2.5 cursor-pointer text-left"
                      >
                        <span>🔊 {t("nav_audio_theme")}</span>
                      </button>

                      {/* ℹ️ Hakkında */}
                      <button
                        type="button"
                        data-testid="navbar-about-dropdown-item"
                        onClick={() => {
                          setIsUserDropdownOpen(false);
                          setSettingsInitialTab("about");
                          setIsSettingsModalOpen(true);
                        }}
                        className="w-full px-3 py-2.5 rounded-xl text-xs font-semibold text-slate-200 hover:bg-slate-800 hover:text-white transition flex items-center gap-2.5 cursor-pointer text-left"
                      >
                        <Info className="w-3.5 h-3.5 shrink-0 text-indigo-400" />
                        <span>{t("settings_tab_about", "Hakkında")}</span>
                      </button>

                      {/* 🚪 Yalnızca Çıkış Yap */}
                      <div className="pt-1 border-t border-slate-800/80">
                        <button
                          type="button"
                          data-testid="navbar-logout-btn"
                          onClick={() => {
                            setIsUserDropdownOpen(false);
                            logout();
                          }}
                          className="w-full px-3 py-2.5 rounded-xl text-xs font-semibold text-rose-400 hover:bg-rose-500/10 hover:text-rose-300 transition text-left cursor-pointer flex items-center gap-2.5"
                        >
                          <span>🚪 {t("nav_logout", "Çıkış Yap")}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Mobil Hamburger Menü Butonu & Kompakt Hesap Açılır Paneli */}
              <div className="relative md:hidden shrink-0" ref={mobileMenuRef}>
                <button
                  type="button"
                  onClick={() => {
                    setIsUserDropdownOpen(false);
                    setMobileMenuOpen((prev) => !prev);
                  }}
                  className="p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:scale-[1.02] active:scale-95 transition-all duration-150 shrink-0 cursor-pointer"
                  aria-label={mobileMenuOpen ? t("lib_close", "Kapat") : t("nav_open_menu")}
                  aria-expanded={mobileMenuOpen}
                >
                  {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
                </button>

                {mobileMenuOpen && (
                  <div
                    data-theme-preserve="dark"
                    className="absolute right-0 top-full mt-2 w-64 max-w-[calc(100vw-1rem)] h-auto max-h-fit overflow-y-auto z-[9999] rounded-2xl border border-slate-700/80 bg-slate-950/98 p-2 space-y-1 shadow-2xl animate-in fade-in zoom-in-95 duration-150"
                  >
                    {/* Kompakt Kullanıcı / Logo Satırı */}
                    <div className="px-3 py-2 border-b border-slate-800/80 flex items-center justify-between gap-2">
                      {user ? (
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-emerald-500 to-indigo-600 border border-emerald-300/40 flex items-center justify-center text-xs font-black text-white shrink-0 overflow-hidden">
                            {isImageAvatarUrl(avatarUrl) ? (
                              <img
                                src={avatarUrl}
                                alt=""
                                className="w-full h-full object-cover rounded-full"
                              />
                            ) : avatarUrl ? (
                              <span className="text-sm leading-none">{avatarUrl}</span>
                            ) : (
                              <span>{userInitials}</span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-black text-white truncate">
                              {userProfile.full_name || user.fullName || currentUsername}
                            </p>
                            <p className="text-[11px] text-slate-400 truncate font-mono">
                              {currentUsername.replace(/^@+/, "")}
                            </p>
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs font-black text-white truncate">VocaShip</span>
                      )}
                      <button
                        type="button"
                        onClick={() => setMobileMenuOpen(false)}
                        aria-label={t("lib_close", "Kapat")}
                        className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition shrink-0 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {user && (
                      <button
                        type="button"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          setIsWalletModalOpen(true);
                        }}
                        className="w-full px-3 py-2.5 rounded-xl text-xs font-semibold text-slate-200 hover:bg-emerald-500/15 hover:text-white transition flex items-center justify-between gap-2 cursor-pointer text-left"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Wallet className="w-4 h-4 shrink-0 text-emerald-400" />
                          <span className="truncate">{t("wallet_title", "Cüzdan & Bakiye")}</span>
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-black font-mono tabular-nums shrink-0">
                          {formatWalletAmount(walletBalance, displayWalletCurrency)}
                        </span>
                      </button>
                    )}

                    {user && (
                      <Link
                        href="/referrals"
                        onClick={() => setMobileMenuOpen(false)}
                        className="w-full px-3 py-2.5 rounded-xl text-xs font-semibold text-emerald-300 hover:bg-emerald-500/15 hover:text-emerald-200 transition flex items-center gap-2.5 cursor-pointer text-left"
                      >
                        <span>🎁 {t("nav_refer_and_earn", "Davet Et & Kazan")}</span>
                      </Link>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        setSettingsInitialTab("profile");
                        setIsSettingsModalOpen(true);
                      }}
                      className="w-full px-3 py-2.5 rounded-xl text-xs font-semibold text-slate-200 hover:bg-slate-800 hover:text-white transition flex items-center gap-2.5 cursor-pointer text-left"
                    >
                      <Settings className="w-4 h-4 text-indigo-400 shrink-0" />
                      <span>{t("nav_account_settings", "Hesap Ayarları")}</span>
                    </button>

                    {user && (
                      <div className="pt-1 border-t border-slate-800/80">
                        <button
                          type="button"
                          onClick={() => {
                            setMobileMenuOpen(false);
                            logout();
                          }}
                          className="w-full px-3 py-2.5 rounded-xl text-xs font-semibold text-rose-400 hover:bg-rose-500/10 hover:text-rose-300 transition flex items-center gap-2.5 text-left cursor-pointer"
                        >
                          <LogOut className="w-4 h-4 text-rose-400 shrink-0" />
                          <span>{t("nav_logout", "Çıkış Yap")}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
        </div>
      </header>

      {/* Global Modallar */}
      {!isAuthReady ? null : !hasEntered && !isAuthModalOpen ? (
        <WelcomeVoyageModal
          isOpen={true}
          onSkip={enterGuestMode}
          onOpenRegister={() => openAuthModal("register")}
          onOpenLogin={() => openAuthModal("login")}
        />
      ) : null}

      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        initialTab={authModalTab}
      />

      <SettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        initialTab={settingsInitialTab}
      />

      <CheckoutModal
        isOpen={isProCheckoutOpen || isProUpgradeModalOpen}
        onClose={() => {
          setIsProCheckoutOpen(false);
          closeProUpgradeModal();
        }}
        mode="pro_plan"
        reasonMessage={proUpgradeReason || undefined}
      />

      <WalletTopUpModal
        isOpen={isWalletModalOpen}
        onClose={() => setIsWalletModalOpen(false)}
        onTopUpSuccess={(updated) => {
          setWalletBalance(Number(updated.available_balance || 0));
          setWalletCurrency(String(updated.currency || "TRY"));
        }}
      />
    </>
  );
}
