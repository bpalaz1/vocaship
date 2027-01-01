"""
Zero-Gemini-quota English-to-English (`en -> en`) definition seeder for `dictionary_cache`.

Sources (100% open-licensed, 0 AI requests):
  - Wordset Dictionary (CC-BY-SA-4.0, Princeton WordNet-derived):
    https://raw.githubusercontent.com/wordset/wordset-dictionary/master/data/{a..z}.json
    Provides modern short definitions (`def`), `speech_part`, and `example`.
  - Fallback exact-match English dictionary (Public Domain / Webster's 1913):
    https://raw.githubusercontent.com/matthewreagan/WebstersEnglishDictionary/master/dictionary_compact.json
    Used ONLY for words missing from Wordset, keeping only clean definitions <= 140 chars.

Guarantees:
  - NEVER overwrites existing `en -> en` rows (`context_key = ''`).
  - Writes clean short English definition to both `translation` and `definition`.
  - Rejects empty definitions and definitions > 140 chars.
  - Upserts in batches of 500 (`on_conflict="word,target_lang,native_lang,context_key"`).
  - Includes common two-word expressions (e.g. `game over`, `shut down`, `hang over`,
    `stand out`, `look forward`).

Usage:
    python scripts/seed_en_definitions.py
    python scripts/seed_en_definitions.py --dry-run
"""

from __future__ import annotations

import argparse
import json
import re
import string
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Dict, List, Optional, Set, Tuple

ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from dotenv import load_dotenv

load_dotenv(ROOT_DIR / ".env")

from app.core.database import get_db, get_write_db

WORDSET_URL_TEMPLATE = (
    "https://raw.githubusercontent.com/wordset/wordset-dictionary/master/data/{letter}.json"
)
WEBSTER_FALLBACK_URL = (
    "https://raw.githubusercontent.com/matthewreagan/WebstersEnglishDictionary/master/dictionary_compact.json"
)
BATCH_SIZE = 500
MAX_DEF_LEN = 140
MAX_EXAMPLE_LEN = 180

BONUS_PHRASES: Dict[str, Tuple[str, str, str]] = {
    "game over": (
        "noun",
        "the end of a game, contest, or opportunity",
        "When the timer hit zero, it was game over for both teams.",
    ),
    "shut down": (
        "verb",
        "to stop operating or close a business, machine, or system",
        "The factory had to shut down for safety repairs.",
    ),
    "hang over": (
        "verb",
        "to remain as a constant worry, threat, or unresolved issue",
        "The looming deadline continued to hang over the whole team.",
    ),
    "stand out": (
        "verb",
        "to be noticeably better, clearer, or different from others",
        "Her calm presentation made her stand out in the interview.",
    ),
    "look forward": (
        "verb",
        "to feel excited or pleased about something about to happen",
        "I look forward to hearing your thoughts next week.",
    ),
    "carry on": (
        "verb",
        "to continue doing something despite difficulty or interruption",
        "Please carry on with your presentation after the brief pause.",
    ),
    "give up": (
        "verb",
        "to stop trying or quit doing something",
        "Do not give up just because the first attempt was hard.",
    ),
    "turn out": (
        "verb",
        "to happen or end in a particular, often unexpected, way",
        "The rainy morning turned out to be a sunny afternoon.",
    ),
    "find out": (
        "verb",
        "to discover or learn information about something",
        "We need to find out why the upload stopped early.",
    ),
    "break down": (
        "verb",
        "to stop working properly or divide into smaller parts",
        "Let us break down the problem into simple steps.",
    ),
    "take off": (
        "verb",
        "to leave the ground or suddenly become successful",
        "Her new design business began to take off within months.",
    ),
    "come across": (
        "verb",
        "to find or meet something or someone by chance",
        "I came across an interesting article about memory.",
    ),
    "put off": (
        "verb",
        "to delay or postpone something until a later time",
        "He tends to put off difficult tasks until Friday.",
    ),
    "bring up": (
        "verb",
        "to mention a topic or raise a child",
        "She decided to bring up the budget issue during the meeting.",
    ),
    "set up": (
        "verb",
        "to arrange, organize, or establish something for use",
        "We set up a quiet corner for daily reading.",
    ),
    "point out": (
        "verb",
        "to direct attention to a specific fact or detail",
        "He was quick to point out a flaw in the schedule.",
    ),
    "figure out": (
        "verb",
        "to solve or understand something through thought",
        "It took a few minutes to figure out the new controls.",
    ),
    "work out": (
        "verb",
        "to exercise physically or succeed as planned",
        "I hope the new travel arrangement works out smoothly.",
    ),
    "keep up": (
        "verb",
        "to move or progress at the same pace as others",
        "Daily practice helps learners keep up with fast speech.",
    ),
    "run out": (
        "verb",
        "to use up all of something so none remains",
        "We ran out of coffee right before the morning call.",
    ),
}


def fetch_json(url: str, timeout: int = 30) -> Optional[dict]:
    try:
        req = urllib.request.Request(
            url, headers={"User-Agent": "VocaShip-EnDefSeeder/1.0"}
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            if resp.status == 200:
                return json.loads(resp.read().decode("utf-8", errors="replace"))
    except Exception as exc:
        print(f"[Warn] Download failed ({url}): {exc}")
    return None


def clean_text(raw: str) -> str:
    txt = re.sub(r"\s+", " ", str(raw or "")).strip()
    txt = txt.replace("\u2019", "'").replace("\u201c", '"').replace("\u201d", '"')
    return txt


def is_clean_definition(word: str, definition: str) -> bool:
    d = clean_text(definition)
    w = clean_text(word).lower()
    if not d or len(d) < 4 or len(d) > MAX_DEF_LEN:
        return False
    if d.lower() == w:
        return False
    if "..." in d or "…" in d or "http://" in d.lower() or "https://" in d.lower():
        return False
    if d.startswith(("See ", "Cf. ", "[", "{")):
        return False
    if any(ch in d for ch in ("<", ">", "{", "}")):
        return False
    # Reject bare cross-references like "Alt. of foo"
    if re.match(r"^(alt\.|var\.|obs\.|same as)\b", d, re.I):
        return False
    return True


def extract_wordset_entry(word: str, entry: dict) -> Optional[Tuple[str, str, str]]:
    """Returns (part_of_speech, definition, example_target) or None."""
    if not isinstance(entry, dict):
        return None
    meanings = entry.get("meanings")
    if not isinstance(meanings, list) or not meanings:
        return None

    # Prefer shortest clear modern meaning that has an example sentence if available
    best_with_example: Optional[Tuple[str, str, str]] = None
    best_any: Optional[Tuple[str, str, str]] = None

    for m in meanings:
        if not isinstance(m, dict):
            continue
        d = clean_text(m.get("def") or "")
        if not is_clean_definition(word, d):
            continue
        pos = clean_text(m.get("speech_part") or "").lower()[:40]
        ex = clean_text(m.get("example") or "")
        if len(ex) > MAX_EXAMPLE_LEN:
            ex = ""
        candidate = (pos, d, ex)
        if best_any is None:
            best_any = candidate
        if ex and best_with_example is None:
            best_with_example = candidate
            break

    return best_with_example or best_any


def extract_webster_entry(word: str, raw_def: str) -> Optional[Tuple[str, str, str]]:
    """Extracts first short sentence/clause from Webster's compact entry."""
    text = clean_text(raw_def)
    if not text:
        return None
    # Split on numbered senses or semicolons and pick first clean clause
    parts = re.split(r"(?:;\s*|\b\d+\.\s+|\.\s+)", text)
    for part in parts:
        cand = clean_text(part).rstrip(";:,")
        if is_clean_definition(word, cand):
            return ("", cand, "")
    return None


def fetch_words_for_pair(db, native_lang: str) -> List[str]:
    words: List[str] = []
    page_size = 1000
    offset = 0
    while True:
        res = (
            db.table("dictionary_cache")
            .select("word")
            .eq("target_lang", "en")
            .eq("native_lang", native_lang)
            .eq("context_key", "")
            .range(offset, offset + page_size - 1)
            .execute()
        )
        rows = res.data or []
        for r in rows:
            w = clean_text(r.get("word") or "").lower()
            if w:
                words.append(w)
        if len(rows) < page_size:
            break
        offset += page_size
    return words


def load_wordset_all() -> Dict[str, dict]:
    print("[Info] Downloading Wordset Dictionary (a-z, CC-BY-SA-4.0 / WordNet-derived)...")
    merged: Dict[str, dict] = {}
    letters = list(string.ascii_lowercase)
    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = {
            pool.submit(fetch_json, WORDSET_URL_TEMPLATE.format(letter=ch), 30): ch
            for ch in letters
        }
        for fut in as_completed(futures):
            ch = futures[fut]
            data = fut.result()
            if isinstance(data, dict):
                for k, v in data.items():
                    key = clean_text(k).lower()
                    if key and isinstance(v, dict):
                        merged[key] = v
            else:
                print(f"[Warn] Letter '{ch}' could not be loaded from Wordset.")
    print(f"[Info] Loaded {len(merged):,} Wordset entries.")
    return merged


def batch_upsert(db, rows: List[dict], batch_size: int = BATCH_SIZE) -> int:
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


def count_en_en(db) -> int:
    res = (
        db.table("dictionary_cache")
        .select("id", count="exact")
        .eq("target_lang", "en")
        .eq("native_lang", "en")
        .limit(1)
        .execute()
    )
    return int(res.count or 0)


def main() -> int:
    parser = argparse.ArgumentParser(description="Seed en -> en definitions into dictionary_cache")
    parser.add_argument("--dry-run", action="store_true", help="Do not write to Supabase")
    args = parser.parse_args()

    read_db = get_db()
    write_db = get_write_db()

    print("[Info] Fetching existing dictionary_cache words (tr, de, es, fr, it, ru, en)...")
    source_words_set: Set[str] = set()
    lang_counts: Dict[str, int] = {}
    for lang in ("tr", "de", "es", "fr", "it", "ru"):
        lw = fetch_words_for_pair(read_db, lang)
        lang_counts[lang] = len(lw)
        source_words_set.update(lw)
    existing_en = set(fetch_words_for_pair(read_db, "en"))

    source_words = sorted(source_words_set)
    counts_str = ", ".join(f"{k}: {v:,}" for k, v in lang_counts.items())
    print(
        f"[Info] Source words -> {counts_str} | "
        f"unique union: {len(source_words):,}, existing en->en: {len(existing_en):,}"
    )

    missing_words = [w for w in source_words if w not in existing_en and w not in BONUS_PHRASES]
    missing_bonus = [p for p in BONUS_PHRASES if p not in existing_en]
    print(
        f"[Info] Missing single/source words: {len(missing_words):,}, "
        f"missing bonus phrases: {len(missing_bonus):,}"
    )

    if not missing_words and not missing_bonus:
        print("[Info] Nothing to insert. Total en->en rows:", count_en_en(read_db))
        return 0

    wordset = load_wordset_all()

    rows_to_insert: List[dict] = []
    still_missing: List[str] = []
    from_wordset = 0
    from_webster = 0
    from_bonus = 0

    for w in missing_words:
        entry = wordset.get(w)
        parsed = extract_wordset_entry(w, entry) if entry else None
        if parsed:
            pos, definition, example = parsed
            from_wordset += 1
            rows_to_insert.append(
                {
                    "word": w,
                    "target_lang": "en",
                    "native_lang": "en",
                    "context_key": "",
                    "lemma": w,
                    "translation": definition,
                    "definition": definition,
                    "phonetic": "",
                    "part_of_speech": pos,
                    "example_target": example,
                    "example_native": "",
                    "source": "seed",
                    "is_verified": True,
                }
            )
        else:
            still_missing.append(w)

    # Fallback ONLY for exact words absent from Wordset
    if still_missing:
        print(f"[Info] {len(still_missing):,} words missing in Wordset; trying Webster exact-match fallback...")
        webster = fetch_json(WEBSTER_FALLBACK_URL, timeout=45)
        if isinstance(webster, dict):
            webster_lower = {clean_text(k).lower(): v for k, v in webster.items() if isinstance(v, str)}
            unresolved_after_webster = 0
            for w in still_missing:
                raw_def = webster_lower.get(w)
                parsed = extract_webster_entry(w, raw_def) if raw_def else None
                if parsed:
                    pos, definition, example = parsed
                    from_webster += 1
                    rows_to_insert.append(
                        {
                            "word": w,
                            "target_lang": "en",
                            "native_lang": "en",
                            "context_key": "",
                            "lemma": w,
                            "translation": definition,
                            "definition": definition,
                            "phonetic": "",
                            "part_of_speech": pos,
                            "example_target": example,
                            "example_native": "",
                            "source": "seed",
                            "is_verified": True,
                        }
                    )
                else:
                    unresolved_after_webster += 1
            print(
                f"[Info] Webster fallback matched: {from_webster:,}, skipped/unresolved: {unresolved_after_webster:,}"
            )
        else:
            print("[Warn] Webster fallback unavailable; proceeding with Wordset matches only.")

    # Bonus two-word phrases (curated learner-friendly definitions, add only if absent from existing en->en)
    for phrase, (pos, definition, example) in BONUS_PHRASES.items():
        if phrase in existing_en:
            continue
        if not is_clean_definition(phrase, definition):
            continue
        from_bonus += 1
        rows_to_insert.append(
            {
                "word": phrase,
                "target_lang": "en",
                "native_lang": "en",
                "context_key": "",
                "lemma": phrase,
                "translation": definition,
                "definition": definition,
                "phonetic": "",
                "part_of_speech": pos,
                "example_target": example,
                "example_native": "",
                "source": "seed",
                "is_verified": True,
            }
        )

    print(
        f"[Summary] Prepared {len(rows_to_insert):,} rows "
        f"(wordset={from_wordset:,}, webster={from_webster:,}, bonus_phrases={from_bonus:,})"
    )

    if args.dry_run:
        print("[Dry-Run] Sample 5 rows:")
        for sample in rows_to_insert[:5]:
            print(" ", sample["word"], "|", sample["part_of_speech"], "|", sample["definition"])
        print("[Dry-Run] Bonus sample:")
        for sample in [r for r in rows_to_insert if " " in r["word"]][:5]:
            print(" ", sample["word"], "|", sample["part_of_speech"], "|", sample["definition"])
        return 0

    saved = batch_upsert(write_db, rows_to_insert, batch_size=BATCH_SIZE)
    total_en = count_en_en(read_db)
    print(f"[Done] Upserted {saved:,} rows. Total en->en rows in dictionary_cache: {total_en:,}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
