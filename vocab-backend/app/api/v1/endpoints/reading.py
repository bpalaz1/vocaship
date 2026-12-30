from fastapi import APIRouter, HTTPException, Request, status
from typing import List, Optional
import re
from app.schemas.reading import StoryGenerateRequest, StoryResponse, TextAnalyzeRequest
from app.services.ai_service import async_generate_reading_story, async_analyze_reading_text
from app.services.story_library import STORY_ARCHIVE, get_preset_story
from app.services.quota_service import check_and_consume_quota

router = APIRouter(prefix="/reading", tags=["Reading & Stories"])

@router.get("/library", response_model=List[StoryResponse])
async def get_library_stories():
    """Tüm ücretsiz hazır hikaye arşivini listeler."""
    return STORY_ARCHIVE

def _describe_gemini_exception(err: Exception) -> str:
    """Sunucu logları için Gemini istisna türünü ve durum kodunu okunabilir biçimde özetler."""
    msg = str(err)
    lower = msg.lower()
    if "timeout" in lower or "timed out" in lower or type(err).__name__ == "TimeoutError":
        tag = "TIMEOUT"
    elif "429" in msg or "quota" in lower or "resource_exhausted" in lower:
        tag = "QUOTA_429"
    elif "400" in msg or "403" in msg or "api_key" in lower or "permission" in lower:
        tag = "AUTH_400_403"
    elif "404" in msg or "not_found" in lower or "not found" in lower:
        tag = "MODEL_NOT_FOUND_404"
    else:
        tag = type(err).__name__.upper()
    return f"{tag} ({type(err).__name__}): {msg[:500]}"


def _build_dynamic_story_fallback(
    level: str = "Intermediate",
    topic: Optional[str] = None,
    target_words: Optional[List[str]] = None,
    length_words: int = 250,
) -> dict:
    """Gemini geçici olarak yanıt veremediğinde konu, seviye ve hedef kelimelere göre dinamik yerel hikaye üretir."""
    clean_level = (level or "Intermediate").strip()
    clean_topic = (topic or "Everyday Discovery & Practical Problem Solving").strip()
    cleaned_words: List[str] = []
    for raw in (target_words or []):
        w = str(raw).strip()
        if w and w.lower() not in {x.lower() for x in cleaned_words}:
            cleaned_words.append(w)

    default_words = ["resilience", "perspective", "insight", "collaborate"]
    active_words = cleaned_words[:8] if cleaned_words else default_words

    w0 = active_words[0]
    w1 = active_words[1] if len(active_words) > 1 else w0
    w2 = active_words[2] if len(active_words) > 2 else w1

    remaining_sentences: List[str] = []
    for extra in active_words[3:]:
        remaining_sentences.append(
            f'As the work around {clean_topic} progressed, applying the idea of "{extra}" helped Maya turn an unexpected obstacle into a clear milestone.'
        )
    extra_block = " ".join(remaining_sentences)

    if clean_level.lower() in ("beginner", "elementary", "a1", "a2"):
        p1 = (
            f"Maya was excited to explore {clean_topic}. Early on Tuesday morning, she opened her notebook "
            f"and wrote down her main goal, hoping that {w0} would guide every step of her day."
        )
        p2 = (
            f"At first, the task felt challenging because many small details were unclear. However, her friend Leo "
            f"visited the studio and reminded her how {w1} makes difficult ideas much easier to understand. "
            f"Together, they reviewed the notes calmly and noticed the value of {w2} in real situations."
        )
        p3 = (
            f"{extra_block + ' ' if extra_block else ''}"
            f"By late afternoon, Maya finished her plan on {clean_topic} with confidence. She realized that steady curiosity "
            f"and practicing words like {w0} and {w1} in real life always bring lasting progress."
        )
    elif clean_level.lower() in ("advanced", "c1", "c2"):
        p1 = (
            f"Throughout the autumn symposium on {clean_topic}, Dr. Elena Vance noticed that most conventional frameworks "
            f"overlooked subtle human dynamics. Determined to challenge that assumption, she anchored her opening brief "
            f"around {w0}, framing it not merely as theory but as a practical lens for complex decisions."
        )
        p2 = (
            f"During the afternoon roundtable, conflicting evidence threatened to stall the team's momentum. "
            f"Rather than retreating to rigid protocols, Elena demonstrated how {w1} could reconcile competing priorities "
            f"while preserving analytical rigor. Her colleague Tariq built upon that insight, emphasizing that sustainable "
            f"progress in {clean_topic} depends equally on {w2} and disciplined observation."
        )
        p3 = (
            f"{extra_block + ' ' if extra_block else ''}"
            f"When the final dossier was published the following week, readers praised its clarity and depth. "
            f"The project proved that even amid tight constraints, thoughtful synthesis turns {w0} into lasting impact."
        )
    else:
        p1 = (
            f"When Deniz joined the new initiative focused on {clean_topic}, the team was racing against an ambitious Friday deadline. "
            f"Instead of rushing blindly into meetings, Deniz paused to examine the core challenge and realized that {w0} "
            f"was the missing piece connecting their research to real-world results."
        )
        p2 = (
            f"Midway through the week, a sudden technical setback forced everyone to rethink their original timeline. "
            f"With calm focus, Deniz showed her teammates how {w1} could simplify the workflow without sacrificing quality. "
            f"Their mentor later pointed out that combining {w2} with open communication had saved days of unnecessary rework."
        )
        p3 = (
            f"{extra_block + ' ' if extra_block else ''}"
            f"By Friday evening, the presentation on {clean_topic} exceeded expectations. Walking home under the city lights, "
            f"Deniz smiled, knowing that practicing {w0}, {w1}, and {w2} in authentic moments had made all the difference."
        )

    paragraphs = [p1, p2, p3]
    content = "\n\n".join(paragraphs)
    all_sentences = [s.strip() + "." for p in paragraphs for s in p.split(". ") if s.strip()]

    target_vocabulary = []
    try:
        from app.api.v1.endpoints.ai import lookup_dictionary_cache
        from app.core.database import get_db as _get_dict_db
        _dict_db = _get_dict_db()
    except Exception:
        lookup_dictionary_cache = None
        _dict_db = None

    for idx, word in enumerate(active_words[:6]):
        matched_sentence = next(
            (s.rstrip("..") + "." if not s.endswith(".") else s for s in all_sentences if word.lower() in s.lower()),
            f"In the context of {clean_topic}, '{word}' plays an essential role in the story."
        )
        cached_entry = (
            lookup_dictionary_cache(_dict_db, word, "en", "tr")
            if lookup_dictionary_cache is not None
            else None
        )
        target_vocabulary.append({
            "word": word,
            "phonetic": (cached_entry or {}).get("phonetic") or "",
            "turkish_meaning": (cached_entry or {}).get("translation") or f"Hedef kelime #{idx + 1} ({clean_topic} bağlamında)",
            "context_sentence": matched_sentence.replace("..", "."),
        })

    comprehension_questions = [
        {
            "question": f"What is the central theme explored in this {clean_level} reading passage?",
            "options": [
                clean_topic,
                "An abandoned museum in the Arctic Circle",
                "Ancient maritime trade routes in the Pacific",
                "A fictional tournament without any dialogue",
            ],
            "correct_answer_index": 0,
        },
        {
            "question": f'How did focusing on "{w1}" help when an obstacle appeared in the story?',
            "options": [
                "It caused the team to cancel the entire project.",
                "It helped clarify the situation and keep progress moving forward.",
                "It replaced all written notes with random guesses.",
                "It forced everyone to ignore the original goal.",
            ],
            "correct_answer_index": 1,
        },
        {
            "question": f'Which key concept served as a turning point alongside "{w0}" in the passage?',
            "options": [
                "Avoiding communication until next year",
                "Postponing every decision indefinitely",
                f'Applying "{w2}" thoughtfully in context',
                "Removing all planning from the workflow",
            ],
            "correct_answer_index": 2,
        },
    ]

    return {
        "title": f"{clean_topic}: Contextual Practice",
        "level": clean_level,
        "topic": clean_topic,
        "content": content,
        "target_vocabulary": target_vocabulary,
        "comprehension_questions": comprehension_questions,
        "source": "fallback",
    }


@router.post("/generate", response_model=StoryResponse)
async def create_story(payload: StoryGenerateRequest, request: Request):
    """
    1. Kullanıcı özel bir konu veya hedef kelime istemediyse: Hazır havuzdan anında döner ($0, sıfır kota).
    2. Özel bir konu/kelime yazdıysa veya hazır havuz yetersizse: Gemini asenkron çağrı mimarisi devreye girer;
       kota/zaman aşımı durumunda seçilen konu ve seviyeye uygun dinamik yerel hikaye döner.
    """
    has_custom_request = bool(payload.target_words or (payload.topic and payload.topic not in ["Daily Life", "Mystery", "Science & Philosophy", "General Interest"]))

    # Hazır havuz kontrolü (Özel kelime veya konu belirtilmemişse anında getir)
    if not has_custom_request:
        preset = get_preset_story(payload.level)
        if preset:
            return {**preset, "source": "preset"}

    check_and_consume_quota(request, "ai_story")

    # Özel istekler için Gemini'ye asenkron git
    try:
        story_data = await async_generate_reading_story(
            level=payload.level,
            topic=payload.topic,
            target_words=payload.target_words,
            length_words=payload.length_words or 250
        )
        if not story_data or not isinstance(story_data, dict) or not story_data.get("content"):
            raise ValueError("Yapay zekâ boş hikaye yanıtı döndürdü.")
        story_data.setdefault("source", "ai")
        return story_data
    except HTTPException:
        raise
    except Exception as e:
        print(f"[Reading Hikaye Gemini Hatası -> Dinamik Yedek Aktif] {_describe_gemini_exception(e)}")
        return _build_dynamic_story_fallback(
            level=payload.level,
            topic=payload.topic,
            target_words=payload.target_words,
            length_words=payload.length_words or 250,
        )


def _build_english_text_fallback(title: str, content: str) -> dict:
    """AI servisi yanıt veremediğinde metnin kendi cümle ve kelimelerinden İngilizce anlama soruları üretir."""
    clean_content = (content or "").strip()
    clean_title = (title or "").strip() or "Custom Reading Passage"
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", clean_content) if len(s.strip()) > 15]
    first_sentence = sentences[0] if sentences else clean_content[:140]
    detail_sentence = sentences[1] if len(sentences) > 1 else first_sentence

    raw_words = re.findall(r"\b[a-zA-Z]{6,}\b", clean_content)
    seen = set()
    keywords: List[str] = []
    for w in raw_words:
        lw = w.lower()
        if lw not in seen:
            seen.add(lw)
            keywords.append(lw)
        if len(keywords) >= 5:
            break

    key_word = keywords[0] if keywords else "context"
    snippet_first = (first_sentence[:110] + "...") if len(first_sentence) > 110 else first_sentence
    snippet_detail = (detail_sentence[:110] + "...") if len(detail_sentence) > 110 else detail_sentence

    questions = [
        {
            "question": "What is the main focus of this passage?",
            "options": [
                f"It explores the key idea introduced in: \"{snippet_first}\"",
                "It provides a fictional dialogue unrelated to the title.",
                "It lists only mathematical equations without explanation.",
                "It argues against reading comprehension exercises.",
            ],
            "correct_answer_index": 0,
        },
        {
            "question": "Which statement is directly supported by the passage?",
            "options": [
                "The passage avoids mentioning any specific details.",
                f"The text states: \"{snippet_detail}\"",
                "The author concludes that the topic has no relevance.",
                "None of the ideas in the text are connected.",
            ],
            "correct_answer_index": 1,
        },
        {
            "question": "Which of the following key terms appears in the passage?",
            "options": [
                "photosynthesis" if key_word != "photosynthesis" else "astronomy",
                "microprocessor" if key_word != "microprocessor" else "typography",
                key_word,
                "archaeology" if key_word != "archaeology" else "meteorology",
            ],
            "correct_answer_index": 2,
        },
    ]

    return {
        "title": clean_title,
        "level": "Intermediate",
        "topic": "Custom Analysis",
        "content": clean_content,
        "target_vocabulary": [
            {
                "word": w,
                "phonetic": "",
                "turkish_meaning": "Detay görmek için tıklayın",
                "context_sentence": first_sentence,
            }
            for w in keywords[:4]
        ],
        "comprehension_questions": questions,
    }


@router.post("/analyze", response_model=StoryResponse)
async def analyze_custom_text(payload: TextAnalyzeRequest, request: Request):
    """Yapıştırılan özel metni analiz eder; 3 adet İngilizce anlama sorusu ve hedef kelimeler döner."""
    check_and_consume_quota(request, "text")
    try:
        result = await async_analyze_reading_text(
            title=payload.title or "Custom Reading Passage",
            content=payload.content,
        )
        if result and isinstance(result, dict) and result.get("comprehension_questions"):
            return result
    except Exception as e:
        print(f"[Reading Analyze Fallback]: {e}")

    return _build_english_text_fallback(payload.title or "Custom Reading Passage", payload.content)