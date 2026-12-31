import os
import uuid
import jwt
import threading
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Literal, Optional, Set
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field

from app.core.database import get_db
from app.core.runtime_guard import runtime_guard
from app.api.v1.endpoints.admin import require_admin, ADMIN_EMAIL
from app.services.telemetry_service import record_telemetry

router = APIRouter()
admin_reports_router = APIRouter()

ReportCategory = Literal[
    "audio_disruption",
    "off_topic",
    "disrespect",
    "spam",
    "harassment",
    "inappropriate_media",
    "other",
]
ReportSeverity = Literal["low", "medium", "critical"]
ReportStatus = Literal["pending", "warned", "cooldown_24h", "banned", "dismissed"]
ModerationAction = Literal["dismiss", "warn", "cooldown_24h", "ban"]

CATEGORY_SEVERITY_MAP: Dict[str, ReportSeverity] = {
    "harassment": "critical",
    "inappropriate_media": "critical",
    "disrespect": "medium",
    "spam": "medium",
    "audio_disruption": "low",
    "off_topic": "low",
    "other": "low",
}

ACTION_TO_STATUS: Dict[str, ReportStatus] = {
    "dismiss": "dismissed",
    "warn": "warned",
    "cooldown_24h": "cooldown_24h",
    "ban": "banned",
}

# Fallback in-memory stores (used cleanly if Supabase table/column isn't migrated yet)
_STORE_LOCK = threading.Lock()
_MEMORY_REPORTS: List[Dict[str, Any]] = []
_MEMORY_EVENT_COOLDOWNS: Dict[str, str] = {}  # user_id -> ISO UTC expiry timestamp


def _resolve_jwt_secret() -> str:
    raw = (os.getenv("JWT_SECRET_KEY") or "").strip()
    if raw:
        return raw
    return "dev-only-jwt-secret-change-in-production"


def _parse_iso_utc(raw: Any) -> Optional[datetime]:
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


def _try_extract_claims(request: Request) -> Dict[str, Any]:
    auth_header = request.headers.get("Authorization") or ""
    if not auth_header.startswith("Bearer "):
        return {}
    token = auth_header.split(" ", 1)[1].strip()
    if not token:
        return {}
    try:
        return jwt.decode(token, _resolve_jwt_secret(), algorithms=["HS256"]) or {}
    except Exception:
        return {}


def _is_valid_uuid(val: Optional[str]) -> bool:
    if not val:
        return False
    try:
        uuid.UUID(str(val).strip())
        return True
    except Exception:
        return False


def _is_fallback_db(db: Any) -> bool:
    return db is None or type(db).__name__ in ("FallbackDB", "FallbackDatabaseClient")


def resolve_severity(category: str) -> ReportSeverity:
    return CATEGORY_SEVERITY_MAP.get((category or "").strip().lower(), "low")


def set_event_cooldown_24h(db: Any, user_id: str) -> str:
    """Kullanıcının yalnızca canlı etkinliklere katılımını 24 saat dondurur."""
    clean_uid = (user_id or "").strip()
    until_dt = datetime.now(timezone.utc) + timedelta(hours=24)
    until_iso = until_dt.isoformat()
    if not clean_uid:
        return until_iso
    with _STORE_LOCK:
        _MEMORY_EVENT_COOLDOWNS[clean_uid] = until_iso
    if not _is_fallback_db(db) and _is_valid_uuid(clean_uid):
        try:
            db.table("users").update({"events_cooldown_until": until_iso}).eq("id", clean_uid).execute()
        except Exception:
            pass
    return until_iso


def get_event_cooldown_remaining_minutes(db: Any, user_id: Optional[str]) -> int:
    """Kullanıcı canlı etkinlikler için 24 saatlik geçici dondurma altındaysa kalan dakikayı döndürür."""
    clean_uid = (user_id or "").strip()
    if not clean_uid:
        return 0
    now = datetime.now(timezone.utc)

    with _STORE_LOCK:
        mem_iso = _MEMORY_EVENT_COOLDOWNS.get(clean_uid)
    if mem_iso:
        mem_dt = _parse_iso_utc(mem_iso)
        if mem_dt and mem_dt > now:
            return max(1, int((mem_dt - now).total_seconds() / 60) + 1)

    if not _is_fallback_db(db) and _is_valid_uuid(clean_uid):
        try:
            res = db.table("users").select("events_cooldown_until").eq("id", clean_uid).limit(1).execute()
            rows = res.data or []
            if rows:
                until_dt = _parse_iso_utc(rows[0].get("events_cooldown_until"))
                if until_dt and until_dt > now:
                    with _STORE_LOCK:
                        _MEMORY_EVENT_COOLDOWNS[clean_uid] = until_dt.isoformat()
                    return max(1, int((until_dt - now).total_seconds() / 60) + 1)
        except Exception:
            pass

    return 0


class CreateReportPayload(BaseModel):
    event_id: Optional[str] = None
    reporter_id: Optional[str] = None
    reporter_email: Optional[str] = None
    reported_user_id: Optional[str] = None
    reported_user_email: Optional[str] = None
    category: ReportCategory = "other"
    details: Optional[str] = Field(default=None, max_length=1000)


class ReportActionPayload(BaseModel):
    action: ModerationAction
    admin_note: Optional[str] = Field(default=None, max_length=500)


def _lookup_user_emails(db: Any, user_ids: Set[str]) -> Dict[str, str]:
    valid_ids = [uid for uid in user_ids if _is_valid_uuid(uid)]
    if not valid_ids or _is_fallback_db(db):
        return {}
    out: Dict[str, str] = {}
    try:
        res = db.table("users").select("id, email").in_("id", valid_ids).execute()
        for row in res.data or []:
            rid = str(row.get("id") or "").strip()
            rem = str(row.get("email") or "").strip()
            if rid and rem:
                out[rid] = rem
    except Exception:
        pass
    return out


def _lookup_event_titles(db: Any, event_ids: Set[str]) -> Dict[str, str]:
    clean_ids = [eid for eid in event_ids if eid and eid.strip()]
    if not clean_ids or _is_fallback_db(db):
        return {}
    out: Dict[str, str] = {}
    try:
        res = db.table("events").select("id, title").in_("id", clean_ids).execute()
        for row in res.data or []:
            eid = str(row.get("id") or "").strip()
            title = str(row.get("title") or "").strip()
            if eid and title:
                out[eid] = title
    except Exception:
        pass
    return out


def _fetch_all_reports(db: Any) -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    if not _is_fallback_db(db):
        try:
            res = (
                db.table("content_reports")
                .select("*")
                .order("created_at", desc=True)
                .limit(300)
                .execute()
            )
            if isinstance(res.data, list):
                rows.extend(res.data)
        except Exception:
            pass

    existing_ids = {str(r.get("id") or "") for r in rows}
    with _STORE_LOCK:
        for mr in _MEMORY_REPORTS:
            if str(mr.get("id") or "") not in existing_ids:
                rows.append(dict(mr))

    rows.sort(key=lambda r: str(r.get("created_at") or ""), reverse=True)
    return rows


@router.post("", status_code=status.HTTP_201_CREATED)
@router.post("/", status_code=status.HTTP_201_CREATED, include_in_schema=False)
async def submit_content_report(
    request: Request,
    payload: CreateReportPayload,
    db: Any = Depends(get_db),
):
    """Canlı kulüp/etkinlik odasından gelen kategorize raporu kaydeder."""
    claims = _try_extract_claims(request)
    jwt_uid = str(claims.get("sub") or "").strip() or None
    jwt_email = str(claims.get("email") or "").strip() or None

    reporter_id = jwt_uid or (payload.reporter_id.strip() if payload.reporter_id else None)
    reporter_email = jwt_email or (payload.reporter_email.strip() if payload.reporter_email else None)
    reported_user_id = payload.reported_user_id.strip() if payload.reported_user_id else None
    reported_user_email = payload.reported_user_email.strip() if payload.reported_user_email else None

    # Eksik e-posta bilgilerini güvenli şekilde users tablosundan tamamla
    ids_to_lookup = {u for u in (reporter_id, reported_user_id) if u}
    email_map = _lookup_user_emails(db, ids_to_lookup)
    if reporter_id and not reporter_email:
        reporter_email = email_map.get(reporter_id)
    if reported_user_id and not reported_user_email:
        reported_user_email = email_map.get(reported_user_id)

    severity = resolve_severity(payload.category)
    report_id = str(uuid.uuid4())
    now_iso = datetime.now(timezone.utc).isoformat()

    row: Dict[str, Any] = {
        "id": report_id,
        "event_id": (payload.event_id or "").strip() or None,
        "reporter_id": reporter_id if _is_valid_uuid(reporter_id) else None,
        "reporter_email": reporter_email,
        "reported_user_id": reported_user_id if _is_valid_uuid(reported_user_id) else None,
        "reported_user_email": reported_user_email,
        "category": payload.category,
        "severity": severity,
        "details": (payload.details or "").strip() or None,
        "status": "pending",
        "admin_note": None,
        "created_at": now_iso,
    }

    stored_in_db = False
    if not _is_fallback_db(db):
        try:
            res = db.table("content_reports").insert(row).execute()
            if res.data and len(res.data) > 0:
                row = dict(res.data[0])
                stored_in_db = True
        except Exception:
            stored_in_db = False

    if not stored_in_db:
        # Fallback: bellek içi saklama (migration öncesi kesintisiz çalışsın)
        mem_row = dict(row)
        if reporter_id and not mem_row.get("reporter_id"):
            mem_row["reporter_id"] = reporter_id
        if reported_user_id and not mem_row.get("reported_user_id"):
            mem_row["reported_user_id"] = reported_user_id
        with _STORE_LOCK:
            _MEMORY_REPORTS.insert(0, mem_row)
            if len(_MEMORY_REPORTS) > 500:
                _MEMORY_REPORTS.pop()

    try:
        record_telemetry(
            event_type="content_report_submitted",
            severity="critical" if severity == "critical" else "warning",
            message=(
                f"Yeni moderasyon raporu ({payload.category} / {severity})"
                f" — oda={row.get('event_id') or '-'}"
            ),
            user_id=reporter_id,
            path="/api/v1/reports",
            metadata={
                "report_id": str(row.get("id") or report_id),
                "category": payload.category,
                "severity": severity,
                "reported_user_id": reported_user_id,
            },
        )
    except Exception:
        pass

    return {
        "ok": True,
        "id": str(row.get("id") or report_id),
        "severity": severity,
        "status": "pending",
        "stored_in_db": stored_in_db,
        "message": "Raporunuz incelenmek üzere ekibimize iletildi.",
    }


@admin_reports_router.get("/reports", status_code=status.HTTP_200_OK)
async def list_admin_reports(
    status_filter: Optional[str] = None,
    db: Any = Depends(get_db),
    _admin: dict = Depends(require_admin),
):
    """Yalnızca Admin: Rapor kuyruğunu ve iki otomatik tekrar sayacını döndürür."""
    all_rows = _fetch_all_reports(db)
    now_utc = datetime.now(timezone.utc)
    cutoff_24h = now_utc - timedelta(hours=24)

    # reported_user_id -> farklı reporter anahtarları seti
    distinct_reporters_by_target: Dict[str, Set[str]] = {}
    # reporter anahtarı -> son 24 saatteki rapor sayısı
    reporter_count_24h_map: Dict[str, int] = {}

    user_ids: Set[str] = set()
    event_ids: Set[str] = set()

    for r in all_rows:
        rep_uid = str(r.get("reporter_id") or "").strip()
        rep_email = str(r.get("reporter_email") or "").strip().lower()
        tgt_uid = str(r.get("reported_user_id") or "").strip()
        ev_id = str(r.get("event_id") or "").strip()

        if rep_uid:
            user_ids.add(rep_uid)
        if tgt_uid:
            user_ids.add(tgt_uid)
        if ev_id:
            event_ids.add(ev_id)

        reporter_key = rep_uid or rep_email or f"anon:{r.get('id')}"
        if tgt_uid:
            distinct_reporters_by_target.setdefault(tgt_uid, set()).add(reporter_key)

        created_dt = _parse_iso_utc(r.get("created_at"))
        if created_dt and created_dt >= cutoff_24h and (rep_uid or rep_email):
            rk = rep_uid or rep_email
            reporter_count_24h_map[rk] = reporter_count_24h_map.get(rk, 0) + 1

    email_map = _lookup_user_emails(db, user_ids)
    event_title_map = _lookup_event_titles(db, event_ids)

    summary = {
        "total": len(all_rows),
        "pending": 0,
        "critical": 0,
        "warned": 0,
        "cooldown_24h": 0,
        "banned": 0,
        "dismissed": 0,
    }

    enriched: List[Dict[str, Any]] = []
    clean_filter = (status_filter or "").strip().lower()

    for r in all_rows:
        st = str(r.get("status") or "pending").strip().lower()
        sev = str(r.get("severity") or resolve_severity(str(r.get("category") or ""))).strip().lower()
        if st in summary:
            summary[st] += 1
        if sev == "critical" and st == "pending":
            summary["critical"] += 1

        if clean_filter and clean_filter != "all":
            if clean_filter == "critical":
                if sev != "critical":
                    continue
            elif st != clean_filter:
                continue

        rep_uid = str(r.get("reporter_id") or "").strip()
        rep_email = str(r.get("reporter_email") or "").strip() or email_map.get(rep_uid) or ""
        tgt_uid = str(r.get("reported_user_id") or "").strip()
        tgt_email = str(r.get("reported_user_email") or "").strip() or email_map.get(tgt_uid) or ""
        ev_id = str(r.get("event_id") or "").strip()
        rk = rep_uid or rep_email.lower()

        enriched.append(
            {
                "id": str(r.get("id") or ""),
                "event_id": ev_id or None,
                "event_title": event_title_map.get(ev_id) or ev_id or "Genel",
                "reporter_id": rep_uid or None,
                "reporter_email": rep_email or None,
                "reported_user_id": tgt_uid or None,
                "reported_user_email": tgt_email or None,
                "category": str(r.get("category") or "other"),
                "severity": sev,
                "details": r.get("details"),
                "status": st,
                "admin_note": r.get("admin_note"),
                "created_at": str(r.get("created_at") or ""),
                "reported_count": len(distinct_reporters_by_target.get(tgt_uid, set())) if tgt_uid else 0,
                "reporter_count_24h": reporter_count_24h_map.get(rk, 0) if rk else 0,
            }
        )

    return {
        "summary": summary,
        "items": enriched,
        "generated_at": now_utc.isoformat(),
    }


@admin_reports_router.patch("/reports/{report_id}/action", status_code=status.HTTP_200_OK)
async def apply_report_action(
    report_id: str,
    payload: ReportActionPayload,
    db: Any = Depends(get_db),
    admin_user: dict = Depends(require_admin),
):
    """
    Yalnızca Admin: Seçilen kademeli yaptırımı rapora (ve gerekiyorsa hedef kullanıcıya) uygular:
    - dismiss: Raporu kapat
    - warn: Uyarı kaydı düş
    - cooldown_24h: Canlı etkinlik katılımını 24 saat dondur (kelime/okuma açık kalır)
    - ban: Kalıcı hesap askıya alma
    """
    clean_id = (report_id or "").strip()
    if not clean_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Geçersiz report_id.")

    target_row: Optional[Dict[str, Any]] = None
    if not _is_fallback_db(db) and _is_valid_uuid(clean_id):
        try:
            res = db.table("content_reports").select("*").eq("id", clean_id).limit(1).execute()
            if res.data and len(res.data) > 0:
                target_row = dict(res.data[0])
        except Exception:
            target_row = None

    if target_row is None:
        with _STORE_LOCK:
            for mr in _MEMORY_REPORTS:
                if str(mr.get("id") or "") == clean_id:
                    target_row = dict(mr)
                    break

    if target_row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rapor bulunamadı.")

    action = payload.action
    new_status = ACTION_TO_STATUS[action]
    reported_uid = str(target_row.get("reported_user_id") or "").strip()
    reported_email = str(target_row.get("reported_user_email") or "").strip().lower()
    admin_uid = str(admin_user.get("id") or "").strip()
    clean_note = (payload.admin_note or "").strip() or None

    if action == "ban" and reported_uid:
        if reported_uid == admin_uid or reported_email == ADMIN_EMAIL:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Sistem yöneticisi hesabı askıya alınamaz.",
            )

    cooldown_until: Optional[str] = None
    if action == "cooldown_24h" and reported_uid:
        cooldown_until = set_event_cooldown_24h(db, reported_uid)
    elif action == "ban" and reported_uid:
        runtime_guard.suspend_user(reported_uid, db=db)

    updates: Dict[str, Any] = {"status": new_status}
    if clean_note is not None:
        updates["admin_note"] = clean_note

    if not _is_fallback_db(db) and _is_valid_uuid(clean_id):
        try:
            db.table("content_reports").update(updates).eq("id", clean_id).execute()
        except Exception:
            pass

    with _STORE_LOCK:
        for mr in _MEMORY_REPORTS:
            if str(mr.get("id") or "") == clean_id:
                mr.update(updates)
                break

    try:
        record_telemetry(
            event_type=f"admin_report_{action}",
            severity="critical" if action == "ban" else "warning" if action in ("warn", "cooldown_24h") else "info",
            message=(
                f"Moderasyon kararı: report={clean_id}, action={action}, "
                f"target_user={reported_uid or reported_email or '-'}"
            ),
            user_id=reported_uid or None,
            path=f"/api/v1/admin/reports/{clean_id}/action",
            metadata={
                "report_id": clean_id,
                "action": action,
                "status": new_status,
                "admin_note": clean_note,
                "cooldown_until": cooldown_until,
            },
        )
    except Exception:
        pass

    return {
        "ok": True,
        "id": clean_id,
        "action": action,
        "status": new_status,
        "admin_note": clean_note,
        "cooldown_until": cooldown_until,
    }
