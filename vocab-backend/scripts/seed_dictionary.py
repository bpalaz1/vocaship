"""
Preload verified core words and story_library.py target vocabulary
into the shared Supabase `dictionary_cache` table.

Usage:
    python scripts/seed_dictionary.py --dry-run
    python scripts/seed_dictionary.py
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from dotenv import load_dotenv

load_dotenv(ROOT_DIR / ".env")

from app.core.database import get_write_db
from app.services.story_library import STORY_ARCHIVE
from app.api.v1.endpoints.ai import (
    _is_clean_for_dictionary_cache,
    upsert_dictionary_cache,
)

CORE_ENTRIES = [
    ("resilient", "/rɪˈzɪl.jənt/", "dirençli, dayanıklı", "Her team remained resilient throughout the project."),
    ("curious", "/ˈkjʊə.ri.əs/", "meraklı", "The curious student asked thoughtful questions."),
    ("generous", "/ˈdʒen.ər.əs/", "cömert", "She was generous with her time and advice."),
    ("hang over", "/hæŋ ˈoʊ.vər/", "üzerinde asılı durmak, gölge düşürmek", "The storm clouds seemed to hang over the quiet town."),
    ("peaceful", "/ˈpiːs.fəl/", "huzurlu, sakin", "They enjoyed a peaceful evening by the lake."),
    ("welcoming", "/ˈwel.kəm.ɪŋ/", "misafirperver, sıcak", "Our neighbors gave us a welcoming smile."),
    ("introduce", "/ˌɪn.trəˈdjuːs/", "tanıtmak, tanıştırmak", "Let me introduce you to our new colleague."),
    ("neighbor", "/ˈneɪ.bər/", "komşu", "Our neighbor brought fresh bread in the morning."),
]


def collect_seed_rows() -> list[dict]:
    rows: dict[str, dict] = {}

    for story in STORY_ARCHIVE:
        for vocab in story.get("target_vocabulary") or []:
            word = str(vocab.get("word") or "").strip().lower()
            meaning = str(vocab.get("turkish_meaning") or "").strip()
            if not word or not _is_clean_for_dictionary_cache(meaning, word, "en", "tr"):
                continue
            rows[word] = {
                "word": word,
                "target_lang": "en",
                "native_lang": "tr",
                "phonetic": str(vocab.get("phonetic") or "").strip(),
                "translation": meaning,
                "definition": meaning,
                "example_target": str(vocab.get("context_sentence") or "").strip(),
                "example_native": "",
                "source": "seed",
                "is_verified": True,
            }

    for word, phonetic, meaning, example in CORE_ENTRIES:
        norm = word.strip().lower()
        if not _is_clean_for_dictionary_cache(meaning, norm, "en", "tr"):
            continue
        rows.setdefault(
            norm,
            {
                "word": norm,
                "target_lang": "en",
                "native_lang": "tr",
                "phonetic": phonetic,
                "translation": meaning,
                "definition": meaning,
                "example_target": example,
                "example_native": "",
                "source": "seed",
                "is_verified": True,
            },
        )

    return list(rows.values())


def main() -> int:
    parser = argparse.ArgumentParser(description="Seed Supabase dictionary_cache table.")
    parser.add_argument("--dry-run", action="store_true", help="Print count without writing to DB.")
    args = parser.parse_args()

    entries = collect_seed_rows()
    print(f"Collected {len(entries)} clean verified dictionary entries.")

    if args.dry_run:
        for sample in entries[:5]:
            print(f"  - {sample['word']}: {sample['translation']}")
        return 0

    db = get_write_db()
    if db is None:
        print("ERROR: Database client unavailable. Check SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY.")
        return 1

    saved = 0
    for entry in entries:
        ok = upsert_dictionary_cache(db, **entry)
        if ok:
            saved += 1

    print(f"Seeded {saved}/{len(entries)} entries into dictionary_cache.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
