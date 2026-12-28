import json
import logging
import os
import re
import threading
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field

from app.core.database import get_db, get_write_db
from app.api.v1.endpoints.auth import get_current_user, require_sandbox_or_admin
from app.services import payment_service
from app.services.classroom_service import IN_MEMORY_SESSION_ATTENDEES
from app.services.event_service import fetch_event_attendee_stats

logger = logging.getLogger("vocaship.wallet")
router = APIRouter()

# Bellek içi yedek depolar (uzak DB tablosu henüz oluşturulmamışsa bile kesintisiz çalışır)
IN_MEMORY_WALLETS: Dict[str, Dict[str, Any]] = {}
IN_MEMORY_WALLET_TXS: List[Dict[str, Any]] = []
# Aynı süreçte eşzamanlı frontend confirm + Paddle webhook çağrılarını serileştirir
_PADDLE_TOPUP_LOCK = threading.Lock()
_WITHDRAW_LOCK = threading.Lock()
MIN_WITHDRAWAL_BY_CURRENCY: Dict[str, float] = {
    "TRY": 300.0,
    "USD": 20.0,
    "EUR": 20.0,
}


class WalletWithdrawRequest(BaseModel):
    user_id: str = Field(..., min_length=1)
    currency: Literal["TRY", "USD", "EUR"] = Field(default="TRY")
    amount: float = Field(..., gt=0, le=1000000)
    account_holder: str = Field(..., min_length=2, max_length=160)
    iban_or_account: str = Field(..., min_length=6, max_length=64)
    national_id: Optional[str] = Field(default=None, max_length=20)


# =========================================================================
# PYDANTIC ŞEMALARI
# =========================================================================
class WalletTopUpRequest(BaseModel):
    user_id: str = Field(..., min_length=1)
    amount: float = Field(..., gt=0, le=100000)
    currency: str = Field(default="TRY")
    provider: str = Field(default="sandbox")
    card_last4: Optional[str] = Field(default=None)


class WalletBookRequest(BaseModel):
    user_id: str = Field(..., min_length=1)
    target_type: Literal["classroom", "event"]
    target_id: str = Field(..., min_length=1)
    amount: float = Field(..., gt=0)
    currency: str = Field(default="TRY")
    session_id: Optional[str] = Field(default=None)
    payment_choice: Optional[str] = Field(default="per_session")


class WalletEscrowActionRequest(BaseModel):
    target_type: Literal["classroom", "event"]
    target_id: str = Field(..., min_length=1)
    host_id: Optional[str] = Field(default=None)
    session_id: Optional[str] = Field(default=None)
    reason: Optional[str] = Field(default=None)


class WalletPurchaseProRequest(BaseModel):
    user_id: str = Field(..., min_length=1)
    plan_period: Literal["monthly", "yearly"] = Field(default="monthly")
    amount: float = Field(..., gt=0, le=100000)
    currency: str = Field(default="TRY")
    ref_code: Optional[str] = Field(default=None, max_length=64)


class WalletPaddleSessionRequest(BaseModel):
    user_id: str = Field(..., min_length=1)
    amount: float = Field(..., gt=0, le=100000)
    currency: Literal["USD", "EUR"] = Field(default="USD")
    email: Optional[str] = Field(default=None)


class WalletPaddleConfirmRequest(BaseModel):
    user_id: str = Field(..., min_length=1)
    transaction_id: str = Field(..., min_length=1)


_CACHED_PADDLE_WALLET_PRODUCT_ID: Optional[str] = None


ALLOWED_WALLET_TX_TYPES = {
    "top_up",
    "booking_lock",
    "booking_release",
    "booking_refund",
    "instructor_earning",
    "payout_withdrawal",
    "subscription_payment",
}


# =========================================================================
# İÇ YARDIMCI FONKSİYONLAR (SUPABASE + BELLEK YEDEĞİ)
# =========================================================================
def _round_money(val: Any) -> float:
    try:
        return round(float(val or 0.0), 2)
    except Exception:
        return 0.0


def _normalize_wallet_row(row: Dict[str, Any], user_id: str, default_currency: str = "TRY") -> Dict[str, Any]:
    now_iso = datetime.now(timezone.utc).isoformat()
    return {
        "user_id": str(row.get("user_id") or user_id),
        "available_balance": max(0.0, _round_money(row.get("available_balance", 0.0))),
        "locked_balance": max(0.0, _round_money(row.get("locked_balance", 0.0))),
        "currency": str(row.get("currency") or default_currency or "TRY").strip().upper(),
        "created_at": row.get("created_at") or now_iso,
        "updated_at": row.get("updated_at") or now_iso,
    }


def get_or_create_wallet(
    user_id: str,
    db: Any = None,
    default_currency: str = "TRY",
) -> Dict[str, Any]:
    """Kullanıcının user_wallets kaydını getirir; yoksa 0.00 bakiye ile oluşturur."""
    clean_uid = str(user_id or "").strip()
    if not clean_uid:
        raise ValueError("user_id zorunludur.")

    active_db = db if db is not None else get_db()
    if active_db is not None:
        try:
            res = active_db.table("user_wallets").select("*").eq("user_id", clean_uid).limit(1).execute()
            if res.data and len(res.data) > 0:
                wallet = _normalize_wallet_row(dict(res.data[0]), clean_uid, default_currency)
                IN_MEMORY_WALLETS[clean_uid] = wallet
                return wallet
        except Exception as exc:
            logger.debug(f"[Wallet Get] DB select fallback for {clean_uid}: {exc}")

    if clean_uid in IN_MEMORY_WALLETS:
        return _normalize_wallet_row(IN_MEMORY_WALLETS[clean_uid], clean_uid, default_currency)

    now_iso = datetime.now(timezone.utc).isoformat()
    new_wallet = {
        "user_id": clean_uid,
        "available_balance": 0.0,
        "locked_balance": 0.0,
        "currency": (default_currency or "TRY").strip().upper(),
        "created_at": now_iso,
        "updated_at": now_iso,
    }

    if active_db is not None:
        try:
            active_db.table("user_wallets").insert(new_wallet).execute()
        except Exception as exc:
            logger.debug(f"[Wallet Create] DB insert fallback for {clean_uid}: {exc}")

    IN_MEMORY_WALLETS[clean_uid] = new_wallet
    return new_wallet


def _persist_wallet(wallet: Dict[str, Any], db: Any = None) -> Dict[str, Any]:
    clean_uid = str(wallet.get("user_id") or "").strip()
    now_iso = datetime.now(timezone.utc).isoformat()
    normalized = _normalize_wallet_row(
        {
            **wallet,
            "updated_at": now_iso,
        },
        clean_uid,
    )
    IN_MEMORY_WALLETS[clean_uid] = normalized

    active_db = db if db is not None else get_db()
    if active_db is not None and clean_uid:
        try:
            existing = active_db.table("user_wallets").select("user_id").eq("user_id", clean_uid).limit(1).execute()
            if existing.data and len(existing.data) > 0:
                active_db.table("user_wallets").update(
                    {
                        "available_balance": normalized["available_balance"],
                        "locked_balance": normalized["locked_balance"],
                        "currency": normalized["currency"],
                        "updated_at": now_iso,
                    }
                ).eq("user_id", clean_uid).execute()
            else:
                active_db.table("user_wallets").insert(normalized).execute()
        except Exception as exc:
            logger.debug(f"[Wallet Persist] DB write fallback for {clean_uid}: {exc}")

    return normalized


def _insert_wallet_tx(tx: Dict[str, Any], db: Any = None) -> Dict[str, Any]:
    record = dict(tx)
    if not record.get("id"):
        record["id"] = str(uuid.uuid4())
    if not record.get("created_at"):
        record["created_at"] = datetime.now(timezone.utc).isoformat()

    IN_MEMORY_WALLET_TXS.insert(0, record)
    active_db = db if db is not None else get_db()
    if active_db is not None:
        try:
            active_db.table("wallet_transactions").insert(record).execute()
        except Exception as exc:
            logger.debug(f"[Wallet Tx Insert] DB insert fallback: {exc}")
    return record


def _update_wallet_tx_status(tx_id: str, new_status: str, db: Any = None) -> None:
    for item in IN_MEMORY_WALLET_TXS:
        if str(item.get("id") or "") == str(tx_id):
            item["status"] = new_status
            break
    active_db = db if db is not None else get_db()
    if active_db is not None and tx_id:
        try:
            active_db.table("wallet_transactions").update({"status": new_status}).eq("id", tx_id).execute()
        except Exception as exc:
            logger.debug(f"[Wallet Tx Status Update] DB fallback for {tx_id}: {exc}")


def get_wallet_transactions(user_id: str, db: Any = None, limit: int = 20) -> List[Dict[str, Any]]:
    clean_uid = str(user_id or "").strip()
    merged: Dict[str, Dict[str, Any]] = {}

    for item in IN_MEMORY_WALLET_TXS:
        if str(item.get("user_id") or "").strip() == clean_uid and item.get("id"):
            merged[str(item["id"])] = dict(item)

    active_db = db if db is not None else get_db()
    if active_db is not None and clean_uid:
        try:
            res = (
                active_db.table("wallet_transactions")
                .select("*")
                .eq("user_id", clean_uid)
                .order("created_at", desc=True)
                .limit(limit)
                .execute()
            )
            for row in (res.data or []):
                rid = str(row.get("id") or "")
                if rid:
                    merged[rid] = dict(row)
        except Exception as exc:
            logger.debug(f"[Wallet Tx List] DB select fallback for {clean_uid}: {exc}")

    sorted_txs = sorted(
        merged.values(),
        key=lambda x: str(x.get("created_at") or ""),
        reverse=True,
    )
    return sorted_txs[:limit]


def _find_locked_bookings(
    target_type: str,
    target_id: str,
    session_id: Optional[str] = None,
    db: Any = None,
) -> List[Dict[str, Any]]:
    clean_type = str(target_type or "").strip().lower()
    clean_tid = str(target_id or "").strip()
    clean_sid = str(session_id or "").strip() or None

    merged: Dict[str, Dict[str, Any]] = {}
    for item in IN_MEMORY_WALLET_TXS:
        if (
            str(item.get("tx_type") or "").lower() == "booking_lock"
            and str(item.get("status") or "").lower() == "locked"
            and str(item.get("target_type") or "").lower() == clean_type
            and str(item.get("target_id") or "").strip() == clean_tid
        ):
            if clean_sid and item.get("session_id") and str(item.get("session_id")).strip() != clean_sid:
                continue
            merged[str(item["id"])] = dict(item)

    active_db = db if db is not None else get_db()
    if active_db is not None and clean_tid:
        try:
            q = (
                active_db.table("wallet_transactions")
                .select("*")
                .eq("tx_type", "booking_lock")
                .eq("status", "locked")
                .eq("target_type", clean_type)
                .eq("target_id", clean_tid)
            )
            res = q.execute()
            for row in (res.data or []):
                if clean_sid and row.get("session_id") and str(row.get("session_id")).strip() != clean_sid:
                    continue
                rid = str(row.get("id") or "")
                if rid:
                    merged[rid] = dict(row)
        except Exception as exc:
            logger.debug(f"[Wallet Locked Lookup] DB fallback for {clean_type}/{clean_tid}: {exc}")

    return list(merged.values())


# =========================================================================
# OTURUM TAMAMLANMA (%88 EĞİTMEN / %12 PLATFORM) & NO-SHOW / İPTAL İADE
# =========================================================================
def settle_target_escrow(
    target_type: str,
    target_id: str,
    host_id: Optional[str] = None,
    session_id: Optional[str] = None,
    db: Any = None,
) -> Dict[str, Any]:
    """
    Oturum 'completed' olduğunda ilgili katılımcıların locked_balance tutarını düşer:
    - %88 net tutarı eğitmenin/organizatörün teacher_payouts kaydına işler.
    - %12 tutarı platform komisyonu olarak kaydeder.
    """
    active_db = db if db is not None else get_db()
    locks = _find_locked_bookings(target_type=target_type, target_id=target_id, session_id=session_id, db=active_db)
    if not locks:
        return {
            "settled_count": 0,
            "total_gross": 0.0,
            "total_host_payout": 0.0,
            "total_platform_fee": 0.0,
        }

    resolved_host_id = str(host_id or "").strip()
    if not resolved_host_id and active_db is not None:
        try:
            if target_type == "classroom":
                cls = payment_service.get_class_record(target_id, db=active_db)
                if cls:
                    resolved_host_id = str(cls.get("teacher_id") or "").strip()
            elif target_type == "event":
                ev_res = active_db.table("events").select("host_id").eq("id", target_id).limit(1).execute()
                if ev_res.data and len(ev_res.data) > 0:
                    resolved_host_id = str(ev_res.data[0].get("host_id") or "").strip()
        except Exception:
            pass

    settled_count = 0
    total_gross = 0.0
    total_host_payout = 0.0
    total_platform_fee = 0.0

    for lock_tx in locks:
        buyer_id = str(lock_tx.get("user_id") or "").strip()
        amount = abs(_round_money(lock_tx.get("amount")))
        currency = str(lock_tx.get("currency") or "TRY").upper()
        if not buyer_id or amount <= 0:
            continue

        # 1. Alıcının bloke bakiyesini düş
        wallet = get_or_create_wallet(buyer_id, db=active_db, default_currency=currency)
        wallet["locked_balance"] = max(0.0, _round_money(wallet["locked_balance"] - amount))
        _persist_wallet(wallet, db=active_db)

        # 2. Kilit kaydını 'settled' işaretle (idempotent)
        _update_wallet_tx_status(str(lock_tx["id"]), "settled", db=active_db)

        # 3. Alıcı işlem geçmişine bilgilendirici hareket yaz
        _insert_wallet_tx(
            {
                "id": str(uuid.uuid4()),
                "user_id": buyer_id,
                "tx_type": "booking_settled",
                "amount": amount,
                "currency": currency,
                "status": "completed",
                "target_type": target_type,
                "target_id": target_id,
                "session_id": lock_tx.get("session_id") or session_id,
                "reference_id": str(lock_tx["id"]),
                "description": "Oturum tamamlandı — bloke bakiye eğitmene aktarıldı",
            },
            db=active_db,
        )

        # 4. %88 Eğitmen Hakedişi + %12 Platform Komisyonu
        split = payment_service.calculate_split(amount=amount, commission_rate=0.12)
        total_gross = _round_money(total_gross + split["amount"])
        total_host_payout = _round_money(total_host_payout + split["teacher_payout"])
        total_platform_fee = _round_money(total_platform_fee + split["platform_fee"])

        if resolved_host_id:
            try:
                payment_service.create_teacher_payout_record(
                    teacher_id=resolved_host_id,
                    class_id=target_id,
                    gross_amount=split["amount"],
                    currency=currency,
                    session_id=lock_tx.get("session_id") or session_id,
                    student_id=buyer_id,
                    payment_type="wallet_escrow",
                    payout_status="scheduled",
                    db=active_db,
                )
            except Exception as exc:
                logger.warning(f"[Wallet Settle] teacher_payouts insert warning: {exc}")

        settled_count += 1

    return {
        "settled_count": settled_count,
        "total_gross": total_gross,
        "total_host_payout": total_host_payout,
        "total_platform_fee": total_platform_fee,
    }


def refund_target_escrow(
    target_type: str,
    target_id: str,
    reason: str = "no_show",
    session_id: Optional[str] = None,
    db: Any = None,
) -> Dict[str, Any]:
    """
    Oturum no_show, expired (başlatılmadı) veya cancelled olduğunda ilgili katılımcıların
    locked_balance tutarını düşüp available_balance hesabına eksiksiz geri ekler
    (tx_type = 'booking_refund').
    """
    active_db = db if db is not None else get_db()
    locks = _find_locked_bookings(target_type=target_type, target_id=target_id, session_id=session_id, db=active_db)
    if not locks:
        return {"refunded_count": 0, "total_refunded": 0.0}

    refunded_count = 0
    total_refunded = 0.0

    for lock_tx in locks:
        buyer_id = str(lock_tx.get("user_id") or "").strip()
        amount = abs(_round_money(lock_tx.get("amount")))
        currency = str(lock_tx.get("currency") or "TRY").upper()
        if not buyer_id or amount <= 0:
            continue

        wallet = get_or_create_wallet(buyer_id, db=active_db, default_currency=currency)
        wallet["locked_balance"] = max(0.0, _round_money(wallet["locked_balance"] - amount))
        wallet["available_balance"] = _round_money(wallet["available_balance"] + amount)
        _persist_wallet(wallet, db=active_db)

        _update_wallet_tx_status(str(lock_tx["id"]), "refunded", db=active_db)

        reason_note = (
            "Eğitmen katılımı olmadı (no-show) — bloke bakiye iadesi"
            if "no_show" in str(reason or "").lower()
            else "Oturum iptal edildi — bloke bakiye cüzdana iade edildi"
        )
        _insert_wallet_tx(
            {
                "id": str(uuid.uuid4()),
                "user_id": buyer_id,
                "tx_type": "booking_refund",
                "amount": amount,
                "currency": currency,
                "status": "completed",
                "target_type": target_type,
                "target_id": target_id,
                "session_id": lock_tx.get("session_id") or session_id,
                "reference_id": str(lock_tx["id"]),
                "description": reason_note,
            },
            db=active_db,
        )
        refunded_count += 1
        total_refunded = _round_money(total_refunded + amount)

    return {
        "refunded_count": refunded_count,
        "total_refunded": total_refunded,
    }


def _mark_classroom_paid(
    user_id: str,
    class_id: str,
    amount: float,
    session_id: Optional[str],
    payment_choice: str,
    tx_ref: str,
    db: Any,
) -> str:
    now_iso = datetime.now(timezone.utc).isoformat()
    payment_status = "subscription_active" if payment_choice == "monthly" else "paid"

    existing_row = None
    if db is not None:
        try:
            q = db.table("session_attendees").select("*").eq("class_id", class_id).eq("user_id", user_id)
            res = q.execute()
            if res.data and len(res.data) > 0:
                existing_row = dict(res.data[0])
        except Exception as exc:
            logger.debug(f"[Wallet Classroom Check] DB warning: {exc}")

    if not existing_row:
        existing_row = next(
            (a for a in IN_MEMORY_SESSION_ATTENDEES if a.get("class_id") == class_id and a.get("user_id") == user_id),
            None,
        )

    if existing_row:
        existing_row["payment_status"] = payment_status
        existing_row["amount_paid"] = amount
        existing_row["transaction_id"] = tx_ref
        if session_id:
            existing_row["session_id"] = session_id
        if db is not None and existing_row.get("id"):
            try:
                db.table("session_attendees").update(
                    {
                        "payment_status": payment_status,
                        "amount_paid": amount,
                        "transaction_id": tx_ref,
                        "updated_at": now_iso,
                    }
                ).eq("id", existing_row["id"]).execute()
            except Exception:
                try:
                    db.table("session_attendees").update(
                        {"payment_status": payment_status}
                    ).eq("id", existing_row["id"]).execute()
                except Exception:
                    pass
    else:
        new_att = {
            "id": str(uuid.uuid4()),
            "class_id": class_id,
            "session_id": session_id,
            "user_id": user_id,
            "payment_status": payment_status,
            "amount_paid": amount,
            "transaction_id": tx_ref,
            "joined_at": now_iso,
            "created_at": now_iso,
        }
        IN_MEMORY_SESSION_ATTENDEES.append(new_att)
        if db is not None:
            try:
                db.table("session_attendees").insert(new_att).execute()
            except Exception:
                try:
                    db.table("session_attendees").insert(
                        {
                            "id": new_att["id"],
                            "class_id": class_id,
                            "session_id": session_id,
                            "user_id": user_id,
                            "payment_status": payment_status,
                        }
                    ).execute()
                except Exception as exc:
                    logger.debug(f"[Wallet Classroom Insert] DB fallback: {exc}")

        cls_rec = payment_service.get_class_record(class_id, db=db)
        if cls_rec:
            cls_rec["student_count"] = int(cls_rec.get("student_count") or 0) + 1
            if db is not None:
                try:
                    db.table("classes").update({"student_count": cls_rec["student_count"]}).eq("id", class_id).execute()
                except Exception:
                    pass

    return payment_status


def _mark_event_paid(
    user_id: str,
    event_id: str,
    db: Any,
) -> Dict[str, Any]:
    now_iso = datetime.now(timezone.utc).isoformat()
    max_participants = 12
    event_row: Optional[Dict[str, Any]] = None

    if db is not None:
        try:
            ev_res = db.table("events").select("*").eq("id", event_id).limit(1).execute()
            if ev_res.data and len(ev_res.data) > 0:
                event_row = dict(ev_res.data[0])
                max_participants = int(event_row.get("max_participants") or 12)
        except Exception:
            pass

    stats_before = fetch_event_attendee_stats(db, event_id) if db is not None else {"speaker_count": 0}
    assigned_role = "speaker" if stats_before.get("speaker_count", 0) < max_participants else "listener"

    if db is not None:
        existing_att = None
        try:
            a_res = (
                db.table("event_attendees")
                .select("*")
                .eq("event_id", event_id)
                .execute()
            )
            for row in (a_res.data or []):
                if str(row.get("user_id") or "").strip().lower() == user_id.strip().lower():
                    existing_att = dict(row)
                    break
        except Exception:
            pass

        if existing_att and existing_att.get("id"):
            assigned_role = str(existing_att.get("role") or assigned_role)
            if str(existing_att.get("payment_status") or "").strip().lower() not in ("paid", "subscription_active"):
                try:
                    db.table("event_attendees").update({"payment_status": "paid"}).eq("id", existing_att["id"]).execute()
                except Exception:
                    pass
        else:
            try:
                db.table("event_attendees").insert(
                    {
                        "id": str(uuid.uuid4()),
                        "event_id": event_id,
                        "user_id": user_id,
                        "role": assigned_role,
                        "payment_status": "paid",
                        "created_at": now_iso,
                    }
                ).execute()
            except Exception as exc:
                logger.debug(f"[Wallet Event Attendee Insert] DB warning: {exc}")

        if event_row and str(event_row.get("visibility_status") or "").lower() == "draft_invite_only":
            stats_after = fetch_event_attendee_stats(db, event_id)
            if stats_after.get("total_attendees", 0) >= 2:
                try:
                    db.table("events").update({"visibility_status": "public_listed"}).eq("id", event_id).execute()
                except Exception:
                    pass

    return {"role": assigned_role, "payment_status": "paid"}


# =========================================================================
# API UÇ NOKTALARI (/api/v1/wallet/...)
# =========================================================================
@router.get("/me", status_code=status.HTTP_200_OK)
def get_my_wallet(
    user_id: str = Query(..., description="Kullanıcı benzersiz kimliği"),
    currency: str = Query(default="TRY", description="Varsayılan cüzdan para birimi"),
    db: Any = Depends(get_db),
):
    """Kullanıcının user_wallets bakiyesini (yoksa 0.00 ile oluşturur) ve son 20 hareketini döndürür."""
    clean_uid = str(user_id or "").strip()
    if not clean_uid:
        raise HTTPException(status_code=400, detail="user_id parametresi zorunludur.")

    wallet = get_or_create_wallet(clean_uid, db=db, default_currency=currency)
    transactions = get_wallet_transactions(clean_uid, db=db, limit=20)
    return {
        "wallet": wallet,
        "available_balance": wallet["available_balance"],
        "locked_balance": wallet["locked_balance"],
        "currency": wallet["currency"],
        "transactions": transactions,
    }


@router.post("/top-up", status_code=status.HTTP_200_OK)
def top_up_wallet(
    payload: WalletTopUpRequest,
    request: Request,
    db: Any = Depends(get_db),
):
    """
    Sandbox test bakiye yükleme ucu.
    Canlı ortamda (ENV=production veya ALLOW_SANDBOX_PAYMENTS!=true) devre dışıdır;
    gerçek cüzdan yüklemeleri Paddle (/top-up/confirm-paddle) veya doğrulanmış webhook üzerinden yapılır.
    """
    require_sandbox_or_admin(request)
    clean_uid = payload.user_id.strip()
    if not clean_uid:
        raise HTTPException(status_code=400, detail="user_id zorunludur.")

    amount = _round_money(payload.amount)
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Yükleme tutarı 0'dan büyük olmalıdır.")

    currency = (payload.currency or "TRY").strip().upper()
    provider = (payload.provider or "sandbox").strip().lower()

    wallet = get_or_create_wallet(clean_uid, db=db, default_currency=currency)
    wallet["available_balance"] = _round_money(wallet["available_balance"] + amount)
    wallet["currency"] = currency
    updated_wallet = _persist_wallet(wallet, db=db)

    ref_id = f"topup_{uuid.uuid4().hex[:12]}"
    last4_note = f" (•••• {payload.card_last4})" if payload.card_last4 else ""
    tx = _insert_wallet_tx(
        {
            "id": str(uuid.uuid4()),
            "user_id": clean_uid,
            "tx_type": "top_up",
            "amount": amount,
            "currency": currency,
            "status": "completed",
            "provider": provider,
            "reference_id": ref_id,
            "description": f"Cüzdana bakiye yükleme ({provider.upper()}){last4_note}",
        },
        db=db,
    )

    return {
        "success": True,
        "transaction": tx,
        "wallet": updated_wallet,
        "available_balance": updated_wallet["available_balance"],
        "locked_balance": updated_wallet["locked_balance"],
        "currency": updated_wallet["currency"],
    }


def _get_paddle_wallet_api_base() -> tuple[str, str]:
    env = (os.getenv("PADDLE_ENVIRONMENT") or "sandbox").strip().lower()
    if env == "production":
        return "production", "https://api.paddle.com"
    return "sandbox", "https://sandbox-api.paddle.com"


def _resolve_paddle_wallet_product_id(base_url: str, api_key: str) -> Optional[str]:
    """Katalogdaki mevcut bir Paddle product_id'sini çözer (inline/ad-hoc price için)."""
    global _CACHED_PADDLE_WALLET_PRODUCT_ID
    env_prod = (os.getenv("PADDLE_WALLET_PRODUCT_ID") or os.getenv("PADDLE_PRODUCT_ID") or "").strip()
    if env_prod:
        return env_prod
    if _CACHED_PADDLE_WALLET_PRODUCT_ID:
        return _CACHED_PADDLE_WALLET_PRODUCT_ID

    headers = {
        "Authorization": f"Bearer {api_key}",
        "Accept": "application/json",
    }

    # 1. Mevcut tanımlı PRO price_id üzerinden bağlı product_id'yi oku
    for price_env_key in ("PADDLE_MONTHLY_PRICE_ID", "PADDLE_YEARLY_PRICE_ID"):
        price_id = (os.getenv(price_env_key) or "").strip()
        if not price_id:
            continue
        try:
            req = urllib.request.Request(f"{base_url}/prices/{price_id}", method="GET", headers=headers)
            with urllib.request.urlopen(req, timeout=10) as resp:
                parsed = json.loads(resp.read().decode("utf-8"))
                prod_id = str((parsed.get("data") or {}).get("product_id") or "").strip()
                if prod_id:
                    _CACHED_PADDLE_WALLET_PRODUCT_ID = prod_id
                    return prod_id
        except Exception as exc:
            logger.debug(f"[Wallet Paddle Product Lookup via {price_env_key}]: {exc}")

    # 2. Katalogdaki ilk aktif ürünü oku
    try:
        req = urllib.request.Request(f"{base_url}/products?status=active&per_page=1", method="GET", headers=headers)
        with urllib.request.urlopen(req, timeout=10) as resp:
            parsed = json.loads(resp.read().decode("utf-8"))
            items = parsed.get("data") or []
            if isinstance(items, list) and len(items) > 0:
                prod_id = str(items[0].get("id") or "").strip()
                if prod_id:
                    _CACHED_PADDLE_WALLET_PRODUCT_ID = prod_id
                    return prod_id
    except Exception as exc:
        logger.debug(f"[Wallet Paddle Product List Lookup]: {exc}")

    return None


def _find_existing_topup_by_ref(reference_id: str, db: Any = None) -> Optional[Dict[str, Any]]:
    clean_ref = str(reference_id or "").strip()
    if not clean_ref:
        return None
    for item in IN_MEMORY_WALLET_TXS:
        if str(item.get("reference_id") or "").strip() == clean_ref and (
            str(item.get("tx_type") or "").lower() == "top_up"
            or str(item.get("provider") or "").lower() == "paddle"
        ):
            return dict(item)
    active_db = db if db is not None else get_db()
    if active_db is not None:
        try:
            res = (
                active_db.table("wallet_transactions")
                .select("*")
                .eq("reference_id", clean_ref)
                .limit(5)
                .execute()
            )
            for row in (res.data or []):
                if (
                    str(row.get("tx_type") or "").lower() == "top_up"
                    or str(row.get("provider") or "").lower() == "paddle"
                ):
                    return dict(row)
        except Exception as exc:
            logger.debug(f"[Wallet Ref Lookup] DB notice: {exc}")
    return None


def _is_unique_violation(exc: Exception) -> bool:
    msg = str(exc or "").lower()
    return (
        "23505" in msg
        or "duplicate key" in msg
        or "unique constraint" in msg
        or "unique index" in msg
    )


def _insert_wallet_tx_strict(tx: Dict[str, Any], db: Any = None) -> tuple[Dict[str, Any], bool]:
    """
    wallet_transactions kaydını DB unique kısıtına duyarlı şekilde ekler.
    Dönüş: (kayıt, is_duplicate). Duplicate algılanırsa bellek içi listeye eklemez.
    """
    record = dict(tx)
    if not record.get("id"):
        record["id"] = str(uuid.uuid4())
    if not record.get("created_at"):
        record["created_at"] = datetime.now(timezone.utc).isoformat()

    active_db = db if db is not None else get_db()
    if active_db is not None:
        try:
            active_db.table("wallet_transactions").insert(record).execute()
        except Exception as exc:
            if _is_unique_violation(exc):
                logger.info(
                    "[Wallet Tx Strict Insert] Duplicate reference_id prevented: %s",
                    record.get("reference_id"),
                )
                return record, True
            logger.debug(f"[Wallet Tx Strict Insert] DB insert fallback: {exc}")

    IN_MEMORY_WALLET_TXS.insert(0, record)
    return record, False


def _extract_paddle_topup_amount_and_currency(tx_data: Dict[str, Any]) -> tuple[float, str]:
    """
    Cüzdan yükleme için Paddle'dan NET (KDV hariç istenen) bakiye tutarını okur.
    Öncelik sırası:
      1. details.totals.subtotal (vergi hariç ara toplam, minor unit / 100)
      2. items[0].price.unit_price.amount (oturum oluşturulurken gönderilen birim fiyat, / 100)
      3. custom_data.topup_amount (kullanıcının istediği net tutar)
      4. Yalnızca yukarıdakiler yoksa son çare: details.totals.total / grand_total
    """
    custom_data = tx_data.get("custom_data") or {}
    confirmed_currency = str(
        tx_data.get("currency_code") or custom_data.get("topup_currency") or "USD"
    ).strip().upper()

    confirmed_amount = 0.0
    totals = ((tx_data.get("details") or {}).get("totals")) or {}
    subtotal_minor = totals.get("subtotal")
    if subtotal_minor is not None:
        try:
            confirmed_amount = _round_money(float(subtotal_minor) / 100.0)
        except Exception:
            confirmed_amount = 0.0

    if confirmed_amount <= 0:
        items = tx_data.get("items") or []
        if isinstance(items, list) and len(items) > 0:
            unit_minor = ((items[0].get("price") or {}).get("unit_price") or {}).get("amount")
            if unit_minor is not None:
                try:
                    confirmed_amount = _round_money(float(unit_minor) / 100.0)
                except Exception:
                    confirmed_amount = 0.0

    if confirmed_amount <= 0 and custom_data.get("topup_amount"):
        confirmed_amount = _round_money(custom_data.get("topup_amount"))

    if confirmed_amount <= 0:
        fallback_minor = totals.get("total") or totals.get("grand_total")
        if fallback_minor is not None:
            try:
                confirmed_amount = _round_money(float(fallback_minor) / 100.0)
            except Exception:
                confirmed_amount = 0.0

    return confirmed_amount, confirmed_currency


def credit_paddle_wallet_topup(
    tx_data: Dict[str, Any],
    clean_tx_id: str,
    expected_user_id: Optional[str] = None,
    db: Any = None,
) -> Dict[str, Any]:
    """
    Hem /wallet/top-up/confirm-paddle hem de /payments/paddle/webhook (yalnızca transaction.completed)
    tarafından çağrılan tek merkezli, idempotent ve thread-safe cüzdan yükleme yardımcısı.
    """
    tx_id = str(clean_tx_id or tx_data.get("id") or "").strip()
    if not tx_id:
        raise HTTPException(status_code=400, detail="transaction_id zorunludur.")

    custom_data = tx_data.get("custom_data") or {}
    custom_uid = str(custom_data.get("user_id") or "").strip()
    clean_expected = str(expected_user_id or "").strip()

    if clean_expected and custom_uid and custom_uid != clean_expected:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bu işlem başka bir kullanıcı hesabına aittir.",
        )

    target_uid = custom_uid or clean_expected
    if not target_uid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Paddle işleminde user_id bulunamadı.",
        )

    confirmed_amount, confirmed_currency = _extract_paddle_topup_amount_and_currency(tx_data)
    if confirmed_amount <= 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Paddle işleminden geçerli bakiye tutarı okunamadı.",
        )

    with _PADDLE_TOPUP_LOCK:
        existing_tx = _find_existing_topup_by_ref(tx_id, db=db)
        if existing_tx:
            wallet = get_or_create_wallet(
                target_uid,
                db=db,
                default_currency=str(existing_tx.get("currency") or confirmed_currency),
            )
            return {
                "success": True,
                "status": "already_processed",
                "already_processed": True,
                "transaction": existing_tx,
                "wallet": wallet,
                "available_balance": wallet["available_balance"],
                "locked_balance": wallet["locked_balance"],
                "currency": wallet["currency"],
            }

        # Önce unique reference_id ile hareketi kaydet; çoklu worker yarışında ikinci istek bakiye artıramasın
        tx, is_duplicate = _insert_wallet_tx_strict(
            {
                "id": str(uuid.uuid4()),
                "user_id": target_uid,
                "tx_type": "top_up",
                "amount": confirmed_amount,
                "currency": confirmed_currency,
                "status": "completed",
                "provider": "paddle",
                "reference_id": tx_id,
                "description": f"Paddle ile Cüzdan Bakiye Yükleme ({confirmed_amount:.2f} {confirmed_currency})",
            },
            db=db,
        )
        if is_duplicate:
            dup_tx = _find_existing_topup_by_ref(tx_id, db=db) or tx
            wallet = get_or_create_wallet(
                target_uid,
                db=db,
                default_currency=str(dup_tx.get("currency") or confirmed_currency),
            )
            return {
                "success": True,
                "status": "already_processed",
                "already_processed": True,
                "transaction": dup_tx,
                "wallet": wallet,
                "available_balance": wallet["available_balance"],
                "locked_balance": wallet["locked_balance"],
                "currency": wallet["currency"],
            }

        wallet = get_or_create_wallet(target_uid, db=db, default_currency=confirmed_currency)
        wallet["available_balance"] = _round_money(wallet["available_balance"] + confirmed_amount)
        wallet["currency"] = confirmed_currency
        updated_wallet = _persist_wallet(wallet, db=db)

        return {
            "success": True,
            "status": "credited",
            "already_processed": False,
            "transaction": tx,
            "wallet": updated_wallet,
            "available_balance": updated_wallet["available_balance"],
            "locked_balance": updated_wallet["locked_balance"],
            "currency": updated_wallet["currency"],
        }


@router.post("/top-up/paddle-session", status_code=status.HTTP_200_OK)
def create_paddle_wallet_topup_session(
    payload: WalletPaddleSessionRequest,
):
    """
    USD ve EUR cüzdan yüklemeleri için Paddle API üzerinde dinamik/inline fiyatlı
    bir transaction oluşturup Overlay Checkout pop-up için transaction_id döndürür.
    """
    clean_uid = payload.user_id.strip()
    if not clean_uid:
        raise HTTPException(status_code=400, detail="user_id zorunludur.")

    amount = _round_money(payload.amount)
    if amount < 1.0:
        raise HTTPException(status_code=400, detail="Minimum top-up amount is 1.00.")

    currency = str(payload.currency or "USD").strip().upper()
    if currency not in ("USD", "EUR"):
        raise HTTPException(status_code=400, detail="Paddle top-up yalnızca USD veya EUR destekler.")

    api_key = (os.getenv("PADDLE_API_KEY") or "").strip()
    if not api_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Paddle ödeme altyapısı henüz yapılandırılmadı (PADDLE_API_KEY eksik).",
        )

    env, base_url = _get_paddle_wallet_api_base()
    product_id = _resolve_paddle_wallet_product_id(base_url, api_key)
    unit_amount_minor = str(int(round(amount * 100)))

    price_payload: Dict[str, Any] = {
        "description": f"VocaShip Wallet Top-Up ({amount:.2f} {currency})",
        "name": f"VocaShip Wallet Balance ({currency})",
        "unit_price": {
            "amount": unit_amount_minor,
            "currency_code": currency,
        },
    }
    if product_id:
        price_payload["product_id"] = product_id
    else:
        price_payload["product"] = {
            "name": "VocaShip Wallet Balance",
            "tax_category": "standard",
        }

    custom_data: Dict[str, Any] = {
        "user_id": clean_uid,
        "tx_kind": "wallet_topup",
        "topup_amount": f"{amount:.2f}",
        "topup_currency": currency,
    }
    if payload.email and payload.email.strip():
        custom_data["email"] = payload.email.strip().lower()

    paddle_body: Dict[str, Any] = {
        "items": [
            {
                "quantity": 1,
                "price": price_payload,
            }
        ],
        "currency_code": currency,
        "custom_data": custom_data,
    }

    req = urllib.request.Request(
        f"{base_url}/transactions",
        data=json.dumps(paddle_body).encode("utf-8"),
        method="POST",
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
    )

    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            resp_data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as http_err:
        err_text = http_err.read().decode("utf-8", errors="ignore")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Paddle API hatası ({http_err.code}): {err_text or http_err.reason}",
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Paddle API bağlantı hatası: {exc}",
        )

    tx_data = resp_data.get("data") or {}
    tx_id = str(tx_data.get("id") or "").strip()
    checkout_url = ((tx_data.get("checkout") or {}).get("url")) or None
    if not tx_id:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Paddle yanıtında transaction_id alınamadı.",
        )

    return {
        "success": True,
        "environment": env,
        "transaction_id": tx_id,
        "checkout_url": checkout_url,
        "amount": amount,
        "currency": currency,
    }


@router.post("/top-up/confirm-paddle", status_code=status.HTTP_200_OK)
def confirm_paddle_wallet_topup(
    payload: WalletPaddleConfirmRequest,
    db: Any = Depends(get_db),
):
    """
    Paddle Overlay Checkout 'checkout.completed' sonrasında transaction_id durumunu
    Paddle API'den doğrular (completed / paid), tutar ve para birimini okuyup
    user_wallets.available_balance bakiyesine ekler. Aynı transaction_id için çift yüklemeyi engeller.
    """
    clean_uid = payload.user_id.strip()
    clean_tx_id = payload.transaction_id.strip()
    if not clean_uid or not clean_tx_id:
        raise HTTPException(status_code=400, detail="user_id ve transaction_id zorunludur.")

    # 1. Çift yükleme (idempotency) koruması — hızlı ön kontrol
    existing_tx = _find_existing_topup_by_ref(clean_tx_id, db=db)
    if existing_tx:
        wallet = get_or_create_wallet(clean_uid, db=db, default_currency=str(existing_tx.get("currency") or "USD"))
        return {
            "success": True,
            "status": "already_processed",
            "already_processed": True,
            "transaction": existing_tx,
            "wallet": wallet,
            "available_balance": wallet["available_balance"],
            "locked_balance": wallet["locked_balance"],
            "currency": wallet["currency"],
        }

    api_key = (os.getenv("PADDLE_API_KEY") or "").strip()
    if not api_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Paddle ödeme altyapısı henüz yapılandırılmadı (PADDLE_API_KEY eksik).",
        )

    _, base_url = _get_paddle_wallet_api_base()
    req = urllib.request.Request(
        f"{base_url}/transactions/{clean_tx_id}",
        method="GET",
        headers={
            "Authorization": f"Bearer {api_key}",
            "Accept": "application/json",
        },
    )

    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            resp_data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as http_err:
        err_text = http_err.read().decode("utf-8", errors="ignore")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Paddle işlem doğrulama hatası ({http_err.code}): {err_text or http_err.reason}",
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Paddle API bağlantı hatası: {exc}",
        )

    tx_data = resp_data.get("data") or {}
    tx_status = str(tx_data.get("status") or "").strip().lower()
    payments_list = tx_data.get("payments") or []
    has_captured = any(
        str(p.get("status") or "").strip().lower() in ("captured", "authorized")
        for p in payments_list
        if isinstance(p, dict)
    )

    if tx_status not in ("completed", "paid") and not (tx_status == "billed" and has_captured):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Paddle işlemi henüz tamamlanmamış (status={tx_status or 'unknown'}).",
        )

    # 2. Thread-safe + unique reference_id kontrollü tek seferlik bakiye yükleme (subtotal öncelikli)
    return credit_paddle_wallet_topup(
        tx_data=tx_data,
        clean_tx_id=clean_tx_id,
        expected_user_id=clean_uid,
        db=db,
    )


def _find_existing_active_booking(
    user_id: str,
    target_type: str,
    target_id: str,
    session_id: Optional[str],
    db: Any,
) -> Optional[Dict[str, Any]]:
    """
    Kullanıcının ilgili sınıf veya kulüp için daha önce onaylanmış ('paid', 'free', 'subscription_active')
    bir katılım kaydı ya da aktif bloke ödemesi olup olmadığını kontrol eder (çift ödeme engeli).
    """
    clean_uid = str(user_id or "").strip()
    clean_uid_low = clean_uid.lower()
    clean_tid = str(target_id or "").strip()
    clean_type = str(target_type or "").strip().lower()
    clean_sid = str(session_id or "").strip()
    active_pay_statuses = ("paid", "free", "subscription_active")

    if not clean_uid or not clean_tid:
        return None

    if clean_type == "event":
        if db is not None:
            # 1. Organizatör kendi etkinliği için asla ücretlendirilmez
            try:
                ev_res = db.table("events").select("id, host_id").eq("id", clean_tid).limit(1).execute()
                if ev_res.data and len(ev_res.data) > 0:
                    host_id = str(ev_res.data[0].get("host_id") or "").strip()
                    if host_id and host_id.lower() == clean_uid_low:
                        return {"role": "speaker", "payment_status": "host"}
            except Exception as exc:
                logger.debug(f"[Wallet Idempotency] Event host check warning: {exc}")

            # 2. event_attendees tablosunda payment_status IN ('paid', 'free', 'subscription_active') kontrolü
            try:
                att_res = (
                    db.table("event_attendees")
                    .select("*")
                    .eq("event_id", clean_tid)
                    .execute()
                )
                for row in (att_res.data or []):
                    if str(row.get("user_id") or "").strip().lower() != clean_uid_low:
                        continue
                    p_status = str(row.get("payment_status") or "").strip().lower()
                    if p_status in active_pay_statuses:
                        return {
                            "role": str(row.get("role") or "speaker"),
                            "payment_status": p_status,
                        }
            except Exception as exc:
                logger.debug(f"[Wallet Idempotency] Event attendee check warning: {exc}")
    elif clean_type == "classroom":
        # 1. Bellek içi session_attendees kontrolü
        for row in IN_MEMORY_SESSION_ATTENDEES:
            if (
                str(row.get("class_id") or "").strip() == clean_tid
                and str(row.get("user_id") or "").strip().lower() == clean_uid_low
            ):
                p_status = str(row.get("payment_status") or "").strip().lower()
                row_sid = str(row.get("session_id") or "").strip()
                if p_status == "subscription_active" or (
                    p_status in active_pay_statuses and (not clean_sid or not row_sid or row_sid == clean_sid)
                ):
                    return {"payment_status": p_status}

        # 2. DB session_attendees kontrolü
        if db is not None:
            try:
                s_res = (
                    db.table("session_attendees")
                    .select("*")
                    .eq("class_id", clean_tid)
                    .eq("user_id", clean_uid)
                    .execute()
                )
                for row in (s_res.data or []):
                    p_status = str(row.get("payment_status") or "").strip().lower()
                    row_sid = str(row.get("session_id") or "").strip()
                    if p_status == "subscription_active" or (
                        p_status in active_pay_statuses and (not clean_sid or not row_sid or row_sid == clean_sid)
                    ):
                        return {"payment_status": p_status}
            except Exception as exc:
                logger.debug(f"[Wallet Idempotency] Classroom attendee check warning: {exc}")

    # 3. Aktif/tamamlanmış wallet_transactions booking_lock kaydı kontrolü (ek güvenlik katmanı)
    for tx in IN_MEMORY_WALLET_TXS:
        if (
            str(tx.get("tx_type") or "").lower() == "booking_lock"
            and str(tx.get("status") or "").lower() in ("locked", "settled", "completed")
            and str(tx.get("user_id") or "").strip().lower() == clean_uid_low
            and str(tx.get("target_type") or "").lower() == clean_type
            and str(tx.get("target_id") or "").strip() == clean_tid
        ):
            tx_sid = str(tx.get("session_id") or "").strip()
            if clean_type == "event" or not clean_sid or not tx_sid or tx_sid == clean_sid:
                if clean_type == "event":
                    return _mark_event_paid(user_id=clean_uid, event_id=clean_tid, db=db)
                return {"payment_status": "paid"}

    if db is not None:
        try:
            tx_res = (
                db.table("wallet_transactions")
                .select("*")
                .eq("user_id", clean_uid)
                .eq("tx_type", "booking_lock")
                .eq("target_type", clean_type)
                .eq("target_id", clean_tid)
                .execute()
            )
            for row in (tx_res.data or []):
                if str(row.get("status") or "").strip().lower() not in ("locked", "settled", "completed"):
                    continue
                tx_sid = str(row.get("session_id") or "").strip()
                if clean_type == "event" or not clean_sid or not tx_sid or tx_sid == clean_sid:
                    if clean_type == "event":
                        return _mark_event_paid(user_id=clean_uid, event_id=clean_tid, db=db)
                    return {"payment_status": "paid"}
        except Exception as exc:
            logger.debug(f"[Wallet Idempotency] Wallet tx check warning: {exc}")

    return None


@router.post("/book-with-balance", status_code=status.HTTP_200_OK)
def book_with_wallet_balance(
    payload: WalletBookRequest,
    db: Any = Depends(get_db),
):
    """
    Cüzdan bakiyesiyle ücretli sınıf veya kulübe tek tıkla katılım:
    - Önce mevcut aktif bilet/katılım kaydını kontrol eder (çift ödeme engeli / idempotency).
    - available_balance < amount -> 402 ('Yetersiz bakiye')
    - available_balance -= amount, locked_balance += amount
    - wallet_transactions'a tx_type='booking_lock' yazar
    - Katılımcıyı ilgili sınıf veya kulübe payment_status='paid' olarak kaydeder.
    """
    clean_uid = payload.user_id.strip()
    clean_tid = payload.target_id.strip()
    amount = _round_money(payload.amount)
    currency = (payload.currency or "TRY").strip().upper()

    if not clean_uid or not clean_tid:
        raise HTTPException(status_code=400, detail="user_id ve target_id zorunludur.")
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Ödeme tutarı 0'dan büyük olmalıdır.")

    # 0. IDEMPOTENCY: Aktif kayıt/bilet zaten varsa bakiye düşmeden ve yeni lock yazmadan doğrudan erişim ver
    existing_booking = _find_existing_active_booking(
        user_id=clean_uid,
        target_type=payload.target_type,
        target_id=clean_tid,
        session_id=payload.session_id,
        db=db,
    )
    if existing_booking is not None:
        current_wallet = get_or_create_wallet(clean_uid, db=db, default_currency=currency)
        return {
            "success": True,
            "already_booked": True,
            "access_granted": True,
            "enrolled": True,
            "target_type": payload.target_type,
            "target_id": clean_tid,
            "locked_amount": 0.0,
            "currency": current_wallet["currency"],
            "wallet": current_wallet,
            **existing_booking,
        }

    wallet = get_or_create_wallet(clean_uid, db=db, default_currency=currency)
    if wallet["available_balance"] < amount:
        missing = _round_money(amount - wallet["available_balance"])
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail=f"Yetersiz bakiye. Eksik tutar: {missing:.2f} {wallet['currency']}",
        )

    wallet["available_balance"] = _round_money(wallet["available_balance"] - amount)
    wallet["locked_balance"] = _round_money(wallet["locked_balance"] + amount)
    updated_wallet = _persist_wallet(wallet, db=db)

    lock_tx_id = str(uuid.uuid4())
    ref_code = f"wbook_{uuid.uuid4().hex[:10]}"
    tx = _insert_wallet_tx(
        {
            "id": lock_tx_id,
            "user_id": clean_uid,
            "tx_type": "booking_lock",
            "amount": amount,
            "currency": currency,
            "status": "locked",
            "target_type": payload.target_type,
            "target_id": clean_tid,
            "session_id": payload.session_id,
            "provider": "wallet",
            "reference_id": ref_code,
            "description": (
                "Ücretli ders kaydı (emanet bloke)"
                if payload.target_type == "classroom"
                else "Ücretli kulüp bileti (emanet bloke)"
            ),
        },
        db=db,
    )

    if payload.target_type == "classroom":
        payment_status = _mark_classroom_paid(
            user_id=clean_uid,
            class_id=clean_tid,
            amount=amount,
            session_id=payload.session_id,
            payment_choice=(payload.payment_choice or "per_session").strip().lower(),
            tx_ref=ref_code,
            db=db,
        )
        extra_info: Dict[str, Any] = {"payment_status": payment_status}
    else:
        ev_info = _mark_event_paid(user_id=clean_uid, event_id=clean_tid, db=db)
        extra_info = ev_info

    return {
        "success": True,
        "access_granted": True,
        "enrolled": True,
        "target_type": payload.target_type,
        "target_id": clean_tid,
        "locked_amount": amount,
        "currency": currency,
        "wallet": updated_wallet,
        "transaction": tx,
        **extra_info,
    }


@router.post("/settle", status_code=status.HTTP_200_OK)
def settle_escrow_endpoint(
    payload: WalletEscrowActionRequest,
    db: Any = Depends(get_db),
):
    """Tamamlanan oturumun bloke bakiyesini %88 eğitmen / %12 platform olarak çözümler."""
    return settle_target_escrow(
        target_type=payload.target_type,
        target_id=payload.target_id.strip(),
        host_id=payload.host_id,
        session_id=payload.session_id,
        db=db,
    )


@router.post("/refund", status_code=status.HTTP_200_OK)
def refund_escrow_endpoint(
    payload: WalletEscrowActionRequest,
    db: Any = Depends(get_db),
):
    """İptal veya no-show durumunda bloke bakiyeleri katılımcı cüzdanlarına geri iade eder."""
    return refund_target_escrow(
        target_type=payload.target_type,
        target_id=payload.target_id.strip(),
        reason=payload.reason or "no_show",
        session_id=payload.session_id,
        db=db,
    )


def _parse_iso_dt(raw: Any) -> Optional[datetime]:
    if not raw:
        return None
    if isinstance(raw, datetime):
        return raw.replace(tzinfo=timezone.utc) if raw.tzinfo is None else raw.astimezone(timezone.utc)
    try:
        s = str(raw).strip()
        if not s:
            return None
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        dt = datetime.fromisoformat(s)
        return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)
    except Exception:
        return None


def _update_user_pro_fields_safe(db: Any, user_id: str, updates: Dict[str, Any]) -> None:
    if not user_id:
        return

    def _apply_to(client: Any, label: str) -> None:
        if client is None:
            return
        candidate = dict(updates)
        for _ in range(6):
            if not candidate:
                return
            try:
                client.table("users").update(candidate).eq("id", user_id).execute()
                return
            except Exception as exc:
                err_text = str(exc)
                m = re.search(r"Could not find the '([^']+)' column", err_text)
                if not m:
                    m = re.search(r'column "([^"]+)" of relation "[^"]+" does not exist', err_text)
                if m and m.group(1) in candidate:
                    candidate.pop(m.group(1), None)
                    continue
                logger.warning(f"[Wallet Purchase Pro:{label}] Users update warning for {user_id}: {exc}")
                return

    write_db = get_write_db() or db
    _apply_to(write_db, "PrimaryDB")
    try:
        from app.core.local_db import LocalDatabaseClient
        _apply_to(LocalDatabaseClient(), "LocalDB")
    except Exception:
        pass


@router.post("/purchase-pro", status_code=status.HTTP_200_OK)
def purchase_pro_with_wallet(
    payload: WalletPurchaseProRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
    db: Any = Depends(get_db),
):
    """
    Cüzdan bakiyesiyle Aylık (+30 gün) veya Yıllık (+365 gün) PRO abonelik satın alma / yenileme:
    - JWT current_user kimliğini doğrular (başkası adına işlem engeli / IDOR koruması).
    - user_wallets.available_balance < amount -> 402 ('PRO üyelik için cüzdan bakiyeniz yetersiz.')
    - available_balance -= amount
    - wallet_transactions'a tx_type = 'subscription_payment' yazar
    - users tablosunda is_pro=True, plan_tier='pro', subscription_status='active' ve
      pro_expires_at alanını mevcut sürenin üzerine +30 / +365 gün ekleyerek günceller.
    """
    auth_uid = str(current_user.get("id") or "").strip()
    req_uid = payload.user_id.strip()
    is_admin = str(current_user.get("role") or "").strip().lower() == "admin"
    if req_uid and auth_uid and req_uid.lower() != auth_uid.lower() and not is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Başka bir kullanıcı adına PRO abonelik satın alınamaz.",
        )
    clean_uid = req_uid if (is_admin and req_uid) else auth_uid
    if not clean_uid:
        raise HTTPException(status_code=400, detail="user_id zorunludur.")

    amount = _round_money(payload.amount)
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Abonelik tutarı 0'dan büyük olmalıdır.")

    currency = (payload.currency or "TRY").strip().upper()
    plan_period = payload.plan_period
    add_days = 365 if plan_period == "yearly" else 30

    active_db = db if db is not None else get_db()

    # İlk PRO ödemesinde davet kodu indirimi (1 aylık liste fiyatının %10'u, tek seferlik)
    referral_warning: Optional[str] = None
    discount_amount = 0.0
    base_price = amount
    try:
        from app.api.v1.endpoints.referrals import (
            DEFAULT_PRO_PRICES,
            apply_referral_code_for_user,
            compute_referral_amounts,
            _load_referrals_rows,
            _lookup_user_by_id,
        )
        if currency in DEFAULT_PRO_PRICES:
            base_price = float(DEFAULT_PRO_PRICES[currency][plan_period])

        user_row_pre = _lookup_user_by_id(active_db, clean_uid) or {}
        is_first_pro = not bool(user_row_pre.get("is_pro"))
        existing_refs = _load_referrals_rows(active_db, referred_user_id=clean_uid)
        already_converted_ref = any(
            str(r.get("status") or "").lower() in ("locked", "available", "paid", "reversed")
            for r in existing_refs
        )

        has_valid_referral = False
        if payload.ref_code and payload.ref_code.strip():
            ref_res = apply_referral_code_for_user(
                user_id=clean_uid,
                ref_code=payload.ref_code,
                display_name=str(current_user.get("full_name") or current_user.get("username") or ""),
                currency=currency,
                db=active_db,
            )
            if ref_res.get("ok"):
                has_valid_referral = True
            else:
                referral_warning = str(ref_res.get("message") or "Geçersiz davet kodu.")
        elif is_first_pro and not already_converted_ref:
            ref_by = str(user_row_pre.get("referred_by") or "").strip()
            has_pending = any(
                str(r.get("status") or "").lower() == "pending" for r in existing_refs
            )
            if (ref_by and ref_by.lower() != clean_uid.lower()) or has_pending:
                has_valid_referral = True

        if is_first_pro and not already_converted_ref and has_valid_referral:
            discount_amount = compute_referral_amounts(currency)["discount_amount"]
    except Exception as ref_apply_exc:
        logger.debug(f"[Wallet Purchase Pro] Referral discount check notice: {ref_apply_exc}")

    final_amount = max(0.0, _round_money(base_price - discount_amount))
    if final_amount <= 0:
        final_amount = amount

    wallet = get_or_create_wallet(clean_uid, db=db, default_currency=currency)
    if wallet["available_balance"] < final_amount:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail="PRO üyelik için cüzdan bakiyeniz yetersiz.",
        )

    # 1. Kullanılabilir bakiyeyi indirimli final_amount üzerinden düş ve kaydet
    wallet["available_balance"] = _round_money(wallet["available_balance"] - final_amount)
    updated_wallet = _persist_wallet(wallet, db=db)

    # 2. wallet_transactions tablosuna subscription_payment kaydı ekle
    ref_id = f"pro_w_{uuid.uuid4().hex[:12]}"
    period_label = "Yıllık (+365 gün)" if plan_period == "yearly" else "Aylık (+30 gün)"
    discount_note = f" (Davet indirimi: -{discount_amount:.2f} {currency})" if discount_amount > 0 else ""
    tx = _insert_wallet_tx(
        {
            "id": str(uuid.uuid4()),
            "user_id": clean_uid,
            "tx_type": "subscription_payment",
            "amount": final_amount,
            "currency": currency,
            "status": "completed",
            "target_type": "pro_subscription",
            "target_id": plan_period,
            "provider": "wallet",
            "reference_id": ref_id,
            "description": f"VocaShip PRO {period_label} Abonelik (Cüzdan){discount_note}",
        },
        db=db,
    )

    # 3. Mevcut pro_expires_at varsa üzerine ekle, yoksa şimdiki UTC zamanından başlat
    now_utc = datetime.now(timezone.utc)
    base_dt = now_utc
    if active_db is not None:
        try:
            u_res = active_db.table("users").select("pro_expires_at").eq("id", clean_uid).limit(1).execute()
            if u_res.data and len(u_res.data) > 0:
                existing_exp = _parse_iso_dt(u_res.data[0].get("pro_expires_at"))
                if existing_exp is not None and existing_exp > now_utc:
                    base_dt = existing_exp
        except Exception as exc:
            logger.debug(f"[Wallet Purchase Pro] Existing pro_expires_at lookup notice: {exc}")

    new_expires_at = (base_dt + timedelta(days=add_days)).isoformat()
    _update_user_pro_fields_safe(
        active_db,
        clean_uid,
        {
            "is_pro": True,
            "plan_tier": "pro",
            "subscription_status": "active",
            "pro_expires_at": new_expires_at,
        },
    )

    # İlk PRO ödemesinde davet eden varsa sabit 1 aylık indirimli net tutar × %30 komisyonu 14 gün kilitli işle
    try:
        from app.api.v1.endpoints.referrals import credit_referral_on_first_pro_payment
        credit_referral_on_first_pro_payment(
            referred_user_id=clean_uid,
            plan_period=plan_period,
            gross_amount=final_amount,
            currency=currency,
            transaction_id=ref_id,
            db=active_db,
        )
    except Exception as ref_exc:
        logger.debug(f"[Wallet Purchase Pro] Referral credit notice for {clean_uid}: {ref_exc}")

    return {
        "success": True,
        "user_id": clean_uid,
        "plan_period": plan_period,
        "is_pro": True,
        "plan_tier": "pro",
        "subscription_status": "active",
        "pro_expires_at": new_expires_at,
        "base_price": base_price,
        "discount_amount": discount_amount,
        "final_amount": final_amount,
        "wallet": updated_wallet,
        "transaction": tx,
        **({"referral_warning": referral_warning} if referral_warning else {}),
    }


def _mask_iban(raw_iban: Optional[str]) -> str:
    clean = re.sub(r"\s+", "", str(raw_iban or "")).upper()
    if len(clean) <= 6:
        return clean
    return f"{clean[:4]} •••• •••• {clean[-4:]}"


def _compute_payout_summary(user_id: str, db: Any = None) -> Dict[str, Any]:
    """
    Yalnızca platform içi kazançlardan (instructor_earning + kilidi açılmış referans komisyonları)
    önceki payout_withdrawal taleplerini düşerek para birimi bazlı çekilebilir hakedişi hesaplar.
    """
    clean_uid = str(user_id or "").strip()
    currencies = ("TRY", "USD", "EUR")
    earned: Dict[str, float] = {c: 0.0 for c in currencies}
    withdrawn: Dict[str, float] = {c: 0.0 for c in currencies}
    withdrawal_rows: List[Dict[str, Any]] = []
    seen_tx_ids: set[str] = set()
    seen_ref_ids: set[str] = set()

    def _consume_wallet_tx(row: Dict[str, Any]) -> None:
        rid = str(row.get("id") or "")
        if rid:
            if rid in seen_tx_ids:
                return
            seen_tx_ids.add(rid)
        tx_type = str(row.get("tx_type") or "").strip().lower()
        tx_status = str(row.get("status") or "").strip().lower()
        cur = str(row.get("currency") or "TRY").strip().upper()
        if cur not in earned:
            cur = "TRY"
        amt = max(0.0, _round_money(row.get("amount") or 0))
        if tx_type in ("instructor_earning", "referral_earning", "referral_commission"):
            if tx_status in ("completed", "available", "paid", ""):
                earned[cur] = _round_money(earned[cur] + amt)
                ref_id = str(row.get("reference_id") or "").strip()
                if ref_id and tx_type != "instructor_earning":
                    seen_ref_ids.add(ref_id)
        elif tx_type == "payout_withdrawal":
            withdrawal_rows.append(dict(row))
            if tx_status not in ("rejected", "cancelled", "failed"):
                withdrawn[cur] = _round_money(withdrawn[cur] + amt)

    # 1. Bellek içi wallet_transactions
    for item in IN_MEMORY_WALLET_TXS:
        if str(item.get("user_id") or "").strip() == clean_uid:
            _consume_wallet_tx(item)

    active_db = db if db is not None else get_db()
    # 2. Uzak DB wallet_transactions (varsa)
    if active_db is not None and clean_uid:
        try:
            res = (
                active_db.table("wallet_transactions")
                .select("*")
                .eq("user_id", clean_uid)
                .order("created_at", desc=True)
                .limit(500)
                .execute()
            )
            for row in (res.data or []):
                _consume_wallet_tx(dict(row))
        except Exception as exc:
            logger.debug(f"[Payout Summary] wallet_transactions fallback: {exc}")

    # 3. Kilidi açılmış referans komisyonları (referrals tablosu, status='available')
    try:
        from app.api.v1.endpoints.referrals import _load_referrals_rows

        ref_rows = _load_referrals_rows(db=active_db, referrer_id=clean_uid)
        for r in ref_rows:
            r_id = str(r.get("id") or "").strip()
            if r_id and r_id in seen_ref_ids:
                continue
            r_status = str(r.get("status") or "").strip().lower()
            if r_status == "available":
                cur = str(r.get("currency") or "TRY").strip().upper()
                if cur not in earned:
                    cur = "TRY"
                amt = max(0.0, _round_money(r.get("commission_amount") or 0))
                earned[cur] = _round_money(earned[cur] + amt)
    except Exception as exc:
        logger.debug(f"[Payout Summary] referrals lookup notice: {exc}")

    withdrawable_by_currency: Dict[str, float] = {
        c: max(0.0, _round_money(earned[c] - withdrawn[c]))
        for c in currencies
    }

    withdrawal_rows.sort(key=lambda x: str(x.get("created_at") or ""), reverse=True)
    pending_requests = [
        {
            "id": str(w.get("id") or ""),
            "amount": _round_money(w.get("amount") or 0),
            "currency": str(w.get("currency") or "TRY").upper(),
            "status": str(w.get("status") or "pending").lower(),
            "description": str(w.get("description") or ""),
            "created_at": str(w.get("created_at") or ""),
        }
        for w in withdrawal_rows[:20]
    ]

    # Kayıtlı ödeme profili (maskelenmiş)
    payout_profile: Optional[Dict[str, Any]] = None
    try:
        from app.api.v1.endpoints.payments import get_user_payout_profile

        prof = get_user_payout_profile(clean_uid, db=active_db)
        if prof:
            raw_iban = str(prof.get("iban") or prof.get("payout_email") or "").strip()
            payout_profile = {
                "account_holder": str(prof.get("legal_full_name") or prof.get("full_name") or "").strip(),
                "iban_masked": _mask_iban(raw_iban),
                "country_code": str(prof.get("country_code") or prof.get("country") or "TR").upper(),
                "has_national_id": bool(str(prof.get("identity_number") or "").strip()),
            }
    except Exception as exc:
        logger.debug(f"[Payout Summary] payout_profile notice: {exc}")

    return {
        "user_id": clean_uid,
        "earned_by_currency": earned,
        "withdrawn_by_currency": withdrawn,
        "withdrawable_by_currency": withdrawable_by_currency,
        "withdrawable_balance": withdrawable_by_currency,
        "min_limits": MIN_WITHDRAWAL_BY_CURRENCY,
        "payout_profile": payout_profile,
        "pending_requests": pending_requests,
    }


def _save_payout_profile_for_withdrawal(
    user_id: str,
    currency: str,
    account_holder: str,
    iban_clean: str,
    national_id_clean: Optional[str],
    db: Any = None,
) -> None:
    is_tr = currency == "TRY"
    now_iso = datetime.now(timezone.utc).isoformat()
    profile_payload: Dict[str, Any] = {
        "user_id": user_id,
        "full_name": account_holder,
        "legal_full_name": account_holder,
        "iban": iban_clean,
        "country": "TR" if is_tr else "GLOBAL",
        "country_code": "TR" if is_tr else "INTL",
        "payout_method": "iban_tr" if is_tr else "intl_bank",
        "updated_at": now_iso,
    }
    if is_tr and national_id_clean:
        profile_payload["identity_number"] = national_id_clean

    try:
        from app.api.v1.endpoints.payments import IN_MEMORY_PAYOUT_PROFILES

        IN_MEMORY_PAYOUT_PROFILES[user_id] = dict(profile_payload)
    except Exception:
        pass

    active_db = db if db is not None else get_db()
    if active_db is None:
        return
    candidate = dict(profile_payload)
    for _ in range(5):
        if not candidate:
            return
        try:
            active_db.table("payout_profiles").upsert(candidate, on_conflict="user_id").execute()
            return
        except Exception as exc:
            err_s = str(exc)
            removed = None
            for col in ("legal_full_name", "country_code", "payout_method", "identity_number", "updated_at"):
                if col in candidate and (f"'{col}'" in err_s or f'"{col}"' in err_s):
                    removed = col
                    break
            if removed:
                candidate.pop(removed, None)
                continue
            logger.debug(f"[Withdraw] payout_profiles upsert fallback: {exc}")
            return


@router.get("/payout-summary", status_code=status.HTTP_200_OK)
def get_payout_summary(
    user_id: str = Query(..., description="Kullanıcı benzersiz kimliği"),
    db: Any = Depends(get_db),
):
    """
    Yalnızca eğitmen (%88) ve kilidi açılmış referans kazançlarından önceki çekim taleplerini
    düşerek para birimi bazlı çekilebilir hakediş özetini döndürür.
    """
    clean_uid = str(user_id or "").strip()
    if not clean_uid:
        raise HTTPException(status_code=400, detail="user_id parametresi zorunludur.")
    return _compute_payout_summary(clean_uid, db=db)


@router.post("/withdraw", status_code=status.HTTP_200_OK)
def request_wallet_withdrawal(
    payload: WalletWithdrawRequest,
    db: Any = Depends(get_db),
):
    """
    Eğitmen (%88) ve kilidi açılmış referans kazançları için para çekme talebi oluşturur.
    Kartla yüklenen bakiyeler çekilemez.
    """
    clean_uid = payload.user_id.strip()
    if not clean_uid:
        raise HTTPException(status_code=400, detail="user_id zorunludur.")

    currency = str(payload.currency or "TRY").strip().upper()
    if currency not in MIN_WITHDRAWAL_BY_CURRENCY:
        raise HTTPException(status_code=400, detail="Desteklenmeyen para birimi.")

    amount = _round_money(payload.amount)
    min_limit = MIN_WITHDRAWAL_BY_CURRENCY[currency]
    if amount < min_limit:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Minimum çekim tutarı {min_limit:.0f} {currency} olmalıdır.",
        )

    account_holder = payload.account_holder.strip()
    if len(account_holder) < 2:
        raise HTTPException(status_code=400, detail="Hesap sahibi ad soyad zorunludur.")

    iban_clean = re.sub(r"\s+", "", payload.iban_or_account or "").upper()
    national_id_clean = re.sub(r"\s+", "", str(payload.national_id or ""))

    if currency == "TRY":
        if not re.match(r"^TR[0-9]{24}$", iban_clean):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="TRY çekimi için IBAN 'TR' ile başlamalı ve 26 karakter olmalıdır.",
            )
        if not re.match(r"^[0-9]{11}$", national_id_clean):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="TRY çekimi için T.C. Kimlik No 11 haneli rakam olmalıdır.",
            )
    else:
        if len(iban_clean) < 6:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Geçerli bir IBAN veya banka hesap numarası girin.",
            )

    with _WITHDRAW_LOCK:
        summary = _compute_payout_summary(clean_uid, db=db)
        withdrawable = _round_money(summary["withdrawable_by_currency"].get(currency, 0.0))
        if amount > withdrawable:
            raise HTTPException(
                status_code=status.HTTP_402_PAYMENT_REQUIRED,
                detail="Çekilebilir hakediş bakiyeniz yetersiz.",
            )

        _save_payout_profile_for_withdrawal(
            user_id=clean_uid,
            currency=currency,
            account_holder=account_holder,
            iban_clean=iban_clean,
            national_id_clean=national_id_clean or None,
            db=db,
        )

        # Cüzdan bakiyesini (aynı para birimindeyse) düşür; negatif olmasını engelle
        wallet = get_or_create_wallet(clean_uid, db=db, default_currency=currency)
        if str(wallet.get("currency") or "").upper() == currency and wallet["available_balance"] > 0:
            wallet["available_balance"] = max(0.0, _round_money(wallet["available_balance"] - amount))
            wallet = _persist_wallet(wallet, db=db)

        tx = _insert_wallet_tx(
            {
                "id": str(uuid.uuid4()),
                "user_id": clean_uid,
                "tx_type": "payout_withdrawal",
                "amount": amount,
                "currency": currency,
                "status": "pending",
                "provider": "bank_payout",
                "reference_id": f"wdr_{uuid.uuid4().hex[:12]}",
                "description": f"Hakediş Çekim Talebi ({_mask_iban(iban_clean)})",
            },
            db=db,
        )

        updated_summary = _compute_payout_summary(clean_uid, db=db)

    return {
        "success": True,
        "message": "Talebiniz alındı ve incelemeye gönderildi.",
        "transaction": tx,
        "wallet": wallet,
        "payout_summary": updated_summary,
    }
