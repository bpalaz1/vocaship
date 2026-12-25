"use client";

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import { API_BASE } from "../config";
import { sanitizeUsername } from "../utils/avatarHelper";
import { clearLegacySharedCaches } from "../utils/userStorage";

export type PlanTier = "free" | "pro";
export type UserTier = "guest" | "free" | "pro";

function normalizePlanTier(raw?: unknown, isPro?: boolean, role?: unknown): PlanTier {
  if (isPro || String(role || "").toLowerCase() === "admin") return "pro";
  const s = String(raw || "").toLowerCase().trim();
  return s === "pro" ? "pro" : "free";
}

export interface AuthUser {
  id: string;
  username: string;
  fullName: string;
  email?: string;
  role: string;
  isPro: boolean;
  isEducator: boolean;
  planTier: PlanTier;
  tier: UserTier;
  dailyAiStoriesUsed?: number;
  dailyCustomTextsUsed?: number;
  dailySpeakingSessionsUsed?: number;
  monthlyClubsJoined?: number;
  monthlyClubsLimit?: number | null;
  emailVerified?: boolean;
  subscriptionStatus?: string | null;
  trialEndsAt?: string | null;
  trialDaysLeft?: number | null;
}

export interface RegisterResult {
  requiresEmailVerification: boolean;
  email: string;
  devVerificationCode?: string | null;
  verificationSent?: boolean;
  message?: string;
  user?: AuthUser;
}

export interface AuthContextType {
  user: AuthUser | null;
  token: string | null;
  tier: UserTier;
  isLoading: boolean;
  isAuthReady: boolean;
  hasEntered: boolean;
  isGuest: boolean;
  gateReason: string | null;
  setGateReason: (reason: string | null) => void;
  sessionRevokedNotice: string | null;
  clearSessionRevokedNotice: () => void;
  enterGuestMode: () => void;
  openRegistrationGate: (reason?: string) => void;
  isProUpgradeModalOpen: boolean;
  proUpgradeReason: string | null;
  openProUpgradeModal: (reason?: string) => void;
  closeProUpgradeModal: () => void;
  refreshQuotaProfile: () => Promise<void>;
  handleQuotaErrorResponse: (httpStatus: number, body: any) => boolean;
  isAuthModalOpen: boolean;
  setIsAuthModalOpen: (open: boolean) => void;
  authModalTab: "login" | "register";
  setAuthModalTab: (tab: "login" | "register") => void;
  openAuthModal: (tab?: "login" | "register") => void;
  isWelcomeModalOpen: boolean;
  setIsWelcomeModalOpen: (open: boolean) => void;
  openWelcomeModal: () => void;
  login: (usernameOrEmail: string, password: string) => Promise<AuthUser>;
  register: (
    fullName: string,
    username: string,
    password: string,
    email: string,
    refCode?: string
  ) => Promise<RegisterResult>;
  verifyEmail: (email: string, code: string) => Promise<AuthUser>;
  forgotPassword: (
    email: string
  ) => Promise<{ ok: boolean; message: string; devCode?: string | null }>;
  resetPassword: (
    email: string,
    code: string,
    newPassword: string
  ) => Promise<{ ok: boolean; message: string }>;
  upgradeToPro: () => Promise<AuthUser>;
  logout: () => void;
}

export const AUTH_TOKEN_STORAGE_KEY = "vorego_auth_token";
export const AUTH_USER_STORAGE_KEY = "vorego_auth_user";
const ENTERED_STORAGE_KEY = "vocaship_entered";
const WELCOME_SKIPPED_KEY = "vocaship_welcome_skipped";
const LOGGED_OUT_KEY = "vocaship_logged_out";
const GUEST_MODE_KEY = "vocaship_guest";

export function getAuthToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return (
      localStorage.getItem("vocaship_token") ||
      localStorage.getItem("access_token") ||
      localStorage.getItem(AUTH_TOKEN_STORAGE_KEY) ||
      localStorage.getItem("token") ||
      null
    );
  } catch {
    return null;
  }
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function getAuthEndpoint(
  path:
    | "login"
    | "register"
    | "verify-email"
    | "forgot-password"
    | "reset-password"
    | "upgrade-pro"
    | "logout"
    | "me"
): string {
  const cleaned = (
    API_BASE ||
    process.env.NEXT_PUBLIC_API_URL ||
    "https://vocaship-api.onrender.com"
  ).replace(/\/+$/, "");
  if (cleaned.endsWith("/api/v1")) {
    return `${cleaned}/auth/${path}`;
  }
  return `${cleaned}/api/v1/auth/${path}`;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isAuthReady, setIsAuthReady] = useState<boolean>(false);
  const [hasEntered, setHasEntered] = useState<boolean>(false);
  const [isGuest, setIsGuest] = useState<boolean>(false);
  const [gateReason, setGateReason] = useState<string | null>(null);
  const [sessionRevokedNotice, setSessionRevokedNotice] = useState<string | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  const [authModalTab, setAuthModalTab] = useState<"login" | "register">("login");
  const [isWelcomeModalOpen, setIsWelcomeModalOpen] = useState<boolean>(false);
  const [isProUpgradeModalOpen, setIsProUpgradeModalOpen] = useState<boolean>(false);
  const [proUpgradeReason, setProUpgradeReason] = useState<string | null>(null);
  const revokingGuardRef = useRef<boolean>(false);

  const clearSessionRevokedNotice = useCallback(() => {
    setSessionRevokedNotice(null);
  }, []);

  const handleSessionRevoked = useCallback((customMsg?: string) => {
    if (revokingGuardRef.current) return;
    revokingGuardRef.current = true;
    setTimeout(() => {
      revokingGuardRef.current = false;
    }, 1500);

    setUser(null);
    setToken(null);
    setIsGuest(false);
    setHasEntered(true);
    setGateReason(null);
    setIsWelcomeModalOpen(false);
    setSessionRevokedNotice(customMsg || "SESSION_REVOKED");
    setAuthModalTab("login");
    setIsAuthModalOpen(true);

    try {
      clearLegacySharedCaches();
      localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
      localStorage.removeItem("vocaship_token");
      localStorage.removeItem("access_token");
      localStorage.removeItem("token");
      localStorage.removeItem(AUTH_USER_STORAGE_KEY);
      localStorage.removeItem("vocaship_plan_tier");
      localStorage.removeItem("vocaship_profile");
      localStorage.removeItem(GUEST_MODE_KEY);
      sessionStorage.removeItem(GUEST_MODE_KEY);
      window.dispatchEvent(new CustomEvent("vocaship_logged_out"));
    } catch {
      // ignore storage errors
    }
  }, []);

  const tier: UserTier = !user ? "guest" : user.isPro || user.planTier === "pro" ? "pro" : "free";

  const openProUpgradeModal = (reason?: string) => {
    setProUpgradeReason(
      reason ||
        "Bu özellik veya ek kota için VocaShip PRO üyeliğine geçin."
    );
    setIsProUpgradeModalOpen(true);
  };

  const closeProUpgradeModal = () => {
    setIsProUpgradeModalOpen(false);
    setProUpgradeReason(null);
  };

  const handleQuotaErrorResponse = (httpStatus: number, body: any): boolean => {
    if (httpStatus !== 403) return false;
    const detail = body?.detail;
    const errCode =
      (typeof detail === "object" && (detail?.error || detail?.detail)) ||
      (typeof body?.error === "string" && body.error) ||
      (typeof detail === "string" ? detail : "");
    if (
      errCode === "MONTHLY_CLUB_QUOTA_EXCEEDED" ||
      errCode === "QUOTA_EXCEEDED" ||
      errCode === "PRO_REQUIRED"
    ) {
      const msg =
        (typeof detail === "object" && detail?.message) ||
        (typeof body?.message === "string" && body.message) ||
        "Bu ayki ücretsiz kullanım hakkınızı doldurdunuz. Sınırsız erişim için PRO'ya geçin.";
      openProUpgradeModal(String(msg));
      return true;
    }
    return false;
  };

  const refreshQuotaProfile = async () => {
    const activeToken = getAuthToken();
    if (!activeToken) return;
    try {
      const res = await fetch(getAuthEndpoint("me"), {
        method: "GET",
        headers: { Authorization: `Bearer ${activeToken}` },
        cache: "no-store",
      });
      if (res.status === 401) {
        const errBody = await res.json().catch(() => null);
        const errCode = errBody?.error || errBody?.detail?.error;
        if (errCode === "SESSION_REVOKED") {
          handleSessionRevoked(errBody?.message || errBody?.detail?.message);
        }
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      setUser((prev) => {
        if (!prev) return prev;
        const nextPlan = normalizePlanTier(data.plan_tier ?? data.tier, Boolean(data.is_pro), data.role);
        const updated: AuthUser = {
          ...prev,
          isPro: nextPlan === "pro",
          planTier: nextPlan,
          tier: nextPlan,
          dailyAiStoriesUsed: Number(data.daily_ai_stories_used ?? prev.dailyAiStoriesUsed ?? 0),
          dailyCustomTextsUsed: Number(data.daily_custom_texts_used ?? prev.dailyCustomTextsUsed ?? 0),
          dailySpeakingSessionsUsed: Number(
            data.daily_speaking_sessions_used ?? prev.dailySpeakingSessionsUsed ?? 0
          ),
          monthlyClubsJoined: Number(data.monthly_clubs_joined ?? prev.monthlyClubsJoined ?? 0),
          monthlyClubsLimit:
            nextPlan === "pro"
              ? null
              : typeof data.monthly_clubs_limit === "number"
              ? data.monthly_clubs_limit
              : 1,
          subscriptionStatus: data.subscription_status ?? prev.subscriptionStatus ?? null,
        };
        try {
          localStorage.setItem(AUTH_USER_STORAGE_KEY, JSON.stringify(updated));
          localStorage.setItem("vocaship_plan_tier", nextPlan);
        } catch {}
        return updated;
      });
    } catch {}
  };

  const openAuthModal = (tab: "login" | "register" = "login") => {
    setGateReason(null);
    setAuthModalTab(tab);
    setIsWelcomeModalOpen(false);
    setIsAuthModalOpen(true);
  };

  const openRegistrationGate = (
    reason = "Harika gidiyorsun! Öğrendiğin kelimeleri kalıcı olarak kaydetmek için 10 saniyede ücretsiz hesabını aç."
  ) => {
    setGateReason(reason);
    setAuthModalTab("register");
    setIsWelcomeModalOpen(false);
    setIsAuthModalOpen(true);
  };

  const enterGuestMode = () => {
    setIsGuest(true);
    setHasEntered(true);
    setIsWelcomeModalOpen(false);
    setIsAuthModalOpen(false);
    setGateReason(null);
    try {
      clearLegacySharedCaches();
      localStorage.setItem(ENTERED_STORAGE_KEY, "true");
      localStorage.setItem(GUEST_MODE_KEY, "true");
      sessionStorage.setItem(GUEST_MODE_KEY, "true");
      sessionStorage.setItem(WELCOME_SKIPPED_KEY, "1");
      sessionStorage.removeItem(LOGGED_OUT_KEY);
    } catch {}
  };

  const openWelcomeModal = () => {
    try {
      clearLegacySharedCaches();
      sessionStorage.removeItem(LOGGED_OUT_KEY);
      sessionStorage.removeItem(WELCOME_SKIPPED_KEY);
    } catch {}
    setIsAuthModalOpen(false);
    setIsWelcomeModalOpen(true);
  };

  // Sayfa ilk açıldığında localStorage'dan oturum / giriş bayrağını oku
  useEffect(() => {
    let restored = false;
    try {
      const savedToken = getAuthToken();
      const savedUserRaw = localStorage.getItem(AUTH_USER_STORAGE_KEY);
      if (savedToken && savedUserRaw) {
        const parsedUser = JSON.parse(savedUserRaw) as AuthUser;
        if (parsedUser && parsedUser.id && parsedUser.username) {
          const resolvedPlan = normalizePlanTier(parsedUser.planTier, parsedUser.isPro, parsedUser.role);
          const normalizedUser: AuthUser = {
            ...parsedUser,
            planTier: resolvedPlan,
            tier: resolvedPlan,
            isPro: resolvedPlan === "pro",
            dailyAiStoriesUsed: Number(parsedUser.dailyAiStoriesUsed ?? 0),
            dailyCustomTextsUsed: Number(parsedUser.dailyCustomTextsUsed ?? 0),
            dailySpeakingSessionsUsed: Number(parsedUser.dailySpeakingSessionsUsed ?? 0),
            monthlyClubsJoined: Number(parsedUser.monthlyClubsJoined ?? 0),
            monthlyClubsLimit: resolvedPlan === "pro" ? null : (parsedUser.monthlyClubsLimit ?? 1),
          };
          setToken(savedToken);
          setUser(normalizedUser);
          setIsGuest(false);
          setHasEntered(true);
          localStorage.setItem(ENTERED_STORAGE_KEY, "true");
          restored = true;
          void refreshQuotaProfile();
        }
      }

      if (!restored) {
        // Oturum açılmamış ilk yüklemelerde eski oturumdan kalma zayıf kelime/hata önbelleklerini temizle
        clearLegacySharedCaches();
        const enteredBefore = localStorage.getItem(ENTERED_STORAGE_KEY) === "true";
        const wasGuest =
          localStorage.getItem(GUEST_MODE_KEY) === "true" ||
          sessionStorage.getItem(GUEST_MODE_KEY) === "true";
        if (enteredBefore) {
          setHasEntered(true);
          setIsGuest(true);
          setIsWelcomeModalOpen(false);
        } else if (wasGuest) {
          setHasEntered(true);
          setIsGuest(true);
          setIsWelcomeModalOpen(false);
          localStorage.setItem(ENTERED_STORAGE_KEY, "true");
        } else {
          setHasEntered(false);
          setIsWelcomeModalOpen(true);
        }
      }
    } catch (err) {
      console.warn("[AuthContext] Oturum geri yüklenemedi:", err);
      setHasEntered(false);
      setIsWelcomeModalOpen(true);
    } finally {
      setIsLoading(false);
      setIsAuthReady(true);
    }

    const handleProActivated = () => {
      setUser((prev) => {
        if (!prev) return prev;
        const upgraded: AuthUser = {
          ...prev,
          isPro: true,
          isEducator: true,
          planTier: "pro",
          tier: "pro",
          monthlyClubsLimit: null,
          subscriptionStatus: "active",
          trialDaysLeft: null,
        };
        try {
          localStorage.setItem(AUTH_USER_STORAGE_KEY, JSON.stringify(upgraded));
          localStorage.setItem("vocaship_plan_tier", "pro");
        } catch {}
        return upgraded;
      });
    };

    window.addEventListener("vocaship_pro_activated", handleProActivated);

    const onSessionRevokedEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ message?: string }> | undefined)?.detail;
      handleSessionRevoked(detail?.message);
    };
    window.addEventListener("vocaship_session_revoked", onSessionRevokedEvent);

    // Merkezi fetch yanıt dinleyicisi: Backend'den 401 + SESSION_REVOKED dönen tüm istekleri yakala
    const originalFetch = window.fetch.bind(window);
    const apiBaseClean = (API_BASE || "").replace(/\/+$/, "");
    const wrappedFetch: typeof window.fetch = async (input, init) => {
      const response = await originalFetch(input, init);
      if (response.status === 401) {
        try {
          const reqUrl =
            typeof input === "string"
              ? input
              : input instanceof URL
              ? input.toString()
              : input instanceof Request
              ? input.url
              : "";
          const isBackendApi =
            (apiBaseClean && reqUrl.startsWith(apiBaseClean)) ||
            reqUrl.includes("/api/v1/");
          if (isBackendApi) {
            const body = await response.clone().json().catch(() => null);
            const errCode = body?.error || body?.detail?.error;
            if (errCode === "SESSION_REVOKED") {
              handleSessionRevoked(body?.message || body?.detail?.message);
            }
          }
        } catch {
          // ignore non-JSON 401
        }
      }
      return response;
    };
    window.fetch = wrappedFetch;

    return () => {
      window.removeEventListener("vocaship_pro_activated", handleProActivated);
      window.removeEventListener("vocaship_session_revoked", onSessionRevokedEvent);
      if (window.fetch === wrappedFetch) {
        window.fetch = originalFetch;
      }
    };
  }, [handleSessionRevoked]);

  const persistSession = (authUser: AuthUser, authToken: string) => {
    setUser(authUser);
    setToken(authToken);
    setIsGuest(false);
    setHasEntered(true);
    setGateReason(null);
    setSessionRevokedNotice(null);
    setIsWelcomeModalOpen(false);
    try {
      clearLegacySharedCaches();
      // Eski kullanıcıdan kalan oturum ve profil önbelleğini tamamen temizleyip yenisiyle değiştir
      localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
      localStorage.removeItem("vocaship_token");
      localStorage.removeItem("access_token");
      localStorage.removeItem("token");
      localStorage.removeItem(AUTH_USER_STORAGE_KEY);
      localStorage.removeItem("vocaship_plan_tier");
      localStorage.removeItem("vocaship_profile");
      localStorage.removeItem("vocaship_custom_avatar");
      sessionStorage.removeItem(LOGGED_OUT_KEY);
      sessionStorage.removeItem(GUEST_MODE_KEY);
      localStorage.removeItem(GUEST_MODE_KEY);
      localStorage.setItem(ENTERED_STORAGE_KEY, "true");
      localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, authToken);
      localStorage.setItem("vocaship_token", authToken);
      localStorage.setItem("access_token", authToken);
      localStorage.setItem(AUTH_USER_STORAGE_KEY, JSON.stringify(authUser));
      localStorage.setItem("vocaship_plan_tier", authUser.planTier);
    } catch (err) {
      console.warn("[AuthContext] localStorage kayıt hatası:", err);
    }
  };

  const mapAuthResponseToUser = (
    data: any,
    fallbackUsername = "",
    fallbackEmail?: string
  ): AuthUser => {
    const planTierVal = normalizePlanTier(
      data.plan_tier ?? data.tier,
      Boolean(data.is_pro ?? data.isPro),
      data.role
    );
    const safeEmail = data.email || data.user?.email || fallbackEmail || undefined;
    const safeUsername = sanitizeUsername(data.username || fallbackUsername, safeEmail);
    const rawFullName = String(data.full_name || data.fullName || "").trim();
    const safeFullName =
      rawFullName && !rawFullName.includes("@") ? rawFullName : safeUsername;

    return {
      id: String(data.user_id || data.id || ""),
      username: safeUsername,
      fullName: safeFullName,
      email: safeEmail,
      role: String(data.role || "user"),
      isPro: planTierVal === "pro" || Boolean(data.is_pro ?? data.isPro ?? false),
      isEducator: Boolean(data.is_educator ?? data.isEducator ?? false),
      planTier: planTierVal,
      tier: planTierVal,
      dailyAiStoriesUsed: Number(
        data.daily_ai_stories_used ?? data.user?.daily_ai_stories_used ?? 0
      ),
      dailyCustomTextsUsed: Number(
        data.daily_custom_texts_used ?? data.user?.daily_custom_texts_used ?? 0
      ),
      dailySpeakingSessionsUsed: Number(
        data.daily_speaking_sessions_used ?? data.user?.daily_speaking_sessions_used ?? 0
      ),
      monthlyClubsJoined: Number(
        data.monthly_clubs_joined ?? data.user?.monthly_clubs_joined ?? 0
      ),
      monthlyClubsLimit:
        planTierVal === "pro"
          ? null
          : typeof (data.monthly_clubs_limit ?? data.user?.monthly_clubs_limit) === "number"
          ? data.monthly_clubs_limit ?? data.user?.monthly_clubs_limit
          : 1,
      emailVerified: Boolean(data.email_verified ?? data.user?.email_verified ?? true),
      subscriptionStatus:
        data.subscription_status ?? data.user?.subscription_status ?? null,
      trialEndsAt: data.trial_ends_at ?? data.user?.trial_ends_at ?? null,
      trialDaysLeft:
        typeof (data.trial_days_left ?? data.user?.trial_days_left) === "number"
          ? data.trial_days_left ?? data.user?.trial_days_left
          : null,
    };
  };

  const login = async (
    usernameOrEmail: string,
    password: string
  ): Promise<AuthUser> => {
    const cleanInput = usernameOrEmail.trim();
    const normalizedLower = cleanInput.toLowerCase();
    const res = await fetch(getAuthEndpoint("login"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: normalizedLower,
        email: cleanInput.includes("@") ? normalizedLower : undefined,
        username: normalizedLower,
        password,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        typeof data?.detail === "string"
          ? data.detail
          : "Giriş yapılamadı. Lütfen bilgilerinizi kontrol edin."
      );
    }

    const mappedUser = mapAuthResponseToUser(data, cleanInput);
    const jwtToken = String(data.token || "");

    persistSession(mappedUser, jwtToken);
    return mappedUser;
  };

  const register = async (
    fullName: string,
    username: string,
    password: string,
    email: string,
    refCode?: string
  ): Promise<RegisterResult> => {
    const cleanEmail = email.trim().toLowerCase();
    let effectiveRefCode: string | undefined;
    const rawCandidate = (refCode || "").trim();
    if (rawCandidate) {
      const refMatch = rawCandidate.match(/[?&]ref=([A-Za-z0-9_-]+)/i);
      effectiveRefCode = (refMatch ? refMatch[1] : rawCandidate).trim().toUpperCase();
    } else {
      try {
        const rawRef = (localStorage.getItem("vocaship_ref_code") || "").trim().toUpperCase();
        if (rawRef) effectiveRefCode = rawRef;
      } catch {}
    }

    const res = await fetch(getAuthEndpoint("register"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        full_name: fullName.trim(),
        username: username.trim(),
        email: cleanEmail,
        password,
        ...(effectiveRefCode ? { ref_code: effectiveRefCode } : {}),
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        data?.detail || "Kayıt işlemi sırasında bir hata oluştu. Lütfen tekrar deneyin."
      );
    }

    // Başarılı kayıt sonrası saklanan referans kodunu temizle
    try {
      localStorage.removeItem("vocaship_ref_code");
    } catch {}

    if (data.requires_email_verification || !data.token) {
      return {
        requiresEmailVerification: true,
        email: String(data.email || cleanEmail),
        devVerificationCode: data.dev_verification_code || null,
        verificationSent: Boolean(data.verification_sent),
        message:
          data.message ||
          "Doğrulama kodu e-posta adresinize gönderildi.",
      };
    }

    const mappedUser = mapAuthResponseToUser(data, username.trim(), cleanEmail);
    const jwtToken = String(data.token || "");
    persistSession(mappedUser, jwtToken);

    return {
      requiresEmailVerification: false,
      email: cleanEmail,
      user: mappedUser,
    };
  };

  const verifyEmail = async (email: string, code: string): Promise<AuthUser> => {
    const cleanEmail = email.trim().toLowerCase();
    const res = await fetch(getAuthEndpoint("verify-email"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: cleanEmail,
        code: code.trim(),
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        data?.detail || "Doğrulama kodu geçersiz. Lütfen tekrar deneyin."
      );
    }

    const mappedUser = mapAuthResponseToUser(data, cleanEmail.split("@")[0], cleanEmail);
    const jwtToken = String(data.token || "");
    persistSession(mappedUser, jwtToken);
    return mappedUser;
  };

  const forgotPassword = async (
    email: string
  ): Promise<{ ok: boolean; message: string; devCode?: string | null }> => {
    const cleanEmail = email.trim().toLowerCase();
    const res = await fetch(getAuthEndpoint("forgot-password"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: cleanEmail }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        data?.detail || "Şifre sıfırlama kodu gönderilemedi. Lütfen tekrar deneyin."
      );
    }
    return {
      ok: Boolean(data.ok ?? true),
      message:
        data.message ||
        "Eğer bu e-posta sistemde kayıtlıysa şifre sıfırlama kodu gönderildi.",
      devCode: data.dev_code || null,
    };
  };

  const resetPassword = async (
    email: string,
    code: string,
    newPassword: string
  ): Promise<{ ok: boolean; message: string }> => {
    const cleanEmail = email.trim().toLowerCase();
    const res = await fetch(getAuthEndpoint("reset-password"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: cleanEmail,
        code: code.trim(),
        new_password: newPassword,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        data?.detail || "Şifre sıfırlanamadı. Kodu kontrol edip tekrar deneyin."
      );
    }
    return {
      ok: Boolean(data.ok ?? true),
      message:
        data.message ||
        "Şifreniz başarıyla güncellendi. Yeni şifrenizle giriş yapabilirsiniz.",
    };
  };

  const upgradeToPro = async (): Promise<AuthUser> => {
    const baseUser: AuthUser = user
      ? { ...user, isPro: true, isEducator: true, planTier: "pro", tier: "pro", monthlyClubsLimit: null }
      : {
          id: `pro-${Date.now()}`,
          username: "pro_egitmen",
          fullName: "PRO Eğitmen",
          role: "user",
          isPro: true,
          isEducator: true,
          planTier: "pro",
          tier: "pro",
          monthlyClubsLimit: null,
        };

    try {
      const res = await fetch(getAuthEndpoint("upgrade-pro"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: baseUser.id,
          username: baseUser.username,
          full_name: baseUser.fullName,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const upgradedUser: AuthUser = {
          id: String(data.user_id || baseUser.id),
          username: String(data.username || baseUser.username),
          fullName: String(data.full_name || baseUser.fullName),
          email: data.email || baseUser.email,
          role: String(data.role || baseUser.role),
          isPro: true,
          isEducator: true,
          planTier: "pro",
          tier: "pro",
          monthlyClubsLimit: null,
          subscriptionStatus: "active",
        };
        const newToken = String(data.token || token || "pro-test-token");
        persistSession(upgradedUser, newToken);
        return upgradedUser;
      }
    } catch {
      // Fallback to immediate local state upgrade
    }

    persistSession(baseUser, token || "pro-test-token");
    return baseUser;
  };

  const logout = () => {
    const activeToken = token || getAuthToken();
    if (activeToken) {
      try {
        void fetch(getAuthEndpoint("logout"), {
          method: "POST",
          headers: { Authorization: `Bearer ${activeToken}` },
          keepalive: true,
        }).catch(() => {});
      } catch {
        // ignore network error on logout
      }
    }
    setUser(null);
    setToken(null);
    setIsGuest(false);
    setHasEntered(false);
    setGateReason(null);
    setSessionRevokedNotice(null);
    setIsAuthModalOpen(false);
    try {
      clearLegacySharedCaches();
      localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
      localStorage.removeItem("vocaship_token");
      localStorage.removeItem("access_token");
      localStorage.removeItem("token");
      localStorage.removeItem(AUTH_USER_STORAGE_KEY);
      localStorage.removeItem("vocaship_plan_tier");
      localStorage.removeItem("vocaship_profile");
      localStorage.removeItem(ENTERED_STORAGE_KEY);
      localStorage.removeItem(GUEST_MODE_KEY);
      sessionStorage.removeItem(GUEST_MODE_KEY);
      sessionStorage.removeItem(LOGGED_OUT_KEY);
      sessionStorage.removeItem(WELCOME_SKIPPED_KEY);
      window.dispatchEvent(new CustomEvent("vocaship_logged_out"));
    } catch {
      // ignore storage errors
    }
    setIsWelcomeModalOpen(true);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        tier,
        isLoading,
        isAuthReady,
        hasEntered,
        isGuest,
        gateReason,
        setGateReason,
        sessionRevokedNotice,
        clearSessionRevokedNotice,
        enterGuestMode,
        openRegistrationGate,
        isProUpgradeModalOpen,
        proUpgradeReason,
        openProUpgradeModal,
        closeProUpgradeModal,
        refreshQuotaProfile,
        handleQuotaErrorResponse,
        isAuthModalOpen,
        setIsAuthModalOpen,
        authModalTab,
        setAuthModalTab,
        openAuthModal,
        isWelcomeModalOpen,
        setIsWelcomeModalOpen,
        openWelcomeModal,
        login,
        register,
        verifyEmail,
        forgotPassword,
        resetPassword,
        upgradeToPro,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}
