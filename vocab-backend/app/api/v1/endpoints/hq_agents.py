"""
VocaShip HQ - AI Büyüme & Medya Stüdyosu (Yalnızca Admin)
Çekim gerektirmeyen içerik üretimi (Gemini Flash) + Edge-TTS MP3 seslendirme.
"""

from datetime import datetime, timezone
import json
import logging
import os
import re
from typing import Any, Dict, List, Literal, Optional

import edge_tts
import httpx
from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field

from app.api.v1.endpoints.admin import require_admin
from app.services.gemini_service import async_get_working_gemini_response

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
        "(PDF/PPTX/Word/Excel + virtual background), Multiplayer QR Game Arena (Co-op Boss Raid, Gold Quest, Speed Recall), "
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
