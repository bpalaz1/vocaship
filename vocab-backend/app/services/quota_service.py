import os
import math
import logging
from datetime import date, datetime, timezone
from typing import Dict, Any, Optional, Literal
import jwt
from fastapi import Request, HTTPException, status
from fastapi.responses import JSONResponse

from app.core.database import get_db
from app.core.local_db import LocalDatabaseClient
from app.services.telemetry_service import record_telemetry

logger = logging.getLogger("vocaship.quota")

def _resolve_quota_jwt_secret() -> str:
    raw = (os.getenv("JWT_SECRET_KEY") or "").strip()
    if raw:
        return raw
    if (os.getenv("ENV") or "").strip().lower() == "production":
        raise RuntimeError("JWT_SECRET_KEY environment variable is required in production")
    return "dev-only-jwt-secret-change-in-production"


JWT_SECRET_KEY = _resolve_quota_jwt_secret()
JWT_ALGORITHM = "HS256"

MAX_DAILY_AI_STORIES = 1
MAX_DAILY_CUSTOM_TEXTS = 1
MAX_DAILY_SPEAKING_SESSIONS = 1
MAX_FLASHCARD_POOL = 50
MAX_MONTHLY_FREE_CLUBS = 1
MAX_PRO_ACTIVE_HOSTED_CLUBS = 3

PLAN_LIMITS: Dict[str, Dict[str, Any]] = {
    "guest": {
        "max_daily_ai_stories": 0,
        "max_daily_texts": 0,
        "max_daily_speaking": 0,
        "max_flashcards": 0,
        "max_monthly_clubs": 0,
        "max_active_hosted_clubs": 0,
        "allow_classroom": False,
        "allow_clubs": False,
    },
    "free": {
        "max_daily_ai_stories": MAX_DAILY_AI_STORIES,
        "max_daily_texts": MAX_DAILY_CUSTOM_TEXTS,
        "max_daily_speaking": MAX_DAILY_SPEAKING_SESSIONS,
        "max_flashcards": MAX_FLASHCARD_POOL,
        "max_monthly_clubs": MAX_MONTHLY_FREE_CLUBS,
        "max_active_hosted_clubs": 0,
        "allow_classroom": False,
        "allow_clubs": True,
    },
    "pro": {
        "max_daily_ai_stories": 999999,
        "max_daily_texts": 999999,
        "max_daily_speaking": 999999,
        "max_flashcards": 999999,
        "max_monthly_clubs": 999999,
        "max_active_hosted_clubs": MAX_PRO_ACTIVE_HOSTED_CLUBS,
        "allow_classroom": True,
        "allow_clubs": True,
    },
}

_local_quota_db = LocalDatabaseClient()
# DB şemasında monthly_clubs_joined / last_club_quota_reset sütunları eksikse güvenli bellek yedek deposu
_MONTHLY_CLUB_QUOTA_FALLBACK: Dict[str, Dict[str, Any]] = {}
_MONTHLY_CLUB_EVENT_CONSUMED: Dict[str, set] = {}


class QuotaExceededException(HTTPException):
    def __init__(
        self,
        quota_type: Literal["text", "ai_story", "speaking", "flashcards", "club_join"],
        tier: str = "free",
        limit: int = 1,
    ):
        payload = {
            "detail": "QUOTA_EXCEEDED",
            "error": "QUOTA_EXCEEDED",
            "quota_type": quota_type,
            "plan_tier": tier,
            "limit": limit,
            "message": f"{tier.upper()} planınızdaki günlük kullanım sınırına ulaştınız ({limit}). PRO üyeliğe geçerek sınırsız erişebilirsiniz.",
        }
        super().__init__(status_code=status.HTTP_403_FORBIDDEN, detail=payload)
        self.payload = payload


class MonthlyClubQuotaExceededException(HTTPException):
    def __init__(self, used: int = 1, limit: int = MAX_MONTHLY_FREE_CLUBS):
        payload = {
            "error": "MONTHLY_CLUB_QUOTA_EXCEEDED",
            "detail": "MONTHLY_CLUB_QUOTA_EXCEEDED",
            "quota_type": "club_join",
            "plan_tier": "free",
            "monthly_clubs_joined": used,
            "monthly_clubs_limit": limit,
            "message": f"Bu ayki ücretsiz kulüp hakkınızı ({used}/{limit}) kullandınız. Sınırsız kulüp katılımı için PRO'ya geçin.",
        }
        super().__init__(status_code=status.HTTP_403_FORBIDDEN, detail=payload)
        self.payload = payload


class ProRequiredException(HTTPException):
    def __init__(self):
        payload = {
            "detail": "PRO_REQUIRED",
            "message": "Sınıf açmak ve ödev atamak için PRO Eğitmen hesabı gereklidir.",
        }
        super().__init__(status_code=status.HTTP_403_FORBIDDEN, detail=payload)
        self.payload = payload


def _extract_token_payload(request: Request) -> Optional[Dict[str, Any]]:
    auth_header = (request.headers.get("Authorization") or "").strip()
    if not auth_header.lower().startswith("bearer "):
        logger.warning(
            "[Quota Auth] Missing Bearer header on %s %s",
            request.method,
            request.url.path,
        )
        return None
    token = auth_header.split(" ", 1)[1].strip().strip('"').strip("'")
    if not token or token.lower() in ("null", "undefined"):
        logger.warning(
            "[Quota Auth] Empty/invalid Bearer token on %s %s",
            request.method,
            request.url.path,
        )
        return None
    try:
        claims = jwt.decode(token, JWT_SECRET_KEY, algorithms=[JWT_ALGORITHM])
        jti = claims.get("jti")
        uid = claims.get("sub")
        if jti and uid:
            from app.api.v1.endpoints.auth import is_session_active, SessionRevokedException
            if not is_session_active(str(uid), str(jti)):
                raise SessionRevokedException()
        return claims
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning(
            "[Quota Auth] JWT decode failed on %s %s: %s",
            request.method,
            request.url.path,
            exc,
        )
        return None


def get_user_record_from_request(request: Request) -> Optional[Dict[str, Any]]:
    token_data = _extract_token_payload(request)
    if not token_data:
        return None
    user_id = token_data.get("sub") or None
    username = token_data.get("username") or None

    if not user_id and not username:
        return None

    db = get_db()

    # 1. Primary DB lookup
    try:
        if user_id:
            res = db.table("users").select("*").eq("id", user_id).limit(1).execute()
            if res.data:
                return res.data[0]
        if username:
            res = db.table("users").select("*").eq("username", username.lower()).limit(1).execute()
            if res.data:
                return res.data[0]
    except Exception as exc:
        logger.debug(f"[Quota] Primary DB kullanıcı sorgusu uyarısı: {exc}")

    # 2. Local SQLite lookup
    try:
        if user_id:
            l_res = _local_quota_db.table("users").select("*").eq("id", user_id).limit(1).execute()
            if l_res.data:
                return l_res.data[0]
        if username:
            l_res = (
                _local_quota_db.table("users")
                .select("*")
                .eq("username", username.lower())
                .limit(1)
                .execute()
            )
            if l_res.data:
                return l_res.data[0]
    except Exception as exc:
        logger.debug(f"[Quota] Local DB kullanıcı sorgusu uyarısı: {exc}")

    logger.warning(
        "[Quota Auth] Valid JWT but user record not found (sub=%s, username=%s) on %s %s",
        user_id,
        username,
        request.method,
        request.url.path,
    )
    return None


def _update_user_fields(user_id: str, updates: Dict[str, Any]) -> None:
    db = get_db()
    try:
        db.table("users").update(updates).eq("id", user_id).execute()
    except Exception as exc:
        logger.debug(f"[Quota] Primary DB update uyarısı: {exc}")

    try:
        _local_quota_db.table("users").update(updates).eq("id", user_id).execute()
    except Exception as exc:
        logger.debug(f"[Quota] Local DB update uyarısı: {exc}")


def _parse_utc_datetime(raw_value: Optional[str]) -> Optional[datetime]:
    if not raw_value:
        return None
    try:
        cleaned = str(raw_value).strip()
        if cleaned.endswith("Z"):
            cleaned = cleaned[:-1] + "+00:00"
        dt = datetime.fromisoformat(cleaned)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return None


def compute_trial_days_left(
    subscription_status: Optional[str],
    trial_ends_at: Optional[str],
) -> Optional[int]:
    status_norm = str(subscription_status or "").lower().strip()
    if status_norm != "trial":
        return 0 if status_norm == "expired" else None
    ends_dt = _parse_utc_datetime(trial_ends_at)
    if not ends_dt:
        return None
    remaining_seconds = (ends_dt - datetime.now(timezone.utc)).total_seconds()
    if remaining_seconds <= 0:
        return 0
    return max(1, math.ceil(remaining_seconds / 86400))


def _is_truthy_pro(val: Any) -> bool:
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, float)):
        return int(val) == 1
    if isinstance(val, str):
        return val.strip().lower() in ("true", "1", "yes")
    return False


def evaluate_user_trial_and_plan(user_row: Dict[str, Any]) -> Dict[str, Any]:
    """
    Kullanıcının veritabanı kaydındaki is_pro ve pro_expires_at alanlarını doğrular:
    - Yalnızca role == 'admin' veya DB'de is_pro == True (ve pro_expires_at varsa süresi dolmamış)
      kullanıcılar 'pro' sayılır.
    - Yeni kayıtlar veya is_pro != True olan kayıtlar asla otomatik PRO/deneme yapılmaz; 'free' döner.
    - pro_expires_at (veya eski trial_ends_at) süresi dolmuşsa otomatik 'free' / 'expired' seviyesine çekilir.
    """
    if not user_row:
        return user_row

    role_norm = str(user_row.get("role") or "").lower().strip()
    if role_norm == "admin":
        return {
            **user_row,
            "is_pro": True,
            "plan_tier": "pro",
            "subscription_status": str(user_row.get("subscription_status") or "active"),
            "trial_days_left": None,
        }

    sub_status = str(user_row.get("subscription_status") or "free").lower().strip()
    db_is_pro = _is_truthy_pro(user_row.get("is_pro"))
    now_utc = datetime.now(timezone.utc)

    # DB'de is_pro True değilse kesinlikle free
    if not db_is_pro or sub_status in ("expired", "canceled", "cancelled"):
        return {
            **user_row,
            "is_pro": False,
            "plan_tier": "free",
            "subscription_status": "expired" if sub_status == "expired" else "free",
            "trial_days_left": None,
        }

    # pro_expires_at varsa süresi dolmuş mu kontrol et
    pro_expires_dt = _parse_utc_datetime(user_row.get("pro_expires_at"))
    if pro_expires_dt and pro_expires_dt <= now_utc:
        downgrade_updates = {
            "is_pro": False,
            "plan_tier": "free",
            "subscription_status": "expired",
        }
        user_id = str(user_row.get("id") or "").strip()
        if user_id:
            _update_user_fields(user_id, downgrade_updates)
        return {
            **user_row,
            **downgrade_updates,
            "trial_days_left": 0,
        }

    # Eski trial kayıtları için trial_ends_at dolduysa düşür
    if sub_status == "trial":
        ends_dt = _parse_utc_datetime(user_row.get("trial_ends_at"))
        if ends_dt and ends_dt <= now_utc:
            downgrade_updates = {
                "is_pro": False,
                "plan_tier": "free",
                "subscription_status": "expired",
            }
            user_id = str(user_row.get("id") or "").strip()
            if user_id:
                _update_user_fields(user_id, downgrade_updates)
            return {
                **user_row,
                **downgrade_updates,
                "trial_days_left": 0,
            }

    return {
        **user_row,
        "is_pro": True,
        "plan_tier": "pro",
        "subscription_status": sub_status if sub_status in ("active", "trial") else "active",
        "trial_days_left": None,
    }


def _current_year_month(today_date: Optional[date] = None) -> str:
    d = today_date or date.today()
    return f"{d.year:04d}-{d.month:02d}"


def _extract_year_month(raw_value: Any) -> str:
    if not raw_value:
        return ""
    s = str(raw_value).strip()
    if len(s) >= 7 and s[4] == "-":
        return s[:7]
    dt = _parse_utc_datetime(s)
    if dt:
        return f"{dt.year:04d}-{dt.month:02d}"
    return ""


def reset_monthly_club_quota_if_needed(user_row: Dict[str, Any]) -> Dict[str, Any]:
    """
    Aylık kulüp katılım sayacını kontrol eder:
    - last_club_quota_reset ay/yıl değeri bugünün ay/yılından eskiyse monthly_clubs_joined = 0 yapar.
    - DB sütunu eksikse bellek yedek haritası ile tutarlı kalır.
    """
    if not user_row:
        return user_row

    today_obj = date.today()
    today_iso = today_obj.isoformat()
    curr_ym = _current_year_month(today_obj)
    user_id = str(user_row.get("id") or "").strip()

    fallback_entry = _MONTHLY_CLUB_QUOTA_FALLBACK.get(user_id.lower()) if user_id else None
    raw_last = user_row.get("last_club_quota_reset") or (fallback_entry or {}).get("last_club_quota_reset")
    last_ym = _extract_year_month(raw_last)

    db_used = user_row.get("monthly_clubs_joined")
    fb_used = (fallback_entry or {}).get("monthly_clubs_joined")
    resolved_used = max(
        int(db_used or 0) if db_used is not None else 0,
        int(fb_used or 0) if fb_used is not None else 0,
    )

    if not last_ym or last_ym < curr_ym:
        updates = {
            "monthly_clubs_joined": 0,
            "last_club_quota_reset": today_iso,
        }
        if user_id:
            _MONTHLY_CLUB_QUOTA_FALLBACK[user_id.lower()] = {
                "monthly_clubs_joined": 0,
                "last_club_quota_reset": today_iso,
            }
            _MONTHLY_CLUB_EVENT_CONSUMED.pop(user_id.lower(), None)
            _update_user_fields(user_id, updates)
        return {**user_row, **updates}

    if user_id:
        _MONTHLY_CLUB_QUOTA_FALLBACK[user_id.lower()] = {
            "monthly_clubs_joined": resolved_used,
            "last_club_quota_reset": str(raw_last or today_iso),
        }
    return {
        **user_row,
        "monthly_clubs_joined": resolved_used,
        "last_club_quota_reset": str(raw_last or today_iso),
    }


def resolve_user_tier(user_row: Optional[Dict[str, Any]]) -> Literal["guest", "free", "pro"]:
    """Merkezi 3 katmanlı üyelik çözümleyicisi: guest | free | pro."""
    if not user_row or not str(user_row.get("id") or "").strip():
        return "guest"
    evaluated = evaluate_user_trial_and_plan(user_row)
    if str(evaluated.get("role") or "").lower().strip() == "admin":
        return "pro"
    if _is_truthy_pro(evaluated.get("is_pro")):
        return "pro"
    return "free"


def get_user_quota_summary(user_row: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Kullanıcının güncel 3 katmanlı (guest/free/pro) kota ve sayaç özetini döndürür."""
    if not user_row or not str(user_row.get("id") or "").strip():
        return {
            "tier": "guest",
            "daily_ai_stories_used": 0,
            "daily_custom_texts_used": 0,
            "daily_speaking_sessions_used": 0,
            "monthly_clubs_joined": 0,
            "monthly_clubs_limit": 0,
        }
    row = evaluate_user_trial_and_plan(user_row)
    row = reset_daily_quota_if_needed(row)
    row = reset_monthly_club_quota_if_needed(row)
    tier = resolve_user_tier(row)
    return {
        "tier": tier,
        "daily_ai_stories_used": int(row.get("daily_ai_stories_used") or 0),
        "daily_custom_texts_used": int(row.get("daily_custom_texts_used") or 0),
        "daily_speaking_sessions_used": int(row.get("daily_speaking_sessions_used") or 0),
        "monthly_clubs_joined": int(row.get("monthly_clubs_joined") or 0),
        "monthly_clubs_limit": None if tier == "pro" else MAX_MONTHLY_FREE_CLUBS,
    }


def _lookup_user_row_by_id(db: Any, user_id: str) -> Optional[Dict[str, Any]]:
    clean_uid = str(user_id or "").strip()
    if not clean_uid:
        return None
    try:
        res = db.table("users").select("*").eq("id", clean_uid).limit(1).execute()
        if res.data:
            return res.data[0]
    except Exception:
        pass
    try:
        l_res = _local_quota_db.table("users").select("*").eq("id", clean_uid).limit(1).execute()
        if l_res.data:
            return l_res.data[0]
    except Exception:
        pass
    return None


def check_and_consume_monthly_club_quota(
    db: Any,
    user_id: str,
    event_id: str,
    increment: bool = True,
) -> Dict[str, Any]:
    """
    Ücretsiz kullanıcılar için aylık 1 ücretsiz kulüp katılım kotasını kontrol eder ve tüketir.
    - PRO / admin kullanıcılar sınırsızdır.
    - Aynı (user_id, event_id) çifti için mükerrer düşüm yapmaz (idempotent).
    - Ücretsiz kullanıcı monthly_clubs_joined >= 1 ise HTTP 403 MONTHLY_CLUB_QUOTA_EXCEEDED fırlatır.
    """
    clean_uid = str(user_id or "").strip()
    clean_eid = str(event_id or "").strip()
    if not clean_uid:
        raise MonthlyClubQuotaExceededException(used=0, limit=0)

    user_row = _lookup_user_row_by_id(db, clean_uid) or {"id": clean_uid, "is_pro": False, "plan_tier": "free"}
    user_row = evaluate_user_trial_and_plan(user_row)
    user_row = reset_monthly_club_quota_if_needed(user_row)
    tier = resolve_user_tier(user_row)

    if tier == "pro":
        return {
            "tier": "pro",
            "monthly_clubs_joined": int(user_row.get("monthly_clubs_joined") or 0),
            "monthly_clubs_limit": None,
            "remaining": None,
        }

    uid_key = clean_uid.lower()
    consumed_events = _MONTHLY_CLUB_EVENT_CONSUMED.setdefault(uid_key, set())
    used = int(user_row.get("monthly_clubs_joined") or 0)

    # Aynı kulüp için daha önce bu ay kota düşüldüyse tekrar düşme
    if clean_eid and clean_eid in consumed_events:
        return {
            "tier": "free",
            "monthly_clubs_joined": used,
            "monthly_clubs_limit": MAX_MONTHLY_FREE_CLUBS,
            "remaining": max(0, MAX_MONTHLY_FREE_CLUBS - used),
        }

    if used >= MAX_MONTHLY_FREE_CLUBS:
        record_telemetry(
            event_type="MONTHLY_CLUB_QUOTA_EXCEEDED",
            severity="warning",
            message=f"Ücretsiz kullanıcı aylık kulüp kotasını aştı ({used}/{MAX_MONTHLY_FREE_CLUBS})",
            user_id=clean_uid,
            path=f"/api/v1/events/{clean_eid}/join",
        )
        raise MonthlyClubQuotaExceededException(used=used, limit=MAX_MONTHLY_FREE_CLUBS)

    if increment:
        next_used = used + 1
        today_iso = date.today().isoformat()
        _MONTHLY_CLUB_QUOTA_FALLBACK[uid_key] = {
            "monthly_clubs_joined": next_used,
            "last_club_quota_reset": today_iso,
        }
        if clean_eid:
            consumed_events.add(clean_eid)
        _update_user_fields(
            clean_uid,
            {
                "monthly_clubs_joined": next_used,
                "last_club_quota_reset": today_iso,
            },
        )
        used = next_used

    return {
        "tier": "free",
        "monthly_clubs_joined": used,
        "monthly_clubs_limit": MAX_MONTHLY_FREE_CLUBS,
        "remaining": max(0, MAX_MONTHLY_FREE_CLUBS - used),
    }


def reset_daily_quota_if_needed(user_row: Dict[str, Any]) -> Dict[str, Any]:
    """
    Eğer last_quota_reset_date < CURRENT_DATE ise daily_custom_texts_used = 0,
    daily_speaking_sessions_used = 0 yapar ve tarihi bugüne günceller.
    """
    today_str = date.today().isoformat()
    last_reset = str(user_row.get("last_quota_reset_date") or "")

    if not last_reset or last_reset < today_str:
        updates = {
            "daily_custom_texts_used": 0,
            "daily_ai_stories_used": 0,
            "daily_speaking_sessions_used": 0,
            "last_quota_reset_date": today_str,
        }
        user_id = str(user_row.get("id") or "")
        if user_id:
            _update_user_fields(user_id, updates)
        user_row = {**user_row, **updates}

    return user_row


def get_user_plan_tier(request: Request, user_row: Optional[Dict[str, Any]] = None) -> str:
    """
    Üyelik katmanını yalnızca doğrulanmış JWT + veritabanı kaydından belirler.
    İstemci kaynaklı X-Plan-Tier / X-Is-Pro başlıklarına kesinlikle güvenmez.
    is_pro yalnızca veritabanında True ise (ve pro_expires_at varsa süresi dolmamışsa) 'pro' döner.
    """
    if user_row is None:
        user_row = get_user_record_from_request(request)

    if user_row:
        evaluated = evaluate_user_trial_and_plan(user_row)
        if str(evaluated.get("role") or "").lower().strip() == "admin":
            return "pro"
        if _is_truthy_pro(evaluated.get("is_pro")):
            return "pro"
        return "free"

    token_data = _extract_token_payload(request)
    if token_data:
        if str(token_data.get("role") or "").lower().strip() == "admin":
            return "pro"
        if _is_truthy_pro(token_data.get("is_pro")):
            return "pro"
        return "free"

    return "guest"


def is_user_pro_or_admin(request: Request, user_row: Optional[Dict[str, Any]] = None) -> bool:
    return get_user_plan_tier(request, user_row) == "pro"


def check_and_consume_quota(
    request: Request,
    quota_type: Literal["text", "ai_story", "speaking", "flashcards", "club_join"],
    increment: bool = True,
) -> None:
    """
    Kullanıcının günlük/aylık kotasını 3 katmanlı plan_tier ('guest', 'free', 'pro') bazında kontrol eder:
    - guest: AI hikaye/metin kapalı, speaking önizleme, kulüp/sınıf kapalı
    - free: Günde 1 AI hikaye, günde 1 serbest metin, günde 1 Speaking seansı, maks. 50 kart, ayda 1 ücretsiz kulüp
    - pro: Günlük AI / speaking / kelime / kulüp katılım limitleri sınırsız
    """
    user_row = get_user_record_from_request(request)
    if not user_row:
        logger.warning(
            "[Quota Auth] AUTH_REQUIRED returned for quota_type=%s path=%s (user record not resolved)",
            quota_type,
            request.url.path,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={
                "error": "AUTH_REQUIRED",
                "quota_type": quota_type,
                "message": "Bu özelliği kullanmak için giriş yapmalısınız.",
            },
        )

    user_row = evaluate_user_trial_and_plan(user_row)
    user_row = reset_daily_quota_if_needed(user_row)
    user_row = reset_monthly_club_quota_if_needed(user_row)
    tier = get_user_plan_tier(request, user_row)

    if tier == "pro" or str(user_row.get("role")) == "admin":
        return

    limits = PLAN_LIMITS.get(tier, PLAN_LIMITS["free"])
    user_id = str(user_row.get("id") or "")

    if quota_type == "ai_story":
        used = int(user_row.get("daily_ai_stories_used") or 0)
        max_limit = limits["max_daily_ai_stories"]
        if used >= max_limit:
            record_telemetry(
                event_type="QUOTA_EXCEEDED",
                severity="warning",
                message=f"Kullanıcı günlük AI hikaye kotasını aştı ({used}/{max_limit}, tier={tier})",
                user_id=user_id,
                path=str(request.url.path),
                country_code=request.headers.get("x-vercel-ip-country"),
            )
            raise QuotaExceededException("ai_story", tier=tier, limit=max_limit)
        if increment and user_id:
            _update_user_fields(user_id, {"daily_ai_stories_used": used + 1})

    elif quota_type == "text":
        used = int(user_row.get("daily_custom_texts_used") or 0)
        max_limit = limits["max_daily_texts"]
        if used >= max_limit:
            record_telemetry(
                event_type="QUOTA_EXCEEDED",
                severity="warning",
                message=f"Kullanıcı günlük metin kotasını aştı ({used}/{max_limit}, tier={tier})",
                user_id=user_id,
                path=str(request.url.path),
                country_code=request.headers.get("x-vercel-ip-country"),
            )
            raise QuotaExceededException("text", tier=tier, limit=max_limit)
        if increment and user_id:
            _update_user_fields(user_id, {"daily_custom_texts_used": used + 1})

    elif quota_type == "club_join":
        used = int(user_row.get("monthly_clubs_joined") or 0)
        max_limit = limits["max_monthly_clubs"]
        if used >= max_limit:
            raise MonthlyClubQuotaExceededException(used=used, limit=max_limit)
        if increment and user_id:
            today_iso = date.today().isoformat()
            _MONTHLY_CLUB_QUOTA_FALLBACK[user_id.lower()] = {
                "monthly_clubs_joined": used + 1,
                "last_club_quota_reset": today_iso,
            }
            _update_user_fields(
                user_id,
                {"monthly_clubs_joined": used + 1, "last_club_quota_reset": today_iso},
            )

    elif quota_type == "speaking":
        used = int(user_row.get("daily_speaking_sessions_used") or 0)
        max_limit = limits["max_daily_speaking"]
        if used >= max_limit:
            record_telemetry(
                event_type="QUOTA_EXCEEDED",
                severity="warning",
                message=f"Kullanıcı günlük speaking kotasını aştı ({used}/{max_limit}, tier={tier})",
                user_id=user_id,
                path=str(request.url.path),
                country_code=request.headers.get("x-vercel-ip-country"),
            )
            raise QuotaExceededException("speaking", tier=tier, limit=max_limit)
        if increment and user_id:
            _update_user_fields(user_id, {"daily_speaking_sessions_used": used + 1})

    elif quota_type == "flashcards":
        try:
            db = get_db()
            cards_res = db.table("flashcards").select("id", count="exact").execute()
            total_cards = cards_res.count if cards_res.count is not None else len(cards_res.data or [])
            max_limit = limits["max_flashcards"]
            if total_cards >= max_limit:
                record_telemetry(
                    event_type="QUOTA_EXCEEDED",
                    severity="warning",
                    message=f"Kullanıcı flashcard havuz limitini aştı ({total_cards}/{max_limit}, tier={tier})",
                    user_id=user_id,
                    path=str(request.url.path),
                    country_code=request.headers.get("x-vercel-ip-country"),
                )
                raise QuotaExceededException("flashcards", tier=tier, limit=max_limit)
        except QuotaExceededException:
            raise
        except Exception:
            pass


def require_pro_for_classroom(request: Request) -> Optional[Dict[str, Any]]:
    """
    POST /api/v1/classroom/classes için PRO veya admin yetkisi doğrular.
    Basic veya Plus üyeler sınıf açamaz (ProRequiredException döner).
    Sınıf açıldığında kullanıcının is_educator ve is_pro değerini otomatik True yapar.
    """
    user_row = get_user_record_from_request(request)
    tier = get_user_plan_tier(request, user_row)

    if tier != "pro":
        raise ProRequiredException()

    if user_row and user_row.get("id"):
        _update_user_fields(str(user_row["id"]), {"is_educator": True, "is_pro": True, "plan_tier": "pro"})

    return user_row

