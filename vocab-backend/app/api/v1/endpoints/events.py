import logging
import os
import re
import tempfile
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Body, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse

from app.core.database import get_db, get_write_db
from app.api.v1.endpoints.auth import get_current_user
from app.schemas.events import (
    EventActionRequest,
    EventCheckoutRequest,
    EventCreateRequest,
    EventImportVocabRequest,
    EventKickRequest,
    EventLiveKitTokenRequest,
    EventPromoteRequest,
    EventRateRequest,
    EventRegisterRequest,
    EventReportRequest,
    canonicalize_topic_tag,
    normalize_event_cefr_level,
)
from app.services.payment_service import calculate_split
from app.services.quota_service import check_and_consume_monthly_club_quota
from app.services.event_service import (
    compute_host_badge,
    enrich_and_rank_events,
    fetch_bulk_event_attendee_stats,
    fetch_bulk_event_rating_stats,
    fetch_bulk_host_summaries,
    fetch_event_attendee_stats,
    fetch_host_summary,
    fetch_linked_class_summary,
    generate_invite_slug,
    is_user_pro_or_admin,
    moderate_event_content,
    parse_iso_utc,
    run_stale_events_cleanup,
    sanitize_feedback_tags,
    spawn_next_recurring_event,
)

logger = logging.getLogger("vocaship.events.api")

# Kısa süreli bellek içi TTL önbelleği (20 sn): tekrarlı / eşzamanlı vitrin isteklerini hızlandırır
_EVENTS_CACHE_LOCK = threading.Lock()
_EVENTS_CACHE_TTL_SEC = 20.0
_DISCOVER_CACHE: Dict[tuple, tuple[float, Dict[str, Any]]] = {}
_MY_EVENTS_CACHE: Dict[str, tuple[float, Dict[str, Any]]] = {}
_ATTENDANCE_JOINED_AT: Dict[tuple, str] = {}  # (event_id, user_id_lower) -> ISO UTC fallback


def _record_attendee_joined_once(
    db: Any,
    event_id: str,
    user_id: str,
    existing_att: Optional[Dict[str, Any]] = None,
) -> str:
    """Katılımcının odaya ilk giriş zamanını (joined_at) kaydeder; mevcutsa ezmez."""
    clean_eid = str(event_id or "").strip()
    clean_uid = str(user_id or "").strip()
    if not clean_eid or not clean_uid:
        return datetime.now(timezone.utc).isoformat()
    key = (clean_eid, clean_uid.lower())

    existing_joined = str((existing_att or {}).get("joined_at") or "").strip()
    if existing_joined:
        with _EVENTS_CACHE_LOCK:
            _ATTENDANCE_JOINED_AT.setdefault(key, existing_joined)
        return existing_joined

    with _EVENTS_CACHE_LOCK:
        mem_joined = _ATTENDANCE_JOINED_AT.get(key)
    if mem_joined:
        return mem_joined

    now_iso = datetime.now(timezone.utc).isoformat()
    with _EVENTS_CACHE_LOCK:
        _ATTENDANCE_JOINED_AT[key] = now_iso

    att_id = str((existing_att or {}).get("id") or "").strip()
    if att_id and db is not None:
        try:
            db.table("event_attendees").update({"joined_at": now_iso}).eq("id", att_id).execute()
        except Exception:
            pass
    return now_iso


def _compute_attendee_minutes(
    event_id: str,
    user_id: str,
    attendee_row: Optional[Dict[str, Any]],
) -> float:
    """Katılımcının oturumdaki toplam süresini dakika cinsinden hesaplar."""
    now_utc = datetime.now(timezone.utc)
    stored_dur = 0.0
    if attendee_row:
        try:
            stored_dur = float(attendee_row.get("duration_minutes") or 0.0)
        except (TypeError, ValueError):
            stored_dur = 0.0

    joined_dt = parse_iso_utc((attendee_row or {}).get("joined_at"))
    if joined_dt is None:
        key = (str(event_id or "").strip(), str(user_id or "").strip().lower())
        with _EVENTS_CACHE_LOCK:
            mem_joined = _ATTENDANCE_JOINED_AT.get(key)
        joined_dt = parse_iso_utc(mem_joined)

    elapsed_min = 0.0
    if joined_dt is not None:
        left_dt = parse_iso_utc((attendee_row or {}).get("left_at")) or now_utc
        elapsed_min = max(0.0, (left_dt - joined_dt).total_seconds() / 60.0)

    return max(stored_dur, elapsed_min)


def invalidate_events_cache() -> None:
    """Yeni kulüp oluşturulduğunda, iptal edildiğinde veya güncellendiğinde vitrin önbelleğini temizler."""
    with _EVENTS_CACHE_LOCK:
        _DISCOVER_CACHE.clear()
        _MY_EVENTS_CACHE.clear()

router = APIRouter()

_ACTIVE_EVENT_STATUSES = ("draft_invite_only", "public_listed", "scheduled", "live")
_PUBLIC_SHOWCASE_STATUSES = ("public_listed", "scheduled", "live")
_CLOSED_EVENT_STATUSES = ("expired", "completed", "cancelled", "no_show")
_MAX_ACTIVE_EVENTS_PER_HOST = 3
_DEFAULT_MAX_LISTENERS = 30
_EVENT_MAX_PRICE_LIMITS: Dict[str, float] = {
    "TRY": 7500.0,
    "USD": 250.0,
    "EUR": 250.0,
}


def _is_paid_sessions_enabled() -> bool:
    """Lansman şalteri: PAID_SESSIONS_ENABLED=true olmadıkça tüm yeni kulüpler ücretsiz açılır."""
    return os.getenv("PAID_SESSIONS_ENABLED", "false").strip().lower() in ("true", "1", "yes", "on")


def _validate_event_price_aml(
    price: float,
    currency: str,
    is_paid: Optional[bool] = None,
) -> float:
    """
    Kulüp bilet fiyatını doğrular.
    Ücretsiz (is_paid=False veya price==0) kulüplerde 0.0 döndürür;
    ücretli kulüplerde 0'dan büyük herhangi bir tutara izin verir (yalnızca üst limit korunur).
    """
    cur = str(currency or "TRY").strip().upper()
    if cur not in _EVENT_MAX_PRICE_LIMITS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Desteklenmeyen para birimi. Lütfen TRY, USD veya EUR seçin.",
        )

    raw_price = float(price or 0.0)
    if is_paid is False or raw_price == 0.0:
        return 0.0

    if raw_price <= 0.0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Ücretli bilet için 0'dan büyük bir tutar girin.",
        )

    max_cap = _EVENT_MAX_PRICE_LIMITS[cur]
    if raw_price > max_cap:
        max_str = "7.500 ₺ (TRY)" if cur == "TRY" else f"{int(max_cap)} {cur}"
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Bilet ücreti izin verilen üst limiti aşamaz (Maks. {max_str}).",
        )
    return round(raw_price, 2)
_EVENT_PDF_DIR = (
    "/tmp/vocaship_event_pdfs"
    if os.name != "nt"
    else os.path.join(tempfile.gettempdir(), "vocaship_event_pdfs")
)
_EVENT_BOARD_META: Dict[str, Dict[str, Any]] = {}
_CALENDAR_REMOVED_EVENTS: Dict[str, set] = {}
_CALENDAR_ADDED_EVENTS: Dict[str, set] = {}
_EVENT_TAGS_FALLBACK: Dict[str, Dict[str, Any]] = {}
_ALLOWED_EVENT_BOARD_FILE_MIME: Dict[str, tuple[str, str]] = {
    ".pdf": ("application/pdf", "pdf"),
    ".doc": ("application/msword", "word"),
    ".docx": ("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "word"),
    ".xls": ("application/vnd.ms-excel", "excel"),
    ".xlsx": ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "excel"),
    ".ppt": ("application/vnd.ms-powerpoint", "ppt"),
    ".pptx": ("application/vnd.openxmlformats-officedocument.presentationml.presentation", "ppt"),
    ".png": ("image/png", "image"),
    ".jpg": ("image/jpeg", "image"),
    ".jpeg": ("image/jpeg", "image"),
    ".webp": ("image/webp", "image"),
}
_BANNED_EVENT_USERS: Dict[str, set] = {}
_BANNED_DETAIL_MESSAGE = (
    "Bu kulüp etkinliğinden organizatör tarafından kalıcı olarak çıkarıldınız."
)


def _is_user_banned_from_event(db: Any, event_id: str, user_id: str) -> bool:
    """Kullanıcının ilgili etkinlikte kalıcı olarak yasaklı (is_banned) olup olmadığını kontrol eder."""
    clean_ev = str(event_id or "").strip()
    clean_uid = str(user_id or "").strip()
    if not clean_ev or not clean_uid:
        return False

    if clean_uid.lower() in _BANNED_EVENT_USERS.get(clean_ev, set()):
        return True

    try:
        res = (
            db.table("event_attendees")
            .select("*")
            .eq("event_id", clean_ev)
            .eq("user_id", clean_uid)
            .limit(1)
            .execute()
        )
        if res.data and len(res.data) > 0:
            row = res.data[0]
            if bool(row.get("is_banned")) or str(row.get("role") or "").strip().lower() == "banned":
                _BANNED_EVENT_USERS.setdefault(clean_ev, set()).add(clean_uid.lower())
                return True
    except Exception as exc:
        logger.debug(f"[Events Ban Check] Lookup warning for {clean_ev}/{clean_uid}: {exc}")

    return False


def _safe_event_pdf_key(event_id: str) -> str:
    clean = re.sub(r"[^a-zA-Z0-9_-]", "_", str(event_id or "").strip())
    return clean or "event"


def _event_pdf_path(event_id: str, ext: str = ".pdf") -> str:
    safe_ext = ext.lower() if ext.lower() in _ALLOWED_EVENT_BOARD_FILE_MIME else ".pdf"
    return os.path.join(_EVENT_PDF_DIR, f"{_safe_event_pdf_key(event_id)}{safe_ext}")


def _find_existing_event_board_file(event_id: str) -> Optional[str]:
    safe_key = _safe_event_pdf_key(event_id)
    meta = _EVENT_BOARD_META.get(safe_key)
    if meta:
        meta_path = str(meta.get("file_path") or "").strip()
        if meta_path and os.path.isfile(meta_path):
            return meta_path
    for ext in _ALLOWED_EVENT_BOARD_FILE_MIME.keys():
        candidate = os.path.join(_EVENT_PDF_DIR, f"{safe_key}{ext}")
        if os.path.isfile(candidate):
            return candidate
    return None


def _extract_missing_column(err_text: str) -> Optional[str]:
    """Supabase/PostgREST hata metninden eksik sütun adını yakalar."""
    m = re.search(r"Could not find the '([^']+)' column", err_text)
    if m:
        return m.group(1)
    m2 = re.search(r'column "([^"]+)" of relation "[^"]+" does not exist', err_text)
    if m2:
        return m2.group(1)
    return None


def _safe_insert_row(db: Any, table_name: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    """Veritabanı şemasında eksik opsiyonel sütun varsa ayıklayarak güvenli insert yapar."""
    candidate = dict(payload)
    last_err: Optional[Exception] = None
    for _ in range(10):
        try:
            res = db.table(table_name).insert(candidate).execute()
            if res.data and len(res.data) > 0:
                return dict(res.data[0])
            return candidate
        except Exception as exc:
            last_err = exc
            missing_col = _extract_missing_column(str(exc))
            if missing_col and missing_col in candidate:
                candidate.pop(missing_col, None)
                continue
            raise
    if last_err:
        raise last_err
    return candidate


def _safe_update_row(db: Any, table_name: str, row_id: str, updates: Dict[str, Any]) -> Dict[str, Any]:
    """Eksik opsiyonel sütunları ayıklayarak güvenli update yapar."""
    candidate = dict(updates)
    last_err: Optional[Exception] = None
    for _ in range(8):
        if not candidate:
            return {}
        try:
            res = db.table(table_name).update(candidate).eq("id", row_id).execute()
            if res.data and len(res.data) > 0:
                return dict(res.data[0])
            return candidate
        except Exception as exc:
            last_err = exc
            missing_col = _extract_missing_column(str(exc))
            if missing_col and missing_col in candidate:
                candidate.pop(missing_col, None)
                continue
            raise
    if last_err:
        raise last_err
    return candidate


_EVENT_LIST_SELECT_COLS = (
    "id, host_id, title, description, club_type, custom_club_type, subject_category, target_lang, cefr_level, age_group, topic_tag, topic_tags, scheduled_at, "
    "duration_minutes, is_recurring, max_participants, max_listeners, invite_slug, price, currency, "
    "visibility_status, linked_class_id, discussion_prompts, created_at"
)

_EVENT_DESCRIPTION_FALLBACK: Dict[str, str] = {}
_EVENT_CUSTOM_META_FALLBACK: Dict[str, Dict[str, Optional[str]]] = {}
_HOST_COOLDOWN_FALLBACK: Dict[str, datetime] = {}
_HOST_CANCEL_HISTORY: Dict[str, List[datetime]] = {}
_COOLDOWN_CANCEL_THRESHOLD = 2
_COOLDOWN_WINDOW_DAYS = 30
_COOLDOWN_DURATION_HOURS = 24


def _normalize_event_age_and_tags(ev: Dict[str, Any]) -> tuple[str, str, List[str]]:
    """Etkinlik kaydından age_group, topic_tag ve topic_tags değerlerini güvenli biçimde normalize eder."""
    eid = str(ev.get("id") or "").strip()
    fb = _EVENT_TAGS_FALLBACK.get(eid) or {}

    raw_age = ev.get("age_group")
    if not raw_age:
        raw_age = fb.get("age_group", "all")
    age_val = str(raw_age or "all").strip().lower()
    if age_val not in ("kids", "teens", "adults", "all"):
        age_val = "all"

    raw_tags = ev.get("topic_tags")
    if raw_tags is None or (isinstance(raw_tags, list) and len(raw_tags) == 0 and fb.get("topic_tags")):
        raw_tags = fb.get("topic_tags", [])
    tags_list: List[str] = []
    if isinstance(raw_tags, list):
        tags_list = [canonicalize_topic_tag(t) for t in raw_tags if str(t or "").strip()]
    elif isinstance(raw_tags, str) and raw_tags.strip():
        cleaned_str = raw_tags.strip().strip("{}")
        tags_list = [canonicalize_topic_tag(p.strip().strip('"')) for p in cleaned_str.split(",") if p.strip()]
    tags_list = [t for t in dict.fromkeys(tags_list) if t != "general"][:3]

    raw_topic_tag = ev.get("topic_tag")
    if not raw_topic_tag or str(raw_topic_tag).strip().lower() in ("general", "all"):
        fb_tag = fb.get("topic_tag")
        if fb_tag and str(fb_tag).strip().lower() not in ("general", "all"):
            raw_topic_tag = fb_tag
        elif tags_list:
            raw_topic_tag = tags_list[0]
    topic_tag_val = canonicalize_topic_tag(raw_topic_tag)
    if topic_tag_val != "general" and topic_tag_val not in tags_list:
        tags_list = [topic_tag_val, *tags_list][:3]

    return age_val, topic_tag_val, tags_list


def _select_active_events_bulk(
    db: Any,
    statuses: tuple,
    host_id: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """Tek toplu sorguyla yalnızca aktif kulüpleri (kapalı/arşiv hariç) ve gerekli sütunları çeker."""
    status_list = list(statuses)
    for cols in (_EVENT_LIST_SELECT_COLS, "*"):
        try:
            q = db.table("events").select(cols).in_("visibility_status", status_list)
            if host_id:
                q = q.eq("host_id", host_id)
            res = q.execute()
            return [dict(r) for r in (res.data or [])]
        except Exception as exc:
            if cols == "*":
                logger.warning(f"[Events] Bulk query warning (host={host_id}): {exc}")
    return []


def _fetch_user_locked_event_ids(db: Any, user_id: str) -> set:
    """Kullanıcının aktif cüzdan blokesi (booking_lock) olan event_id kümesini tek sorguda döner."""
    locked: set = set()
    clean_uid = str(user_id or "").strip()
    if not clean_uid:
        return locked
    try:
        res = (
            db.table("wallet_transactions")
            .select("reference_id")
            .eq("user_id", clean_uid)
            .eq("tx_type", "booking_lock")
            .eq("reference_type", "event")
            .execute()
        )
        for row in (res.data or []):
            ref_id = str(row.get("reference_id") or "").strip()
            if ref_id:
                locked.add(ref_id)
    except Exception:
        pass
    return locked


def _get_user_by_id(db: Any, user_id: str) -> Optional[Dict[str, Any]]:
    try:
        res = db.table("users").select("*").eq("id", user_id).limit(1).execute()
        if res.data and len(res.data) > 0:
            return dict(res.data[0])
    except Exception as exc:
        logger.warning(f"[Events] User lookup failed for {user_id}: {exc}")
    return None


def _get_event_by_id(db: Any, event_id: str) -> Optional[Dict[str, Any]]:
    try:
        res = db.table("events").select("*").eq("id", event_id).limit(1).execute()
        if res.data and len(res.data) > 0:
            return dict(res.data[0])
    except Exception as exc:
        logger.warning(f"[Events] Event lookup failed for {event_id}: {exc}")
    return None


def _get_user_event_attendee(db: Any, event_id: str, user_id: str) -> Optional[Dict[str, Any]]:
    """Kullanıcının ilgili etkinlikteki event_attendees kaydını (case-insensitive) döndürür."""
    clean_ev = str(event_id or "").strip()
    clean_uid = str(user_id or "").strip()
    if not clean_ev or not clean_uid:
        return None
    try:
        res = db.table("event_attendees").select("*").eq("event_id", clean_ev).execute()
        for row in (res.data or []):
            if str(row.get("user_id") or "").strip().lower() == clean_uid.lower():
                return dict(row)
    except Exception as exc:
        logger.debug(f"[Events] Attendee lookup warning for {clean_ev}/{clean_uid}: {exc}")
    return None


def _has_active_event_wallet_lock(db: Any, event_id: str, user_id: str) -> bool:
    """Kullanıcının bu etkinlik için aktif/tamamlanmış cüzdan booking_lock ödemesi var mı kontrol eder."""
    clean_ev = str(event_id or "").strip()
    clean_uid = str(user_id or "").strip()
    if not clean_ev or not clean_uid:
        return False
    try:
        from app.api.v1.endpoints.wallet import IN_MEMORY_WALLET_TXS

        for tx in IN_MEMORY_WALLET_TXS:
            if (
                str(tx.get("tx_type") or "").lower() == "booking_lock"
                and str(tx.get("status") or "").lower() in ("locked", "settled", "completed")
                and str(tx.get("target_type") or "").lower() == "event"
                and str(tx.get("target_id") or "").strip() == clean_ev
                and str(tx.get("user_id") or "").strip().lower() == clean_uid.lower()
            ):
                return True
    except Exception:
        pass
    try:
        res = (
            db.table("wallet_transactions")
            .select("status")
            .eq("user_id", clean_uid)
            .eq("tx_type", "booking_lock")
            .eq("target_type", "event")
            .eq("target_id", clean_ev)
            .execute()
        )
        for row in (res.data or []):
            if str(row.get("status") or "").strip().lower() in ("locked", "settled", "completed"):
                return True
    except Exception:
        pass
    return False


# =========================================================================
# 1. ETKİNLİK OLUŞTURMA (POST /api/v1/events)
# =========================================================================
@router.post("", status_code=status.HTTP_201_CREATED)
@router.post("/", status_code=status.HTTP_201_CREATED, include_in_schema=False)
async def create_event(
    payload: EventCreateRequest,
    db: Any = Depends(get_db),
):
    """
    Yeni bir küresel kulüp etkinliği oluşturur:
    1. host_id PRO veya admin değilse 403 PRO_REQUIRED
    2. Aynı host_id için aktif kulüp sayısı >= 3 ise 409
    3. Gemini Flash AI içerik moderasyonu (moderate_event_content)
    4. public_listed ve benzersiz CLB-XXXXX invite_slug ile kaydeder
    """
    host_row = _get_user_by_id(db, payload.host_id)
    if not host_row or not is_user_pro_or_admin(host_row):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="PRO_REQUIRED",
        )

    now_utc = datetime.now(timezone.utc)
    run_stale_events_cleanup(db)

    # İptal / No-Show bekleme süresi (event_cooldown_until) kontrolü
    raw_cooldown = host_row.get("event_cooldown_until")
    cooldown_dt = parse_iso_utc(raw_cooldown) if raw_cooldown else None
    mem_cooldown = _HOST_COOLDOWN_FALLBACK.get(payload.host_id.lower())
    if mem_cooldown and (cooldown_dt is None or mem_cooldown > cooldown_dt):
        cooldown_dt = mem_cooldown
    if cooldown_dt and cooldown_dt > now_utc:
        remaining_seconds = max(1, int((cooldown_dt - now_utc).total_seconds()))
        remaining_hours = max(1, (remaining_seconds + 3599) // 3600)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "HOST_COOLDOWN_ACTIVE",
                "cooldown_until": cooldown_dt.isoformat(),
                "remaining_hours": remaining_hours,
                "remaining_seconds": remaining_seconds,
            },
        )

    if payload.duration_minutes > 60:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Kulüp süresi en fazla 60 dakika olabilir.",
        )
    if payload.duration_minutes < 15:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Kulüp süresi en az 15 dakika olmalıdır.",
        )

    if _is_paid_sessions_enabled():
        validated_price = _validate_event_price_aml(
            price=payload.price,
            currency=payload.currency,
            is_paid=payload.is_paid,
        )
    else:
        validated_price = 0.0

    # Aynı organizatörün aktif (draft_invite_only, public_listed, live) etkinlik kotasını kontrol et (maks. 3)
    try:
        host_events_res = (
            db.table("events")
            .select("id, visibility_status")
            .eq("host_id", payload.host_id)
            .execute()
        )
        active_count = sum(
            1
            for ev in (host_events_res.data or [])
            if str(ev.get("visibility_status") or "").strip().lower() in _ACTIVE_EVENT_STATUSES
        )
        if active_count >= _MAX_ACTIVE_EVENTS_PER_HOST:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Aynı anda en fazla 3 aktif kulüp açabilirsiniz. Yeni bir kulüp açmak için mevcut kulüplerinizden birini tamamlayın veya iptal edin.",
            )
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning(f"[Events] Active event check warning for host {payload.host_id}: {exc}")

    # AI + Yerel İçerik Moderasyonu
    try:
        await moderate_event_content(
            title=payload.title,
            prompts=payload.discussion_prompts,
            reading_text=payload.reading_text,
            ui_lang=payload.ui_lang or "en",
        )
    except ValueError as mod_err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(mod_err),
        )

    event_id = str(uuid.uuid4())
    invite_slug = generate_invite_slug(db)
    resolved_topic_tag = canonicalize_topic_tag(payload.topic_tag)
    resolved_topic_tags = [t for t in (payload.topic_tags or []) if t != "general"]
    if resolved_topic_tag == "general" and resolved_topic_tags:
        resolved_topic_tag = resolved_topic_tags[0]
    elif resolved_topic_tag != "general" and resolved_topic_tag not in resolved_topic_tags:
        resolved_topic_tags = [resolved_topic_tag, *resolved_topic_tags][:3]

    allowed_currencies = ("TRY", "USD", "EUR")
    safe_currency = str(payload.currency or "USD").strip().upper()
    if safe_currency not in allowed_currencies:
        safe_currency = "USD"

    allowed_age_groups = ("all", "kids", "teens", "adults")
    safe_age_group = str(payload.age_group or "all").strip().lower()
    if safe_age_group not in allowed_age_groups:
        safe_age_group = "all"

    allowed_club_types = ("speaking", "reading", "writing", "custom")
    safe_club_type = str(payload.club_type or "speaking").strip().lower()
    if safe_club_type not in allowed_club_types:
        safe_club_type = "speaking"

    safe_target_lang = str(payload.target_lang or "EN").strip().upper()[:16] or "EN"
    safe_cefr_level = normalize_event_cefr_level(payload.cefr_level)

    event_record: Dict[str, Any] = {
        "id": event_id,
        "host_id": payload.host_id,
        "title": payload.title,
        "description": payload.description,
        "club_type": safe_club_type,
        "custom_club_type": payload.custom_club_type if safe_club_type == "custom" else None,
        "subject_category": payload.subject_category if safe_club_type == "custom" else None,
        "target_lang": safe_target_lang,
        "cefr_level": safe_cefr_level,
        "age_group": safe_age_group,
        "topic_tag": resolved_topic_tag,
        "topic_tags": resolved_topic_tags,
        "scheduled_at": payload.scheduled_at.isoformat(),
        "duration_minutes": max(15, min(60, int(payload.duration_minutes))),
        "is_recurring": bool(payload.is_recurring),
        "max_participants": max(2, min(20, int(payload.max_participants))),
        "discussion_prompts": payload.discussion_prompts,
        "reading_text": payload.reading_text,
        "target_vocabulary": payload.target_vocabulary,
        "price": validated_price,
        "currency": safe_currency,
        "linked_class_id": payload.linked_class_id,
        "invite_slug": invite_slug,
        "visibility_status": "public_listed",
        "report_count": 0,
        "created_at": now_utc.isoformat(),
    }

    write_db = get_write_db() or db
    try:
        try:
            created = _safe_insert_row(write_db, "events", event_record)
        except Exception as inner_exc:
            inner_msg = str(inner_exc)
            # If Supabase events_club_type_check hasn't been migrated to include 'custom' yet, retry safely as 'speaking'
            if "events_club_type_check" in inner_msg and event_record.get("club_type") == "custom":
                print(
                    f"[Events] events_club_type_check rejected 'custom'; retrying as 'speaking' for {event_id}",
                    flush=True,
                )
                logger.warning(
                    "[Events] events_club_type_check rejected 'custom'; retrying as 'speaking' for %s",
                    event_id,
                )
                fallback_record = dict(event_record)
                fallback_record["club_type"] = "speaking"
                created = _safe_insert_row(write_db, "events", fallback_record)
            else:
                raise
    except Exception as exc:
        print(
            f"[Events] Insert error: {exc!r} | club_type={safe_club_type} | cefr_level={safe_cefr_level} "
            f"| target_lang={safe_target_lang} | age_group={safe_age_group} | topic_tag={resolved_topic_tag} "
            f"| currency={safe_currency} | visibility_status=public_listed | duration={event_record['duration_minutes']} "
            f"| max_participants={event_record['max_participants']}",
            flush=True,
        )
        logger.exception(f"[Events] Insert error: {exc}")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="EVENT_SAVE_FAILED",
        )

    _EVENT_TAGS_FALLBACK[str(created.get("id") or event_id)] = {
        "age_group": payload.age_group,
        "topic_tag": resolved_topic_tag,
        "topic_tags": list(resolved_topic_tags),
    }
    _EVENT_DESCRIPTION_FALLBACK[str(created.get("id") or event_id)] = payload.description
    if payload.club_type == "custom":
        _EVENT_CUSTOM_META_FALLBACK[str(created.get("id") or event_id)] = {
            "custom_club_type": payload.custom_club_type,
            "subject_category": payload.subject_category,
        }
        created.setdefault("custom_club_type", payload.custom_club_type)
        created.setdefault("subject_category", payload.subject_category)

    created.setdefault("description", payload.description)
    created.setdefault("invite_slug", invite_slug)
    created.setdefault("visibility_status", "public_listed")
    created.setdefault("is_recurring", bool(payload.is_recurring))
    created.setdefault("age_group", payload.age_group)
    created.setdefault("topic_tag", resolved_topic_tag)
    created.setdefault("topic_tags", list(resolved_topic_tags))
    created.setdefault("speaker_count", 0)
    created.setdefault("listener_count", 0)
    created.setdefault("total_attendees", 0)
    created.setdefault("max_listeners", _DEFAULT_MAX_LISTENERS)
    created_host = fetch_host_summary(write_db, payload.host_id)
    created["host"] = created_host
    created["host_name"] = created_host.get("full_name", "")
    created["host_initials"] = created_host.get("initials", "")
    created["host_completed_events_count"] = int(created_host.get("completed_events_count") or 0)
    invalidate_events_cache()
    return created


# =========================================================================
# 2. AKILLI VİTRİN & EŞLEŞTİRME (GET /api/v1/events/discover)
# =========================================================================
@router.get("", status_code=status.HTTP_200_OK, include_in_schema=False)
@router.get("/", status_code=status.HTTP_200_OK, include_in_schema=False)
@router.get("/discover", status_code=status.HTTP_200_OK)
def discover_events(
    target_lang: Optional[str] = Query(None, description="Kulüp dili filtresi (TR, EN, DE, ES, FR, IT, RU)"),
    cefr_level: Optional[str] = Query(None, description="CEFR seviyesi (A1-A2, B1-B2, C1-C2, ALL)"),
    club_type: Optional[str] = Query(None, description="Kulüp türü (speaking, reading, writing)"),
    time_filter: str = Query("all", description="Zaman filtresi: live | today | week | all"),
    age_group: Optional[str] = Query(None, description="Yaş grubu filtresi: all | kids | teens | adults"),
    topic_tag: Optional[str] = Query(None, description="Konu / hobi etiketi filtresi (örn: gaming, art, stories)"),
    topic: Optional[str] = Query(None, description="Konu / hobi etiketi takma adı"),
    only_free: bool = Query(False, description="Yalnızca ücretsiz (price == 0) kulüpler"),
    has_spots: bool = Query(False, description="Kontenjanı dolmamış kulüpler"),
    max_duration: Optional[int] = Query(None, ge=1, description="Maksimum oturum süresi (dakika, örn: 30)"),
    price_filter: Optional[str] = Query(None, description="Ücret filtresi: all | free | paid"),
    pricing: Optional[str] = Query(None, description="Ücret filtresi takma adı: all | free | paid"),
    search: Optional[str] = Query(None, description="Başlık, konu, metin veya organizatör araması"),
    user_id: Optional[str] = Query(None, description="Opsiyonel mevcut kullanıcı kimliği (kayıt/bilet durumu için)"),
    db: Any = Depends(get_db),
):
    """
    Akıllı Kulüp Vitrini:
    - Önce 30 dk tampon süresini aşan başlatılmamış ('expired') ve süresi bitmiş canlı ('completed') etkinlikleri günceller.
    - Yalnızca 'public_listed' ve 'live' durumundaki etkinlikleri getirir.
    - Kalite skoru (avg_host_rating * 2 + speaker_count) ve yaklaşan saate göre sıralar.
    - İlk 4 etkinliği 'recommended', tüm eşleşenleri 'events' olarak döndürür.
    """
    clean_uid_for_discover = str(user_id or "").strip()
    cache_key = (
        (target_lang or "").strip().upper(),
        (cefr_level or "").strip().upper(),
        (club_type or "").strip().lower(),
        (time_filter or "all").strip().lower(),
        (age_group or "all").strip().lower(),
        (topic_tag or topic or "general").strip().lower(),
        bool(only_free),
        bool(has_spots),
        int(max_duration) if max_duration is not None else 0,
        (price_filter or pricing or "all").strip().lower(),
        (search or "").strip().lower(),
        clean_uid_for_discover.lower(),
    )
    now_mono = time.monotonic()
    with _EVENTS_CACHE_LOCK:
        cached = _DISCOVER_CACHE.get(cache_key)
        if cached and (now_mono - cached[0]) < _EVENTS_CACHE_TTL_SEC:
            return cached[1]

    run_stale_events_cleanup(db)

    raw_events: List[Dict[str, Any]] = _select_active_events_bulk(
        db, _PUBLIC_SHOWCASE_STATUSES
    )

    host_active_events: List[Dict[str, Any]] = []
    if clean_uid_for_discover and clean_uid_for_discover.lower() not in ("none", "null", "undefined"):
        host_active_events = _select_active_events_bulk(
            db, _ACTIVE_EVENT_STATUSES, host_id=clean_uid_for_discover
        )
        raw_events.extend(host_active_events)

    # Çift kayıtları ayıkla
    deduped: Dict[str, Dict[str, Any]] = {}
    for ev in raw_events:
        eid = str(ev.get("id") or "").strip()
        if eid:
            deduped[eid] = ev
    events_list = list(deduped.values())

    # Filtre hazırlığı
    now_utc = datetime.now(timezone.utc)
    clean_lang = (target_lang or "").strip().upper()
    clean_level = (cefr_level or "").strip().upper()
    clean_type = (club_type or "").strip().lower()
    clean_time = (time_filter or "all").strip().lower()
    clean_age = (age_group or "all").strip().lower()
    clean_pricing = (price_filter or pricing or "all").strip().lower()
    raw_topic_param = topic_tag if (topic_tag and topic_tag.strip()) else topic
    clean_topic = canonicalize_topic_tag(raw_topic_param) if raw_topic_param else "general"
    clean_search = (search or "").strip().lower()

    pre_filtered: List[Dict[str, Any]] = []
    for ev in events_list:
        ev_age, ev_topic_tag, ev_tags = _normalize_event_age_and_tags(ev)
        ev["age_group"] = ev_age
        ev["topic_tag"] = ev_topic_tag
        ev["topic_tags"] = ev_tags

        ev_status = str(ev.get("visibility_status") or "").strip().lower()
        ev_host_id = str(ev.get("host_id") or "").strip()
        is_requesting_host = bool(
            clean_uid_for_discover
            and ev_host_id
            and ev_host_id.lower() == clean_uid_for_discover.lower()
        )
        if ev_status in _CLOSED_EVENT_STATUSES:
            continue
        if ev_status not in _PUBLIC_SHOWCASE_STATUSES and not is_requesting_host:
            continue

        sched_dt = parse_iso_utc(ev.get("scheduled_at"))
        # Erken test girişinden kalan sahte 'live' durumunu vitrinde 'public_listed' (planlandı) olarak düzelt
        if ev_status == "live" and sched_dt is not None and (sched_dt - timedelta(minutes=15)) > now_utc:
            ev = dict(ev)
            ev["visibility_status"] = "public_listed"
            ev_status = "public_listed"

        if clean_lang and clean_lang != "ALL":
            if str(ev.get("target_lang") or "").strip().upper() != clean_lang:
                continue

        if clean_level and clean_level != "ALL":
            ev_lvl = str(ev.get("cefr_level") or "").strip().upper()
            if ev_lvl != clean_level and ev_lvl not in ("ALL", "ALL LEVELS"):
                continue

        if clean_type and clean_type != "all":
            if str(ev.get("club_type") or "").strip().lower() != clean_type:
                continue

        if clean_age and clean_age != "all":
            if ev_age != clean_age:
                continue

        ev_price_val = float(ev.get("price") or 0.0)
        if only_free or clean_pricing == "free":
            if ev_price_val > 0.0:
                continue
        elif clean_pricing == "paid":
            if ev_price_val <= 0.0:
                continue

        if max_duration is not None and max_duration > 0:
            ev_dur = int(ev.get("duration_minutes") or 45)
            if ev_dur > max_duration:
                continue

        if clean_topic and clean_topic != "general":
            if ev_topic_tag != clean_topic and clean_topic not in ev_tags:
                continue

        if clean_time == "live":
            if ev_status != "live":
                continue
        elif clean_time == "today":
            if ev_status != "live":
                if not sched_dt or sched_dt.date() != now_utc.date():
                    continue
        elif clean_time == "week":
            if ev_status != "live":
                if not sched_dt or sched_dt < (now_utc - timedelta(minutes=30)) or sched_dt > (now_utc + timedelta(days=7)):
                    continue

        pre_filtered.append(ev)

    # Kullanıcının favori / takvim kayıtlarını (event_attendees) tek sorguda çek
    # ÖNEMLİ: Eksik opsiyonel sütunlardan (is_banned, saved_to_calendar) etkilenmemek için select("*") kullan
    read_db = get_write_db() or db
    user_att_by_event: Dict[str, Dict[str, Any]] = {}
    removed_for_user: set = set()
    added_for_user: set = set()
    favorite_candidate_ids: List[str] = []
    if clean_uid_for_discover:
        try:
            att_res = (
                read_db.table("event_attendees")
                .select("*")
                .eq("user_id", clean_uid_for_discover)
                .execute()
            )
            for row in (att_res.data or []):
                eid = str(row.get("event_id") or "").strip()
                if eid:
                    user_att_by_event[eid] = dict(row)
        except Exception as exc:
            logger.warning(f"[Events Discover] event_attendees lookup warning for {clean_uid_for_discover}: {exc}")

        removed_for_user = _CALENDAR_REMOVED_EVENTS.get(clean_uid_for_discover.lower(), set())
        added_for_user = _CALENDAR_ADDED_EVENTS.get(clean_uid_for_discover.lower(), set())
        fav_id_set: List[str] = []
        seen_fav: set = set()
        for eid, att in user_att_by_event.items():
            if (
                not bool(att.get("is_banned"))
                and att.get("saved_to_calendar") is not False
                and eid not in removed_for_user
                and eid not in seen_fav
            ):
                seen_fav.add(eid)
                fav_id_set.append(eid)
        for eid in added_for_user:
            if eid not in removed_for_user and eid not in seen_fav:
                seen_fav.add(eid)
                fav_id_set.append(eid)
        favorite_candidate_ids = fav_id_set

        # Vitrin dışında kalan (ör. draft_invite_only) favori etkinlikler varsa tek sorguda tamamla
        missing_fav_ids = [eid for eid in favorite_candidate_ids if eid not in deduped]
        if missing_fav_ids:
            try:
                m_res = read_db.table("events").select("*").in_("id", missing_fav_ids[:100]).execute()
                for mev in (m_res.data or []):
                    meid = str(mev.get("id") or "").strip()
                    if meid and meid not in deduped:
                        deduped[meid] = dict(mev)
            except Exception as exc:
                logger.debug(f"[Events Discover] Missing favorite fetch warning: {exc}")

    # Tek seferde zenginleştir (vitrin + host aktif kulüpleri + aktif favori kulüpleri — N+1 yok)
    combined_for_enrich_map: Dict[str, Dict[str, Any]] = {}
    for ev in pre_filtered:
        eid = str(ev.get("id") or "").strip()
        if eid:
            combined_for_enrich_map[eid] = ev
    for hev in host_active_events:
        eid = str(hev.get("id") or "").strip()
        if eid and eid not in combined_for_enrich_map:
            combined_for_enrich_map[eid] = hev
    for fav_eid in favorite_candidate_ids:
        if fav_eid in deduped and fav_eid not in combined_for_enrich_map:
            fav_ev = deduped[fav_eid]
            fav_st = str(fav_ev.get("visibility_status") or "").strip().lower()
            if fav_st not in _CLOSED_EVENT_STATUSES:
                combined_for_enrich_map[fav_eid] = fav_ev

    all_enriched = enrich_and_rank_events(read_db, list(combined_for_enrich_map.values()))
    for item in all_enriched:
        age_v, topic_v, tags_v = _normalize_event_age_and_tags(item)
        item["age_group"] = age_v
        item["topic_tag"] = topic_v
        item["topic_tags"] = tags_v
        eid_desc = str(item.get("id") or "").strip()
        if not str(item.get("description") or "").strip() and eid_desc in _EVENT_DESCRIPTION_FALLBACK:
            item["description"] = _EVENT_DESCRIPTION_FALLBACK[eid_desc]
        fb_custom = _EVENT_CUSTOM_META_FALLBACK.get(eid_desc) or {}
        if item.get("custom_club_type") is None and fb_custom.get("custom_club_type"):
            item["custom_club_type"] = fb_custom["custom_club_type"]
        if item.get("subject_category") is None and fb_custom.get("subject_category"):
            item["subject_category"] = fb_custom["subject_category"]
    enriched_by_id = {str(item.get("id") or "").strip(): item for item in all_enriched}

    if clean_uid_for_discover and all_enriched:
        # Ücretli etkinliklerde cüzdan bloke kontrolünü tek toplu sorguda yap (N+1 yok)
        has_any_paid = any(float(item.get("price") or 0.0) > 0.0 for item in all_enriched)
        user_locked_event_ids = (
            _fetch_user_locked_event_ids(read_db, clean_uid_for_discover) if has_any_paid else set()
        )

        for item in all_enriched:
            eid = str(item.get("id") or "").strip()
            ev_host = str(item.get("host_id") or "").strip()
            ev_price = float(item.get("price") or 0.0)
            is_ev_host = bool(ev_host and ev_host.lower() == clean_uid_for_discover.lower())
            att = user_att_by_event.get(eid)
            att_pay = str((att or {}).get("payment_status") or "").strip().lower()
            has_paid_ticket = bool(
                is_ev_host
                or ev_price <= 0.0
                or att_pay in ("paid", "free", "subscription_active")
                or (eid in user_locked_event_ids)
            )
            is_reg = bool(
                is_ev_host
                or (att is not None and not bool(att.get("is_banned")))
                or (ev_price > 0.0 and has_paid_ticket)
            )
            in_cal = bool(
                is_ev_host
                or (
                    eid not in removed_for_user
                    and (
                        eid in added_for_user
                        or (
                            att is not None
                            and not bool(att.get("is_banned"))
                            and att.get("saved_to_calendar") is not False
                        )
                    )
                )
            )
            item["is_registered"] = is_reg
            item["in_calendar"] = in_cal
            item["is_favorite"] = in_cal
            item["user_has_paid"] = has_paid_ticket
            item["payment_status"] = (
                "host"
                if is_ev_host
                else ("paid" if (ev_price > 0.0 and has_paid_ticket) else (att_pay or ("free" if ev_price <= 0.0 else None)))
            )
            if att and att.get("role"):
                item["user_role"] = str(att.get("role"))
            elif is_ev_host:
                item["user_role"] = "speaker"
    else:
        for item in all_enriched:
            item["in_calendar"] = False
            item["is_favorite"] = False

    for item in all_enriched:
        max_spk = max(1, int(item.get("max_participants") or 12))
        max_lst = max(1, int(item.get("max_listeners") or _DEFAULT_MAX_LISTENERS))
        cur_spk = int(item.get("speaker_count") or 0)
        cur_lst = int(item.get("listener_count") or 0)
        item["max_listeners"] = max_lst
        item["is_room_full"] = bool(cur_spk >= max_spk and cur_lst >= max_lst)

    pre_filtered_ids = {str(ev.get("id") or "").strip() for ev in pre_filtered}
    ranked = [item for item in all_enriched if str(item.get("id") or "").strip() in pre_filtered_ids]

    if has_spots:
        ranked = [
            item
            for item in ranked
            if int(item.get("speaker_count") or 0) < max(1, int(item.get("max_participants") or 12))
        ]

    if clean_search:
        searched: List[Dict[str, Any]] = []
        for item in ranked:
            prompts_text = " ".join(str(p) for p in (item.get("discussion_prompts") or []))
            host_obj = item.get("host") or {}
            haystack = " ".join([
                str(item.get("title") or ""),
                prompts_text,
                str(item.get("reading_text") or ""),
                str(item.get("invite_slug") or ""),
                str(host_obj.get("full_name") or ""),
                str(host_obj.get("username") or ""),
            ]).lower()
            if clean_search in haystack:
                searched.append(item)
        ranked = searched

    enriched_my_events = [
        enriched_by_id[str(hev.get("id") or "").strip()]
        for hev in host_active_events
        if str(hev.get("id") or "").strip() in enriched_by_id
    ]
    enriched_my_events.sort(
        key=lambda r: str(r.get("created_at") or r.get("scheduled_at") or ""),
        reverse=True,
    )
    favorite_events = [
        enriched_by_id[fav_eid]
        for fav_eid in favorite_candidate_ids
        if fav_eid in enriched_by_id
        and str(enriched_by_id[fav_eid].get("visibility_status") or "").strip().lower()
        not in _CLOSED_EVENT_STATUSES
        and str(enriched_by_id[fav_eid].get("host_id") or "").strip().lower()
        != clean_uid_for_discover.lower()
    ]
    favorite_events.sort(key=lambda r: str(r.get("scheduled_at") or ""))
    public_recommended = [
        item
        for item in ranked
        if str(item.get("visibility_status") or "").strip().lower() in _PUBLIC_SHOWCASE_STATUSES
    ][:4]

    payload_out = {
        "recommended": public_recommended,
        "events": ranked,
        "my_events": enriched_my_events,
        "favorite_events": favorite_events,
        "total": len(ranked),
    }
    with _EVENTS_CACHE_LOCK:
        if len(_DISCOVER_CACHE) > 256:
            _DISCOVER_CACHE.clear()
        _DISCOVER_CACHE[cache_key] = (time.monotonic(), payload_out)
    return payload_out


# =========================================================================
# 2B. ORGANİZATÖRÜN AKTİF KULÜPLERİ (GET /api/v1/events/my-events)
# =========================================================================
@router.get("/my-events", status_code=status.HTTP_200_OK)
@router.get("/my-managed", status_code=status.HTTP_200_OK, include_in_schema=False)
def get_my_managed_events(
    user_id: str = Query(..., min_length=1, description="Organizatör kullanıcı kimliği"),
    db: Any = Depends(get_db),
):
    """
    Organizatörün kendi oluşturduğu ve halen aktif (draft_invite_only, public_listed, live)
    durumdaki tüm kulüpleri created_at azalan sırayla ve speaker_count / listener_count
    bilgileriyle döndürür. Önce süresi dolan etkinlikleri otomatik pasif arşive geçirir.
    """
    clean_uid = str(user_id or "").strip()
    if not clean_uid or clean_uid.lower() in ("none", "null", "undefined"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Geçerli bir user_id parametresi zorunludur.",
        )

    uid_cache_key = clean_uid.lower()
    now_mono = time.monotonic()
    with _EVENTS_CACHE_LOCK:
        cached_my = _MY_EVENTS_CACHE.get(uid_cache_key)
        if cached_my and (now_mono - cached_my[0]) < _EVENTS_CACHE_TTL_SEC:
            return cached_my[1]

    run_stale_events_cleanup(db)

    active_rows = _select_active_events_bulk(
        db, _ACTIVE_EVENT_STATUSES, host_id=clean_uid
    )

    # created_at azalan sırada sırala (en yeni en üstte)
    active_rows.sort(
        key=lambda r: str(r.get("created_at") or r.get("scheduled_at") or ""),
        reverse=True,
    )

    read_db = get_write_db() or db
    host_info = fetch_host_summary(read_db, clean_uid)
    ev_ids = [str(ev.get("id") or "").strip() for ev in active_rows]
    bulk_stats = fetch_bulk_event_attendee_stats(db, ev_ids)
    host_map_for_ratings = {eid: str(ev.get("host_id") or "").strip() for eid, ev in zip(ev_ids, active_rows)}
    bulk_ratings = fetch_bulk_event_rating_stats(db, ev_ids, host_map_for_ratings)
    enriched: List[Dict[str, Any]] = []
    for ev in active_rows:
        ev_id = str(ev.get("id") or "").strip()
        stats = bulk_stats.get(ev_id) or {
            "speaker_count": 0,
            "listener_count": 0,
            "total_attendees": 0,
        }
        r_stats = bulk_ratings.get(ev_id) or {
            "event_avg_rating": None,
            "event_rating_count": 0,
            "top_tags": [],
        }
        max_participants = int(ev.get("max_participants") or 12)
        age_v, topic_v, tags_v = _normalize_event_age_and_tags(ev)
        fb_custom = _EVENT_CUSTOM_META_FALLBACK.get(ev_id) or {}
        enriched.append({
            **ev,
            "description": str(ev.get("description") or "").strip() or _EVENT_DESCRIPTION_FALLBACK.get(ev_id, ""),
            "custom_club_type": ev.get("custom_club_type") or fb_custom.get("custom_club_type"),
            "subject_category": ev.get("subject_category") or fb_custom.get("subject_category"),
            "discussion_prompts": ev.get("discussion_prompts") if isinstance(ev.get("discussion_prompts"), list) else [],
            "age_group": age_v,
            "topic_tag": topic_v,
            "topic_tags": tags_v,
            "host": host_info,
            "host_name": host_info.get("full_name") or None,
            "host_avatar_url": host_info.get("avatar_url") or None,
            "host_username": host_info.get("username") or None,
            "host_rating": host_info.get("avg_host_rating", 0.0),
            "host_rating_count": int(host_info.get("host_rating_count") or 0),
            "host_badge": str(host_info.get("host_badge") or "new"),
            "host_completed_events_count": int(host_info.get("completed_events_count") or 0),
            "host_rating_tags": host_info.get("host_rating_tags") or {},
            "event_avg_rating": r_stats["event_avg_rating"],
            "event_rating_count": r_stats["event_rating_count"],
            "top_tags": r_stats["top_tags"],
            "speaker_count": stats["speaker_count"],
            "listener_count": stats["listener_count"],
            "max_listeners": int(ev.get("max_listeners") or _DEFAULT_MAX_LISTENERS),
            "total_attendees": stats["total_attendees"],
            "spots_remaining": max(0, max_participants - stats["speaker_count"]),
            "in_calendar": True,
            "is_favorite": True,
        })

    my_payload = {
        "events": enriched,
        "count": len(enriched),
        "max_active": _MAX_ACTIVE_EVENTS_PER_HOST,
    }
    with _EVENTS_CACHE_LOCK:
        if len(_MY_EVENTS_CACHE) > 256:
            _MY_EVENTS_CACHE.clear()
        _MY_EVENTS_CACHE[uid_cache_key] = (time.monotonic(), my_payload)
    return my_payload


# =========================================================================
# 2C. GEÇMİŞ / ARŞİV KULÜPLER (GET /api/v1/events/archive & /timeline)
# =========================================================================
@router.get("/archive", status_code=status.HTTP_200_OK)
@router.get("/timeline", status_code=status.HTTP_200_OK, include_in_schema=False)
def get_archived_events_for_user(
    user_id: str = Query(..., min_length=1, description="Kullanıcı kimliği"),
    limit: int = Query(default=50, ge=1, le=200, description="Maksimum arşiv kaydı"),
    db: Any = Depends(get_db),
):
    """
    Kullanıcının hem organizatör olarak yönettiği ('host') hem de katılımcı olarak yer aldığı
    ('participant') tamamlanmış / süresi geçmiş / arşivlenmiş kulüpleri birleştirip döndürür.
    """
    clean_uid = str(user_id or "").strip()
    if not clean_uid or clean_uid.lower() in ("none", "null", "undefined"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Geçerli bir user_id parametresi zorunludur.",
        )

    read_db = get_write_db() or db
    run_stale_events_cleanup(read_db)

    merged_map: Dict[str, Dict[str, Any]] = {}
    closed_list = list(_CLOSED_EVENT_STATUSES)

    # 1. Kullanıcının organizatör olarak açtığı kapalı/tamamlanmış kulüpler
    try:
        hosted_res = (
            read_db.table("events")
            .select("*")
            .eq("host_id", clean_uid)
            .in_("visibility_status", closed_list)
            .limit(150)
            .execute()
        )
        for ev in (hosted_res.data or []):
            eid = str(ev.get("id") or "").strip()
            if eid:
                merged_map[eid] = {**ev, "_is_host": True}
    except Exception as exc:
        logger.debug(f"[Events Archive] Hosted lookup warning for {clean_uid}: {exc}")

    # 2. Kullanıcının katılımcı (event_attendees) olarak girdiği kapalı/tamamlanmış kulüpler
    try:
        att_res = (
            read_db.table("event_attendees")
            .select("*")
            .eq("user_id", clean_uid)
            .limit(200)
            .execute()
        )
        att_event_ids = [
            str(r.get("event_id") or "").strip()
            for r in (att_res.data or [])
            if str(r.get("event_id") or "").strip() and not bool(r.get("is_banned"))
        ]
        missing_ids = [eid for eid in dict.fromkeys(att_event_ids) if eid not in merged_map]
        for i in range(0, len(missing_ids), 100):
            chunk = missing_ids[i : i + 100]
            ev_res = (
                read_db.table("events")
                .select("*")
                .in_("id", chunk)
                .in_("visibility_status", closed_list)
                .execute()
            )
            for ev in (ev_res.data or []):
                eid = str(ev.get("id") or "").strip()
                if eid and eid not in merged_map:
                    is_host_flag = str(ev.get("host_id") or "").strip().lower() == clean_uid.lower()
                    merged_map[eid] = {**ev, "_is_host": is_host_flag}
    except Exception as exc:
        logger.debug(f"[Events Archive] Participant lookup warning for {clean_uid}: {exc}")

    arch_event_ids = list(merged_map.keys())
    arch_host_map = {eid: str(ev.get("host_id") or "").strip() for eid, ev in merged_map.items()}
    arch_rating_stats = fetch_bulk_event_rating_stats(db, arch_event_ids, arch_host_map)

    items: List[Dict[str, Any]] = []
    for eid, ev in merged_map.items():
        is_host_val = bool(ev.get("_is_host"))
        age_v, topic_v, tags_v = _normalize_event_age_and_tags(ev)
        r_stats = arch_rating_stats.get(eid) or {
            "event_avg_rating": None,
            "event_rating_count": 0,
            "top_tags": [],
        }
        clean_ev = {k: v for k, v in ev.items() if not k.startswith("_")}
        items.append({
            **clean_ev,
            "age_group": age_v,
            "topic_tag": topic_v,
            "topic_tags": tags_v,
            "is_host": is_host_val,
            "user_role": "host" if is_host_val else "participant",
            "event_avg_rating": r_stats["event_avg_rating"],
            "event_rating_count": r_stats["event_rating_count"],
            "top_tags": r_stats["top_tags"],
        })

    items.sort(
        key=lambda r: str(r.get("ended_at") or r.get("scheduled_at") or ""),
        reverse=True,
    )
    items = items[:limit]

    return {
        "events": items,
        "count": len(items),
        "hosted_count": sum(1 for it in items if it.get("user_role") == "host"),
        "participant_count": sum(1 for it in items if it.get("user_role") == "participant"),
    }


# =========================================================================
# 2D. HERKESE AÇIK GEÇMİŞ KULÜPLER (GET /api/v1/events/past) & ORGANİZATÖR ÖZETİ
# =========================================================================
@router.get("/past", status_code=status.HTTP_200_OK)
def get_public_past_events(
    host_id: Optional[str] = Query(default=None, description="Opsiyonel organizatör kimliği"),
    target_lang: Optional[str] = Query(default=None, description="Kulüp dili filtresi"),
    cefr_level: Optional[str] = Query(default=None, description="CEFR seviyesi"),
    club_type: Optional[str] = Query(default=None, description="Kulüp türü: speaking, reading, writing"),
    search: Optional[str] = Query(default=None, description="Başlık veya organizatör adı araması"),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Any = Depends(get_db),
):
    """
    Herkese açık yalnızca visibility_status == 'completed' olan geçmiş kulüpleri
    scheduled_at azalan sırada döndürür (taslak, iptal, expired gösterilmez).
    """
    read_db = get_write_db() or db
    try:
        q = read_db.table("events").select("*").eq("visibility_status", "completed")
        if host_id and str(host_id).strip():
            q = q.eq("host_id", str(host_id).strip())
        if target_lang and str(target_lang).strip().upper() not in ("", "ALL"):
            q = q.eq("target_lang", str(target_lang).strip().upper())
        if cefr_level and str(cefr_level).strip().upper() not in ("", "ALL"):
            q = q.eq("cefr_level", str(cefr_level).strip().upper())
        if club_type and str(club_type).strip().lower() in ("speaking", "reading", "writing", "custom"):
            q = q.eq("club_type", str(club_type).strip().lower())
        res = q.execute()
        rows = [dict(r) for r in (res.data or [])]
    except Exception as exc:
        logger.warning(f"[Events Past] Query warning: {exc}")
        rows = []

    rows.sort(key=lambda r: str(r.get("scheduled_at") or r.get("created_at") or ""), reverse=True)

    ev_ids = [str(ev.get("id") or "").strip() for ev in rows if str(ev.get("id") or "").strip()]
    host_ids = [str(ev.get("host_id") or "").strip() for ev in rows if str(ev.get("host_id") or "").strip()]
    host_cache = fetch_bulk_host_summaries(read_db, host_ids)
    host_cache_lower = {k.lower(): v for k, v in host_cache.items()}
    bulk_stats = fetch_bulk_event_attendee_stats(read_db, ev_ids)
    host_map_for_ratings = {eid: str(ev.get("host_id") or "").strip() for eid, ev in zip(ev_ids, rows)}
    bulk_ratings = fetch_bulk_event_rating_stats(read_db, ev_ids, host_map_for_ratings)

    clean_search = str(search or "").strip().lower()
    enriched: List[Dict[str, Any]] = []
    for ev in rows:
        eid = str(ev.get("id") or "").strip()
        hid = str(ev.get("host_id") or "").strip()
        host_info = host_cache.get(hid) or host_cache_lower.get(hid.lower()) or {}
        stats = bulk_stats.get(eid) or {"speaker_count": 0, "listener_count": 0, "total_attendees": 0}
        r_stats = bulk_ratings.get(eid) or {"event_avg_rating": None, "event_rating_count": 0, "top_tags": []}
        h_name = host_info.get("full_name") or None
        h_username = host_info.get("username") or None
        if clean_search:
            haystack = " ".join([
                str(ev.get("title") or ""),
                str(h_name or ""),
                str(h_username or ""),
                str(ev.get("topic_tag") or ""),
            ]).lower()
            if clean_search not in haystack:
                continue
        fb_custom = _EVENT_CUSTOM_META_FALLBACK.get(eid) or {}
        enriched.append({
            "id": eid,
            "title": ev.get("title") or "",
            "club_type": ev.get("club_type") or "speaking",
            "custom_club_type": ev.get("custom_club_type") or fb_custom.get("custom_club_type"),
            "subject_category": ev.get("subject_category") or fb_custom.get("subject_category"),
            "target_lang": ev.get("target_lang") or "EN",
            "cefr_level": ev.get("cefr_level") or "ALL",
            "scheduled_at": ev.get("scheduled_at"),
            "duration_minutes": int(ev.get("duration_minutes") or 45),
            "host_id": hid,
            "host_name": h_name,
            "host_initials": host_info.get("initials") or "",
            "host_username": h_username,
            "host_avatar_url": host_info.get("avatar_url") or None,
            "host_rating": float(host_info.get("avg_host_rating") or 0.0),
            "host_rating_count": int(host_info.get("host_rating_count") or 0),
            "host_badge": str(host_info.get("host_badge") or "new"),
            "host_completed_events_count": int(host_info.get("completed_events_count") or 0),
            "speaker_count": int(stats["speaker_count"]),
            "listener_count": int(stats["listener_count"]),
            "max_participants": int(ev.get("max_participants") or 12),
            "avg_rating": r_stats["event_avg_rating"],
            "rating_count": int(r_stats["event_rating_count"]),
            "visibility_status": "completed",
        })

    total = len(enriched)
    return {
        "events": enriched[offset : offset + limit],
        "total": total,
        "limit": limit,
        "offset": offset,
    }


@router.get("/host/{host_id}/summary", status_code=status.HTTP_200_OK)
def get_host_public_summary(host_id: str, db: Any = Depends(get_db)):
    """Organizatörün toplam tamamlanan oturum sayısını, puanını ve son 10 tamamlanan kulübünü döner."""
    clean_hid = str(host_id or "").strip()
    if not clean_hid:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Geçersiz host_id.")
    read_db = get_write_db() or db
    host_info = fetch_host_summary(read_db, clean_hid)
    try:
        res = (
            read_db.table("events")
            .select("*")
            .eq("host_id", clean_hid)
            .eq("visibility_status", "completed")
            .execute()
        )
        rows = [dict(r) for r in (res.data or [])]
    except Exception as exc:
        logger.warning(f"[Events Host Summary] Query warning for {clean_hid}: {exc}")
        rows = []

    rows.sort(key=lambda r: str(r.get("scheduled_at") or r.get("created_at") or ""), reverse=True)
    recent_rows = rows[:10]
    ev_ids = [str(ev.get("id") or "").strip() for ev in recent_rows if str(ev.get("id") or "").strip()]
    bulk_stats = fetch_bulk_event_attendee_stats(read_db, ev_ids)
    bulk_ratings = fetch_bulk_event_rating_stats(read_db, ev_ids, {eid: clean_hid for eid in ev_ids})
    recent_events: List[Dict[str, Any]] = []
    for ev in recent_rows:
        eid = str(ev.get("id") or "").strip()
        stats = bulk_stats.get(eid) or {"speaker_count": 0, "listener_count": 0}
        r_stats = bulk_ratings.get(eid) or {"event_avg_rating": None, "event_rating_count": 0}
        fb_custom = _EVENT_CUSTOM_META_FALLBACK.get(eid) or {}
        recent_events.append({
            "id": eid,
            "title": ev.get("title") or "",
            "club_type": ev.get("club_type") or "speaking",
            "custom_club_type": ev.get("custom_club_type") or fb_custom.get("custom_club_type"),
            "subject_category": ev.get("subject_category") or fb_custom.get("subject_category"),
            "target_lang": ev.get("target_lang") or "EN",
            "cefr_level": ev.get("cefr_level") or "ALL",
            "scheduled_at": ev.get("scheduled_at"),
            "duration_minutes": int(ev.get("duration_minutes") or 45),
            "speaker_count": int(stats["speaker_count"]),
            "listener_count": int(stats["listener_count"]),
            "max_participants": int(ev.get("max_participants") or 12),
            "avg_rating": r_stats["event_avg_rating"],
            "rating_count": int(r_stats["event_rating_count"]),
        })

    return {
        "host_id": clean_hid,
        "host_name": host_info.get("full_name") or None,
        "host_initials": host_info.get("initials") or "",
        "host_username": host_info.get("username") or None,
        "host_avatar_url": host_info.get("avatar_url") or None,
        "completed_events_count": max(int(host_info.get("completed_events_count") or 0), len(rows)),
        "avg_host_rating": float(host_info.get("avg_host_rating") or 0.0),
        "host_rating_count": int(host_info.get("host_rating_count") or 0),
        "host_badge": str(host_info.get("host_badge") or "new"),
        "recent_events": recent_events,
    }


# =========================================================================
# 3. DAVET LİNKİYLE ETKİNLİK DETAYI (GET /api/v1/events/invite/{slug})
# =========================================================================
@router.get("/invite/{slug}", status_code=status.HTTP_200_OK)
def get_event_by_invite_slug(
    slug: str,
    user_id: Optional[str] = Query(default=None, description="Opsiyonel yasak kontrolü için kullanıcı kimliği"),
    db: Any = Depends(get_db),
):
    """
    Davet kodu (örn: CLB-84K2M) ile etkinlik detayını, organizatör bilgisini,
    katılımcı sayılarını ve bağlı özel sınıf (linked_class_id) özetini döndürür.
    Etkinlik henüz 'draft_invite_only' durumundayken bile erişilebilirdir.
    """
    clean_slug = str(slug or "").strip().upper()
    if not clean_slug:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Geçersiz davet kodu.")

    run_stale_events_cleanup(db)

    event_row: Optional[Dict[str, Any]] = None
    try:
        res = db.table("events").select("*").eq("invite_slug", clean_slug).limit(1).execute()
        if res.data and len(res.data) > 0:
            event_row = dict(res.data[0])
    except Exception as exc:
        logger.debug(f"[Events Invite] Exact slug lookup warning: {exc}")

    if event_row is None:
        try:
            all_res = db.table("events").select("*").execute()
            for row in (all_res.data or []):
                if str(row.get("invite_slug") or "").strip().upper() == clean_slug:
                    event_row = dict(row)
                    break
        except Exception:
            pass

    if not event_row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="EVENT_NOT_FOUND",
        )

    ev_id = str(event_row.get("id") or "")
    clean_uid = str(user_id or "").strip()
    event_host_id = str(event_row.get("host_id") or "").strip()
    if (
        clean_uid
        and clean_uid.lower() != event_host_id.lower()
        and _is_user_banned_from_event(db, ev_id, clean_uid)
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=_BANNED_DETAIL_MESSAGE,
        )
    host_info = fetch_host_summary(db, event_host_id)
    stats = fetch_event_attendee_stats(db, ev_id)
    max_participants = int(event_row.get("max_participants") or 12)
    linked_class = fetch_linked_class_summary(db, event_row.get("linked_class_id"))

    event_price = float(event_row.get("price") or 0.0)
    is_ev_host = bool(clean_uid and clean_uid.lower() == event_host_id.lower())
    user_att = _get_user_event_attendee(db, ev_id, clean_uid) if (clean_uid and not is_ev_host) else None
    att_pay_status = str((user_att or {}).get("payment_status") or "").strip().lower()
    has_wallet_lock = bool(
        clean_uid and not is_ev_host and event_price > 0.0 and _has_active_event_wallet_lock(db, ev_id, clean_uid)
    )
    user_has_paid = bool(
        event_price <= 0.0
        or is_ev_host
        or att_pay_status in ("paid", "free", "subscription_active")
        or has_wallet_lock
    )
    is_registered = bool(
        is_ev_host
        or (user_att is not None and not bool(user_att.get("is_banned")))
        or has_wallet_lock
    )
    resolved_payment_status = (
        "host"
        if is_ev_host
        else (
            "paid"
            if (event_price > 0.0 and user_has_paid)
            else (att_pay_status or ("free" if (is_registered and event_price <= 0.0) else None))
        )
    )
    resolved_user_role = (
        "speaker"
        if is_ev_host
        else (str(user_att.get("role")) if (user_att and user_att.get("role")) else None)
    )
    removed_set = _CALENDAR_REMOVED_EVENTS.get(clean_uid.lower(), set()) if clean_uid else set()
    added_set = _CALENDAR_ADDED_EVENTS.get(clean_uid.lower(), set()) if clean_uid else set()
    in_calendar = bool(
        is_ev_host
        or (
            ev_id not in removed_set
            and (
                ev_id in added_set
                or (
                    user_att is not None
                    and not bool(user_att.get("is_banned"))
                    and user_att.get("saved_to_calendar") is not False
                )
            )
        )
    )

    age_v, topic_v, tags_v = _normalize_event_age_and_tags(event_row)
    max_listeners = max(1, int(event_row.get("max_listeners") or _DEFAULT_MAX_LISTENERS))
    is_room_full = bool(
        stats["speaker_count"] >= max_participants
        and stats["listener_count"] >= max_listeners
    )
    fb_custom = _EVENT_CUSTOM_META_FALLBACK.get(ev_id) or {}
    return {
        **event_row,
        "custom_club_type": event_row.get("custom_club_type") or fb_custom.get("custom_club_type"),
        "subject_category": event_row.get("subject_category") or fb_custom.get("subject_category"),
        "age_group": age_v,
        "topic_tag": topic_v,
        "topic_tags": tags_v,
        "host": host_info,
        "host_name": host_info.get("full_name") or "",
        "host_initials": host_info.get("initials") or "",
        "host_username": host_info.get("username"),
        "host_rating": host_info.get("avg_host_rating", 0.0),
        "host_rating_count": int(host_info.get("host_rating_count") or 0),
        "host_badge": str(host_info.get("host_badge") or "new"),
        "max_listeners": max_listeners,
        "speaker_count": stats["speaker_count"],
        "listener_count": stats["listener_count"],
        "total_attendees": stats["total_attendees"],
        "spots_remaining": max(0, max_participants - stats["speaker_count"]),
        "is_room_full": is_room_full,
        "linked_class": linked_class,
        "linked_class_title": linked_class.get("name") if linked_class else None,
        "linked_class_slug": linked_class.get("invite_slug") if linked_class else None,
        "user_has_paid": user_has_paid,
        "is_registered": is_registered,
        "in_calendar": in_calendar,
        "is_favorite": in_calendar,
        "payment_status": resolved_payment_status,
        "user_role": resolved_user_role,
    }


# =========================================================================
# 4. ETKİNLİĞE KAYIT & 2 KATILIMCI VİTRİN EŞİĞİ (POST /api/v1/events/{event_id}/register & /join)
# =========================================================================
@router.post("/{event_id}/register", status_code=status.HTTP_200_OK)
@router.post("/{event_id}/join", status_code=status.HTTP_200_OK)
def register_for_event(
    event_id: str,
    payload: EventRegisterRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Any = Depends(get_db),
):
    """
    Kullanıcıyı (ücretsiz veya PRO) kulüp etkinliğine kaydeder (idempotent):
    - JWT current_user sahipliğini doğrular (IDOR koruması).
    - Organizatör veya zaten kayıtlı kullanıcı tekrar çağırırsa mevcut rolü ve kotayı korur.
    - speaker_count < max_participants ise 'speaker', aksi halde 'listener' rolü atar (max_listeners=30).
    - Ücretsiz kullanıcılarda aylık 1 ücretsiz kulüp kotasını kontrol eder.
    """
    auth_uid = str(current_user.get("id") or "").strip()
    req_uid = payload.user_id.strip()
    is_admin = str(current_user.get("role") or "").strip().lower() == "admin"
    if req_uid and auth_uid and req_uid.lower() != auth_uid.lower() and not is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Başka bir kullanıcı adına kulübe katılım yapılamaz.",
        )
    effective_user_id = req_uid if (is_admin and req_uid) else auth_uid
    payload.user_id = effective_user_id
    event_row = _get_event_by_id(db, event_id)
    if not event_row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="EVENT_NOT_FOUND",
        )

    current_status = str(event_row.get("visibility_status") or "draft_invite_only").strip().lower()
    if current_status in _CLOSED_EVENT_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="EVENT_CLOSED",
        )

    event_host_id = str(event_row.get("host_id") or "").strip()
    is_host = payload.user_id.lower() == event_host_id.lower()
    if not is_host and _is_user_banned_from_event(db, event_id, payload.user_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=_BANNED_DETAIL_MESSAGE,
        )
    if not is_host:
        try:
            from app.api.v1.endpoints.reports import get_event_cooldown_remaining_minutes

            cd_min = get_event_cooldown_remaining_minutes(db, payload.user_id)
            if cd_min > 0:
                cd_hours = max(1, (cd_min + 59) // 60)
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"Canlı etkinliklere katılımınız geçici olarak donduruldu (~{cd_hours} saat kaldı). Kelime ve okuma özelliklerini kullanmaya devam edebilirsiniz.",
                )
        except HTTPException:
            raise
        except Exception:
            pass

    stats_before = fetch_event_attendee_stats(db, event_id)
    max_participants = int(event_row.get("max_participants") or 12)
    event_price = float(event_row.get("price") or 0.0)

    if is_host:
        return {
            "event_id": event_id,
            "user_id": payload.user_id,
            "role": "speaker",
            "already_registered": True,
            "payment_status": "host",
            "speaker_count": stats_before["speaker_count"],
            "listener_count": stats_before["listener_count"],
            "total_attendees": stats_before["total_attendees"],
            "spots_remaining": max(0, max_participants - stats_before["speaker_count"]),
            "visibility_status": current_status,
            "promoted_to_public": False,
        }

    existing_att = _get_user_event_attendee(db, event_id, payload.user_id)
    already_registered = existing_att is not None
    max_listeners = max(1, int(event_row.get("max_listeners") or _DEFAULT_MAX_LISTENERS))
    if already_registered:
        assigned_role = str(existing_att.get("role") or "speaker")
    else:
        if stats_before["speaker_count"] < max_participants:
            assigned_role = "speaker"
        else:
            if stats_before["listener_count"] >= max_listeners:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail={
                        "error": "ROOM_CAPACITY_FULL",
                        "message": "Bu odanın dinleyici kapasitesi doldu.",
                    },
                )
            assigned_role = "listener"

        # Ücretsiz kullanıcılar için aylık 1 ücretsiz kulüp katılım kotasını doğrula ve tüket (host/kayıtlı hariç)
        check_and_consume_monthly_club_quota(db, payload.user_id, event_id, increment=True)

        initial_pay_status = (
            "free"
            if event_price <= 0.0
            else ("paid" if _has_active_event_wallet_lock(db, event_id, payload.user_id) else "pending")
        )
        attendee_record = {
            "id": str(uuid.uuid4()),
            "event_id": event_id,
            "user_id": payload.user_id,
            "role": assigned_role,
            "payment_status": initial_pay_status,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        try:
            _safe_insert_row(db, "event_attendees", attendee_record)
        except Exception as exc:
            logger.error(f"[Events Register] Attendee insert error: {exc}")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Etkinlik kaydı tamamlanamadı: {exc}",
            )

    # Güncel katılımcı sayısını tekrar hesapla
    stats_after = fetch_event_attendee_stats(db, event_id)
    total_attendees = stats_after["total_attendees"]
    if not already_registered and total_attendees <= stats_before["total_attendees"]:
        total_attendees = stats_before["total_attendees"] + 1

    new_visibility_status = current_status
    promoted_to_public = False

    # KRİTİK VİTRİN KURALI: draft_invite_only + toplam gerçek katılımcı >= 2 -> public_listed
    if current_status == "draft_invite_only" and total_attendees >= 2:
        try:
            _safe_update_row(db, "events", event_id, {"visibility_status": "public_listed"})
            new_visibility_status = "public_listed"
            promoted_to_public = True
        except Exception as exc:
            logger.warning(f"[Events Register] Auto-publish warning for {event_id}: {exc}")

    return {
        "status": "already_registered" if already_registered else "registered",
        "event_id": event_id,
        "user_id": payload.user_id,
        "role": assigned_role,
        "in_calendar": True,
        "speaker_count": stats_after["speaker_count"],
        "listener_count": stats_after["listener_count"],
        "total_attendees": total_attendees,
        "visibility_status": new_visibility_status,
        "promoted_to_public": promoted_to_public,
    }


# =========================================================================
# 4B. UYGULAMA İÇİ TAKVİME EKLE / ÇIKAR (POST & DELETE /{event_id}/calendar)
# =========================================================================
@router.post("/{event_id}/calendar", status_code=status.HTTP_200_OK)
@router.post("/{event_id}/calendar/", status_code=status.HTTP_200_OK, include_in_schema=False)
def add_event_to_user_calendar(
    event_id: str,
    payload: EventRegisterRequest,
    db: Any = Depends(get_db),
):
    """
    Kullanıcının açıkça 'Takvime Ekle' tıklamasıyla kulübü yalnızca VocaShip'in yerleşik
    Takvim & Arşiv (WeeklyScheduleGrid) görünümüne ekler.
    """
    write_db = get_write_db() or db
    event_row = _get_event_by_id(write_db, event_id)
    if not event_row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="EVENT_NOT_FOUND")

    current_status = str(event_row.get("visibility_status") or "public_listed").strip().lower()
    if current_status in _CLOSED_EVENT_STATUSES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="EVENT_CLOSED")

    clean_uid = payload.user_id.strip()
    event_host_id = str(event_row.get("host_id") or "").strip()
    is_host = clean_uid.lower() == event_host_id.lower()
    if not is_host and _is_user_banned_from_event(write_db, event_id, clean_uid):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=_BANNED_DETAIL_MESSAGE)

    # Daha önce takvimden çıkarıldıysa işareti temizle ve bellek içi favori listesine ekle
    _CALENDAR_REMOVED_EVENTS.get(clean_uid.lower(), set()).discard(event_id)
    _CALENDAR_ADDED_EVENTS.setdefault(clean_uid.lower(), set()).add(event_id)

    stats_before = fetch_event_attendee_stats(write_db, event_id)
    if is_host:
        return {
            "event_id": event_id,
            "user_id": clean_uid,
            "in_calendar": True,
            "is_favorite": True,
            "is_host": True,
            "speaker_count": stats_before["speaker_count"],
            "total_attendees": stats_before["total_attendees"],
        }

    existing_att = _get_user_event_attendee(write_db, event_id, clean_uid)
    if existing_att:
        try:
            _safe_update_row(write_db, "event_attendees", str(existing_att["id"]), {"saved_to_calendar": True})
        except Exception:
            pass
    # Not: Henüz kulübe katılmamış kullanıcı için event_attendees içine sahte katılımcı kaydı
    # YAZILMAZ; böylece "Takvime Ekle" işlemi aylık ücretsiz kulüp kotasını ve oda kapasitesini atlatamaz.

    stats_after = fetch_event_attendee_stats(write_db, event_id)
    return {
        "event_id": event_id,
        "user_id": clean_uid,
        "in_calendar": True,
        "is_favorite": True,
        "is_host": False,
        "speaker_count": stats_after["speaker_count"],
        "total_attendees": stats_after["total_attendees"],
    }


@router.delete("/{event_id}/calendar", status_code=status.HTTP_200_OK)
@router.delete("/{event_id}/calendar/", status_code=status.HTTP_200_OK, include_in_schema=False)
def remove_event_from_user_calendar(
    event_id: str,
    user_id: str = Query(..., min_length=1),
    db: Any = Depends(get_db),
):
    """
    Kullanıcının eklediği kulübü VocaShip yerleşik takviminden çıkarır.
    Ücretli biletli katılımcıların ödeme kaydını silmez, yalnızca takvim görünümünden gizler.
    """
    write_db = get_write_db() or db
    event_row = _get_event_by_id(write_db, event_id)
    if not event_row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="EVENT_NOT_FOUND")

    clean_uid = user_id.strip()
    event_host_id = str(event_row.get("host_id") or "").strip()
    if clean_uid.lower() == event_host_id.lower():
        return {
            "event_id": event_id,
            "user_id": clean_uid,
            "in_calendar": True,
            "is_favorite": True,
            "is_host": True,
            "detail": "Kendi yönettiğiniz kulübü takvimden çıkaramazsınız.",
        }

    _CALENDAR_ADDED_EVENTS.get(clean_uid.lower(), set()).discard(event_id)
    _CALENDAR_REMOVED_EVENTS.setdefault(clean_uid.lower(), set()).add(event_id)

    existing_att = _get_user_event_attendee(write_db, event_id, clean_uid)
    if existing_att:
        pay_st = str(existing_att.get("payment_status") or "").strip().lower()
        if pay_st == "paid":
            # Ücretli bilet hakkını koru, sadece favori/takvim görünümünden gizle
            try:
                _safe_update_row(write_db, "event_attendees", str(existing_att["id"]), {"saved_to_calendar": False})
            except Exception:
                pass
        else:
            try:
                write_db.table("event_attendees").delete().eq("id", str(existing_att["id"])).execute()
            except Exception as exc:
                logger.warning(f"[Events Calendar Remove] Delete warning: {exc}")
                try:
                    _safe_update_row(write_db, "event_attendees", str(existing_att["id"]), {"saved_to_calendar": False})
                except Exception:
                    pass

    stats_after = fetch_event_attendee_stats(write_db, event_id)
    return {
        "event_id": event_id,
        "user_id": clean_uid,
        "in_calendar": False,
        "is_favorite": False,
        "is_host": False,
        "speaker_count": stats_after["speaker_count"],
        "total_attendees": stats_after["total_attendees"],
    }


# =========================================================================
# 5. OTURUMU BAŞLATMA & TAMAMLAMA (POST /start & /complete)
# =========================================================================
@router.post("/{event_id}/start", status_code=status.HTTP_200_OK)
def start_event(
    event_id: str,
    payload: Optional[EventActionRequest] = Body(default=None),
    db: Any = Depends(get_db),
):
    """Organizatör etkinliği başlattığında durumu 'live' olarak günceller."""
    event_row = _get_event_by_id(db, event_id)
    if not event_row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="EVENT_NOT_FOUND")

    if payload and payload.host_id:
        if str(event_row.get("host_id") or "").strip() != payload.host_id.strip():
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="HOST_ONLY")

    current_status = str(event_row.get("visibility_status") or "").strip().lower()
    if current_status in ("expired", "completed"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="EVENT_CLOSED")

    now_utc = datetime.now(timezone.utc)
    sched_dt = parse_iso_utc(event_row.get("scheduled_at"))
    if sched_dt is not None and (sched_dt - timedelta(minutes=15)) > now_utc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Etkinlik planlanan başlama saatine 15 dakikadan az kaldığında canlı yayına alınabilir.",
        )

    now_iso = now_utc.isoformat()
    _safe_update_row(
        db,
        "events",
        event_id,
        {"visibility_status": "live", "started_at": now_iso},
    )

    return {
        "event_id": event_id,
        "visibility_status": "live",
        "started_at": now_iso,
        "message": "Etkinlik canlı olarak başlatıldı.",
    }


@router.post("/{event_id}/end", status_code=status.HTTP_200_OK)
@router.post("/{event_id}/end/", status_code=status.HTTP_200_OK, include_in_schema=False)
@router.post("/{event_id}/complete", status_code=status.HTTP_200_OK)
def complete_event(
    event_id: str,
    payload: Optional[EventActionRequest] = Body(default=None),
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Any = Depends(get_db),
):
    """
    Organizatör etkinliği sonlandırdığında durumu 'completed' ve ended_at=NOW() yapar:
    - JWT current_user kimliği etkinlik host_id (veya admin) ile eşleşmiyorsa 403 döndürür.
    - Aktif vitrinden ve organizatörün 3 aktif kulüp kotasından düşer.
    - Pasif Ders Arşivi / timeline geçmişine otomatik yansır.
    - completed_events_count sayacını artırır, haftalık tekrarlıysa sonraki haftayı açar ve emanet bakiyeyi çözer.
    """
    write_db = get_write_db() or db
    event_row = _get_event_by_id(write_db, event_id)
    if not event_row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="EVENT_NOT_FOUND")

    host_id = str(event_row.get("host_id") or "").strip()
    auth_uid = str(current_user.get("id") or "").strip()
    is_admin = str(current_user.get("role") or "").strip().lower() == "admin"
    body_requester_id = str(
        (payload.host_id if payload and payload.host_id else None)
        or (payload.user_id if payload and payload.user_id else None)
        or ""
    ).strip()
    if body_requester_id and auth_uid and body_requester_id.lower() != auth_uid.lower() and not is_admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="HOST_ONLY")
    if host_id and auth_uid.lower() != host_id.lower() and not is_admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="HOST_ONLY")

    was_already_completed = str(event_row.get("visibility_status") or "").strip().lower() == "completed"
    now_iso = datetime.now(timezone.utc).isoformat()

    _safe_update_row(
        write_db,
        "events",
        event_id,
        {
            "visibility_status": "completed",
            "status": "completed",
            "ended_at": now_iso,
            "completed_at": now_iso,
        },
    )

    new_completed_count: Optional[int] = None
    if host_id and not was_already_completed:
        host_row = _get_user_by_id(write_db, host_id)
        if host_row:
            new_completed_count = int(host_row.get("completed_events_count") or 0) + 1
            try:
                _safe_update_row(
                    write_db,
                    "users",
                    host_id,
                    {"completed_events_count": new_completed_count},
                )
            except Exception as exc:
                logger.warning(f"[Events Complete] Could not increment completed_events_count for {host_id}: {exc}")

    next_recurring_event = None
    if not was_already_completed and bool(event_row.get("is_recurring")):
        next_recurring_event = spawn_next_recurring_event(write_db, event_row)

    escrow_settlement = None
    try:
        from app.api.v1.endpoints.wallet import settle_target_escrow
        escrow_settlement = settle_target_escrow(
            target_type="event",
            target_id=event_id,
            host_id=host_id,
            db=write_db,
        )
    except Exception as exc:
        logger.warning(f"[Events Complete] Wallet settlement notice for {event_id}: {exc}")

    return {
        "event_id": event_id,
        "status": "completed",
        "visibility_status": "completed",
        "ended_at": now_iso,
        "completed_at": now_iso,
        "completed_events_count": new_completed_count,
        "next_recurring_event": next_recurring_event,
        "escrow_settlement": escrow_settlement,
        "message": "Etkinlik sonlandırıldı ve arşive taşındı.",
    }


# =========================================================================
# 6. ŞİKAYET & OTOMATİK VİTRİNDEN KALDIRMA (POST /api/v1/events/{event_id}/report)
# =========================================================================
@router.post("/{event_id}/report", status_code=status.HTTP_200_OK)
def report_event(
    event_id: str,
    payload: EventReportRequest,
    db: Any = Depends(get_db),
):
    """
    Etkinliğin report_count sayacını 1 artırır.
    report_count >= 3 olursa visibility_status = 'expired' yaparak vitrinden anında kaldırır.
    """
    event_row = _get_event_by_id(db, event_id)
    if not event_row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="EVENT_NOT_FOUND")

    current_count = int(event_row.get("report_count") or 0)
    new_report_count = current_count + 1
    current_status = str(event_row.get("visibility_status") or "draft_invite_only").strip().lower()

    updates: Dict[str, Any] = {"report_count": new_report_count}
    removed_from_discover = False
    new_status = current_status

    if new_report_count >= 3:
        updates["visibility_status"] = "expired"
        new_status = "expired"
        removed_from_discover = True

    _safe_update_row(db, "events", event_id, updates)

    return {
        "event_id": event_id,
        "reported_by": payload.user_id,
        "reason": payload.reason,
        "report_count": new_report_count,
        "visibility_status": new_status,
        "removed_from_discover": removed_from_discover,
    }


# =========================================================================
# 7. LIVEKIT CANLI KULÜP ODASI TOKEN (POST /api/v1/events/{event_id}/livekit-token)
# =========================================================================
@router.post("/{event_id}/livekit-token", status_code=status.HTTP_200_OK)
@router.post("/{event_id}/livekit-token/", status_code=status.HTTP_200_OK, include_in_schema=False)
def create_event_livekit_token(
    event_id: str,
    payload: EventLiveKitTokenRequest,
    db: Any = Depends(get_db),
):
    """
    Küresel kulüp canlı odası (vocaship-event-{event_id}) için LiveKit JWT token üretir:
    1. Etkinliğin açık olduğunu doğrular (katılımcılar için PRO zorunluluğu aranmaz).
    2. Organizatör değilse event_attendees kaydını doğrular; yoksa kontenjana göre speaker/listener kaydeder.
    3. Organizatör veya speaker için can_publish=True, listener için can_publish=False izniyle token üretir.
    """
    run_stale_events_cleanup(db)
    event_row = _get_event_by_id(db, event_id)
    if not event_row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="EVENT_NOT_FOUND")

    current_status = str(event_row.get("visibility_status") or "draft_invite_only").strip().lower()
    if current_status in _CLOSED_EVENT_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"EVENT_CLOSED:{current_status}",
        )

    user_row = _get_user_by_id(db, payload.user_id) or {}

    is_host = str(event_row.get("host_id") or "").strip().lower() == payload.user_id.lower()
    if not is_host and _is_user_banned_from_event(db, event_id, payload.user_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=_BANNED_DETAIL_MESSAGE,
        )
    if not is_host:
        try:
            from app.api.v1.endpoints.reports import get_event_cooldown_remaining_minutes

            cd_min = get_event_cooldown_remaining_minutes(db, payload.user_id)
            if cd_min > 0:
                cd_hours = max(1, (cd_min + 59) // 60)
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"Canlı etkinliklere katılımınız geçici olarak donduruldu (~{cd_hours} saat kaldı). Kelime ve okuma özelliklerini kullanmaya devam edebilirsiniz.",
                )
        except HTTPException:
            raise
        except Exception:
            pass
    max_participants = int(event_row.get("max_participants") or 12)
    event_price = float(event_row.get("price") or 0.0)
    effective_visibility_status = current_status

    if is_host:
        effective_role = "speaker"
        # Organizatör kontrol amaçlı erken girdiyse (>15 dk kala) 'live' yapma;
        # yalnızca scheduled_at - 15 dk <= şu_an_utc <= scheduled_at + duration_minutes + 30 dk aralığında 'live' yap.
        now_utc = datetime.now(timezone.utc)
        sched_dt = parse_iso_utc(event_row.get("scheduled_at"))
        duration_min = max(1, int(event_row.get("duration_minutes") or 45))
        in_live_window = (
            sched_dt is None
            or (
                (sched_dt - timedelta(minutes=15)) <= now_utc
                <= (sched_dt + timedelta(minutes=duration_min + 30))
            )
        )
        if in_live_window and current_status in ("draft_invite_only", "public_listed", "scheduled"):
            try:
                _safe_update_row(
                    db,
                    "events",
                    event_id,
                    {"visibility_status": "live", "started_at": now_utc.isoformat()},
                )
                effective_visibility_status = "live"
            except Exception as live_exc:
                logger.warning(f"[Events LiveKit] Auto-live update warning for {event_id}: {live_exc}")
        elif not in_live_window and current_status == "live":
            # Erken hazırlık girişinde sahte 'live' kalmışsa 'public_listed' (planlandı) olarak koru
            effective_visibility_status = "public_listed"
            try:
                _safe_update_row(db, "events", event_id, {"visibility_status": "public_listed"})
            except Exception:
                pass
    else:
        existing_att = _get_user_event_attendee(db, event_id, payload.user_id)
        att_pay_status = str((existing_att or {}).get("payment_status") or "").strip().lower()
        has_wallet_lock = (
            event_price > 0.0 and _has_active_event_wallet_lock(db, event_id, payload.user_id)
        )
        has_paid = bool(
            event_price <= 0.0
            or att_pay_status in ("paid", "free", "subscription_active")
            or has_wallet_lock
        )

        if event_price > 0.0 and not has_paid:
            raise HTTPException(
                status_code=status.HTTP_402_PAYMENT_REQUIRED,
                detail="PAYMENT_REQUIRED",
            )

        is_real_attendee = (
            existing_att is not None
            and str(existing_att.get("role") or "").strip().lower() != "bookmark"
        )
        if is_real_attendee:
            # Zaten gerçek katılımcı kaydı var (/calendar sahte kayıt oluşturmaz): mevcut rolü ve kotayı koru
            effective_role = str(existing_att.get("role") or "speaker")
            _record_attendee_joined_once(db, event_id, payload.user_id, existing_att)
            if has_wallet_lock and att_pay_status not in ("paid", "subscription_active") and existing_att.get("id"):
                try:
                    _safe_update_row(db, "event_attendees", str(existing_att["id"]), {"payment_status": "paid"})
                except Exception:
                    pass
        else:
            stats_before = fetch_event_attendee_stats(db, event_id)
            max_listeners = max(1, int(event_row.get("max_listeners") or _DEFAULT_MAX_LISTENERS))
            if stats_before["speaker_count"] < max_participants:
                effective_role = "speaker"
            else:
                if stats_before["listener_count"] >= max_listeners:
                    raise HTTPException(
                        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                        detail={
                            "error": "ROOM_CAPACITY_FULL",
                            "message": "Bu odanın dinleyici kapasitesi doldu.",
                        },
                    )
                effective_role = "listener"

            # Yeni katılımcı için aylık ücretsiz kulüp kotasını doğrula ve tüket (host ve mevcut kayıtlılar muaf)
            check_and_consume_monthly_club_quota(db, payload.user_id, event_id, increment=True)

            now_joined_iso = datetime.now(timezone.utc).isoformat()
            attendee_record = {
                "id": str(uuid.uuid4()),
                "event_id": event_id,
                "user_id": payload.user_id,
                "role": effective_role,
                "payment_status": "free" if event_price <= 0.0 else "paid",
                "joined_at": now_joined_iso,
                "created_at": now_joined_iso,
            }
            try:
                _safe_insert_row(db, "event_attendees", attendee_record)
            except Exception:
                minimal_record = {k: v for k, v in attendee_record.items() if k != "joined_at"}
                try:
                    _safe_insert_row(db, "event_attendees", minimal_record)
                except Exception as exc:
                    logger.warning(f"[Events LiveKit] Auto-register warning for {event_id}: {exc}")
            with _EVENTS_CACHE_LOCK:
                _ATTENDANCE_JOINED_AT.setdefault((event_id, payload.user_id.lower()), now_joined_iso)

            stats_after = fetch_event_attendee_stats(db, event_id)
            total_attendees = max(stats_after["total_attendees"], stats_before["total_attendees"] + 1)
            if current_status == "draft_invite_only" and total_attendees >= 2:
                try:
                    _safe_update_row(db, "events", event_id, {"visibility_status": "public_listed"})
                except Exception:
                    pass

    livekit_url = (os.getenv("LIVEKIT_URL") or "").strip()
    api_key = (os.getenv("LIVEKIT_API_KEY") or "").strip()
    api_secret = (os.getenv("LIVEKIT_API_SECRET") or "").strip()
    if not livekit_url or not api_key or not api_secret:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="LiveKit sunucu yapılandırması eksik (LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET).",
        )

    from livekit import api as livekit_api

    room_name = f"vocaship-event-{event_id}"
    can_publish = bool(is_host or effective_role == "speaker")
    display_name = str(
        user_row.get("full_name") or user_row.get("username") or "Katılımcı"
    ).strip()

    grant = livekit_api.VideoGrants(
        room_join=True,
        room=room_name,
        can_publish=can_publish,
        can_subscribe=True,
        can_publish_data=True,
    )
    jwt_token = (
        livekit_api.AccessToken(api_key, api_secret)
        .with_identity(payload.user_id)
        .with_name(display_name)
        .with_grants(grant)
        .to_jwt()
    )

    return {
        "token": jwt_token,
        "server_url": livekit_url,
        "room_name": room_name,
        "role": effective_role,
        "is_host": is_host,
        "visibility_status": effective_visibility_status,
    }


# =========================================================================
# 7B. ROL DEĞİŞTİRME: KONUŞMACI YAP / DİNLEYİCİYE AL (POST /api/v1/events/{event_id}/promote)
# =========================================================================
@router.post("/{event_id}/promote", status_code=status.HTTP_200_OK)
@router.post("/{event_id}/promote/", status_code=status.HTTP_200_OK, include_in_schema=False)
def promote_event_participant(
    event_id: str,
    payload: EventPromoteRequest,
    db: Any = Depends(get_db),
):
    """
    Organizatörün canlı odadaki bir katılımcıyı 'speaker' (söz verme / kamera+mikrofon açma)
    veya 'listener' (dinleyiciye alma) rolüne geçirip güncel LiveKit JWT token üretmesini sağlar.
    """
    event_row = _get_event_by_id(db, event_id)
    if not event_row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="EVENT_NOT_FOUND")

    current_status = str(event_row.get("visibility_status") or "draft_invite_only").strip().lower()
    if current_status in ("expired", "completed"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="EVENT_CLOSED")

    event_host_id = str(event_row.get("host_id") or "").strip()
    if not event_host_id or event_host_id.lower() != payload.host_id.lower():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="ONLY_HOST_CAN_PROMOTE",
        )

    # 1. event_attendees tablosunda hedef kullanıcının rolünü güncelle (yoksa ekle)
    attendee_row: Optional[Dict[str, Any]] = None
    try:
        a_res = (
            db.table("event_attendees")
            .select("*")
            .eq("event_id", event_id)
            .eq("user_id", payload.target_user_id)
            .limit(1)
            .execute()
        )
        if a_res.data and len(a_res.data) > 0:
            attendee_row = dict(a_res.data[0])
    except Exception as exc:
        logger.warning(f"[Events Promote] Attendee lookup warning for {event_id}: {exc}")

    if attendee_row and attendee_row.get("id"):
        _safe_update_row(
            db,
            "event_attendees",
            str(attendee_row["id"]),
            {"role": payload.new_role},
        )
    else:
        _safe_insert_row(
            db,
            "event_attendees",
            {
                "id": str(uuid.uuid4()),
                "event_id": event_id,
                "user_id": payload.target_user_id,
                "role": payload.new_role,
                "created_at": datetime.now(timezone.utc).isoformat(),
            },
        )

    # 2. Yeni rol yetkisine göre güncel LiveKit JWT token üret
    livekit_url = (os.getenv("LIVEKIT_URL") or "").strip()
    api_key = (os.getenv("LIVEKIT_API_KEY") or "").strip()
    api_secret = (os.getenv("LIVEKIT_API_SECRET") or "").strip()
    if not livekit_url or not api_key or not api_secret:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="LiveKit sunucu yapılandırması eksik (LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET).",
        )

    from livekit import api as livekit_api

    target_user_row = _get_user_by_id(db, payload.target_user_id) or {}
    display_name = str(
        target_user_row.get("full_name") or target_user_row.get("username") or "Katılımcı"
    ).strip()

    room_name = f"vocaship-event-{event_id}"
    can_publish = payload.new_role == "speaker"

    grant = livekit_api.VideoGrants(
        room_join=True,
        room=room_name,
        can_publish=can_publish,
        can_subscribe=True,
        can_publish_data=True,
    )
    jwt_token = (
        livekit_api.AccessToken(api_key, api_secret)
        .with_identity(payload.target_user_id)
        .with_name(display_name)
        .with_grants(grant)
        .to_jwt()
    )

    stats_after = fetch_event_attendee_stats(db, event_id)

    return {
        "status": "updated",
        "event_id": event_id,
        "target_user_id": payload.target_user_id,
        "new_role": payload.new_role,
        "can_publish": can_publish,
        "token": jwt_token,
        "server_url": livekit_url,
        "room_name": room_name,
        "speaker_count": stats_after["speaker_count"],
        "listener_count": stats_after["listener_count"],
        "total_attendees": stats_after["total_attendees"],
    }


# =========================================================================
# 7C. ODADAN ATMA & KALICI YASAKLAMA (POST /api/v1/events/{event_id}/kick)
# =========================================================================
@router.post("/{event_id}/kick", status_code=status.HTTP_200_OK)
@router.post("/{event_id}/kick/", status_code=status.HTTP_200_OK, include_in_schema=False)
async def kick_event_participant(
    event_id: str,
    payload: EventKickRequest,
    db: Any = Depends(get_db),
):
    """
    Organizatörün kötü niyetli bir katılımcıyı canlı kulüp odasından anında düşürüp
    event_attendees tablosunda is_banned=True olarak kalıcı yasaklamasını sağlar.
    """
    event_row = _get_event_by_id(db, event_id)
    if not event_row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="EVENT_NOT_FOUND")

    event_host_id = str(event_row.get("host_id") or "").strip()
    if not event_host_id or event_host_id.lower() != payload.host_id.lower():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="ONLY_HOST_CAN_KICK",
        )

    if payload.target_user_id.lower() == event_host_id.lower():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="HOST_CANNOT_KICK_SELF",
        )

    # 1. event_attendees kaydını is_banned=True ve role='listener' olarak güncelle/ekle
    attendee_row: Optional[Dict[str, Any]] = None
    try:
        a_res = (
            db.table("event_attendees")
            .select("*")
            .eq("event_id", event_id)
            .eq("user_id", payload.target_user_id)
            .limit(1)
            .execute()
        )
        if a_res.data and len(a_res.data) > 0:
            attendee_row = dict(a_res.data[0])
    except Exception as exc:
        logger.warning(f"[Events Kick] Attendee lookup warning for {event_id}: {exc}")

    if attendee_row and attendee_row.get("id"):
        _safe_update_row(
            db,
            "event_attendees",
            str(attendee_row["id"]),
            {"is_banned": True, "role": "listener"},
        )
    else:
        _safe_insert_row(
            db,
            "event_attendees",
            {
                "id": str(uuid.uuid4()),
                "event_id": event_id,
                "user_id": payload.target_user_id,
                "role": "listener",
                "is_banned": True,
                "created_at": datetime.now(timezone.utc).isoformat(),
            },
        )

    _BANNED_EVENT_USERS.setdefault(event_id, set()).add(payload.target_user_id.lower())

    # 2. LiveKit Server API ile katılımcıyı canlı odadan anında düşür
    livekit_removed = False
    livekit_url = (os.getenv("LIVEKIT_URL") or "").strip()
    api_key = (os.getenv("LIVEKIT_API_KEY") or "").strip()
    api_secret = (os.getenv("LIVEKIT_API_SECRET") or "").strip()
    if livekit_url and api_key and api_secret:
        try:
            from livekit import api as livekit_api

            room_name = f"vocaship-event-{event_id}"
            async with livekit_api.LiveKitAPI(livekit_url, api_key, api_secret) as lkapi:
                await lkapi.room.remove_participant(
                    livekit_api.RoomParticipantIdentity(
                        room=room_name,
                        identity=payload.target_user_id,
                    )
                )
            livekit_removed = True
        except Exception as lk_exc:
            logger.warning(
                f"[Events Kick] LiveKit remove_participant warning for {payload.target_user_id}: {lk_exc}"
            )

    stats_after = fetch_event_attendee_stats(db, event_id)
    return {
        "status": "kicked_and_banned",
        "event_id": event_id,
        "target_user_id": payload.target_user_id,
        "is_banned": True,
        "livekit_removed": livekit_removed,
        "speaker_count": stats_after["speaker_count"],
        "listener_count": stats_after["listener_count"],
        "total_attendees": stats_after["total_attendees"],
    }


@router.post("/{event_id}/attendance/leave", status_code=status.HTTP_200_OK)
def track_event_attendance_leave(
    event_id: str,
    payload: EventActionRequest,
    db: Any = Depends(get_db),
):
    """Katılımcının çıkışında veya periyodik kalp atışında left_at ve duration_minutes günceller."""
    clean_uid = str(payload.user_id or "").strip()
    if not clean_uid:
        return {"ok": False}
    attendee_row = _get_user_event_attendee(db, event_id, clean_uid)
    now_iso = datetime.now(timezone.utc).isoformat()
    elapsed_min = int(_compute_attendee_minutes(event_id, clean_uid, attendee_row))
    if attendee_row and attendee_row.get("id"):
        try:
            db.table("event_attendees").update(
                {"left_at": now_iso, "duration_minutes": elapsed_min}
            ).eq("id", str(attendee_row["id"])).execute()
        except Exception:
            pass
    return {"ok": True, "duration_minutes": elapsed_min}


# =========================================================================
# 8. 5 YILDIZLI ORGANİZATÖR PUANLAMA (POST /api/v1/events/{event_id}/rate)
# =========================================================================
@router.post("/{event_id}/rate", status_code=status.HTTP_200_OK)
@router.post("/{event_id}/rate/", status_code=status.HTTP_200_OK, include_in_schema=False)
def rate_event_host(
    event_id: str,
    payload: EventRateRequest,
    db: Any = Depends(get_db),
):
    """
    Katılımcının organizatöre 1-5 arası yıldız puanı vermesini kaydeder:
    - Kendi kendine oy verme (user_id == event.host_id) hesaba dahil edilmez (ignored_self_vote: True).
    - Geçerli gerçek oylar (v = host_rating_count, R = ham ortalama) üzerinden Bayesyen puan hesaplanır:
      bayesian_score = ((v * R) + (5 * 4.2)) / (v + 5)
    - users.avg_host_rating ve users.host_rating_count alanlarını güvenli şekilde günceller.
    """
    event_row = _get_event_by_id(db, event_id)
    if not event_row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="EVENT_NOT_FOUND")

    host_id = str(event_row.get("host_id") or "").strip()
    voter_id = str(payload.user_id or "").strip()
    selected_tags = sanitize_feedback_tags(getattr(payload, "tags", []))

    # Kendi kendine oy engeli: avg_host_rating, host_rating_count ve etiket hesabına dahil etme
    if host_id and voter_id and voter_id.lower() == host_id.lower():
        host_summary = fetch_host_summary(db, host_id)
        return {
            "status": "ignored",
            "ignored_self_vote": True,
            "event_id": event_id,
            "new_host_rating": float(host_summary.get("avg_host_rating") or 0.0),
            "host_rating_count": int(host_summary.get("host_rating_count") or 0),
            "host_rating_tags": host_summary.get("host_rating_tags") or {},
        }

    # 1. Katılımcı kaydını bul ve 5 dakika katılım kilidini doğrula
    attendee_row: Optional[Dict[str, Any]] = None
    try:
        a_res = (
            db.table("event_attendees")
            .select("*")
            .eq("event_id", event_id)
            .eq("user_id", voter_id)
            .limit(1)
            .execute()
        )
        if a_res.data and len(a_res.data) > 0:
            attendee_row = dict(a_res.data[0])
    except Exception as exc:
        logger.debug(f"[Events Rate] Attendee lookup warning: {exc}")

    attended_minutes = _compute_attendee_minutes(event_id, voter_id, attendee_row)
    if attended_minutes < 5.0:
        lang_code = str(getattr(payload, "ui_lang", "tr") or "tr").strip().lower()[:2]
        gate_msg = (
            "Değerlendirme yapabilmek için oturumda en az 5 dakika bulunmuş olmalısınız."
            if lang_code == "tr"
            else "You must attend at least 5 minutes of the session to leave a rating."
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=gate_msg,
        )

    if attendee_row and attendee_row.get("id"):
        att_id = str(attendee_row["id"])
        updated_with_tags = False
        try:
            db.table("event_attendees").update(
                {
                    "rating": int(payload.rating),
                    "feedback_tags": selected_tags,
                    "duration_minutes": max(5, int(attended_minutes)),
                }
            ).eq("id", att_id).execute()
            updated_with_tags = True
        except Exception:
            updated_with_tags = False
        if not updated_with_tags:
            try:
                db.table("event_attendees").update(
                    {"rating": int(payload.rating), "feedback_tags": selected_tags}
                ).eq("id", att_id).execute()
            except Exception:
                _safe_update_row(db, "event_attendees", att_id, {"rating": int(payload.rating)})
    else:
        inserted_with_tags = False
        row_id = str(uuid.uuid4())
        now_iso = datetime.now(timezone.utc).isoformat()
        try:
            db.table("event_attendees").insert(
                {
                    "id": row_id,
                    "event_id": event_id,
                    "user_id": voter_id,
                    "role": "speaker",
                    "rating": int(payload.rating),
                    "feedback_tags": selected_tags,
                    "duration_minutes": max(5, int(attended_minutes)),
                    "created_at": now_iso,
                }
            ).execute()
            inserted_with_tags = True
        except Exception:
            inserted_with_tags = False
        if not inserted_with_tags:
            _safe_insert_row(
                db,
                "event_attendees",
                {
                    "id": row_id,
                    "event_id": event_id,
                    "user_id": voter_id,
                    "role": "speaker",
                    "rating": int(payload.rating),
                    "created_at": now_iso,
                },
            )

    # 2. Organizatörün tamamlanmış en güncel 20 etkinliğindeki (hareketli ortalama) gerçek oyları & etiketleri çek
    ratings_list: List[float] = []
    agg_tags: Dict[str, int] = {}
    if host_id:
        host_event_ids: List[str] = []
        try:
            he_res = (
                db.table("events")
                .select("id, visibility_status, ended_at, scheduled_at")
                .eq("host_id", host_id)
                .execute()
            )
            host_rows = list(he_res.data or [])
            completed_rows = [
                r for r in host_rows
                if str(r.get("visibility_status") or "").strip().lower() == "completed"
                or str(r.get("id") or "").strip() == event_id
            ]
            completed_rows.sort(
                key=lambda r: str(r.get("ended_at") or r.get("scheduled_at") or ""),
                reverse=True,
            )
            host_event_ids = [
                str(r.get("id") or "").strip()
                for r in completed_rows[:20]
                if str(r.get("id") or "").strip()
            ]
        except Exception as exc:
            logger.warning(f"[Events Rate] Host events lookup warning: {exc}")
            host_event_ids = [event_id]

        if event_id not in host_event_ids:
            host_event_ids = ([event_id] + host_event_ids)[:20]

        for he_id in host_event_ids:
            rows_for_he: List[Dict[str, Any]] = []
            try:
                r_res = db.table("event_attendees").select("user_id, rating, feedback_tags").eq("event_id", he_id).execute()
                rows_for_he = r_res.data or []
            except Exception:
                try:
                    r_res = db.table("event_attendees").select("user_id, rating").eq("event_id", he_id).execute()
                    rows_for_he = r_res.data or []
                except Exception:
                    rows_for_he = []

            for row in rows_for_he:
                row_uid = str(row.get("user_id") or "").strip()
                if row_uid and row_uid.lower() == host_id.lower():
                    continue
                raw_r = row.get("rating")
                if raw_r is not None:
                    try:
                        val = float(raw_r)
                        if 1.0 <= val <= 5.0:
                            ratings_list.append(val)
                    except (TypeError, ValueError):
                        pass
                for tag in sanitize_feedback_tags(row.get("feedback_tags")):
                    agg_tags[tag] = agg_tags.get(tag, 0) + 1

    if not ratings_list:
        ratings_list = [float(payload.rating)]

    v = len(ratings_list)
    raw_avg = sum(ratings_list) / v
    BAYESIAN_M = 5.0
    BAYESIAN_C = 4.2
    new_avg = round(((v * raw_avg) + (BAYESIAN_M * BAYESIAN_C)) / (v + BAYESIAN_M), 2)
    new_badge = compute_host_badge(v, new_avg)

    # 3. users tablosunda avg_host_rating, host_rating_count, host_badge ve host_rating_tags güvenli güncelle
    if host_id:
        persisted = False
        for candidate in (
            {
                "avg_host_rating": new_avg,
                "host_rating_count": v,
                "host_badge": new_badge,
                "host_rating_tags": agg_tags,
            },
            {
                "avg_host_rating": new_avg,
                "host_rating_count": v,
                "host_badge": new_badge,
            },
            {
                "avg_host_rating": new_avg,
                "host_rating_count": v,
            },
            {
                "avg_host_rating": new_avg,
            },
        ):
            try:
                db.table("users").update(candidate).eq("id", host_id).execute()
                persisted = True
                break
            except Exception:
                continue
        if not persisted:
            logger.warning(f"[Events Rate] Could not update host rating fields for {host_id}")

    # Önbellekleri temizle ki vitrin & yönettiğim kulüpler yeni puanı hemen göstersin
    try:
        with _EVENTS_CACHE_LOCK:
            _DISCOVER_CACHE.clear()
            _MY_EVENTS_CACHE.clear()
    except Exception:
        pass

    return {
        "status": "rated",
        "ignored_self_vote": False,
        "event_id": event_id,
        "rating": int(payload.rating),
        "tags": selected_tags,
        "raw_average": round(raw_avg, 2),
        "new_host_rating": new_avg,
        "host_rating_count": v,
        "host_badge": new_badge,
        "host_rating_tags": agg_tags,
    }


# =========================================================================
# 9. İSTEĞE BAĞLI SM-2 KELİME AKTARIMI (POST /api/v1/events/{event_id}/import-vocabulary)
# =========================================================================
@router.post("/{event_id}/import-vocabulary", status_code=status.HTTP_200_OK)
@router.post("/{event_id}/import-vocabulary/", status_code=status.HTTP_200_OK, include_in_schema=False)
def import_event_vocabulary(
    event_id: str,
    payload: EventImportVocabRequest,
    db: Any = Depends(get_db),
):
    """
    Oturumda işlenen seçili kelimeleri kullanıcının mevcut veya yeni oluşturulan
    SM-2 Akıllı Tekrar destesine (flashcards) aktarır.
    """
    event_row = _get_event_by_id(db, event_id)
    if not event_row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="EVENT_NOT_FOUND")

    normalized_words: List[Dict[str, str]] = []
    for item in (payload.words or []):
        if not isinstance(item, dict):
            continue
        term = str(item.get("term") or item.get("word") or "").strip()
        if not term:
            continue
        definition = str(item.get("definition") or item.get("meaning") or "").strip()
        example = str(item.get("example") or item.get("example_sentence") or "").strip()
        normalized_words.append({
            "term": term,
            "definition": definition,
            "example": example,
        })

    if not normalized_words:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Aktarılacak en az bir geçerli kelime seçilmelidir.",
        )

    now_iso = datetime.now(timezone.utc).isoformat()
    target_deck_id = str(payload.deck_id or "").strip()

    # deck_id gönderilmemişse "Kulüp: {event.title}" adıyla yeni deste aç
    if not target_deck_id:
        event_title = str(event_row.get("title") or "Dil Kulübü").strip()
        deck_title = f"Kulüp: {event_title}"
        new_deck_payload = {
            "id": str(uuid.uuid4()),
            "user_id": payload.user_id,
            "title": deck_title,
            "description": f"{event_row.get('target_lang', 'EN')} • {event_row.get('cefr_level', 'ALL')} kulüp kelimeleri",
            "created_at": now_iso,
        }
        try:
            created_deck = _safe_insert_row(db, "decks", new_deck_payload)
            target_deck_id = str(created_deck.get("id") or new_deck_payload["id"])
        except Exception as exc:
            logger.error(f"[Events Import Vocab] Deck creation error: {exc}")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Yeni kulüp destesi oluşturulamadı: {exc}",
            )

    imported_count = 0
    for w in normalized_words:
        card_payload: Dict[str, Any] = {
            "id": str(uuid.uuid4()),
            "deck_id": target_deck_id,
            "word": w["term"],
            "phonetic": "",
            "meanings": [w["definition"]] if w["definition"] else [],
            "grammar_notes": "",
            "example_sentences": [w["example"]] if w["example"] else [],
            "collocations": [],
            "repetition_number": 0,
            "repetitions": 0,
            "ease_factor": 2.5,
            "interval_days": 0,
            "next_review_date": now_iso,
            "created_at": now_iso,
        }
        try:
            _safe_insert_row(db, "flashcards", card_payload)
            imported_count += 1
        except Exception as exc:
            logger.warning(f"[Events Import Vocab] Flashcard insert warning for '{w['term']}': {exc}")

    return {
        "status": "imported",
        "deck_id": target_deck_id,
        "imported_count": imported_count,
    }


# =========================================================================
# 10. 2. FAZ BİLETLİ ETKİNLİK SPLIT PAYMENT (POST /api/v1/events/{event_id}/checkout)
# =========================================================================
@router.post("/{event_id}/checkout", status_code=status.HTTP_200_OK)
@router.post("/{event_id}/checkout/", status_code=status.HTTP_200_OK, include_in_schema=False)
def create_event_ticket_checkout(
    event_id: str,
    payload: EventCheckoutRequest,
    db: Any = Depends(get_db),
):
    """
    2. Faz Biletli Etkinlik Split Payment (%88 organizatör / %12 platform):
    - Etkinliğin price > 0 olduğunu doğrular ve calculate_split(amount, 0.12) uygular.
    - İyzico / Stripe anahtarı aktifse canlı ödeme oturumu URL'si, sandbox modundaysa
      test onay URL'si ve transaction_id döndürür.
    - Ödeme onaylandığında event_attendees kaydını payment_status = 'paid' olarak işaretler.
    """
    event_row = _get_event_by_id(db, event_id)
    if not event_row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="EVENT_NOT_FOUND")

    price = float(event_row.get("price") or 0.0)
    if price <= 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="EVENT_IS_FREE",
        )

    currency = str(event_row.get("currency") or "TRY").upper()
    split = calculate_split(amount=price, commission_rate=0.12)
    transaction_id = f"evtx_{uuid.uuid4().hex[:12]}"

    iyzico_key = (os.getenv("IYZICO_API_KEY") or "").strip()
    stripe_key = (os.getenv("STRIPE_SECRET_KEY") or "").strip()

    is_sandbox = True
    provider = "sandbox"
    checkout_url = f"/checkout/sandbox?tx={transaction_id}&event_id={event_id}"

    if stripe_key and not stripe_key.startswith("sk_test_placeholder"):
        is_sandbox = False
        provider = "stripe"
        checkout_url = f"https://checkout.stripe.com/c/pay/{transaction_id}"
    elif iyzico_key and not iyzico_key.startswith("sandbox-placeholder"):
        is_sandbox = False
        provider = "iyzico"
        checkout_url = f"https://sandbox-api.iyzipay.com/payment/{transaction_id}"

    payment_status = "pending"
    # Sandbox onay akışı tamamlandığında event_attendees kaydını payment_status='paid' yap
    if is_sandbox and payload.confirm_sandbox:
        payment_status = "paid"
        stats_before = fetch_event_attendee_stats(db, event_id)
        max_participants = int(event_row.get("max_participants") or 12)
        existing_row: Optional[Dict[str, Any]] = None
        try:
            a_res = (
                db.table("event_attendees")
                .select("*")
                .eq("event_id", event_id)
                .eq("user_id", payload.user_id)
                .limit(1)
                .execute()
            )
            if a_res.data and len(a_res.data) > 0:
                existing_row = dict(a_res.data[0])
        except Exception:
            pass

        if existing_row and existing_row.get("id"):
            _safe_update_row(db, "event_attendees", str(existing_row["id"]), {"payment_status": "paid"})
        else:
            assigned_role = (
                "speaker" if stats_before["speaker_count"] < max_participants else "listener"
            )
            _safe_insert_row(
                db,
                "event_attendees",
                {
                    "id": str(uuid.uuid4()),
                    "event_id": event_id,
                    "user_id": payload.user_id,
                    "role": assigned_role,
                    "payment_status": "paid",
                    "created_at": datetime.now(timezone.utc).isoformat(),
                },
            )

        # 2 katılımcı vitrin eşiğini de kontrol et
        stats_after = fetch_event_attendee_stats(db, event_id)
        if (
            str(event_row.get("visibility_status") or "").lower() == "draft_invite_only"
            and stats_after["total_attendees"] >= 2
        ):
            try:
                _safe_update_row(db, "events", event_id, {"visibility_status": "public_listed"})
            except Exception:
                pass

    return {
        "status": "paid" if payment_status == "paid" else "checkout_created",
        "event_id": event_id,
        "user_id": payload.user_id,
        "transaction_id": transaction_id,
        "checkout_url": checkout_url,
        "provider": provider,
        "is_sandbox": is_sandbox,
        "payment_status": payment_status,
        "amount": split["amount"],
        "currency": currency,
        "platform_fee": split["platform_fee"],
        "host_payout": split["teacher_payout"],
        "commission_rate": split["commission_rate"],
    }


# =========================================================================
# 11. AKILLI TAHTA ÇOKLU DOSYA YÜKLEME & SUNUMU (PDF, PPT/PPTX, DOC/DOCX, XLS/XLSX)
# =========================================================================
@router.post("/{event_id}/board-file", status_code=status.HTTP_200_OK)
@router.post("/{event_id}/board-file/", status_code=status.HTTP_200_OK, include_in_schema=False)
@router.post("/{event_id}/board-pdf", status_code=status.HTTP_200_OK)
@router.post("/{event_id}/board-pdf/", status_code=status.HTTP_200_OK, include_in_schema=False)
async def upload_event_board_file(
    event_id: str,
    file: UploadFile = File(...),
):
    """
    Organizatörün canlı kulüp akıllı tahtasına yüklediği PDF, PowerPoint, Word veya Excel dosyasını
    kaydeder ve tüm katılımcılar için metadata + inline erişim URL'si döner.
    """
    content = await file.read()
    if not content:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Boş dosya yüklenemez.")

    raw_name = str(file.filename or f"{_safe_event_pdf_key(event_id)}.pdf").strip()
    _, raw_ext = os.path.splitext(raw_name.lower())

    if raw_ext not in _ALLOWED_EVENT_BOARD_FILE_MIME:
        # İçerik sihirli baytı PDF ise yine de kabul et
        if content[:5] == b"%PDF-" or (file.content_type or "").lower() == "application/pdf":
            raw_ext = ".pdf"
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Desteklenen formatlar: PDF, DOC, DOCX, XLS, XLSX, PPT, PPTX, PNG, JPG, JPEG, WEBP.",
            )

    mime_type, file_type = _ALLOWED_EVENT_BOARD_FILE_MIME[raw_ext]

    os.makedirs(_EVENT_PDF_DIR, exist_ok=True)
    safe_key = _safe_event_pdf_key(event_id)
    # Aynı etkinlik için farklı uzantılı eski dosyaları temizle
    for old_ext in _ALLOWED_EVENT_BOARD_FILE_MIME.keys():
        if old_ext != raw_ext:
            old_path = os.path.join(_EVENT_PDF_DIR, f"{safe_key}{old_ext}")
            if os.path.isfile(old_path):
                try:
                    os.remove(old_path)
                except OSError:
                    pass

    target_path = _event_pdf_path(event_id, raw_ext)
    with open(target_path, "wb") as f:
        f.write(content)

    version = int(time.time() * 1000)
    served_url = f"/api/v1/events/{event_id}/board-file?v={version}"
    _EVENT_BOARD_META[safe_key] = {
        "event_id": event_id,
        "has_file": True,
        "filename": raw_name,
        "file_ext": raw_ext,
        "file_type": file_type,
        "mime_type": mime_type,
        "file_path": target_path,
        "page_num": 1,
        "active_sheet": "",
        "version": version,
        "size_bytes": len(content),
        "file_url": served_url,
        "pdf_url": served_url,
    }

    return {
        "status": "uploaded",
        "event_id": event_id,
        "filename": raw_name,
        "file_ext": raw_ext,
        "file_type": file_type,
        "mime_type": mime_type,
        "page_num": 1,
        "version": version,
        "file_url": served_url,
        "pdf_url": served_url,
    }


@router.get("/{event_id}/board-state", status_code=status.HTTP_200_OK)
@router.get("/{event_id}/board-state/", status_code=status.HTTP_200_OK, include_in_schema=False)
def get_event_board_state(event_id: str):
    """Katılımcıların odaya geç girdiğinde aktif tahta dosyasını ve türünü öğrenmesi için hafif durum ucu."""
    safe_key = _safe_event_pdf_key(event_id)
    target_path = _find_existing_event_board_file(event_id)
    if not target_path or not os.path.isfile(target_path):
        return {
            "has_file": False,
            "file_url": None,
            "filename": None,
            "file_ext": None,
            "file_type": None,
            "page_num": 1,
            "active_sheet": "",
            "version": 0,
        }

    meta = _EVENT_BOARD_META.get(safe_key) or {}
    _, ext = os.path.splitext(target_path.lower())
    default_mime, default_type = _ALLOWED_EVENT_BOARD_FILE_MIME.get(ext, ("application/pdf", "pdf"))
    version = int(meta.get("version") or int(os.path.getmtime(target_path) * 1000))
    served_url = meta.get("file_url") or f"/api/v1/events/{event_id}/board-file?v={version}"
    return {
        "has_file": True,
        "file_url": served_url,
        "pdf_url": served_url,
        "filename": meta.get("filename") or f"document{ext}",
        "file_ext": meta.get("file_ext") or ext,
        "file_type": meta.get("file_type") or default_type,
        "mime_type": meta.get("mime_type") or default_mime,
        "page_num": int(meta.get("page_num") or 1),
        "active_sheet": str(meta.get("active_sheet") or ""),
        "version": version,
    }


@router.get("/{event_id}/board-file", status_code=status.HTTP_200_OK)
@router.get("/{event_id}/board-file/", status_code=status.HTTP_200_OK, include_in_schema=False)
@router.get("/{event_id}/board-pdf", status_code=status.HTTP_200_OK)
@router.get("/{event_id}/board-pdf/", status_code=status.HTTP_200_OK, include_in_schema=False)
def get_event_board_file(event_id: str):
    """Kayıtlı etkinlik akıllı tahta dosyasını doğru Content-Type ve Content-Disposition: inline ile sunar."""
    safe_key = _safe_event_pdf_key(event_id)
    target_path = _find_existing_event_board_file(event_id)
    if not target_path or not os.path.isfile(target_path):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="BOARD_FILE_NOT_FOUND")

    meta = _EVENT_BOARD_META.get(safe_key) or {}
    _, ext = os.path.splitext(target_path.lower())
    default_mime, default_type = _ALLOWED_EVENT_BOARD_FILE_MIME.get(ext, ("application/octet-stream", "pdf"))
    media_type = str(meta.get("mime_type") or default_mime)
    file_type = str(meta.get("file_type") or default_type)

    return FileResponse(
        path=target_path,
        media_type=media_type,
        headers={
            "Content-Disposition": "inline",
            "Cache-Control": "public, max-age=3600",
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Expose-Headers": "X-Board-File-Type, X-Board-File-Ext",
            "X-Board-File-Type": file_type,
            "X-Board-File-Ext": ext,
        },
    )


# =========================================================================
# 12. KULÜBÜ İPTAL ETME / KOTADAN DÜŞÜRME (POST /cancel & DELETE /{event_id})
# =========================================================================
def _cancel_host_event_impl(
    event_id: str,
    acting_user_id: Optional[str],
    db: Any,
) -> Dict[str, Any]:
    event_row = _get_event_by_id(db, event_id)
    if not event_row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="EVENT_NOT_FOUND",
        )

    event_host_id = str(event_row.get("host_id") or "").strip()
    clean_actor = str(acting_user_id or "").strip()
    if clean_actor and event_host_id and clean_actor.lower() != event_host_id.lower():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="ONLY_HOST_CAN_CANCEL",
        )

    now_utc = datetime.now(timezone.utc)
    try:
        _safe_update_row(
            db,
            "events",
            event_id,
            {
                "visibility_status": "cancelled",
                "is_recurring": False,
                "cancelled_at": now_utc.isoformat(),
            },
        )
    except Exception as exc:
        logger.error(f"[Events Cancel] Update failed for {event_id}: {exc}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Etkinlik iptal edilemedi: {exc}",
        )

    # Son 30 günde 2+ iptal yapan organizatöre 24 saat bekleme süresi (event_cooldown_until) uygula
    cooldown_triggered = False
    cooldown_until_iso: Optional[str] = None
    if event_host_id:
        window_start = now_utc - timedelta(days=_COOLDOWN_WINDOW_DAYS)
        host_key = event_host_id.lower()
        mem_list = [ts for ts in _HOST_CANCEL_HISTORY.get(host_key, []) if ts >= window_start]
        mem_list.append(now_utc)
        _HOST_CANCEL_HISTORY[host_key] = mem_list

        db_recent_cancels = 0
        try:
            c_res = (
                db.table("events")
                .select("id, visibility_status, cancelled_at, created_at")
                .eq("host_id", event_host_id)
                .eq("visibility_status", "cancelled")
                .execute()
            )
            for row in (c_res.data or []):
                ts = parse_iso_utc(row.get("cancelled_at") or row.get("created_at"))
                if ts and ts >= window_start:
                    db_recent_cancels += 1
        except Exception:
            try:
                c_res = (
                    db.table("events")
                    .select("id, visibility_status, created_at")
                    .eq("host_id", event_host_id)
                    .eq("visibility_status", "cancelled")
                    .execute()
                )
                for row in (c_res.data or []):
                    ts = parse_iso_utc(row.get("created_at"))
                    if ts and ts >= window_start:
                        db_recent_cancels += 1
            except Exception as c_err:
                logger.debug(f"[Events Cancel] Recent cancel count warning: {c_err}")

        if max(db_recent_cancels, len(mem_list)) >= _COOLDOWN_CANCEL_THRESHOLD:
            cooldown_dt = now_utc + timedelta(hours=_COOLDOWN_DURATION_HOURS)
            cooldown_until_iso = cooldown_dt.isoformat()
            cooldown_triggered = True
            _HOST_COOLDOWN_FALLBACK[host_key] = cooldown_dt
            try:
                write_db = get_write_db() or db
                _safe_update_row(
                    write_db,
                    "users",
                    event_host_id,
                    {"event_cooldown_until": cooldown_until_iso},
                )
            except Exception as cd_err:
                logger.warning(f"[Events Cancel] Could not persist event_cooldown_until for {event_host_id}: {cd_err}")

    refund_result = None
    try:
        from app.api.v1.endpoints.wallet import refund_target_escrow
        refund_result = refund_target_escrow(
            target_type="event",
            target_id=event_id,
            reason="cancelled",
            db=db,
        )
    except Exception as exc:
        logger.warning(f"[Events Cancel] Wallet refund notice for {event_id}: {exc}")

    return {
        "status": "cancelled",
        "event_id": event_id,
        "visibility_status": "cancelled",
        "is_recurring": False,
        "cooldown_triggered": cooldown_triggered,
        "cooldown_until": cooldown_until_iso,
        "refund": refund_result,
    }


@router.post("/{event_id}/cancel", status_code=status.HTTP_200_OK)
def cancel_event(
    event_id: str,
    payload: Optional[Dict[str, Any]] = Body(default=None),
    user_id: Optional[str] = Query(default=None),
    db: Any = Depends(get_db),
):
    """
    Organizatörün kendi açtığı kulübü iptal ederek visibility_status = 'expired'
    yapmasını ve aktif 3 kulüp kotasını boşaltmasını sağlar.
    """
    body_actor = None
    if isinstance(payload, dict):
        body_actor = payload.get("user_id") or payload.get("host_id")
    actor = body_actor or user_id
    res = _cancel_host_event_impl(event_id=event_id, acting_user_id=actor, db=db)
    invalidate_events_cache()
    return res


@router.delete("/{event_id}", status_code=status.HTTP_200_OK)
def delete_or_cancel_event(
    event_id: str,
    user_id: Optional[str] = Query(default=None),
    db: Any = Depends(get_db),
):
    """DELETE /api/v1/events/{event_id} ile kulübü iptal eder (visibility_status = 'expired')."""
    res = _cancel_host_event_impl(event_id=event_id, acting_user_id=user_id, db=db)
    invalidate_events_cache()
    return res
