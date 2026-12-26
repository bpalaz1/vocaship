import time
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Set
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from app.core import database as db_module
from app.core.database import get_db
from app.core.runtime_guard import MODEL_CHAIN, runtime_guard
from app.api.v1.endpoints.auth import get_current_user
from app.services.telemetry_service import (
    record_telemetry,
    fetch_recent_telemetry,
    fetch_all_user_country_telemetry,
    clear_warning_telemetry,
)

router = APIRouter()

ADMIN_EMAIL = "bpalaz1@gmail.com"
BROWSER_UA_KEYWORDS = ("mozilla", "chrome", "safari", "firefox", "edg")
BOT_UA_KEYWORDS = (
    "bot",
    "crawler",
    "spider",
    "vercel",
    "uptime",
    "health",
    "headless",
    "curl",
    "python",
)
# Aynı user_id için son 12 saatteki ziyaret tekilleştirme önbelleği
_LAST_VISIT_BY_USER: Dict[str, float] = {}
VISIT_DEDUP_SECONDS = 12 * 3600
ROUTINE_ADMIN_EVENTS = {
    "admin_toggle_ai_guard",
    "clear_warnings",
    "admin_clear_warnings",
    "admin_close_stale_rooms",
    "admin_suspend",
}


class TelemetryPingPayload(BaseModel):
    country_code: Optional[str] = None
    city: Optional[str] = None
    user_id: Optional[str] = None
    path: Optional[str] = None


class ToggleAiGuardPayload(BaseModel):
    enabled: Optional[bool] = None


class SuspendUserPayload(BaseModel):
    user_id: Optional[str] = None
    ip: Optional[str] = None
    reason: Optional[str] = None


def _get_field(obj: Any, key: str, default: str = "") -> str:
    if isinstance(obj, dict):
        val = obj.get(key)
    else:
        val = getattr(obj, key, None)
    return str(val).strip() if val is not None else default


def require_admin(current_user: dict = Depends(get_current_user)) -> dict:
    """Yalnızca bpalaz1@gmail.com veya role=='admin' hesabına erişim izni verir."""
    email = _get_field(current_user, "email").lower()
    role = _get_field(current_user, "role").lower()
    if email != ADMIN_EMAIL and role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bu alana yalnızca sistem yöneticisi erişebilir.",
        )
    return current_user


def _parse_dt(raw: Any) -> Optional[datetime]:
    if not raw:
        return None
    try:
        s = str(raw).strip()
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return None


def _recommendation_for_event(event_type: str, severity: str) -> str:
    et = (event_type or "").upper()
    if "DB_FALLBACK" in et or "DATABASE" in et:
        return "Render ortam değişkenlerindeki SUPABASE_URL ve SUPABASE_SERVICE_ROLE_KEY değerlerini doğrulayın."
    if "QUOTA" in et:
        return "Ücretsiz plan limitine takılan kullanıcıları inceleyin; PRO dönüşüm fırsatlarını değerlendirin."
    if "GEMINI" in et or "AI" in et:
        return "Gemini API anahtarı kotasını ve rate-limit durumunu Google AI Studio üzerinden kontrol edin."
    if "500" in et or severity == "critical":
        return "Render sunucu loglarını kontrol edip hata fırlatan endpoint'i inceleyin."
    return "Anomali takibini sürdürün; tekrar ederse ilgili endpoint loglarını inceleyin."


@router.post("/ping", status_code=status.HTTP_200_OK)
async def telemetry_ping(
    request: Request,
    payload: Optional[TelemetryPingPayload] = None,
    db: Any = Depends(get_db),
):
    """
    Yalnızca oturum açmış gerçek kullanıcıların (geçerli user_id + gerçek tarayıcı User-Agent)
    ziyaretlerini kaydeder. Bot/sunucu yoklamalarını ve aynı user_id için son 12 saatteki
    tekrarlı sayfa yenilemelerini tamamen eler.
    """
    try:
        clean_uid = str((payload.user_id if payload else "") or "").strip()
        if not clean_uid or clean_uid.lower() in ("null", "none", "undefined", "anon", "guest"):
            return {"status": "ignored"}

        ua = (request.headers.get("user-agent") or "").strip().lower()
        has_browser_sig = any(sig in ua for sig in BROWSER_UA_KEYWORDS)
        has_bot_sig = any(kw in ua for kw in BOT_UA_KEYWORDS)
        if not ua or not has_browser_sig or has_bot_sig:
            return {"status": "ignored"}

        now_ts = time.time()
        last_seen = _LAST_VISIT_BY_USER.get(clean_uid, 0.0)
        if last_seen and (now_ts - last_seen) < VISIT_DEDUP_SECONDS:
            return {"status": "ignored"}

        # Sunucu yeniden başladıysa Supabase system_telemetry üzerinden son 12 saati kontrol et
        if type(db).__name__ not in ("FallbackDB", "FallbackDatabaseClient"):
            try:
                cutoff_12h = (datetime.now(timezone.utc) - timedelta(hours=12)).isoformat()
                recent_res = (
                    db.table("system_telemetry")
                    .select("id")
                    .eq("event_type", "visit")
                    .eq("user_id", clean_uid)
                    .gte("created_at", cutoff_12h)
                    .limit(1)
                    .execute()
                )
                if recent_res.data and len(recent_res.data) > 0:
                    _LAST_VISIT_BY_USER[clean_uid] = now_ts
                    return {"status": "ignored"}
            except Exception:
                pass

        raw_country = (
            (payload.country_code if payload else None)
            or request.headers.get("x-vercel-ip-country")
            or request.headers.get("cf-ipcountry")
            or "TR"
        )
        raw_city = (
            (payload.city if payload else None)
            or request.headers.get("x-vercel-ip-city")
            or ""
        )
        raw_path = (payload.path if payload else None) or "/"

        _LAST_VISIT_BY_USER[clean_uid] = now_ts
        record_telemetry(
            event_type="visit",
            severity="info",
            message="Gerçek kullanıcı ziyareti",
            country_code=raw_country,
            city=raw_city,
            user_id=clean_uid,
            path=raw_path,
        )
        return {"ok": True, "country_code": str(raw_country).strip().upper()}
    except Exception:
        return {"ok": True}


@router.get("/overview", status_code=status.HTTP_200_OK)
async def get_admin_overview(
    db: Any = Depends(get_db),
    _admin: dict = Depends(require_admin),
):
    """
    Admin Kontrol & Erken Uyarı Merkezi için tek çağrıda tüm sistem özetini döner.
    """
    now_utc = datetime.now(timezone.utc)
    today_str = date.today().isoformat()
    cutoff_24h = now_utc - timedelta(hours=24)

    # 1. Sistem Sağlığı
    is_fallback = type(db).__name__ in ("FallbackDB", "FallbackDatabaseClient")
    system_health = {
        "db_mode": "fallback" if is_fallback else "supabase",
        "db_error": db_module.DB_INIT_ERROR,
        "server_time": now_utc.isoformat(),
        "active_ai_model": runtime_guard.last_used_model,
        "resolved_model_version": runtime_guard.last_model_version or runtime_guard.last_used_model,
        "auto_update_enabled": "gemini-flash-latest" in MODEL_CHAIN,
        "model_chain": list(MODEL_CHAIN),
        "ai_error_rate_1m": runtime_guard.get_ai_error_rate_1m(),
    }

    # 2 & 3. Kullanıcı Özeti & Bugünkü Kota Tüketimi
    users_rows: List[Dict[str, Any]] = []
    try:
        res = db.table("users").select("*").execute()
        users_rows = res.data or []
    except Exception:
        users_rows = []

    total_users = len(users_rows)
    pro_users = 0
    free_users = 0
    active_today_ids = set()

    custom_texts_today = 0
    ai_stories_today = 0
    speaking_sessions_today = 0
    quota_consumers: List[Dict[str, Any]] = []

    for u in users_rows:
        uid = str(u.get("id") or "")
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

        last_reset = str(u.get("last_quota_reset_date") or "").strip()
        created_at = str(u.get("created_at") or "").strip()
        is_reset_today = last_reset.startswith(today_str)

        if is_reset_today or created_at.startswith(today_str):
            if uid:
                active_today_ids.add(uid)

        texts_used = int(u.get("daily_custom_texts_used") or 0) if is_reset_today else 0
        stories_used = int(u.get("daily_ai_stories_used") or 0) if is_reset_today else 0
        speaking_used = int(u.get("daily_speaking_sessions_used") or 0) if is_reset_today else 0

        custom_texts_today += texts_used
        ai_stories_today += stories_used
        speaking_sessions_today += speaking_used

        total_u_today = texts_used + stories_used + speaking_used
        if total_u_today > 0:
            if uid:
                active_today_ids.add(uid)
            quota_consumers.append(
                {
                    "id": uid,
                    "username": u.get("username") or "",
                    "full_name": u.get("full_name") or u.get("username") or "Kullanıcı",
                    "email": u.get("email") or "",
                    "plan_tier": "pro" if is_pro_user else "free",
                    "custom_texts": texts_used,
                    "ai_stories": stories_used,
                    "speaking_sessions": speaking_used,
                    "total_today": total_u_today,
                }
            )

    quota_consumers.sort(key=lambda item: item["total_today"], reverse=True)

    # 4. Canlı Dersler (class_sessions)
    active_rooms: List[Dict[str, Any]] = []
    try:
        sess_res = db.table("class_sessions").select("*").execute()
        all_sessions = sess_res.data or []
        for s in all_sessions:
            st = str(s.get("status") or "").lower().strip()
            if st in ("live", "active", "in_progress", "ongoing"):
                active_rooms.append(
                    {
                        "id": str(s.get("id") or ""),
                        "class_id": str(s.get("class_id") or ""),
                        "title": s.get("title") or s.get("class_name") or "Canlı Ders",
                        "status": st,
                        "started_at": s.get("started_at") or s.get("session_date_utc") or s.get("created_at"),
                    }
                )
    except Exception:
        active_rooms = []

    # 5. Ülke Bazlı Gerçek Kullanıcı Dağılımı (Tüm Zamanlar Toplam + Son 30 Gün, COUNT(DISTINCT user_id))
    cutoff_30d = now_utc - timedelta(days=30)
    all_country_rows = fetch_all_user_country_telemetry(db)
    country_total_users: Dict[str, Set[str]] = {}
    country_monthly_users: Dict[str, Set[str]] = {}

    for row in all_country_rows:
        r_uid = str(row.get("user_id") or "").strip()
        if not r_uid or r_uid.lower() in ("null", "none", "undefined", "anon", "guest"):
            continue
        r_cc = str(row.get("country_code") or "").strip().upper()
        if not r_cc or r_cc in ("UNKNOWN", "XX", "NULL", "NONE"):
            continue

        country_total_users.setdefault(r_cc, set()).add(r_uid)
        r_dt = _parse_dt(row.get("created_at"))
        if r_dt and r_dt >= cutoff_30d:
            country_monthly_users.setdefault(r_cc, set()).add(r_uid)

    # 6. Son 24 Saat Erken Uyarılar & Aktif Kullanıcılar + Gerçek Zamanlı Risk Skoru
    cutoff_15m = now_utc - timedelta(minutes=15)
    cutoff_1h = now_utc - timedelta(hours=1)
    telemetry_24h = fetch_recent_telemetry(db, hours=24)
    warning_items: List[Dict[str, Any]] = []
    recent_critical_15m_count = 0
    recent_issues_1h_count = 0

    for ev in telemetry_24h:
        ev_dt = _parse_dt(ev.get("created_at"))
        is_24h = bool(ev_dt and ev_dt >= cutoff_24h)
        is_15m = bool(ev_dt and ev_dt >= cutoff_15m)
        is_1h = bool(ev_dt and ev_dt >= cutoff_1h)
        ev_uid = str(ev.get("user_id") or "").strip()
        if ev_uid.lower() in ("null", "none", "undefined", "anon", "guest"):
            ev_uid = ""

        if is_24h and ev_uid:
            active_today_ids.add(ev_uid)

        cc = str(ev.get("country_code") or "").strip().upper()
        sev = str(ev.get("severity") or "info").lower().strip()
        et_raw = str(ev.get("event_type") or "RISK")
        et_norm = et_raw.strip().lower()
        is_routine_admin = et_norm in ROUTINE_ADMIN_EVENTS

        if is_24h and sev in ("critical", "warning"):
            if not is_routine_admin:
                if is_15m and sev == "critical":
                    recent_critical_15m_count += 1
                if is_1h:
                    recent_issues_1h_count += 1

            meta = ev.get("metadata") if isinstance(ev.get("metadata"), dict) else {}
            resolved_endpoint = str(
                ev.get("endpoint")
                or ev.get("path")
                or meta.get("endpoint")
                or meta.get("path")
                or ""
            ).strip() or None
            resolved_detail = str(
                ev.get("detail")
                or ev.get("message")
                or meta.get("detail")
                or et_raw
            ).strip()
            warning_items.append(
                {
                    "id": str(ev.get("id") or f"warn-{len(warning_items)}"),
                    "severity": sev,
                    "event_type": et_raw,
                    "endpoint": resolved_endpoint,
                    "detail": resolved_detail,
                    "message": resolved_detail,
                    "recommendation": _recommendation_for_event(et_raw, sev),
                    "path": resolved_endpoint,
                    "user_id": ev_uid or None,
                    "ip": str(meta.get("ip") or "").strip() or None,
                    "country_code": cc or None,
                    "created_at": ev.get("created_at") or now_utc.isoformat(),
                }
            )

    # Eğer FallbackDB aktifse en üst sıraya otomatik KRİTİK RİSK alarmı ekle
    if is_fallback:
        db_detail = f"KRİTİK RİSK: Backend geçici FallbackDB modunda çalışıyor! ({db_module.DB_INIT_ERROR or 'Supabase bağlantısı kurulamadı'})"
        warning_items.insert(
            0,
            {
                "id": "critical-db-fallback",
                "severity": "critical",
                "event_type": "DB_FALLBACK",
                "endpoint": "GET /health",
                "detail": db_detail,
                "message": db_detail,
                "recommendation": _recommendation_for_event("DB_FALLBACK", "critical"),
                "path": "GET /health",
                "user_id": None,
                "ip": None,
                "country_code": None,
                "created_at": now_utc.isoformat(),
            },
        )

    total_unique_all_time = sum(len(uids) for uids in country_total_users.values())
    total_unique_30d = sum(len(uids) for uids in country_monthly_users.values())
    countries_list = [
        {
            "country": cc,
            "total_users": len(uids),
            "monthly_users": len(country_monthly_users.get(cc, set())),
            "count": len(uids),
            "percentage": round((len(uids) / total_unique_all_time) * 100, 1)
            if total_unique_all_time > 0
            else 0.0,
        }
        for cc, uids in sorted(
            country_total_users.items(),
            key=lambda kv: (len(kv[1]), len(country_monthly_users.get(kv[0], set()))),
            reverse=True,
        )
    ]

    runtime_guard.hydrate_suspended_users(db)
    guard_status = runtime_guard.get_status()

    critical_count = sum(1 for w in warning_items if w["severity"] == "critical")
    warning_count = sum(1 for w in warning_items if w["severity"] == "warning")

    # Akıllı Gerçek Zamanlı Risk Skoru (yalnızca aktif ciddi tehditlerde HIGH; tehdit geçince otomatik LOW)
    risk_reasons: List[str] = []
    if guard_status["ai_circuit_open"]:
        risk_reasons.append("AI Devre Kesici Açık")
    if guard_status["blocked_ips_count"] > 0:
        risk_reasons.append(f"Saldırı Engellendi ({guard_status['blocked_ips_count']} IP)")
    if is_fallback:
        risk_reasons.append("Veritabanı Fallback Modunda")
    if recent_critical_15m_count > 0:
        risk_reasons.append(f"Son 15 Dk Kritik Sistem Hatası ({recent_critical_15m_count})")

    if risk_reasons:
        risk_level = "HIGH"
    elif recent_issues_1h_count >= 3:
        risk_level = "MEDIUM"
        risk_reasons.append(f"Son 1 Saatte {recent_issues_1h_count} Uyarı")
    else:
        risk_level = "LOW"

    return {
        "system_health": system_health,
        "runtime_guard": guard_status,
        "users_summary": {
            "total_users": total_users,
            "pro_users": pro_users,
            "free_users": free_users,
            "active_today_count": len(active_today_ids),
        },
        "quota_usage_today": {
            "custom_texts_today": custom_texts_today,
            "ai_stories_today": ai_stories_today,
            "speaking_sessions_today": speaking_sessions_today,
            "top_quota_users": quota_consumers[:5],
        },
        "live_classes": {
            "active_sessions_count": len(active_rooms),
            "active_rooms": active_rooms,
        },
        "countries": countries_list,
        "countries_meta": {
            "total_all_time": total_unique_all_time,
            "total_30d": total_unique_30d,
        },
        "early_warnings": {
            "risk_level": risk_level,
            "risk_score": risk_level,
            "risk_reason": " • ".join(risk_reasons) if risk_reasons else None,
            "risk_reasons": risk_reasons,
            "critical_count": critical_count,
            "warning_count": warning_count,
            "items": warning_items[:40],
        },
    }


@router.post("/actions/toggle-ai-guard", status_code=status.HTTP_200_OK)
async def toggle_ai_guard(
    payload: Optional[ToggleAiGuardPayload] = None,
    _admin: dict = Depends(require_admin),
):
    """AI Güvenli Mod (ai_circuit_open) durumunu açar/kapatır ve rutin admin işlemi (info) olarak kaydeder."""
    current_active = runtime_guard.is_ai_circuit_active()
    next_state = (not current_active) if (payload is None or payload.enabled is None) else bool(payload.enabled)
    guard_state = runtime_guard.set_ai_circuit_manual(next_state)

    record_telemetry(
        event_type="admin_toggle_ai_guard",
        severity="info",
        message=(
            "Admin AI Güvenli Mod (maliyet kilidi) devreye alındı."
            if next_state
            else "Admin AI Güvenli Mod (maliyet kilidi) kapatıldı; AI servisleri normale döndü."
        ),
        user_id=_get_field(_admin, "id") or None,
        path="/api/v1/admin/actions/toggle-ai-guard",
    )
    return {
        "ok": True,
        "ai_circuit_open": guard_state["ai_circuit_open"],
        "runtime_guard": guard_state,
        "message": (
            "AI Güvenli Mod AÇILDI — Yapay zekâ üretim uçları koruma altına alındı."
            if next_state
            else "AI Güvenli Mod KAPATILDI — Yapay zekâ servisleri yeniden aktif."
        ),
    }


@router.post("/actions/suspend-user", status_code=status.HTTP_200_OK)
async def suspend_user_or_ip(
    payload: SuspendUserPayload,
    db: Any = Depends(get_db),
    _admin: dict = Depends(require_admin),
):
    """Gönderilen user_id veya IP adresini anında blok listesine alır; users.role = 'suspended' yapar."""
    target_uid = (payload.user_id or "").strip()
    target_ip = (payload.ip or "").strip()
    if not target_uid and not target_ip:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Engellemek için en az bir user_id veya ip adresi belirtilmelidir.",
        )

    admin_uid = _get_field(_admin, "id")
    if target_uid and target_uid == admin_uid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Sistem yöneticisi kendi hesabını askıya alamaz.",
        )

    if target_uid:
        # Süper admin e-postasını korumaya al
        try:
            u_res = db.table("users").select("email").eq("id", target_uid).limit(1).execute()
            if u_res.data and str(u_res.data[0].get("email") or "").strip().lower() == ADMIN_EMAIL:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Süper yönetici hesabı askıya alınamaz.",
                )
        except HTTPException:
            raise
        except Exception:
            pass
        runtime_guard.suspend_user(target_uid, db=db)

    if target_ip:
        runtime_guard.block_ip(target_ip, duration_seconds=900)

    reason = (payload.reason or "Admin tek tıkla acil müdahale").strip()
    record_telemetry(
        event_type="admin_suspend",
        severity="warning",
        message=f"Erişim durduruldu (user_id={target_uid or '-'}, ip={target_ip or '-'}): {reason}",
        user_id=target_uid or None,
        path="/api/v1/admin/actions/suspend-user",
        metadata={"ip": target_ip or None, "reason": reason},
    )
    return {
        "ok": True,
        "suspended_user_id": target_uid or None,
        "blocked_ip": target_ip or None,
        "runtime_guard": runtime_guard.get_status(),
        "message": "Erişim anında durduruldu ve blok listesine alındı.",
    }


@router.post("/actions/close-stale-rooms", status_code=status.HTTP_200_OK)
async def close_stale_rooms(
    db: Any = Depends(get_db),
    _admin: dict = Depends(require_admin),
):
    """class_sessions tablosundaki aktif görünen tüm dersleri sonlandırır (status='ended')."""
    closed_count = 0
    try:
        sess_res = db.table("class_sessions").select("id, status").execute()
        all_sessions = sess_res.data or []
        for s in all_sessions:
            st = str(s.get("status") or "").lower().strip()
            sid = s.get("id")
            if sid and st in ("live", "active", "in_progress", "ongoing"):
                try:
                    db.table("class_sessions").update({"status": "ended"}).eq("id", sid).execute()
                    closed_count += 1
                except Exception:
                    pass
    except Exception:
        pass

    # Bellek içi aktif ders kayıtlarını da temizle (varsa)
    try:
        from app.services import classroom_service

        for s in getattr(classroom_service, "IN_MEMORY_CLASS_SESSIONS", []):
            st = str(s.get("status") or "").lower().strip()
            if st in ("live", "active", "in_progress", "ongoing"):
                s["status"] = "ended"
    except Exception:
        pass

    record_telemetry(
        event_type="admin_close_stale_rooms",
        severity="info",
        message=f"Admin tarafından {closed_count} açık ders odası sonlandırıldı (status='ended').",
        user_id=_get_field(_admin, "id") or None,
        path="/api/v1/admin/actions/close-stale-rooms",
    )
    return {
        "ok": True,
        "closed_count": closed_count,
        "message": (
            f"{closed_count} açık ders odası başarıyla kapatıldı."
            if closed_count > 0
            else "Kapatılacak açık ders odası bulunamadı."
        ),
    }


@router.post("/actions/clear-warnings", status_code=status.HTTP_200_OK)
async def clear_warnings(
    db: Any = Depends(get_db),
    _admin: dict = Depends(require_admin),
):
    """system_telemetry tablosundaki warning ve critical uyarı kayıtlarını temizler."""
    cleared_count = clear_warning_telemetry(db)
    record_telemetry(
        event_type="clear_warnings",
        severity="info",
        message=f"Admin tarafından {cleared_count} uyarı kaydı temizlendi.",
        user_id=_get_field(_admin, "id") or None,
        path="/api/v1/admin/actions/clear-warnings",
    )
    return {
        "ok": True,
        "cleared_count": cleared_count,
        "risk_level": "LOW",
        "risk_score": "LOW",
        "message": (
            f"{cleared_count} uyarı kaydı temizlendi."
            if cleared_count > 0
            else "Temizlenecek aktif uyarı kaydı bulunamadı."
        ),
    }


QUOTA_MONITOR_PLAN_LIMITS: Dict[str, Dict[str, Any]] = {
    "basic": {"cards": 50, "ai_story": 1, "text": 1, "speaking": 1},
    "plus": {"cards": 500, "ai_story": 5, "text": 5, "speaking": 3},
    "pro": {"cards": "unlimited", "ai_story": "unlimited", "text": "unlimited", "speaking": "unlimited"},
}

_AI_ERROR_KEYWORDS = ("429", "401", "404", "503", "quota", "gemini")


def _resolve_monitor_plan_tier(user_row: Dict[str, Any]) -> str:
    role = str(user_row.get("role") or "user").lower().strip()
    sub_status = str(user_row.get("subscription_status") or "").lower().strip()
    plan_tier = str(user_row.get("plan_tier") or "").lower().strip()
    if role == "admin" or bool(user_row.get("is_pro")) or plan_tier == "pro" or sub_status in ("active", "trial"):
        return "pro"
    if plan_tier == "plus":
        return "plus"
    return "basic"


def _extract_error_status_code(event_type: str, message: str, metadata: Any) -> Optional[int]:
    if isinstance(metadata, dict):
        for k in ("status_code", "http_status", "code"):
            val = metadata.get(k)
            if isinstance(val, int) and val in (401, 403, 404, 429, 500, 502, 503, 504):
                return val
            if isinstance(val, str) and val.strip().isdigit():
                num = int(val.strip())
                if num in (401, 403, 404, 429, 500, 502, 503, 504):
                    return num
    blob = f"{event_type} {message}"
    for code in (429, 401, 404, 503):
        if str(code) in blob:
            return code
    return None


@router.get("/quota-monitor", status_code=status.HTTP_200_OK)
async def get_admin_quota_monitor(
    db: Any = Depends(get_db),
    _admin: dict = Depends(require_admin),
):
    """
    Yalnızca Admin: Günlük AI kota tüketim özeti, kullanıcı bazlı sayaçlar ve
    son 24 saatteki Gemini/kota hata kayıtlarını döner. Eksik tablo/sütunda asla 500 vermez.
    """
    now_utc = datetime.now(timezone.utc)
    today_str = date.today().isoformat()
    cutoff_24h = now_utc - timedelta(hours=24)

    total_users = 0
    total_ai_stories_today = 0
    total_custom_texts_today = 0
    total_speaking_sessions_today = 0
    users_at_limit = 0
    user_quotas: List[Dict[str, Any]] = []

    try:
        res = db.table("users").select("*").execute() if db is not None else None
        users_rows = (res.data if res and res.data else []) or []
        total_users = len(users_rows)

        for u in users_rows:
            uid = str(u.get("id") or "").strip()
            if not uid:
                continue
            tier = _resolve_monitor_plan_tier(u)
            limits = QUOTA_MONITOR_PLAN_LIMITS[tier]

            last_reset = str(u.get("last_quota_reset_date") or "").strip()
            is_reset_today = (not last_reset) or last_reset.startswith(today_str)

            try:
                stories_used = int(u.get("daily_ai_stories_used") or 0) if is_reset_today else 0
            except Exception:
                stories_used = 0
            try:
                texts_used = int(u.get("daily_custom_texts_used") or 0) if is_reset_today else 0
            except Exception:
                texts_used = 0
            try:
                speaking_used = int(u.get("daily_speaking_sessions_used") or 0) if is_reset_today else 0
            except Exception:
                speaking_used = 0

            # Eğer last_quota_reset_date farklı güne aitse ama DB sayaçları bugün değişmiş olabilir; yalnızca >0 olanları say
            if last_reset and not last_reset.startswith(today_str):
                stories_used = 0
                texts_used = 0
                speaking_used = 0

            total_ai_stories_today += max(0, stories_used)
            total_custom_texts_today += max(0, texts_used)
            total_speaking_sessions_today += max(0, speaking_used)

            is_at_limit = False
            is_near_limit = False
            if tier != "pro":
                story_lim = int(limits["ai_story"])
                text_lim = int(limits["text"])
                speak_lim = int(limits["speaking"])
                if stories_used >= story_lim or texts_used >= text_lim or speaking_used >= speak_lim:
                    is_at_limit = True
                    users_at_limit += 1
                elif stories_used > 0 or texts_used > 0 or speaking_used > 0:
                    is_near_limit = True

            total_used = stories_used + texts_used + speaking_used
            if total_used > 0 or is_at_limit or is_near_limit:
                user_quotas.append(
                    {
                        "user_id": uid,
                        "email": str(u.get("email") or u.get("username") or uid),
                        "username": str(u.get("username") or u.get("full_name") or ""),
                        "plan_tier": tier,
                        "daily_ai_stories_used": max(0, stories_used),
                        "daily_custom_texts_used": max(0, texts_used),
                        "daily_speaking_sessions_used": max(0, speaking_used),
                        "is_at_limit": is_at_limit,
                        "_sort_total": total_used,
                    }
                )

        user_quotas.sort(
            key=lambda row: (1 if row["is_at_limit"] else 0, row["_sort_total"]),
            reverse=True,
        )
        user_quotas = user_quotas[:50]
        for row in user_quotas:
            row.pop("_sort_total", None)
    except Exception:
        total_users = 0
        total_ai_stories_today = 0
        total_custom_texts_today = 0
        total_speaking_sessions_today = 0
        users_at_limit = 0
        user_quotas = []

    recent_ai_errors: List[Dict[str, Any]] = []
    try:
        telemetry_rows = fetch_recent_telemetry(db, hours=24) if db is not None else []
        for ev in telemetry_rows or []:
            ev_dt = _parse_dt(ev.get("created_at"))
            if ev_dt is not None and ev_dt < cutoff_24h:
                continue
            et_raw = str(ev.get("event_type") or "").strip()
            et_low = et_raw.lower()
            if et_low in ROUTINE_ADMIN_EVENTS:
                continue
            sev = str(ev.get("severity") or "info").lower().strip()
            msg = str(ev.get("message") or "").strip()
            blob_low = f"{et_low} {msg.lower()}"
            has_keyword = any(kw in blob_low for kw in _AI_ERROR_KEYWORDS)
            if sev in ("warning", "critical") or has_keyword:
                meta = ev.get("metadata") if isinstance(ev.get("metadata"), dict) else {}
                recent_ai_errors.append(
                    {
                        "id": str(ev.get("id") or f"err-{len(recent_ai_errors)}"),
                        "created_at": str(ev.get("created_at") or now_utc.isoformat()),
                        "severity": sev,
                        "event_type": et_raw or "AI_ERROR",
                        "message": msg or "AI / kota uyarısı kaydedildi.",
                        "status_code": _extract_error_status_code(et_raw, msg, meta),
                    }
                )
        recent_ai_errors.sort(key=lambda e: e["created_at"], reverse=True)
        recent_ai_errors = recent_ai_errors[:30]
    except Exception:
        recent_ai_errors = []

    return {
        "summary": {
            "total_users": total_users,
            "total_ai_stories_today": total_ai_stories_today,
            "total_custom_texts_today": total_custom_texts_today,
            "total_speaking_sessions_today": total_speaking_sessions_today,
            "users_at_limit": users_at_limit,
        },
        "plan_limits": QUOTA_MONITOR_PLAN_LIMITS,
        "user_quotas": user_quotas,
        "recent_ai_errors": recent_ai_errors,
        "generated_at": now_utc.isoformat(),
    }


@router.post("/quota-monitor/reset/{user_id}", status_code=status.HTTP_200_OK)
async def reset_user_daily_quota(
    user_id: str,
    db: Any = Depends(get_db),
    _admin: dict = Depends(require_admin),
):
    """
    Yalnızca Admin: Belirtilen kullanıcının günlük AI hikaye, dış metin ve speaking sayaçlarını 0'a çeker.
    """
    clean_uid = (user_id or "").strip()
    if not clean_uid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Geçerli bir user_id gereklidir.",
        )

    today_str = date.today().isoformat()
    reset_payload = {
        "daily_ai_stories_used": 0,
        "daily_custom_texts_used": 0,
        "daily_speaking_sessions_used": 0,
        "last_quota_reset_date": today_str,
    }
    minimal_reset_payload = {
        "daily_ai_stories_used": 0,
        "daily_custom_texts_used": 0,
        "daily_speaking_sessions_used": 0,
    }

    updated_primary = False
    if db is not None:
        for cand in (reset_payload, minimal_reset_payload):
            try:
                db.table("users").update(cand).eq("id", clean_uid).execute()
                updated_primary = True
                break
            except Exception:
                continue

    try:
        from app.services.quota_service import _local_quota_db

        _local_quota_db.table("users").update(reset_payload).eq("id", clean_uid).execute()
    except Exception:
        pass

    record_telemetry(
        event_type="admin_quota_reset",
        severity="info",
        message=f"Admin tarafından {clean_uid} kullanıcısının günlük AI kotaları sıfırlandı.",
        user_id=_get_field(_admin, "id") or None,
        path=f"/api/v1/admin/quota-monitor/reset/{clean_uid}",
        metadata={"target_user_id": clean_uid},
    )

    return {
        "ok": True,
        "user_id": clean_uid,
        "updated_primary": updated_primary,
        "daily_ai_stories_used": 0,
        "daily_custom_texts_used": 0,
        "daily_speaking_sessions_used": 0,
        "message": "Kullanıcının günlük AI kotaları başarıyla sıfırlandı.",
    }
