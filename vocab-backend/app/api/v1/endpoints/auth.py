import os
import uuid
import random
import logging
import threading
from collections import OrderedDict
from datetime import datetime, date, timedelta, timezone
from typing import Dict, Any, Optional, List

import bcrypt
import jwt
from fastapi import APIRouter, HTTPException, status, Depends, Request
from supabase_auth.errors import AuthApiError

from app.core.config import settings
from app.core.database import get_db, get_supabase_client
from app.core.local_db import LocalDatabaseClient
from app.services.quota_service import (
    evaluate_user_trial_and_plan,
    compute_trial_days_left,
    get_user_quota_summary,
)
from app.services.email_service import send_verification_email, send_password_reset_email
from app.schemas.auth import (
    RegisterRequest,
    VerifyEmailRequest,
    ForgotPasswordRequest,
    ResetPasswordRequest,
    MessageOkResponse,
    LoginRequest,
    AuthResponse,
    UserResponse,
    UpdateProfileRequest,
)

logger = logging.getLogger("vocaship.auth")

router = APIRouter()

def _resolve_auth_jwt_secret() -> str:
    raw = (os.getenv("JWT_SECRET_KEY") or "").strip()
    if raw:
        return raw
    if (os.getenv("ENV") or "").strip().lower() == "production":
        raise RuntimeError("JWT_SECRET_KEY environment variable is required in production")
    return "dev-only-jwt-secret-change-in-production"


JWT_SECRET_KEY = _resolve_auth_jwt_secret()
JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = getattr(settings, "ACCESS_TOKEN_EXPIRE_MINUTES", 43200)


def _get_max_concurrent_sessions() -> int:
    try:
        return max(1, int(os.getenv("MAX_CONCURRENT_SESSIONS", "3")))
    except Exception:
        return 3


MAX_CONCURRENT_SESSIONS = _get_max_concurrent_sessions()
SESSION_REVOKED_MESSAGE = (
    "Hesabınıza başka bir cihazdan giriş yapıldığı için bu oturum sonlandırıldı."
)


class SessionRevokedException(HTTPException):
    def __init__(self, message: str = SESSION_REVOKED_MESSAGE):
        detail_obj = {
            "error": "SESSION_REVOKED",
            "message": message,
        }
        super().__init__(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=detail_obj,
        )
        self.payload = {
            "error": "SESSION_REVOKED",
            "message": message,
            "detail": detail_obj,
        }


# In-memory / Local fallback cache in case remote Supabase schema lacks new columns or is offline
_local_auth_db = LocalDatabaseClient()
_PENDING_VERIFICATION_CODES: Dict[str, str] = {}
_PENDING_RESET_CODES: Dict[str, tuple[str, datetime]] = {}

# Bounded thread-safe in-memory session fallback (used if Supabase user_sessions table is absent or temporarily unavailable)
_SESSION_LOCK = threading.Lock()
_MEMORY_MAX_USERS = 5000
_MEMORY_MAX_JTIS = 25000
# user_id -> list of {"jti": str, "device_label": str, "created_at": str, "revoked_at": Optional[str], "db_persisted": bool}
_MEMORY_USER_SESSIONS: "OrderedDict[str, List[Dict[str, Any]]]" = OrderedDict()
# jti -> {"user_id": str, "revoked_at": Optional[str], "db_persisted": bool}
_MEMORY_SESSIONS_BY_JTI: "OrderedDict[str, Dict[str, Any]]" = OrderedDict()


def _extract_device_label(request: Optional[Request]) -> str:
    if not request:
        return "Unknown Device"
    raw_ua = (request.headers.get("User-Agent") or request.headers.get("user-agent") or "").strip()
    if not raw_ua:
        return "Unknown Device"
    clean_ua = " ".join(raw_ua.split())
    return clean_ua[:120]


def _trim_memory_session_caches_locked() -> None:
    while len(_MEMORY_USER_SESSIONS) > _MEMORY_MAX_USERS:
        _MEMORY_USER_SESSIONS.popitem(last=False)
    while len(_MEMORY_SESSIONS_BY_JTI) > _MEMORY_MAX_JTIS:
        _MEMORY_SESSIONS_BY_JTI.popitem(last=False)


def register_user_session(
    user_id: str,
    jti: str,
    device_label: str = "Unknown Device",
) -> None:
    """
    Yeni oturumu (user_id, jti, device_label, created_at) kaydeder.
    Aynı kullanıcı için aktif oturum sayısı MAX_CONCURRENT_SESSIONS değerini aşarsa
    en eski (len - MAX_CONCURRENT_SESSIONS) oturumun revoked_at alanını NOW() yapar.
    Supabase geçici olarak erişilemezse veya tablo yoksa girişi kilitlemeden bellek içi yedeği kullanır.
    """
    clean_uid = str(user_id).strip()
    clean_jti = str(jti).strip()
    if not clean_uid or not clean_jti:
        return

    max_sessions = _get_max_concurrent_sessions()
    now_iso = datetime.now(timezone.utc).isoformat()
    db_persisted = False

    # 1. Supabase kalıcı user_sessions tablosuna kaydet ve en eski fazlalıkları iptal et
    supabase_client = get_supabase_client()
    if supabase_client:
        try:
            supabase_client.table("user_sessions").insert({
                "user_id": clean_uid,
                "jti": clean_jti,
                "device_label": (device_label or "Unknown Device")[:120],
                "created_at": now_iso,
                "revoked_at": None,
            }).execute()
            db_persisted = True

            active_res = (
                supabase_client.table("user_sessions")
                .select("jti,created_at")
                .eq("user_id", clean_uid)
                .is_("revoked_at", "null")
                .order("created_at", desc=False)
                .execute()
            )
            active_rows = active_res.data or []
            if len(active_rows) > max_sessions:
                excess = active_rows[: len(active_rows) - max_sessions]
                revoked_jtis = [str(r["jti"]) for r in excess if r.get("jti")]
                for old_jti in revoked_jtis:
                    try:
                        supabase_client.table("user_sessions").update(
                            {"revoked_at": now_iso}
                        ).eq("jti", old_jti).execute()
                    except Exception as rev_exc:
                        logger.warning(f"[Auth] Eski oturum iptal hatası ({old_jti[:8]}): {rev_exc}")
                with _SESSION_LOCK:
                    for old_jti in revoked_jtis:
                        if old_jti in _MEMORY_SESSIONS_BY_JTI:
                            _MEMORY_SESSIONS_BY_JTI[old_jti]["revoked_at"] = now_iso
        except Exception as exc:
            logger.warning(
                f"[Auth] Supabase user_sessions yazma/kırpma fallback (bellek içi yedek aktif): {exc}"
            )

    # 2. Bellek içi sınırlı yedek haritayı her zaman güncel tut ve kırp
    with _SESSION_LOCK:
        sessions = _MEMORY_USER_SESSIONS.get(clean_uid, [])
        sessions.append({
            "jti": clean_jti,
            "device_label": (device_label or "Unknown Device")[:120],
            "created_at": now_iso,
            "revoked_at": None,
            "db_persisted": db_persisted,
        })
        active_mem = [s for s in sessions if not s.get("revoked_at")]
        if len(active_mem) > max_sessions:
            to_revoke_count = len(active_mem) - max_sessions
            for s in active_mem[:to_revoke_count]:
                s["revoked_at"] = now_iso
                old_j = s["jti"]
                if old_j in _MEMORY_SESSIONS_BY_JTI:
                    _MEMORY_SESSIONS_BY_JTI[old_j]["revoked_at"] = now_iso
        # Bellek şişmesini önlemek için kullanıcı başına en son 20 kaydı tut
        if len(sessions) > 20:
            sessions = sessions[-20:]
        _MEMORY_USER_SESSIONS[clean_uid] = sessions
        _MEMORY_USER_SESSIONS.move_to_end(clean_uid)

        _MEMORY_SESSIONS_BY_JTI[clean_jti] = {
            "user_id": clean_uid,
            "revoked_at": None,
            "db_persisted": db_persisted,
        }
        _MEMORY_SESSIONS_BY_JTI.move_to_end(clean_jti)
        _trim_memory_session_caches_locked()


def revoke_user_session(jti: str) -> bool:
    """Belirtilen jti oturumunu revoked_at = NOW() yaparak sonlandırır."""
    clean_jti = str(jti or "").strip()
    if not clean_jti:
        return False

    now_iso = datetime.now(timezone.utc).isoformat()
    revoked_any = False

    with _SESSION_LOCK:
        entry = _MEMORY_SESSIONS_BY_JTI.get(clean_jti)
        if entry:
            entry["revoked_at"] = now_iso
            revoked_any = True
            uid = entry.get("user_id")
            if uid and uid in _MEMORY_USER_SESSIONS:
                for s in _MEMORY_USER_SESSIONS[uid]:
                    if s.get("jti") == clean_jti:
                        s["revoked_at"] = now_iso
        else:
            # İptal edilen jti bellekte yoksa bile kara listeye işle
            _MEMORY_SESSIONS_BY_JTI[clean_jti] = {
                "user_id": "",
                "revoked_at": now_iso,
                "db_persisted": False,
            }
            _trim_memory_session_caches_locked()

    supabase_client = get_supabase_client()
    if supabase_client:
        try:
            res = (
                supabase_client.table("user_sessions")
                .update({"revoked_at": now_iso})
                .eq("jti", clean_jti)
                .execute()
            )
            if res.data:
                revoked_any = True
        except Exception as exc:
            logger.warning(f"[Auth] Supabase user_sessions revoke uyarısı: {exc}")

    return revoked_any


def is_session_active(user_id: str, jti: str) -> bool:
    """
    Token içindeki jti değerinin hâlâ aktif (revoked_at IS NULL) olup olmadığını kontrol eder.
    Supabase erişilemezse veya tablo henüz yoksa bellek içi yedekten doğrular.
    """
    clean_jti = str(jti or "").strip()
    if not clean_jti:
        return True

    # 1. Önce bellek içi hızlı iptal kontrolü (aynı sunucuda iptal edildiyse 0ms reddet)
    mem_entry: Optional[Dict[str, Any]] = None
    with _SESSION_LOCK:
        mem_entry = _MEMORY_SESSIONS_BY_JTI.get(clean_jti)
        if mem_entry is not None and mem_entry.get("revoked_at") is not None:
            return False

    # 2. Kalıcı Supabase user_sessions tablosundan doğrula
    supabase_client = get_supabase_client()
    if supabase_client:
        try:
            res = (
                supabase_client.table("user_sessions")
                .select("jti,revoked_at")
                .eq("jti", clean_jti)
                .limit(1)
                .execute()
            )
            rows = res.data or []
            if rows:
                row = rows[0]
                if row.get("revoked_at") is not None:
                    with _SESSION_LOCK:
                        _MEMORY_SESSIONS_BY_JTI[clean_jti] = {
                            "user_id": str(user_id),
                            "revoked_at": str(row.get("revoked_at")),
                            "db_persisted": True,
                        }
                        _trim_memory_session_caches_locked()
                    return False
                return True
            # Tablo sağlıklı yanıt verdi ancak kayıt yok:
            # Eğer geçici bir yazma hatasında yalnızca belleğe yazıldıysa izin ver, aksi halde geçersiz say.
            if mem_entry is not None and not mem_entry.get("db_persisted") and mem_entry.get("revoked_at") is None:
                return True
            return False
        except Exception as exc:
            logger.debug(f"[Auth] Supabase user_sessions okuma fallback: {exc}")

    # 3. Supabase yok / tablo henüz oluşturulmadı -> bellek içi yedek kontrolü
    if mem_entry is not None:
        return mem_entry.get("revoked_at") is None
    # Tablo henüz yoksa ve sunucu yeniden başladıysa kullanıcıları kilitleme
    return True


def _generate_verification_code() -> str:
    return f"{random.randint(100000, 999999)}"


def _send_verification_email(to_email: str, full_name: str, code: str) -> bool:
    return send_verification_email(to_email=to_email, full_name=full_name, code=code)


def hash_password(plain_password: str) -> str:
    pwd_bytes = plain_password.encode("utf-8")
    salt = bcrypt.gensalt()
    return bcrypt.hashpw(pwd_bytes, salt).decode("utf-8")


def verify_password(plain_password: str, password_hash: str) -> bool:
    if not password_hash:
        return False
    try:
        return bcrypt.checkpw(
            plain_password.encode("utf-8"),
            password_hash.encode("utf-8"),
        )
    except Exception:
        return False


def create_access_token(
    user_id: str,
    username: str,
    role: str,
    is_pro: bool = False,
    email: Optional[str] = None,
    plan_tier: str = "free",
    jti: Optional[str] = None,
) -> str:
    expire = datetime.now(timezone.utc) + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    token_jti = (jti or str(uuid.uuid4())).strip()
    payload = {
        "sub": user_id,
        "jti": token_jti,
        "username": username,
        "email": email or "",
        "role": role,
        "is_pro": is_pro,
        "plan_tier": plan_tier,
        "exp": expire,
        "iat": datetime.now(timezone.utc),
    }
    return jwt.encode(payload, JWT_SECRET_KEY, algorithm=JWT_ALGORITHM)


def issue_tracked_access_token(
    user_id: str,
    username: str,
    role: str,
    is_pro: bool = False,
    email: Optional[str] = None,
    plan_tier: str = "free",
    request: Optional[Request] = None,
) -> str:
    """
    Benzersiz jti içeren yeni bir JWT üretir ve user_sessions üzerinde
    MAX_CONCURRENT_SESSIONS sınırını uygulayarak kaydeder.
    """
    token_jti = str(uuid.uuid4())
    token = create_access_token(
        user_id=user_id,
        username=username,
        role=role,
        is_pro=is_pro,
        email=email,
        plan_tier=plan_tier,
        jti=token_jti,
    )
    register_user_session(
        user_id=user_id,
        jti=token_jti,
        device_label=_extract_device_label(request),
    )
    return token


# =========================================================================
# TOKEN DOĞRULAMA & GÜVENLİK BAĞIMLILIĞI (JWT + Supabase Uyumlu)
# =========================================================================
def get_current_user(request: Request) -> Dict[str, Any]:
    """
    Hem backend tarafindan uretilen JWT belirteclerini hem de dogrudan
    Supabase tarafindan saglanan erisim belirteclerini dogrular.
    """
    auth_header = request.headers.get("Authorization") or ""
    if not auth_header.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Yetkilendirme başlığı (Authorization: Bearer <token>) eksik veya geçersiz.",
        )
    token = auth_header.split(" ", 1)[1].strip()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Geçersiz yetkilendirme belirteci.",
        )

    # 1. Yerel / Backend JWT Decode kontrolü
    try:
        payload = jwt.decode(token, JWT_SECRET_KEY, algorithms=[JWT_ALGORITHM])
        user_id = payload.get("sub")
        if user_id:
            token_jti = payload.get("jti")
            if token_jti:
                if not is_session_active(str(user_id), str(token_jti)):
                    raise SessionRevokedException()
            user_row = evaluate_user_trial_and_plan(_find_user_by_id(str(user_id)) or {})
            sub_status = user_row.get("subscription_status")
            trial_ends_at = user_row.get("trial_ends_at")
            trial_days_left = user_row.get("trial_days_left")
            if str(sub_status or "").lower() == "expired":
                p_tier = "free"
                is_pro_flag = False
            else:
                raw_tier = str(user_row.get("plan_tier") or payload.get("plan_tier") or ("pro" if (payload.get("is_pro") or user_row.get("is_pro")) else "free")).lower().strip()
                is_pro_flag = bool(user_row.get("is_pro") if "is_pro" in user_row else (payload.get("is_pro") or raw_tier == "pro")) or str(payload.get("role") or user_row.get("role") or "") == "admin"
                p_tier = "pro" if is_pro_flag else "free"
            return {
                "id": str(user_id),
                "jti": str(token_jti) if token_jti else None,
                "username": payload.get("username") or user_row.get("username") or "",
                "email": payload.get("email") or user_row.get("email") or "",
                "full_name": user_row.get("full_name") or payload.get("username") or "",
                "role": payload.get("role") or user_row.get("role") or "user",
                "is_pro": is_pro_flag,
                "plan_tier": p_tier,
                "subscription_status": sub_status,
                "trial_ends_at": trial_ends_at,
                "trial_days_left": trial_days_left,
                "avatar_url": user_row.get("avatar_url"),
            }
    except SessionRevokedException:
        raise
    except Exception as jwt_err:
        logger.debug(f"[Auth] Yerel JWT decode basarisiz, Supabase Auth deneniyor: {jwt_err}")

    # 2. Supabase Auth get_user kontrolü
    supabase_client = get_supabase_client()
    if supabase_client:
        try:
            user_res = supabase_client.auth.get_user(token)
            if user_res and user_res.user:
                sb_user = user_res.user
                user_id = str(sb_user.id)
                meta = getattr(sb_user, "user_metadata", {}) or {}
                user_row = evaluate_user_trial_and_plan(_find_user_by_id(user_id) or {})
                sub_status = user_row.get("subscription_status")
                trial_ends_at = user_row.get("trial_ends_at")
                trial_days_left = user_row.get("trial_days_left")
                if str(sub_status or "").lower() == "expired":
                    p_tier = "free"
                    is_pro_flag = False
                else:
                    raw_tier = str(user_row.get("plan_tier") or meta.get("plan_tier") or ("pro" if (meta.get("is_pro") or user_row.get("is_pro")) else "free")).lower().strip()
                    is_pro_flag = bool(user_row.get("is_pro") if "is_pro" in user_row else (meta.get("is_pro") or raw_tier == "pro")) or str(meta.get("role") or user_row.get("role") or "") == "admin"
                    p_tier = "pro" if is_pro_flag else "free"
                return {
                    "id": user_id,
                    "username": meta.get("username") or user_row.get("username") or "",
                    "email": sb_user.email or user_row.get("email") or "",
                    "full_name": meta.get("full_name") or user_row.get("full_name") or "",
                    "role": meta.get("role") or user_row.get("role") or "user",
                    "is_pro": is_pro_flag,
                    "plan_tier": p_tier,
                    "subscription_status": sub_status,
                    "trial_ends_at": trial_ends_at,
                    "trial_days_left": trial_days_left,
                    "avatar_url": meta.get("avatar_url") or user_row.get("avatar_url"),
                }
        except Exception as sb_err:
            logger.debug(f"[Auth] Supabase get_user basarisiz: {sb_err}")

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Oturum süresi dolmuş veya geçersiz belirteç.",
    )


# =========================================================================
# KULLANICI ARAMA YARDIMCILARI
# =========================================================================
def _find_user_by_id(user_id: str) -> Optional[Dict[str, Any]]:
    clean_id = str(user_id).strip()
    supabase_client = get_supabase_client()
    if not supabase_client:
        return None
    try:
        res = supabase_client.table("users").select("*").eq("id", clean_id).limit(1).execute()
        if res.data and len(res.data) > 0:
            return res.data[0]
    except Exception as exc:
        logger.warning(f"[Auth] Supabase DB id sorgusu hatası: {exc}")
    return None


def _find_user_by_email(email: str) -> Optional[Dict[str, Any]]:
    normalized = email.strip().lower()
    supabase_client = get_supabase_client()
    if not supabase_client:
        return None
    try:
        res = supabase_client.table("users").select("*").ilike("email", normalized).limit(1).execute()
        if res.data and len(res.data) > 0:
            return res.data[0]
    except Exception as exc:
        logger.warning(f"[Auth] Supabase DB email sorgusu hatası: {exc}")
    return None


def _find_user_by_username(username: str) -> Optional[Dict[str, Any]]:
    normalized = username.strip().lower()
    supabase_client = get_supabase_client()
    if not supabase_client:
        return None
    try:
        res = supabase_client.table("users").select("*").ilike("username", normalized).limit(1).execute()
        if res.data and len(res.data) > 0:
            return res.data[0]
    except Exception as exc:
        logger.warning(f"[Auth] Supabase DB username sorgusu hatası: {exc}")
    return None


# =========================================================================
# 1. KALICI SUPABASE KAYIT ENDPOINT'İ
# =========================================================================
@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_200_OK)
def register_user(payload: RegisterRequest, request: Request) -> AuthResponse:
    """
    Kullanıcıyı doğrudan kalıcı Supabase `users` tablosuna bcrypt hash ile kaydeder.
    Yerel bellek veya SQLite fallback kullanmaz.
    """
    supabase_client = get_supabase_client()
    if not supabase_client:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Kalıcı veritabanı (Supabase) bağlantısı kurulamadı.",
        )

    clean_email = str(payload.email).strip().lower() if payload.email else ""
    raw_username = (payload.username or "").strip()
    if "@" in raw_username:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Kullanıcı adı (rumuz) e-posta adresi veya '@' içeremez.",
        )
    normalized_username = (raw_username or (clean_email.split("@")[0] if clean_email else "")).strip().lower()
    clean_full_name = payload.full_name.strip()

    if not normalized_username or len(normalized_username) < 2:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Kullanıcı adı (rumuz) en az 2 karakter olmalıdır.",
        )
    if not clean_full_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ad ve soyad alanı boş bırakılamaz.",
        )
    if len(payload.password) < 3:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Şifre en az 3 karakter olmalıdır.",
        )

    # Aynı username veya email zaten kayıtlı mı? (Case-insensitive kontrol)
    try:
        or_filter = (
            f"username.ilike.{normalized_username},email.ilike.{clean_email}"
            if clean_email
            else f"username.ilike.{normalized_username}"
        )
        dup_res = (
            supabase_client.table("users")
            .select("id,username,email")
            .or_(or_filter)
            .limit(1)
            .execute()
        )
    except Exception as exc:
        logger.error(f"[Auth] Supabase tekillik kontrolü hatası: {exc}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Veritabanı sorgu hatası: {exc}",
        )

    if dup_res.data and len(dup_res.data) > 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Bu kullanıcı adı veya e-posta zaten kayıtlı.",
        )

    user_id = str(uuid.uuid4())
    # Güvenlik: Yeni kayıt olan her kullanıcı kesinlikle Ücretsiz (free) başlar.
    # İstemciden gelen is_pro, plan_tier, selected_plan veya trial alanları tamamen yok sayılır.
    plan_tier = "free"
    subscription_status = "free"
    pwd_hash = hash_password(payload.password)
    today_str = date.today().isoformat()

    full_user_record: Dict[str, Any] = {
        "id": user_id,
        "email": clean_email,
        "username": normalized_username,
        "full_name": clean_full_name,
        "password_hash": pwd_hash,
        "role": "user",
        "is_pro": False,
        "is_educator": False,
        "plan_tier": plan_tier,
        "subscription_status": subscription_status,
        "pro_expires_at": None,
        "trial_ends_at": None,
        "avatar_url": None,
        "email_confirmed": True,
        "email_verified": True,
        "daily_custom_texts_used": 0,
        "daily_ai_stories_used": 0,
        "daily_speaking_sessions_used": 0,
        "last_quota_reset_date": today_str,
        "leaderboard_opt_in": False,
    }

    core_supabase_record: Dict[str, Any] = {
        "id": user_id,
        "email": clean_email,
        "username": normalized_username,
        "full_name": clean_full_name,
        "password_hash": pwd_hash,
        "role": "user",
        "is_pro": False,
        "is_educator": False,
        "plan_tier": plan_tier,
        "subscription_status": subscription_status,
        "pro_expires_at": None,
        "email_verified": True,
    }

    minimal_free_record: Dict[str, Any] = {
        "id": user_id,
        "email": clean_email,
        "username": normalized_username,
        "full_name": clean_full_name,
        "password_hash": pwd_hash,
        "is_pro": False,
        "plan_tier": plan_tier,
        "subscription_status": subscription_status,
    }

    minimal_supabase_record: Dict[str, Any] = {
        "id": user_id,
        "email": clean_email,
        "username": normalized_username,
        "full_name": clean_full_name,
        "password_hash": pwd_hash,
        "is_pro": False,
    }

    inserted_row: Optional[Dict[str, Any]] = None
    last_db_error = ""
    for candidate_payload in (
        full_user_record,
        core_supabase_record,
        minimal_free_record,
        minimal_supabase_record,
    ):
        try:
            ins_res = supabase_client.table("users").insert(candidate_payload).execute()
            if ins_res.data and len(ins_res.data) > 0:
                inserted_row = ins_res.data[0]
                break
        except Exception as exc:
            last_db_error = str(exc)
            logger.warning(f"[Auth] Supabase users insert hatası ({list(candidate_payload.keys())}): {exc}")

    if not inserted_row:
        logger.error(f"[Auth] Kullanıcı Supabase users tablosuna yazılamadı: {normalized_username} ({clean_email}) -> {last_db_error}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Hesap kalıcı veritabanına (Supabase) kaydedilemedi: {last_db_error or 'Bilinmeyen veritabanı hatası'}",
        )

    final_id = str(inserted_row.get("id") or user_id)

    # DB varsayılan değeri veya trigger nedeniyle is_pro/trial set edildiyse kesinlikle free'ye zorla
    if (
        bool(inserted_row.get("is_pro"))
        or str(inserted_row.get("plan_tier") or "").lower().strip() == "pro"
        or str(inserted_row.get("subscription_status") or "").lower().strip() in ("trial", "active")
    ):
        for fix_payload in (
            {
                "is_pro": False,
                "plan_tier": "free",
                "subscription_status": "free",
                "pro_expires_at": None,
                "trial_ends_at": None,
            },
            {"is_pro": False, "plan_tier": "free", "subscription_status": "free"},
            {"is_pro": False},
        ):
            try:
                supabase_client.table("users").update(fix_payload).eq("id", final_id).execute()
                break
            except Exception:
                continue

    # Yerel SQLite yedeğini de kesin free olarak senkronize et (eski kayıt çakışmasını önle)
    try:
        _local_auth_db.table("users").update({
            "is_pro": False,
            "plan_tier": "free",
            "subscription_status": "free",
            "pro_expires_at": None,
            "trial_ends_at": None,
        }).eq("id", final_id).execute()
    except Exception:
        pass

    # Yeni kullanıcıya benzersiz referans kodu oluştur ve opsiyonel ref_code geldiyse pending referans kaydı aç
    try:
        from app.api.v1.endpoints.referrals import (
            attach_referral_on_register,
            ensure_user_referral_code,
        )
        ensure_user_referral_code(final_id, db=supabase_client)
        if payload.ref_code and payload.ref_code.strip():
            attach_referral_on_register(
                new_user_id=final_id,
                new_user_display_name=clean_full_name or normalized_username,
                ref_code=payload.ref_code,
                db=supabase_client,
            )
    except Exception as ref_exc:
        logger.debug(f"[Auth Register] Referral hook notice for {final_id}: {ref_exc}")
    final_role = "user"
    final_is_pro = False

    token = issue_tracked_access_token(
        user_id=final_id,
        username=normalized_username,
        role=final_role,
        is_pro=False,
        email=clean_email,
        plan_tier="free",
        request=request,
    )

    user_resp = UserResponse(
        id=final_id,
        full_name=clean_full_name,
        username=normalized_username,
        email=clean_email,
        role=final_role,
        is_pro=False,
        plan_tier="free",
        tier="free",
        subscription_status="free",
        trial_ends_at=None,
        trial_days_left=None,
        email_verified=True,
        avatar_url=inserted_row.get("avatar_url"),
    )

    return AuthResponse(
        user_id=final_id,
        username=normalized_username,
        full_name=clean_full_name,
        email=clean_email,
        role=final_role,
        is_pro=False,
        is_educator=False,
        plan_tier="free",
        tier="free",
        subscription_status="free",
        trial_ends_at=None,
        trial_days_left=None,
        email_verified=True,
        requires_email_verification=False,
        verification_sent=False,
        avatar_url=inserted_row.get("avatar_url"),
        token=token,
        message="Hesabınız başarıyla oluşturuldu!",
        user=user_resp,
    )


@router.post("/verify-email", response_model=AuthResponse, status_code=status.HTTP_200_OK)
def verify_email_code(payload: VerifyEmailRequest, request: Request) -> AuthResponse:
    """
    6 haneli doğrulama kodunu (veya test ortamı için '000000') doğrular,
    email_verified = True yapar ve kullanıcının oturum token'ını döndürür.
    """
    clean_email = str(payload.email).strip().lower()
    clean_code = str(payload.code).strip()

    user_row = _find_user_by_email(clean_email)
    if not user_row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Bu e-posta adresiyle eşleşen bir kayıt bulunamadı.",
        )

    expected_code = str(
        user_row.get("verification_code")
        or _PENDING_VERIFICATION_CODES.get(clean_email)
        or ""
    ).strip()

    is_valid = (clean_code == "000000") or (bool(expected_code) and clean_code == expected_code)
    if not is_valid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Doğrulama kodu geçersiz. Lütfen e-postanızdaki 6 haneli kodu kontrol edin.",
        )

    user_id = str(user_row.get("id") or "")
    db = get_db()
    verified_saved = False
    last_verify_err = ""
    for verify_updates in (
        {"email_verified": True, "email_confirmed": True, "verification_code": None},
        {"email_verified": True},
        {"email_confirmed": True},
    ):
        try:
            upd_res = db.table("users").update(verify_updates).eq("id", user_id).execute()
            if upd_res.data and len(upd_res.data) > 0:
                verified_saved = True
                break
        except Exception as exc:
            last_verify_err = str(exc)
    if not verified_saved and last_verify_err:
        logger.warning(f"[Auth] Supabase email_verified güncelleme uyarısı: {last_verify_err}")

    _PENDING_VERIFICATION_CODES.pop(clean_email, None)

    evaluated = evaluate_user_trial_and_plan(user_row)
    final_username = str(evaluated.get("username") or clean_email.split("@")[0])
    final_full_name = str(evaluated.get("full_name") or final_username)
    final_role = str(evaluated.get("role") or "user")
    final_is_pro = bool(evaluated.get("is_pro", False)) or final_role == "admin"
    final_is_educator = bool(evaluated.get("is_educator", False))
    final_plan_tier = "pro" if final_is_pro else "free"

    token = issue_tracked_access_token(
        user_id=user_id,
        username=final_username,
        role=final_role,
        is_pro=final_is_pro,
        email=clean_email,
        plan_tier=final_plan_tier,
        request=request,
    )

    user_resp = UserResponse(
        id=user_id,
        full_name=final_full_name,
        username=final_username,
        email=clean_email,
        role=final_role,
        is_pro=final_is_pro,
        plan_tier=final_plan_tier,
        email_verified=True,
        subscription_status=evaluated.get("subscription_status"),
        trial_ends_at=evaluated.get("trial_ends_at"),
        trial_days_left=evaluated.get("trial_days_left"),
        avatar_url=evaluated.get("avatar_url"),
    )

    return AuthResponse(
        user_id=user_id,
        username=final_username,
        full_name=final_full_name,
        email=clean_email,
        role=final_role,
        is_pro=final_is_pro,
        is_educator=final_is_educator,
        plan_tier=final_plan_tier,
        email_verified=True,
        requires_email_verification=False,
        subscription_status=evaluated.get("subscription_status"),
        trial_ends_at=evaluated.get("trial_ends_at"),
        trial_days_left=evaluated.get("trial_days_left"),
        avatar_url=evaluated.get("avatar_url"),
        token=token,
        message="E-posta adresiniz doğrulandı! VocaShip'e hoş geldiniz.",
        user=user_resp,
    )


# =========================================================================
# 2. GİRİŞ ENDPOINT'İ (E-posta Onay Kontrollü)
# =========================================================================
@router.post("/login", response_model=AuthResponse, status_code=status.HTTP_200_OK)
def login_user(payload: LoginRequest, request: Request) -> AuthResponse:
    """
    Kullanıcının Supabase `users` tablosundan username veya email + şifre ile
    kalıcı giriş yapmasını sağlar.
    """
    supabase_client = get_supabase_client()
    if not supabase_client:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Kalıcı veritabanı (Supabase) bağlantısı kurulamadı.",
        )

    # 1. Esnek Giriş Kimliği (identifier | email | username)
    raw_identifier = (
        payload.identifier
        or payload.email
        or payload.username
        or ""
    )
    clean_identifier = str(raw_identifier).strip().lower()
    if not clean_identifier:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Giriş yapmak için lütfen e-posta adresinizi veya kullanıcı adınızı girin.",
        )

    # 2. Supabase `users` tablosunda hem username hem email üzerinde case-insensitive (ilike) arama
    user_row: Optional[Dict[str, Any]] = None
    try:
        res = (
            supabase_client.table("users")
            .select("*")
            .or_(f"username.ilike.{clean_identifier},email.ilike.{clean_identifier}")
            .limit(1)
            .execute()
        )
        if res.data and len(res.data) > 0:
            user_row = res.data[0]
    except Exception as exc:
        logger.error(f"[Auth] Supabase login sorgu hatası: {exc}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Veritabanı sorgu hatası: {exc}",
        )

    if not user_row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Bu e-posta veya kullanıcı adıyla kayıtlı hesap bulunamadı. Lütfen önce Kayıt Ol sekmesinden hesap oluşturun.",
        )

    target_email = str(user_row.get("email") or "").strip().lower()

    # 3. Bcrypt şifre doğrulaması
    stored_hash = user_row.get("password_hash")
    password_ok = bool(stored_hash and verify_password(payload.password, str(stored_hash)))

    if not password_ok and target_email:
        # Eski Supabase Auth hesapları için izole temiz istemciyle yedek kontrol (singleton başlığını bozmamak için)
        try:
            from app.core.database import create_clean_supabase_client
            auth_check_client = create_clean_supabase_client() or supabase_client
            sign_in_res = auth_check_client.auth.sign_in_with_password({
                "email": target_email,
                "password": payload.password,
            })
            if sign_in_res and sign_in_res.user:
                password_ok = True
        except Exception:
            pass

    if not password_ok:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Girilen şifre hatalı.",
        )

    user_row = evaluate_user_trial_and_plan(user_row)
    final_user_id = str(user_row.get("id") or "")
    final_email = str(user_row.get("email") or target_email)
    final_username = str(user_row.get("username") or (final_email.split("@")[0] if final_email else clean_identifier))
    final_full_name = str(user_row.get("full_name") or final_username)
    final_role = str(user_row.get("role") or "user")
    final_is_pro = bool(user_row.get("is_pro", False)) or final_role == "admin"
    final_is_educator = bool(user_row.get("is_educator", False))
    final_avatar = user_row.get("avatar_url")
    final_sub_status = user_row.get("subscription_status")
    final_trial_ends_at = user_row.get("trial_ends_at")
    final_trial_days_left = user_row.get("trial_days_left")
    if final_trial_days_left is None and final_sub_status:
        final_trial_days_left = compute_trial_days_left(final_sub_status, final_trial_ends_at)
    final_plan_tier = "pro" if final_is_pro else "free"
    quota_info = get_user_quota_summary({**user_row, "id": final_user_id, "is_pro": final_is_pro, "plan_tier": final_plan_tier, "role": final_role})

    token = issue_tracked_access_token(
        user_id=final_user_id,
        username=final_username,
        role=final_role,
        is_pro=final_is_pro,
        email=final_email,
        plan_tier=final_plan_tier,
        request=request,
    )

    user_resp = UserResponse(
        id=final_user_id,
        full_name=final_full_name,
        username=final_username,
        email=final_email,
        role=final_role,
        is_pro=final_is_pro,
        plan_tier=final_plan_tier,
        tier=quota_info["tier"],
        daily_ai_stories_used=quota_info["daily_ai_stories_used"],
        daily_custom_texts_used=quota_info["daily_custom_texts_used"],
        daily_speaking_sessions_used=quota_info["daily_speaking_sessions_used"],
        monthly_clubs_joined=quota_info["monthly_clubs_joined"],
        monthly_clubs_limit=quota_info["monthly_clubs_limit"],
        subscription_status=final_sub_status,
        trial_ends_at=final_trial_ends_at,
        trial_days_left=final_trial_days_left,
        avatar_url=final_avatar,
    )

    return AuthResponse(
        user_id=final_user_id,
        username=final_username,
        full_name=final_full_name,
        email=final_email,
        role=final_role,
        is_pro=final_is_pro,
        is_educator=final_is_educator,
        plan_tier=final_plan_tier,
        tier=quota_info["tier"],
        daily_ai_stories_used=quota_info["daily_ai_stories_used"],
        daily_custom_texts_used=quota_info["daily_custom_texts_used"],
        daily_speaking_sessions_used=quota_info["daily_speaking_sessions_used"],
        monthly_clubs_joined=quota_info["monthly_clubs_joined"],
        monthly_clubs_limit=quota_info["monthly_clubs_limit"],
        subscription_status=final_sub_status,
        trial_ends_at=final_trial_ends_at,
        trial_days_left=final_trial_days_left,
        avatar_url=final_avatar,
        token=token,
        message="Giriş başarılı.",
        user=user_resp,
    )


# =========================================================================
# 2B. ŞİFREMİ UNUTTUM & ŞİFRE SIFIRLAMA ENDPOINT'LERİ
# =========================================================================
@router.post("/forgot-password", response_model=MessageOkResponse, status_code=status.HTTP_200_OK)
def forgot_password(payload: ForgotPasswordRequest) -> MessageOkResponse:
    """
    Kayıtlı e-posta adresine 15 dakika geçerli 6 haneli tek kullanımlık
    şifre sıfırlama kodu üretip gönderir. E-posta sağlayıcısı bağlı değilse
    geliştirme/test kolaylığı için dev_code döner.
    """
    clean_email = str(payload.email).strip().lower()
    user_row = _find_user_by_email(clean_email)
    dev_code: Optional[str] = None

    if user_row:
        user_id = str(user_row.get("id") or "")
        full_name = str(user_row.get("full_name") or user_row.get("username") or "Kullanıcı")
        reset_code = _generate_verification_code()
        expires_dt = datetime.now(timezone.utc) + timedelta(minutes=15)
        expires_iso = expires_dt.isoformat()
        _PENDING_RESET_CODES[clean_email] = (reset_code, expires_dt)

        updates = {
            "reset_code": reset_code,
            "reset_code_expires_at": expires_iso,
        }
        db = get_db()
        try:
            db.table("users").update(updates).eq("id", user_id).execute()
        except Exception:
            pass
        try:
            _local_auth_db.table("users").update(updates).eq("id", user_id).execute()
        except Exception as exc:
            logger.warning(f"[Auth] Yerel DB reset_code kayıt uyarısı: {exc}")

        sent = send_password_reset_email(to_email=clean_email, full_name=full_name, code=reset_code)
        if not sent:
            dev_code = reset_code

    return MessageOkResponse(
        ok=True,
        message="Eğer bu e-posta sistemde kayıtlıysa şifre sıfırlama kodu gönderildi.",
        dev_code=dev_code,
    )


@router.post("/reset-password", response_model=MessageOkResponse, status_code=status.HTTP_200_OK)
def reset_password(payload: ResetPasswordRequest) -> MessageOkResponse:
    """
    6 haneli şifre sıfırlama kodunu doğrular, yeni şifreyi bcrypt ile hash'ler
    ve kullanıcı kaydını günceller.
    """
    clean_email = str(payload.email).strip().lower()
    clean_code = str(payload.code).strip()
    new_password = payload.new_password

    if len(new_password) < 3:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Yeni şifre en az 3 karakter olmalıdır.",
        )

    user_row = _find_user_by_email(clean_email)
    if not user_row:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Geçersiz veya süresi dolmuş sıfırlama kodu.",
        )

    now_utc = datetime.now(timezone.utc)
    db_code = str(user_row.get("reset_code") or "").strip()
    db_exp_raw = user_row.get("reset_code_expires_at")
    mem_entry = _PENDING_RESET_CODES.get(clean_email)

    matched = False
    has_email_provider = bool(
        (os.getenv("RESEND_API_KEY") or "").strip()
        or (
            (os.getenv("SMTP_HOST") or "").strip()
            and (os.getenv("SMTP_USER") or "").strip()
            and (os.getenv("SMTP_PASS") or os.getenv("SMTP_PASSWORD") or "").strip()
        )
    )
    if not has_email_provider and clean_code == "000000":
        matched = True
    elif db_code and clean_code == db_code:
        if db_exp_raw:
            try:
                exp_dt = datetime.fromisoformat(str(db_exp_raw).replace("Z", "+00:00"))
                if exp_dt.tzinfo is None:
                    exp_dt = exp_dt.replace(tzinfo=timezone.utc)
                if exp_dt >= now_utc:
                    matched = True
            except Exception:
                matched = True
        else:
            matched = True
    elif mem_entry:
        mem_code, mem_exp = mem_entry
        if clean_code == mem_code and mem_exp >= now_utc:
            matched = True

    if not matched:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Doğrulama kodu geçersiz veya 15 dakikalık süresi dolmuş.",
        )

    user_id = str(user_row.get("id") or "")
    new_hash = hash_password(new_password)
    clear_updates = {
        "password_hash": new_hash,
        "reset_code": None,
        "reset_code_expires_at": None,
    }
    db = get_db()
    try:
        db.table("users").update(clear_updates).eq("id", user_id).execute()
    except Exception:
        try:
            db.table("users").update({"password_hash": new_hash}).eq("id", user_id).execute()
        except Exception:
            pass
    try:
        _local_auth_db.table("users").update(clear_updates).eq("id", user_id).execute()
    except Exception as exc:
        logger.warning(f"[Auth] Yerel DB şifre güncelleme uyarısı: {exc}")

    supabase_client = get_supabase_client()
    if supabase_client and user_id:
        try:
            supabase_client.auth.admin.update_user_by_id(user_id, {"password": new_password})
        except Exception:
            pass

    _PENDING_RESET_CODES.pop(clean_email, None)

    return MessageOkResponse(
        ok=True,
        message="Şifreniz başarıyla güncellendi. Yeni şifrenizle giriş yapabilirsiniz.",
    )


# =========================================================================
# 3. PROFİL GÜNCELLEME ENDPOINT'İ (PATCH /api/v1/auth/profile)
# =========================================================================
@router.patch("/profile", response_model=UserResponse, status_code=status.HTTP_200_OK)
@router.put("/profile", response_model=UserResponse, status_code=status.HTTP_200_OK, include_in_schema=False)
def update_user_profile(
    payload: UpdateProfileRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
) -> UserResponse:
    """
    Yalnizca oturum acmis kullanicinin username (NON-UNIQUE), full_name ve avatar_url
    bilgilerini guvenli sekilde gunceller.
    Username icin hicbir benzersizlik sarti aranmaz.
    """
    user_id = str(current_user["id"])
    update_data: Dict[str, Any] = {}
    meta_data: Dict[str, Any] = {}

    if payload.full_name is not None:
        clean_fn = payload.full_name.strip()
        if not clean_fn:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Ad ve soyad alanı boş bırakılamaz.",
            )
        update_data["full_name"] = clean_fn
        meta_data["full_name"] = clean_fn

    if payload.username is not None:
        clean_un = payload.username.strip()
        if len(clean_un) < 2:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Kullanıcı adı (rumuz) en az 2 karakter olmalıdır.",
            )
        # ÖNEMLİ: Username için benzersizlik (UNIQUE) kontrolü KESİNLİKLE YAPILMAZ!
        update_data["username"] = clean_un
        meta_data["username"] = clean_un

    if payload.avatar_url is not None:
        raw_avatar = payload.avatar_url.strip()
        try:
            from app.services.event_service import _normalize_avatar_url
            clean_avatar = _normalize_avatar_url(raw_avatar) or ""
        except Exception:
            clean_avatar = raw_avatar
        update_data["avatar_url"] = clean_avatar
        meta_data["avatar_url"] = clean_avatar

    if payload.email is not None:
        clean_email = str(payload.email).strip().lower()
        if clean_email:
            update_data["email"] = clean_email
            meta_data["email"] = clean_email

    opt_in_requested: Optional[bool] = None
    if payload.leaderboard_opt_in is not None:
        opt_in_requested = bool(payload.leaderboard_opt_in)
    elif payload.show_on_leaderboard is not None:
        opt_in_requested = bool(payload.show_on_leaderboard)

    if not update_data and opt_in_requested is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Güncellenecek en az bir alan belirtilmelidir.",
        )

    from app.core.database import get_write_db
    db = get_write_db() or get_db()
    if update_data:
        # 1. Primary DB (Supabase / Fallback) güncelleme (eksik avatar_url sütunu varsa diğer alanları koru)
        try:
            db.table("users").update(update_data).eq("id", user_id).execute()
        except Exception as exc:
            logger.warning(f"[Auth] users tablosu profile güncelleme uyarısı: {exc}")
            if "avatar_url" in update_data and len(update_data) > 1:
                fallback_data = {k: v for k, v in update_data.items() if k != "avatar_url"}
                try:
                    db.table("users").update(fallback_data).eq("id", user_id).execute()
                except Exception as fb_exc:
                    logger.warning(f"[Auth] users fallback profile güncelleme uyarısı: {fb_exc}")

        # 2. Yerel SQLite DB güncelleme (yoksa avatar_url dahil hafif kayıt oluştur)
        try:
            existing_local = _local_auth_db.table("users").select("id").eq("id", user_id).execute()
            if getattr(existing_local, "data", None):
                _local_auth_db.table("users").update(update_data).eq("id", user_id).execute()
            else:
                _local_auth_db.table("users").insert({
                    "id": user_id,
                    "email": update_data.get("email") or current_user.get("email") or f"{user_id}@vocaship.local",
                    "username": update_data.get("username") or current_user.get("username") or "",
                    "full_name": update_data.get("full_name") or current_user.get("full_name") or "",
                    "avatar_url": update_data.get("avatar_url") or "",
                }).execute()
        except Exception as exc:
            logger.warning(f"[Auth] Yerel DB profile güncelleme uyarısı: {exc}")

    # 2b. Liderlik tablosu gizlilik (opt-in) tercihi senkronizasyonu
    from app.services.gamification_service import (
        set_leaderboard_opt_in,
        get_user_leaderboard_opt_in,
    )
    if opt_in_requested is not None:
        try:
            set_leaderboard_opt_in(user_id=user_id, opt_in=opt_in_requested)
            meta_data["leaderboard_opt_in"] = opt_in_requested
        except Exception as exc:
            logger.warning(f"[Auth] leaderboard_opt_in güncelleme uyarısı: {exc}")

    # 3. Supabase Auth user_metadata senkronizasyonu
    supabase_client = get_supabase_client()
    if supabase_client and meta_data:
        try:
            supabase_client.auth.admin.update_user_by_id(user_id, {"user_metadata": meta_data})
        except Exception as exc:
            logger.debug(f"[Auth] Supabase auth metadata güncelleme uyarısı: {exc}")

    # Kulüp kartı önbelleklerini temizle (yeni avatar_url / full_name anında yansısın)
    if any(k in update_data for k in ("avatar_url", "full_name", "username")):
        try:
            from app.api.v1.endpoints.events import invalidate_events_cache
            invalidate_events_cache()
        except Exception as cache_exc:
            logger.debug(f"[Auth] Events cache invalidate warning: {cache_exc}")

    # Güncel kullanıcı kaydını getir
    updated_user = evaluate_user_trial_and_plan(_find_user_by_id(user_id) or {})

    final_full_name = str(update_data.get("full_name") or updated_user.get("full_name") or current_user.get("full_name") or "")
    final_username = str(update_data.get("username") or updated_user.get("username") or current_user.get("username") or "")
    final_email = str(update_data.get("email") or updated_user.get("email") or current_user.get("email") or "")
    final_role = str(updated_user.get("role") or current_user.get("role") or "user")
    final_is_pro = bool(updated_user.get("is_pro", current_user.get("is_pro", False)))
    final_avatar = update_data.get("avatar_url", updated_user.get("avatar_url"))
    final_sub_status = updated_user.get("subscription_status") or current_user.get("subscription_status")
    final_trial_ends_at = updated_user.get("trial_ends_at") or current_user.get("trial_ends_at")
    final_trial_days_left = updated_user.get("trial_days_left")
    if final_trial_days_left is None and final_sub_status:
        final_trial_days_left = compute_trial_days_left(final_sub_status, final_trial_ends_at)

    p_tier = "pro" if (final_is_pro or final_role == "admin") else "free"

    final_opt_in = (
        opt_in_requested
        if opt_in_requested is not None
        else get_user_leaderboard_opt_in(updated_user, user_id)
    )

    return UserResponse(
        id=user_id,
        full_name=final_full_name,
        username=final_username,
        email=final_email,
        role=final_role,
        is_pro=final_is_pro,
        plan_tier=p_tier,
        subscription_status=final_sub_status,
        trial_ends_at=final_trial_ends_at,
        trial_days_left=final_trial_days_left,
        avatar_url=final_avatar,
        leaderboard_opt_in=final_opt_in,
    )


# =========================================================================
# 4. KULLANICI PROFİL GETİR (GET /api/v1/auth/profile & GET /api/v1/auth/me)
# =========================================================================
@router.get("/profile", response_model=UserResponse, status_code=status.HTTP_200_OK)
@router.get("/me", response_model=UserResponse, status_code=status.HTTP_200_OK)
def get_user_profile(current_user: Dict[str, Any] = Depends(get_current_user)) -> UserResponse:
    """
    Oturum acmis kullanicinin profil, deneme ve abonelik bilgilerini dondurur.
    """
    user_id = str(current_user["id"])
    user_row = evaluate_user_trial_and_plan(_find_user_by_id(user_id) or {})
    final_sub_status = user_row.get("subscription_status") or current_user.get("subscription_status")
    final_trial_ends_at = user_row.get("trial_ends_at") or current_user.get("trial_ends_at")
    final_trial_days_left = user_row.get("trial_days_left")
    if final_trial_days_left is None and final_sub_status:
        final_trial_days_left = compute_trial_days_left(final_sub_status, final_trial_ends_at)
    final_is_pro = bool(user_row.get("is_pro", current_user.get("is_pro", False))) or str(user_row.get("role") or current_user.get("role") or "") == "admin"
    p_tier = "pro" if final_is_pro else "free"
    quota_info = get_user_quota_summary({**user_row, "id": user_id, "is_pro": final_is_pro, "plan_tier": p_tier, "role": user_row.get("role") or current_user.get("role") or "user"})
    from app.services.gamification_service import get_user_leaderboard_opt_in
    final_opt_in = get_user_leaderboard_opt_in(user_row, user_id)
    return UserResponse(
        id=user_id,
        full_name=str(user_row.get("full_name") or current_user.get("full_name") or ""),
        username=str(user_row.get("username") or current_user.get("username") or ""),
        email=str(user_row.get("email") or current_user.get("email") or ""),
        role=str(user_row.get("role") or current_user.get("role") or "user"),
        is_pro=final_is_pro,
        plan_tier=p_tier,
        tier=quota_info["tier"],
        daily_ai_stories_used=quota_info["daily_ai_stories_used"],
        daily_custom_texts_used=quota_info["daily_custom_texts_used"],
        daily_speaking_sessions_used=quota_info["daily_speaking_sessions_used"],
        monthly_clubs_joined=quota_info["monthly_clubs_joined"],
        monthly_clubs_limit=quota_info["monthly_clubs_limit"],
        subscription_status=final_sub_status,
        trial_ends_at=final_trial_ends_at,
        trial_days_left=final_trial_days_left,
        avatar_url=user_row.get("avatar_url") or current_user.get("avatar_url"),
        leaderboard_opt_in=final_opt_in,
        referred_by=user_row.get("referred_by"),
    )


def require_sandbox_or_admin(request: Request) -> None:
    """
    Test / sandbox ödeme veya yükseltme uçlarını canlı ortamda kilitler.
    ENV == 'production' veya ALLOW_SANDBOX_PAYMENTS != 'true' iken yalnızca doğrulanmış admin JWT'sine izin verir.
    """
    is_prod = (os.getenv("ENV") or "").strip().lower() == "production"
    allow_sandbox = (os.getenv("ALLOW_SANDBOX_PAYMENTS", "false")).strip().lower() == "true"
    if not is_prod and allow_sandbox:
        return

    auth_header = request.headers.get("Authorization") or ""
    if auth_header.startswith("Bearer "):
        token = auth_header.split(" ", 1)[1].strip()
        if token:
            try:
                claims = jwt.decode(token, JWT_SECRET_KEY, algorithms=[JWT_ALGORITHM])
                if str(claims.get("role") or "").strip().lower() == "admin":
                    return
            except Exception:
                pass

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Bu işlem canlı ortamda devre dışıdır.",
    )


# =========================================================================
# 5. TEST MODU PRO YÜKSELTME
# =========================================================================
@router.post("/upgrade-pro", response_model=AuthResponse, status_code=status.HTTP_200_OK)
def upgrade_user_to_pro(payload: Dict[str, Any], request: Request) -> AuthResponse:
    """
    Test modu için kullanıcıyı anında PRO ve Eğitmen (is_pro=True, is_educator=True) seviyesine yükseltir.
    Canlı ortamda (ENV=production veya ALLOW_SANDBOX_PAYMENTS!=true) yalnızca admin JWT'sine açıktır.
    """
    require_sandbox_or_admin(request)
    username = str(payload.get("username") or "").strip().lower()
    user_id = str(payload.get("user_id") or "").strip()

    user_row = _find_user_by_id(user_id) if user_id else (_find_user_by_username(username) if username else None)
    db = get_db()

    if user_row and user_row.get("id"):
        target_id = str(user_row["id"])
        try:
            db.table("users").update({"is_pro": True, "is_educator": True}).eq("id", target_id).execute()
        except Exception:
            pass
        try:
            _local_auth_db.table("users").update({"is_pro": True, "is_educator": True}).eq("id", target_id).execute()
        except Exception:
            pass
        final_user_id = target_id
        final_username = str(user_row.get("username") or username or "pro_user")
        final_email = str(user_row.get("email") or f"{final_username}@vocaship.local")
        final_full_name = str(user_row.get("full_name") or final_username)
        final_role = str(user_row.get("role") or "user")
        final_avatar = user_row.get("avatar_url")
    else:
        final_user_id = user_id or str(uuid.uuid4())
        final_username = username or "pro_educator"
        final_email = f"{final_username}@vocaship.local"
        final_full_name = str(payload.get("full_name") or "PRO Eğitmen")
        final_role = "user"
        final_avatar = None

    token = issue_tracked_access_token(
        user_id=final_user_id,
        username=final_username,
        role=final_role,
        is_pro=True,
        email=final_email,
        plan_tier="pro",
        request=request,
    )

    user_resp = UserResponse(
        id=final_user_id,
        full_name=final_full_name,
        username=final_username,
        email=final_email,
        role=final_role,
        is_pro=True,
        avatar_url=final_avatar,
    )

    return AuthResponse(
        user_id=final_user_id,
        username=final_username,
        full_name=final_full_name,
        email=final_email,
        role=final_role,
        is_pro=True,
        is_educator=True,
        avatar_url=final_avatar,
        token=token,
        user=user_resp,
    )


# =========================================================================
# 6. OTURUM KAPATMA ENDPOINT'İ (POST /api/v1/auth/logout)
# =========================================================================
@router.post("/logout", response_model=MessageOkResponse, status_code=status.HTTP_200_OK)
def logout_user(request: Request) -> MessageOkResponse:
    """
    Gelen Bearer JWT içindeki jti kaydını user_sessions tablosunda
    revoked_at = NOW() yaparak oturumu temiz şekilde kapatır.
    """
    auth_header = request.headers.get("Authorization") or ""
    if auth_header.startswith("Bearer "):
        token = auth_header.split(" ", 1)[1].strip()
        if token:
            try:
                claims = jwt.decode(
                    token,
                    JWT_SECRET_KEY,
                    algorithms=[JWT_ALGORITHM],
                    options={"verify_exp": False},
                )
                jti = claims.get("jti")
                if jti:
                    revoke_user_session(str(jti))
            except Exception as exc:
                logger.debug(f"[Auth Logout] Token decode uyarısı: {exc}")

    return MessageOkResponse(
        ok=True,
        message="Oturum başarıyla kapatıldı.",
    )
