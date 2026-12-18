export type SettlementCurrency = "TRY" | "USD" | "EUR";
export type SupportedUiLang = "tr" | "en" | "de" | "es" | "fr" | "it" | "ru";

export interface CountryCurrencyInfo {
  code: string;
  flag: string;
  name: string;
  timezone: string;
  displayCurrency: string;
  settlementCurrency: SettlementCurrency;
  defaultLang: SupportedUiLang;
}

export const PROFILE_CHANGE_EVENT = "vocaship-profile-change";
export const COUNTRY_CHANGE_EVENT = "vocaship-country-change";
export const PROFILE_COUNTRY_STORAGE_KEY = "vocaship_profile_country";

export const PAYOUT_COUNTRIES: CountryCurrencyInfo[] = [
  { code: "TR", flag: "🇹🇷", name: "Türkiye", timezone: "Europe/Istanbul", displayCurrency: "TRY", settlementCurrency: "TRY", defaultLang: "tr" },
  { code: "US", flag: "🇺🇸", name: "United States", timezone: "America/New_York", displayCurrency: "USD", settlementCurrency: "USD", defaultLang: "en" },
  { code: "GB", flag: "🇬🇧", name: "United Kingdom", timezone: "Europe/London", displayCurrency: "GBP", settlementCurrency: "USD", defaultLang: "en" },
  { code: "DE", flag: "🇩🇪", name: "Germany (Deutschland)", timezone: "Europe/Berlin", displayCurrency: "EUR", settlementCurrency: "EUR", defaultLang: "de" },
  { code: "FR", flag: "🇫🇷", name: "France", timezone: "Europe/Paris", displayCurrency: "EUR", settlementCurrency: "EUR", defaultLang: "fr" },
  { code: "ES", flag: "🇪🇸", name: "Spain (España)", timezone: "Europe/Madrid", displayCurrency: "EUR", settlementCurrency: "EUR", defaultLang: "es" },
  { code: "IT", flag: "🇮🇹", name: "Italy (Italia)", timezone: "Europe/Rome", displayCurrency: "EUR", settlementCurrency: "EUR", defaultLang: "it" },
  { code: "NL", flag: "🇳🇱", name: "Netherlands", timezone: "Europe/Amsterdam", displayCurrency: "EUR", settlementCurrency: "EUR", defaultLang: "en" },
  { code: "BE", flag: "🇧🇪", name: "Belgium", timezone: "Europe/Brussels", displayCurrency: "EUR", settlementCurrency: "EUR", defaultLang: "fr" },
  { code: "AT", flag: "🇦🇹", name: "Austria", timezone: "Europe/Vienna", displayCurrency: "EUR", settlementCurrency: "EUR", defaultLang: "de" },
  { code: "IE", flag: "🇮🇪", name: "Ireland", timezone: "Europe/Dublin", displayCurrency: "EUR", settlementCurrency: "EUR", defaultLang: "en" },
  { code: "PT", flag: "🇵🇹", name: "Portugal", timezone: "Europe/Lisbon", displayCurrency: "EUR", settlementCurrency: "EUR", defaultLang: "en" },
  { code: "GR", flag: "🇬🇷", name: "Greece", timezone: "Europe/Athens", displayCurrency: "EUR", settlementCurrency: "EUR", defaultLang: "en" },
  { code: "FI", flag: "🇫🇮", name: "Finland", timezone: "Europe/Helsinki", displayCurrency: "EUR", settlementCurrency: "EUR", defaultLang: "en" },
  { code: "CH", flag: "🇨🇭", name: "Switzerland", timezone: "Europe/Zurich", displayCurrency: "CHF", settlementCurrency: "EUR", defaultLang: "de" },
  { code: "SE", flag: "🇸🇪", name: "Sweden", timezone: "Europe/Stockholm", displayCurrency: "SEK", settlementCurrency: "EUR", defaultLang: "en" },
  { code: "NO", flag: "🇳🇴", name: "Norway", timezone: "Europe/Oslo", displayCurrency: "NOK", settlementCurrency: "EUR", defaultLang: "en" },
  { code: "DK", flag: "🇩🇰", name: "Denmark", timezone: "Europe/Copenhagen", displayCurrency: "DKK", settlementCurrency: "EUR", defaultLang: "en" },
  { code: "PL", flag: "🇵🇱", name: "Poland", timezone: "Europe/Warsaw", displayCurrency: "PLN", settlementCurrency: "EUR", defaultLang: "en" },
  { code: "EG", flag: "🇪🇬", name: "Egypt (مصر)", timezone: "Africa/Cairo", displayCurrency: "EGP", settlementCurrency: "USD", defaultLang: "en" },
  { code: "SA", flag: "🇸🇦", name: "Saudi Arabia", timezone: "Asia/Riyadh", displayCurrency: "SAR", settlementCurrency: "USD", defaultLang: "en" },
  { code: "AE", flag: "🇦🇪", name: "United Arab Emirates", timezone: "Asia/Dubai", displayCurrency: "AED", settlementCurrency: "USD", defaultLang: "en" },
  { code: "QA", flag: "🇶🇦", name: "Qatar", timezone: "Asia/Qatar", displayCurrency: "QAR", settlementCurrency: "USD", defaultLang: "en" },
  { code: "MA", flag: "🇲🇦", name: "Morocco", timezone: "Africa/Casablanca", displayCurrency: "MAD", settlementCurrency: "USD", defaultLang: "fr" },
  { code: "IN", flag: "🇮🇳", name: "India", timezone: "Asia/Kolkata", displayCurrency: "INR", settlementCurrency: "USD", defaultLang: "en" },
  { code: "PK", flag: "🇵🇰", name: "Pakistan", timezone: "Asia/Karachi", displayCurrency: "PKR", settlementCurrency: "USD", defaultLang: "en" },
  { code: "ID", flag: "🇮🇩", name: "Indonesia", timezone: "Asia/Jakarta", displayCurrency: "IDR", settlementCurrency: "USD", defaultLang: "en" },
  { code: "NG", flag: "🇳🇬", name: "Nigeria", timezone: "Africa/Lagos", displayCurrency: "NGN", settlementCurrency: "USD", defaultLang: "en" },
  { code: "ZA", flag: "🇿🇦", name: "South Africa", timezone: "Africa/Johannesburg", displayCurrency: "ZAR", settlementCurrency: "USD", defaultLang: "en" },
  { code: "CA", flag: "🇨🇦", name: "Canada", timezone: "America/Toronto", displayCurrency: "CAD", settlementCurrency: "USD", defaultLang: "en" },
  { code: "AU", flag: "🇦🇺", name: "Australia", timezone: "Australia/Sydney", displayCurrency: "AUD", settlementCurrency: "USD", defaultLang: "en" },
  { code: "BR", flag: "🇧🇷", name: "Brazil", timezone: "America/Sao_Paulo", displayCurrency: "BRL", settlementCurrency: "USD", defaultLang: "en" },
  { code: "MX", flag: "🇲🇽", name: "Mexico", timezone: "America/Mexico_City", displayCurrency: "MXN", settlementCurrency: "USD", defaultLang: "es" },
  { code: "JP", flag: "🇯🇵", name: "Japan", timezone: "Asia/Tokyo", displayCurrency: "JPY", settlementCurrency: "USD", defaultLang: "en" },
  { code: "KR", flag: "🇰🇷", name: "South Korea", timezone: "Asia/Seoul", displayCurrency: "KRW", settlementCurrency: "USD", defaultLang: "en" },
  { code: "SG", flag: "🇸🇬", name: "Singapore", timezone: "Asia/Singapore", displayCurrency: "SGD", settlementCurrency: "USD", defaultLang: "en" },
  { code: "AZ", flag: "🇦🇿", name: "Azerbaijan", timezone: "Asia/Baku", displayCurrency: "AZN", settlementCurrency: "USD", defaultLang: "tr" },
  { code: "KZ", flag: "🇰🇿", name: "Kazakhstan", timezone: "Asia/Almaty", displayCurrency: "KZT", settlementCurrency: "USD", defaultLang: "ru" },
  { code: "UA", flag: "🇺🇦", name: "Ukraine", timezone: "Europe/Kyiv", displayCurrency: "UAH", settlementCurrency: "USD", defaultLang: "ru" },
  { code: "RU", flag: "🇷🇺", name: "Russia", timezone: "Europe/Moscow", displayCurrency: "RUB", settlementCurrency: "USD", defaultLang: "ru" },
];

const COUNTRY_BY_CODE = new Map<string, CountryCurrencyInfo>(
  PAYOUT_COUNTRIES.map((c) => [c.code, c])
);

const TIMEZONE_TO_COUNTRY: Record<string, string> = {
  "Europe/Istanbul": "TR",
  "Asia/Istanbul": "TR",
  "Europe/London": "GB",
  "Europe/Berlin": "DE",
  "Europe/Paris": "FR",
  "Europe/Madrid": "ES",
  "Europe/Rome": "IT",
  "Europe/Amsterdam": "NL",
  "Europe/Brussels": "BE",
  "Europe/Vienna": "AT",
  "Europe/Dublin": "IE",
  "Europe/Lisbon": "PT",
  "Europe/Athens": "GR",
  "Europe/Helsinki": "FI",
  "Europe/Zurich": "CH",
  "Europe/Stockholm": "SE",
  "Europe/Oslo": "NO",
  "Europe/Copenhagen": "DK",
  "Europe/Warsaw": "PL",
  "Africa/Cairo": "EG",
  "Asia/Riyadh": "SA",
  "Asia/Dubai": "AE",
  "Asia/Qatar": "QA",
  "Africa/Casablanca": "MA",
  "Asia/Kolkata": "IN",
  "Asia/Calcutta": "IN",
  "Asia/Karachi": "PK",
  "Asia/Jakarta": "ID",
  "Africa/Lagos": "NG",
  "Africa/Johannesburg": "ZA",
  "America/Toronto": "CA",
  "America/Vancouver": "CA",
  "Australia/Sydney": "AU",
  "Australia/Melbourne": "AU",
  "America/Sao_Paulo": "BR",
  "America/Mexico_City": "MX",
  "Asia/Tokyo": "JP",
  "Asia/Seoul": "KR",
  "Asia/Singapore": "SG",
  "Asia/Baku": "AZ",
  "Asia/Almaty": "KZ",
  "Europe/Kyiv": "UA",
  "Europe/Kiev": "UA",
  "Europe/Moscow": "RU",
};

const CURRENCY_SYMBOLS: Record<string, string> = {
  TRY: "₺",
  USD: "$",
  EUR: "€",
  GBP: "£",
  EGP: "E£",
  SAR: "SAR",
  AED: "AED",
  QAR: "QAR",
  MAD: "MAD",
  INR: "₹",
  PKR: "Rs",
  IDR: "Rp",
  NGN: "₦",
  ZAR: "R",
  CAD: "CA$",
  AUD: "A$",
  BRL: "R$",
  MXN: "MX$",
  JPY: "¥",
  KRW: "₩",
  SGD: "S$",
  CHF: "CHF",
  SEK: "kr",
  NOK: "kr",
  DKK: "kr",
  PLN: "zł",
  AZN: "₼",
  KZT: "₸",
  UAH: "₴",
  RUB: "₽",
};

export function getCountryCurrencySymbol(currency?: string | null): string {
  const cur = String(currency || "TRY").trim().toUpperCase();
  return CURRENCY_SYMBOLS[cur] || cur;
}

export function getBrowserTimezone(): string {
  try {
    if (typeof Intl !== "undefined") {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    }
  } catch {}
  return "UTC";
}

export function detectSuggestedCountryCode(activeLang?: string): string {
  try {
    const tz = getBrowserTimezone();
    if (TIMEZONE_TO_COUNTRY[tz]) {
      return TIMEZONE_TO_COUNTRY[tz];
    }
    if (tz.startsWith("America/")) {
      return "US";
    }
    const navLang = (typeof navigator !== "undefined" ? navigator.language : "") || "";
    const parts = navLang.split("-");
    if (parts.length > 1) {
      const region = parts[1].toUpperCase();
      if (COUNTRY_BY_CODE.has(region)) return region;
    }
  } catch {}

  const lang = String(activeLang || "").toLowerCase();
  if (lang === "tr") return "TR";
  if (lang === "de") return "DE";
  if (lang === "fr") return "FR";
  if (lang === "es") return "ES";
  if (lang === "it") return "IT";
  if (lang === "ru") return "RU";
  return "US";
}

export function normalizePayoutCountryCode(
  rawCode?: string | null,
  fallbackLang?: string
): string {
  const clean = String(rawCode || "").trim().toUpperCase();
  if (COUNTRY_BY_CODE.has(clean)) {
    return clean;
  }
  if (clean === "INTL" || clean === "GLOBAL") {
    const suggested = detectSuggestedCountryCode(fallbackLang);
    return suggested === "TR" ? "US" : suggested;
  }
  return detectSuggestedCountryCode(fallbackLang);
}

export function getCountryCurrencyInfo(
  rawCode?: string | null,
  fallbackLang?: string
): CountryCurrencyInfo {
  const code = normalizePayoutCountryCode(rawCode, fallbackLang);
  return COUNTRY_BY_CODE.get(code) || PAYOUT_COUNTRIES[1]; // Fallback US
}

export function getStoredProfileCountryCode(): string | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const direct = window.localStorage.getItem(PROFILE_COUNTRY_STORAGE_KEY);
    if (direct) {
      const up = direct.trim().toUpperCase();
      if (COUNTRY_BY_CODE.has(up)) return up;
    }
    const rawProfile = window.localStorage.getItem("vocaship_profile");
    if (rawProfile) {
      const parsed = JSON.parse(rawProfile);
      const cc = String(parsed?.country_code || "").trim().toUpperCase();
      if (COUNTRY_BY_CODE.has(cc)) return cc;
    }
  } catch {}
  return undefined;
}

/**
 * Profilde ülke seçiliyse o ülkenin saat dilimini döndürür;
 * seçili değilse tarayıcının saat dilimine (Intl.DateTimeFormat) düşer.
 */
export function getEffectiveTimezone(profileCountry?: string | null): string {
  const explicit = String(profileCountry || "").trim().toUpperCase();
  if (explicit && COUNTRY_BY_CODE.has(explicit)) {
    return COUNTRY_BY_CODE.get(explicit)!.timezone;
  }
  const stored = getStoredProfileCountryCode();
  if (stored && COUNTRY_BY_CODE.has(stored)) {
    return COUNTRY_BY_CODE.get(stored)!.timezone;
  }
  return getBrowserTimezone();
}

/**
 * Profilde seçili ülkenin gösterim para birimini döndürür;
 * seçili değilse tarayıcıdan algılanan ülkenin para birimini döndürür.
 */
export function getEffectiveDisplayCurrency(profileCountry?: string | null): string {
  const explicit = String(profileCountry || "").trim().toUpperCase();
  if (explicit && COUNTRY_BY_CODE.has(explicit)) {
    return COUNTRY_BY_CODE.get(explicit)!.displayCurrency;
  }
  const stored = getStoredProfileCountryCode();
  if (stored && COUNTRY_BY_CODE.has(stored)) {
    return COUNTRY_BY_CODE.get(stored)!.displayCurrency;
  }
  return getCountryCurrencyInfo(detectSuggestedCountryCode()).displayCurrency;
}

export function getEffectiveSettlementCurrency(
  profileCountry?: string | null
): SettlementCurrency {
  const explicit = String(profileCountry || "").trim().toUpperCase();
  if (explicit && COUNTRY_BY_CODE.has(explicit)) {
    return COUNTRY_BY_CODE.get(explicit)!.settlementCurrency;
  }
  const stored = getStoredProfileCountryCode();
  if (stored && COUNTRY_BY_CODE.has(stored)) {
    return COUNTRY_BY_CODE.get(stored)!.settlementCurrency;
  }
  return getCountryCurrencyInfo(detectSuggestedCountryCode()).settlementCurrency;
}

export function dispatchCountryChangeEvent(country: CountryCurrencyInfo) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PROFILE_COUNTRY_STORAGE_KEY, country.code);
  } catch {}
  window.dispatchEvent(
    new CustomEvent(COUNTRY_CHANGE_EVENT, {
      detail: {
        country_code: country.code,
        timezone: country.timezone,
        displayCurrency: country.displayCurrency,
        settlementCurrency: country.settlementCurrency,
        defaultLang: country.defaultLang,
      },
    })
  );
  window.dispatchEvent(new Event(PROFILE_CHANGE_EVENT));
}
