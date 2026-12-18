import { getCountryCurrencyInfo, getStoredProfileCountryCode } from "./countries";

export type SupportedCurrency = "TRY" | "USD" | "EUR";

export interface EventAmlLimit {
  min: number;
  max: number;
  symbol: string;
  code: SupportedCurrency;
  defaultPrice: number;
  rangeLabel: string;
}

export const EVENT_AML_LIMITS: Record<SupportedCurrency, EventAmlLimit> = {
  TRY: {
    min: 50,
    max: 7500,
    symbol: "₺",
    code: "TRY",
    defaultPrice: 100,
    rangeLabel: "50 – 7.500 ₺",
  },
  USD: {
    min: 2,
    max: 250,
    symbol: "$",
    code: "USD",
    defaultPrice: 10,
    rangeLabel: "$2 – $250",
  },
  EUR: {
    min: 2,
    max: 250,
    symbol: "€",
    code: "EUR",
    defaultPrice: 10,
    rangeLabel: "€2 – €250",
  },
};

const EURO_TIMEZONES = new Set<string>([
  "Europe/Berlin",
  "Europe/Paris",
  "Europe/Madrid",
  "Europe/Rome",
  "Europe/Amsterdam",
  "Europe/Vienna",
  "Europe/Brussels",
  "Europe/Lisbon",
  "Europe/Athens",
  "Europe/Dublin",
  "Europe/Helsinki",
  "Europe/Luxembourg",
  "Europe/Malta",
  "Europe/Bratislava",
  "Europe/Ljubljana",
  "Europe/Tallinn",
  "Europe/Riga",
  "Europe/Vilnius",
  "Europe/Zagreb",
  "Europe/Nicosia",
  "Europe/Monaco",
  "Europe/San_Marino",
  "Europe/Vatican",
  "Europe/Andorra",
  "Atlantic/Canary",
  "Atlantic/Madeira",
  "Atlantic/Azores",
]);

const EU_EURO_COUNTRIES = new Set<string>([
  "AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "ES", "FI",
  "FR", "GR", "HR", "HU", "IE", "IT", "LT", "LU", "LV", "MT",
  "NL", "PL", "PT", "RO", "SE", "SI", "SK", "MC", "SM", "VA", "AD",
]);

export function detectCurrencyFromCountry(countryCode?: string | null): SupportedCurrency {
  const cc = String(countryCode || "").trim().toUpperCase();
  if (cc === "TR") return "TRY";
  if (EU_EURO_COUNTRIES.has(cc)) return "EUR";
  return "USD";
}

/**
 * Profilde seçili ülkenin ödeme para birimini (TRY | EUR | USD) döndürür;
 * ülke seçili değilse tarayıcı saat dilimine göre varsayılan para birimini algılar.
 */
export function detectDefaultCurrency(profileCountry?: string | null): SupportedCurrency {
  const explicit = String(profileCountry || "").trim().toUpperCase() || getStoredProfileCountryCode();
  if (explicit) {
    return getCountryCurrencyInfo(explicit).settlementCurrency;
  }
  try {
    if (typeof Intl !== "undefined") {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
      if (tz === "Europe/Istanbul" || tz === "Asia/Istanbul") {
        return "TRY";
      }
      if (EURO_TIMEZONES.has(tz)) {
        return "EUR";
      }
    }
  } catch {
    // Fallback below
  }
  return "USD";
}

export function isEventPriceWithinAml(
  price: number,
  currency: SupportedCurrency
): boolean {
  const limits = EVENT_AML_LIMITS[currency] || EVENT_AML_LIMITS.USD;
  return Number.isFinite(price) && price >= limits.min && price <= limits.max;
}
