export type SettlementCurrency = "TRY" | "USD" | "EUR";

export interface CountryCurrencyInfo {
  code: string;
  flag: string;
  name: string;
  displayCurrency: string;
  settlementCurrency: SettlementCurrency;
}

export const PAYOUT_COUNTRIES: CountryCurrencyInfo[] = [
  { code: "TR", flag: "🇹🇷", name: "Türkiye", displayCurrency: "TRY", settlementCurrency: "TRY" },
  { code: "US", flag: "🇺🇸", name: "United States", displayCurrency: "USD", settlementCurrency: "USD" },
  { code: "GB", flag: "🇬🇧", name: "United Kingdom", displayCurrency: "GBP", settlementCurrency: "USD" },
  { code: "DE", flag: "🇩🇪", name: "Germany (Deutschland)", displayCurrency: "EUR", settlementCurrency: "EUR" },
  { code: "FR", flag: "🇫🇷", name: "France", displayCurrency: "EUR", settlementCurrency: "EUR" },
  { code: "ES", flag: "🇪🇸", name: "Spain (España)", displayCurrency: "EUR", settlementCurrency: "EUR" },
  { code: "IT", flag: "🇮🇹", name: "Italy (Italia)", displayCurrency: "EUR", settlementCurrency: "EUR" },
  { code: "NL", flag: "🇳🇱", name: "Netherlands", displayCurrency: "EUR", settlementCurrency: "EUR" },
  { code: "BE", flag: "🇧🇪", name: "Belgium", displayCurrency: "EUR", settlementCurrency: "EUR" },
  { code: "AT", flag: "🇦🇹", name: "Austria", displayCurrency: "EUR", settlementCurrency: "EUR" },
  { code: "IE", flag: "🇮🇪", name: "Ireland", displayCurrency: "EUR", settlementCurrency: "EUR" },
  { code: "PT", flag: "🇵🇹", name: "Portugal", displayCurrency: "EUR", settlementCurrency: "EUR" },
  { code: "GR", flag: "🇬🇷", name: "Greece", displayCurrency: "EUR", settlementCurrency: "EUR" },
  { code: "FI", flag: "🇫🇮", name: "Finland", displayCurrency: "EUR", settlementCurrency: "EUR" },
  { code: "CH", flag: "🇨🇭", name: "Switzerland", displayCurrency: "CHF", settlementCurrency: "EUR" },
  { code: "SE", flag: "🇸🇪", name: "Sweden", displayCurrency: "SEK", settlementCurrency: "EUR" },
  { code: "NO", flag: "🇳🇴", name: "Norway", displayCurrency: "NOK", settlementCurrency: "EUR" },
  { code: "DK", flag: "🇩🇰", name: "Denmark", displayCurrency: "DKK", settlementCurrency: "EUR" },
  { code: "PL", flag: "🇵🇱", name: "Poland", displayCurrency: "PLN", settlementCurrency: "EUR" },
  { code: "EG", flag: "🇪🇬", name: "Egypt (مصر)", displayCurrency: "EGP", settlementCurrency: "USD" },
  { code: "SA", flag: "🇸🇦", name: "Saudi Arabia", displayCurrency: "SAR", settlementCurrency: "USD" },
  { code: "AE", flag: "🇦🇪", name: "United Arab Emirates", displayCurrency: "AED", settlementCurrency: "USD" },
  { code: "QA", flag: "🇶🇦", name: "Qatar", displayCurrency: "QAR", settlementCurrency: "USD" },
  { code: "MA", flag: "🇲🇦", name: "Morocco", displayCurrency: "MAD", settlementCurrency: "USD" },
  { code: "IN", flag: "🇮🇳", name: "India", displayCurrency: "INR", settlementCurrency: "USD" },
  { code: "PK", flag: "🇵🇰", name: "Pakistan", displayCurrency: "PKR", settlementCurrency: "USD" },
  { code: "ID", flag: "🇮🇩", name: "Indonesia", displayCurrency: "IDR", settlementCurrency: "USD" },
  { code: "NG", flag: "🇳🇬", name: "Nigeria", displayCurrency: "NGN", settlementCurrency: "USD" },
  { code: "ZA", flag: "🇿🇦", name: "South Africa", displayCurrency: "ZAR", settlementCurrency: "USD" },
  { code: "CA", flag: "🇨🇦", name: "Canada", displayCurrency: "CAD", settlementCurrency: "USD" },
  { code: "AU", flag: "🇦🇺", name: "Australia", displayCurrency: "AUD", settlementCurrency: "USD" },
  { code: "BR", flag: "🇧🇷", name: "Brazil", displayCurrency: "BRL", settlementCurrency: "USD" },
  { code: "MX", flag: "🇲🇽", name: "Mexico", displayCurrency: "MXN", settlementCurrency: "USD" },
  { code: "JP", flag: "🇯🇵", name: "Japan", displayCurrency: "JPY", settlementCurrency: "USD" },
  { code: "KR", flag: "🇰🇷", name: "South Korea", displayCurrency: "KRW", settlementCurrency: "USD" },
  { code: "SG", flag: "🇸🇬", name: "Singapore", displayCurrency: "SGD", settlementCurrency: "USD" },
  { code: "AZ", flag: "🇦🇿", name: "Azerbaijan", displayCurrency: "AZN", settlementCurrency: "USD" },
  { code: "KZ", flag: "🇰🇿", name: "Kazakhstan", displayCurrency: "KZT", settlementCurrency: "USD" },
  { code: "UA", flag: "🇺🇦", name: "Ukraine", displayCurrency: "UAH", settlementCurrency: "USD" },
  { code: "RU", flag: "🇷🇺", name: "Russia", displayCurrency: "RUB", settlementCurrency: "USD" },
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

export function detectSuggestedCountryCode(activeLang?: string): string {
  try {
    if (typeof Intl !== "undefined") {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
      if (TIMEZONE_TO_COUNTRY[tz]) {
        return TIMEZONE_TO_COUNTRY[tz];
      }
      if (tz.startsWith("America/")) {
        return "US";
      }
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
