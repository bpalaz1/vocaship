"""
VocaShip merkezi PIN / katılım kodu standardı (XXX-XXXX veya kalıcı içerikler için XXX-XXXXXX).

Ön Ek Standardı:
- CLS: Sınıf (Classroom) -> /classroom
- GAM: Oyun Lobisi (Game Arena) -> /games
- WRD: Kelime / Deste (Word Pool) -> /
- CLB: Kulüp (Clubs / Events) -> /events
- STR: Okuma / Hikaye (Reading) -> /reading
"""

import re
import secrets
from typing import Callable, Dict, Optional

# Kafa karıştırmayan karakter seti (0, O, 1, I, L hariç)
PIN_ALPHABET: str = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"

PIN_PREFIX_MAP: Dict[str, str] = {
    "classroom": "CLS",
    "class": "CLS",
    "cls": "CLS",
    "game": "GAM",
    "games": "GAM",
    "lobby": "GAM",
    "gam": "GAM",
    "word": "WRD",
    "deck": "WRD",
    "wrd": "WRD",
    "club": "CLB",
    "event": "CLB",
    "events": "CLB",
    "clb": "CLB",
    "story": "STR",
    "reading": "STR",
    "str": "STR",
}

PIN_ROUTE_MAP: Dict[str, Dict[str, str]] = {
    "CLS": {"module": "classroom", "route": "/classroom"},
    "GAM": {"module": "games", "route": "/games"},
    "WRD": {"module": "word_pool", "route": "/"},
    "CLB": {"module": "clubs", "route": "/events"},
    "STR": {"module": "reading", "route": "/reading"},
}

STANDARD_PREFIXES = tuple(PIN_ROUTE_MAP.keys())


def resolve_prefix(prefix: str) -> str:
    raw = str(prefix or "").strip()
    mapped = PIN_PREFIX_MAP.get(raw.lower())
    if mapped:
        return mapped
    cleaned = re.sub(r"[^A-Z]", "", raw.upper())[:3]
    return cleaned if len(cleaned) == 3 else "CLS"


def generate_pin_code(
    prefix: str,
    length: int = 4,
    exists_fn: Optional[Callable[[str], bool]] = None,
    max_attempts: int = 32,
) -> str:
    """
    Kriptografik olarak güvenli (secrets.choice) ve kafa karıştırmayan alfabeyle
    XXX-XXXX (veya length=6 için XXX-XXXXXX) formatında benzersiz PIN üretir.
    exists_fn True döndürürse çakışmasız kod bulana kadar yeniden dener.
    """
    norm_prefix = resolve_prefix(prefix)
    safe_len = max(4, min(int(length or 4), 10))

    for _ in range(max(1, max_attempts)):
        body = "".join(secrets.choice(PIN_ALPHABET) for _ in range(safe_len))
        candidate = f"{norm_prefix}-{body}"
        if exists_fn is None:
            return candidate
        try:
            if not exists_fn(candidate):
                return candidate
        except Exception:
            return candidate

    # Aşırı çakışma durumunda kalıcı 6 karakterli koda yükselterek benzersizlik sağla
    fallback_len = max(safe_len + 2, 6)
    fallback_body = "".join(secrets.choice(PIN_ALPHABET) for _ in range(fallback_len))
    return f"{norm_prefix}-{fallback_body}"


def normalize_pin_code(code: str, default_prefix: Optional[str] = None) -> str:
    """
    Girilen kodu veya davet URL'sini temizleyip büyük harfli XXX-XXXX formatına normalize eder.
    """
    cleaned = str(code or "").strip().upper()
    if not cleaned:
        return ""

    # URL yapıştırıldıysa ?join=, ?joinCode=, ?pin=, ?code= veya /join/..., /events/... içinden ayıkla
    url_param = re.search(r"[?&](?:JOINCODE|JOIN|PIN|CODE)=([^&#\s]+)", cleaned)
    if url_param:
        cleaned = url_param.group(1).strip().upper()
    else:
        path_match = re.search(r"/(?:JOIN|EVENTS)/([^/?#\s]+)", cleaned)
        if path_match:
            cleaned = path_match.group(1).strip().upper()

    cleaned = re.sub(r"\s+", "", cleaned)

    # Tire yoksa bilinen 3 harfli standart ön eklerde tire ekle (ör. CLS7K9W -> CLS-7K9W)
    if "-" not in cleaned:
        for pref in STANDARD_PREFIXES:
            if cleaned.startswith(pref) and len(cleaned) >= len(pref) + 4:
                return f"{pref}-{cleaned[len(pref):]}"
        # Eski kayıtlarla geriye dönük uyumluluk (sadece okuma / eşleştirme için)
        if cleaned.startswith("QW") and len(cleaned) == 6:
            return f"QW-{cleaned[2:]}"
        if cleaned.startswith("VRG") and len(cleaned) == 7:
            return f"VRG-{cleaned[3:]}"
        # Ön eksiz 4 karakterli kod girildiyse varsayılan ön eki ekle
        if default_prefix and re.fullmatch(r"[A-Z0-9]{4,6}", cleaned):
            return f"{resolve_prefix(default_prefix)}-{cleaned}"

    return cleaned


def parse_pin_prefix(code: str) -> Dict[str, Optional[str]]:
    """
    Kodun ilk 3 harfine göre modül ve yönlendirme rotasını ayrıştırır.
    """
    normalized = normalize_pin_code(code)
    prefix: Optional[str] = None
    body = normalized

    if "-" in normalized:
        head, tail = normalized.split("-", 1)
        if head in PIN_ROUTE_MAP:
            prefix = head
            body = tail
    else:
        head = normalized[:3]
        if head in PIN_ROUTE_MAP and len(normalized) > 3:
            prefix = head
            body = normalized[3:]

    meta = PIN_ROUTE_MAP.get(prefix or "", {})
    return {
        "normalized": normalized,
        "prefix": prefix,
        "body": body,
        "module": meta.get("module"),
        "route": meta.get("route"),
    }
