import asyncio
import logging
import re
import secrets
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.core.pin_codes import PIN_ALPHABET, generate_pin_code
from app.services.ai_service import async_call_gemini_with_fallback

logger = logging.getLogger("vocaship.events")

_LAST_CLEANUP_MONO: float = 0.0
_CLEANUP_MIN_INTERVAL_SEC: float = 30.0

# Davet kodu karakter seti (merkezi standart: 0, O, 1, I, L hariç)
_SLUG_ALPHABET = PIN_ALPHABET

# Hızlı yerel güvenlik ve spam/reklam filtresi
_EVENT_MODERATION_BLOCKLIST = re.compile(
    r"("
    r"\b(orospu|piç|siktir|amına|göt|yarrak|fuck|shit|bitch|porn|xxx|sex\s*cam|escort|"
    r"kumar|bahis|betting|crypto\s*giveaway|bedava\s*para|kolay\s*para|dolandır|ponzi|scam)\b|"
    r"(https?://)?(t\.me/|telegram\.me/|wa\.me/|chat\.whatsapp\.com/|discord\.gg/|bit\.ly/|tinyurl\.com/)"
    r")",
    re.IGNORECASE,
)


def parse_iso_utc(raw_value: Any) -> Optional[datetime]:
    """ISO 8601 tarih string'ini veya datetime nesnesini timezone-aware UTC'ye çevirir."""
    if not raw_value:
        return None
    if isinstance(raw_value, datetime):
        return raw_value.replace(tzinfo=timezone.utc) if raw_value.tzinfo is None else raw_value.astimezone(timezone.utc)
    try:
        text = str(raw_value).strip()
        if not text:
            return None
        if text.endswith("Z"):
            text = text[:-1] + "+00:00"
        dt = datetime.fromisoformat(text)
        return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)
    except Exception:
        return None


def is_user_pro_or_admin(user_row: Optional[Dict[str, Any]]) -> bool:
    """Kullanıcının PRO veya admin yetkisine sahip olup olmadığını denetler."""
    if not isinstance(user_row, dict):
        return False
    if user_row.get("is_pro") is True:
        return True
    role = str(user_row.get("role") or "").strip().lower()
    if role == "admin":
        return True
    return False


_MODERATION_LANG_NAMES: Dict[str, str] = {
    "tr": "Turkish",
    "en": "English",
    "de": "German",
    "es": "Spanish",
    "fr": "French",
    "it": "Italian",
    "ru": "Russian",
}

_MODERATION_BLOCKLIST_MESSAGES: Dict[str, str] = {
    "tr": "Etkinlik içeriğinde topluluk kurallarına aykırı ifade, reklam/spam veya uygunsuz bağlantı tespit edildi.",
    "en": "The event content contains language violating community guidelines, spam/ads, or an inappropriate link.",
    "de": "Der Veranstaltungsinhalt enthält unzulässige Ausdrücke, Werbung/Spam oder einen unangemessenen Link.",
    "es": "El contenido del evento incluye expresiones contrarias a las normas, spam/publicidad o un enlace inapropiado.",
    "fr": "Le contenu de l'événement contient des propos contraires aux règles, du spam/publicité ou un lien inapproprié.",
    "it": "Il contenuto dell'evento include espressioni non conformi alle regole, spam/pubblicità o un link inappropriato.",
    "ru": "Содержимое клуба нарушает правила сообщества, содержит спам/рекламу или недопустимую ссылку.",
}

_MODERATION_AI_FALLBACK_MESSAGES: Dict[str, str] = {
    "tr": "Etkinlik içeriği AI güvenlik filtresinden geçemedi. Lütfen başlık ve soruları düzenleyin.",
    "en": "The event content did not pass the AI safety check. Please revise the title and prompts.",
    "de": "Der Veranstaltungsinhalt hat die KI-Sicherheitsprüfung nicht bestanden. Bitte überarbeite Titel und Fragen.",
    "es": "El contenido del evento no superó el filtro de seguridad de IA. Revisa el título y las preguntas.",
    "fr": "Le contenu de l'événement n'a pas passé le contrôle de sécurité IA. Veuillez modifier le titre et les questions.",
    "it": "Il contenuto dell'evento non ha superato il controllo di sicurezza IA. Modifica il titolo e le domande.",
    "ru": "Содержимое клуба не прошло проверку безопасности ИИ. Пожалуйста, отредактируйте название и вопросы.",
}


def _normalize_ui_lang(ui_lang: Optional[str]) -> str:
    raw = str(ui_lang or "en").strip().lower().split("-")[0].split("_")[0]
    return raw if raw in _MODERATION_LANG_NAMES else "en"


async def moderate_event_content(
    title: str,
    prompts: List[str],
    reading_text: Optional[str] = None,
    ui_lang: Optional[str] = "en",
) -> bool:
    """
    Mevcut Gemini Flash servisiyle etkinlik başlığı, tartışma soruları ve okuma metninde
    küfür, uygunsuz içerik, dolandırıcılık veya dış reklam/spam olup olmadığını 2 saniyede denetler.
    Uygunsuzsa ValueError fırlatır; ret gerekçesi kullanıcının aktif arayüz dilinde (`ui_lang`) döner.
    Gemini API geçici olarak yanıt vermezse sistemi kilitlemeden güvenli geçiş sağlar.
    """
    lang = _normalize_ui_lang(ui_lang)
    lang_name = _MODERATION_LANG_NAMES[lang]

    prompt_parts = [str(p).strip() for p in (prompts or []) if str(p or "").strip()]
    combined_parts = [str(title or "").strip(), *prompt_parts]
    if reading_text and str(reading_text).strip():
        combined_parts.append(str(reading_text).strip())

    combined = "\n".join(p for p in combined_parts if p)
    if not combined:
        return True

    # 1. Anlık yerel kural filtresi (küfür, dolandırıcılık, dış spam linkleri)
    if _EVENT_MODERATION_BLOCKLIST.search(combined):
        raise ValueError(_MODERATION_BLOCKLIST_MESSAGES[lang])

    # 2. Gemini Flash AI içerik denetimi (2 saniye katı zaman aşımı, fail-open)
    ai_prompt = (
        "You are a strict community safety moderator for an educational language learning club platform.\n"
        "Inspect the following club event (title, discussion prompts, and optional reading text) for:\n"
        "- profanity, hate speech, slurs, harassment\n"
        "- inappropriate, adult, or sexual content\n"
        "- scams, fraud, financial schemes, gambling, or crypto giveaways\n"
        "- external advertisements, promotional spam, or unsolicited external group links\n\n"
        f"Event Content:\n{combined[:2000]}\n\n"
        f'IMPORTANT: If unsafe, write the "reason" field STRICTLY in {lang_name} ({lang}).\n'
        f'Return ONLY valid JSON: {{"safe": true}} or {{"safe": false, "reason": "short {lang_name} explanation"}}.'
    )

    try:
        result = await asyncio.wait_for(
            async_call_gemini_with_fallback(ai_prompt, temperature=0.0),
            timeout=2.0,
        )
        if isinstance(result, dict) and result.get("safe") is False:
            reason = str(result.get("reason") or "").strip()
            raise ValueError(reason or _MODERATION_AI_FALLBACK_MESSAGES[lang])
    except ValueError:
        raise
    except Exception as exc:
        # Gemini API geçici olarak yanıt vermezse veya 2 sn aşılırsa sistemi kilitleme
        logger.warning(f"[Events Moderation] Gemini timeout/error bypassed safely: {exc}")

    return True


def generate_invite_slug(db: Any = None) -> str:
    """CLB- önekiyle benzersiz 4 karakterli kulüp davet kodu üretir (Örn: CLB-9P3R)."""
    def _exists(slug: str) -> bool:
        if db is None:
            return False
        existing = (
            db.table("events")
            .select("id")
            .eq("invite_slug", slug)
            .limit(1)
            .execute()
        )
        return bool(existing.data and len(existing.data) > 0)

    return generate_pin_code("CLB", length=4, exists_fn=_exists if db is not None else None)


def _extract_missing_col_service(err_text: str) -> Optional[str]:
    m = re.search(r"Could not find the '([^']+)' column", err_text)
    if m:
        return m.group(1)
    m2 = re.search(r'column "([^"]+)" of relation "[^"]+" does not exist', err_text)
    if m2:
        return m2.group(1)
    return None


def _safe_insert_service(db: Any, table_name: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    candidate = dict(payload)
    for _ in range(10):
        try:
            res = db.table(table_name).insert(candidate).execute()
            if res.data and len(res.data) > 0:
                return dict(res.data[0])
            return candidate
        except Exception as exc:
            missing_col = _extract_missing_col_service(str(exc))
            if missing_col and missing_col in candidate:
                candidate.pop(missing_col, None)
                continue
            raise
    return candidate


def spawn_next_recurring_event(db: Any, event_row: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """
    is_recurring=True olan bir etkinlik completed veya expired olduğunda:
    - Geçmiş kaydı arşivde tutup is_recurring=False işaretler,
    - Aynı başlık, sorular, seviye, ücret ve süreyle scheduled_at + 7 gün tarihine
      yeni bir aktif ('public_listed') oturum oluşturur.
    """
    if not event_row or not bool(event_row.get("is_recurring")):
        return None

    old_id = str(event_row.get("id") or "").strip()
    host_id = str(event_row.get("host_id") or "").strip()
    if not host_id:
        return None

    now_utc = datetime.now(timezone.utc)
    orig_sched = parse_iso_utc(event_row.get("scheduled_at")) or now_utc
    next_sched = orig_sched + timedelta(days=7)
    while next_sched <= now_utc:
        next_sched += timedelta(days=7)
    next_sched_iso = next_sched.isoformat()

    # Çift kopya koruma: aynı host + başlık + sonraki tarihli aktif kayıt zaten varsa yeniden üretme
    title_str = str(event_row.get("title") or "").strip()
    try:
        existing_res = (
            db.table("events")
            .select("id, title, scheduled_at, visibility_status")
            .eq("host_id", host_id)
            .execute()
        )
        for row in (existing_res.data or []):
            row_status = str(row.get("visibility_status") or "").strip().lower()
            if row_status not in ("draft_invite_only", "public_listed", "scheduled", "live"):
                continue
            if str(row.get("title") or "").strip() == title_str:
                row_dt = parse_iso_utc(row.get("scheduled_at"))
                if row_dt is not None and abs((row_dt - next_sched).total_seconds()) < 120:
                    return None
    except Exception as dup_exc:
        logger.debug(f"[Events Recurring] Duplicate check warning: {dup_exc}")

    # Eski tamamlanan/süresi dolan kayıtta is_recurring bayrağını kapat ki bir daha tetiklenmesin
    if old_id:
        try:
            db.table("events").update({"is_recurring": False}).eq("id", old_id).execute()
        except Exception:
            pass

    new_id = str(uuid.uuid4())
    new_slug = generate_invite_slug(db)
    new_record: Dict[str, Any] = {
        "id": new_id,
        "host_id": host_id,
        "title": title_str or "Dil Kulübü",
        "club_type": event_row.get("club_type") or "speaking",
        "custom_club_type": event_row.get("custom_club_type"),
        "subject_category": event_row.get("subject_category"),
        "target_lang": event_row.get("target_lang") or "EN",
        "cefr_level": event_row.get("cefr_level") or "ALL",
        "scheduled_at": next_sched_iso,
        "duration_minutes": max(15, min(60, int(event_row.get("duration_minutes") or 45))),
        "max_participants": int(event_row.get("max_participants") or 12),
        "discussion_prompts": event_row.get("discussion_prompts") or [],
        "reading_text": event_row.get("reading_text"),
        "target_vocabulary": event_row.get("target_vocabulary") or [],
        "price": float(event_row.get("price") or 0.0),
        "currency": event_row.get("currency") or "TRY",
        "linked_class_id": event_row.get("linked_class_id"),
        "invite_slug": new_slug,
        "visibility_status": "public_listed",
        "is_recurring": True,
        "report_count": 0,
        "created_at": now_utc.isoformat(),
    }
    if event_row.get("description") is not None:
        new_record["description"] = event_row.get("description")
    if event_row.get("topic") is not None:
        new_record["topic"] = event_row.get("topic")

    try:
        created = _safe_insert_service(db, "events", new_record)
        logger.info(
            f"[Events Recurring] Spawned next weekly occurrence {new_id} ({new_slug}) for {old_id} at {next_sched_iso}"
        )
        return created
    except Exception as exc:
        logger.warning(f"[Events Recurring] Could not spawn next occurrence for {old_id}: {exc}")
        return None


def run_stale_events_cleanup(db: Any, force: bool = False) -> Dict[str, Any]:
    """
    Süresi dolan kulüp etkinliklerini otomatik olarak pasif arşive geçirir:
    1. Hiç başlatılmayanlar ('draft_invite_only', 'public_listed', 'scheduled'):
       scheduled_at + 30 dakika < şu_an_utc ise visibility_status = 'expired' yapılır.
    2. Başlatılıp kapatılmayanlar ('live'):
       scheduled_at + duration_minutes + 30 dakika < şu_an_utc ise visibility_status = 'completed' yapılır.
    3. Her iki durumda da is_recurring=True ise +7 gün sonrasına yeni oturum otomatik oluşturulur.
    Paralel isteklerde (discover + my-events) gereksiz tekrar sorgularını önlemek için 30 sn throttle uygular.
    """
    global _LAST_CLEANUP_MONO
    now_mono = time.monotonic()
    if not force and _LAST_CLEANUP_MONO > 0 and (now_mono - _LAST_CLEANUP_MONO) < _CLEANUP_MIN_INTERVAL_SEC:
        return {
            "expired_count": 0,
            "expired_event_ids": [],
            "completed_count": 0,
            "completed_event_ids": [],
            "penalized_host_ids": [],
            "skipped_throttled": True,
        }
    _LAST_CLEANUP_MONO = now_mono

    now_utc = datetime.now(timezone.utc)
    now_iso = now_utc.isoformat()
    unstarted_cutoff_utc = now_utc - timedelta(minutes=30)

    expired_event_ids: List[str] = []
    completed_event_ids: List[str] = []

    try:
        # Tek bir toplu sorgu ile yalnızca aktif statüdeki ve gerekli sütunları çek (4 seri SELECT * yerine)
        active_rows: List[Dict[str, Any]] = []
        try:
            res = (
                db.table("events")
                .select("id, host_id, visibility_status, scheduled_at, duration_minutes, is_recurring")
                .in_("visibility_status", ["draft_invite_only", "public_listed", "scheduled", "live"])
                .execute()
            )
            active_rows = res.data or []
        except Exception:
            try:
                res = (
                    db.table("events")
                    .select("id, host_id, visibility_status, scheduled_at, duration_minutes")
                    .in_("visibility_status", ["draft_invite_only", "public_listed", "scheduled", "live"])
                    .execute()
                )
                active_rows = res.data or []
            except Exception as inner_exc:
                logger.debug(f"[Events Cleanup] Bulk query failed: {inner_exc}")

        def _fetch_full_event_for_recurring(event_id_val: str, fallback_row: Dict[str, Any]) -> Dict[str, Any]:
            try:
                full_res = db.table("events").select("*").eq("id", event_id_val).limit(1).execute()
                if full_res.data:
                    return dict(full_res.data[0])
            except Exception:
                pass
            return fallback_row

        for ev in active_rows:
            ev_id = str(ev.get("id") or "").strip()
            ev_status = str(ev.get("visibility_status") or "").strip().lower()
            sched_dt = parse_iso_utc(ev.get("scheduled_at"))
            if not ev_id:
                continue

            if ev_status in ("draft_invite_only", "public_listed", "scheduled"):
                if sched_dt is None or sched_dt >= unstarted_cutoff_utc:
                    continue
                try:
                    db.table("events").update({"visibility_status": "expired"}).eq("id", ev_id).execute()
                    expired_event_ids.append(ev_id)
                    try:
                        from app.api.v1.endpoints.wallet import refund_target_escrow
                        refund_target_escrow(target_type="event", target_id=ev_id, reason="no_show", db=db)
                    except Exception as w_exc:
                        logger.warning(f"[Events Cleanup] Wallet refund notice for {ev_id}: {w_exc}")
                    if bool(ev.get("is_recurring")):
                        spawn_next_recurring_event(db, _fetch_full_event_for_recurring(ev_id, ev))
                except Exception as upd_exc:
                    logger.warning(f"[Events Cleanup] Could not expire event {ev_id}: {upd_exc}")

            elif ev_status == "live":
                base_dt = sched_dt or parse_iso_utc(ev.get("started_at"))
                if base_dt is None:
                    continue
                # Erken test girişlerinden kalan sahte 'live' kayıtlarını temizle (>15 dk kala)
                if sched_dt is not None and now_utc < (sched_dt - timedelta(minutes=15)):
                    try:
                        db.table("events").update({"visibility_status": "public_listed"}).eq("id", ev_id).execute()
                    except Exception as reset_exc:
                        logger.debug(f"[Events Cleanup] Could not revert premature live event {ev_id}: {reset_exc}")
                    continue
                duration_min = max(1, int(ev.get("duration_minutes") or 45))
                hard_end_utc = base_dt + timedelta(minutes=duration_min + 30)
                if now_utc > hard_end_utc:
                    completed_ok = False
                    try:
                        db.table("events").update(
                            {"visibility_status": "completed", "completed_at": now_iso}
                        ).eq("id", ev_id).execute()
                        completed_event_ids.append(ev_id)
                        completed_ok = True
                    except Exception:
                        try:
                            db.table("events").update({"visibility_status": "completed"}).eq("id", ev_id).execute()
                            completed_event_ids.append(ev_id)
                            completed_ok = True
                        except Exception as upd_exc:
                            logger.warning(f"[Events Cleanup] Could not complete stale live event {ev_id}: {upd_exc}")
                    if completed_ok:
                        try:
                            from app.api.v1.endpoints.wallet import settle_target_escrow
                            settle_target_escrow(
                                target_type="event",
                                target_id=ev_id,
                                host_id=str(ev.get("host_id") or "").strip() or None,
                                db=db,
                            )
                        except Exception as w_exc:
                            logger.warning(f"[Events Cleanup] Wallet settlement notice for {ev_id}: {w_exc}")
                        if bool(ev.get("is_recurring")):
                            spawn_next_recurring_event(db, _fetch_full_event_for_recurring(ev_id, ev))
    except Exception as exc:
        logger.warning(f"[Events Cleanup] General cleanup error: {exc}")

    return {
        "expired_count": len(expired_event_ids),
        "expired_event_ids": expired_event_ids,
        "completed_count": len(completed_event_ids),
        "completed_event_ids": completed_event_ids,
        "penalized_host_ids": [],
    }


def fetch_event_attendee_stats(db: Any, event_id: str) -> Dict[str, Any]:
    """Tek bir etkinliğin konuşmacı/dinleyici sayıları ve katılımcı listesini döner."""
    rows: List[Dict[str, Any]] = []
    try:
        res = db.table("event_attendees").select("*").eq("event_id", event_id).execute()
        rows = res.data or []
    except Exception as exc:
        logger.debug(f"[Events] Attendee query warning for {event_id}: {exc}")

    seen_users: Dict[str, str] = {}
    banned_users: set = set()
    for row in rows:
        uid = str(row.get("user_id") or "").strip()
        if not uid:
            continue
        raw_role = str(row.get("role") or "speaker").strip().lower()
        if bool(row.get("is_banned")) or raw_role == "banned":
            banned_users.add(uid)
            seen_users.pop(uid, None)
            continue
        role = raw_role if raw_role in ("speaker", "listener") else "speaker"
        seen_users[uid] = role

    speaker_count = sum(1 for r in seen_users.values() if r == "speaker")
    listener_count = sum(1 for r in seen_users.values() if r == "listener")
    return {
        "speaker_count": speaker_count,
        "listener_count": listener_count,
        "total_attendees": len(seen_users),
        "attendee_roles": seen_users,
        "banned_users": banned_users,
    }


_MISSING_AVATAR_COL_LOGGED = False


def _normalize_avatar_url(raw: Any) -> Optional[str]:
    """localhost ön eklerini temizleyip masaüstü/mobil uyumlu avatar URL döndürür."""
    trimmed = str(raw or "").strip()
    if not trimmed or trimmed.lower() in ("null", "none", "undefined"):
        return None
    if trimmed.startswith("data:image/"):
        return trimmed
    import re as _re
    m = _re.match(r"^https?://(?:localhost|127\.0\.0\.1)(?::\d+)?(/.*)$", trimmed, flags=_re.IGNORECASE)
    if m:
        return m.group(1)
    if trimmed.startswith("avatars/"):
        return f"/{trimmed}"
    return trimmed


def _resolve_host_name_and_initials(u: Dict[str, Any]) -> Tuple[str, str]:
    full_name = str(
        u.get("full_name")
        or u.get("display_name")
        or u.get("name")
        or u.get("username")
        or ""
    ).strip()
    if not full_name:
        email = str(u.get("email") or "").strip()
        if email and "@" in email:
            full_name = email.split("@", 1)[0].strip()
    if not full_name:
        return "", ""
    parts = [p for p in full_name.split() if p]
    initials = (
        f"{parts[0][0]}{parts[1][0]}".upper()
        if len(parts) >= 2
        else full_name[:2].upper()
    )
    return full_name, initials


def compute_host_badge(rating_count: int, bayesian_score: float) -> str:
    """Oy sayısı ve Bayesyen puana göre host_badge belirler ('new' | 'trusted' | 'super')."""
    v = max(0, int(rating_count or 0))
    if v < 5:
        return "new"
    if v >= 20 and float(bayesian_score or 0.0) >= 4.7:
        return "super"
    return "trusted"


ALLOWED_FEEDBACK_TAGS: Tuple[str, ...] = (
    "on_time",
    "welcoming",
    "engaging_topic",
    "balanced_turns",
    "helpful_feedback",
)


def sanitize_feedback_tags(raw_tags: Any) -> List[str]:
    if not isinstance(raw_tags, list):
        return []
    seen = set()
    clean: List[str] = []
    for item in raw_tags:
        key = str(item or "").strip().lower()
        if key in ALLOWED_FEEDBACK_TAGS and key not in seen:
            seen.add(key)
            clean.append(key)
    return clean


def _normalize_tag_counts(raw: Any) -> Dict[str, int]:
    if not isinstance(raw, dict):
        return {}
    out: Dict[str, int] = {}
    for k, v in raw.items():
        key = str(k or "").strip().lower()
        if key not in ALLOWED_FEEDBACK_TAGS:
            continue
        try:
            cnt = int(v)
            if cnt > 0:
                out[key] = cnt
        except (TypeError, ValueError):
            pass
    return out


def fetch_bulk_event_rating_stats(
    db: Any,
    event_ids: List[str],
    host_id_by_event: Optional[Dict[str, str]] = None,
) -> Dict[str, Dict[str, Any]]:
    """
    Gizlilik korumalı toplu etkinlik puan istatistiği döndürür:
    her event_id için yalnızca { event_avg_rating, event_rating_count, top_tags }.
    Hiçbir kullanıcı kimliği veya bireysel oy yanıta dahil edilmez.
    """
    clean_ids = list({str(eid).strip() for eid in event_ids if str(eid or "").strip()})
    result: Dict[str, Dict[str, Any]] = {
        eid: {"event_avg_rating": None, "event_rating_count": 0, "top_tags": []}
        for eid in clean_ids
    }
    if not clean_ids or db is None:
        return result

    rows: List[Dict[str, Any]] = []
    try:
        res = (
            db.table("event_attendees")
            .select("event_id, user_id, rating, feedback_tags")
            .in_("event_id", clean_ids)
            .execute()
        )
        rows = res.data or []
    except Exception:
        try:
            res = (
                db.table("event_attendees")
                .select("event_id, user_id, rating")
                .in_("event_id", clean_ids)
                .execute()
            )
            rows = res.data or []
        except Exception as exc:
            logger.debug(f"[Events] Bulk rating stats warning: {exc}")
            return result

    ratings_by_event: Dict[str, List[float]] = {}
    tags_by_event: Dict[str, Dict[str, int]] = {}
    host_map = host_id_by_event or {}

    for row in rows:
        eid = str(row.get("event_id") or "").strip()
        if eid not in result:
            continue
        uid = str(row.get("user_id") or "").strip().lower()
        hid = str(host_map.get(eid) or "").strip().lower()
        if hid and uid and uid == hid:
            continue

        raw_r = row.get("rating")
        if raw_r is not None:
            try:
                val = float(raw_r)
                if 1.0 <= val <= 5.0:
                    ratings_by_event.setdefault(eid, []).append(val)
            except (TypeError, ValueError):
                pass

        for tag in sanitize_feedback_tags(row.get("feedback_tags")):
            bucket = tags_by_event.setdefault(eid, {})
            bucket[tag] = bucket.get(tag, 0) + 1

    for eid in clean_ids:
        r_list = ratings_by_event.get(eid, [])
        t_map = tags_by_event.get(eid, {})
        top_tags = [
            {"tag": k, "count": c}
            for k, c in sorted(t_map.items(), key=lambda pair: (-pair[1], pair[0]))[:3]
        ]
        result[eid] = {
            "event_avg_rating": round(sum(r_list) / len(r_list), 1) if r_list else None,
            "event_rating_count": len(r_list),
            "top_tags": top_tags,
        }
    return result


def fetch_host_summary(db: Any, host_id: str) -> Dict[str, Any]:
    """Organizatörün vitrin özetini (full_name, initials, username, avg_host_rating, host_rating_count, host_rating_tags) döner."""
    clean_hid = str(host_id or "").strip()
    fallback = {
        "id": clean_hid,
        "full_name": "",
        "initials": "",
        "username": "",
        "avg_host_rating": 0.0,
        "host_rating_count": 0,
        "host_badge": "new",
        "host_rating_tags": {},
        "avatar_url": None,
        "completed_events_count": 0,
    }
    if not clean_hid:
        return fallback

    try:
        res = db.table("users").select("*").eq("id", clean_hid).limit(1).execute()
        if res.data:
            u = res.data[0]
            host_name, host_initials = _resolve_host_name_and_initials(u)
            if not host_name:
                try:
                    p_res = db.table("profiles").select("*").eq("id", clean_hid).limit(1).execute()
                    if p_res.data:
                        host_name, host_initials = _resolve_host_name_and_initials(p_res.data[0])
                except Exception:
                    pass
            resolved_av = _normalize_avatar_url(u.get("avatar_url"))
            if not resolved_av:
                try:
                    from app.core.local_db import LocalDBClient
                    loc_res = LocalDBClient().table("users").select("avatar_url").eq("id", clean_hid).limit(1).execute()
                    loc_rows = getattr(loc_res, "data", None) or []
                    if loc_rows and str(loc_rows[0].get("avatar_url") or "").strip():
                        resolved_av = str(loc_rows[0]["avatar_url"]).strip()
                except Exception:
                    pass
            if not resolved_av:
                try:
                    from app.core.database import get_supabase_client
                    sb = get_supabase_client()
                    if sb:
                        auth_res = sb.auth.admin.get_user_by_id(clean_hid)
                        auth_user = getattr(auth_res, "user", None)
                        meta = getattr(auth_user, "user_metadata", None) or {}
                        av = str(meta.get("avatar_url") or "").strip()
                        if av:
                            resolved_av = av
                except Exception:
                    pass
            avg_val = float(u.get("avg_host_rating") or 0.0)
            cnt_val = max(0, int(u.get("host_rating_count") or 0))
            raw_badge = str(u.get("host_badge") or "").strip().lower()
            badge = raw_badge if raw_badge in ("new", "trusted", "super") else compute_host_badge(cnt_val, avg_val)
            return {
                "id": clean_hid,
                "full_name": host_name,
                "initials": host_initials,
                "username": str(u.get("username") or ""),
                "avg_host_rating": avg_val,
                "host_rating_count": cnt_val,
                "host_badge": badge,
                "host_rating_tags": _normalize_tag_counts(u.get("host_rating_tags")),
                "avatar_url": resolved_av,
                "completed_events_count": int(u.get("completed_events_count") or 0),
            }
    except Exception as exc:
        logger.debug(f"[Events] Host lookup warning for {clean_hid}: {exc}")
    try:
        p_res = db.table("profiles").select("*").eq("id", clean_hid).limit(1).execute()
        if p_res.data:
            p = p_res.data[0]
            host_name, host_initials = _resolve_host_name_and_initials(p)
            return {
                **fallback,
                "full_name": host_name,
                "initials": host_initials,
                "username": str(p.get("username") or ""),
                "avatar_url": p.get("avatar_url"),
            }
    except Exception:
        pass
    return fallback


def fetch_linked_class_summary(db: Any, linked_class_id: Optional[str]) -> Optional[Dict[str, Any]]:
    """Etkinliğe bağlı özel sınıf (linked_class_id) özet bilgisini döner."""
    clean_cid = str(linked_class_id or "").strip()
    if not clean_cid:
        return None
    try:
        res = db.table("classes").select("*").eq("id", clean_cid).limit(1).execute()
        if res.data:
            cls = res.data[0]
            return {
                "id": str(cls.get("id") or clean_cid),
                "name": str(cls.get("name") or "Özel Sınıf"),
                "invite_slug": cls.get("invite_slug") or cls.get("code"),
                "price": float(cls.get("price") or 0.0),
                "monthly_price": float(cls.get("monthly_price") or 0.0),
                "currency": str(cls.get("currency") or "TRY"),
                "billing_model": str(cls.get("billing_model") or "free"),
                "schedule_type": str(cls.get("schedule_type") or "one_time"),
                "teacher_id": cls.get("teacher_id"),
            }
    except Exception as exc:
        logger.debug(f"[Events] Linked class lookup warning for {clean_cid}: {exc}")
    return None


def fetch_bulk_event_attendee_stats(
    db: Any,
    event_ids: List[str],
) -> Dict[str, Dict[str, Any]]:
    """Birden fazla etkinliğin katılımcı istatistiklerini tek toplu sorguyla (N+1 olmadan) hesaplar."""
    clean_ids = list({str(eid or "").strip() for eid in event_ids if str(eid or "").strip()})
    stats_map: Dict[str, Dict[str, Any]] = {
        eid: {
            "speaker_count": 0,
            "listener_count": 0,
            "total_attendees": 0,
            "attendee_roles": {},
            "banned_users": set(),
        }
        for eid in clean_ids
    }
    if not clean_ids:
        return stats_map

    rows: List[Dict[str, Any]] = []
    try:
        res = (
            db.table("event_attendees")
            .select("event_id, user_id, role, is_banned")
            .in_("event_id", clean_ids)
            .execute()
        )
        rows = res.data or []
    except Exception:
        try:
            res = (
                db.table("event_attendees")
                .select("event_id, user_id, role")
                .in_("event_id", clean_ids)
                .execute()
            )
            rows = res.data or []
        except Exception as exc:
            logger.debug(f"[Events] Bulk attendee query warning: {exc}")
            return stats_map

    for row in rows:
        eid = str(row.get("event_id") or "").strip()
        uid = str(row.get("user_id") or "").strip()
        if not eid or not uid or eid not in stats_map:
            continue
        bucket = stats_map[eid]
        raw_role = str(row.get("role") or "speaker").strip().lower()
        if bool(row.get("is_banned")) or raw_role == "banned":
            bucket["banned_users"].add(uid)
            bucket["attendee_roles"].pop(uid, None)
            continue
        role = raw_role if raw_role in ("speaker", "listener") else "speaker"
        bucket["attendee_roles"][uid] = role

    for bucket in stats_map.values():
        roles = bucket["attendee_roles"]
        bucket["speaker_count"] = sum(1 for r in roles.values() if r == "speaker")
        bucket["listener_count"] = sum(1 for r in roles.values() if r == "listener")
        bucket["total_attendees"] = len(roles)

    return stats_map


def fetch_bulk_host_summaries(
    db: Any,
    host_ids: List[str],
) -> Dict[str, Dict[str, Any]]:
    """Birden fazla organizatör özetini tek toplu sorguyla (N+1 olmadan) döndürür."""
    clean_ids = list({str(hid or "").strip() for hid in host_ids if str(hid or "").strip()})
    result: Dict[str, Dict[str, Any]] = {
        hid: {
            "id": hid,
            "full_name": "",
            "initials": "",
            "username": "",
            "avg_host_rating": 0.0,
            "host_rating_count": 0,
            "host_badge": "new",
            "host_rating_tags": {},
            "avatar_url": None,
            "completed_events_count": 0,
        }
        for hid in clean_ids
    }
    if not clean_ids:
        return result

    rows: List[Dict[str, Any]] = []
    id_lookup: Dict[str, str] = {hid.lower(): hid for hid in clean_ids}
    for cols in (
        "*",
        "id, full_name, display_name, username, email, avg_host_rating, host_rating_count, host_badge, host_rating_tags, avatar_url, completed_events_count",
        "id, full_name, username, email, avg_host_rating, completed_events_count",
        "id, full_name, username, email, avg_host_rating",
        "id, full_name, username, email",
        "id, full_name, username",
    ):
        try:
            res = db.table("users").select(cols).in_("id", clean_ids).execute()
            rows = res.data or []
            break
        except Exception:
            continue

    for u in rows:
        raw_hid = str(u.get("id") or "").strip()
        hid = id_lookup.get(raw_hid.lower()) or raw_hid
        if not hid or hid not in result:
            continue
        global _MISSING_AVATAR_COL_LOGGED
        if "avatar_url" not in u and not _MISSING_AVATAR_COL_LOGGED:
            _MISSING_AVATAR_COL_LOGGED = True
            logger.warning(
                "[Events] public.users tablosunda 'avatar_url' sütunu yok — "
                "supabase_users_avatar_migration.sql dosyasını Supabase SQL Editor'de çalıştırın."
            )
        host_name, host_initials = _resolve_host_name_and_initials(u)
        avg_val = float(u.get("avg_host_rating") or 0.0)
        cnt_val = max(0, int(u.get("host_rating_count") or 0))
        raw_badge = str(u.get("host_badge") or "").strip().lower()
        badge = raw_badge if raw_badge in ("new", "trusted", "super") else compute_host_badge(cnt_val, avg_val)
        result[hid] = {
            "id": hid,
            "full_name": host_name,
            "initials": host_initials,
            "username": str(u.get("username") or ""),
            "avg_host_rating": avg_val,
            "host_rating_count": cnt_val,
            "host_badge": badge,
            "host_rating_tags": _normalize_tag_counts(u.get("host_rating_tags")),
            "avatar_url": _normalize_avatar_url(u.get("avatar_url")),
            "completed_events_count": int(u.get("completed_events_count") or 0),
        }

    missing_host_ids = [hid for hid in clean_ids if not result[hid].get("full_name")]
    if missing_host_ids:
        for p_cols in (
            "*",
            "id, full_name, display_name, username, email, avatar_url",
            "id, full_name, username, email",
            "id, full_name, username",
        ):
            try:
                p_res = db.table("profiles").select(p_cols).in_("id", missing_host_ids).execute()
                for p in (p_res.data or []):
                    raw_pid = str(p.get("id") or "").strip()
                    pid = id_lookup.get(raw_pid.lower()) or raw_pid
                    if not pid or pid not in result or result[pid].get("full_name"):
                        continue
                    p_name, p_initials = _resolve_host_name_and_initials(p)
                    if p_name:
                        result[pid]["full_name"] = p_name
                        result[pid]["initials"] = p_initials
                        if not result[pid].get("username") and p.get("username"):
                            result[pid]["username"] = str(p.get("username") or "")
                        if not result[pid].get("avatar_url") and p.get("avatar_url"):
                            result[pid]["avatar_url"] = p.get("avatar_url")
                break
            except Exception:
                continue

    missing_av = [hid for hid in clean_ids if not result[hid].get("avatar_url")]
    if missing_av:
        try:
            from app.core.local_db import LocalDBClient
            local_db = LocalDBClient()
            loc_res = local_db.table("users").select("id, avatar_url").in_("id", missing_av).execute()
            loc_lookup = {k.lower(): k for k in missing_av}
            for lr in (getattr(loc_res, "data", None) or []):
                lid = loc_lookup.get(str(lr.get("id") or "").strip().lower())
                av = str(lr.get("avatar_url") or "").strip()
                if lid and av:
                    result[lid]["avatar_url"] = av
        except Exception:
            pass
        still_missing = [hid for hid in missing_av if not result[hid].get("avatar_url")]
        if still_missing and len(still_missing) <= 20:
            try:
                from app.core.database import get_supabase_client
                sb = get_supabase_client()
                if sb:
                    for hid in still_missing:
                        try:
                            auth_res = sb.auth.admin.get_user_by_id(hid)
                            auth_user = getattr(auth_res, "user", None)
                            meta = getattr(auth_user, "user_metadata", None) or {}
                            av = str(meta.get("avatar_url") or "").strip()
                            if av:
                                result[hid]["avatar_url"] = av
                        except Exception:
                            break
            except Exception:
                pass
    return result


def enrich_and_rank_events(
    db: Any,
    event_rows: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """
    Etkinlik listesini katılımcı sayıları (speaker_count, listener_count) ve host bilgileriyle
    (full_name, username, avg_host_rating) tekil toplu sorgularla (N+1 olmadan) zenginleştirip
    kalite skoru (avg_host_rating * 2 + speaker_count) ve yaklaşan başlangıç saatine göre sıralar.
    """
    if not event_rows:
        return []

    unique_host_ids = [
        str(ev.get("host_id") or "").strip()
        for ev in event_rows
        if str(ev.get("host_id") or "").strip()
    ]
    unique_event_ids = [
        str(ev.get("id") or "").strip()
        for ev in event_rows
        if str(ev.get("id") or "").strip()
    ]

    # 1. Tek toplu sorgu ile tüm organizatörleri ve tüm etkinlik katılımcılarını çek (N+1 eliminasyonu)
    host_cache = fetch_bulk_host_summaries(db, unique_host_ids)
    host_cache_lower = {k.lower(): v for k, v in host_cache.items()}
    attendee_stats_map = fetch_bulk_event_attendee_stats(db, unique_event_ids)

    # 2. Kalite skoru + yaklaşan saat sıralaması
    enriched_with_keys: List[Tuple[Tuple[float, float], Dict[str, Any]]] = []
    far_future_ts = datetime(2099, 1, 1, tzinfo=timezone.utc).timestamp()

    for ev in event_rows:
        ev_id = str(ev.get("id") or "").strip()
        hid = str(ev.get("host_id") or "").strip()
        host_info = host_cache.get(hid) or host_cache_lower.get(hid.lower()) or {
            "id": hid,
            "full_name": "",
            "username": "",
            "avg_host_rating": 0.0,
            "avatar_url": None,
        }
        stats = attendee_stats_map.get(ev_id) or {
            "speaker_count": 0,
            "listener_count": 0,
            "total_attendees": 0,
        }

        avg_rating = float(host_info.get("avg_host_rating") or 0.0)
        rating_count = max(0, int(host_info.get("host_rating_count") or 0))
        host_badge = str(host_info.get("host_badge") or "").strip().lower()
        if host_badge not in ("new", "trusted", "super"):
            host_badge = compute_host_badge(rating_count, avg_rating)
        speaker_count = int(stats["speaker_count"])
        listener_count = int(stats["listener_count"])
        total_attendees = int(stats["total_attendees"])
        max_participants = int(ev.get("max_participants") or 12)
        super_bonus = 0.15 if host_badge == "super" else 0.0
        quality_score = round((avg_rating if rating_count >= 5 else 4.2) * 2.0 + speaker_count + super_bonus, 3)

        sched_dt = parse_iso_utc(ev.get("scheduled_at"))
        sort_ts = sched_dt.timestamp() if sched_dt else far_future_ts

        item = {
            **ev,
            "description": str(ev.get("description") or "").strip(),
            "discussion_prompts": ev.get("discussion_prompts") if isinstance(ev.get("discussion_prompts"), list) else [],
            "max_listeners": int(ev.get("max_listeners") or 30),
            "speaker_count": speaker_count,
            "listener_count": listener_count,
            "total_attendees": total_attendees,
            "spots_remaining": max(0, max_participants - speaker_count),
            "quality_score": quality_score,
            "host_name": host_info.get("full_name") or None,
            "host_initials": host_info.get("initials", ""),
            "host_avatar_url": host_info.get("avatar_url") or None,
            "host_rating": avg_rating,
            "host_rating_count": rating_count,
            "host_badge": host_badge,
            "host_completed_events_count": int(host_info.get("completed_events_count") or 0),
            "host": {
                "id": host_info["id"],
                "full_name": host_info["full_name"],
                "initials": host_info.get("initials", ""),
                "username": host_info["username"],
                "avg_host_rating": avg_rating,
                "host_rating_count": rating_count,
                "host_badge": host_badge,
                "avatar_url": host_info.get("avatar_url"),
                "completed_events_count": int(host_info.get("completed_events_count") or 0),
            },
        }
        # Kalite skoru yüksek olanlar önce, eşitlikte yaklaşan saat önce
        enriched_with_keys.append(((-quality_score, sort_ts), item))

    enriched_with_keys.sort(key=lambda pair: pair[0])
    return [item for _, item in enriched_with_keys]
