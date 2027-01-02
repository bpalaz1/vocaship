"use client";

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
} from "react";
import { useAuth } from "./AuthContext";
import { API_BASE } from "../config";
import { sanitizeUsername, normalizeAvatarUrl } from "../utils/avatarHelper";
import {
  COUNTRY_CHANGE_EVENT,
  PROFILE_CHANGE_EVENT,
  PROFILE_COUNTRY_STORAGE_KEY,
  dispatchCountryChangeEvent,
  getCountryCurrencyInfo,
  getStoredProfileCountryCode,
} from "../utils/countries";

export interface UserProfile {
  id?: string;
  user_id?: string;
  full_name: string;
  username: string;
  email: string;
  avatar_url: string;
  is_pro: boolean;
  plan_tier?: "free" | "pro";
  planTier?: "free" | "pro";
  subscription_status?: string | null;
  trial_ends_at?: string | null;
  trial_days_left?: number | null;
  study_level?: string;
  target_level?: string;
  targetLevel?: string;
  cefrLevel?: string;
  level?: string;
  daily_goal?: number;
  tts_voice?: string;
  tts_speed?: string;
  theme?: "dark" | "ocean" | "light";
  leaderboard_opt_in?: boolean;
  country_code?: string;
  timezone?: string;
  currency?: string;
}

export interface ProfileContextType {
  userProfile: UserProfile;
  updateUsername: (newUsername: string) => Promise<void>;
  updateAvatar: (newAvatarUrl: string) => Promise<void>;
  updateProfile: (updates: Partial<UserProfile>) => Promise<void>;
  setLeaderboardOptIn: (optIn: boolean) => Promise<void>;
  refreshProfile: () => Promise<void>;
  isSettingsModalOpen: boolean;
  setIsSettingsModalOpen: (open: boolean) => void;
  settingsInitialTab?: "profile" | "learning" | "audio_theme" | "payout" | "about";
  setSettingsInitialTab: (tab: "profile" | "learning" | "audio_theme" | "payout" | "about") => void;
}

const STORAGE_KEY = "vocaship_profile";

function getUserProfileStorageKey(userId?: string | null): string {
  return userId ? `${STORAGE_KEY}_${userId}` : STORAGE_KEY;
}

function getAuthUserIdFromStorage(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const rawUser = localStorage.getItem("vorego_auth_user");
    if (!rawUser) return null;
    const parsed = JSON.parse(rawUser);
    return parsed?.id ? String(parsed.id) : null;
  } catch {
    return null;
  }
}

const _SYNCED_LOCAL_AVATARS = new Set<string>();

const DEFAULT_PROFILE: UserProfile = {
  full_name: "",
  username: "",
  email: "",
  avatar_url: "",
  is_pro: false,
  plan_tier: "free",
  planTier: "free",
  study_level: "B1",
  daily_goal: 20,
  tts_voice: "en-US-JennyNeural",
  tts_speed: "1.0x",
  theme: "dark",
  leaderboard_opt_in: false,
};

const ProfileContext = createContext<ProfileContextType | undefined>(undefined);

export function ProfileProvider({ children }: { children: React.ReactNode }) {
  const { user, token } = useAuth();
  const [userProfile, setUserProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState<boolean>(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<
    "profile" | "learning" | "audio_theme" | "payout" | "about"
  >("profile");

  // 1. Sayfa yüklendiğinde yalnızca gerçek oturum varsa localStorage'dan profili geri yükle
  useEffect(() => {
    const loadFromStorage = () => {
      try {
        localStorage.removeItem("vocaship_equipped_title");
        const hasAuthSession = Boolean(
          localStorage.getItem("vorego_auth_token") &&
            localStorage.getItem("vorego_auth_user")
        );
        if (!hasAuthSession) {
          localStorage.removeItem(STORAGE_KEY);
          setUserProfile(DEFAULT_PROFILE);
          return;
        }

        const authUserId = getAuthUserIdFromStorage();
        const scopedKey = getUserProfileStorageKey(authUserId);
        const stored = localStorage.getItem(scopedKey) || localStorage.getItem(STORAGE_KEY);
        const storedTargetLevel = localStorage.getItem("vocaship_target_level");
        const legacyCustomAvatar = localStorage.getItem("vocaship_custom_avatar") || "";
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed && typeof parsed === "object") {
            const { equipped_title: _removed, ...cleanProfile } = parsed;
            if (
              String(cleanProfile.username || "").toLowerCase() === "ogrenci" &&
              String(cleanProfile.email || "").toLowerCase() === "ogrenci@vocaship.com"
            ) {
              localStorage.removeItem(STORAGE_KEY);
              if (authUserId) localStorage.removeItem(scopedKey);
              setUserProfile(DEFAULT_PROFILE);
              return;
            }
            if (!cleanProfile.avatar_url && legacyCustomAvatar) {
              cleanProfile.avatar_url = legacyCustomAvatar;
            }
            if (storedTargetLevel) {
              cleanProfile.targetLevel = storedTargetLevel;
              cleanProfile.target_level = storedTargetLevel;
              cleanProfile.study_level = storedTargetLevel;
            }
            const storedCountry = cleanProfile.country_code || getStoredProfileCountryCode();
            if (storedCountry) {
              const cInfo = getCountryCurrencyInfo(storedCountry);
              cleanProfile.country_code = cInfo.code;
              cleanProfile.timezone = cleanProfile.timezone || cInfo.timezone;
              cleanProfile.currency = cleanProfile.currency || cInfo.displayCurrency;
            }
            if (_removed !== undefined) {
              localStorage.setItem(STORAGE_KEY, JSON.stringify(cleanProfile));
              if (authUserId) localStorage.setItem(scopedKey, JSON.stringify(cleanProfile));
            }
            setUserProfile((prev) => ({
              ...prev,
              ...cleanProfile,
            }));
          }
        } else if (legacyCustomAvatar || storedTargetLevel) {
          setUserProfile((prev) => ({
            ...prev,
            ...(legacyCustomAvatar ? { avatar_url: legacyCustomAvatar } : {}),
            ...(storedTargetLevel
              ? {
                  targetLevel: storedTargetLevel,
                  target_level: storedTargetLevel,
                  study_level: storedTargetLevel,
                }
              : {}),
          }));
        }
      } catch (err) {
        console.warn("[ProfileContext] localStorage profil okuma hatası:", err);
      }
    };

    loadFromStorage();

    const handleProfileCustomEvent = (e: Event) => {
      const ce = e as CustomEvent<Partial<UserProfile>>;
      if (ce.detail && typeof ce.detail === "object") {
        setUserProfile((prev) => ({ ...prev, ...ce.detail }));
      } else {
        loadFromStorage();
      }
    };

    const handleStorageEvent = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        loadFromStorage();
      }
    };

    const handleLoggedOut = () => {
      setUserProfile(DEFAULT_PROFILE);
    };

    const handleCountryEvent = (e: Event) => {
      const ce = e as CustomEvent<{
        country_code?: string;
        timezone?: string;
        displayCurrency?: string;
      }>;
      if (ce.detail?.country_code) {
        const info = getCountryCurrencyInfo(ce.detail.country_code);
        setUserProfile((prev) => ({
          ...prev,
          country_code: info.code,
          timezone: ce.detail.timezone || info.timezone,
          currency: ce.detail.displayCurrency || info.displayCurrency,
        }));
      }
    };

    window.addEventListener("vocaship_profile_updated", handleProfileCustomEvent);
    window.addEventListener("vocaship-profile-updated", handleProfileCustomEvent);
    window.addEventListener(PROFILE_CHANGE_EVENT, handleProfileCustomEvent);
    window.addEventListener(COUNTRY_CHANGE_EVENT, handleCountryEvent);
    window.addEventListener("storage", handleStorageEvent);
    window.addEventListener("vocaship_logged_out", handleLoggedOut);
    return () => {
      window.removeEventListener("vocaship_profile_updated", handleProfileCustomEvent);
      window.removeEventListener("vocaship-profile-updated", handleProfileCustomEvent);
      window.removeEventListener(PROFILE_CHANGE_EVENT, handleProfileCustomEvent);
      window.removeEventListener(COUNTRY_CHANGE_EVENT, handleCountryEvent);
      window.removeEventListener("storage", handleStorageEvent);
      window.removeEventListener("vocaship_logged_out", handleLoggedOut);
    };
  }, []);

  // 2. AuthContext'teki kullanıcı değiştiğinde profili güncelle; oturum yoksa sıfırla
  useEffect(() => {
    if (!user) {
      setUserProfile(DEFAULT_PROFILE);
      return;
    }

    const tier: "free" | "pro" = user.isPro || user.planTier === "pro" ? "pro" : "free";
    let storedForUser: Partial<UserProfile> = {};
    try {
      const scopedKey = getUserProfileStorageKey(user.id);
      const rawScoped = localStorage.getItem(scopedKey);
      if (rawScoped) {
        const parsed = JSON.parse(rawScoped) || {};
        if (!parsed.id || String(parsed.id) === String(user.id)) {
          storedForUser = parsed;
        }
      }
    } catch {}

    setUserProfile((prev) => {
      const isSameUser = Boolean(prev.id && user.id && String(prev.id) === String(user.id));
      const base = isSameUser ? prev : DEFAULT_PROFILE;
      const updated: UserProfile = {
        ...base,
        ...storedForUser,
        id: user.id,
        user_id: user.id,
        full_name: user.fullName || storedForUser.full_name || "",
        username: user.username || storedForUser.username || "",
        email: user.email || storedForUser.email || "",
        avatar_url: storedForUser.avatar_url || (isSameUser ? prev.avatar_url : "") || "",
        is_pro: Boolean(user.isPro),
        plan_tier: tier,
        planTier: tier,
        subscription_status:
          user.subscriptionStatus !== undefined
            ? user.subscriptionStatus
            : isSameUser
            ? prev.subscription_status
            : "free",
        trial_ends_at:
          user.trialEndsAt !== undefined
            ? user.trialEndsAt
            : isSameUser
            ? prev.trial_ends_at
            : null,
        trial_days_left:
          user.trialDaysLeft !== undefined
            ? user.trialDaysLeft
            : isSameUser
            ? prev.trial_days_left
            : null,
        leaderboard_opt_in:
          typeof storedForUser.leaderboard_opt_in === "boolean"
            ? storedForUser.leaderboard_opt_in
            : false,
      };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
        if (user.id) {
          localStorage.setItem(getUserProfileStorageKey(user.id), JSON.stringify(updated));
        }
      } catch {}
      return updated;
    });
  }, [user]);

  // 3. Sunucudan güncel profil verisini çek (varsa)
  const refreshProfile = useCallback(async () => {
    const activeToken = token || (typeof window !== "undefined" ? localStorage.getItem("vorego_auth_token") : null);
    if (!activeToken) return;

    try {
      const res = await fetch(`${API_BASE}/api/v1/auth/profile`, {
        headers: {
          Authorization: `Bearer ${activeToken}`,
        },
      });
      if (res.ok) {
        const data = await res.json();
        if (data && data.username) {
          const isProServer = Boolean(data.is_pro);
          const tier: "free" | "pro" = isProServer ? "pro" : "free";
          let localStored: Partial<UserProfile> = {};
          try {
            const targetId = String(data.id || user?.id || "");
            if (targetId) {
              const rawLocal = localStorage.getItem(getUserProfileStorageKey(targetId));
              if (rawLocal) {
                const parsed = JSON.parse(rawLocal) || {};
                if (!parsed.id || String(parsed.id) === targetId) {
                  localStored = parsed;
                }
              }
            }
          } catch {}

          const incomingEmail = String(data.email || "");
          const preservedEmail =
            localStored.email && (!incomingEmail || incomingEmail.endsWith("@vocaship.local"))
              ? localStored.email
              : incomingEmail || localStored.email || "";

          setUserProfile((prev) => {
            const isSameUser = Boolean(prev.id && data.id && String(prev.id) === String(data.id));
            const base = isSameUser ? prev : DEFAULT_PROFILE;
            const synced: UserProfile = {
              ...base,
              ...localStored,
              id: data.id || base.id,
              user_id: data.id || base.user_id,
              full_name: data.full_name || localStored.full_name || base.full_name || "",
              username: sanitizeUsername(
                data.username || localStored.username || base.username,
                preservedEmail
              ),
              email: preservedEmail,
              avatar_url: normalizeAvatarUrl(data.avatar_url || localStored.avatar_url || base.avatar_url) || "",
              is_pro: isProServer,
              plan_tier: tier,
              planTier: tier,
              subscription_status: data.subscription_status ?? "free",
              trial_ends_at: data.trial_ends_at ?? null,
              trial_days_left:
                typeof data.trial_days_left === "number" ? data.trial_days_left : null,
              leaderboard_opt_in:
                typeof data.leaderboard_opt_in === "boolean"
                  ? data.leaderboard_opt_in
                  : typeof localStored.leaderboard_opt_in === "boolean"
                  ? localStored.leaderboard_opt_in
                  : false,
              ...(() => {
                const cc =
                  localStored.country_code ||
                  data.country_code ||
                  base.country_code ||
                  getStoredProfileCountryCode();
                if (!cc) return {};
                const info = getCountryCurrencyInfo(cc);
                return {
                  country_code: info.code,
                  timezone: localStored.timezone || data.timezone || info.timezone,
                  currency: localStored.currency || data.currency || info.displayCurrency,
                };
              })(),
            };
            try {
              localStorage.setItem(STORAGE_KEY, JSON.stringify(synced));
              if (synced.id) {
                localStorage.setItem(getUserProfileStorageKey(synced.id), JSON.stringify(synced));
              }
            } catch {}

            // Avatar yalnızca localStorage'da varsa ve DB'de boşsa, tek seferlik backend'e senkronize et
            const syncUid = String(data.id || synced.id || "").trim();
            const localAv = String(localStored.avatar_url || "").trim();
            const serverAv = String(data.avatar_url || "").trim();
            if (syncUid && localAv && !serverAv && !_SYNCED_LOCAL_AVATARS.has(syncUid)) {
              _SYNCED_LOCAL_AVATARS.add(syncUid);
              void fetch(`${API_BASE}/api/v1/auth/profile`, {
                method: "PATCH",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({ avatar_url: localAv }),
              }).catch(() => {});
            }
            return synced;
          });
        }
      }
    } catch (err) {
      console.debug("[ProfileContext] Profil yenileme atlandı:", err);
    }
  }, [token]);

  useEffect(() => {
    if (token) {
      refreshProfile();
    }
  }, [token, refreshProfile]);

  // 4. Genel Profil Güncelleme (Local + CustomEvent + Backend sync)
  const updateProfile = async (updates: Partial<UserProfile>) => {
    const normalizedAvatarUpdate =
      updates.avatar_url !== undefined ? normalizeAvatarUrl(updates.avatar_url) || "" : undefined;
    const resolvedUpdates: Partial<UserProfile> = {
      ...updates,
      ...(normalizedAvatarUpdate !== undefined ? { avatar_url: normalizedAvatarUpdate } : {}),
    };
    let changedCountryInfo: ReturnType<typeof getCountryCurrencyInfo> | null = null;
    if (updates.country_code) {
      const info = getCountryCurrencyInfo(updates.country_code);
      resolvedUpdates.country_code = info.code;
      resolvedUpdates.timezone = updates.timezone || info.timezone;
      resolvedUpdates.currency = updates.currency || info.displayCurrency;
      if (info.code !== userProfile.country_code) {
        changedCountryInfo = info;
      }
    }

    const updated: UserProfile = {
      ...userProfile,
      ...resolvedUpdates,
    };
    setUserProfile(updated);
    try {
      const activeUserId = updated.id || user?.id || getAuthUserIdFromStorage();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      if (activeUserId) {
        localStorage.setItem(getUserProfileStorageKey(activeUserId), JSON.stringify(updated));
      }
      if (resolvedUpdates.country_code) {
        localStorage.setItem(PROFILE_COUNTRY_STORAGE_KEY, resolvedUpdates.country_code);
      }
      if (updates.avatar_url !== undefined) {
        if (updates.avatar_url) {
          localStorage.setItem("vocaship_custom_avatar", updates.avatar_url);
        } else {
          localStorage.removeItem("vocaship_custom_avatar");
        }
      }
      if (updates.study_level !== undefined || updates.target_level !== undefined) {
        const nextLvl = updates.target_level || updates.study_level || "B1";
        localStorage.setItem("vocaship_target_level", nextLvl);
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("vocaship_profile_updated", { detail: updated })
        );
        window.dispatchEvent(new Event("vocaship-profile-updated"));
        window.dispatchEvent(
          new CustomEvent(PROFILE_CHANGE_EVENT, { detail: updated })
        );
        if (changedCountryInfo) {
          dispatchCountryChangeEvent(changedCountryInfo);
        }
      }
    } catch (err) {
      console.warn("[ProfileContext] localStorage kayıt hatası:", err);
    }

    const activeToken = token || (typeof window !== "undefined" ? localStorage.getItem("vorego_auth_token") : null);
    const activeUid = updated.id || user?.id || getAuthUserIdFromStorage();
    if (activeToken) {
      try {
        const payload: Record<string, any> = {};
        if (resolvedUpdates.full_name !== undefined) payload.full_name = resolvedUpdates.full_name;
        if (resolvedUpdates.username !== undefined) payload.username = resolvedUpdates.username;
        if (resolvedUpdates.email !== undefined) payload.email = resolvedUpdates.email;
        if (resolvedUpdates.avatar_url !== undefined) payload.avatar_url = resolvedUpdates.avatar_url;
        if (resolvedUpdates.country_code !== undefined) payload.country_code = resolvedUpdates.country_code;
        if (resolvedUpdates.timezone !== undefined) payload.timezone = resolvedUpdates.timezone;
        if (resolvedUpdates.currency !== undefined) payload.currency = resolvedUpdates.currency;
        if (resolvedUpdates.leaderboard_opt_in !== undefined) {
          payload.leaderboard_opt_in = Boolean(resolvedUpdates.leaderboard_opt_in);
        }

        if (Object.keys(payload).length > 0) {
          const patchRes = await fetch(`${API_BASE}/api/v1/auth/profile`, {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${activeToken}`,
            },
            body: JSON.stringify(payload),
          });
          if (!patchRes.ok) {
            const errTxt = await patchRes.text().catch(() => "");
            console.warn(
              `[ProfileContext] PATCH /api/v1/auth/profile başarısız (${patchRes.status}):`,
              errTxt
            );
          }
        }
      } catch (err) {
        console.warn("[ProfileContext] Backend profil güncelleme uyarısı:", err);
      }
    }

    if (updates.leaderboard_opt_in !== undefined && activeUid) {
      try {
        await fetch(`${API_BASE}/api/v1/gamification/leaderboard/opt-in`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
          },
          body: JSON.stringify({
            user_id: activeUid,
            leaderboard_opt_in: Boolean(updates.leaderboard_opt_in),
          }),
        });
      } catch (err) {
        console.warn("[ProfileContext] Liderlik opt-in senkronizasyon uyarısı:", err);
      }
    }
  };

  // 4b. Liderlik Tablosu Gizlilik (Opt-In) Anahtarı
  const setLeaderboardOptIn = async (optIn: boolean) => {
    await updateProfile({ leaderboard_opt_in: Boolean(optIn) });
  };

  // 5. Yalnızca Username Güncelleme
  const updateUsername = async (newUsername: string) => {
    const clean = newUsername.trim().replace(/^@+/, "");
    if (!clean) return;
    await updateProfile({ username: clean });
  };

  // 6. Yalnızca Avatar Güncelleme
  const updateAvatar = async (newAvatarUrl: string) => {
    const clean = newAvatarUrl.trim();
    if (!clean) return;
    await updateProfile({ avatar_url: clean });
  };

  return (
    <ProfileContext.Provider
      value={{
        userProfile,
        updateUsername,
        updateAvatar,
        updateProfile,
        setLeaderboardOptIn,
        refreshProfile,
        isSettingsModalOpen,
        setIsSettingsModalOpen,
        settingsInitialTab,
        setSettingsInitialTab,
      }}
    >
      {children}
    </ProfileContext.Provider>
  );
}

export function useProfile() {
  const context = useContext(ProfileContext);
  if (!context) {
    throw new Error("useProfile must be used within a ProfileProvider");
  }
  return context;
}

