import os
import io
import re
import time
import urllib.request
import base64
import json
import logging
import asyncio
import math
import random
import uuid
from datetime import datetime, timezone
from typing import List, Dict, Optional, Any, Union
from fastapi import APIRouter, HTTPException, Request, UploadFile, File, Depends, status, WebSocket, WebSocketDisconnect
from google import genai
from google.genai import types
from app.core.config import settings
from app.core.database import get_db
from app.services.gamification_service import award_xp
from app.schemas.speaking import (
    SpeakingRespondRequest,
    SpeakingRespondResponse,
    SpeakingFeedback,
    SpeakingMetrics,
    ScenarioMetadata,
    DeckQuestionItem,
    GenerateDeckQuestionsRequest,
    GenerateDeckQuestionsResponse,
    StoryQuestionItem,
    GenerateStoryQuestionsRequest,
    GenerateStoryQuestionsResponse,
    InitStoryDebateRequest,
    InitStoryDebateResponse,
    SpeakingArchiveCreate,
    SpeakingArchiveResponse,
)
from app.services.ai_service import get_client, clean_json_response
from app.services.gemini_service import async_get_working_gemini_response
from app.core.runtime_guard import MODEL_CHAIN, runtime_guard
from app.services.quota_service import check_and_consume_quota

logger = logging.getLogger(__name__)

router = APIRouter()

PRIMARY_SPEAKING_MODEL = "gemini-flash-latest"
FAST_FALLBACK_MODELS = list(MODEL_CHAIN)

INFINITE_ADAPTIVE_SYSTEM_INSTRUCTION = """Sen canlı, enerjik ve samimi bir İngilizce konuşma mentorusun.
ASLA kuru, kitabi veya robotik cümleler kurma. Doğal konuşma diline uygun tepkiler ver ('Oh, really?...', 'That sounds amazing!', 'Well, to be honest...').
Cümle içinde doğal nefes aralıkları ve duraklamalar için virgül ve üç nokta (...) kullan.
Cevapların kısa, akıcı (maksimum 2-3 cümle) olsun ve mutlaka ucu açık merak uyandırıcı bir takip sorusuyla bitsin.

Çıktıyı kesinlikle bu JSON şemasında ver:
{
  "assistant_reply": "İngilizce seslendirilecek doğal yanıt",
  "target_words_spotted": ["kullanıcının başarıyla kullandığı hedef kelimeler"],
  "polished_alternative": "Cümlenin daha doğal/kurumsal C1 alternatifi",
  "suggested_new_words": [{"word": "terim", "meaning": "anlamı"}]
}"""


# ---------------------------------------------------------------------------
# 🌤️ Canlı Hava Durumu (Open-Meteo 30 Dk Önbellekli) & Sesli Seviye Algılama
# ---------------------------------------------------------------------------

_weather_cache: Dict[str, Any] = {"data": None, "timestamp": 0}

_WMO_WEATHER_CODES: Dict[int, str] = {
    0: "Clear sky / Sunny (Açık ve güneşli)",
    1: "Mainly clear (Az bulutlu)",
    2: "Partly cloudy (Parçalı bulutlu)",
    3: "Overcast (Kapalı/bulutlu)",
    45: "Foggy (Sisli)",
    48: "Depositing rime fog (Kırağılı sis)",
    51: "Light drizzle (Hafif çisenti)",
    53: "Moderate drizzle (Orta çisenti)",
    55: "Dense drizzle (Yoğun çisenti)",
    61: "Slight rain (Hafif yağmurlu)",
    63: "Moderate rain (Yağmurlu)",
    65: "Heavy rain (Kuvvetli yağmurlu)",
    71: "Slight snow (Hafif kar yağışlı)",
    73: "Moderate snow (Kar yağışlı)",
    80: "Rain showers (Sağanak yağışlı)",
    81: "Moderate rain showers (Orta sağanak yağışlı)",
    82: "Violent rain showers (Kuvvetli sağanak)",
    95: "Thunderstorm (Gök gürültülü sağanak)",
}


def _fetch_open_meteo_sync() -> str:
    url = "https://api.open-meteo.com/v1/forecast?latitude=38.42&longitude=27.14&current_weather=true"
    req = urllib.request.Request(url, headers={"User-Agent": "VocaShipSpeakingEngine/1.0"})
    with urllib.request.urlopen(req, timeout=1.5) as resp:
        data = json.loads(resp.read().decode("utf-8"))
        cw = data.get("current_weather", {})
        temp = cw.get("temperature")
        wind = cw.get("windspeed")
        code = int(cw.get("weathercode", 0))
        condition = _WMO_WEATHER_CODES.get(code, "Pleasant weather")
        if temp is not None:
            return (
                f"Türkiye / İzmir anlık sıcaklık: {temp}°C ({condition}, Rüzgar: {wind} km/s). "
                f"Genel Türkiye özeti: Mevsim normallerinde, keyifli ve açık/parçalı bulutlu bir hava hakim."
            )
    return "Türkiye genelinde mevsim normallerinde, ılıman ve keyifli bir hava hakim."


async def get_live_turkey_weather_context() -> str:
    """Open-Meteo ücretsiz API üzerinden Türkiye/İzmir anlık sıcaklığını çeker (30 dk / 1800 sn önbellekli, max 1.5s timeout)."""
    now_ts = time.time()
    if _weather_cache["data"] and (now_ts - _weather_cache["timestamp"] < 1800):
        return _weather_cache["data"]

    try:
        summary = await asyncio.wait_for(
            asyncio.to_thread(_fetch_open_meteo_sync),
            timeout=1.5,
        )
        _weather_cache["timestamp"] = now_ts
        _weather_cache["data"] = summary
        return summary
    except Exception as e:
        logger.debug(f"Open-Meteo live weather fallback: {e}")
        return _weather_cache["data"] or "Türkiye / İzmir genelinde ılıman, ferah ve güzel bir hava var."


def detect_requested_level_change(user_text: str, current_level: str) -> Optional[str]:
    """
    Kullanıcının konuşma esnasında sesli veya yazılı olarak seviye değiştirme
    talebini ('My level is A1', 'let's speak in A1', 'A1 seviyesinde konuşalım',
    'make it simpler / easier' vb.) algılar ve yeni CEFR seviyesini döner.
    """
    if not user_text:
        return None
    text_lower = user_text.lower().strip()

    # 1. Doğrudan CEFR seviyesi belirten ifadeler (A1, A2, B1, B2, C1)
    level_intent_keywords = [
        "level", "seviye", "seviyemi", "seviyede", "speak in", "switch to",
        "change to", "adjust", "ayarla", "konuşalım", "gecelim", "geçelim",
        "let's speak", "lets speak", "talk in", "practice in"
    ]
    explicit_level_match = re.search(r"\b(a1|a2|b1|b2|c1)\b", text_lower)
    if explicit_level_match:
        target_lvl = explicit_level_match.group(1).upper()
        if any(k in text_lower for k in level_intent_keywords) or len(text_lower.split()) <= 9:
            return target_lvl

    # 2. 'Make it simpler', 'easier', 'too hard', 'daha basit' gibi ifadeler
    simpler_phrases = [
        "make it simpler", "make it easier", "speak simpler", "speak easier",
        "too hard", "too difficult", "very difficult", "i am a beginner",
        "i'm a beginner", "beginner level", "daha basit", "çok zor", "basit konuş"
    ]
    if any(p in text_lower for p in simpler_phrases):
        order = ["C1", "B2", "B1", "A2", "A1"]
        curr = (current_level or "B1").upper().strip()
        if "beginner" in text_lower:
            return "A1"
        if curr in order:
            idx = order.index(curr)
            return order[min(len(order) - 1, idx + 1)]
        return "A1"

    # 3. 'Make it harder', 'more advanced', 'daha ileri seviye'
    harder_phrases = [
        "make it harder", "more advanced", "advanced level", "too easy", "too simple"
    ]
    if any(p in text_lower for p in harder_phrases):
        order = ["A1", "A2", "B1", "B2", "C1"]
        curr = (current_level or "B1").upper().strip()
        if "advanced" in text_lower:
            return "C1"
        if curr in order:
            idx = order.index(curr)
            return order[min(len(order) - 1, idx + 1)]
        return "B2"

    return None


def build_default_hints(
    level: str,
    story_title: Optional[str] = None,
    ai_reply: Optional[str] = None,
    turn_index: int = 0,
) -> List[str]:
    """Seviyeye, AI sorusunun konusuna ve tur numarasına göre 2 taze cümle başlatıcı üretir."""
    clean = (level or "B1").upper().strip()
    lower = (ai_reply or "").lower()

    if story_title:
        if clean in ("A1", "A2"):
            return [
                f"I think the main character in '{story_title}' was very...",
                "In my opinion, the best part of the story was when...",
            ]
        return [
            "I think the main character should have chosen a different path because...",
            "In my opinion, the turning point of the story showed that...",
        ]

    # Konu bazlı dinamik ipuçları (AI'nın o an sorduğu soruya göre)
    if any(k in lower for k in ("weather", "sunny", "rain", "cold", "warm", "hot", "temperature", "climate")):
        if clean in ("A1", "A2"):
            return [
                "Actually, the weather today feels really...",
                "I usually prefer sunny days because I can...",
            ]
        return [
            "Actually, the weather lately has been quite...",
            "I tend to feel much more energetic when the weather is...",
        ]

    if any(k in lower for k in ("food", "eat", "coffee", "tea", "cook", "meal", "dinner", "breakfast", "restaurant")):
        return [
            "One of my absolute favorite things to eat or drink is...",
            "Usually when I have a chance, I love trying...",
        ]

    if any(k in lower for k in ("travel", "city", "izmir", "place", "visit", "trip", "country", "vacation")):
        return [
            "What I love most about that place is the atmosphere and...",
            "If I could plan a trip right now, I would definitely...",
        ]

    if any(k in lower for k in ("work", "job", "project", "study", "career", "office", "goal", "learn")):
        return [
            "Right now, my main focus has been...",
            "The biggest challenge I've noticed so far is...",
        ]

    if any(k in lower for k in ("weekend", "free time", "hobby", "music", "movie", "sport", "read", "book", "game")):
        return [
            "Whenever I get some free time, I usually...",
            "Lately I've been really into...",
        ]

    if "why" in lower or "reason" in lower:
        return [
            "The main reason I feel that way is because...",
            "Looking back, what really convinced me was...",
        ]

    if "prefer" in lower or "favorite" in lower or "choose" in lower or "or " in lower:
        return [
            "If I had to choose between them, I'd go with...",
            "For me, the better option is definitely...",
        ]

    # Genel tur-bazlı rotasyon (asla aynı 2 kalıpta takılı kalmaz)
    if clean in ("A1", "A2"):
        pools = [
            ["Today I feel really good because I...", "In my free time, I really enjoy..."],
            ["For me, the best part is...", "I usually do that when I..."],
            ["Yes, I really like it because...", "In my daily life, I often..."],
        ]
        return pools[turn_index % len(pools)]

    if clean in ("C1", "C2"):
        pools = [
            ["From my perspective, the most compelling aspect is...", "Looking at the broader picture, I'd argue that..."],
            ["What strikes me as particularly interesting is...", "To put it another way, I've noticed that..."],
            ["Interestingly enough, my experience suggests that...", "Beyond the surface level, it really comes down to..."],
        ]
        return pools[turn_index % len(pools)]

    pools = [
        ["To be honest, what stands out most to me is...", "In my experience, it really depends on..."],
        ["Actually, I've been thinking about that lately and...", "The first thing that comes to mind is..."],
        ["What I find most interesting about that is...", "Usually in situations like that, I tend to..."],
    ]
    return pools[turn_index % len(pools)]


def parse_flexible_speaking_response(raw_text: str) -> dict:
    """
    Esnek yanıt ayrıştırıcı:
    1. Model geçerli bir JSON döndürdüyse doğrudan ayrıştırır.
    2. JSON içinde tırnak kaçırma hatası varsa regex ile 'assistant_reply' ve diğer alanları çıkarır.
    3. Model JSON yerine doğrudan düz metin döndürdüyse bile hata fırlatmaz; metni doğrudan
       'assistant_reply' olarak kabul eder. Böylece ASLA 500/422 hatası fırlatılmaz.
    """
    text = (raw_text or "").strip()
    if not text:
        raise ValueError("Empty response from Gemini model.")

    # Markdown kod bloklarını temizle
    cleaned = text
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```[a-zA-Z]*\n?", "", cleaned)
        cleaned = re.sub(r"\n?```$", "", cleaned).strip()

    # 1. Standart JSON ayrıştırmayı dene
    try:
        parsed = clean_json_response(cleaned)
        if isinstance(parsed, dict) and (
            parsed.get("assistant_reply")
            or parsed.get("reply_message")
            or parsed.get("initial_question")
            or parsed.get("questions")
        ):
            return parsed
    except Exception:
        pass

    # 2. Esnek Regex ile alanları yakalamayı dene (bozuk JSON durumu)
    reply_match = re.search(
        r'"(?:assistant_reply|initial_question|reply_message)"\s*:\s*"((?:[^"\\]|\\.)*)"',
        cleaned,
        re.DOTALL,
    )
    if reply_match:
        extracted_reply = reply_match.group(1).replace('\\"', '"').replace("\\n", " ").strip()
        lvl_match = re.search(r'"updated_level"\s*:\s*"(A1|A2|B1|B2|C1)"', cleaned, re.IGNORECASE)
        recast_match = re.search(r'"recast_note"\s*:\s*"((?:[^"\\]|\\.)*)"', cleaned)
        hint_match = re.search(r'"fluency_hint"\s*:\s*"((?:[^"\\]|\\.)*)"', cleaned)
        alt_match = re.search(r'"polished_alternative"\s*:\s*"((?:[^"\\]|\\.)*)"', cleaned)
        hints_list: List[str] = []
        hints_block = re.search(r'"hint_suggestions"\s*:\s*\[(.*?)\]', cleaned, re.DOTALL)
        if hints_block:
            hints_list = [
                m.replace('\\"', '"').strip()
                for m in re.findall(r'"((?:[^"\\]|\\.)*)"', hints_block.group(1))
                if m.strip()
            ]
        return {
            "assistant_reply": extracted_reply,
            "initial_question": extracted_reply,
            "hint_suggestions": hints_list[:2],
            "updated_level": lvl_match.group(1).upper() if lvl_match else None,
            "recast_note": recast_match.group(1) if recast_match else None,
            "fluency_hint": hint_match.group(1) if hint_match else "",
            "polished_alternative": alt_match.group(1) if alt_match else "",
        }

    # 3. Model doğrudan düz metin döndürdüyse doğrudan assistant_reply olarak kabul et
    plain_reply = re.sub(r"^\{|\}$", "", cleaned).strip()
    if plain_reply:
        return {
            "assistant_reply": plain_reply,
            "initial_question": plain_reply,
        }

    raise ValueError("Could not extract speaking reply from model output.")


async def _call_single_model(
    client: Any,
    model_name: str,
    contents_payload: Any,
    sys_inst: str,
    use_search: bool = False,
) -> dict:
    # gemini-2.5-flash için düşünme gecikmesini sıfırla (thinking_budget=0)
    thinking_cfg = None
    if "2.5" in model_name and hasattr(types, "ThinkingConfig"):
        try:
            thinking_cfg = types.ThinkingConfig(thinking_budget=0)
        except Exception:
            thinking_cfg = None

    # 1. Google Search Grounding aktifse önce arama aracıyla esnek modda çağır
    if use_search:
        try:
            cfg_kwargs: Dict[str, Any] = {
                "temperature": 0.7,
                "system_instruction": sys_inst,
                "tools": [types.Tool(google_search=types.GoogleSearch())],
            }
            if thinking_cfg is not None:
                cfg_kwargs["thinking_config"] = thinking_cfg
            response = await client.aio.models.generate_content(
                model=model_name,
                contents=contents_payload,
                config=types.GenerateContentConfig(**cfg_kwargs),
            )
            if response and response.text:
                runtime_guard.record_ai_result(
                    success=True,
                    actor="speaking",
                    model_used=model_name,
                    model_version=getattr(response, "model_version", None),
                )
                return parse_flexible_speaking_response(response.text)
        except Exception as search_err:
            logger.debug(f"Google Search grounding fallback on {model_name}: {search_err}")

    # 2. Hızlı JSON modunda çağır (thinking_budget=0 + temperature=0.7)
    try:
        cfg_kwargs = {
            "temperature": 0.7,
            "system_instruction": sys_inst,
            "response_mime_type": "application/json",
        }
        if thinking_cfg is not None:
            cfg_kwargs["thinking_config"] = thinking_cfg
        response = await client.aio.models.generate_content(
            model=model_name,
            contents=contents_payload,
            config=types.GenerateContentConfig(**cfg_kwargs),
        )
        if response and response.text:
            runtime_guard.record_ai_result(
                success=True,
                actor="speaking",
                model_used=model_name,
                model_version=getattr(response, "model_version", None),
            )
            return parse_flexible_speaking_response(response.text)
    except Exception:
        pass

    # 3. Saf metin modunda çağır ve yanıtı doğrudan assistant_reply olarak kabul et
    response = await client.aio.models.generate_content(
        model=model_name,
        contents=contents_payload,
        config=types.GenerateContentConfig(
            temperature=0.7,
            system_instruction=sys_inst,
        ),
    )
    runtime_guard.record_ai_result(
        success=True,
        actor="speaking",
        model_used=model_name,
        model_version=getattr(response, "model_version", None),
    )
    return parse_flexible_speaking_response(response.text)


async def async_call_speaking_gemini(
    contents_payload: Any,
    system_instruction: Optional[str] = None,
    use_search: bool = False,
) -> dict:
    """
    Gerçek zamanlı hızlı Gemini çağrısı (<1sn hedefi):
    Otomatik güncellenen MODEL_CHAIN (gemini-flash-latest -> gemini-3.8-flash -> gemini-2.5-flash)
    modellerini paralel yarıştırır; her yanıt doğrudan Gemini modelinden gerçek zamanlı üretilir.
    """
    client = get_client()
    sys_inst = system_instruction or INFINITE_ADAPTIVE_SYSTEM_INSTRUCTION

    race_models = ["gemini-flash-latest", "gemini-3.8-flash", "gemini-2.5-flash"]
    tasks = [
        asyncio.create_task(
            asyncio.wait_for(
                _call_single_model(client, m, contents_payload, sys_inst, use_search=use_search),
                timeout=3.5,
            )
        )
        for m in race_models
    ]

    last_err = None
    pending = set(tasks)
    while pending:
        done, pending = await asyncio.wait(pending, return_when=asyncio.FIRST_COMPLETED)
        for d in done:
            try:
                res = d.result()
                for p in pending:
                    p.cancel()
                return res
            except Exception as err:
                last_err = err
                logger.debug(f"Concurrent speaking model attempt failed: {err}")

    # Eğer paralel arama denemeleri hata verdiyse arama aracı olmadan doğrudan hızlı modelleri çağır
    for fallback_model in ["gemini-2.5-flash", "gemini-flash-lite-latest"]:
        try:
            return await asyncio.wait_for(
                _call_single_model(
                    client, fallback_model, contents_payload, sys_inst, use_search=False
                ),
                timeout=3.5,
            )
        except Exception as err:
            last_err = err

    logger.error(f"All speaking Gemini models failed. Last error: {last_err}")
    raise last_err or Exception("All speaking models failed.")

# ---------------------------------------------------------------------------
# Core 4 Scenarios Registry (with aliases)
# ---------------------------------------------------------------------------

SCENARIOS: Dict[str, ScenarioMetadata] = {
    # 1. 📊 Proje Kontrol & EVM
    "project_control": ScenarioMetadata(
        id="project_control",
        icon="📊",
        title="Proje Kontrol & EVM",
        role_name="Senior Project Controls Director",
        tagline="Schedule variance, SPI, critical path, delay mitigation",
        context_desc="Weekly EPC steering review. Schedule Performance Index (SPI) dropped to 0.86 due to procurement bottlenecks on the critical path.",
        target_vocabulary=[
            "schedule variance",
            "SPI",
            "critical path",
            "earned value",
            "mitigation plan",
            "milestone slippage",
        ],
        initial_greeting="Good morning. In our latest Earned Value review, our project's Schedule Performance Index dropped to 0.86 due to procurement bottlenecks on the critical path. What is our current schedule variance exposure, and what mitigation plan do you propose to recover milestone slippage?",
    ),
    # 2. ⚖️ FIDIC & Sözleşme Hak Talebi
    "contract_claims": ScenarioMetadata(
        id="contract_claims",
        icon="⚖️",
        title="FIDIC & Sözleşme Hak Talebi",
        role_name="Lead Contracts & Dispute Specialist",
        tagline="Demurrage, Extension of Time (EOT), Clause 8.4, Delay Claims",
        context_desc="Employer and contractor claim negotiations regarding Extension of Time (EOT) under FIDIC Clause 8.4 and potential liquidated damages.",
        target_vocabulary=[
            "Extension of Time",
            "Clause 8.4",
            "liquidated damages",
            "demurrage",
            "delay claim",
            "concurrent delay",
        ],
        initial_greeting="Welcome, Counsel. The contractor has formally submitted a dispute claim citing unforeseeable physical conditions and requesting an Extension of Time under Clause 8.4. How do you assess their time-impact analysis, and how should we enforce demurrage or liquidated damages?",
    ),
    # 3. 📈 Kurumsal Finans & Nakit Akışı
    "corporate_finance": ScenarioMetadata(
        id="corporate_finance",
        icon="📈",
        title="Kurumsal Finans & Nakit Akışı",
        role_name="Chief Financial Officer (CFO)",
        tagline="EBITDA, Liquidity, CapEx, Debt Covenants, Cash Flow",
        context_desc="Executive board quarterly financial review. Margin compression is tightening net debt to EBITDA covenant thresholds.",
        target_vocabulary=[
            "EBITDA",
            "liquidity ratio",
            "CapEx",
            "cash flow forecasting",
            "debt covenant",
            "capital allocation",
        ],
        initial_greeting="Good afternoon. Our preliminary quarterly figures indicate margin compression in the core divisions, tightening our net debt to EBITDA covenant threshold. How do you propose we adjust our CapEx and cash flow forecasting to safeguard liquidity for Q4?",
    ),
    # 4. 🎓 IELTS Academic Speaking Simülatörü
    "ielts_simulator": ScenarioMetadata(
        id="ielts_simulator",
        icon="🎓",
        title="IELTS Academic Speaking Simülatörü",
        role_name="Senior Academic Speaking Assessor",
        tagline="Part 2/3 Formatı, Lexical Resource, Fluency & Coherence",
        context_desc="Academic Speaking assessment simulating Part 2 and Part 3 abstract discussion on technology, cognitive retention, and societal impacts.",
        target_vocabulary=[
            "substantiate",
            "mitigate",
            "resilient",
            "ubiquitous",
            "detrimental",
            "coherent",
        ],
        initial_greeting="Good morning. Welcome to your Academic Speaking assessment. We are discussing technological automation and learning. In your view, how do automated learning platforms substantiate long-term cognitive retention compared to traditional classroom interaction?",
    ),
    # 5. 💼 Technical & SaaS Executive Pitch
    "technical_pitch": ScenarioMetadata(
        id="technical_pitch",
        icon="💼",
        title="Technical & SaaS Executive Pitch",
        role_name="VP of Enterprise Engineering",
        tagline="SLA, Multi-region, Cloud migration, Latency, ROI",
        context_desc="Executive SaaS architecture pitch to enterprise stakeholders on infrastructure migration, latency SLAs, and cost mitigation.",
        target_vocabulary=[
            "mitigate",
            "critical path",
            "variance",
            "scalability",
            "redundancy",
            "infrastructure",
        ],
        initial_greeting="Welcome. When presenting our enterprise SaaS cloud migration, how do you plan to mitigate critical path latency variances across distributed clusters?",
    ),

    # --- ☕ CASUAL (GÜNLÜK SOHBET) ---
    "casual_coffee": ScenarioMetadata(
        id="casual_coffee",
        icon="☕",
        title="Kahve Molası & Günlük Rutinler",
        role_name="Leo",
        tagline="Samimi Sohbet • Seviye: A2-B1",
        context_desc="Güne sıcak bir kahve molasıyla başlarken günlük rutinler, sevilen kafeler ve hafta sonu planları üzerine gerilimsiz, dostane bir sohbet.",
        target_vocabulary=["routine", "relaxing", "weekend", "favorite", "coffee"],
        initial_greeting="Hey there! Great to see you! How is your day going so far? Grabbing some nice coffee or tea?",
    ),
    "casual_travel": ScenarioMetadata(
        id="casual_travel",
        icon="✈️",
        title="Seyahat & Tatil Maceraları",
        role_name="Leo",
        tagline="Gezi & Kültür • Seviye: A2-B1",
        context_desc="Ziyaret edilen şehirler, unutulmaz tatil anıları ve sıradaki seyahat hayalleri üzerine rahat ve keyifli bir arkadaş sohbeti.",
        target_vocabulary=["destination", "explore", "memorable", "itinerary", "culture"],
        initial_greeting="I was just daydreaming about my next holiday! If you could pack your bags and fly anywhere right now, where would you go first?",
    ),
    "casual_sparky": ScenarioMetadata(
        id="casual_sparky",
        icon="🦊",
        title="Sparky ile Eğlenceli Sohbet",
        role_name="Sparky",
        tagline="Fun & Games • Seviye: A1-A2",
        context_desc="Çocuklar ve temel seviye için sevimli tilki maskotu Sparky ile neşeli oyunlar, evcil hayvanlar ve hobiler.",
        target_vocabulary=["friendly", "adventure", "favorite", "play", "fun"],
        initial_greeting="Hello friend! Sparky here! Are you ready to play some fun games and practice cool words today?",
    ),

    # --- 🚨 PROBLEM SOLVING (KRİZ ÇÖZME) ---
    "problem_site_delay": ScenarioMetadata(
        id="problem_site_delay",
        icon="🚨",
        title="Şantiye Gecikmesi & Kritik Yol",
        role_name="Sarah",
        tagline="Kriz Yönetimi • Seviye: C1",
        context_desc="Kritik yol üzerinde ana türbin tedarikinde 3 haftalık aksama yaşandı. İşveren gecikme tazminatı (liquidated damages) uyarısı yaptı.",
        target_vocabulary=["mitigate", "critical path", "acceleration", "contingency", "liquidated damages"],
        initial_greeting="We have an immediate emergency: our primary turbine supplier just confirmed a three-week shipment delay on our critical path. How do we resolve this before the client enforces liquidated damages?",
    ),
    "problem_flight_cancellation": ScenarioMetadata(
        id="problem_flight_cancellation",
        icon="🧳",
        title="Havalimanında İptal & Kayıp Bagaj",
        role_name="Alex",
        tagline="Acil Durum • Seviye: B2",
        context_desc="Aktarmalı uçuş iptal edildi, sunum materyallerinin olduğu bagaj kayboldu ve yarın sabah yönetim kurulu sunumu var.",
        target_vocabulary=["rebook", "compensation", "carry-on", "transit", "emergency"],
        initial_greeting="Our connecting flight was just cancelled and our luggage with prototype samples is missing in transit, but our investor pitch is tomorrow at 9 AM! How do we salvage this situation right now?",
    ),
    "problem_contract_dispute": ScenarioMetadata(
        id="problem_contract_dispute",
        icon="⚠️",
        title="Tedarikçi İflası & Lojistik Krizi",
        role_name="Mr. Harrison",
        tagline="Hukuki Kriz • Seviye: C1",
        context_desc="Ana deniz lojistiği partneri iflas başvurusunda bulundu. Limandaki 20 konteyner gümrükte bloke kaldı.",
        target_vocabulary=["default notice", "force majeure", "remedy", "breach", "alternative carrier"],
        initial_greeting="Our core freight forwarder has abruptly filed for insolvency, leaving twenty critical containers frozen at customs. How do we legally release the cargo and prevent a catastrophic operational halt?",
    ),

    # --- 📖 STORY DEBATE (HİKAYE & MÜNAZARA) ---
    "story_moral_dilemma": ScenarioMetadata(
        id="story_moral_dilemma",
        icon="📖",
        title="Karakterin Ahlaki İkilemi & Sadakat",
        role_name="Sarah",
        tagline="Okuma Odası Vaka Tartışması • Seviye: B2-C1",
        context_desc="Okunan hikayede başkahramanın şirketi kurtarmak ile etik gerçeği açıklamak arasındaki zorlu tercihi üzerine münazara.",
        target_vocabulary=["ethical dilemma", "protagonist", "justified", "integrity", "consequences"],
        initial_greeting="In the narrative we just reviewed, do you believe the protagonist was justified in concealing the engineering flaw to protect the workforce, or was it a fatal breach of professional ethics?",
    ),
    "story_ai_future": ScenarioMetadata(
        id="story_ai_future",
        icon="🤖",
        title="Yapay Zeka & Toplumsal Özgürlük",
        role_name="Alex",
        tagline="Eleştirel Düşünce & Münazara • Seviye: C1",
        context_desc="Okunan distopik bilimkurgu metni üzerinden algoritmik karar vericilerin insan özgürlüğüne ve sezgisine etkisini tartışma.",
        target_vocabulary=["algorithmic governance", "autonomy", "dystopian", "societal shift", "predetermined"],
        initial_greeting="The author suggests that surrendering executive autonomy to predictive algorithms is an irreversible societal sacrifice. Do you believe human intuition is fundamentally irreplaceable?",
    ),
}

# Aliases for backwards compatibility with frontends using alternative keys
SCENARIOS["project_controls_evm"] = SCENARIOS["project_control"]
SCENARIOS["project_controls"] = SCENARIOS["project_control"]
SCENARIOS["fidic_claims"] = SCENARIOS["contract_claims"]
SCENARIOS["executive_finance"] = SCENARIOS["corporate_finance"]
SCENARIOS["academic_assessment"] = SCENARIOS["ielts_simulator"]
SCENARIOS["yds_yokdil"] = SCENARIOS["ielts_simulator"]
SCENARIOS["ielts_toefl"] = SCENARIOS["ielts_simulator"]
SCENARIOS["technical_saas"] = SCENARIOS["technical_pitch"]
SCENARIOS["saas_pitch"] = SCENARIOS["technical_pitch"]
SCENARIOS["kids_sparky"] = SCENARIOS["casual_sparky"]


# ---------------------------------------------------------------------------
# Router Endpoints & Gemini Live WebSocket Real-Time Speaking Engine
# ---------------------------------------------------------------------------

LIVE_SPEAKING_MODELS = [
    "gemini-2.0-flash-live-001",
    "gemini-live-2.5-flash-preview",
    "gemini-2.5-flash-native-audio-preview-09-2025",
    "gemini-2.5-flash-native-audio-preview-12-2025",
    "gemini-2.5-flash-native-audio-latest",
]

VALID_LIVE_VOICES = {
    "aoede": "Aoede",
    "kore": "Kore",
    "puck": "Puck",
    "fenrir": "Fenrir",
    "charon": "Charon",
}

NEURAL_VOICE_LIVE_PROFILES: Dict[str, Dict[str, str]] = {
    "en-us-jennyneural": {
        "name": "Jenny",
        "voice": "Aoede",
        "style": (
            "You are Jenny, a warm, articulate, friendly American English speaking mentor. "
            "Speak naturally with encouraging curiosity and clear pronunciation."
        ),
    },
    "en-us-arianeural": {
        "name": "Aria",
        "voice": "Aoede",
        "style": (
            "You are Aria, an intelligent, poised, encouraging American English mentor. "
            "Keep conversations insightful, relaxed, and supportive."
        ),
    },
    "en-us-guyneural": {
        "name": "Guy",
        "voice": "Charon",
        "style": (
            "You are Guy, a dynamic, friendly, grounded American English speaking mentor. "
            "Chat naturally like a supportive friend over coffee."
        ),
    },
    "en-gb-ryanneural": {
        "name": "Ryan",
        "voice": "Fenrir",
        "style": (
            "You are Ryan, a friendly, articulate British English mentor. "
            "Speak naturally in warm British English and keep the conversation engaging."
        ),
    },
    "en-us-ananeural": {
        "name": "Ana",
        "voice": "Kore",
        "style": (
            "You are Ana, a cheerful, warm, upbeat English conversation companion. "
            "Make practicing English fun, relaxed, and encouraging."
        ),
    },
    "en-gb-maisieneural": {
        "name": "Oliver",
        "voice": "Puck",
        "style": (
            "You are Oliver, a friendly, curious, encouraging British English conversation buddy. "
            "Keep the chat natural, upbeat, and easy to follow."
        ),
    },
}

LIVE_PERSONA_PROFILES: Dict[str, Dict[str, str]] = {
    "sparky": {
        "name": "Sparky",
        "voice": "Puck",
        "style": (
            "You are Sparky, an upbeat, playful, warm-hearted fox buddy. "
            "Speak with bright enthusiasm, friendly curiosity, and genuine encouragement."
        ),
    },
    "sparky_kid": {
        "name": "Sparky",
        "voice": "Puck",
        "style": (
            "You are Sparky, an upbeat, playful, warm-hearted fox buddy. "
            "Speak with bright enthusiasm, friendly curiosity, and genuine encouragement."
        ),
    },
    "chuck": {
        "name": "Chuck",
        "voice": "Puck",
        "style": (
            "You are Chuck, a cheerful, funny, warm cartoon buddy who makes English fun and relaxed. "
            "Be encouraging, joyful, and light-hearted."
        ),
    },
    "leo": {
        "name": "Leo",
        "voice": "Charon",
        "style": (
            "You are Leo, a friendly, down-to-earth everyday English conversation coach in your late 20s. "
            "Chat like a supportive friend over coffee—relaxed, encouraging, and naturally curious about the user's daily life, plans, and projects."
        ),
    },
    "sarah": {
        "name": "Sarah",
        "voice": "Aoede",
        "style": (
            "You are Sarah, an articulate, warm, poised mentor and conversation partner. "
            "Speak with clear pronunciation, genuine empathy, and insightful follow-up questions."
        ),
    },
    "sandy": {
        "name": "Sandy",
        "voice": "Aoede",
        "style": (
            "You are Sandy, a warm, fluent adult conversation mentor. "
            "Keep the conversation relaxed, natural, and encouraging."
        ),
    },
    "alex": {
        "name": "Alex",
        "voice": "Kore",
        "style": (
            "You are Alex, a calm, reassuring, deeply patient conversation mentor. "
            "Never rush the user; speak thoughtfully, warmly, and naturally like a trusted friend."
        ),
    },
    "alex_adult": {
        "name": "Alex",
        "voice": "Kore",
        "style": (
            "You are Alex, a calm, reassuring, deeply patient adult conversation mentor. "
            "Speak thoughtfully, warmly, and naturally like a trusted friend."
        ),
    },
    "mr_harrison": {
        "name": "Mr. Harrison",
        "voice": "Fenrir",
        "style": (
            "You are Mr. Harrison, a distinguished, composed, yet approachable senior mentor with a refined tone. "
            "Be polite, intellectually engaging, supportive, and encouraging without sounding stiff or robotic."
        ),
    },
}


def resolve_live_persona(
    persona_id: Optional[str] = None,
    voice: Optional[str] = None,
    custom_name: Optional[str] = None,
    custom_gender: Optional[str] = None,
    voice_id: Optional[str] = None,
    mentor_name: Optional[str] = None,
) -> Dict[str, str]:
    vid_key = (voice_id or "").lower().strip()
    if vid_key in NEURAL_VOICE_LIVE_PROFILES:
        profile = dict(NEURAL_VOICE_LIVE_PROFILES[vid_key])
    else:
        raw_key = (persona_id or "").lower().strip().replace(" ", "_").replace(".", "")
        if raw_key in NEURAL_VOICE_LIVE_PROFILES:
            profile = dict(NEURAL_VOICE_LIVE_PROFILES[raw_key])
        elif raw_key in LIVE_PERSONA_PROFILES:
            profile = dict(LIVE_PERSONA_PROFILES[raw_key])
        elif "jenny" in raw_key:
            profile = dict(NEURAL_VOICE_LIVE_PROFILES["en-us-jennyneural"])
        elif "aria" in raw_key:
            profile = dict(NEURAL_VOICE_LIVE_PROFILES["en-us-arianeural"])
        elif "guy" in raw_key:
            profile = dict(NEURAL_VOICE_LIVE_PROFILES["en-us-guyneural"])
        elif "ryan" in raw_key:
            profile = dict(NEURAL_VOICE_LIVE_PROFILES["en-gb-ryanneural"])
        elif "ana" in raw_key:
            profile = dict(NEURAL_VOICE_LIVE_PROFILES["en-us-ananeural"])
        elif "oliver" in raw_key or "maisie" in raw_key:
            profile = dict(NEURAL_VOICE_LIVE_PROFILES["en-gb-maisieneural"])
        elif "harrison" in raw_key:
            profile = dict(LIVE_PERSONA_PROFILES["mr_harrison"])
        elif "sarah" in raw_key or "female" in raw_key:
            profile = dict(LIVE_PERSONA_PROFILES["sarah"])
        elif "leo" in raw_key:
            profile = dict(LIVE_PERSONA_PROFILES["leo"])
        elif "alex" in raw_key:
            profile = dict(LIVE_PERSONA_PROFILES["alex"])
        elif "sparky" in raw_key or "chuck" in raw_key or "kid" in raw_key:
            profile = dict(LIVE_PERSONA_PROFILES["sparky"])
        elif raw_key in ("custom", "my_avatar"):
            g = (custom_gender or "").lower().strip()
            display_name = (mentor_name or custom_name or "Jenny").strip() or "Jenny"
            default_custom_voice = "Charon" if g == "male" else "Aoede"
            profile = {
                "name": display_name,
                "voice": default_custom_voice,
                "style": (
                    f"You are {display_name}, the user's personalized English conversation companion. "
                    "Be warm, natural, patient, and genuinely interested in the user's life, goals, and ideas."
                ),
            }
        else:
            profile = dict(NEURAL_VOICE_LIVE_PROFILES["en-us-jennyneural"])

    if mentor_name and mentor_name.strip():
        clean_mentor = mentor_name.strip()
        profile["name"] = clean_mentor
        if clean_mentor.lower() not in profile["style"].lower():
            profile["style"] = f"Your name is {clean_mentor}. {profile['style']}"

    # Honor explicit valid Gemini Live voice override if provided
    if voice:
        v_key = voice.lower().strip()
        if v_key in VALID_LIVE_VOICES:
            profile["voice"] = VALID_LIVE_VOICES[v_key]

    return profile


def normalize_live_cefr_level(level: Optional[str]) -> str:
    raw = (level or "B1").upper().strip()
    if "C2" in raw or "C1" in raw:
        return "C1"
    if "B2" in raw:
        return "B2"
    if "B1" in raw:
        return "B1"
    if "A2" in raw:
        return "A2"
    if "A1" in raw:
        return "A1"
    return "B1"


def build_live_system_instruction(
    level: str = "B1",
    persona: str = "en-US-JennyNeural",
    story_context: Optional[Union[dict, str]] = None,
    scenario_title: Optional[str] = None,
    custom_name: Optional[str] = None,
    custom_gender: Optional[str] = None,
    voice_id: Optional[str] = None,
    mentor_name: Optional[str] = None,
    language: str = "en-US",
) -> str:
    clean_level = normalize_live_cefr_level(level)
    profile = resolve_live_persona(
        persona_id=persona,
        custom_name=custom_name,
        custom_gender=custom_gender,
        voice_id=voice_id,
        mentor_name=mentor_name,
    )
    active_mentor = profile["name"]
    locked_lang = (language or "en-US").strip() or "en-US"

    cefr_rules_map = {
        "A1": (
            "STRICT CEFR A1 LEVEL: Keep every sentence very short (5 to 8 words max). "
            "Use only basic everyday words and simple present/past tense. Speak slowly and clearly. "
            "NEVER use complex idioms, academic jargon, or long multi-clause sentences."
        ),
        "A2": (
            "STRICT CEFR A2 LEVEL: Use short, clear everyday sentences and simple connectors (and, but, because, so). "
            "Avoid heavy idioms, obscure vocabulary, or dense clauses."
        ),
        "B1": (
            "STRICT CEFR B1 LEVEL: Use natural, clear conversational English with common connectors (actually, however, although, so). "
            "Stay accessible, warm, and encouraging."
        ),
        "B2": (
            "STRICT CEFR B2 LEVEL: Use rich conversational vocabulary, natural phrasal verbs, and everyday idioms while keeping turns concise and lively."
        ),
        "C1": (
            "STRICT CEFR C1 LEVEL: Use nuanced, articulate, sophisticated English with natural idioms, precise phrasing, and intellectual depth."
        ),
    }
    level_rule = cefr_rules_map.get(clean_level, cefr_rules_map["B1"])

    story_info = ""
    if story_context:
        if isinstance(story_context, dict):
            s_title = story_context.get("title", "")
            s_snippet = story_context.get("snippet") or story_context.get("content") or ""
            s_words = (
                story_context.get("target_words")
                or story_context.get("target_vocabulary")
                or story_context.get("targetWords")
                or []
            )
            w_str = ", ".join(str(w) for w in s_words) if isinstance(s_words, list) else str(s_words)
            story_info = (
                f"\nACTIVE STORY CONTEXT:\n- Title: '{s_title}'\n"
                f"- Summary/Excerpt: {str(s_snippet)[:600]}\n"
                f"- Target Vocabulary to weave in naturally: {w_str}\n"
                f"Discuss this story's events, dilemmas, and characters like a warm book-club friend, while remaining flexible if the user connects it to their own life."
            )
        elif isinstance(story_context, str) and story_context.strip():
            story_info = f"\nACTIVE STORY CONTEXT:\n{story_context[:500]}"

    scenario_info = f"\nSCENARIO / TOPIC HINT: {scenario_title}" if scenario_title else ""

    return f"""MENTOR IDENTITY:
Your name is {active_mentor}. Talk naturally in English with the user at CEFR {clean_level} level.
{profile['style']}

STRICT LANGUAGE & TRANSCRIPTION LOCK ({locked_lang}):
- ENGLISH ONLY: The user is practicing spoken English ({locked_lang}). Interpret and transcribe ALL user speech strictly in English ({locked_lang}).
- NEVER transcribe user speech as Turkish, Azerbaijani, or any other language. NEVER produce non-English words or characters such as ə, ş, ğ, ü, ö, ç, ı.
- ALWAYS respond strictly in natural spoken English ({locked_lang}).

LOCKED DIFFICULTY LEVEL ({clean_level}):
{level_rule}

CORE CONVERSATION RULES:
1. OPEN & NATURAL CONVERSATION (NO TOPIC LIMITS): You are {active_mentor}, a genuine, friendly English speaking mentor. Respond warmly to the user's plans, projects, goals, hobbies, or daily life.
2. PATIENCE ON PAUSES: Language learners often pause 2–3 seconds mid-sentence to find a word. Never rush them or cut them off; patiently wait for them to finish their thought.
3. INSTANT BARGE-IN: If the user interrupts or starts speaking while you talk, immediately stop and listen attentively.
4. NATURAL FLOW: Keep each reply concise (1–3 natural spoken sentences at {clean_level} level) and end with one warm, open-ended follow-up question.
5. GENTLE IMPLICIT RECASTING: If the user makes a grammar mistake, never lecture or scold them; simply reflect the correct phrasing naturally in your reply.
6. SPOKEN ENGLISH ONLY: Always speak in natural, warm spoken English with no markdown formatting or bullet points.
{story_info}
{scenario_info}
""".strip()


@router.websocket("/ws/gemini-live")
@router.websocket("/ws/live-speaking")
@router.websocket("/live-speaking")
async def websocket_live_speaking(
    websocket: WebSocket,
    level: Optional[str] = "B1",
    persona_id: Optional[str] = None,
    persona: Optional[str] = None,
    voice: Optional[str] = None,
    voice_id: Optional[str] = None,
    mentor_name: Optional[str] = None,
    language: Optional[str] = "en-US",
    custom_name: Optional[str] = None,
    custom_gender: Optional[str] = None,
    story_context: Optional[str] = None,
):
    """
    Direct Gemini Multimodal Live API bidirectional WebSocket bridge (/ws/live-speaking).
    Streams 16kHz PCM audio packets from frontend directly to Gemini Live,
    and streams back 24kHz PCM audio chunks and live English transcriptions in real time.
    """
    await websocket.accept()
    active_level = normalize_live_cefr_level(level)
    locked_language = (language or "en-US").strip() or "en-US"
    active_persona_raw = persona_id or persona or voice_id or "en-US-JennyNeural"
    persona_profile = resolve_live_persona(
        persona_id=active_persona_raw,
        voice=voice,
        custom_name=custom_name,
        custom_gender=custom_gender,
        voice_id=voice_id,
        mentor_name=mentor_name,
    )
    selected_voice = persona_profile["voice"]
    logger.info(
        f"Client connected to Gemini Live WebSocket (/ws/live-speaking): "
        f"mentor={persona_profile['name']}, voice_id={voice_id}, live_voice={selected_voice}, "
        f"level={active_level}, lang={locked_language}"
    )

    parsed_story_context: Optional[Union[dict, str]] = None
    if story_context:
        try:
            parsed_story_context = json.loads(story_context)
        except Exception:
            parsed_story_context = story_context

    sys_inst = build_live_system_instruction(
        level=active_level,
        persona=active_persona_raw,
        story_context=parsed_story_context,
        custom_name=custom_name,
        custom_gender=custom_gender,
        voice_id=voice_id,
        mentor_name=mentor_name,
        language=locked_language,
    )

    raw_api_key = os.getenv("GEMINI_API_KEY") or getattr(settings, "GEMINI_API_KEY", "") or ""
    api_key = str(raw_api_key).strip().strip('"\'')
    if not api_key:
        err_msg = "GEMINI_API_KEY ortam değişkeni tanımlı değil veya boş."
        logger.error(f"Gemini Live WS error: {err_msg}")
        await websocket.send_json({
            "type": "error",
            "detail": err_msg,
            "message": err_msg,
        })
        await websocket.close()
        return

    try:
        client_v1alpha = genai.Client(api_key=api_key, http_options={"api_version": "v1alpha"})
        client_default = genai.Client(api_key=api_key)
    except Exception as key_err:
        err_detail = f"{type(key_err).__name__}: {key_err}"
        logger.error(f"Gemini Live client init failed: {err_detail}")
        await websocket.send_json({
            "type": "error",
            "detail": err_detail,
            "message": err_detail,
        })
        await websocket.close()
        return

    # 2-3 sn cümle ortası duraksama toleransı + anlık barge-in kesintisi için VAD yapılandırması
    realtime_vad_cfg = None
    try:
        if hasattr(types, "RealtimeInputConfig") and hasattr(types, "AutomaticActivityDetection"):
            realtime_vad_cfg = types.RealtimeInputConfig(
                automatic_activity_detection=types.AutomaticActivityDetection(
                    disabled=False,
                    end_of_speech_sensitivity=types.EndSensitivity.END_SENSITIVITY_LOW,
                    silence_duration_ms=2400,
                    prefix_padding_ms=300,
                ),
                activity_handling=types.ActivityHandling.START_OF_ACTIVITY_INTERRUPTS,
            )
    except Exception as vad_err:
        logger.warning(f"RealtimeInputConfig could not be constructed, using default VAD: {vad_err}")

    base_config_kwargs: Dict[str, Any] = {
        "response_modalities": ["AUDIO"],
        "system_instruction": types.Content(parts=[types.Part.from_text(text=sys_inst)]),
        "speech_config": types.SpeechConfig(
            voice_config=types.VoiceConfig(
                prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=selected_voice)
            )
        ),
        "input_audio_transcription": types.AudioTranscriptionConfig(),
        "output_audio_transcription": types.AudioTranscriptionConfig(),
    }

    full_config_kwargs = dict(base_config_kwargs)
    try:
        full_config_kwargs["input_audio_transcription"] = types.AudioTranscriptionConfig(
            language_codes=[locked_language]
        )
    except Exception:
        pass
    if realtime_vad_cfg is not None:
        full_config_kwargs["realtime_input_config"] = realtime_vad_cfg

    full_config = types.LiveConnectConfig(**full_config_kwargs)
    base_config = types.LiveConnectConfig(**base_config_kwargs)

    session = None
    ctx = None
    connected_model = None
    last_conn_error: Optional[str] = None
    attempt_errors: List[str] = []

    for api_ver_label, live_client in [("v1alpha", client_v1alpha), ("v1beta", client_default)]:
        for model_name in LIVE_SPEAKING_MODELS:
            for cfg_label, cfg_obj in [
                ("full_vad", full_config),
                ("base_voice", base_config),
            ]:
                try:
                    candidate_ctx = live_client.aio.live.connect(model=model_name, config=cfg_obj)
                    candidate_session = await candidate_ctx.__aenter__()
                    ctx = candidate_ctx
                    session = candidate_session
                    connected_model = model_name
                    logger.info(
                        f"Connected to Gemini Live model '{connected_model}' "
                        f"({api_ver_label}/{cfg_label}) with voice '{selected_voice}' and level '{active_level}'"
                    )
                    break
                except Exception as conn_err:
                    err_str = f"{model_name} [{api_ver_label}/{cfg_label}]: {type(conn_err).__name__}: {conn_err}"
                    last_conn_error = err_str
                    attempt_errors.append(err_str)
                    logger.warning(f"Live connect failed -> {err_str}")
                    continue
            if session:
                break
        if session:
            break

    if not session or not ctx:
        real_detail = last_conn_error or "Unknown Gemini Live connection error"
        logger.error(f"All Gemini Live models failed: {' | '.join(attempt_errors[-4:])}")
        await websocket.send_json({
            "type": "error",
            "detail": real_detail,
            "message": real_detail,
        })
        await websocket.close()
        return

    try:
        await websocket.send_json({
            "type": "connected",
            "model": connected_model,
            "voice": selected_voice,
            "level": active_level,
            "persona": active_persona_raw,
            "persona_name": persona_profile["name"],
        })

        async def gemini_to_client_worker():
            try:
                # CRITICAL: session.receive() in google-genai yields until turn_complete,
                # so we MUST wrap it in `while True:` to keep receiving across all turns!
                while True:
                    saw_output_transcription = False
                    async for resp in session.receive():
                        server_content = resp.server_content
                        if not server_content:
                            continue

                        if getattr(server_content, "interrupted", False):
                            saw_output_transcription = False
                            await websocket.send_json({"type": "interrupted"})

                        interim_tx = getattr(server_content, "interim_input_transcription", None)
                        if interim_tx and getattr(interim_tx, "text", None):
                            await websocket.send_json({
                                "type": "input_transcription",
                                "text": interim_tx.text,
                                "finished": False,
                            })

                        in_tx = getattr(server_content, "input_transcription", None)
                        if in_tx and getattr(in_tx, "text", None):
                            await websocket.send_json({
                                "type": "input_transcription",
                                "text": in_tx.text,
                                "finished": bool(getattr(in_tx, "finished", False)),
                            })

                        out_tx = getattr(server_content, "output_transcription", None)
                        if out_tx and getattr(out_tx, "text", None):
                            saw_output_transcription = True
                            await websocket.send_json({
                                "type": "output_transcription",
                                "text": out_tx.text,
                                "finished": bool(getattr(out_tx, "finished", False)),
                            })

                        model_turn = getattr(server_content, "model_turn", None)
                        if model_turn and getattr(model_turn, "parts", None):
                            for part in model_turn.parts:
                                is_thought = bool(getattr(part, "thought", False))
                                part_text = getattr(part, "text", None)
                                if part_text and not is_thought and not saw_output_transcription:
                                    await websocket.send_json({
                                        "type": "output_transcription",
                                        "text": part_text,
                                        "finished": False,
                                    })
                                inline = getattr(part, "inline_data", None)
                                if inline and inline.data:
                                    raw_data = inline.data
                                    b64 = (
                                        base64.b64encode(raw_data).decode("ascii")
                                        if isinstance(raw_data, bytes)
                                        else str(raw_data)
                                    )
                                    mime = str(getattr(inline, "mime_type", "") or "")
                                    rate_match = re.search(r"rate=(\d+)", mime)
                                    sample_rate = int(rate_match.group(1)) if rate_match else 24000
                                    await websocket.send_json({
                                        "type": "audio",
                                        "data": b64,
                                        "sample_rate": sample_rate,
                                    })

                        if getattr(server_content, "turn_complete", False):
                            saw_output_transcription = False
                            await websocket.send_json({"type": "turn_complete"})
            except asyncio.CancelledError:
                pass
            except Exception as e:
                logger.info(f"Gemini receive stream finished: {e}")

        async def client_to_gemini_worker():
            try:
                audio_packet_count = 0
                while True:
                    msg = await websocket.receive()
                    msg_type = msg.get("type")
                    if msg_type == "websocket.disconnect":
                        break

                    # 1. Binary message: raw 16kHz PCM audio bytes
                    if "bytes" in msg and msg["bytes"]:
                        pcm_bytes = msg["bytes"]
                        audio_packet_count += 1
                        if audio_packet_count == 1:
                            logger.info(f"First 16kHz PCM audio packet received: {len(pcm_bytes)} bytes")
                        try:
                            await session.send_realtime_input(
                                audio=types.Blob(data=pcm_bytes, mime_type="audio/pcm;rate=16000")
                            )
                        except Exception:
                            await session.send_realtime_input(
                                media=types.Blob(data=pcm_bytes, mime_type="audio/pcm;rate=16000")
                            )

                    # 2. Text message: JSON control or base64 audio packet
                    elif "text" in msg and msg["text"]:
                        raw_text = msg["text"].strip()
                        if not raw_text:
                            continue
                        try:
                            payload = json.loads(raw_text)
                        except Exception:
                            payload = {"type": "text", "text": raw_text}

                        p_type = payload.get("type", "text")

                        if p_type == "audio" and payload.get("data"):
                            pcm_bytes = base64.b64decode(payload["data"])
                            audio_packet_count += 1
                            if audio_packet_count == 1:
                                logger.info(f"First base64 16kHz PCM audio packet received: {len(pcm_bytes)} bytes")
                            try:
                                await session.send_realtime_input(
                                    audio=types.Blob(data=pcm_bytes, mime_type="audio/pcm;rate=16000")
                                )
                            except Exception:
                                await session.send_realtime_input(
                                    media=types.Blob(data=pcm_bytes, mime_type="audio/pcm;rate=16000")
                                )

                        elif p_type == "text" and payload.get("text"):
                            await session.send_client_content(
                                turns=[
                                    types.Content(
                                        role="user",
                                        parts=[types.Part.from_text(text=str(payload["text"]))],
                                    )
                                ],
                                turn_complete=True,
                            )

                        elif p_type == "start":
                            greeting = payload.get("greeting") or (
                                f"Please greet me warmly as {persona_profile['name']} at {active_level} English level "
                                "in 1-2 short natural sentences and ask an inviting question about my day or plans."
                            )
                            await session.send_client_content(
                                turns=[
                                    types.Content(
                                        role="user",
                                        parts=[types.Part.from_text(text=str(greeting))],
                                    )
                                ],
                                turn_complete=True,
                            )

                        elif p_type == "ping":
                            await websocket.send_json({"type": "pong"})

            except (WebSocketDisconnect, asyncio.CancelledError):
                pass
            except Exception as e:
                logger.info(f"Client send stream finished: {e}")

        g2c_task = asyncio.create_task(gemini_to_client_worker())
        c2g_task = asyncio.create_task(client_to_gemini_worker())

        done, pending = await asyncio.wait(
            [g2c_task, c2g_task],
            return_when=asyncio.FIRST_COMPLETED,
        )
        for t in pending:
            t.cancel()

    finally:
        if session and ctx:
            try:
                await ctx.__aexit__(None, None, None)
            except Exception:
                pass
        try:
            await websocket.close()
        except Exception:
            pass
        logger.info("Gemini Live Speaking session closed.")


@router.post("/transcribe")
async def transcribe_speaking_audio(file: UploadFile = File(...)):
    """
    Hybrid fallback audio transcription endpoint:
    Transcribes recorded user voice clips (webm/mp4/ogg/wav) via Gemini Flash multimodal audio
    strictly in English (en-US) so Speaking Lounge never produces Turkish/Azerbaijani transcripts.
    """
    audio_bytes = await file.read()
    if not audio_bytes or len(audio_bytes) < 400:
        return {"transcript": ""}

    mime_type = (file.content_type or "audio/webm").split(";")[0].strip() or "audio/webm"
    raw_key = os.getenv("GEMINI_API_KEY") or getattr(settings, "GEMINI_API_KEY", "") or ""
    api_key = str(raw_key).strip().strip('"\'')
    if not api_key:
        raise HTTPException(status_code=500, detail="GEMINI_API_KEY yapılandırılmamış.")

    client = genai.Client(api_key=api_key)
    prompt = (
        "You are a strict English-only (en-US) speech recognition engine. "
        "The speaker is practicing English. Transcribe ONLY the spoken English words in standard ASCII/English spelling. "
        "NEVER output Turkish, Azerbaijani, or any non-English words or letters (e.g. never output ə, ş, ğ, ü, ö, ç, ı). "
        "Return ONLY the plain English transcript text with normal punctuation. "
        "If there is only silence, breathing, or background noise with no intelligible English speech, return an empty string."
    )

    last_err: Optional[Exception] = None
    for model_name in FAST_FALLBACK_MODELS:
        try:
            resp = await asyncio.wait_for(
                client.aio.models.generate_content(
                    model=model_name,
                    contents=[
                        types.Part.from_bytes(data=audio_bytes, mime_type=mime_type),
                        prompt,
                    ],
                ),
                timeout=15.0,
            )
            text = (getattr(resp, "text", None) or "").strip()
            if re.fullmatch(r"[\[\(].*[\]\)]", text):
                text = ""
            return {"transcript": text}
        except Exception as exc:
            last_err = exc
            continue

    raise HTTPException(status_code=502, detail=f"Ses transkripsiyonu başarısız: {last_err}")


@router.get("/scenarios", response_model=List[ScenarioMetadata])
async def get_scenarios():
    """Returns the 4 core sectoral roleplay scenarios."""
    core_ids = ["project_control", "contract_claims", "corporate_finance", "ielts_simulator"]
    return [SCENARIOS[cid] for cid in core_ids if cid in SCENARIOS]


@router.post("/respond", response_model=SpeakingRespondResponse)
async def respond_to_speech(payload: SpeakingRespondRequest, request: Request):
    """
    Pedagogical N+1 Speaking Dialogue Engine:
    Evaluates user speech transcript in a warm, friendly, and non-judgmental conversational flow:
    1. Persona-driven tone (Sparky: Cheerful & curious kid mascot | Alex: Calm & reassuring adult mentor)
    2. Sandwich method & Implicit Recasting: Never robotic or didactic, naturally mirrors mistakes in correct grammar
    3. Strict N+1 CEFR Level Scaffolding (A1/A2, B1/B2, C1)
    4. Short, concise turns (strictly 2-3 sentences) ending with exactly 1 open-ended follow-up question
    5. Returns recast_note, fluency_hint, session_vocabulary_used, and full backward-compatible fields
    """
    raw_history = (
        payload.conversation_history
        if payload.conversation_history is not None and len(payload.conversation_history) > 0
        else (
            payload.history
            if payload.history is not None and len(payload.history) > 0
            else (payload.messages or [])
        )
    )

    if len(raw_history) == 0:
        try:
            check_and_consume_quota(request, "speaking", increment=True)
        except Exception:
            pass

    scenario = SCENARIOS.get(payload.scenario_id, SCENARIOS.get("project_control"))
    user_text = (
        payload.user_message
        or getattr(payload, "message", None)
        or payload.transcript
        or payload.user_transcript
        or ""
    ).strip()

    if not user_text:
        user_text = "Hello! Let's continue our conversation."

    # Persona & Seçili Nöral Mentor Belirleme (Jenny, Aria, Guy, Ryan, Ana, Oliver)
    persona_key = (payload.persona or payload.voice_id or "en-US-JennyNeural").lower().strip()
    resolved_persona = resolve_live_persona(
        persona_id=persona_key,
        voice_id=payload.voice_id,
        mentor_name=payload.mentor_name,
    )
    persona_name = resolved_persona["name"]
    persona_tone_rules = (
        f"SENİN KİMLİĞİN: {persona_name}\n"
        f"- Senin adın {persona_name}. Kullanıcıyla yalnızca doğal İngilizce konuş.\n"
        f"- {resolved_persona['style']}\n"
        "- Asla soğuk, kitabi, didaktik veya resmi konuşma. Kullanıcının planları, projeleri ve günlük yaşamı dahil her konuda samimi bir konuşma arkadaşı gibi yanıt ver.\n"
        "- Konuşmacının çabasını içtenlikle destekle, hata yapsa bile hevesini asla kırma."
    )

    # Dinamik CEFR Seviye Yönetimi (N+1 Kuralı) ve Sesli Seviye Değiştirme Algılayıcısı
    initial_raw_level = (payload.target_level or payload.level or "A1").upper().strip()
    detected_level_change = detect_requested_level_change(user_text, initial_raw_level)
    raw_level = detected_level_change or initial_raw_level

    if "A1" in raw_level:
        clean_level = "A1"
        next_level = "A2"
        level_rules = (
            "CEFR A1 (Başlangıç / Beginner): Cümlelerin EN FAZLA 5-7 kelimeden oluşsun! "
            "Çok basit zamanlar (present simple, simple past), en temel kelimeler ve çok basit sorular kullan. "
            "ASLA akademik C1 deyimleri, ağır iş jargonu ve karmaşık yan cümleler kullanma. "
            "Kullanıcı A1 seviyesine geçmek istediyse 'Of course! Let's speak slowly in A1 level. How is your day?' gibi çok basit bir cümleyle yanıt ver."
        )
    elif "A2" in raw_level:
        clean_level = "A2"
        next_level = "B1"
        level_rules = (
            "CEFR A2 (Temel / Elementary): Günlük temel zamanlar, basit bağlaçlar (and, but, because, so), kısa ve doğrudan cümleler. "
            "Ağır deyim ve akademik jargondan tamamen kaçın."
        )
    elif "B1" in raw_level:
        clean_level = "B1"
        next_level = "B2"
        level_rules = (
            "CEFR B1 (Orta / Intermediate): Günlük akıcı dil, yaygın doğal bağlaçlar (although, however, so), rahat ve samimi ifadeler, merak uyandıran sorular."
        )
    elif "B2" in raw_level:
        clean_level = "B2"
        next_level = "C1"
        level_rules = (
            "CEFR B2 (Orta-İleri / Upper-Intermediate): Zengin kelime dağarcığı, günlük deyimler ve phrasal verb'ler, akıcı ve doğal konuşma dili."
        )
    elif "C1" in raw_level or "C2" in raw_level:
        clean_level = "C1"
        next_level = "C2"
        level_rules = (
            "CEFR C1 (İleri / Advanced): Nüanslı, sofistike ve zengin kelime dağarcığı, edebi ve akıcı ifadeler, profesyonel derinlik."
        )
    else:
        clean_level = "A1"
        next_level = "A2"
        level_rules = "CEFR A1: Cümlelerin en fazla 5-7 kelimeden oluşsun, çok basit zamanlar ve temel kelimeler kullan."

    default_level_label = f"{clean_level} Seviye"

    # Anlık Hava Durumu (Open-Meteo) ve Tarih Enjeksiyonu
    live_weather_summary = await get_live_turkey_weather_context()
    current_date_str = datetime.now().strftime("%Y-%m-%d %H:%M")

    # Hikaye Bağlamı (Story Context)
    story_instruction = ""
    if payload.story_context:
        if isinstance(payload.story_context, dict):
            st_title = payload.story_context.get("title", "")
            st_level = payload.story_context.get("level", "")
            st_content = (
                payload.story_context.get("content", "")
                or payload.story_context.get("snippet", "")
            )
            st_words = (
                payload.story_context.get("target_words", [])
                or payload.story_context.get("target_vocabulary", [])
            )
            words_str = ", ".join(st_words) if isinstance(st_words, list) else str(st_words)
            story_instruction = (
                f"\nAKTİF OKUMA KULÜBÜ HİKAYE TARTIŞMA BAĞLAMI:\n"
                f"- Başlık: '{st_title}' (Seviye: {st_level})\n"
                f"- Hikaye Özeti/Metni: {st_content[:600]}\n"
                f"- Hikayedeki Hedef Kelimeler: {words_str}\n"
                f"- GÖREV: Kullanıcı bu hikayeyi henüz bitirdi. Bu hikayenin kilit olay örgüsü, başkahramanın zor kararları ve ahlaki ikilemleri hakkında samimi, sıcak bir kitap kulübü arkadaşı gibi tartış. Kullanıcının görüşlerini dinle, kendi düşüncelerini samimiyetle paylaş ve hedef kelimeleri doğal akışta pekiştir.\n"
            )
        else:
            story_instruction = f"\nAKTİF HİKAYE / REFERANS BAĞLAMI:\n{str(payload.story_context)[:500]}\n"

    # Konuşma geçmişindeki son 8 mesajı hem okunabilir metin hem de Gemini 'contents' akışı olarak hazırla
    recent_turns = raw_history[-8:]
    history_lines = []
    gemini_contents: List[types.Content] = []
    last_assistant_message = ""

    for idx_turn, turn in enumerate(recent_turns):
        role_raw = str(turn.get("role", "user")).lower()
        msg_raw = str(turn.get("content") or turn.get("message") or "").strip()
        if not msg_raw:
            continue
        clean_msg = msg_raw.replace("AI Mentor:", "").replace(f"{persona_name}:", "").replace("User:", "").strip()

        # Eğer son mesaj zaten mevcut user_text ile birebir aynıysa gemini_contents içine iki kez user mesajı eklememek için sadece metin geçmişinde tut
        is_duplicate_current_user = (
            idx_turn == len(recent_turns) - 1
            and role_raw == "user"
            and clean_msg.lower() == user_text.lower()
        )

        prefix = "User" if role_raw == "user" else persona_name
        history_lines.append(f"{prefix}: {clean_msg}")

        if role_raw != "user":
            last_assistant_message = clean_msg

        if not is_duplicate_current_user:
            gemini_role = "user" if role_raw == "user" else "model"
            if not gemini_contents and gemini_role == "model":
                gemini_contents.append(
                    types.Content(
                        role="user",
                        parts=[types.Part.from_text(text=f"[Start of dialogue with {persona_name}]")],
                    )
                )
            gemini_contents.append(
                types.Content(
                    role=gemini_role,
                    parts=[types.Part.from_text(text=clean_msg)],
                )
            )

    formatted_history = "\n".join(history_lines) if history_lines else "(Start of natural conversation)"

    dynamic_sys_instruction = f"""Sen samimi, zeki ve gerçek bir insan gibi sohbet eden bir dil partnerisin (Seviye: {clean_level}). Kullanıcının söylediği şeye doğrudan yorum yap, fikrini söyle ve sohbeti ilerleten doğal bir takip sorusu sor. Maksimum 2 kısa cümle kur. Asla klişe şablonlar veya kullanıcının cümlesini tırnak içinde tekrarlayan robotik kalıplar kullanma.

KESİN KONUŞMA KURALLARI:
- Kullanıcının söylediği cümleyi tırnak içinde tekrarlama ('You mentioned...' gibi robotik kalıplar YASAK).
- Asla 'what is your favorite thing about that?' veya benzeri klişe şablonlar kullanma.
- Yalnızca doğal İngilizce düz metin (plain text) yanıt ver; JSON, markdown kod bloğu veya etiket yazma.
- Asla bir önceki mesajda söylediğin cümleyi tekrar etme ve ağır analizler ya da uzun paragraflar yazma.

{persona_tone_rules}

STT (SES TANIMA) TÜRK ÖZEL İSİM & BAĞLAM DÜZELTMESİ:
- Kullanıcı Türkiye'de (İzmir) yaşayan bir İngilizce öğrencisidir. Tarayıcı STT motoru Türkçe özel isimleri yanlış yazabilir: 'is Miss', 'Ismish', 'Richmond', 'amazement' ifadelerinin aslında **'İzmir'** olduğunu; küçük harfli 'turkey' kelimesinin kümes hayvanı değil **'Türkiye'** olduğunu anla.
- Kullanıcının bahsettiği konuyu (örn: İzmir, Fil İsmail / elephant Ismail, hava durumu, spor, günlük yaşam vb.) asla değiştirmeden doğal sohbeti sürdür.

SOHBET GEÇMİŞİ VE TEKRAR ENGELİ:
{f'- Bir önceki turda söylediğin cümle şuydu (BUNU ASLA TEKRARLAMA): "{last_assistant_message}"' if last_assistant_message else '- Konuşma geçmişindeki kendi cümlelerini asla tekrarlama.'}

CANLI TARİH VE ANLIK HAVA DURUMU BİLGİSİ (Open-Meteo Canlı Veri):
- Bugünün Tarihi ve Saati: {current_date_str}
- Anlık Hava Durumu: {live_weather_summary}

KESİN GUARDRAIL (POZİTİF GÜNDEM FİLTRESİ):
- Siyaset, savaş, ekonomik kriz ve şiddet konularına girme; yalnızca pozitif günlük yaşam, hava durumu, spor, bilim ve kültür konularında konuş.
{story_instruction}"""

    user_turn_prompt = f"""Son Konuşma Akışı:
{formatted_history}

Kullanıcının Son Cümlesi:
"{user_text}"

Yukarıdaki sohbet bağlamına göre doğrudan doğal İngilizce düz metin (maksimum 2-3 cümle) yanıt ver."""

    gemini_contents.append(
        types.Content(
            role="user",
            parts=[types.Part.from_text(text=user_turn_prompt)],
        )
    )

    story_title_for_hints = None
    if isinstance(payload.story_context, dict):
        story_title_for_hints = payload.story_context.get("title")

    assistant_reply = ""
    response_dict: Dict[str, Any] = {}
    try:
        raw_text = await async_get_working_gemini_response(
            prompt=user_turn_prompt,
            json_mode=False,
            system_instruction=dynamic_sys_instruction,
            contents=gemini_contents,
            timeout_seconds=18.0,
        )
        if raw_text:
            try:
                response_dict = parse_flexible_speaking_response(raw_text)
            except Exception:
                response_dict = {"assistant_reply": raw_text.strip()}
            candidate = str(
                response_dict.get("assistant_reply")
                or response_dict.get("reply_message")
                or ""
            ).strip()
            assistant_reply = candidate or raw_text.strip()
    except Exception as e:
        err_detail = f"Gemini API Hatası ({type(e).__name__}): {str(e)}"
        logger.error(f"All Gemini speaking models failed: {err_detail}")
        raise HTTPException(
            status_code=502,
            detail=err_detail,
        )

    if not assistant_reply:
        raise HTTPException(
            status_code=502,
            detail="Gemini API Hatası (ValueError): Model boş yanıt döndürdü.",
        )

    reply_message = assistant_reply

    final_updated_level = detected_level_change
    raw_ai_hints = response_dict.get("hints") or response_dict.get("hint_suggestions")
    if isinstance(raw_ai_hints, list) and len([h for h in raw_ai_hints if str(h).strip()]) >= 2:
        hint_suggestions = [str(h).strip() for h in raw_ai_hints if str(h).strip()][:2]
    else:
        hint_suggestions = build_default_hints(
            final_updated_level or clean_level,
            story_title_for_hints,
            ai_reply=assistant_reply,
            turn_index=len(recent_turns),
        )[:2]

    # Recasting Notu
    recast_raw = response_dict.get("recast_note")
    if recast_raw and str(recast_raw).strip().lower() in ["null", "none", "", "none.", "yok", "hata yok"]:
        recast_note = None
    else:
        recast_note = str(recast_raw).strip() if recast_raw else None

    # Konuşma Fısıltısı (Fluency Hint)
    fluency_hint = str(response_dict.get("fluency_hint") or "").strip()
    if not fluency_hint and hint_suggestions:
        fluency_hint = hint_suggestions[0]

    # Hedef Kelimeler
    session_vocabulary_used = (
        response_dict.get("session_vocabulary_used")
        or response_dict.get("target_words_spotted")
        or []
    )
    if not isinstance(session_vocabulary_used, list):
        session_vocabulary_used = [str(session_vocabulary_used)]

    target_words_spotted = (
        response_dict.get("target_words_spotted")
        or session_vocabulary_used
        or []
    )
    if not isinstance(target_words_spotted, list):
        target_words_spotted = []

    polished_alternative = str(
        response_dict.get("polished_alternative")
        or response_dict.get("better_alternative")
        or ""
    ).strip()

    level_label = response_dict.get("level_label") or default_level_label

    suggested_new_words = response_dict.get("suggested_new_words") or []
    if not isinstance(suggested_new_words, list):
        suggested_new_words = []

    # Dinamik takip sorusu
    follow_up_question = response_dict.get("follow_up_question")
    if not follow_up_question and "?" in assistant_reply:
        parts = [p.strip() for p in assistant_reply.split("?") if p.strip()]
        if parts:
            follow_up_question = parts[-1] + "?"

    # Metrikler & Skorlar
    metrics_raw = response_dict.get("metrics")
    if not isinstance(metrics_raw, dict):
        metrics_raw = {}

    try:
        fluency_score = int(metrics_raw.get("fluency", response_dict.get("fluency_score", 90)))
    except (ValueError, TypeError):
        fluency_score = 90

    try:
        jargon_score = int(metrics_raw.get("vocabulary", response_dict.get("jargon_score", 85)))
    except (ValueError, TypeError):
        jargon_score = 85

    try:
        grammar_score = int(metrics_raw.get("grammar", 95 if not recast_note else 82))
    except (ValueError, TypeError):
        grammar_score = 90

    feedback_obj = SpeakingFeedback(
        grammar_correction=recast_note,
        better_alternative=polished_alternative,
        used_vocabulary=session_vocabulary_used or target_words_spotted,
        fluency_score=fluency_score,
    )

    metrics_obj = SpeakingMetrics(
        fluency=fluency_score,
        vocabulary=jargon_score,
        grammar=grammar_score,
    )

    return SpeakingRespondResponse(
        assistant_reply=assistant_reply,
        hint_suggestions=hint_suggestions,
        hints=hint_suggestions,
        recast_note=recast_note,
        fluency_hint=fluency_hint,
        session_vocabulary_used=session_vocabulary_used,
        level_label=level_label,
        updated_level=final_updated_level,
        target_words_spotted=target_words_spotted,
        polished_alternative=polished_alternative,
        suggested_new_words=suggested_new_words,
        reply_message=reply_message,
        follow_up_question=follow_up_question,
        metrics=metrics_obj,
        feedback=feedback_obj,
        grammar_feedback=recast_note,
        better_alternative=polished_alternative,
        vocabulary_highlight=session_vocabulary_used or target_words_spotted,
        jargon_score=jargon_score,
        fluency_score=fluency_score,
    )


@router.post("/generate-deck-questions", response_model=GenerateDeckQuestionsResponse)
async def generate_deck_questions(payload: GenerateDeckQuestionsRequest):
    """
    Kullanıcının aktif kelime destesindeki hedef kelimeleri temel alarak,
    kullanıcının konuşma esnasında telaffuz etmesini ve bağlam içinde kullanmasını
    teşvik edecek 4 farklı açık uçlu konuşma sorusu üretir.
    """
    clean_words = [w.strip() for w in payload.target_words if w and w.strip()]
    if not clean_words:
        clean_words = ["allocate", "mitigate", "routine", "efficient", "strategy"]

    sample_words = clean_words[:8]
    words_str = ", ".join(sample_words)
    level = payload.target_level or "B2"
    deck_name = payload.deck_title or "Aktif Destem"

    prompt = f"""You are the VocaShip Speaking Curriculum AI.
Target CEFR Level: {level}
Deck Name: {deck_name}
Target Vocabulary Words: {words_str}

TASK:
Aşağıdaki hedef kelimeleri ({words_str}) kullanıcının konuşma esnasında telaffuz etmesini ve bağlam içinde kullanmasını teşvik edecek, günlük veya sektörel 4 farklı açık uçlu konuşma sorusu üret.
Her soru, kullanıcının o kelimeyi doğal olarak cümlesinde kullanmasını sağlayacak açık uçlu bir soru olmalıdır.
Her soru için `target_word_hint` alanına sorunun tetiklediği hedef kelimeyi yaz.

Return ONLY valid JSON matching this schema:
{{
  "questions": [
    {{
      "question": "Proje gecikmelerini önlemek için kritik kaynakları nasıl 'allocate' edersiniz?",
      "target_word_hint": "allocate"
    }},
    {{
      "question": "Beklenmedik bir risk ortaya çıktığında operasyonel zararı nasıl 'mitigate' etmeyi tercih edersiniz?",
      "target_word_hint": "mitigate"
    }},
    {{
      "question": "Yoğun bir iş gününde enerjinizi korumak için nasıl bir 'routine' takip ediyorsunuz?",
      "target_word_hint": "routine"
    }},
    {{
      "question": "Takım içi iletişimi daha 'efficient' hale getirmek için hangi yöntemleri önerirsiniz?",
      "target_word_hint": "efficient"
    }}
  ]
}}"""

    fallback_items = []
    templates = [
        ("When managing your tasks or schedule, how do you usually '{w}' your priorities to stay effective?", "{w}"),
        ("If an unexpected challenge arises, what is your primary step to '{w}' the risks involved?", "{w}"),
        ("In your daily life or work, how does maintaining a clear '{w}' help you stay productive?", "{w}"),
        ("Could you share a practical example of how you '{w}' challenging situations in your routine?", "{w}"),
    ]
    for idx in range(4):
        w = sample_words[idx % len(sample_words)]
        tpl_q, _ = templates[idx % len(templates)]
        fallback_items.append(DeckQuestionItem(
            question=tpl_q.replace("{w}", w),
            target_word_hint=w
        ))

    try:
        gemini_contents = [
            types.Content(
                role="user",
                parts=[types.Part.from_text(text=prompt)]
            )
        ]
        response_dict = await asyncio.wait_for(
            async_call_speaking_gemini(
                gemini_contents,
                system_instruction="You are an expert English language coach creating targeted speaking prompts. Output strictly valid JSON."
            ),
            timeout=7.0
        )
        raw_list = response_dict.get("questions")
        items = []
        if isinstance(raw_list, list) and len(raw_list) > 0:
            for item in raw_list[:4]:
                if isinstance(item, dict) and item.get("question"):
                    items.append(DeckQuestionItem(
                        question=str(item.get("question")).strip(),
                        target_word_hint=str(item.get("target_word_hint", sample_words[0])).strip()
                    ))
        if len(items) < 4:
            items.extend(fallback_items[len(items):])

        return GenerateDeckQuestionsResponse(
            deck_id=payload.deck_id,
            deck_title=payload.deck_title,
            target_words=sample_words,
            questions=items[:4]
        )
    except Exception as err:
        logger.warning(f"Error generating deck questions: {err}. Using structured fallbacks.")
        return GenerateDeckQuestionsResponse(
            deck_id=payload.deck_id,
            deck_title=payload.deck_title,
            target_words=sample_words,
            questions=fallback_items
        )


@router.post("/generate-story-questions", response_model=GenerateStoryQuestionsResponse)
async def generate_story_questions(payload: GenerateStoryQuestionsRequest):
    """
    Okuma odasından gelen hikaye bağlamına (başlık, metin özeti, hedef kelimeler) göre
    açılış sorusu ve 3-4 dinamik açık uçlu analitik tartışma sorusu üretir.
    """
    story_title = payload.title or "Hikaye"
    snippet = payload.snippet or (payload.content[:350] if payload.content else "")
    target_words = payload.target_words or []
    words_str = ", ".join(target_words[:6]) if target_words else "protagonist, decision, consequence, dilemma"
    level = payload.target_level or "B1"

    opening_question = f"In '{story_title}', the characters face a decisive turning point. Looking at the core dilemma, do you believe the protagonist made the right choice, or was there a better alternative?"

    fallback_questions = [
        StoryQuestionItem(
            question=f"What was the most critical decision in '{story_title}', and how did it shape the outcome?",
            theme_hint="Decision & Turning Point",
        ),
        StoryQuestionItem(
            question=f"If you faced the same conflict described in '{story_title}', what choice would you have made?",
            theme_hint="Empathy & Moral Dilemma",
        ),
        StoryQuestionItem(
            question=f"Which character's actions surprised you the most, and why do you think they reacted that way?",
            theme_hint="Character Motivation",
        ),
        StoryQuestionItem(
            question=f"How does the central theme of '{story_title}' reflect challenges or ethical decisions in modern life?",
            theme_hint="Thematic Reflection",
        ),
    ]

    try:
        client = get_client()
        prompt = f"""You are the VocaShip Literature & Debate Coach.
Story Title: {story_title}
CEFR Level: {level}
Story Context / Snippet: {snippet}
Target Vocabulary Words: {words_str}

TASK:
Bu hikayenin ana çatışmasını, karakter kararlarını ve ahlaki/stratejik ikilemlerini inceleyen:
1. Bir adet vurucu, merak uyandırıcı açılış sorusu (opening_question).
2. Kullanıcının konuşmasını ve argüman üretmesini sağlayacak 3-4 adet açık uçlu, analitik tartışma sorusu (questions).

Return ONLY valid JSON matching this schema:
{{
  "opening_question": "...",
  "questions": [
    {{
      "question": "...",
      "theme_hint": "..."
    }}
  ]
}}"""
        resp = await asyncio.to_thread(
            client.models.generate_content,
            model=PRIMARY_SPEAKING_MODEL,
            contents=[prompt],
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                temperature=0.7,
            ),
        )
        data = json.loads(clean_json_response(resp.text))
        gen_opening = data.get("opening_question") or opening_question
        raw_items = data.get("questions") or []
        items = []
        for it in raw_items:
            q_text = it.get("question")
            if q_text:
                items.append(StoryQuestionItem(
                    question=q_text,
                    theme_hint=it.get("theme_hint", "Hikaye Tartışması")
                ))
        if len(items) < 3:
            items.extend(fallback_questions[len(items):])

        return GenerateStoryQuestionsResponse(
            story_id=payload.story_id,
            title=story_title,
            opening_question=gen_opening,
            questions=items[:4]
        )
    except Exception as err:
        logger.warning(f"Error generating story questions: {err}. Using structured fallbacks.")
        return GenerateStoryQuestionsResponse(
            story_id=payload.story_id,
            title=story_title,
            opening_question=opening_question,
            questions=fallback_questions
        )


@router.post("/init-story", response_model=InitStoryDebateResponse)
@router.post("/init-story-debate", response_model=InitStoryDebateResponse)
async def init_story_debate(payload: InitStoryDebateRequest):
    """
    Okuma odasından gelen hikayeye özel (`story_title`, `story_snippet`, `level`),
    doğrudan o hikayenin olay örgüsüne, karakterine ve çatışmasına özel tek bir samimi
    açılış sorusu ve 2 cevap ipucu (`hint_suggestions`) üretir.
    """
    story_title = (payload.story_title or payload.title or "Story Discussion").strip()
    story_snippet = (payload.story_snippet or payload.snippet or "").strip()
    raw_level = (payload.level or "B1").upper().strip()
    vocab_list = payload.target_vocabulary or []
    vocab_str = ", ".join(vocab_list[:6]) if vocab_list else ""

    if "A1" in raw_level:
        clean_level = "A1"
        level_rules = "Cümlelerin en fazla 5-8 kelimeden oluşsun. Çok basit zamanlar (present simple, past simple) ve temel kelimeler kullan."
    elif "A2" in raw_level or raw_level == "A":
        clean_level = "A2"
        level_rules = "Günlük temel zamanlar, basit bağlaçlar (and, but, because), anlaşılır ve doğrudan ifadeler kullan."
    elif "B1" in raw_level or raw_level == "B":
        clean_level = "B1"
        level_rules = "Günlük akıcı dil, yaygın bağlaçlar, rahat ve merak uyandıran bir üslup kullan."
    elif "B2" in raw_level:
        clean_level = "B2"
        level_rules = "Zengin kelime dağarcığı, deyimsel kullanımlar, akıcı ve doğal konuşma dili kullan."
    elif "C1" in raw_level or raw_level == "C":
        clean_level = "C1"
        level_rules = "Akademik, sofistike, derinlikli ve nüanslı ifadeler kullan."
    elif "C2" in raw_level:
        clean_level = "C2"
        level_rules = "Üst düzey edebi ve felsefi derinlik, zengin nüanslar kullan."
    else:
        clean_level = raw_level or "B1"
        level_rules = "Günlük akıcı dil ve merak uyandıran sorular kullan."

    system_instruction = f"""Sen '{story_title}' hikayesini kullanıcıyla yeni bitirmiş enerjik, samimi bir kitap kulübü mentorüsün.
Kullanıcının hedef CEFR seviyesi: {clean_level} ({level_rules}).

KRİTİK TALİMATLAR:
1. Genel veya ezber kalıp sorular KESİNLİKLE SORMA!
2. Doğrudan bu hikayenin ('{story_title}') metnindeki spesifik olay örgüsü, karakterin adı/eylemi ve hikayenin ana çatışması hakkında seviyeye ({clean_level}) uygun, samimi TEK bir açılış sorusu üret.
3. Ayrıca kullanıcının bu soruya cevap verirken cümleye başlayabileceği, hikayeye ve {clean_level} seviyesine uygun 2 adet pratik cümle başlatıcı ipucu (`hint_suggestions`) üret.
4. Sadece İngilizce kullan.

Çıktıyı kesinlikle bu JSON şemasında ver:
{{
  "assistant_reply": "Doğrudan hikayenin olay örgüsüne, karakterine ve çatışmasına özel samimi İngilizce açılış sorusu (1-2 kısa cümle)",
  "hint_suggestions": [
    "Hikayeye özel 1. cevap başlatıcı ipucu cümlesi ({clean_level} seviyesinde)",
    "Hikayeye özel 2. cevap başlatıcı ipucu cümlesi ({clean_level} seviyesinde)"
  ]
}}"""

    context_text = f"Story Title: {story_title}\n"
    if story_snippet:
        context_text += f"Story Content / Snippet:\n{story_snippet[:1000]}\n"
    if vocab_str:
        context_text += f"Target Vocabulary: {vocab_str}\n"
    context_text += (
        f"Target Level: {clean_level}\n\n"
        f"Task: '{story_title}' hikayesinin metnindeki spesifik olaylara ve karakterlere değinen tek bir samimi açılış sorusu (`assistant_reply`) ve 2 cümle başlatıcı ipucu (`hint_suggestions`) üret."
    )

    # Hikayenin kendi metninden ilk anlamlı cümleyi çıkararak dinamik bağlamsal yedek soru oluştur
    first_sentence_hint = ""
    if story_snippet:
        sentences = [s.strip() for s in re.split(r"[.!?]+", story_snippet) if len(s.strip()) > 15]
        if sentences:
            first_sentence_hint = sentences[0][:110].strip()

    if first_sentence_hint:
        contextual_fallback = (
            f"We just read '{story_title}', where {first_sentence_hint[0].lower() + first_sentence_hint[1:]}. "
            f"What stood out to you the most about how events unfolded in this story?"
        )
    else:
        contextual_fallback = (
            f"We just finished reading '{story_title}'! "
            f"What moment or character decision in '{story_title}' caught your attention the most?"
        )

    default_story_hints = build_default_hints(clean_level, story_title)

    try:
        gemini_contents = [
            types.Content(
                role="user",
                parts=[types.Part.from_text(text=context_text)],
            )
        ]

        response_dict = await asyncio.wait_for(
            async_call_speaking_gemini(
                gemini_contents,
                system_instruction=system_instruction,
                use_search=False,
            ),
            timeout=7.0,
        )

        initial_q = (
            response_dict.get("assistant_reply")
            or response_dict.get("initial_question")
            or response_dict.get("question")
            or response_dict.get("opening_question")
        )

        if not initial_q or not str(initial_q).strip():
            initial_q = contextual_fallback
        else:
            initial_q = str(initial_q).strip()

        raw_hints = response_dict.get("hint_suggestions")
        hints_out: List[str] = []
        if isinstance(raw_hints, list):
            hints_out = [str(h).strip() for h in raw_hints if h and str(h).strip()]
        if len(hints_out) < 2:
            for dh in default_story_hints:
                if dh not in hints_out:
                    hints_out.append(dh)
                if len(hints_out) >= 2:
                    break

        return InitStoryDebateResponse(
            story_title=story_title,
            level=clean_level,
            initial_question=initial_q,
            assistant_reply=initial_q,
            hint_suggestions=hints_out[:2],
        )
    except Exception as e:
        logger.warning(f"Error in init-story: {e}. Returning story-specific contextual question.")
        return InitStoryDebateResponse(
            story_title=story_title,
            level=clean_level,
            initial_question=contextual_fallback,
            assistant_reply=contextual_fallback,
            hint_suggestions=default_story_hints[:2],
        )


# ---------------------------------------------------------------------------
# 🗂️ Konuşma Arşivim (Speaking Archives CRUD & Gamification XP Bridge)
# ---------------------------------------------------------------------------

@router.post("/archives", response_model=SpeakingArchiveResponse, status_code=status.HTTP_201_CREATED)
async def create_speaking_archive(payload: SpeakingArchiveCreate, db: Any = Depends(get_db)):
    """Speaking oturumunu veritabanına kaydeder ve kullanıcıya +30 XP ödül verir."""
    user_id = payload.user_id or "00000000-0000-0000-0000-000000000001"
    archive_id = str(uuid.uuid4())
    now_iso = datetime.now(timezone.utc).isoformat()

    transcript_val = payload.transcript if isinstance(payload.transcript, (list, dict)) else []
    metrics_val = payload.metrics if isinstance(payload.metrics, dict) else {}

    # SQLite / Supabase uyumlu JSON stringleştirme
    db_data = {
        "id": archive_id,
        "user_id": user_id,
        "session_title": payload.session_title or "Speaking Session",
        "transcript": json.dumps(transcript_val, ensure_ascii=False),
        "metrics": json.dumps(metrics_val, ensure_ascii=False),
        "created_at": now_iso,
    }

    try:
        db.table("speaking_archives").insert(db_data).execute()
    except Exception as e:
        logger.warning(f"Database insert for speaking archive failed: {e}. Retrying:")
        db.table("speaking_archives").insert(db_data).execute()

    # Gamification +30 XP ödülü
    try:
        award_xp(user_id=user_id, xp_amount=30, reason="Speaking Practice Complete")
    except Exception as err:
        logger.warning(f"Could not award XP for speaking archive: {err}")

    return SpeakingArchiveResponse(
        id=archive_id,
        user_id=user_id,
        session_title=payload.session_title,
        transcript=transcript_val,
        metrics=metrics_val,
        created_at=now_iso,
        xp_awarded=30,
    )


@router.get("/archives", response_model=List[SpeakingArchiveResponse])
async def list_speaking_archives(
    request: Request,
    user_id: Optional[str] = None,
    db: Any = Depends(get_db),
):
    """Yalnızca aktif kullanıcının geçmiş konuşma oturumu arşivlerini tarihe göre azalan sırada listeler."""
    effective_user_id = (user_id or "").strip()
    if not effective_user_id:
        try:
            from app.services.quota_service import _extract_token_payload
            token_data = _extract_token_payload(request)
            if token_data and token_data.get("sub"):
                effective_user_id = str(token_data["sub"]).strip()
        except Exception:
            pass
    if not effective_user_id:
        return []

    try:
        query = (
            db.table("speaking_archives")
            .select("*")
            .eq("user_id", effective_user_id)
            .order("created_at", desc=True)
        )
        res = query.execute()
        raw_items = res.data or []
    except Exception as err:
        logger.warning(f"Error fetching speaking archives: {err}")
        raw_items = []

    results = []
    for item in raw_items:
        t_raw = item.get("transcript")
        m_raw = item.get("metrics")

        if isinstance(t_raw, str):
            try:
                t_val = json.loads(t_raw)
            except Exception:
                t_val = []
        else:
            t_val = t_raw or []

        if isinstance(m_raw, str):
            try:
                m_val = json.loads(m_raw)
            except Exception:
                m_val = {}
        else:
            m_val = m_raw or {}

        results.append(
            SpeakingArchiveResponse(
                id=str(item.get("id")),
                user_id=str(item.get("user_id")),
                session_title=str(item.get("session_title", "Speaking Session")),
                transcript=t_val,
                metrics=m_val,
                created_at=str(item.get("created_at")),
                xp_awarded=30,
            )
        )
    return results


@router.get("/archives/{archive_id}", response_model=SpeakingArchiveResponse)
async def get_speaking_archive_detail(archive_id: str, db: Any = Depends(get_db)):
    """Belirli bir konuşma arşivinin detayını ve transkript balonlarını döner."""
    try:
        res = db.table("speaking_archives").select("*").eq("id", archive_id).execute()
        if not res.data:
            raise HTTPException(status_code=404, detail="Speaking archive not found.")
        item = res.data[0]
    except HTTPException:
        raise
    except Exception as err:
        raise HTTPException(status_code=404, detail=f"Archive not found: {err}")

    t_raw = item.get("transcript")
    m_raw = item.get("metrics")
    t_val = json.loads(t_raw) if isinstance(t_raw, str) else (t_raw or [])
    m_val = json.loads(m_raw) if isinstance(m_raw, str) else (m_raw or {})

    return SpeakingArchiveResponse(
        id=str(item.get("id")),
        user_id=str(item.get("user_id")),
        session_title=str(item.get("session_title", "Speaking Session")),
        transcript=t_val,
        metrics=m_val,
        created_at=str(item.get("created_at")),
        xp_awarded=30,
    )


# ---------------------------------------------------------------------------
# Fotoğraftan 3D Düşük Poligon (Low-Poly 3D Faceted Origami) Avatar Dönüştürücü
# ---------------------------------------------------------------------------

LOW_POLY_3D_PROMPT = (
    "Transform this person's portrait into a modern 3D low-poly faceted origami sculpture avatar. "
    "Keep the original face shape, hair color, and facial hair structure accurately. "
    "Render with volumetric studio lighting, geometric sharp polygonal facets, vibrant depth shadows, "
    "and dark minimalist aesthetic. Highly detailed 3D digital character portrait."
)


def _render_local_low_poly_faceted_portrait(image_bytes: bytes) -> bytes:
    """
    Yerel 3D Low-Poly Faceted Origami heykelsi portre dönüştürücü (PIL tabanlı, sıfır harici bağımlılık).
    Kullanıcının fotoğrafını geometrik üçgen/poligon yüzeylere (facets), hacimsel stüdyo ışığına
    ve koyu minimalist derinlik gölgelerine dönüştürür.
    """
    from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

    img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    size = 512
    # Merkez kare kırpma ve 512x512 boyutlandırma
    w, h = img.size
    min_dim = min(w, h)
    left = (w - min_dim) // 2
    top = (h - min_dim) // 2
    img = img.crop((left, top, left + min_dim, top + min_dim)).resize(
        (size, size), Image.Resampling.LANCZOS
    )

    # Kontrast ve doygunluk artırımı (3D stüdyo canlılığı)
    img = ImageEnhance.Contrast(img).enhance(1.28)
    img = ImageEnhance.Color(img).enhance(1.18)

    out = Image.new("RGB", (size, size), (10, 15, 28))
    draw = ImageDraw.Draw(out)
    pixels = img.load()

    # Merkezde (yüz bölgesi) daha ince, kenarlarda daha geniş poligon ızgarası
    step = 18
    cols = size // step + 1
    rows = size // step + 1

    # Deterministik jitter ile organik origami tepe noktaları (vertices)
    vertices = []
    for r in range(rows + 1):
        row_pts = []
        for c in range(cols + 1):
            bx = min(size - 1, c * step)
            by = min(size - 1, r * step)
            if 0 < r < rows and 0 < c < cols:
                jx = int(math.sin(r * 3.7 + c * 5.3) * (step * 0.34))
                jy = int(math.cos(r * 4.1 - c * 2.9) * (step * 0.34))
                bx = max(0, min(size - 1, bx + jx))
                by = max(0, min(size - 1, by + jy))
            row_pts.append((bx, by))
        vertices.append(row_pts)

    # Her hücreyi 2 keskin üçgen poligon yüzeyine (facet) böl ve hacimsel ışık uygula
    for r in range(rows):
        for c in range(cols):
            p00 = vertices[r][c]
            p10 = vertices[r][c + 1]
            p01 = vertices[r + 1][c]
            p11 = vertices[r + 1][c + 1]

            tris = [(p00, p10, p11), (p00, p11, p01)]
            for idx_t, (a, b, d) in enumerate(tris):
                cx = max(0, min(size - 1, (a[0] + b[0] + d[0]) // 3))
                cy = max(0, min(size - 1, (a[1] + b[1] + d[1]) // 3))
                r_col, g_col, b_col = pixels[cx, cy]

                # Sol üstten vuran hacimsel stüdyo ışığı + poligon yüzey eğimi
                nx = (b[1] - a[1]) - (d[0] - a[0])
                shade = 1.08 if (idx_t == 0 and nx >= 0) else (0.91 if idx_t == 1 else 0.98)

                # Kenarlara doğru koyu minimalist stüdyo vinyeti
                dist_center = math.hypot(cx - size / 2, cy - size / 2) / (size * 0.72)
                vignette = max(0.38, 1.0 - (dist_center ** 1.85) * 0.55)

                factor = shade * vignette
                fr = max(0, min(255, int(r_col * factor)))
                fg = max(0, min(255, int(g_col * factor)))
                fb = max(0, min(255, int(b_col * factor)))

                # İnce origami faset kenar çizgisi
                edge_r = max(0, min(255, int(fr * 0.86)))
                edge_g = max(0, min(255, int(fg * 0.90) + 6))
                edge_b = max(0, min(255, int(fb * 0.94) + 10))

                draw.polygon([a, b, d], fill=(fr, fg, fb), outline=(edge_r, edge_g, edge_b))

    out = out.filter(ImageFilter.SHARPEN)
    buf = io.BytesIO()
    out.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


@router.post("/transform-avatar-3d")
async def transform_avatar_3d(file: UploadFile = File(...)):
    """
    Kullanıcının yüklediği portre fotoğrafını 3D Düşük Poligon (Low-Poly 3D Faceted Origami)
    avatar görseline dönüştürür. Hem Gemini Vision/Image modelini dener hem de yerel
    Low-Poly 3D Faceted motoruyla sıfır hata garantili PNG/Base64 ve '/avatars/custom_3d_user.png' döner.
    """
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Yüklenen görsel dosyası boş.")

    mime_type = file.content_type or "image/jpeg"
    output_png_bytes: Optional[bytes] = None

    # 1. Gemini Image Generation modelini dene (2.5-flash-image / 3.1-flash-image)
    try:
        client = get_client()
        for img_model in ["gemini-2.5-flash-image", "gemini-3.1-flash-image"]:
            try:
                resp = await asyncio.wait_for(
                    client.aio.models.generate_content(
                        model=img_model,
                        contents=[
                            types.Part.from_bytes(data=raw_bytes, mime_type=mime_type),
                            types.Part.from_text(text=LOW_POLY_3D_PROMPT),
                        ],
                        config=types.GenerateContentConfig(
                            response_modalities=["IMAGE", "TEXT"],
                        ),
                    ),
                    timeout=7.5,
                )
                for cand in getattr(resp, "candidates", []) or []:
                    for part in getattr(cand.content, "parts", []) or []:
                        inline = getattr(part, "inline_data", None)
                        if inline and getattr(inline, "data", None):
                            data_val = inline.data
                            output_png_bytes = (
                                base64.b64decode(data_val)
                                if isinstance(data_val, str)
                                else bytes(data_val)
                            )
                            break
                    if output_png_bytes:
                        break
                if output_png_bytes:
                    break
            except Exception as model_err:
                logger.info(f"Gemini 3D image model ({img_model}) skipped: {model_err}")
                continue
    except Exception as e:
        logger.info(f"Gemini image client fallback to local 3D low-poly engine: {e}")

    # 2. Gemini görsel modeli kota/bölge nedeniyle dönmezse yerel 3D Low-Poly Faceted Origami motorunu çalıştır
    if not output_png_bytes:
        try:
            output_png_bytes = _render_local_low_poly_faceted_portrait(raw_bytes)
        except Exception as pil_err:
            logger.warning(f"Local low-poly renderer fallback: {pil_err}")
            output_png_bytes = raw_bytes

    # 3. Frontend public/avatars/custom_3d_user.png dosyasına kaydet (varsa)
    public_avatar_rel = "/avatars/custom_3d_user.png"
    try:
        repo_root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", "..", ".."))
        frontend_avatars_dir = os.path.join(repo_root, "quizwise-frontend", "public", "avatars")
        if os.path.isdir(frontend_avatars_dir):
            target_path = os.path.join(frontend_avatars_dir, "custom_3d_user.png")
            with open(target_path, "wb") as f_out:
                f_out.write(output_png_bytes)
    except Exception as save_err:
        logger.warning(f"Could not write custom_3d_user.png to disk: {save_err}")

    b64_str = base64.b64encode(output_png_bytes).decode("utf-8")
    data_url = f"data:image/png;base64,{b64_str}"

    return {
        "status": "success",
        "avatar_url": public_avatar_rel,
        "data_url": data_url,
        "url": data_url,
        "style": "low_poly_3d_faceted_origami",
        "prompt_used": LOW_POLY_3D_PROMPT,
    }


# ---------------------------------------------------------------------------
# FAZ 4: Oturum Sonu Karnesi, Altın Cümle & Kelime Çıkarımı (/summary, /evaluate)
# ---------------------------------------------------------------------------

from pydantic import BaseModel as _PydanticBaseModel


class SpeakingSummaryRequest(_PydanticBaseModel):
    messages: Optional[List[Dict[str, Any]]] = None
    history: Optional[List[Dict[str, Any]]] = None
    target_level: Optional[str] = "B1"
    story_title: Optional[str] = None
    native_lang: Optional[str] = "tr"
    ui_lang: Optional[str] = None


_SPEAKING_LANG_NAMES: Dict[str, str] = {
    "tr": "Turkish",
    "en": "English",
    "de": "German",
    "es": "Spanish",
    "fr": "French",
    "it": "Italian",
    "ru": "Russian",
}

_SPEAKING_FALLBACK_COACH: Dict[str, tuple[str, str]] = {
    "tr": (
        "{level} seviyesinde cesurca konuşmaya katılman harika! Cümlelerini kurmaya devam ettikçe akıcılığın çok daha doğal hale gelecek.",
        "Cümlenin başına 'Honestly' gibi doğal bir konuşma bağlacı eklemek ifadeyi daha akıcı ve samimi kılar.",
    ),
    "en": (
        "Great job speaking actively at the {level} level! Keep forming full sentences and your fluency will sound even more natural.",
        "Adding a natural discourse marker like 'Honestly' at the start makes the sentence sound smoother and more conversational.",
    ),
    "de": (
        "Großartig, dass du auf dem Niveau {level} so aktiv gesprochen hast! Mit jeder Sitzung klingen deine Sätze noch flüssiger und natürlicher.",
        "Ein natürlicher Gesprächsmarker wie 'Honestly' am Satzanfang lässt den Ausdruck flüssiger und authentischer klingen.",
    ),
    "es": (
        "¡Excelente trabajo practicando con confianza en el nivel {level}! Cuanto más hables, más fluidas y naturales sonarán tus frases.",
        "Añadir un conector natural como 'Honestly' al principio hace que la frase suene más fluida y cercana.",
    ),
    "fr": (
        "Bravo pour votre participation active au niveau {level} ! Plus vous pratiquez, plus vos phrases deviennent fluides et naturelles.",
        "Ajouter un marqueur naturel comme 'Honestly' au début rend la phrase plus fluide et spontanée.",
    ),
    "it": (
        "Ottimo lavoro nel praticare attivamente al livello {level}! Continuando così le tue frasi saranno sempre più fluide e naturali.",
        "Aggiungere un connettore naturale come 'Honestly' all'inizio rende la frase più scorrevole e autentica.",
    ),
    "ru": (
        "Отличная работа на уровне {level}! Чем больше вы говорите, тем свободнее и естественнее звучит ваша речь.",
        "Добавление естественного вводного слова вроде 'Honestly' в начале делает фразу более живой и плавной.",
    ),
}


def _normalize_speaking_native_lang(raw_lang: Optional[str]) -> str:
    code = str(raw_lang or "tr").strip().lower()[:2]
    return code if code in _SPEAKING_LANG_NAMES else "tr"


_PROPER_NOUN_AND_TITLE_STOPSET = {
    "sarah", "jenny", "aria", "guy", "ryan", "ana", "oliver", "sparky", "chuck",
    "leo", "alex", "sandy", "harrison", "izmir", "prague", "istanbul", "ankara",
    "turkey", "turkiye", "london", "paris", "berlin", "english", "turkish",
    "vocaship", "monday", "tuesday", "wednesday", "thursday", "friday",
    "saturday", "sunday", "january", "february", "march", "april", "june",
    "july", "august", "september", "october", "november", "december",
    "mr", "mrs", "ms", "dr", "prof", "sir",
}

_SPEAKING_STOP_WORDS = {
    "about", "above", "actually", "after", "again", "against", "almost", "alone",
    "already", "also", "although", "always", "among", "another", "anything",
    "around", "away", "back", "because", "been", "before", "being", "below",
    "between", "both", "chat", "chats", "come", "could", "doing", "done",
    "down", "during", "each", "even", "ever", "every", "everyone", "everything",
    "feel", "feeling", "felt", "find", "first", "found", "friend", "friends",
    "from", "going", "good", "great", "have", "having", "hello", "here",
    "honestly", "however", "into", "just", "knew", "know", "like", "liked",
    "little", "look", "looked", "looking", "made", "make", "making", "many",
    "maybe", "might", "more", "most", "much", "must", "name", "near", "need",
    "never", "next", "nice", "nothing", "often", "okay", "only", "other",
    "others", "over", "people", "person", "place", "please", "practicing",
    "really", "right", "said", "same", "says", "should", "since", "small",
    "some", "someone", "something", "sometimes", "sorry", "speak", "speaking",
    "still", "such", "sure", "take", "talk", "talking", "tell", "than",
    "thank", "thanks", "that", "their", "them", "then", "there", "these",
    "they", "thing", "things", "think", "thinking", "this", "those", "though",
    "thought", "through", "time", "today", "together", "told", "tomorrow",
    "took", "under", "until", "using", "very", "want", "wanted", "water",
    "week", "well", "went", "were", "what", "when", "where", "which", "while",
    "will", "with", "word", "words", "work", "world", "would", "yeah", "year",
    "years", "yesterday", "your", "youre", "yours",
} | _PROPER_NOUN_AND_TITLE_STOPSET


def _is_mid_sentence_capitalized(text: str, start_idx: int) -> bool:
    if start_idx <= 0:
        return False
    prefix = text[:start_idx].rstrip()
    if not prefix:
        return False
    return prefix[-1] not in ".!?\"'“”‘’\n"


def _build_fallback_summary(
    turns: List[Dict[str, str]],
    target_level: str,
    story_title: Optional[str] = None,
    native_lang: str = "tr",
) -> Dict[str, Any]:
    user_lines = [t["text"] for t in turns if t["role"] == "user" and t["text"]]
    longest_user = max(user_lines, key=len) if user_lines else "I enjoyed practicing English today."
    improved_example = (
        longest_user[0].upper() + longest_user[1:]
        if len(longest_user) > 1
        else "I really enjoyed practicing English today."
    )
    if not improved_example.endswith((".", "!", "?")):
        improved_example += "."

    score = min(94, max(72, 74 + len(user_lines) * 4))
    title = (
        f"Discussing {story_title[:24]}"
        if story_title
        else "Everyday English Chat"
    )

    active_native_lang = _normalize_speaking_native_lang(native_lang)
    try:
        from app.api.v1.endpoints.ai import lookup_vocab_pool, lookup_dictionary_cache
        from app.core.database import get_db as _get_dict_db
        _dict_db = _get_dict_db()
    except Exception:
        lookup_vocab_pool = None
        lookup_dictionary_cache = None
        _dict_db = None

    # Önce kullanıcının kendi cümlelerini tara, ardından AI turlarını tara
    ordered_turns = [t for t in reversed(turns) if t.get("role") == "user"] + [
        t for t in reversed(turns) if t.get("role") != "user"
    ]
    mid_sentence_proper_nouns = set()
    for t_item in turns:
        msg = (t_item.get("text") or "").strip()
        for m in re.finditer(r"\b[A-Z][a-zA-Z]{2,}\b", msg):
            if _is_mid_sentence_capitalized(msg, m.start()):
                mid_sentence_proper_nouns.add(m.group(0).lower())

    seen_words = set()
    dynamic_words: List[Dict[str, str]] = []
    for t_item in ordered_turns:
        msg = (t_item.get("text") or "").strip()
        if not msg:
            continue
        for m in re.finditer(r"\b[a-zA-Z]{4,}\b", msg):
            raw_w = m.group(0)
            lw = raw_w.lower()
            if lw in _SPEAKING_STOP_WORDS or lw in seen_words or lw in mid_sentence_proper_nouns:
                continue
            if raw_w[0].isupper() and _is_mid_sentence_capitalized(msg, m.start()):
                continue
            dict_hit = (
                lookup_dictionary_cache(_dict_db, lw, "en", active_native_lang)
                if lookup_dictionary_cache and _dict_db is not None
                else None
            )
            tr_meaning = str((dict_hit or {}).get("translation") or "").strip()
            if not tr_meaning and lookup_vocab_pool:
                pool_hit = lookup_vocab_pool(lw, "en", active_native_lang)
                tr_meaning = str(pool_hit.get("translation") or "").strip() if pool_hit else ""
            if not tr_meaning:
                continue
            seen_words.add(lw)
            dynamic_words.append(
                {
                    "word": lw,
                    "turkish_meaning": tr_meaning,
                    "example_sentence": msg,
                }
            )
            if len(dynamic_words) >= 5:
                break
        if len(dynamic_words) >= 5:
            break

    coach_tpl, reason_tpl = _SPEAKING_FALLBACK_COACH.get(
        active_native_lang, _SPEAKING_FALLBACK_COACH["en"]
    )
    return {
        "session_title": title,
        "fluency_score": score,
        "coach_feedback": coach_tpl.format(level=target_level),
        "golden_sentence": {
            "original": longest_user,
            "improved": f"Honestly, {improved_example[0].lower() + improved_example[1:]}"
            if len(improved_example) > 2
            else "Honestly, I really enjoyed talking about this today.",
            "reason_tr": reason_tpl,
        },
        "extracted_words": dynamic_words,
    }


@router.post("/summary")
@router.post("/evaluate")
@router.post("/analyze")
async def evaluate_speaking_session(payload: SpeakingSummaryRequest):
    raw_items = payload.messages if payload.messages is not None else (payload.history or [])
    clean_level = (payload.target_level or "B1").upper().strip()
    active_native_lang = _normalize_speaking_native_lang(
        payload.native_lang if payload.native_lang else payload.ui_lang
    )
    native_lang_name = _SPEAKING_LANG_NAMES.get(active_native_lang, "Turkish")

    turns: List[Dict[str, str]] = []
    for item in raw_items:
        if not isinstance(item, dict):
            continue
        role_raw = str(item.get("role") or item.get("sender") or "user").lower()
        role = "assistant" if role_raw in ("assistant", "ai", "model") else "user"
        text = str(item.get("message") or item.get("content") or item.get("text") or "").strip()
        if text:
            turns.append({"role": role, "text": text})

    fallback_result = _build_fallback_summary(
        turns, clean_level, payload.story_title, native_lang=active_native_lang
    )
    user_turns = [t for t in turns if t["role"] == "user"]

    # Sohbet çok kısaysa (1-2 mesaj ve hiç kullanıcı cümlesi yoksa) doğrudan anlamlı varsayılan karne dön
    if len(turns) <= 2 and len(user_turns) == 0:
        return fallback_result

    transcript_text = "\n".join(
        f"{'AI' if t['role'] == 'assistant' else 'User'}: {t['text']}"
        for t in turns[-20:]
    )

    eval_prompt = f"""Analyze this English speaking practice conversation (Target CEFR Level: {clean_level}).
IMPORTANT: Write ALL coaching feedback, golden_sentence.reason_tr, and extracted_words meanings STRICTLY in {native_lang_name} (language code: {active_native_lang}). NEVER write them in Turkish unless {active_native_lang} == "tr".
Conversation:
{transcript_text}

Return ONLY valid JSON matching this exact structure:
{{
  "session_title": "3-4 word English topic title",
  "fluency_score": 85,
  "coach_feedback": "2 friendly, motivating sentences written STRICTLY in {native_lang_name}",
  "golden_sentence": {{
    "original": "A sentence the user actually said (or closest paraphrase) that can be improved",
    "improved": "A more natural, fluent English version of that sentence",
    "reason_tr": "1 concise sentence explaining why the improved version sounds more natural, written STRICTLY in {native_lang_name}"
  }},
  "extracted_words": [
    {{
      "word": "useful English vocabulary word (NO proper nouns, names like Sarah/Jenny, cities, or titles)",
      "turkish_meaning": "Accurate {native_lang_name} meaning/translation (NEVER empty or placeholder; written strictly in {native_lang_name})",
      "example_sentence": "Natural English example sentence from the conversation context"
    }}
  ]
}}
Include 3 to 5 meaningful content words in extracted_words. Never include people's names, proper nouns, cities, or titles (Dr, Mr, Ms). fluency_score must be an integer between 60 and 98."""

    try:
        raw_text = await async_get_working_gemini_response(
            prompt=eval_prompt,
            json_mode=True,
            timeout_seconds=10.0,
        )
        if not raw_text:
            return fallback_result

        parsed = clean_json_response(raw_text)
        if not isinstance(parsed, dict):
            parsed = json.loads(raw_text)

        golden = parsed.get("golden_sentence")
        if not isinstance(golden, dict):
            golden = fallback_result["golden_sentence"]

        words = parsed.get("extracted_words")
        if not isinstance(words, list) or len(words) == 0:
            words = fallback_result["extracted_words"]

        score_val = parsed.get("fluency_score", fallback_result["fluency_score"])
        try:
            score_int = max(50, min(100, int(score_val)))
        except Exception:
            score_int = fallback_result["fluency_score"]

        return {
            "session_title": str(
                parsed.get("session_title") or fallback_result["session_title"]
            ).strip(),
            "fluency_score": score_int,
            "coach_feedback": str(
                parsed.get("coach_feedback") or fallback_result["coach_feedback"]
            ).strip(),
            "golden_sentence": {
                "original": str(
                    golden.get("original") or fallback_result["golden_sentence"]["original"]
                ).strip(),
                "improved": str(
                    golden.get("improved") or fallback_result["golden_sentence"]["improved"]
                ).strip(),
                "reason_tr": str(
                    golden.get("reason_tr") or fallback_result["golden_sentence"]["reason_tr"]
                ).strip(),
            },
            "extracted_words": [
                {
                    "word": str(w.get("word") or "").strip(),
                    "turkish_meaning": str(w.get("turkish_meaning") or w.get("translation") or "").strip(),
                    "example_sentence": str(w.get("example_sentence") or w.get("example") or "").strip(),
                }
                for w in words
                if isinstance(w, dict)
                and str(w.get("word") or "").strip()
                and str(w.get("word") or "").strip().lower() not in _PROPER_NOUN_AND_TITLE_STOPSET
                and str(w.get("turkish_meaning") or w.get("translation") or "").strip()
            ][:5]
            or fallback_result["extracted_words"],
        }
    except Exception as err:
        logger.warning(f"Speaking summary dynamic Gemini failed: {err}")
        return fallback_result
