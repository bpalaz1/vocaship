import logging
import os
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.core.database import get_db, get_write_db
from app.core.local_db import LocalDatabaseClient
from app.api.v1.endpoints.auth import get_current_user
from app.api.v1.endpoints.wallet import (
    _insert_wallet_tx,
    _persist_wallet,
    _round_money,
    get_or_create_wallet,
)

logger = logging.getLogger("vocaship.referrals")
router = APIRouter()

_local_ref_db = LocalDatabaseClient()

REFERRAL_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
REFERRAL_INVITEE_DISCOUNT_RATE = 0.10  # 1 aylık PRO liste fiyatı üzerinden tek seferlik %10 indirim
REFERRAL_COMMISSION_RATE = 0.30        # İndirim sonrası 1 aylık net tutar üzerinden tek seferlik %30 komisyon
REFERRAL_HOLD_DAYS = 14                # İade/chargeback koruması için 14 gün locked bekleme
REFERRAL_LOCK_DAYS = REFERRAL_HOLD_DAYS
MIN_WITHDRAWAL_TRY = 300.0
MIN_WITHDRAWAL_USD = 20.0
MIN_WITHDRAWAL_EUR = 20.0
COMMISSION_RATES: Dict[str, float] = {
    "monthly": REFERRAL_COMMISSION_RATE,
    "yearly": REFERRAL_COMMISSION_RATE,
}
WITHDRAWAL_MIN_THRESHOLDS: Dict[str, float] = {
    "TRY": MIN_WITHDRAWAL_TRY,
    "USD": MIN_WITHDRAWAL_USD,
    "EUR": MIN_WITHDRAWAL_EUR,
}
DEFAULT_PRO_PRICES: Dict[str, Dict[str, float]] = {
    "TRY": {"monthly": 149.00, "yearly": 1099.00},
    "USD": {"monthly": 7.99, "yearly": 59.00},
    "EUR": {"monthly": 7.99, "yearly": 59.00},
}


def compute_referral_amounts(currency: str = "TRY") -> Dict[str, Any]:
    """
    Sabit 1 aylık PRO liste fiyatı üzerinden çift taraflı referans tutarlarını hesaplar:
    - Davet edilen tek seferlik indirim: monthly_list_price * 0.10 (TRY: 14.90, USD/EUR: 0.80)
    - İndirimli 1 aylık net taban: monthly_list_price - discount (TRY: 134.10, USD/EUR: 7.19)
    - Davet eden tek seferlik komisyon: net_monthly_base * 0.30 (TRY: 40.23, USD/EUR: 2.16)
    """
    norm_cur = str(currency or "TRY").strip().upper()
    if norm_cur not in DEFAULT_PRO_PRICES:
        norm_cur = "USD"
    monthly_list_price = float(DEFAULT_PRO_PRICES[norm_cur]["monthly"])
    discount_amount = _round_money(monthly_list_price * REFERRAL_INVITEE_DISCOUNT_RATE)
    net_monthly_base = _round_money(monthly_list_price - discount_amount)
    commission_amount = _round_money(net_monthly_base * REFERRAL_COMMISSION_RATE)
    return {
        "currency": norm_cur,
        "monthly_list_price": monthly_list_price,
        "discount_rate": REFERRAL_INVITEE_DISCOUNT_RATE,
        "discount_amount": discount_amount,
        "net_monthly_base": net_monthly_base,
        "commission_rate": REFERRAL_COMMISSION_RATE,
        "commission_amount": commission_amount,
    }

# Supabase tablo/sütun migrasyonu henüz uygulanmamış ortamlarda dahi kesintisiz çalışma için bellek yedeği
IN_MEMORY_REFERRAL_CODES: Dict[str, str] = {}  # user_id -> referral_code
IN_MEMORY_CODE_TO_USER: Dict[str, str] = {}  # UPPER(code) -> user_id
IN_MEMORY_REFERRALS: List[Dict[str, Any]] = []


class ReleaseLockedRequest(BaseModel):
    user_id: Optional[str] = None


class ReferralWithdrawRequest(BaseModel):
    user_id: str = Field(..., min_length=1)
    amount: Optional[float] = Field(default=None, gt=0)
    currency: str = Field(default="TRY")


def _parse_iso_dt(raw: Any) -> Optional[datetime]:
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


def _mask_display_name(raw_name: Optional[str]) -> str:
    clean = str(raw_name or "").strip()
    if not clean:
        return "V*** Ü."
    if "@" in clean:
        clean = clean.split("@", 1)[0]
    parts = [p for p in clean.split() if p]
    if len(parts) >= 2:
        first = parts[0]
        last = parts[-1]
        masked_first = f"{first[0]}***" if len(first) > 1 else f"{first}*"
        return f"{masked_first} {last[0].upper()}."
    token = parts[0]
    if len(token) <= 2:
        return f"{token[0]}***"
    return f"{token[:2]}***{token[-1]}"


def _generate_candidate_referral_code() -> str:
    # 8 karakterli benzersiz kod: "VCA-" + 4 kafa karıştırmayan alfanümerik karakter
    suffix = "".join(secrets.choice(REFERRAL_CODE_ALPHABET) for _ in range(4))
    return f"VCA-{suffix}"


def _lookup_user_by_id(db: Any, user_id: str) -> Optional[Dict[str, Any]]:
    clean_uid = str(user_id or "").strip()
    if not clean_uid:
        return None
    for client in (db, _local_ref_db):
        if client is None:
            continue
        try:
            res = client.table("users").select("*").eq("id", clean_uid).limit(1).execute()
            if res.data and len(res.data) > 0:
                return dict(res.data[0])
        except Exception:
            pass
    return None


def _lookup_user_by_referral_code(db: Any, ref_code: str) -> Optional[Dict[str, Any]]:
    clean_code = str(ref_code or "").strip().upper()
    if not clean_code:
        return None

    cached_uid = IN_MEMORY_CODE_TO_USER.get(clean_code)
    if cached_uid:
        row = _lookup_user_by_id(db, cached_uid)
        return row or {"id": cached_uid, "referral_code": clean_code}

    for client in (db, _local_ref_db):
        if client is None:
            continue
        try:
            res = client.table("users").select("*").eq("referral_code", clean_code).limit(1).execute()
            if res.data and len(res.data) > 0:
                u = dict(res.data[0])
                uid = str(u.get("id") or "").strip()
                if uid:
                    IN_MEMORY_REFERRAL_CODES[uid] = clean_code
                    IN_MEMORY_CODE_TO_USER[clean_code] = uid
                return u
        except Exception:
            pass
    return None


def _persist_user_referral_fields(db: Any, user_id: str, updates: Dict[str, Any]) -> None:
    clean_uid = str(user_id or "").strip()
    if not clean_uid or not updates:
        return
    write_db = get_write_db() or db
    for client in (write_db, _local_ref_db):
        if client is None:
            continue
        try:
            client.table("users").update(updates).eq("id", clean_uid).execute()
        except Exception as exc:
            logger.debug(f"[Referrals] users update notice for {clean_uid}: {exc}")


def ensure_user_referral_code(user_id: str, db: Any = None) -> str:
    """
    Kullanıcının referral_code değeri yoksa 8 karakterli benzersiz bir kod (VCA-XXXX) üretip kaydeder.
    """
    clean_uid = str(user_id or "").strip()
    if not clean_uid:
        raise ValueError("user_id zorunludur.")

    if clean_uid in IN_MEMORY_REFERRAL_CODES:
        return IN_MEMORY_REFERRAL_CODES[clean_uid]

    active_db = db if db is not None else get_db()
    user_row = _lookup_user_by_id(active_db, clean_uid)
    existing_code = str((user_row or {}).get("referral_code") or "").strip().upper()
    if existing_code:
        IN_MEMORY_REFERRAL_CODES[clean_uid] = existing_code
        IN_MEMORY_CODE_TO_USER[existing_code] = clean_uid
        return existing_code

    # Çakışmasız benzersiz 8 karakterli kod üret
    generated = ""
    for _ in range(12):
        candidate = _generate_candidate_referral_code()
        if candidate in IN_MEMORY_CODE_TO_USER:
            continue
        existing_owner = _lookup_user_by_referral_code(active_db, candidate)
        if not existing_owner:
            generated = candidate
            break
    if not generated:
        generated = f"VCA-{uuid.uuid4().hex[:4].upper()}"

    IN_MEMORY_REFERRAL_CODES[clean_uid] = generated
    IN_MEMORY_CODE_TO_USER[generated] = clean_uid
    _persist_user_referral_fields(active_db, clean_uid, {"referral_code": generated})
    return generated


def _load_referrals_rows(
    db: Any = None,
    referrer_id: Optional[str] = None,
    referred_user_id: Optional[str] = None,
    status_filter: Optional[str] = None,
) -> List[Dict[str, Any]]:
    merged: Dict[str, Dict[str, Any]] = {}

    # 1. Bellek yedeğinden yükle
    for row in IN_MEMORY_REFERRALS:
        if referrer_id and str(row.get("referrer_id") or "").lower() != referrer_id.lower():
            continue
        if referred_user_id and str(row.get("referred_user_id") or "").lower() != referred_user_id.lower():
            continue
        if status_filter and str(row.get("status") or "").lower() != status_filter.lower():
            continue
        rid = str(row.get("id") or "")
        if rid:
            merged[rid] = dict(row)

    # 2. Supabase referrals tablosundan yükle (varsa)
    active_db = db if db is not None else get_db()
    if active_db is not None:
        try:
            q = active_db.table("referrals").select("*")
            if referrer_id:
                q = q.eq("referrer_id", referrer_id)
            if referred_user_id:
                q = q.eq("referred_user_id", referred_user_id)
            if status_filter:
                q = q.eq("status", status_filter)
            res = q.limit(200).execute()
            for r in (res.data or []):
                rid = str(r.get("id") or "")
                if rid:
                    merged[rid] = dict(r)
        except Exception as exc:
            logger.debug(f"[Referrals] DB select fallback: {exc}")

    rows = list(merged.values())
    rows.sort(key=lambda x: str(x.get("created_at") or ""), reverse=True)
    return rows


def _upsert_referral_row(record: Dict[str, Any], db: Any = None, is_new: bool = False) -> Dict[str, Any]:
    row = dict(record)
    rid = str(row.get("id") or uuid.uuid4())
    row["id"] = rid

    # Bellek deposunu güncelle
    replaced = False
    for idx, existing in enumerate(IN_MEMORY_REFERRALS):
        if str(existing.get("id") or "") == rid:
            IN_MEMORY_REFERRALS[idx] = row
            replaced = True
            break
    if not replaced:
        IN_MEMORY_REFERRALS.insert(0, row)

    write_db = get_write_db() or db
    if write_db is not None:
        try:
            if is_new:
                write_db.table("referrals").insert(row).execute()
            else:
                update_payload = {k: v for k, v in row.items() if k != "id"}
                write_db.table("referrals").update(update_payload).eq("id", rid).execute()
        except Exception as exc:
            logger.debug(f"[Referrals] DB write fallback for {rid}: {exc}")

    return row


def attach_referral_on_register(
    new_user_id: str,
    new_user_display_name: str,
    ref_code: Optional[str],
    db: Any = None,
) -> Optional[Dict[str, Any]]:
    """
    Kayıt (register) sırasında opsiyonel ref_code geldiğinde:
    - Kendini davet etmeyi engeller (referrer_id != new_user_id).
    - users.referred_by alanına davet edenin id değerini yazar.
    - referrals tablosuna status = 'pending' kaydı açar.
    """
    clean_uid = str(new_user_id or "").strip()
    clean_code = str(ref_code or "").strip().upper()
    if not clean_uid or not clean_code:
        return None

    active_db = db if db is not None else get_db()
    referrer = _lookup_user_by_referral_code(active_db, clean_code)
    if not referrer:
        return None

    referrer_id = str(referrer.get("id") or "").strip()
    if not referrer_id or referrer_id.lower() == clean_uid.lower():
        return None

    # Aynı davet edilen kullanıcı için zaten kayıt varsa mükerrer oluşturma
    existing = _load_referrals_rows(active_db, referred_user_id=clean_uid)
    if existing:
        return existing[0]

    _persist_user_referral_fields(active_db, clean_uid, {"referred_by": referrer_id})

    now_iso = datetime.now(timezone.utc).isoformat()
    ref_record: Dict[str, Any] = {
        "id": str(uuid.uuid4()),
        "referrer_id": referrer_id,
        "referred_user_id": clean_uid,
        "referred_name": _mask_display_name(new_user_display_name),
        "referral_code": clean_code,
        "status": "pending",
        "plan_period": None,
        "gross_amount": 0.0,
        "commission_rate": 0.0,
        "commission_amount": 0.0,
        "currency": "TRY",
        "transaction_id": None,
        "created_at": now_iso,
        "converted_at": None,
        "unlock_at": None,
    }
    return _upsert_referral_row(ref_record, db=active_db, is_new=True)


def _normalize_ref_code(raw_code: Optional[str]) -> str:
    raw = str(raw_code or "").strip()
    if not raw:
        return ""
    import re
    m = re.search(r"[?&]ref=([A-Za-z0-9_-]+)", raw, re.IGNORECASE)
    if m:
        raw = m.group(1)
    return raw.strip().upper()


def validate_referral_code_for_user(
    user_id: str,
    ref_code: Optional[str],
    currency: str = "TRY",
    db: Any = None,
) -> Dict[str, Any]:
    """
    Ödeme öncesi davet kodunu salt okunur olarak doğrular ve indirim/komisyon önizlemesini döndürür:
    - Geçerli bir kullanıcıya ait olmalı
    - Kendini davet etme engeli (referrer_id != user_id)
    - Kullanıcı zaten PRO ise veya users.referred_by zaten başka bir davet edene bağlıysa reddeder
    """
    clean_uid = str(user_id or "").strip()
    clean_code = _normalize_ref_code(ref_code)
    if not clean_uid or not clean_code:
        return {
            "valid": False,
            "error": "INVALID_CODE",
            "message": "Geçersiz davet kodu.",
        }

    active_db = db if db is not None else get_db()
    user_row = _lookup_user_by_id(active_db, clean_uid) or {}

    if bool(user_row.get("is_pro")):
        return {
            "valid": False,
            "error": "ALREADY_PRO",
            "message": "Mevcut PRO üyeliklerde ilk ödeme davet indirimi uygulanmaz.",
        }

    referrer = _lookup_user_by_referral_code(active_db, clean_code)
    if not referrer:
        return {
            "valid": False,
            "error": "INVALID_CODE",
            "message": "Geçersiz davet kodu.",
        }

    referrer_id = str(referrer.get("id") or "").strip()
    if not referrer_id or referrer_id.lower() == clean_uid.lower():
        return {
            "valid": False,
            "error": "SELF_REFERRAL",
            "message": "Kendi davet kodunuzu kullanamazsınız.",
        }

    existing_referred_by = str(user_row.get("referred_by") or "").strip()
    existing_rows = _load_referrals_rows(active_db, referred_user_id=clean_uid)
    if any(
        str(r.get("status") or "").lower() in ("locked", "available", "paid", "reversed")
        for r in existing_rows
    ):
        return {
            "valid": False,
            "error": "ALREADY_USED",
            "message": "İlk PRO davet indirimi kullanıcı başına yalnızca 1 kez kullanılabilir.",
        }
    if existing_referred_by and existing_referred_by.lower() != referrer_id.lower():
        return {
            "valid": False,
            "error": "ALREADY_REFERRED",
            "message": "Hesabınız zaten bir davet kodu ile eşleştirilmiş.",
        }

    amounts = compute_referral_amounts(currency)
    return {
        "valid": True,
        "referral_code": clean_code,
        "referrer_id": referrer_id,
        "currency": amounts["currency"],
        "monthly_list_price": amounts["monthly_list_price"],
        "discount_amount": amounts["discount_amount"],
        "net_monthly_base": amounts["net_monthly_base"],
        "commission_preview": amounts["commission_amount"],
        "message": "Davet kodu doğrulandı!",
    }


def apply_referral_code_for_user(
    user_id: str,
    ref_code: Optional[str],
    display_name: str = "",
    currency: str = "TRY",
    db: Any = None,
) -> Dict[str, Any]:
    """
    Ödeme öncesi veya sırasında opsiyonel davet kodunu doğrular ve kullanıcıyla eşleştirir:
    - Kullanıcı zaten PRO ise veya daha önce başka bir davet edene bağlıysa reddeder.
    - Kendini davet etmeyi engeller (referrer_id == user_id).
    - Geçerli kodda users.referred_by yazar ve referrals tablosuna status='pending' açar.
    """
    clean_uid = str(user_id or "").strip()
    clean_code = _normalize_ref_code(ref_code)
    if not clean_uid or not clean_code:
        return {
            "ok": False,
            "error": "INVALID_CODE",
            "message": "Geçersiz davet kodu.",
        }

    active_db = db if db is not None else get_db()
    validation = validate_referral_code_for_user(
        user_id=clean_uid,
        ref_code=clean_code,
        currency=currency,
        db=active_db,
    )
    if not validation.get("valid"):
        return {
            "ok": False,
            "error": validation.get("error") or "INVALID_CODE",
            "message": validation.get("message") or "Geçersiz davet kodu.",
        }

    referrer_id = str(validation["referrer_id"])
    user_row = _lookup_user_by_id(active_db, clean_uid) or {}
    existing_rows = _load_referrals_rows(active_db, referred_user_id=clean_uid)
    if existing_rows:
        return {
            "ok": True,
            "valid": True,
            "applied": True,
            "already_linked": True,
            "referral_code": clean_code,
            "referrer_id": referrer_id,
            "currency": validation["currency"],
            "discount_amount": validation["discount_amount"],
            "net_monthly_base": validation["net_monthly_base"],
            "commission_preview": validation["commission_preview"],
            "message": "Davet kodu uygulandı!",
        }

    resolved_name = (
        display_name
        or str(user_row.get("full_name") or user_row.get("username") or "").strip()
        or "VocaShip Üyesi"
    )
    _persist_user_referral_fields(active_db, clean_uid, {"referred_by": referrer_id})

    now_iso = datetime.now(timezone.utc).isoformat()
    ref_record: Dict[str, Any] = {
        "id": str(uuid.uuid4()),
        "referrer_id": referrer_id,
        "referred_user_id": clean_uid,
        "referred_name": _mask_display_name(resolved_name),
        "referral_code": clean_code,
        "status": "pending",
        "plan_period": None,
        "gross_amount": 0.0,
        "commission_rate": REFERRAL_COMMISSION_RATE,
        "commission_amount": 0.0,
        "currency": validation["currency"],
        "transaction_id": None,
        "created_at": now_iso,
        "converted_at": None,
        "unlock_at": None,
    }
    _upsert_referral_row(ref_record, db=active_db, is_new=True)
    return {
        "ok": True,
        "valid": True,
        "applied": True,
        "referral_code": clean_code,
        "referrer_id": referrer_id,
        "currency": validation["currency"],
        "discount_amount": validation["discount_amount"],
        "net_monthly_base": validation["net_monthly_base"],
        "commission_preview": validation["commission_preview"],
        "message": "Davet kodu uygulandı!",
    }


def credit_referral_on_first_pro_payment(
    referred_user_id: str,
    plan_period: str = "monthly",
    gross_amount: Optional[float] = None,
    currency: str = "TRY",
    transaction_id: Optional[str] = None,
    db: Any = None,
) -> Optional[Dict[str, Any]]:
    """
    Davet edilen kullanıcının İLK başarılı PRO ödemesinde (aylık veya yıllık fark etmeksizin)
    sabit 1 aylık indirimli net tutar × %30 tek seferlik komisyon hesaplar:
    - TRY: 149.00 - 14.90 = 134.10 -> %30 = 40.23 TL
    - USD/EUR: 7.99 - 0.80 = 7.19 -> %30 = 2.16
    - Kaydı status = 'locked', unlock_at = NOW() + 14 gün olarak günceller.
    - Komisyon tutarını davet edenin user_wallets.locked_balance alanına ekler.
    """
    clean_uid = str(referred_user_id or "").strip()
    if not clean_uid:
        return None

    active_db = get_write_db() or db or get_db()
    rows = _load_referrals_rows(active_db, referred_user_id=clean_uid)

    # Eğer referrals kaydı yoksa ama users.referred_by alanı doluysa bir kez oluştur
    pending_row = next(
        (r for r in rows if str(r.get("status") or "").lower() == "pending"),
        None,
    )
    if pending_row is None:
        # Daha önce kilitlenmiş, serbest bırakılmış, ödenmiş veya iade edilmiş kayıt varsa tek seferlik kural gereği çık
        if any(
            str(r.get("status") or "").lower() in ("locked", "available", "paid", "reversed")
            for r in rows
        ):
            return None
        user_row = _lookup_user_by_id(active_db, clean_uid)
        ref_by = str((user_row or {}).get("referred_by") or "").strip()
        if not ref_by or ref_by.lower() == clean_uid.lower():
            return None
        pending_row = _upsert_referral_row(
            {
                "id": str(uuid.uuid4()),
                "referrer_id": ref_by,
                "referred_user_id": clean_uid,
                "referred_name": _mask_display_name(
                    (user_row or {}).get("full_name") or (user_row or {}).get("username")
                ),
                "referral_code": ensure_user_referral_code(ref_by, db=active_db),
                "status": "pending",
                "plan_period": None,
                "gross_amount": 0.0,
                "commission_rate": REFERRAL_COMMISSION_RATE,
                "commission_amount": 0.0,
                "currency": "TRY",
                "transaction_id": None,
                "created_at": datetime.now(timezone.utc).isoformat(),
                "converted_at": None,
                "unlock_at": None,
            },
            db=active_db,
            is_new=True,
        )

    referrer_id = str(pending_row.get("referrer_id") or "").strip()
    if not referrer_id or referrer_id.lower() == clean_uid.lower():
        return None

    norm_period = "yearly" if str(plan_period or "").strip().lower() == "yearly" else "monthly"
    amounts = compute_referral_amounts(currency)
    norm_currency = amounts["currency"]
    net_monthly_base = amounts["net_monthly_base"]
    rate = REFERRAL_COMMISSION_RATE
    commission_amount = amounts["commission_amount"]
    if commission_amount <= 0.0:
        return None

    now_utc = datetime.now(timezone.utc)
    unlock_at = (now_utc + timedelta(days=REFERRAL_HOLD_DAYS)).isoformat()

    updated_ref = _upsert_referral_row(
        {
            **pending_row,
            "status": "locked",
            "plan_period": norm_period,
            "gross_amount": net_monthly_base,
            "commission_rate": rate,
            "commission_amount": commission_amount,
            "currency": norm_currency,
            "transaction_id": transaction_id or pending_row.get("transaction_id"),
            "converted_at": now_utc.isoformat(),
            "unlock_at": unlock_at,
        },
        db=active_db,
        is_new=False,
    )

    # Davet edenin cüzdanında locked_balance artır (14 gün iade güvenlik kilidi)
    wallet = get_or_create_wallet(referrer_id, db=active_db, default_currency=norm_currency)
    wallet["locked_balance"] = _round_money(wallet["locked_balance"] + commission_amount)
    _persist_wallet(wallet, db=active_db)

    _insert_wallet_tx(
        {
            "id": str(uuid.uuid4()),
            "user_id": referrer_id,
            "tx_type": "instructor_earning",
            "amount": commission_amount,
            "currency": norm_currency,
            "status": "locked",
            "target_type": "referral_commission",
            "target_id": str(updated_ref["id"]),
            "provider": "referral",
            "reference_id": str(transaction_id or updated_ref["id"]),
            "description": f"Davet komisyonu (1 aylık net %30 • {norm_period}) - 14 gün iade koruması",
        },
        db=active_db,
    )

    return updated_ref


def cancel_referral_on_refund(
    referred_user_id: Optional[str] = None,
    transaction_id: Optional[str] = None,
    db: Any = None,
) -> Optional[Dict[str, Any]]:
    """
    İade / chargeback olayında status IN ('locked', 'available') olan referans kaydını:
    - status = 'reversed' yapar
    - davet edenin cüzdanındaki ilgili bakiyeden (locked_balance veya available_balance) komisyonu geri düşer.
    """
    clean_uid = str(referred_user_id or "").strip()
    clean_tx = str(transaction_id or "").strip()
    if not clean_uid and not clean_tx:
        return None

    active_db = get_write_db() or db or get_db()
    all_rows = _load_referrals_rows(
        active_db,
        referred_user_id=clean_uid or None,
    )
    eligible_rows = [
        r for r in all_rows if str(r.get("status") or "").lower() in ("locked", "available")
    ]

    target_row: Optional[Dict[str, Any]] = None
    if clean_tx:
        target_row = next(
            (r for r in eligible_rows if str(r.get("transaction_id") or "").strip() == clean_tx),
            None,
        )
    if target_row is None and clean_uid and eligible_rows:
        target_row = eligible_rows[0]

    if not target_row:
        return None

    prev_status = str(target_row.get("status") or "locked").lower()
    referrer_id = str(target_row.get("referrer_id") or "").strip()
    commission_amount = _round_money(target_row.get("commission_amount") or 0.0)
    currency = str(target_row.get("currency") or "TRY").strip().upper()

    reversed_row = _upsert_referral_row(
        {
            **target_row,
            "status": "reversed",
        },
        db=active_db,
        is_new=False,
    )

    if referrer_id and commission_amount > 0:
        wallet = get_or_create_wallet(referrer_id, db=active_db, default_currency=currency)
        if prev_status == "available":
            wallet["available_balance"] = max(
                0.0, _round_money(wallet["available_balance"] - commission_amount)
            )
        else:
            wallet["locked_balance"] = max(
                0.0, _round_money(wallet["locked_balance"] - commission_amount)
            )
        _persist_wallet(wallet, db=active_db)

    return reversed_row


def release_due_locked_referrals(
    db: Any = None,
    user_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    status = 'locked' ve unlock_at <= NOW() olan tüm referans kayıtlarını 'available' yapar;
    komisyon tutarını user_wallets.locked_balance'tan düşüp user_wallets.available_balance'a aktarır.
    """
    active_db = get_write_db() or db or get_db()
    now_utc = datetime.now(timezone.utc)
    locked_rows = _load_referrals_rows(
        active_db,
        referrer_id=user_id,
        status_filter="locked",
    )

    released_ids: List[str] = []
    released_total = 0.0

    for row in locked_rows:
        unlock_dt = _parse_iso_dt(row.get("unlock_at"))
        if unlock_dt is None or unlock_dt > now_utc:
            continue

        referrer_id = str(row.get("referrer_id") or "").strip()
        commission_amount = _round_money(row.get("commission_amount") or 0.0)
        currency = str(row.get("currency") or "TRY").strip().upper()

        _upsert_referral_row(
            {
                **row,
                "status": "available",
            },
            db=active_db,
            is_new=False,
        )

        if referrer_id and commission_amount > 0:
            wallet = get_or_create_wallet(referrer_id, db=active_db, default_currency=currency)
            wallet["locked_balance"] = max(
                0.0, _round_money(wallet["locked_balance"] - commission_amount)
            )
            wallet["available_balance"] = _round_money(
                wallet["available_balance"] + commission_amount
            )
            _persist_wallet(wallet, db=active_db)
            _insert_wallet_tx(
                {
                    "id": str(uuid.uuid4()),
                    "user_id": referrer_id,
                    "tx_type": "booking_release",
                    "amount": commission_amount,
                    "currency": currency,
                    "status": "completed",
                    "target_type": "referral_commission",
                    "target_id": str(row.get("id") or ""),
                    "provider": "referral",
                    "reference_id": str(row.get("id") or ""),
                    "description": "14 günlük koruma süresi dolan davet komisyonu kullanılabilir bakiyeye aktarıldı",
                },
                db=active_db,
            )

        released_ids.append(str(row.get("id") or ""))
        released_total = _round_money(released_total + commission_amount)

    return {
        "success": True,
        "released_count": len(released_ids),
        "released_total": released_total,
        "released_ids": released_ids,
    }


# =========================================================================
# REST ENDPOINT'LERİ (/api/v1/referrals/*)
# =========================================================================

@router.get("/summary", status_code=status.HTTP_200_OK)
def get_referral_summary(
    user_id: str = Query(..., min_length=1),
    currency: Optional[str] = Query(default=None),
    db: Any = Depends(get_db),
):
    clean_uid = str(user_id or "").strip()
    if not clean_uid:
        raise HTTPException(status_code=400, detail="user_id zorunludur.")

    # Vadesi dolmuş 14 günlük kilitli komisyonları anında çöz
    release_due_locked_referrals(db=db, user_id=clean_uid)

    referral_code = ensure_user_referral_code(clean_uid, db=db)

    default_cur = (currency or "TRY").strip().upper()
    if default_cur not in WITHDRAWAL_MIN_THRESHOLDS:
        default_cur = "TRY"

    wallet = get_or_create_wallet(clean_uid, db=db, default_currency=default_cur)
    active_currency = str(currency or wallet.get("currency") or "TRY").strip().upper()
    if active_currency not in WITHDRAWAL_MIN_THRESHOLDS:
        active_currency = "TRY"

    rows = _load_referrals_rows(db=db, referrer_id=clean_uid)

    pending_count = 0
    locked_total = 0.0
    available_from_refs = 0.0
    pending_total = 0.0

    formatted_items: List[Dict[str, Any]] = []
    for r in rows:
        st = str(r.get("status") or "pending").strip().lower()
        amt = _round_money(r.get("commission_amount") or 0.0)
        if st == "pending":
            pending_count += 1
            pending_total = _round_money(pending_total + amt)
        elif st == "locked":
            locked_total = _round_money(locked_total + amt)
        elif st == "available":
            available_from_refs = _round_money(available_from_refs + amt)

        formatted_items.append(
            {
                "id": str(r.get("id") or ""),
                "referred_name": _mask_display_name(r.get("referred_name")),
                "created_at": r.get("created_at"),
                "converted_at": r.get("converted_at"),
                "plan_period": r.get("plan_period"),
                "commission_rate": float(r.get("commission_rate") or 0.0),
                "commission_amount": amt,
                "currency": str(r.get("currency") or active_currency).upper(),
                "status": st,
                "unlock_at": r.get("unlock_at"),
            }
        )

    min_threshold = WITHDRAWAL_MIN_THRESHOLDS.get(active_currency, 300.0)
    wallet_available = _round_money(wallet.get("available_balance") or 0.0)
    effective_available = max(wallet_available, available_from_refs)
    can_withdraw = effective_available >= min_threshold
    remaining_to_withdraw = max(0.0, _round_money(min_threshold - effective_available))

    return {
        "user_id": clean_uid,
        "referral_code": referral_code,
        "total_invited": len(rows),
        "pending_count": pending_count,
        "pending_amount": pending_total,
        "locked_amount": locked_total,
        "available_amount": effective_available,
        "wallet_available_balance": wallet_available,
        "wallet_locked_balance": _round_money(wallet.get("locked_balance") or 0.0),
        "currency": active_currency,
        "min_withdrawal_threshold": min_threshold,
        "thresholds": WITHDRAWAL_MIN_THRESHOLDS,
        "can_withdraw": can_withdraw,
        "remaining_to_withdraw": remaining_to_withdraw,
        "invitee_discount_rate": REFERRAL_INVITEE_DISCOUNT_RATE,
        "commission_rate": REFERRAL_COMMISSION_RATE,
        "commission_rates": COMMISSION_RATES,
        "reward_preview": compute_referral_amounts(active_currency),
        "lock_days": REFERRAL_HOLD_DAYS,
        "referrals": formatted_items,
    }


class ValidateReferralCodeRequest(BaseModel):
    user_id: Optional[str] = None
    ref_code: str = Field(..., min_length=2, max_length=64)
    currency: str = Field(default="TRY")


@router.post("/validate", status_code=status.HTTP_200_OK)
def validate_referral_code_endpoint(
    payload: ValidateReferralCodeRequest,
    db: Any = Depends(get_db),
):
    """
    Davet kodunu doğrular ve davet edilen için 1 aylık %10 indirim ile
    davet eden için indirimli 1 aylık %30 komisyon önizlemesini döndürür.
    """
    uid = str(payload.user_id or "").strip()
    if not uid:
        raise HTTPException(status_code=400, detail="user_id zorunludur.")
    result = validate_referral_code_for_user(
        user_id=uid,
        ref_code=payload.ref_code,
        currency=payload.currency,
        db=db,
    )
    if not result.get("valid"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error": result.get("error") or "INVALID_CODE",
                "message": result.get("message") or "Geçersiz davet kodu.",
            },
        )
    return result


class ApplyReferralCodeRequest(BaseModel):
    ref_code: str = Field(..., min_length=2, max_length=64)
    currency: str = Field(default="TRY")


@router.post("/apply-code", status_code=status.HTTP_200_OK)
def apply_referral_code_endpoint(
    payload: ApplyReferralCodeRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Any = Depends(get_db),
):
    """
    Checkout penceresindeki 'Davet kodunuz var mı?' alanından girilen kodu doğrular
    ve kullanıcıda henüz referred_by yoksa güvenli şekilde eşleştirir.
    """
    auth_uid = str(current_user.get("id") or "").strip()
    if not auth_uid:
        raise HTTPException(status_code=401, detail="Oturum doğrulanamadı.")
    display_name = str(current_user.get("full_name") or current_user.get("username") or "").strip()
    result = apply_referral_code_for_user(
        user_id=auth_uid,
        ref_code=payload.ref_code,
        display_name=display_name,
        currency=payload.currency,
        db=db,
    )
    if not result.get("ok"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error": result.get("error") or "INVALID_CODE",
                "message": result.get("message") or "Geçersiz davet kodu.",
            },
        )
    return result


@router.post("/release-locked", status_code=status.HTTP_200_OK)
def release_locked_referrals_endpoint(
    payload: Optional[ReleaseLockedRequest] = None,
    db: Any = Depends(get_db),
):
    uid = payload.user_id.strip() if (payload and payload.user_id) else None
    return release_due_locked_referrals(db=db, user_id=uid)


@router.post("/withdraw", status_code=status.HTTP_200_OK)
def withdraw_referral_earnings(
    payload: ReferralWithdrawRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Any = Depends(get_db),
):
    auth_uid = str(current_user.get("id") or "").strip()
    req_uid = payload.user_id.strip()
    is_admin = str(current_user.get("role") or "").strip().lower() == "admin"
    if req_uid and auth_uid and req_uid.lower() != auth_uid.lower() and not is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Başka bir kullanıcı adına çekim talebi oluşturulamaz.",
        )
    clean_uid = req_uid if (is_admin and req_uid) else auth_uid
    if not clean_uid:
        raise HTTPException(status_code=400, detail="user_id zorunludur.")

    # Önce süresi dolan kilitli komisyonları çöz
    release_due_locked_referrals(db=db, user_id=clean_uid)

    currency = str(payload.currency or "TRY").strip().upper()
    if currency not in WITHDRAWAL_MIN_THRESHOLDS:
        raise HTTPException(
            status_code=400,
            detail="Desteklenmeyen para birimi. Lütfen TRY, USD veya EUR seçin.",
        )

    min_threshold = WITHDRAWAL_MIN_THRESHOLDS[currency]
    wallet = get_or_create_wallet(clean_uid, db=db, default_currency=currency)
    available = _round_money(wallet.get("available_balance") or 0.0)
    requested_amount = _round_money(payload.amount if payload.amount is not None else available)

    if requested_amount < min_threshold or available < min_threshold:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Alt limitin altındaki bakiyenizi PRO üyelik veya bilet alımında kullanabilirsiniz.",
        )

    if requested_amount > available:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Talep edilen tutar kullanılabilir bakiyenizden yüksek olamaz.",
        )

    # Mevcut payout_profiles kaydını kontrol et (varsa hedef bilgisini açıklamaya ekle)
    payout_note = "Banka / Hakediş Hesabı"
    active_db = get_write_db() or db or get_db()
    if active_db is not None:
        try:
            prof_res = (
                active_db.table("payout_profiles")
                .select("payout_method, country_code, iban, payout_email")
                .eq("user_id", clean_uid)
                .limit(1)
                .execute()
            )
            if prof_res.data and len(prof_res.data) > 0:
                prof = prof_res.data[0]
                method = str(prof.get("payout_method") or "tr_iban")
                payout_note = f"{method} ({prof.get('country_code') or 'TR'})"
        except Exception:
            pass

    wallet["available_balance"] = _round_money(available - requested_amount)
    updated_wallet = _persist_wallet(wallet, db=active_db)

    tx = _insert_wallet_tx(
        {
            "id": str(uuid.uuid4()),
            "user_id": clean_uid,
            "tx_type": "payout_withdrawal",
            "amount": requested_amount,
            "currency": currency,
            "status": "pending",
            "target_type": "referral_withdrawal",
            "target_id": clean_uid,
            "provider": "payout",
            "reference_id": f"ref_wd_{uuid.uuid4().hex[:10]}",
            "description": f"Referans kazancı çekim talebi ({payout_note})",
        },
        db=active_db,
    )

    return {
        "success": True,
        "user_id": clean_uid,
        "amount": requested_amount,
        "currency": currency,
        "wallet": updated_wallet,
        "transaction": tx,
        "message": "Çekim talebiniz alındı. Hakediş profilinizdeki hesaba işleme alınacaktır.",
    }
