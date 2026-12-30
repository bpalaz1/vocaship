"""
Open-source, zero-Gemini-quota batch seeder for Supabase `dictionary_cache`.

Sources (in priority order; higher priority entries win on conflict):
  1. Local `story_library.py` (STORY_ARCHIVE verified target_vocabulary)
  2. Local `vocab_memory_pool.py` (MULTI_LANG_VOCAB curated multi-lang entries)
  3. Optional local CSV (`scripts/dict_seed.csv`) if present
  4. FreeDict open-source `eng-tur.tei` (36k+ headwords, GPL-2.0+) filtered by
     Google 10,000 most frequent English words (`google-10000-english-usa-no-swears.txt`)

Usage:
    python scripts/seed_dictionary.py              # download (or use local CSV) + batch upsert (500/chunk)
    python scripts/seed_dictionary.py --dry-run    # inspect counts & samples without writing to DB
    python scripts/seed_dictionary.py --with-ai    # optionally fill missing STARTER_WORDS via Gemini
"""

from __future__ import annotations

import argparse
import csv
import os
import re
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Dict, List, Optional, Set, Tuple

ROOT_DIR = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = Path(__file__).resolve().parent
LOCAL_CSV_PATH = SCRIPTS_DIR / "dict_seed.csv"

if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from dotenv import load_dotenv

load_dotenv(ROOT_DIR / ".env")

from app.core.database import get_db, get_write_db
from app.services.story_library import STORY_ARCHIVE
from app.services.vocab_memory_pool import MULTI_LANG_VOCAB

FREQ_10K_URL = "https://raw.githubusercontent.com/first20hours/google-10000-english/master/google-10000-english-usa-no-swears.txt"
FREEDICT_ENG_TUR_URL = "https://raw.githubusercontent.com/freedict/fd-dictionaries/master/eng-tur/eng-tur.tei"
BATCH_SIZE = 500
MAX_TARGET_WORDS = 10000

# FreeDict sometimes puts abbreviation senses first for top English function words.
# These clean overrides guarantee exact core meanings for the highest-frequency words.
CURATED_CORE_OVERRIDES: Dict[str, str] = {
    "the": "belirli tanımlık (bu, o)",
    "of": "-in, -ın, ait",
    "and": "ve",
    "to": "-e, -a, yönelme eki",
    "in": "içinde, -de, -da",
    "for": "için",
    "is": "-dir, -dır (olmak)",
    "on": "üzerinde, -de",
    "at": "-de, -da (konum/saat)",
    "by": "tarafından, ile, yanında",
    "with": "ile, birlikte",
    "from": "-den, -dan",
    "as": "gibi, olarak, iken",
    "it": "o (cansız/hayvan)",
    "be": "olmak",
    "are": "-dirler, olmak",
    "was": "idi (geçmiş zaman)",
    "were": "idiler (geçmiş zaman)",
    "this": "bu",
    "that": "şu, o",
    "or": "veya, ya da",
    "but": "ama, fakat, ancak",
    "not": "değil, hayır",
    "have": "sahip olmak",
    "has": "sahip olmak (3. tekil)",
    "had": "sahipti",
    "do": "yapmak",
    "does": "yapar",
    "did": "yaptı",
    "will": "-ecek, -acak (gelecek)",
    "would": "isterdi, yapardı",
    "can": "-ebilmek, yapabilmek",
    "could": "-ebilirdi, yapabilirdi",
    "should": "-meli, -malı",
    "may": "olabilir, izin verilmek",
    "might": "belki, -ebilir",
    "if": "eğer, şayet",
    "all": "hepsi, tümü, bütün",
    "you": "sen, siz",
    "we": "biz",
    "they": "onlar",
    "he": "o (erkek)",
    "she": "o (kadın)",
    "my": "benim",
    "your": "senin, sizin",
    "his": "onun (erkek)",
    "her": "onun (kadın)",
    "our": "bizim",
    "their": "onların",
    "analyze": "analiz etmek, çözümlemek, incelemek",
    "develop": "geliştirmek, gelişmek",
}


def is_clean_translation(word: str, translation: str, native_lang: str = "tr") -> bool:
    w = (word or "").strip().lower()
    t = (translation or "").strip()
    if not w or not t:
        return False
    low = t.lower()
    if "..." in t or "…" in t:
        return False
    if t.startswith(('"', "'", "“", "”")) or t.endswith(('"', "'", "“", "”")):
        return False
    if low == w and native_lang != "en":
        return False
    if len(t) > 80:
        return False
    if native_lang == "ru" and not re.search(r"[\u0400-\u04FF]", t):
        return False
    bad_markers = (
        "(bak",
        "bkz.",
        "hedef kelime #",
        "detay görmek için",
        "konuşma bağlamından çıkarılan kelime",
        "click to view",
        "http://",
        "https://",
    )
    if any(m in low for m in bad_markers):
        return False
    return True


def _clean_freedict_gloss(raw: str) -> str:
    text = " ".join((raw or "").strip().split())
    if not text:
        return ""
    # Strip trailing period and stray leading tags like "(müz.) "
    text = text.rstrip(".,;:").strip()
    text = re.sub(r"^\([A-Za-zÇĞİÖŞÜçğıöşü.\s]{1,12}\)\s*", "", text).strip()
    if not text or ":" in text or "=" in text or "(" in text or ")" in text:
        return ""
    if text.startswith("-") or len(text) < 2 or len(text) > 38:
        return ""
    if "..." in text or "…" in text or "bak" in text.lower().split():
        return ""
    # Skip overly sentence-like English leakage (ASCII-only long phrase with spaces)
    if len(text.split()) > 4:
        return ""
    return text


def fetch_url_bytes(url: str, timeout: int = 30) -> Optional[bytes]:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "VocaShip-DictSeeder/1.0"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            if resp.status == 200:
                return resp.read()
    except Exception as exc:
        print(f"[Warn] Download failed ({url}): {exc}")
    return None


def fetch_top_english_words() -> List[str]:
    raw = fetch_url_bytes(FREQ_10K_URL, timeout=15)
    if not raw:
        return []
    words: List[str] = []
    seen: Set[str] = set()
    for line in raw.decode("utf-8", errors="ignore").splitlines():
        w = line.strip().lower()
        if not w or len(w) < 2 or not re.match(r"^[a-z][a-z'-]*$", w):
            continue
        if w not in seen:
            seen.add(w)
            words.append(w)
        if len(words) >= MAX_TARGET_WORDS:
            break
    print(f"[Info] Loaded {len(words)} frequency words from google-10000-english.")
    return words


def load_from_freedict(freq_words: List[str]) -> List[dict]:
    print("[Info] Downloading FreeDict eng-tur.tei ...")
    raw = fetch_url_bytes(FREEDICT_ENG_TUR_URL, timeout=45)
    if not raw:
        return []

    freq_set = set(freq_words)
    freq_rank = {w: idx for idx, w in enumerate(freq_words)}

    # Strip default TEI namespace for faster, simpler parsing
    xml_text = raw.decode("utf-8", errors="ignore")
    xml_text = re.sub(r'\sxmlns="[^"]+"', "", xml_text, count=1)

    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError as exc:
        print(f"[Warn] FreeDict XML parse failed: {exc}")
        return []

    collected: Dict[str, dict] = {}
    for entry in root.findall(".//entry"):
        orth_el = entry.find("./form/orth")
        if orth_el is None or not orth_el.text:
            continue
        word = " ".join(orth_el.text.strip().lower().split())
        if not word or len(word) < 2 or not re.match(r"^[a-z][a-z' -]*$", word):
            continue
        if freq_set and word not in freq_set:
            continue

        # Optional IPA & POS
        pron_el = entry.find("./form/pron")
        phonetic = ""
        if pron_el is not None and pron_el.text:
            p_raw = pron_el.text.strip().strip("/[]")
            if p_raw:
                phonetic = f"/{p_raw}/"

        pos_el = entry.find("./gramGrp/pos")
        part_of_speech = (pos_el.text or "").strip().lower() if pos_el is not None else ""

        glosses: List[str] = []
        seen_gloss: Set[str] = set()
        for q_el in entry.findall(".//sense/cit[@type='trans']/quote"):
            if not q_el.text:
                continue
            g = _clean_freedict_gloss(q_el.text)
            if g and g.lower() not in seen_gloss and g.lower() != word:
                seen_gloss.add(g.lower())
                glosses.append(g)
            if len(glosses) >= 3:
                break

        if not glosses:
            continue
        translation = ", ".join(glosses)
        if not is_clean_translation(word, translation, "tr"):
            continue

        if word not in collected:
            collected[word] = {
                "word": word,
                "context_key": "",
                "target_lang": "en",
                "native_lang": "tr",
                "lemma": word,
                "phonetic": phonetic,
                "part_of_speech": part_of_speech,
                "translation": translation,
                "definition": translation,
                "example_target": "",
                "example_native": "",
                "is_verified": True,
                "source": "seed",
            }
        else:
            # Enrich existing entry if phonetic/pos was missing
            if not collected[word]["phonetic"] and phonetic:
                collected[word]["phonetic"] = phonetic
            if not collected[word]["part_of_speech"] and part_of_speech:
                collected[word]["part_of_speech"] = part_of_speech

    # Sort by frequency rank (most common words first) and cap at MAX_TARGET_WORDS
    ordered = sorted(collected.values(), key=lambda r: freq_rank.get(r["word"], 999999))
    print(f"[Info] Parsed {len(ordered)} clean EN->TR entries from FreeDict (matched to top 10k frequency list).")
    return ordered[:MAX_TARGET_WORDS]


def load_from_local_csv(csv_path: Path = LOCAL_CSV_PATH) -> List[dict]:
    if not csv_path.exists():
        return []
    rows: List[dict] = []
    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        for item in reader:
            word = str(item.get("word") or "").strip().lower()
            target_lang = str(item.get("target_lang") or "en").strip().lower()
            native_lang = str(item.get("native_lang") or "tr").strip().lower()
            translation = str(item.get("translation") or "").strip()
            if not is_clean_translation(word, translation, native_lang):
                continue
            rows.append({
                "word": word,
                "context_key": str(item.get("context_key") or "").strip().lower(),
                "target_lang": target_lang,
                "native_lang": native_lang,
                "lemma": str(item.get("lemma") or word).strip().lower(),
                "phonetic": str(item.get("phonetic") or "").strip(),
                "part_of_speech": str(item.get("part_of_speech") or "").strip(),
                "translation": translation,
                "definition": str(item.get("definition") or translation).strip(),
                "example_target": str(item.get("example_target") or "").strip(),
                "example_native": str(item.get("example_native") or "").strip(),
                "is_verified": True,
                "source": "seed",
            })
    print(f"[Info] Loaded {len(rows)} clean entries from local CSV {csv_path.name}.")
    return rows


def load_from_stories() -> List[dict]:
    rows: List[dict] = []
    for story in STORY_ARCHIVE:
        for vocab in story.get("target_vocabulary", []):
            word = str(vocab.get("word") or "").strip().lower()
            meaning = str(vocab.get("turkish_meaning") or "").strip()
            if not is_clean_translation(word, meaning, "tr"):
                continue
            rows.append({
                "word": word,
                "context_key": "",
                "target_lang": "en",
                "native_lang": "tr",
                "lemma": word,
                "phonetic": str(vocab.get("phonetic") or "").strip(),
                "part_of_speech": "",
                "translation": meaning,
                "definition": meaning,
                "example_target": str(vocab.get("context_sentence") or "").strip(),
                "example_native": "",
                "is_verified": True,
                "source": "seed",
            })
    print(f"[Info] Loaded {len(rows)} verified entries from story_library.py.")
    return rows


def load_from_vocab_memory_pool() -> List[dict]:
    rows: List[dict] = []
    for raw_word, entry in MULTI_LANG_VOCAB.items():
        word = str(raw_word or "").strip().lower()
        if not word or not isinstance(entry, dict):
            continue
        phonetic = str(entry.get("phonetic") or "").strip()
        trans_map = entry.get("translations") if isinstance(entry.get("translations"), dict) else entry
        examples_map = entry.get("examples") if isinstance(entry.get("examples"), dict) else {}
        en_ex = str(examples_map.get("en") or "").strip()
        for lang in ("tr", "de", "es", "fr", "it", "ru"):
            tr_val = str(trans_map.get(lang) or "").strip()
            if not tr_val or not is_clean_translation(word, tr_val, lang):
                continue
            rows.append({
                "word": word,
                "context_key": "",
                "target_lang": "en",
                "native_lang": lang,
                "lemma": word,
                "phonetic": phonetic,
                "part_of_speech": "",
                "translation": tr_val,
                "definition": tr_val,
                "example_target": en_ex,
                "example_native": str(examples_map.get(lang) or "").strip(),
                "is_verified": True,
                "source": "seed",
            })
    print(f"[Info] Loaded {len(rows)} multi-language entries from vocab_memory_pool.py.")
    return rows


def batch_upsert(db, rows: List[dict], batch_size: int = BATCH_SIZE) -> int:
    total = len(rows)
    if total == 0:
        return 0
    saved = 0
    drop_lemma = False
    for start in range(0, total, batch_size):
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
                # Try smaller fallback chunks to avoid losing whole 500-row batch on one bad row
                print(f"[Warn] Batch {start}-{start + len(chunk)} failed ({exc}); retrying 50-row sub-batches...")
                for sub_start in range(0, len(chunk), 50):
                    sub = chunk[sub_start : sub_start + 50]
                    try:
                        db.table("dictionary_cache").upsert(
                            sub, on_conflict="word,target_lang,native_lang,context_key"
                        ).execute()
                        saved += len(sub)
                    except Exception as sub_exc:
                        print(f"[Error] Sub-batch {start + sub_start} failed: {sub_exc}")
        if (start // batch_size) % 4 == 0 or start + batch_size >= total:
            print(f"[Progress] {saved}/{total} rows upserted ...")
    return saved


def build_curated_override_rows() -> List[dict]:
    return [
        {
            "word": w,
            "context_key": "",
            "target_lang": "en",
            "native_lang": "tr",
            "lemma": w,
            "phonetic": "",
            "part_of_speech": "",
            "translation": m,
            "definition": m,
            "example_target": "",
            "example_native": "",
            "is_verified": True,
            "source": "seed",
        }
        for w, m in CURATED_CORE_OVERRIDES.items()
    ]


def build_deduped_seed_rows() -> List[dict]:
    # Lowest priority first so higher-priority curated entries overwrite raw dictionary entries
    merged: Dict[Tuple[str, str, str, str], dict] = {}

    def _put(row: dict) -> None:
        key = (row["word"], row["context_key"], row["target_lang"], row["native_lang"])
        merged[key] = row

    freq_words = fetch_top_english_words()
    for r in load_from_freedict(freq_words):
        _put(r)
    for r in load_from_local_csv():
        _put(r)
    for r in load_from_vocab_memory_pool():
        _put(r)
    for r in load_from_stories():
        _put(r)
    for r in build_curated_override_rows():
        _put(r)

    return list(merged.values())


def seed_custom_words(db, words: List[str], target_lang: str = "en", native_lang: str = "tr") -> None:
    """Optional Gemini AI fill for missing starter words (--with-ai)."""
    from app.services.ai_service import generate_single_card

    added = 0
    for raw_word in words:
        word = raw_word.strip().lower()
        if not word:
            continue
        existing = (
            db.table("dictionary_cache")
            .select("id")
            .eq("word", word)
            .eq("context_key", "")
            .eq("target_lang", target_lang)
            .eq("native_lang", native_lang)
            .limit(1)
            .execute()
        )
        if existing.data:
            print(f"[Skip] '{word}' ({target_lang}->{native_lang}) already cached.")
            continue
        try:
            card = generate_single_card(word, target_lang=target_lang, native_lang=native_lang)
            data = card.model_dump() if hasattr(card, "model_dump") else dict(card)
            meanings = data.get("meanings") or []
            translation = meanings[0].get("translation", "") if meanings else ""
            sentences = data.get("example_sentences") or []
            ex_target = sentences[0].get("target", "") if sentences else ""
            ex_native = sentences[0].get("native", "") if sentences else ""
            if not is_clean_translation(word, translation, native_lang):
                print(f"[Rejected] '{word}' -> '{translation}'")
                continue
            db.table("dictionary_cache").upsert(
                {
                    "word": word,
                    "context_key": "",
                    "target_lang": target_lang,
                    "native_lang": native_lang,
                    "lemma": word,
                    "phonetic": data.get("phonetic", ""),
                    "part_of_speech": meanings[0].get("part_of_speech", "") if meanings else "",
                    "translation": translation,
                    "definition": meanings[0].get("definition", translation) if meanings else translation,
                    "example_target": ex_target,
                    "example_native": ex_native,
                    "is_verified": False,
                    "source": "ai",
                },
                on_conflict="word,target_lang,native_lang,context_key",
            ).execute()
            added += 1
            print(f"[AI Added] '{word}' ({target_lang}->{native_lang}) -> '{translation}'")
            time.sleep(0.5)
        except Exception as exc:
            print(f"[Error] '{word}' ({target_lang}->{native_lang}): {exc}")
    print(f"[Done] AI added {added} entries for {target_lang}->{native_lang}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Batch seed Supabase dictionary_cache (zero Gemini quota).")
    parser.add_argument("--dry-run", action="store_true", help="Download, filter, and print stats only.")
    parser.add_argument("--with-ai", action="store_true", help="Also fill missing starter words via Gemini.")
    args = parser.parse_args()

    rows = build_deduped_seed_rows()
    print(f"\n[Summary] Total deduplicated clean rows ready for batch upsert: {len(rows)}")
    for sample in rows[:8]:
        print(f"  - ({sample['target_lang']}->{sample['native_lang']}) {sample['word']}: {sample['translation']}")

    if args.dry_run:
        raise SystemExit(0)

    db = get_write_db() or get_db()
    if db is None:
        print("ERROR: Supabase database client unavailable.")
        raise SystemExit(1)

    saved_count = batch_upsert(db, rows, batch_size=BATCH_SIZE)
    print(f"\n[Done] Batch upserted {saved_count}/{len(rows)} rows into dictionary_cache (batch_size={BATCH_SIZE}).")

    if args.with_ai:
        STARTER_WORDS = [
            "achieve", "allocate", "analyze", "benefit", "challenge",
            "consider", "create", "develop", "effective", "environment",
            "hang over", "shut down", "stand out", "hearing", "corridor",
        ]
        for lang in ("tr", "de", "es", "fr", "it", "ru"):
            seed_custom_words(db, STARTER_WORDS, target_lang="en", native_lang=lang)
