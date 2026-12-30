import os
import sys
import time
from dotenv import load_dotenv

# vocab-backend kök dizinini path'e ekle
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
load_dotenv()

from app.core.database import get_write_db, get_db
from app.services.story_library import STORY_ARCHIVE
from app.services.ai_service import generate_single_card


def is_clean_translation(word: str, translation: str) -> bool:
    t = (translation or "").strip()
    if not t:
        return False
    if "..." in t or "…" in t:
        return False
    if t.startswith(('"', "'", "“", "”")) or t.endswith(('"', "'", "“", "”")):
        return False
    if t.lower() == word.strip().lower():
        return False
    if len(t) > 80:
        return False
    return True


def upsert_entry(db, row: dict):
    candidate = dict(row)
    try:
        db.table("dictionary_cache").upsert(
            candidate, on_conflict="word,target_lang,native_lang,context_key"
        ).execute()
    except Exception as exc:
        err_s = str(exc).lower()
        if "lemma" in err_s and "lemma" in candidate:
            candidate.pop("lemma", None)
            db.table("dictionary_cache").upsert(
                candidate, on_conflict="word,target_lang,native_lang,context_key"
            ).execute()
        else:
            raise


def seed_from_stories(db):
    """Hazır hikaye kütüphanesindeki (story_library.py) doğrulanmış kelimeleri AI kotası harcamadan ekler."""
    count = 0
    for story in STORY_ARCHIVE:
        for vocab in story.get("target_vocabulary", []):
            word = vocab.get("word", "").strip().lower()
            meaning = vocab.get("turkish_meaning", "").strip()
            if not is_clean_translation(word, meaning):
                continue

            row = {
                "word": word,
                "context_key": "",
                "target_lang": "en",
                "native_lang": "tr",
                "lemma": word,
                "phonetic": vocab.get("phonetic", ""),
                "part_of_speech": "",
                "translation": meaning,
                "definition": meaning,
                "example_target": vocab.get("context_sentence", ""),
                "example_native": "",
                "is_verified": True,
                "source": "seed",
            }
            upsert_entry(db, row)
            count += 1
    print(f"[Tamam] story_library.py üzerinden {count} kelime yüklendi.")


def seed_custom_words(db, words: list[str], target_lang: str = "en", native_lang: str = "tr"):
    """Ek kelime listesini Gemini ile üretip kalite filtresinden geçirerek ekler."""
    added = 0
    for raw_word in words:
        word = raw_word.strip().lower()
        if not word:
            continue

        # Zaten varsa tekrar AI'ya gitme (kota ve zaman tasarrufu)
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
            print(f"[Atlandı] '{word}' zaten kayıtlı.")
            continue

        try:
            card = generate_single_card(word, target_lang=target_lang, native_lang=native_lang)
            data = card.model_dump() if hasattr(card, "model_dump") else dict(card)
            meanings = data.get("meanings") or []
            translation = meanings[0].get("translation", "") if meanings else ""
            sentences = data.get("example_sentences") or []
            ex_target = sentences[0].get("target", "") if sentences else ""
            ex_native = sentences[0].get("native", "") if sentences else ""

            if not is_clean_translation(word, translation):
                print(f"[Reddedildi] '{word}' -> '{translation}'")
                continue

            upsert_entry(db, {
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
            })
            added += 1
            print(f"[Eklendi] '{word}' -> '{translation}'")
            time.sleep(0.5)  # Rate-limit (429) yememek için kısa bekleme
        except Exception as e:
            print(f"[Hata] '{word}': {e}")

    print(f"[Tamam] Ek listeden {added} yeni kelime eklendi.")


if __name__ == "__main__":
    db = get_write_db() or get_db()
    seed_from_stories(db)  # story_library içindeki TR karşılıkları ekler

    STARTER_WORDS = [
        "achieve", "allocate", "analyze", "benefit", "challenge",
        "consider", "create", "develop", "effective", "environment",
        "hang over", "shut down", "stand out", "hearing", "corridor",
    ]

    # Öğrenilen dil (en) -> Diğer tüm arayüz dilleri
    UI_LANGS = ["tr", "de", "es", "fr", "it", "ru"]

    for lang in UI_LANGS:
        print(f"\n--- en -> {lang} yükleniyor ---")
        seed_custom_words(db, STARTER_WORDS, target_lang="en", native_lang=lang)
