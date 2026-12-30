"""
Zero-Gemini-quota 6-language dictionary_cache expander (~10,000 words per language).

Sources:
  - Frequency ranking: google-10000-english/20k.txt (MIT)
  - Bilingual dictionaries: Meta/Facebook MUSE open-source dictionaries (CC-BY-4.0)
      en-tr, en-de, en-es, en-fr, en-it, en-ru
  - Optional local drop-in files: scripts/seeds/en-{lang}.csv or .txt

Strict safety guarantees:
  - NEVER overwrites existing rows (`source='ai'` or `is_verified=true`).
  - Fetches existing words per language pair (paginated) and inserts ONLY missing words.
  - Batch upserts 500 rows per request (`on_conflict="word,target_lang,native_lang,context_key"`).

Usage:
    python scripts/expand_dictionary_10k.py
    python scripts/expand_dictionary_10k.py --limit 10000 --langs tr,de,es,fr,it,ru
    python scripts/expand_dictionary_10k.py --dry-run
"""

from __future__ import annotations

import argparse
import csv
import re
import sys
import urllib.request
from pathlib import Path
from typing import Dict, List, Optional, Set, Tuple

ROOT_DIR = Path(__file__).resolve().parents[1]
SEEDS_DIR = Path(__file__).resolve().parent / "seeds"
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from dotenv import load_dotenv

load_dotenv(ROOT_DIR / ".env")

from app.core.database import get_db, get_write_db

FREQ_20K_URL = "https://raw.githubusercontent.com/first20hours/google-10000-english/master/20k.txt"
MUSE_URL_TEMPLATE = "https://dl.fbaipublicfiles.com/arrival/dictionaries/en-{lang}.txt"
ALL_TARGET_LANGS = ("tr", "de", "es", "fr", "it", "ru")
BATCH_SIZE = 500
DEFAULT_TARGET_PER_LANG = 10000
_TR_DIACRITICS = set("çğıöşüÇĞİÖŞÜ")
_TR_FOLD = str.maketrans("çğıöşüÇĞİÖŞÜ", "cgiosuCGIOSU")


def fetch_url_text(url: str, timeout: int = 45) -> Optional[str]:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "VocaShip-DictExpander/1.0"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            if resp.status == 200:
                return resp.read().decode("utf-8", errors="replace")
    except Exception as exc:
        print(f"[Warn] Download failed ({url}): {exc}")
    return None


def load_freq_rank() -> Tuple[List[str], Dict[str, int]]:
    text = fetch_url_text(FREQ_20K_URL, timeout=20)
    words: List[str] = []
    seen: Set[str] = set()
    if text:
        for line in text.splitlines():
            w = line.strip().lower()
            if not w or len(w) < 2 or not re.match(r"^[a-z][a-z'-]*$", w):
                continue
            if w not in seen:
                seen.add(w)
                words.append(w)
    rank = {w: i for i, w in enumerate(words)}
    print(f"[Info] Loaded {len(words)} frequency words from google-10000-english/20k.txt")
    return words, rank


def is_clean_pair(word: str, trans: str, native_lang: str) -> bool:
    w = (word or "").strip().lower()
    t = (trans or "").strip()
    if not w or not t or len(w) < 2:
        return False
    if not re.match(r"^[a-z][a-z'-]*$", w):
        return False
    if t.lower() == w:
        return False
    if len(t) < 1 or len(t) > 40:
        return False
    if "..." in t or "…" in t or "http" in t.lower():
        return False
    if t.startswith(('"', "'", "“", "”", "-", "/")) or t.endswith(('"', "'", "“", "”", "/")):
        return False
    if any(ch.isdigit() for ch in t):
        return False
    if native_lang == "ru" and not re.search(r"[\u0400-\u04FF]", t):
        return False
    return True


def _merge_glosses(glosses: List[str], native_lang: str) -> str:
    if native_lang == "tr":
        # Prefer accented Turkish form over ASCII-folded duplicate (e.g. 'için' over 'icin')
        by_folded: Dict[str, str] = {}
        for g in glosses:
            folded = g.translate(_TR_FOLD).lower()
            prev = by_folded.get(folded)
            if prev is None:
                by_folded[folded] = g
            else:
                has_new = any(c in _TR_DIACRITICS for c in g)
                has_old = any(c in _TR_DIACRITICS for c in prev)
                if has_new and not has_old:
                    by_folded[folded] = g
        glosses = list(by_folded.values())
    else:
        seen: Set[str] = set()
        deduped: List[str] = []
        for g in glosses:
            gl = g.lower()
            if gl not in seen:
                seen.add(gl)
                deduped.append(g)
        glosses = deduped

    out = ", ".join(glosses[:2]).strip()
    if len(out) > 80:
        out = glosses[0][:80].strip()
    return out


def parse_local_seed(lang: str) -> Dict[str, List[str]]:
    grouped: Dict[str, List[str]] = {}
    csv_path = SEEDS_DIR / f"en-{lang}.csv"
    txt_path = SEEDS_DIR / f"en-{lang}.txt"
    if csv_path.exists():
        with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
            reader = csv.DictReader(f)
            for row in reader:
                w = str(row.get("word") or "").strip().lower()
                t = str(row.get("translation") or "").strip()
                if is_clean_pair(w, t, lang):
                    grouped.setdefault(w, []).append(t)
    elif txt_path.exists():
        with txt_path.open("r", encoding="utf-8", errors="ignore") as f:
            for line in f:
                parts = line.strip().split()
                if len(parts) < 2:
                    continue
                w, t = parts[0].lower(), " ".join(parts[1:])
                if is_clean_pair(w, t, lang):
                    grouped.setdefault(w, []).append(t)
    return grouped


def parse_muse_dictionary(lang: str) -> Dict[str, List[str]]:
    url = MUSE_URL_TEMPLATE.format(lang=lang)
    text = fetch_url_text(url, timeout=45)
    if not text:
        return {}
    grouped: Dict[str, List[str]] = {}
    for line in text.splitlines():
        raw = line.strip()
        if not raw:
            continue
        if "\t" in raw:
            parts = raw.split("\t", 1)
        else:
            parts = raw.split(None, 1)
        if len(parts) != 2:
            continue
        w = parts[0].strip().lower()
        t = parts[1].strip()
        if not is_clean_pair(w, t, lang):
            continue
        bucket = grouped.setdefault(w, [])
        if len(bucket) < 6:
            bucket.append(t)
    return grouped


def fetch_existing_words(db, lang: str) -> Set[str]:
    existing: Set[str] = set()
    page_size = 1000
    offset = 0
    while True:
        res = (
            db.table("dictionary_cache")
            .select("word")
            .eq("target_lang", "en")
            .eq("native_lang", lang)
            .eq("context_key", "")
            .range(offset, offset + page_size - 1)
            .execute()
        )
        rows = res.data or []
        for r in rows:
            w = str(r.get("word") or "").strip().lower()
            if w:
                existing.add(w)
        if len(rows) < page_size:
            break
        offset += page_size
    return existing


def batch_upsert_missing(db, rows: List[dict], batch_size: int = BATCH_SIZE) -> int:
    saved = 0
    drop_lemma = False
    for start in range(0, len(rows), batch_size):
        chunk = rows[start : start + batch_size]
        if drop_lemma:
            chunk = [{k: v for k, v in r.items() if k != "lemma"} for r in chunk]
        try:
            db.table("dictionary_cache").upsert(
                chunk, on_conflict="word,target_lang,native_lang,context_key"
            ).execute()
            saved += len(chunk)
        except Exception as exc:
            err_s = str(exc).lower()
            if "lemma" in err_s and not drop_lemma:
                drop_lemma = True
                clean_chunk = [{k: v for k, v in r.items() if k != "lemma"} for r in chunk]
                db.table("dictionary_cache").upsert(
                    clean_chunk, on_conflict="word,target_lang,native_lang,context_key"
                ).execute()
                saved += len(clean_chunk)
            else:
                print(f"[Warn] Batch {start} failed ({exc}); retrying 50-row sub-batches...")
                for s2 in range(0, len(chunk), 50):
                    sub = chunk[s2 : s2 + 50]
                    try:
                        db.table("dictionary_cache").upsert(
                            sub, on_conflict="word,target_lang,native_lang,context_key"
                        ).execute()
                        saved += len(sub)
                    except Exception as sub_exc:
                        print(f"[Error] Sub-batch {start + s2}: {sub_exc}")
    return saved


def expand_language(
    db,
    lang: str,
    freq_rank: Dict[str, int],
    target_total: int = DEFAULT_TARGET_PER_LANG,
    dry_run: bool = False,
) -> Tuple[int, int]:
    existing = fetch_existing_words(db, lang)
    needed = max(0, target_total - len(existing))
    if needed == 0:
        print(f"[en -> {lang}] Zaten hedefte | Eklenen: 0 | Toplam: {len(existing)}")
        return 0, len(existing)

    # Local drop-in file first, fallback to open-source MUSE download
    grouped = parse_local_seed(lang)
    source_name = f"seeds/en-{lang}"
    if not grouped:
        grouped = parse_muse_dictionary(lang)
        source_name = f"MUSE en-{lang}"
    if not grouped:
        print(
            f"[en -> {lang}] Kaynak bulunamadı. İndirme için {SEEDS_DIR / f'en-{lang}.csv'} dosyasını bırakın."
        )
        return 0, len(existing)

    # Prefer words present in Google 20k frequency list first (most useful words first)
    freq_candidates = [w for w in grouped.keys() if w not in existing and w in freq_rank]
    freq_candidates.sort(key=lambda w: freq_rank[w])
    extra_candidates = [w for w in grouped.keys() if w not in existing and w not in freq_rank]
    ordered_missing = (freq_candidates + extra_candidates)[:needed]

    to_insert: List[dict] = []
    for w in ordered_missing:
        translation = _merge_glosses(grouped[w], lang)
        if not translation or translation.lower() == w or "..." in translation or "…" in translation:
            continue
        to_insert.append({
            "word": w,
            "context_key": "",
            "target_lang": "en",
            "native_lang": lang,
            "lemma": w,
            "phonetic": "",
            "part_of_speech": "",
            "translation": translation,
            "definition": translation,
            "example_target": "",
            "example_native": "",
            "is_verified": True,
            "source": "seed",
        })

    if dry_run:
        print(
            f"[en -> {lang}] (dry-run, {source_name}) Mevcut: {len(existing)} | Eklenecek: {len(to_insert)} | Tahmini Toplam: {len(existing) + len(to_insert)}"
        )
        return len(to_insert), len(existing) + len(to_insert)

    added = batch_upsert_missing(db, to_insert, batch_size=BATCH_SIZE)
    total_now = len(existing) + added
    print(f"[en -> {lang}] ({source_name}) Eklenen: {added} | Toplam: {total_now}")
    return added, total_now


def main() -> int:
    parser = argparse.ArgumentParser(description="Expand Supabase dictionary_cache to 10k per language (0 AI calls).")
    parser.add_argument("--limit", type=int, default=DEFAULT_TARGET_PER_LANG, help="Target total words per language.")
    parser.add_argument("--langs", type=str, default=",".join(ALL_TARGET_LANGS), help="Comma-separated target languages.")
    parser.add_argument("--dry-run", action="store_true", help="Report counts without writing to Supabase.")
    args = parser.parse_args()

    langs = [x.strip().lower() for x in args.langs.split(",") if x.strip()]
    db = get_write_db() or get_db()
    if db is None:
        print("ERROR: Supabase database client unavailable.")
        return 1

    _, freq_rank = load_freq_rank()
    grand_added = 0
    for lang in langs:
        added, _ = expand_language(db, lang, freq_rank, target_total=args.limit, dry_run=args.dry_run)
        grand_added += added

    print(f"\n[Done] Toplam yeni eklenen: {grand_added}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
