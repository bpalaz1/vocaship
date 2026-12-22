"use client";

import { useEffect } from "react";

export const REFERRAL_STORAGE_KEY = "vocaship_ref_code";

export function getStoredReferralCode(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(REFERRAL_STORAGE_KEY);
    const clean = (raw || "").trim().toUpperCase();
    return clean || null;
  } catch {
    return null;
  }
}

export function clearStoredReferralCode(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(REFERRAL_STORAGE_KEY);
  } catch {}
}

export default function ReferralCaptureProvider() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const params = new URLSearchParams(window.location.search);
      const ref = (params.get("ref") || params.get("ref_code") || "").trim().toUpperCase();
      if (ref && /^[A-Z0-9-]{4,24}$/.test(ref)) {
        localStorage.setItem(REFERRAL_STORAGE_KEY, ref);
      }
    } catch {}
  }, []);

  return null;
}
