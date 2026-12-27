"""
VocaShip HQ - AI Büyüme & Medya Stüdyosu (Yalnızca Admin)
Çekim gerektirmeyen içerik üretimi (Gemini Flash) + Edge-TTS MP3 seslendirme.
"""

from datetime import datetime, timedelta, timezone
import json
import logging
import os
import re
from typing import Any, Dict, List, Literal, Optional

import edge_tts
import httpx
from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field

from app.api.v1.endpoints.admin import ROUTINE_ADMIN_EVENTS, require_admin
from app.core.database import get_db
from app.core.runtime_guard import runtime_guard
from app.services.gemini_service import async_get_working_gemini_response
from app.services.telemetry_service import fetch_recent_telemetry

logger = logging.getLogger(__name__)
router = APIRouter()

ALLOWED_VOICES_BY_LANG: Dict[str, List[str]] = {
    "tr": ["tr-TR-EmelNeural", "tr-TR-AhmetNeural"],
    "en": ["en-US-JennyNeural", "en-US-GuyNeural"],
}


class HqCampaignRequest(BaseModel):
    target_audience: Literal["students", "teachers", "professionals", "global"] = "students"
    channel: Literal["reels_tiktok", "linkedin", "teacher_outreach", "product_hunt_reddit", "all"] = "all"
    language: Literal["tr", "en"] = "tr"
    learning_notes: Optional[str] = Field(default=None, max_length=4000)


class HqVoiceoverRequest(BaseModel):
    text: str = Field(..., min_length=2, max_length=4000)
    voice: Optional[str] = None
    language: Literal["tr", "en"] = "tr"
    rate: Optional[str] = "+0%"


class HqDispatchWebhookPayload(BaseModel):
    hook: str = ""
    voiceover_text: str = ""
    cta: str = "vocaship.com"
    channel: str = "reels_tiktok"
    language: str = "tr"
    timestamp: Optional[str] = None
    title: Optional[str] = None
    kind: Optional[str] = None
    hashtags: Optional[List[str]] = None


class HqDispatchWebhookRequest(BaseModel):
    webhook_url: Optional[str] = None
    payload: HqDispatchWebhookPayload


class BoardMeetingRequest(BaseModel):
    language: Literal["tr", "en"] = "tr"
    founder_question: Optional[str] = Field(default=None, max_length=2000)
    growth_memory_notes: Optional[str] = Field(default=None, max_length=4000)


def _extract_json_object(raw_text: str) -> Dict[str, Any]:
    cleaned = (raw_text or "").strip()
    if not cleaned:
        raise ValueError("Boş model yanıtı.")
    fence_match = re.search(r"```(?:json)?\s*(\{.*\})\s*```", cleaned, flags=re.DOTALL)
    if fence_match:
        cleaned = fence_match.group(1).strip()
    else:
        first_brace = cleaned.find("{")
        last_brace = cleaned.rfind("}")
        if first_brace != -1 and last_brace > first_brace:
            cleaned = cleaned[first_brace : last_brace + 1]
    parsed = json.loads(cleaned)
    if not isinstance(parsed, dict):
        raise ValueError("JSON kök nesnesi dict değil.")
    return parsed


def _build_fallback_campaign(payload: HqCampaignRequest) -> Dict[str, Any]:
    is_tr = payload.language == "tr"
    default_voice = "tr-TR-EmelNeural" if is_tr else "en-US-JennyNeural"
    if is_tr:
        return {
            "video_scripts": [
                {
                    "id": "script-1",
                    "title": "Kelime Ezberini Unut, Hikayeyle Konuş",
                    "duration_sec": "20 sn",
                    "hook": "İngilizce kelimeleri deftere yazıp 3 gün sonra unutuyor musun?",
                    "voiceover_text": (
                        "İngilizce kelimeleri deftere yazıp üç gün sonra unutuyorsan yöntemini değiştir. "
                        "VocaShip'te tek tıkla seviyene göre hikaye üret, bilmediğin kelimeye dokun ve "
                        "anında akıllı tekrar destene ekle. Üstelik aynı gün yapay zeka mentorla sesli pratik yap. "
                        "Ücretsiz denemek için bio'daki linke tıkla."
                    ),
                    "screen_flow": [
                        "0-4s: Okuma Odası'nda B1 hikaye üretimi ekran kaydı",
                        "4-11s: Bilinmeyen kelimeye tıklayıp anlam + telaffuz kartı ekleme",
                        "11-17s: Speaking Studio'da canlı sesli diyalog başlatma",
                        "17-20s: VocaShip logosu ve ücretsiz başla çağrısı",
                    ],
                    "cta": "Ücretsiz hesabını aç, ilk 50 kelimeni bugün öğren!",
                    "suggested_voice": default_voice,
                },
                {
                    "id": "script-2",
                    "title": "Öğretmenler İçin %88 Hakedişli Canlı Akıllı Tahta",
                    "duration_sec": "22 sn",
                    "hook": "Online dil dersi verirken Zoom ve PDF arasında boğulma.",
                    "voiceover_text": (
                        "Online dil dersi verirken beş farklı uygulama açmana gerek yok. "
                        "VocaShip Akıllı Tahta ile PDF, PowerPoint veya Word dosyanı tek tıkla aç, "
                        "öğrencinle canlı çizim yap ve ders sonunda kelime destesini otomatik paylaş. "
                        "Üstelik bilet gelirinin yüzde seksen sekizi doğrudan senin. Hemen sınıfını kur."
                    ),
                    "screen_flow": [
                        "0-4s: Akıllı tahtada PDF/PPTX yükleme anı",
                        "4-12s: Lazer işaretçi ve canlı not alma + kamera paneli",
                        "12-18s: Tek tıkla sınıf davet kodu paylaşımı",
                        "18-22s: %88 eğitmen hakedişi vurgusu ve CTA",
                    ],
                    "cta": "İlk canlı sınıfını 2 dakikada ücretsiz aç.",
                    "suggested_voice": "tr-TR-AhmetNeural",
                },
                {
                    "id": "script-3",
                    "title": "Canlı Dil Kulüplerinde Gerçek Konuşma Pratiği",
                    "duration_sec": "18 sn",
                    "hook": "İngilizce anlıyorum ama konuşamıyorum diyorsan bunu izle.",
                    "voiceover_text": (
                        "Anlıyorum ama konuşamıyorum döngüsünü kırmanın tek yolu gerçek insanlarla pratik yapmak. "
                        "VocaShip Küresel Dil Kulüpleri'nde seviyene uygun canlı odaya katıl, "
                        "tartışma sorularıyla 25 dakikada akıcılığını aç. Ücretsiz ilk kulüp hakkın seni bekliyor."
                    ),
                    "screen_flow": [
                        "0-5s: Küresel Dil Kulüpleri vitrininde seviye filtresi",
                        "5-13s: Canlı kulüp odasında Amaç & Sorular + Akıllı Tahta geçişi",
                        "13-18s: 'Ücretsiz Katıl' butonu ve VocaShip kapanışı",
                    ],
                    "cta": "Bu haftaki ücretsiz dil kulübüne yerini ayırt!",
                    "suggested_voice": default_voice,
                },
            ],
            "outreach_messages": [
                {
                    "id": "outreach-1",
                    "target_role": "Bağımsız Dil Eğitmenleri (İngilizce / Almanca / İspanyolca)",
                    "channel_hint": "LinkedIn DM / Instagram DM",
                    "subject": "Online dersleriniz için akıllı tahta + %88 hakedişli sınıf altyapısı",
                    "message": (
                        "Merhaba [İsim], online dil dersleri içeriklerinizi inceledim, emeğinize sağlık. "
                        "Dil eğitmenlerinin Zoom + PDF + kelime kartı dağınıklığını tek ekranda çözen VocaShip'i geliştirdik. "
                        "Akıllı tahtada PDF/PPTX açıp canlı çizim yapabiliyor, ders sonunda öğrencilerinize otomatik kelime destesi verebiliyorsunuz. "
                        "Ücretli derslerde %88 eğitmen hakedişi sunuyoruz. Dilerseniz 2 dakikada test edebileceğiniz ücretsiz eğitmen erişimi paylaşabilirim?"
                    ),
                    "follow_up_tip": "48 saat sonra 15 saniyelik akıllı tahta ekran kaydı ekleyerek kısa bir hatırlatma gönderin.",
                },
                {
                    "id": "outreach-2",
                    "target_role": "Dil Öğrenme Toplulukları & Üniversite Kulüp Yöneticileri",
                    "channel_hint": "Discord / WhatsApp / Telegram Topluluk Yöneticisi",
                    "subject": "Topluluğunuza özel canlı konuşma kulübü & çok oyunculu kelime yarışması",
                    "message": (
                        "Selam [İsim], [Topluluk Adı] ekibinin dil pratiği etkinliklerini takip ediyoruz. "
                        "Üyeleriniz için ücretsiz canlı konuşma odası + QR kodla telefondan katılınan Co-op Boss kelime yarışması "
                        "düzenleyebileceğiniz VocaShip altyapısını topluluğunuza açmak isteriz. "
                        "Bu hafta 20 dakikalık mini bir ortak etkinlik denemek ister misiniz?"
                    ),
                    "follow_up_tip": "Etkinlik sonrası en yüksek skorlu 3 üyeye 1 aylık PRO hediye etme teklifi dönüşümü artırır.",
                },
            ],
            "posts": [
                {
                    "id": "post-linkedin",
                    "platform": "LinkedIn",
                    "headline": "Dil öğrenirken 4 ayrı uygulama arasında kaybolmayı neden bitirdik?",
                    "body": (
                        "Çoğu dil öğrencisi aynı döngüde takılıyor:\n"
                        "• Bir uygulamada kelime ezberliyor,\n"
                        "• Başka yerde metin okuyor,\n"
                        "• Konuşma pratiği için cesaret bulamıyor,\n"
                        "• Eğitmenler ise Zoom, PDF ve ödeme takibi arasında zaman kaybediyor.\n\n"
                        "VocaShip'te tüm bu akışı tek bir çalışma alanına topladık:\n"
                        "1. Okuma Odası: Seviyene göre AI hikaye + tek tıkla kelime yakalama\n"
                        "2. Speaking Studio: Altyazısız 'Odak' moduyla gerçek dinleme/konuşma pratiği\n"
                        "3. Canlı Dil Kulüpleri & Akıllı Tahta: PDF/PPTX/Word üzerinde canlı etkileşim\n"
                        "4. Oyun Arenası: QR kodla anında çok oyunculu kelime yarışmaları\n\n"
                        "İlk ücretsiz denemenizi yapıp geri bildiriminizi yorumda paylaşırsanız çok sevinirim."
                    ),
                    "hashtags": ["#VocaShip", "#EdTech", "#DilÖğrenimi", "#AI", "#SaaS"],
                    "best_time": "Salı veya Perşembe 09:30 - 11:00 (TR)",
                },
                {
                    "id": "post-ph-reddit",
                    "platform": "Product Hunt / Reddit",
                    "headline": "I built an all-in-one language learning studio: AI stories, live smartboard clubs & multiplayer vocab battles",
                    "body": (
                        "Hey everyone! After seeing how fragmented language learning tools are (flashcards in one app, "
                        "reading in another, Zoom + PDFs for tutors), I built VocaShip.\n\n"
                        "What you can do right now:\n"
                        "- Generate CEFR-graded stories and tap any word to save into SM-2 spaced repetition decks\n"
                        "- Practice voice conversations with an AI mentor (including a subtitle-free Focus mode)\n"
                        "- Join or host live Language Clubs with a collaborative Smartboard (PDF/PPTX/DOCX)\n"
                        "- Launch live multiplayer vocabulary games via QR code\n\n"
                        "Would love brutal feedback on onboarding and what would make you use it daily!"
                    ),
                    "hashtags": ["#languagelearning", "#edtech", "#buildinpublic", "#sideproject"],
                    "best_time": "Çarşamba 16:00 - 18:00 (TR / ABD sabahı)",
                },
            ],
            "action_plan": [
                {"day": "Gün 1", "focus": "Reels #1 Yayını", "channel": "Instagram Reels / TikTok", "deliverable": "20 sn ekran kaydı + EmelNeural MP3 seslendirme", "metric_to_track": "3 sn tutunma oranı & profil ziyareti"},
                {"day": "Gün 2", "focus": "Eğitmen DM Dalgası", "channel": "LinkedIn / Instagram DM", "deliverable": "15 bağımsız dil eğitmenine kişiselleştirilmiş davet", "metric_to_track": "Yanıt oranı & demo talebi"},
                {"day": "Gün 3", "focus": "LinkedIn Kurucu Hikayesi", "channel": "LinkedIn", "deliverable": "Ürün hikayesi postu + 30 sn GIF/ekran kaydı", "metric_to_track": "Yorum sayısı & site tıklaması"},
                {"day": "Gün 4", "focus": "Reels #2 (Eğitmen Odaklı)", "channel": "TikTok / YouTube Shorts", "deliverable": "Akıllı Tahta + %88 hakediş ekran kaydı", "metric_to_track": "Kaydetme & paylaşım sayısı"},
                {"day": "Gün 5", "focus": "Topluluk İş Birliği", "channel": "Discord / Reddit", "deliverable": "5 dil topluluğuna ortak canlı oyun gecesi teklifi", "metric_to_track": "Kabul eden topluluk sayısı"},
                {"day": "Gün 6", "focus": "Reels #3 (Dil Kulübü)", "channel": "Instagram Reels / Shorts", "deliverable": "Canlı kulüp odası + ücretsiz ilk katılım çağrısı", "metric_to_track": "Yeni ücretsiz kayıt sayısı"},
                {"day": "Gün 7", "focus": "Hafıza Güncelleme & Analiz", "channel": "HQ Ajan Hafızası", "deliverable": "En çok izlenen kanca ve en yüksek dönüşüm notlarını kaydet", "metric_to_track": "Haftalık kayıt -> PRO dönüşüm oranı"},
            ],
        }

    return {
        "video_scripts": [
            {
                "id": "script-1",
                "title": "Stop Memorizing Isolated Word Lists",
                "duration_sec": "20s",
                "hook": "Still writing new vocabulary in a notebook and forgetting it three days later?",
                "voiceover_text": (
                    "If you keep forgetting new vocabulary three days after writing it down, switch your workflow. "
                    "In VocaShip, generate a story at your exact CEFR level, tap any unfamiliar word to save it into "
                    "spaced repetition, and practice speaking it out loud with an AI mentor the same day. "
                    "Try it free via the link in bio."
                ),
                "screen_flow": [
                    "0-4s: Screen capture generating a B1 story in Reading Room",
                    "4-11s: Tapping a word to add it to a smart SM-2 deck",
                    "11-17s: Opening Speaking Studio in subtitle-free Focus mode",
                    "17-20s: VocaShip logo and free signup CTA",
                ],
                "cta": "Start free today and save your first 50 words.",
                "suggested_voice": default_voice,
            },
            {
                "id": "script-2",
                "title": "All-in-One Live Smartboard for Language Tutors",
                "duration_sec": "22s",
                "hook": "Stop juggling Zoom, PDFs, and flashcards during every online lesson.",
                "voiceover_text": (
                    "Online language tutors don't need five separate apps anymore. "
                    "With VocaShip Smartboard, open your PDF, PowerPoint, or Word slides in one click, "
                    "annotate live with your student, and export the lesson vocabulary straight into their deck. "
                    "Plus you keep eighty-eight percent of your paid class revenue. Launch your first room free."
                ),
                "screen_flow": [
                    "0-5s: Uploading a PPTX/PDF directly onto the Smartboard",
                    "5-13s: Live laser pointer, annotations, and dockable video strip",
                    "13-18s: Sharing one-click room invite code",
                    "18-22s: 88% educator payout highlight and CTA",
                ],
                "cta": "Create your first live classroom in 2 minutes.",
                "suggested_voice": "en-US-GuyNeural",
            },
            {
                "id": "script-3",
                "title": "Break the 'I Understand But Can't Speak' Loop",
                "duration_sec": "18s",
                "hook": "Can you understand movies in English, yet freeze the second you have to speak?",
                "voiceover_text": (
                    "The fastest way to break the silence barrier is real-time conversation in a safe room. "
                    "Join a VocaShip Global Language Club at your level, follow guided prompts on the smartboard, "
                    "and turn passive vocabulary into active fluency in twenty-five minutes. Your first club is free."
                ),
                "screen_flow": [
                    "0-5s: Browsing Global Language Clubs by language and CEFR level",
                    "5-13s: Switching between Discussion Prompts and Smartboard live",
                    "13-18s: 'Join Free' click and VocaShip end card",
                ],
                "cta": "Grab your free seat in this week's Language Club.",
                "suggested_voice": default_voice,
            },
        ],
        "outreach_messages": [
            {
                "id": "outreach-1",
                "target_role": "Independent Online Language Tutors",
                "channel_hint": "LinkedIn DM / Instagram DM",
                "subject": "All-in-one smartboard + 88% payout for your online language lessons",
                "message": (
                    "Hi [Name], loved your recent post on teaching languages online! "
                    "We built VocaShip to replace the Zoom + PDF + flashcard juggle for independent tutors: "
                    "you get a collaborative smartboard (PDF/PPTX/DOCX), automatic SM-2 vocab decks for students, "
                    "and an 88% educator revenue split on paid sessions. Would you like a quick free sandbox link to try it?"
                ),
                "follow_up_tip": "Follow up after 48h with a 15-second screen capture of the Smartboard.",
            },
            {
                "id": "outreach-2",
                "target_role": "Language Discord / Study Community Admins",
                "channel_hint": "Discord DM / Reddit Modmail",
                "subject": "Free live speaking club + multiplayer vocab battle night for your community",
                "message": (
                    "Hey [Name], awesome community you've built for [Language] learners! "
                    "We'd love to host a free 20-minute live speaking + QR-code multiplayer vocabulary raid for your members "
                    "using VocaShip—zero downloads needed. Open to testing a casual mini-event this week?"
                ),
                "follow_up_tip": "Offer 1 month of PRO to the top 3 podium winners to boost attendance.",
            },
        ],
        "posts": [
            {
                "id": "post-linkedin",
                "platform": "LinkedIn",
                "headline": "Why we merged reading, AI speaking, live smartboards, and vocab games into one workspace",
                "body": (
                    "Most language learners bounce between 4 disconnected tools—flashcards here, reading there, "
                    "speaking nowhere, and tutors stuck gluing Zoom + PDFs together.\n\n"
                    "With VocaShip, every step feeds the next:\n"
                    "• Reading Room: CEFR-tailored AI stories with one-tap word capture\n"
                    "• Speaking Studio: Subtitle-free Focus mode for real listening & speaking fluency\n"
                    "• Live Language Clubs & Smartboard: Upload PDF/PPTX/Word and annotate together\n"
                    "• Game Arena: Instant QR-code multiplayer vocabulary raids\n\n"
                    "If you're learning or teaching a language this year, I'd love your honest feedback!"
                ),
                "hashtags": ["#EdTech", "#LanguageLearning", "#BuildInPublic", "#AI", "#VocaShip"],
                "best_time": "Tuesday or Thursday 9:00 AM EST",
            },
            {
                "id": "post-ph-reddit",
                "platform": "Product Hunt / Reddit",
                "headline": "Show & Tell: I built VocaShip — AI stories + subtitle-free speaking + live smartboard language clubs",
                "body": (
                    "Hi folks! I got tired of learning words in one app and never actually speaking them, "
                    "so I built VocaShip as an end-to-end language studio.\n\n"
                    "Key features:\n"
                    "1. Tap any word inside CEFR-graded stories to build SM-2 review decks\n"
                    "2. Practice voice chats with an AI mentor (including a no-subtitle Focus mode)\n"
                    "3. Join live peer Language Clubs or tutor classrooms with a collaborative Smartboard\n"
                    "4. Play live multiplayer vocab battles via QR code\n\n"
                    "Free tier includes daily AI practice and 1 free club/month. Roast our onboarding or tell us what's missing!"
                ),
                "hashtags": ["#languagelearning", "#edtech", "#indiehackers", "#saas"],
                "best_time": "Wednesday 10:00 AM EST",
            },
        ],
        "action_plan": [
            {"day": "Day 1", "focus": "Ship Reel #1", "channel": "Reels / TikTok", "deliverable": "20s screen capture + JennyNeural MP3 voiceover", "metric_to_track": "3-second hold rate & bio clicks"},
            {"day": "Day 2", "focus": "Tutor Outreach Wave", "channel": "LinkedIn / IG DM", "deliverable": "Send 15 personalized tutor invites", "metric_to_track": "Reply rate & sandbox signups"},
            {"day": "Day 3", "focus": "Founder Story Post", "channel": "LinkedIn", "deliverable": "Publish workflow story + 25s product clip", "metric_to_track": "Comments & landing page visits"},
            {"day": "Day 4", "focus": "Ship Reel #2 (Tutors)", "channel": "Shorts / TikTok", "deliverable": "Smartboard + 88% payout walkthrough clip", "metric_to_track": "Saves & shares"},
            {"day": "Day 5", "focus": "Community Collab", "channel": "Discord / Reddit", "deliverable": "Pitch 5 language communities a live vocab game night", "metric_to_track": "Confirmed events"},
            {"day": "Day 6", "focus": "Ship Reel #3 (Clubs)", "channel": "Reels / Shorts", "deliverable": "Live Language Club room teaser", "metric_to_track": "Free registrations"},
            {"day": "Day 7", "focus": "Log Growth Memory", "channel": "HQ Growth Memory", "deliverable": "Record top-performing hooks and feed into next sprint", "metric_to_track": "Free-to-PRO conversion rate"},
        ],
    }


def _normalize_campaign_payload(raw: Dict[str, Any], payload: HqCampaignRequest) -> Dict[str, Any]:
    fallback = _build_fallback_campaign(payload)
    default_voice = "tr-TR-EmelNeural" if payload.language == "tr" else "en-US-JennyNeural"

    raw_scripts = raw.get("video_scripts")
    scripts: List[Dict[str, Any]] = []
    if isinstance(raw_scripts, list):
        for idx, item in enumerate(raw_scripts[:3]):
            if not isinstance(item, dict):
                continue
            flow = item.get("screen_flow")
            if isinstance(flow, str):
                flow_list = [line.strip() for line in flow.splitlines() if line.strip()]
            elif isinstance(flow, list):
                flow_list = [str(x).strip() for x in flow if str(x).strip()]
            else:
                flow_list = []
            voice_val = str(item.get("suggested_voice") or default_voice).strip()
            if "Neural" not in voice_val:
                voice_val = default_voice
            scripts.append(
                {
                    "id": str(item.get("id") or f"script-{idx + 1}"),
                    "title": str(item.get("title") or f"Senaryo #{idx + 1}").strip(),
                    "duration_sec": str(item.get("duration_sec") or "20s").strip(),
                    "hook": str(item.get("hook") or "").strip(),
                    "voiceover_text": str(item.get("voiceover_text") or "").strip(),
                    "screen_flow": flow_list,
                    "cta": str(item.get("cta") or "").strip(),
                    "suggested_voice": voice_val,
                }
            )
    if len(scripts) < 3:
        for fb in fallback["video_scripts"][len(scripts) : 3]:
            scripts.append(fb)

    raw_outreach = raw.get("outreach_messages")
    outreach: List[Dict[str, Any]] = []
    if isinstance(raw_outreach, list):
        for idx, item in enumerate(raw_outreach[:2]):
            if not isinstance(item, dict):
                continue
            outreach.append(
                {
                    "id": str(item.get("id") or f"outreach-{idx + 1}"),
                    "target_role": str(item.get("target_role") or "").strip(),
                    "channel_hint": str(item.get("channel_hint") or "DM / E-posta").strip(),
                    "subject": str(item.get("subject") or "").strip(),
                    "message": str(item.get("message") or "").strip(),
                    "follow_up_tip": str(item.get("follow_up_tip") or "").strip(),
                }
            )
    if len(outreach) < 2:
        for fb in fallback["outreach_messages"][len(outreach) : 2]:
            outreach.append(fb)

    raw_posts = raw.get("posts")
    posts: List[Dict[str, Any]] = []
    if isinstance(raw_posts, list):
        for idx, item in enumerate(raw_posts[:2]):
            if not isinstance(item, dict):
                continue
            raw_tags = item.get("hashtags")
            if isinstance(raw_tags, list):
                tags = [str(t).strip() for t in raw_tags if str(t).strip()]
            elif isinstance(raw_tags, str):
                tags = [t.strip() for t in raw_tags.split() if t.strip()]
            else:
                tags = []
            posts.append(
                {
                    "id": str(item.get("id") or f"post-{idx + 1}"),
                    "platform": str(item.get("platform") or ("LinkedIn" if idx == 0 else "Product Hunt / Reddit")).strip(),
                    "headline": str(item.get("headline") or "").strip(),
                    "body": str(item.get("body") or "").strip(),
                    "hashtags": tags,
                    "best_time": str(item.get("best_time") or "").strip(),
                }
            )
    if len(posts) < 2:
        for fb in fallback["posts"][len(posts) : 2]:
            posts.append(fb)

    raw_plan = raw.get("action_plan")
    action_plan: List[Dict[str, Any]] = []
    if isinstance(raw_plan, list):
        for idx, item in enumerate(raw_plan[:7]):
            if not isinstance(item, dict):
                continue
            day_default = f"Gün {idx + 1}" if payload.language == "tr" else f"Day {idx + 1}"
            action_plan.append(
                {
                    "day": str(item.get("day") or day_default).strip(),
                    "focus": str(item.get("focus") or "").strip(),
                    "channel": str(item.get("channel") or "").strip(),
                    "deliverable": str(item.get("deliverable") or "").strip(),
                    "metric_to_track": str(item.get("metric_to_track") or "").strip(),
                }
            )
    if len(action_plan) < 7:
        for fb in fallback["action_plan"][len(action_plan) : 7]:
            action_plan.append(fb)

    return {
        "video_scripts": scripts,
        "outreach_messages": outreach,
        "posts": posts,
        "action_plan": action_plan,
    }


@router.post("/generate-campaign", status_code=status.HTTP_200_OK)
async def generate_hq_campaign(
    payload: HqCampaignRequest,
    _admin_user: dict = Depends(require_admin),
):
    """
    Yalnızca Admin: 4 büyüme ajanının çıktılarını (3 kısa video senaryosu,
    2 eğitmen/topluluk davet mesajı, 1 LinkedIn + 1 Product Hunt/Reddit postu
    ve 7 günlük aksiyon planı) tek JSON yanıtında üretir.
    """
    lang_name = "Turkish" if payload.language == "tr" else "English"
    voices_hint = "tr-TR-EmelNeural or tr-TR-AhmetNeural" if payload.language == "tr" else "en-US-JennyNeural or en-US-GuyNeural"
    memory_block = (payload.learning_notes or "").strip()

    system_instruction = (
        "You are the VocaShip AI Growth & Media Studio — a coordinated 4-agent team:\n"
        "1. Faceless Short-Video Director (15-25s Reels/TikTok/Shorts screen-recording scripts)\n"
        "2. Teacher & Community Outreach Strategist (warm, non-spammy copy-paste DMs)\n"
        "3. Social & Launch Copywriter (LinkedIn founder post + Product Hunt/Reddit draft)\n"
        "4. 7-Day Growth Execution Planner\n\n"
        "About VocaShip:\n"
        "- All-in-one language learning platform: CEFR-graded AI Reading Room, SM-2 Smart Word Pool, "
        "AI Speaking Studio (with subtitle-free Focus mode), Global Language Clubs, Interactive Smartboard "
        "(PDF/PPTX/Word/Excel + virtual background), Multiplayer QR Game Arena (Co-op Boss Raid, Treasure Raid, Speed Recall), "
        "and Paid Classrooms/Clubs where tutors keep 88% of revenue.\n"
        "- Referrals: Friend gets 10% off 1st-month fee; Referrer earns 30% of discounted 1st-month fee.\n\n"
        "Rules:\n"
        f"- Write EVERY field strictly in {lang_name}.\n"
        "- Output ONLY valid JSON matching the exact schema requested. No markdown fences or extra prose.\n"
        "- For `voiceover_text`, write pure natural spoken sentences suitable for direct TTS narration "
        "(no brackets, no stage directions, no emojis, 35-65 words so it reads cleanly in 15-25 seconds).\n"
        "- Keep messaging crisp, high-retention, honest, and zero-fluff."
    )

    prompt = f"""
Generate a complete faceless growth campaign pack for VocaShip with these parameters:
- target_audience: {payload.target_audience}
- primary_channel_focus: {payload.channel}
- output_language: {lang_name}
- preferred_tts_voices: {voices_hint}

{f"HIGH-PRIORITY PERFORMANCE LEARNING MEMORY FROM PREVIOUS SPRINTS (adapt hooks, angles, and CTAs directly based on these learnings):{chr(10)}{memory_block}" if memory_block else "No previous learning notes provided; prioritize fresh high-curiosity hooks and clear product demos."}

Return a single JSON object with EXACTLY these 4 keys:
{{
  "video_scripts": [
    {{
      "id": "script-1",
      "title": "...",
      "duration_sec": "20s",
      "hook": "First 2-second scroll-stopping hook",
      "voiceover_text": "Clean spoken narration text for Edge-TTS (no brackets/emojis, 15-25s)",
      "screen_flow": ["0-4s: ...", "4-12s: ...", "12-18s: ...", "18-22s: ..."],
      "cta": "Clear call to action",
      "suggested_voice": "{voices_hint.split(' or ')[0]}"
    }}
  ],
  "outreach_messages": [
    {{
      "id": "outreach-1",
      "target_role": "...",
      "channel_hint": "...",
      "subject": "...",
      "message": "Ready-to-paste outreach message",
      "follow_up_tip": "..."
    }}
  ],
  "posts": [
    {{
      "id": "post-linkedin",
      "platform": "LinkedIn",
      "headline": "...",
      "body": "Well-spaced engaging post body",
      "hashtags": ["#VocaShip", "#EdTech"],
      "best_time": "..."
    }},
    {{
      "id": "post-ph-reddit",
      "platform": "Product Hunt / Reddit",
      "headline": "...",
      "body": "Authentic community launch/feedback draft",
      "hashtags": ["#languagelearning", "#edtech"],
      "best_time": "..."
    }}
  ],
  "action_plan": [
    {{
      "day": "{'Gün 1' if payload.language == 'tr' else 'Day 1'}",
      "focus": "...",
      "channel": "...",
      "deliverable": "...",
      "metric_to_track": "..."
    }}
  ]
}}

Requirements:
- `video_scripts`: exactly 3 items (15-25 seconds each, faceless screen-recording friendly).
- `outreach_messages`: exactly 2 items (1 for language teachers/tutors, 1 for language communities/clubs).
- `posts`: exactly 2 items (1 LinkedIn post + 1 Product Hunt / Reddit draft).
- `action_plan`: exactly 7 items (Day 1 through Day 7).
""".strip()

    source = "gemini"
    warning_msg: Optional[str] = None
    try:
        raw_reply = await async_get_working_gemini_response(
            prompt=prompt,
            json_mode=True,
            system_instruction=system_instruction,
            timeout_seconds=45.0,
        )
        parsed = _extract_json_object(raw_reply)
        normalized = _normalize_campaign_payload(parsed, payload)
    except Exception as exc:
        logger.warning(f"[HQ Campaign] Gemini fallback triggered: {exc}")
        source = "fallback"
        warning_msg = f"Gemini yanıtı zaman aşımına uğradı veya ayrıştırılamadı; hazır stüdyo şablonu döndürüldü ({type(exc).__name__})."
        normalized = _build_fallback_campaign(payload)

    return {
        "success": True,
        "source": source,
        "warning": warning_msg,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "params": payload.model_dump(),
        **normalized,
    }


def _resolve_hq_voice(voice: Optional[str], language: str) -> str:
    candidate = (voice or "").strip()
    if candidate and re.fullmatch(r"[a-z]{2}-[A-Z]{2}-[A-Za-z0-9]+Neural", candidate):
        return candidate
    if language == "en":
        return "en-US-JennyNeural"
    return "tr-TR-EmelNeural"


def _resolve_hq_rate(rate: Optional[str]) -> str:
    cleaned = (rate or "+0%").strip()
    if re.fullmatch(r"[+-]\d{1,2}%", cleaned):
        return cleaned
    return "+0%"


@router.post("/voiceover", status_code=status.HTTP_200_OK)
async def generate_hq_voiceover(
    payload: HqVoiceoverRequest,
    _admin_user: dict = Depends(require_admin),
):
    """
    Yalnızca Admin: Edge-TTS kullanarak verilen senaryo metnini doğrudan
    indirilebilir/dinlenebilir audio/mpeg (MP3) olarak üretir.
    """
    clean_text = re.sub(r"\s+", " ", (payload.text or "").strip())
    if len(clean_text) < 2:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Seslendirilecek metin boş olamaz.",
        )

    resolved_voice = _resolve_hq_voice(payload.voice, payload.language)
    resolved_rate = _resolve_hq_rate(payload.rate)

    audio_chunks: List[bytes] = []
    try:
        communicate = edge_tts.Communicate(clean_text, resolved_voice, rate=resolved_rate)
        async for chunk in communicate.stream():
            if chunk.get("type") == "audio" and chunk.get("data"):
                audio_chunks.append(chunk["data"])
    except Exception as exc:
        logger.error(f"[HQ Voiceover] Edge-TTS failed ({resolved_voice}): {exc}")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Edge-TTS seslendirme hatası: {exc}",
        )

    audio_bytes = b"".join(audio_chunks)
    if not audio_bytes:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Edge-TTS boş ses çıktısı döndürdü.",
        )

    safe_voice_slug = resolved_voice.lower().replace("neural", "")
    filename = f"vocaship-hq-{safe_voice_slug}.mp3"
    return Response(
        content=audio_bytes,
        media_type="audio/mpeg",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
            "X-HQ-Voice": resolved_voice,
        },
    )


@router.post("/dispatch-webhook", status_code=status.HTTP_200_OK)
async def dispatch_hq_webhook(
    req: HqDispatchWebhookRequest,
    _admin_user: dict = Depends(require_admin),
):
    """
    Yalnızca Admin: Üretilen kampanya/senaryo/post verisini dış otomasyon aracına
    (n8n, Make.com vb.) HTTP POST ile iletir.
    """
    target_url = (req.webhook_url or "").strip() or (
        os.getenv("HQ_AUTOMATION_WEBHOOK_URL") or ""
    ).strip()
    if not target_url:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Webhook URL boş. Panelden n8n/Make.com webhook adresini girin veya HQ_AUTOMATION_WEBHOOK_URL tanımlayın.",
        )
    if not (target_url.startswith("https://") or target_url.startswith("http://")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Webhook URL http:// veya https:// ile başlamalıdır.",
        )

    body_dict = req.payload.model_dump()
    if not body_dict.get("timestamp"):
        body_dict["timestamp"] = datetime.now(timezone.utc).isoformat()
    body_dict["source"] = "vocaship_hq"

    try:
        async with httpx.AsyncClient(timeout=15.0, follow_redirects=True) as client:
            resp = await client.post(
                target_url,
                json=body_dict,
                headers={
                    "Content-Type": "application/json",
                    "User-Agent": "VocaShip-HQ-Dispatcher/1.0",
                },
            )
    except httpx.TimeoutException:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="Webhook hedefi 15 saniye içinde yanıt vermedi.",
        )
    except httpx.RequestError as exc:
        logger.warning(f"[HQ Webhook] Request error ({target_url}): {exc}")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Webhook bağlantısı kurulamadı: {exc}",
        )

    is_ok = 200 <= resp.status_code < 300
    return {
        "ok": is_ok,
        "status_code": resp.status_code,
        "target_url": target_url,
        "dispatched_at": datetime.now(timezone.utc).isoformat(),
        "response_preview": (resp.text or "")[:300],
    }


def _collect_boardroom_metrics(db: Any) -> Dict[str, Any]:
    """
    Supabase ve runtime_guard üzerinden salt okunur canlı sistem metrikleri toplar.
    Tablo/bağlantı hatasında asla exception fırlatmaz; güvenli 0/'bilinmiyor' fallback döndürür.
    """
    now_utc = datetime.now(timezone.utc)
    cutoff_24h = now_utc - timedelta(hours=24)

    total_users = 0
    pro_users = 0
    free_users = 0
    users_data_status = "ok"

    try:
        if db is not None:
            res = db.table("users").select("id, role, is_pro, plan_tier, subscription_status").execute()
            rows = res.data or []
            total_users = len(rows)
            for u in rows:
                role = str(u.get("role") or "user").lower().strip()
                sub_status = str(u.get("subscription_status") or "").lower().strip()
                plan_tier = str(u.get("plan_tier") or "").lower().strip()
                is_pro_user = (
                    role == "admin"
                    or bool(u.get("is_pro"))
                    or plan_tier == "pro"
                    or sub_status in ("active", "trial")
                )
                if is_pro_user:
                    pro_users += 1
                else:
                    free_users += 1
        else:
            users_data_status = "bilinmiyor"
    except Exception as exc:
        logger.warning(f"[HQ Boardroom] users metric fallback: {exc}")
        users_data_status = "bilinmiyor"

    active_classes = 0
    classes_data_status = "ok"
    try:
        if db is not None:
            sess_res = db.table("class_sessions").select("id, status").execute()
            for s in sess_res.data or []:
                st = str(s.get("status") or "").lower().strip()
                if st in ("scheduled", "live"):
                    active_classes += 1
        else:
            classes_data_status = "bilinmiyor"
    except Exception as exc:
        logger.warning(f"[HQ Boardroom] class_sessions metric fallback: {exc}")
        classes_data_status = "bilinmiyor"

    ai_circuit_open = False
    blocked_ips_count = 0
    ai_error_rate_1m = 0.0
    try:
        rg_status = runtime_guard.get_status() or {}
        ai_circuit_open = bool(rg_status.get("ai_circuit_open", False))
        blocked_ips_count = int(rg_status.get("blocked_ips_count", 0) or 0)
        ai_error_rate_1m = float(rg_status.get("ai_error_rate_1m", 0.0) or 0.0)
    except Exception as exc:
        logger.warning(f"[HQ Boardroom] runtime_guard fallback: {exc}")

    recent_critical_alerts = 0
    recent_critical_only = 0
    recent_warnings_only = 0
    try:
        telemetry_24h = fetch_recent_telemetry(db, hours=24) if db is not None else []
        for ev in telemetry_24h or []:
            raw_dt = str(ev.get("created_at") or "").strip()
            if raw_dt:
                try:
                    iso_norm = raw_dt[:-1] + "+00:00" if raw_dt.endswith("Z") else raw_dt
                    ev_dt = datetime.fromisoformat(iso_norm)
                    if ev_dt.tzinfo is None:
                        ev_dt = ev_dt.replace(tzinfo=timezone.utc)
                    if ev_dt.astimezone(timezone.utc) < cutoff_24h:
                        continue
                except Exception:
                    pass
            et_norm = str(ev.get("event_type") or "").strip().lower()
            if et_norm in ROUTINE_ADMIN_EVENTS:
                continue
            sev = str(ev.get("severity") or "").strip().lower()
            if sev == "critical":
                recent_critical_only += 1
                recent_critical_alerts += 1
            elif sev == "warning":
                recent_warnings_only += 1
                recent_critical_alerts += 1
    except Exception as exc:
        logger.warning(f"[HQ Boardroom] telemetry metric fallback: {exc}")

    if ai_circuit_open or recent_critical_only > 0 or blocked_ips_count >= 5:
        risk_level = "HIGH"
    elif recent_warnings_only >= 3 or blocked_ips_count > 0 or ai_error_rate_1m >= 20.0:
        risk_level = "MEDIUM"
    else:
        risk_level = "LOW"

    return {
        "total_users": total_users,
        "pro_users": pro_users,
        "free_users": free_users,
        "active_classes": active_classes,
        "risk_level": risk_level,
        "ai_circuit_open": ai_circuit_open,
        "blocked_ips_count": blocked_ips_count,
        "ai_error_rate_1m": ai_error_rate_1m,
        "recent_critical_alerts": recent_critical_alerts,
        "recent_critical_only": recent_critical_only,
        "recent_warnings_only": recent_warnings_only,
        "users_data_status": users_data_status,
        "classes_data_status": classes_data_status,
    }


def _build_fallback_board_report(
    metrics: Dict[str, Any],
    language: str,
    founder_question: Optional[str] = None,
) -> Dict[str, Any]:
    total = metrics["total_users"]
    pro = metrics["pro_users"]
    free = metrics["free_users"]
    classes = metrics["active_classes"]
    risk = metrics["risk_level"]
    alerts = metrics["recent_critical_alerts"]
    circuit_open = metrics["ai_circuit_open"]
    blocked = metrics["blocked_ips_count"]
    conv_rate = round((pro / total) * 100.0, 1) if total > 0 else 0.0
    q_note = (founder_question or "").strip()

    if language == "tr":
        return {
            "metrics_snapshot": {
                "total_users": total,
                "pro_users": pro,
                "free_users": free,
                "active_classes": classes,
                "risk_level": risk,
                "ai_circuit_open": circuit_open,
                "blocked_ips_count": blocked,
                "recent_critical_alerts": alerts,
            },
            "cfo": {
                "headline": f"PRO Dönüşüm Oranı %{conv_rate} ({pro}/{total})",
                "analysis": (
                    f"Toplam {total} kullanıcı içinde {pro} PRO ve {free} ücretsiz hesap bulunuyor. "
                    "Mevcut aşamada en yüksek kaldıraç, ücretsiz kullanıcıların günlük AI/kulüp limitine takıldığı anlarda "
                    "davet indirimiyle (ilk ayda %10) PRO geçişini hızlandırmak ve ücretli sınıf/kulüp komisyonlarını (%12) büyütmektir."
                ),
                "recommendations": [
                    "Ücretsiz planda kota uyarısı gören kullanıcılara yıllık PRO tasarruf avantajını net göster.",
                    "Bağımsız eğitmenlere %88 hakediş avantajıyla ücretli mini atölye açmaları için ilk 10 kişilik pilot programı başlat.",
                ],
            },
            "cmo": {
                "headline": f"Aktif {free} Ücretsiz Kullanıcı ve Organik Büyüme Fırsatı",
                "analysis": (
                    "Yeni kullanıcı ediniminde çekimsiz kısa ekran kaydı videoları (Reels/Shorts) ile doğrudan "
                    "Okuma Odası → Speaking Odak Modu akışını göstermek en düşük maliyetli büyüme kanalıdır. "
                    "Referans kodunun çift taraflı yapısı (%10 indirim / %30 komisyon) mevcut kullanıcıları dağıtım kanalına çevirir."
                ),
                "recommendations": [
                    "Haftalık 3 adet 20 saniyelik Edge-TTS seslendirmeli ekran kaydı Reels içeriğini düzenli yayınla.",
                    "Her hafta 15 bağımsız dil eğitmenine kişiselleştirilmiş Akıllı Tahta davet DM'i gönder.",
                ],
            },
            "cto": {
                "headline": f"Sistem Risk Seviyesi: {risk} • AI Devresi {'AÇIK' if circuit_open else 'KAPALI'}",
                "analysis": (
                    f"Son 24 saatte {alerts} adet kritik/uyarı telemetri kaydı ve {blocked} adet engellenmiş IP görünüyor. "
                    "AI maliyetlerini kontrol altında tutmak için Gemini Flash zinciri ve günlük kota koruması devrede tutulmalıdır. "
                    "Ölçekleme öncesi en kritik odak, canlı sınıf/tahta senkronizasyonu ve ödeme webhook güvenilirliğidir."
                ),
                "recommendations": [
                    "AI devre kesici veya rate-limit uyarılarını haftalık takip edip kritik hataları kök nedeninde kapat.",
                    "Ödeme (Paddle/cüzdan) ve referans komisyonu akışlarında uçtan uca izleme/test senaryolarını düzenli doğrula.",
                ],
            },
            "coo": {
                "headline": f"Aktif/Planlı Canlı Sınıf Sayısı: {classes}",
                "analysis": (
                    f"Sistemde şu an {classes} adet planlı veya canlı sınıf oturumu bulunuyor. "
                    "Eğitmenlerin ilk odayı 2 dakika içinde açıp PDF/PPTX yükleyerek dersi sorunsuz bitirebilmesi "
                    "tekrar eden oturum oranını ve platform içi cüzdan kullanımını doğrudan belirler."
                ),
                "recommendations": [
                    "İlk canlı dersini açan eğitmenler için kısa 3 adımlı başlangıç kontrol listesi uygula.",
                    "Haftalık kulüp takvimini boş bırakmayıp en az 2 sabit ücretsiz topluluk oturumuyla doluluğu koru.",
                ],
            },
            "cpo": {
                "headline": "Okuma → SM-2 → Speaking/Writing Kapalı Öğrenme Döngüsü Değerlendirmesi",
                "analysis": (
                    "VocaShip'in pedagojik gücü, öğrencinin Okuma Odası'nda CEFR seviyesine uygun içerikte yakaladığı "
                    "kelimeleri SM-2 aralıklı tekrarla pekiştirip aynı gün Speaking Studio (altyazısız Odak modu) ve "
                    "Writing Studio içinde aktif üretime çevirmesidir. Bilişsel yükü düşürmek için tek ekranda net "
                    "bir sonraki adım yönlendirmesi kritik önem taşır."
                ),
                "recommendations": [
                    "Hikaye veya Speaking oturumu sonunda öğrencinin zayıf kaldığı 3-5 kelimeyi tek tıkla SM-2 tekrarına yönlendir.",
                    "CEFR seviye uyumunu korumak için A1–B2 geçişlerinde bilişsel yükü artıran karmaşık metinleri kısa parçalara böl.",
                ],
            },
            "ceo": {
                "executive_summary": (
                    f"VocaShip şu an {total} kullanıcı ({pro} PRO / {free} ücretsiz), {classes} aktif/planlı sınıf ve "
                    f"{risk} risk seviyesiyle ilerliyor. "
                    + (f"Kurucunun sorusu ('{q_note[:120]}') doğrultusunda: " if q_note else "")
                    + "Önümüzdeki 7 günde ana odak; ücretsiz kullanıcı aktivasyonu, eğitmen kaynaklı canlı sınıf sayısını artırma ve AI/sistem kararlılığını koruma olmalıdır."
                ),
                "top_3_priorities": [
                    "Ücretsiz kullanıcıları ilk 48 saatte Okuma + Speaking Odak + 1 ücretsiz kulüp deneyimine taşıyıp PRO dönüşümünü artır.",
                    "Eğitmen DM dalgası ile aktif/planlı canlı sınıf sayısını büyüt ve %88 hakediş hikayesini görünür kıl.",
                    "HQ Video & Otomasyon hattıyla haftalık 3 çekimsiz Reels çıkarıp performans notlarını growth_memory içine kaydet.",
                ],
                "risk_watch": (
                    "AI devresi açık görünüyor; öncelikle Gemini hata oranını ve 24 saatlik telemetri kayıtlarını inceleyin."
                    if circuit_open or risk == "HIGH"
                    else f"Anlık risk {risk}; son 24 saatte {alerts} uyarı ve {blocked} engelli IP izleniyor."
                ),
            },
        }

    return {
        "metrics_snapshot": {
            "total_users": total,
            "pro_users": pro,
            "free_users": free,
            "active_classes": classes,
            "risk_level": risk,
            "ai_circuit_open": circuit_open,
            "blocked_ips_count": blocked,
            "recent_critical_alerts": alerts,
        },
        "cfo": {
            "headline": f"PRO Conversion Rate: {conv_rate}% ({pro}/{total})",
            "analysis": (
                f"There are currently {pro} PRO and {free} free accounts out of {total} total users. "
                "Near-term unit economics improve fastest by converting quota-hitting free users via the 10% first-month invite discount "
                "and growing paid classroom/club GMV (12% platform fee)."
            ),
            "recommendations": [
                "Highlight annual PRO savings clearly at daily AI and monthly club quota prompts.",
                "Launch a pilot cohort of 10 independent language tutors leveraging the 88% revenue split.",
            ],
        },
        "cmo": {
            "headline": f"{free} Free Users Ready for Activation & Referral Loops",
            "analysis": (
                "Faceless 15-25s screen-recording Reels showcasing Reading Room to subtitle-free Speaking Focus mode "
                "remain the highest-leverage organic acquisition channel. Two-sided referral rewards (10% off / 30% payout) turn users into advocates."
            ),
            "recommendations": [
                "Ship 3 Edge-TTS narrated screen-capture Reels every week targeting clear pain points.",
                "Run a focused DM campaign reaching 15 language tutors per week with a Smartboard teaser.",
            ],
        },
        "cto": {
            "headline": f"System Risk: {risk} • AI Circuit {'OPEN' if circuit_open else 'CLOSED'}",
            "analysis": (
                f"Telemetry recorded {alerts} critical/warning alerts in the past 24h and {blocked} blocked IPs. "
                "Keep the Gemini Flash fallback chain and strict quota enforcement active to protect margins as concurrency grows."
            ),
            "recommendations": [
                "Review 24h telemetry warnings weekly and eliminate recurring error paths.",
                "Periodically verify end-to-end checkout, webhook, and referral reversal flows.",
            ],
        },
        "coo": {
            "headline": f"Scheduled/Live Class Sessions: {classes}",
            "analysis": (
                f"There are {classes} scheduled or live class sessions right now. "
                "Smooth tutor onboarding—launching a room and loading PDF/PPTX slides within 2 minutes—drives repeat session retention."
            ),
            "recommendations": [
                "Provide a lightweight 3-step launch checklist for first-time tutors.",
                "Anchor the weekly calendar with at least 2 recurring free community club rooms.",
            ],
        },
        "cpo": {
            "headline": "Closed-Loop Pedagogy Review: Reading → SM-2 → Speaking/Writing",
            "analysis": (
                "VocaShip's core pedagogical advantage is turning passive words discovered in CEFR-graded Reading Room stories "
                "into SM-2 spaced repetition items and activating them immediately in Speaking Studio (Focus mode) and Writing Studio. "
                "Reducing cognitive load with a clear single next step keeps learners progressing consistently."
            ),
            "recommendations": [
                "Surface a one-tap review prompt linking the top 3-5 unfamiliar words after each Reading or Speaking session.",
                "Keep CEFR progression smooth by chunking higher-complexity passages into shorter, low-friction comprehension steps.",
            ],
        },
        "ceo": {
            "executive_summary": (
                f"VocaShip stands at {total} users ({pro} PRO / {free} free), {classes} scheduled/live classes, and {risk} risk level. "
                + (f"Regarding the founder's question ('{q_note[:120]}'): " if q_note else "")
                + "For the next 7 days, concentrate on first-session activation, tutor-led live room supply, and operational reliability."
            ),
            "top_3_priorities": [
                "Guide free users through Reading + Speaking Focus + 1 free club within 48 hours to lift PRO conversion.",
                "Expand active/scheduled live classes via direct tutor outreach emphasizing the 88% payout split.",
                "Publish 3 faceless Reels via the HQ pipeline and log results into growth_memory for the next sprint.",
            ],
            "risk_watch": (
                "AI circuit breaker is open; inspect Gemini error rates and 24h critical telemetry immediately."
                if circuit_open or risk == "HIGH"
                else f"Current risk is {risk} with {alerts} 24h alerts and {blocked} blocked IPs under watch."
            ),
        },
    }


def _normalize_c_suite_block(raw_block: Any, fallback_block: Dict[str, Any]) -> Dict[str, Any]:
    if not isinstance(raw_block, dict):
        return fallback_block
    headline = str(raw_block.get("headline") or fallback_block.get("headline") or "").strip()
    analysis = str(raw_block.get("analysis") or fallback_block.get("analysis") or "").strip()
    raw_recs = raw_block.get("recommendations")
    recs: List[str] = []
    if isinstance(raw_recs, list):
        recs = [str(x).strip() for x in raw_recs if str(x).strip()][:4]
    if not recs:
        recs = list(fallback_block.get("recommendations") or [])
    return {
        "headline": headline,
        "analysis": analysis,
        "recommendations": recs,
    }


def _normalize_board_report(
    raw: Dict[str, Any],
    metrics: Dict[str, Any],
    language: str,
    founder_question: Optional[str] = None,
) -> Dict[str, Any]:
    fb = _build_fallback_board_report(metrics, language, founder_question)
    raw_ceo = raw.get("ceo") if isinstance(raw.get("ceo"), dict) else {}
    raw_priorities = raw_ceo.get("top_3_priorities")
    priorities: List[str] = []
    if isinstance(raw_priorities, list):
        priorities = [str(x).strip() for x in raw_priorities if str(x).strip()][:3]
    if len(priorities) < 3:
        for item in fb["ceo"]["top_3_priorities"][len(priorities) : 3]:
            priorities.append(item)

    return {
        "metrics_snapshot": {
            "total_users": int(metrics["total_users"]),
            "pro_users": int(metrics["pro_users"]),
            "free_users": int(metrics["free_users"]),
            "active_classes": int(metrics["active_classes"]),
            "risk_level": str(metrics["risk_level"]),
            "ai_circuit_open": bool(metrics["ai_circuit_open"]),
            "blocked_ips_count": int(metrics["blocked_ips_count"]),
            "recent_critical_alerts": int(metrics["recent_critical_alerts"]),
        },
        "cfo": _normalize_c_suite_block(raw.get("cfo"), fb["cfo"]),
        "cmo": _normalize_c_suite_block(raw.get("cmo"), fb["cmo"]),
        "cto": _normalize_c_suite_block(raw.get("cto"), fb["cto"]),
        "coo": _normalize_c_suite_block(raw.get("coo"), fb["coo"]),
        "cpo": _normalize_c_suite_block(raw.get("cpo"), fb["cpo"]),
        "ceo": {
            "executive_summary": str(raw_ceo.get("executive_summary") or fb["ceo"]["executive_summary"]).strip(),
            "top_3_priorities": priorities,
            "risk_watch": str(raw_ceo.get("risk_watch") or fb["ceo"]["risk_watch"]).strip(),
        },
    }


@router.post("/board-meeting", status_code=status.HTTP_200_OK)
async def run_hq_board_meeting(
    payload: BoardMeetingRequest,
    db: Any = Depends(get_db),
    _admin_user: dict = Depends(require_admin),
):
    """
    Yalnızca Admin: Canlı Supabase ve runtime_guard verilerini salt okunur okuyarak
    6'lı AI Yönetim Kurulu (CFO, CMO, CTO, COO, CPO, CEO) haftalık raporunu üretir.
    """
    metrics = _collect_boardroom_metrics(db)
    lang_name = "Turkish" if payload.language == "tr" else "English"
    founder_q = (payload.founder_question or "").strip()
    growth_notes = (payload.growth_memory_notes or "").strip()

    system_instruction = (
        "You are VocaShip's 6-member Executive AI Boardroom (CFO, CMO, CTO, COO, CPO/Pedagogy Director, CEO).\n"
        "You advise the solo founder using live read-only platform metrics and growth memory notes.\n"
        "Business context:\n"
        "- VocaShip is an all-in-one language learning platform: CEFR AI Reading Room, SM-2 Smart Word Pool, "
        "AI Speaking Studio (with subtitle-free Focus mode), Writing Studio, Global Language Clubs, Interactive Smartboard "
        "(PDF/PPTX/Word/Excel), QR Multiplayer Game Arena, and Paid Classrooms/Clubs (88% tutor / 12% platform split).\n"
        "- Monetization: Free tier (daily AI quotas, 50 saved words, 1 free club/month) vs PRO ($7.99/mo or $59/yr; TRY 149/mo or 1099/yr).\n"
        "- Referrals: Friend gets 10% off 1st-month fee; Referrer gets 30% of discounted 1st-month fee.\n\n"
        "Rules:\n"
        f"- Write EVERY text field strictly in {lang_name}.\n"
        "- Ground every insight strictly in the provided live metrics (never invent fake revenue or fake user counts).\n"
        "- Output ONLY valid JSON matching the exact schema requested. No markdown fences or extra commentary.\n"
        "- Be direct, candid, prioritized, and actionable like a real startup board meeting."
    )

    prompt = f"""
Live read-only metrics snapshot from Supabase & runtime_guard:
{json.dumps(metrics, ensure_ascii=False, indent=2)}

Founder's specific question for this board meeting:
{founder_q if founder_q else "No specific question provided; deliver a crisp weekly executive review."}

Growth studio performance memory notes (from previous marketing experiments):
{growth_notes if growth_notes else "No growth memory entries logged yet."}

Return a single JSON object with EXACTLY these top-level keys:
{{
  "metrics_snapshot": {{
    "total_users": {metrics["total_users"]},
    "pro_users": {metrics["pro_users"]},
    "free_users": {metrics["free_users"]},
    "active_classes": {metrics["active_classes"]},
    "risk_level": "{metrics["risk_level"]}"
  }},
  "cfo": {{ "headline": "...", "analysis": "...", "recommendations": ["...", "..."] }},
  "cmo": {{ "headline": "...", "analysis": "...", "recommendations": ["...", "..."] }},
  "cto": {{ "headline": "...", "analysis": "...", "recommendations": ["...", "..."] }},
  "coo": {{ "headline": "...", "analysis": "...", "recommendations": ["...", "..."] }},
  "cpo": {{ "headline": "...", "analysis": "...", "recommendations": ["...", "..."] }},
  "ceo": {{ "executive_summary": "...", "top_3_priorities": ["...", "...", "..."], "risk_watch": "..." }}
}}

Focus of each executive:
- CFO: Unit economics, Free->PRO conversion, pricing, referral CAC/payback, 12% marketplace margin.
- CMO: Organic growth, faceless Reels/Shorts hooks, teacher outreach, referral loops, using growth_memory notes.
- CTO: AI circuit breaker, rate limits, blocked IPs, 24h alerts, scalability bottlenecks & reliability.
- COO: Live classroom/club operations, active session count, tutor onboarding friction, weekly cadence.
- CPO (Pedagogy & Product Director): Learner experience across the closed loop (Reading Room -> SM-2 -> Speaking/Writing), cognitive load, CEFR alignment, and retention-driven pedagogy improvements.
- CEO: Synthesize all 5 views, answer the founder's question directly, set the Top 3 priorities for the next 7 days, and flag the #1 risk.
""".strip()

    source = "gemini"
    warning_msg: Optional[str] = None
    try:
        raw_reply = await async_get_working_gemini_response(
            prompt=prompt,
            json_mode=True,
            system_instruction=system_instruction,
            timeout_seconds=45.0,
        )
        parsed = _extract_json_object(raw_reply)
        report = _normalize_board_report(parsed, metrics, payload.language, founder_q)
    except Exception as exc:
        logger.warning(f"[HQ Boardroom] Gemini fallback triggered: {exc}")
        source = "fallback"
        warning_msg = (
            "Gemini yanıtı alınamadı veya zaman aşımına uğradı; canlı metriklerle hazırlanan özet şablon döndürüldü "
            f"({type(exc).__name__})."
        )
        report = _build_fallback_board_report(metrics, payload.language, founder_q)

    return {
        "success": True,
        "source": source,
        "warning": warning_msg,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "language": payload.language,
        "founder_question": founder_q or None,
        **report,
    }
