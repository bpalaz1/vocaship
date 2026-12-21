/**
 * VocaShip Merkezi PIN / Katılım Kodu Standardı (XXX-XXXX / kalıcı içerik: XXX-XXXXXX)
 *
 * Ön Ekler:
 * - CLS: Sınıf (Classroom) -> /classroom
 * - GAM: Oyun Lobisi (Game Arena) -> /games
 * - WRD: Kelime / Deste (Word Pool) -> /
 * - CLB: Kulüp (Clubs / Events) -> /events
 * - STR: Okuma / Hikaye (Reading) -> /reading
 */

export const PIN_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

export type PinPrefix = "CLS" | "GAM" | "WRD" | "CLB" | "STR";

export interface PinRouteMeta {
  prefix: PinPrefix;
  module: "classroom" | "games" | "word_pool" | "clubs" | "reading";
  route: string;
}

export const PIN_PREFIX_ROUTES: Record<PinPrefix, PinRouteMeta> = {
  CLS: { prefix: "CLS", module: "classroom", route: "/classroom" },
  GAM: { prefix: "GAM", module: "games", route: "/games" },
  WRD: { prefix: "WRD", module: "word_pool", route: "/" },
  CLB: { prefix: "CLB", module: "clubs", route: "/events" },
  STR: { prefix: "STR", module: "reading", route: "/reading" },
};

const VALID_PREFIXES: PinPrefix[] = ["CLS", "GAM", "WRD", "CLB", "STR"];

const PREFIX_ALIAS_MAP: Record<string, PinPrefix> = {
  cls: "CLS",
  class: "CLS",
  classroom: "CLS",
  gam: "GAM",
  game: "GAM",
  games: "GAM",
  lobby: "GAM",
  wrd: "WRD",
  word: "WRD",
  deck: "WRD",
  clb: "CLB",
  club: "CLB",
  event: "CLB",
  events: "CLB",
  str: "STR",
  story: "STR",
  reading: "STR",
};

function resolvePrefix(prefix: string): PinPrefix {
  const key = String(prefix || "").trim().toLowerCase();
  if (key in PREFIX_ALIAS_MAP) {
    return PREFIX_ALIAS_MAP[key];
  }
  const upper = key.toUpperCase() as PinPrefix;
  if (VALID_PREFIXES.includes(upper)) {
    return upper;
  }
  return "CLS";
}

/**
 * Kafa karıştırmayan 31 karakterli alfabeden (0, O, 1, I, L hariç) XXX-XXXX kodu üretir.
 */
export function generatePinCode(prefix: PinPrefix | string, length: number = 4): string {
  const normPrefix = resolvePrefix(prefix);
  const safeLen = Math.max(4, Math.min(Math.floor(length || 4), 10));
  const charsLen = PIN_ALPHABET.length;
  let body = "";

  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const buf = new Uint32Array(safeLen);
    crypto.getRandomValues(buf);
    for (let i = 0; i < safeLen; i++) {
      body += PIN_ALPHABET[buf[i] % charsLen];
    }
  } else {
    for (let i = 0; i < safeLen; i++) {
      body += PIN_ALPHABET[Math.floor(Math.random() * charsLen)];
    }
  }

  return `${normPrefix}-${body}`;
}

/**
 * Her yeni canlı oyun lobisi için benzersiz rastgele GAM-XXXX kodu üretir
 * (crypto.getRandomValues() tabanlı, kafa karıştıran 0/O/1/I/L karakterleri hariç).
 */
export function generateGamePin(): string {
  return generatePinCode("GAM", 4);
}

/**
 * URL veya serbest metin olarak girilen PIN kodunu temizleyip büyük harfli XXX-XXXX biçimine getirir.
 */
export function normalizePinCode(rawInput: string, defaultPrefix?: PinPrefix): string {
  let cleaned = String(rawInput || "").trim().toUpperCase();
  if (!cleaned) return "";

  const urlParam = cleaned.match(/[?&](?:JOINCODE|JOIN|PIN|CODE)=([^&#\s]+)/i);
  if (urlParam && urlParam[1]) {
    cleaned = decodeURIComponent(urlParam[1]).trim().toUpperCase();
  } else {
    const pathMatch = cleaned.match(/\/(?:JOIN|EVENTS)\/([^/?#\s]+)/i);
    if (pathMatch && pathMatch[1]) {
      cleaned = decodeURIComponent(pathMatch[1]).trim().toUpperCase();
    }
  }

  cleaned = cleaned.replace(/\s+/g, "");

  if (!cleaned.includes("-")) {
    for (const pref of VALID_PREFIXES) {
      if (cleaned.startsWith(pref) && cleaned.length >= pref.length + 4) {
        return `${pref}-${cleaned.slice(pref.length)}`;
      }
    }
    if (defaultPrefix && /^[A-Z0-9]{4,6}$/.test(cleaned)) {
      return `${defaultPrefix}-${cleaned}`;
    }
  }

  return cleaned;
}

export interface ParsedPinInfo {
  normalized: string;
  prefix: PinPrefix | null;
  body: string;
  module: PinRouteMeta["module"] | null;
  route: string | null;
}

/**
 * Kodun ilk 3 harfine göre (CLS, GAM, WRD, CLB, STR) hedef modülü ve rotayı çözer.
 */
export function parsePinPrefix(rawInput: string): ParsedPinInfo {
  const normalized = normalizePinCode(rawInput);
  let prefix: PinPrefix | null = null;
  let body = normalized;

  if (normalized.includes("-")) {
    const [head, ...rest] = normalized.split("-");
    if (VALID_PREFIXES.includes(head as PinPrefix)) {
      prefix = head as PinPrefix;
      body = rest.join("-");
    }
  } else if (normalized.length > 3) {
    const head = normalized.slice(0, 3);
    if (VALID_PREFIXES.includes(head as PinPrefix)) {
      prefix = head as PinPrefix;
      body = normalized.slice(3);
    }
  }

  const meta = prefix ? PIN_PREFIX_ROUTES[prefix] : null;
  return {
    normalized,
    prefix,
    body,
    module: meta?.module ?? null,
    route: meta?.route ?? null,
  };
}
