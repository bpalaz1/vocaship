import os
import re
import hmac
import json
import uuid
import hashlib
import urllib.request
import urllib.error
from datetime import datetime, timezone, timedelta
from typing import Optional, Dict, Any, Literal
from pydantic import BaseModel
from fastapi import APIRouter, HTTPException, Depends, Query, Request, status
from supabase import Client
from app.core.database import get_db, get_write_db
from app.core.local_db import LocalDatabaseClient
from app.api.v1.endpoints.auth import require_sandbox_or_admin
from app.schemas.classroom import PayoutProfileUpsert, CheckoutRequest, WebhookPaymentRequest
from app.services import payment_service, marketplace_payment_service

router = APIRouter()
_local_payment_db = LocalDatabaseClient()
PRO_CHECKOUT_SESSIONS: Dict[str, Dict[str, Any]] = {}

# Bellek içi yedek havuz (Veritabanı veya ağ kesintilerinde bile çalışmayı garanti eder)
IN_MEMORY_PAYOUT_PROFILES: Dict[str, Dict[str, Any]] = {}


def _normalize_country_code(raw_country_code: Optional[str], raw_country: Optional[str] = None) -> str:
    candidate = (raw_country_code or raw_country or "TR").strip().upper()
    if not candidate:
        return "TR"
    if candidate in ("GLOBAL", "INTL", "INTERNATIONAL", "OTHER"):
        return "INTL"
    if re.match(r"^[A-Z]{2}$", candidate):
        return candidate
    return "INTL"


def _resolve_payout_method(
    country_code: str,
    raw_method: Optional[str] = None,
    iban: Optional[str] = None,
    payout_email: Optional[str] = None,
) -> str:
    if country_code == "TR":
        return "tr_iban"
    method = (raw_method or "").strip().lower()
    if method in ("intl_bank", "wise_payoneer"):
        return method
    if (payout_email or "").strip() and not (iban or "").strip():
        return "wise_payoneer"
    return "intl_bank"


def _mask_iban(raw_iban: Optional[str]) -> str:
    clean = re.sub(r"\s+", "", str(raw_iban or "")).upper()
    if not clean:
        return ""
    if len(clean) <= 4:
        return "****"
    last4 = clean[-4:]
    if re.match(r"^[A-Z]{2}", clean):
        return f"{clean[:2]}** **** **** {last4}"
    return f"**** **** {last4}"


def _mask_identity_number(raw_id: Optional[str]) -> Optional[str]:
    clean = re.sub(r"\D", "", str(raw_id or ""))
    if not clean:
        return None
    if len(clean) <= 4:
        return "****"
    return f"{'*' * (len(clean) - 4)}{clean[-4:]}"


def _mask_profile_for_response(profile: Dict[str, Any]) -> Dict[str, Any]:
    country_code = _normalize_country_code(profile.get("country_code"), profile.get("country"))
    is_tr = country_code == "TR"
    raw_iban = str(profile.get("iban") or "").strip()
    raw_identity = str(profile.get("identity_number") or "").strip()
    payout_email = str(profile.get("payout_email") or "").strip() or None
    swift_bic = str(profile.get("swift_bic") or "").strip().upper() or None
    payout_method = _resolve_payout_method(
        country_code=country_code,
        raw_method=profile.get("payout_method"),
        iban=raw_iban,
        payout_email=payout_email,
    )

    masked = dict(profile)
    masked["country"] = "TR" if is_tr else "GLOBAL"
    masked["country_code"] = country_code
    masked["payout_method"] = payout_method
    masked["iban"] = _mask_iban(raw_iban) if raw_iban else ""
    masked["identity_number"] = _mask_identity_number(raw_identity) if (is_tr and raw_identity) else None
    masked["swift_bic"] = swift_bic if not is_tr else None
    masked["payout_email"] = payout_email if not is_tr else None
    masked["has_iban"] = bool(raw_iban)
    masked["has_identity_number"] = bool(is_tr and raw_identity)
    return masked


def get_user_payout_profile(user_id: str, db: Optional[Client] = None) -> Optional[Dict[str, Any]]:
    """Kullanıcının IBAN / Hakediş profilini getirir."""
    if not user_id:
        return None

    mem_profile = IN_MEMORY_PAYOUT_PROFILES.get(user_id)
    if db:
        try:
            res = db.table("payout_profiles").select("*").eq("user_id", user_id).execute()
            if res.data and len(res.data) > 0:
                profile = dict(res.data[0])
                # Uzak DB şemasında henüz yeni sütunlar yoksa bellek içi alanlarla tamamla
                if mem_profile:
                    for ext_key in ("country_code", "payout_method", "swift_bic", "payout_email"):
                        if not profile.get(ext_key) and mem_profile.get(ext_key):
                            profile[ext_key] = mem_profile[ext_key]
                IN_MEMORY_PAYOUT_PROFILES[user_id] = profile
                return profile
        except Exception as e:
            print(f"[DB Get Payout Profile Error]: {e}")

    return mem_profile


def has_payout_profile(user_id: str, db: Optional[Client] = None) -> bool:
    """Kullanıcının geçerli bir ödeme / hakediş profili olup olmadığını kontrol eder."""
    profile = get_user_payout_profile(user_id, db=db)
    if not profile:
        return False
    country_code = _normalize_country_code(profile.get("country_code"), profile.get("country"))
    if country_code != "TR":
        return bool(
            (profile.get("full_name") or profile.get("legal_full_name"))
            and (profile.get("iban") or profile.get("payout_email") or str(profile.get("country") or "").upper() == "GLOBAL")
        )
    return bool(profile.get("iban"))


@router.get("/payout-profile", status_code=status.HTTP_200_OK)
def get_payout_profile_endpoint(
    user_id: str = Query(..., description="Kullanıcı benzersiz ID'si"),
    db: Client = Depends(get_db)
):
    """
    Kullanıcının IBAN / Hakediş kaydını kontrol eder.
    Hassas kimlik/IBAN alanları maskelenerek döndürülür (örn: TR** **** **** 1234).
    """
    if not user_id.strip():
        raise HTTPException(status_code=400, detail="user_id parametresi zorunludur.")

    profile = get_user_payout_profile(user_id=user_id.strip(), db=db)
    if profile:
        return {
            "has_profile": True,
            "profile": _mask_profile_for_response(profile)
        }
    return {
        "has_profile": False,
        "profile": None
    }


@router.post("/payout-profile", status_code=status.HTTP_200_OK)
def upsert_payout_profile_endpoint(
    payload: PayoutProfileUpsert,
    db: Client = Depends(get_db)
):
    """
    Türkiye ('TR') ve Uluslararası ('INTL' / ISO ülke kodu) kullanıcılar için
    hakediş profilini payout_profiles tablosuna geri uyumlu şekilde upsert eder.
    - identity_number (TCKN/VKN) yalnızca country_code == 'TR' için zorunludur.
    - Uluslararası kullanıcılar için identity_number = None bırakılır; intl_bank (IBAN + opsiyonel SWIFT/BIC)
      veya wise_payoneer (payout_email) desteklenir.
    """
    user_id = payload.user_id.strip()
    if not user_id:
        raise HTTPException(status_code=400, detail="user_id zorunludur.")

    country_code = _normalize_country_code(payload.country_code, payload.country)
    is_tr = country_code == "TR"
    legacy_country = "TR" if is_tr else "GLOBAL"

    full_name = (payload.legal_full_name or payload.full_name or "").strip()
    if not full_name:
        raise HTTPException(status_code=400, detail="Hesap sahibi Yasal Ad Soyad alanı zorunludur.")

    account_type = (payload.account_type or "individual").strip().lower()
    if account_type not in ("individual", "company"):
        account_type = "individual"

    existing = get_user_payout_profile(user_id, db=db)
    payout_method = _resolve_payout_method(
        country_code=country_code,
        raw_method=payload.payout_method,
        iban=payload.iban,
        payout_email=payload.payout_email,
    )

    clean_iban = ""
    identity_number: Optional[str] = None
    swift_bic: Optional[str] = None
    payout_email: Optional[str] = None

    if is_tr:
        raw_id = (payload.identity_number or "").strip()
        if ("*" in raw_id or not raw_id) and existing and existing.get("identity_number"):
            identity_number = re.sub(r"\D", "", str(existing.get("identity_number") or ""))
        else:
            identity_number = re.sub(r"\D", "", raw_id)

        if account_type == "company":
            if len(identity_number) != 10:
                raise HTTPException(
                    status_code=400,
                    detail="Türkiye şirket / serbest meslek hesapları için 10 haneli VKN zorunludur.",
                )
        else:
            if len(identity_number) != 11:
                raise HTTPException(
                    status_code=400,
                    detail="Türkiye bireysel hesapları için 11 haneli T.C. Kimlik Numarası (TCKN) zorunludur.",
                )

        raw_iban = (payload.iban or "").strip()
        if "*" in raw_iban and existing and existing.get("iban"):
            clean_iban = re.sub(r"\s+", "", str(existing.get("iban") or "")).upper()
        else:
            clean_iban = re.sub(r"\s+", "", raw_iban).upper()

        if not clean_iban or not re.match(r"^TR[0-9A-Z]{24}$", clean_iban):
            raise HTTPException(
                status_code=400,
                detail="Türkiye için 26 haneli geçerli bir TR IBAN numarası girilmelidir.",
            )
    else:
        # Uluslararası kullanıcılar için TCKN / VKN kesinlikle istenmez
        identity_number = None
        if payout_method == "wise_payoneer":
            payout_email = (payload.payout_email or "").strip().lower()
            if not payout_email or not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", payout_email):
                raise HTTPException(
                    status_code=400,
                    detail="Please enter a valid Wise / Payoneer / Stripe account email address.",
                )
            clean_iban = ""
            swift_bic = None
        else:
            payout_method = "intl_bank"
            raw_iban = (payload.iban or "").strip()
            if "*" in raw_iban and existing and existing.get("iban"):
                clean_iban = re.sub(r"\s+", "", str(existing.get("iban") or "")).upper()
            else:
                clean_iban = re.sub(r"\s+", "", raw_iban).upper()

            if not clean_iban or not re.match(r"^[A-Z]{2}[0-9A-Z]{13,32}$", clean_iban):
                raise HTTPException(
                    status_code=400,
                    detail="Please enter a valid international IBAN (e.g., DE89..., GB29...).",
                )

            raw_swift = re.sub(r"\s+", "", (payload.swift_bic or "").strip()).upper()
            if raw_swift:
                if not re.match(r"^[A-Z0-9]{8}([A-Z0-9]{3})?$", raw_swift):
                    raise HTTPException(
                        status_code=400,
                        detail="SWIFT / BIC code must be 8 or 11 alphanumeric characters.",
                    )
                swift_bic = raw_swift
            else:
                swift_bic = None
            payout_email = (payload.payout_email or "").strip().lower() or None

    now_iso = datetime.now(timezone.utc).isoformat()

    extended_fields = {
        "country": legacy_country,
        "country_code": country_code,
        "payout_method": payout_method,
        "full_name": full_name,
        "account_type": account_type,
        "legal_full_name": full_name,
        "identity_number": identity_number,
        "iban": clean_iban,
        "swift_bic": swift_bic,
        "payout_email": payout_email,
        "updated_at": now_iso,
    }
    legacy_core_fields = {
        "country": legacy_country,
        "full_name": full_name,
        "account_type": account_type,
        "legal_full_name": full_name,
        "identity_number": identity_number or "",
        "iban": clean_iban or (payout_email or ""),
        "updated_at": now_iso,
    }

    if existing:
        if db:
            try:
                db.table("payout_profiles").update(extended_fields).eq("user_id", user_id).execute()
            except Exception as e:
                print(f"[DB Payout Profile Extended Update Fallback]: {e}")
                try:
                    db.table("payout_profiles").update(legacy_core_fields).eq("user_id", user_id).execute()
                except Exception as e2:
                    print(f"[DB Payout Profile Legacy Update Error]: {e2}")
        saved_profile = {**existing, **extended_fields}
    else:
        profile_id = str(uuid.uuid4())
        insert_extended = {
            "id": profile_id,
            "user_id": user_id,
            **extended_fields,
            "created_at": now_iso,
        }
        insert_legacy = {
            "id": profile_id,
            "user_id": user_id,
            **legacy_core_fields,
            "created_at": now_iso,
        }
        if db:
            try:
                db.table("payout_profiles").insert(insert_extended).execute()
            except Exception as e:
                print(f"[DB Payout Profile Extended Insert Fallback]: {e}")
                try:
                    db.table("payout_profiles").insert(insert_legacy).execute()
                except Exception as e2:
                    print(f"[DB Payout Profile Legacy Insert Error]: {e2}")
        saved_profile = insert_extended

    sync_result = marketplace_payment_service.sync_submerchant_profile(saved_profile, db=db)
    saved_profile = sync_result.get("profile", saved_profile)
    IN_MEMORY_PAYOUT_PROFILES[user_id] = saved_profile

    return {
        "success": True,
        "has_profile": True,
        "sub_merchant_key": sync_result.get("sub_merchant_key"),
        "sub_merchant_provider": sync_result.get("provider"),
        "profile": _mask_profile_for_response(saved_profile)
    }


# =========================================================================
# FAZ 5: ÖDEME GEÇİDİ, SPLIT PAYMENT, WEBHOOK & HAKEDİŞ RAPORU
# =========================================================================

@router.post("/checkout", status_code=status.HTTP_200_OK)
def create_checkout_endpoint(
    payload: CheckoutRequest,
    db: Client = Depends(get_db)
):
    """
    Ücretli ders için Split Payment (%12 platform, %88 eğitmen) ödeme oturumu başlatır.
    İyziCo veya Stripe anahtarları tanımlıysa sağlayıcı oturumu, değilse güvenli Sandbox URL döner.
    """
    if not payload.user_id.strip() or not payload.class_id.strip():
        raise HTTPException(status_code=400, detail="user_id ve class_id alanları zorunludur.")

    result = payment_service.create_checkout_session(
        user_id=payload.user_id.strip(),
        class_id=payload.class_id.strip(),
        session_id=payload.session_id,
        db=db
    )

    if "error" in result:
        if result["error"] == "CLASS_NOT_FOUND":
            raise HTTPException(status_code=404, detail=result.get("message", "Sınıf bulunamadı."))
        elif result["error"] == "FREE_CLASS":
            return result
        raise HTTPException(status_code=400, detail=result.get("message", "Ödeme oturumu açılamadı."))

    return result


@router.post("/webhook", status_code=status.HTTP_200_OK)
def payment_webhook_endpoint(
    payload: WebhookPaymentRequest,
    db: Client = Depends(get_db)
):
    """
    Ödeme sağlayıcıdan veya Sandbox onayından gelen başarılı ödeme bildirimini işler:
    1. session_attendees tablosunda öğrencinin kaydını payment_status='paid' (veya 'subscription_active') yapar.
    2. Öğrencinin derse ve canlı odaya katılım kilidini anında açar.
    """
    if not payload.transaction_id.strip():
        raise HTTPException(status_code=400, detail="transaction_id zorunludur.")

    if payload.status != "success":
        return {
            "success": False,
            "transaction_id": payload.transaction_id,
            "message": "Ödeme başarısız veya iptal edilmiş durumda."
        }

    result = payment_service.process_successful_payment(
        transaction_id=payload.transaction_id.strip(),
        db=db,
        custom_data=payload.model_dump()
    )

    if "error" in result:
        raise HTTPException(status_code=404, detail=result.get("message", "İşlem bulunamadı."))

    return result


@router.get("/earnings", status_code=status.HTTP_200_OK)
def get_teacher_earnings_endpoint(
    teacher_id: str = Query(..., description="Eğitmenin benzersiz ID'si"),
    db: Client = Depends(get_db)
):
    """
    Eğitmenin verdiği ücretli derslerden elde ettiği toplam brüt tahsilatı,
    %12 platform altyapı komisyonunu ve net %88 IBAN hakedişini döndürür.
    """
    if not teacher_id.strip():
        raise HTTPException(status_code=400, detail="teacher_id parametresi zorunludur.")

    return payment_service.get_teacher_earnings(teacher_id=teacher_id.strip(), db=db)


@router.get("/payouts", status_code=status.HTTP_200_OK)
def get_teacher_payouts_endpoint(
    teacher_id: str = Query(..., description="Eğitmenin benzersiz ID'si"),
    db: Client = Depends(get_db)
):
    """
    teacher_payouts tablosundan eğitmenin planlanan (scheduled) ve tamamlanan (paid)
    tüm hakediş kalemlerini, toplam bekleyen bakiyesini ve toplam ödenen tutarını döndürür.
    """
    if not teacher_id.strip():
        raise HTTPException(status_code=400, detail="teacher_id parametresi zorunludur.")

    return payment_service.get_teacher_payouts(teacher_id=teacher_id.strip(), db=db)


class ClassroomCheckoutRequest(BaseModel):
    user_id: str
    class_id: str
    payment_choice: Literal["per_session", "monthly"] = "per_session"
    session_id: Optional[str] = None


class ClassroomSandboxConfirmRequest(BaseModel):
    transaction_id: Optional[str] = None
    user_id: Optional[str] = None
    class_id: Optional[str] = None
    payment_choice: Optional[str] = None
    session_id: Optional[str] = None


class MarketplaceCheckoutRequest(BaseModel):
    user_id: str
    source_type: Literal["classroom", "event"] = "classroom"
    source_id: str
    payment_choice: Literal["per_session", "monthly", "ticket"] = "per_session"
    session_id: Optional[str] = None


class MarketplaceSandboxConfirmRequest(BaseModel):
    transaction_id: Optional[str] = None
    user_id: Optional[str] = None
    source_type: Literal["classroom", "event"] = "classroom"
    source_id: Optional[str] = None
    class_id: Optional[str] = None
    payment_choice: Optional[Literal["per_session", "monthly", "ticket"]] = None
    session_id: Optional[str] = None


def _is_paid_sessions_enabled() -> bool:
    return os.getenv("PAID_SESSIONS_ENABLED", "false").strip().lower() in (
        "true",
        "1",
        "yes",
        "on",
    )


@router.post("/marketplace/checkout", status_code=status.HTTP_200_OK)
def create_unified_marketplace_checkout_endpoint(
    payload: MarketplaceCheckoutRequest,
    db: Client = Depends(get_db),
):
    """
    Ücretli sınıf ('classroom') veya biletli kulüp ('event') için %88 / %12 split payment checkout oturumu.
    PAID_SESSIONS_ENABLED=false iken HTTP 403 döner.
    """
    if not _is_paid_sessions_enabled():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Ücretli oturum satışları yakında açılacaktır.",
        )

    if not payload.user_id.strip() or not payload.source_id.strip():
        raise HTTPException(status_code=400, detail="user_id ve source_id alanları zorunludur.")

    result = marketplace_payment_service.create_marketplace_checkout(
        user_id=payload.user_id.strip(),
        source_type=payload.source_type,
        source_id=payload.source_id.strip(),
        payment_choice=payload.payment_choice,
        session_id=payload.session_id,
        db=db,
    )
    if "error" in result:
        err = result["error"]
        if err in ("CLASS_NOT_FOUND", "EVENT_NOT_FOUND"):
            raise HTTPException(status_code=404, detail=result.get("message", "Kayıt bulunamadı."))
        if err == "AML_LIMIT_VIOLATION":
            raise HTTPException(status_code=422, detail=result.get("message", "Fiyat sınırları dışında."))
        raise HTTPException(status_code=400, detail=result.get("message", "Ödeme oturumu başlatılamadı."))

    return result


@router.post("/marketplace/confirm-sandbox", status_code=status.HTTP_200_OK)
def confirm_unified_marketplace_sandbox_endpoint(
    payload: MarketplaceSandboxConfirmRequest,
    request: Request,
    db: Client = Depends(get_db),
):
    """
    Sandbox test kartı onaylandığında webhook ile birebir aynı bilet, abonelik ve teacher_payouts kayıtlarını oluşturur.
    Canlı ortamda (ENV=production veya ALLOW_SANDBOX_PAYMENTS!=true) devre dışıdır.
    """
    require_sandbox_or_admin(request)
    resolved_src_id = (payload.source_id or payload.class_id or "").strip() or None
    if not (payload.transaction_id or (payload.user_id and resolved_src_id)):
        raise HTTPException(
            status_code=400,
            detail="transaction_id veya user_id + source_id zorunludur.",
        )

    result = marketplace_payment_service.fulfill_marketplace_payment(
        transaction_id=payload.transaction_id.strip() if payload.transaction_id else None,
        user_id=payload.user_id.strip() if payload.user_id else None,
        class_id=resolved_src_id if payload.source_type == "classroom" else None,
        source_type=payload.source_type,
        source_id=resolved_src_id,
        payment_choice=payload.payment_choice,
        session_id=payload.session_id,
        db=db,
    )
    if "error" in result:
        err = result["error"]
        if err in ("CLASS_NOT_FOUND", "EVENT_NOT_FOUND"):
            raise HTTPException(status_code=404, detail=result.get("message", "Kayıt bulunamadı."))
        raise HTTPException(status_code=400, detail=result.get("message", "Ödeme onaylanamadı."))

    return result


@router.post("/classroom/checkout", status_code=status.HTTP_200_OK)
def create_classroom_marketplace_checkout_endpoint(
    payload: ClassroomCheckoutRequest,
    db: Client = Depends(get_db)
):
    """
    Faz 5 Pazaryeri Split Payment Checkout oturumu başlatır.
    TRY derslerde iyzico Checkout Form (veya Sandbox), USD/EUR derslerde Stripe Connect (veya Sandbox) döner.
    AML fiyat limitlerini ve %12 / %88 hakediş paylaşımını hesaplar.
    """
    if not payload.user_id.strip() or not payload.class_id.strip():
        raise HTTPException(status_code=400, detail="user_id ve class_id alanları zorunludur.")

    result = marketplace_payment_service.create_class_checkout_session(
        user_id=payload.user_id.strip(),
        class_id=payload.class_id.strip(),
        payment_choice=payload.payment_choice,
        session_id=payload.session_id,
        db=db,
    )

    if "error" in result:
        err = result["error"]
        if err == "CLASS_NOT_FOUND":
            raise HTTPException(status_code=404, detail=result.get("message", "Sınıf bulunamadı."))
        if err == "AML_LIMIT_VIOLATION":
            raise HTTPException(status_code=422, detail=result.get("message", "Fiyat AML sınırları dışında."))
        raise HTTPException(status_code=400, detail=result.get("message", "Ödeme oturumu başlatılamadı."))

    return result


@router.post("/classroom/confirm-sandbox", status_code=status.HTTP_200_OK)
def confirm_classroom_sandbox_payment_endpoint(
    payload: ClassroomSandboxConfirmRequest,
    request: Request,
    db: Client = Depends(get_db)
):
    """
    Sandbox Checkout kart formu onaylandığında ödemeyi tamamlar:
    Canlı ortamda (ENV=production veya ALLOW_SANDBOX_PAYMENTS!=true) devre dışıdır.
    """
    require_sandbox_or_admin(request)
    if not (payload.transaction_id or (payload.user_id and payload.class_id)):
        raise HTTPException(status_code=400, detail="transaction_id veya user_id + class_id zorunludur.")

    result = marketplace_payment_service.fulfill_marketplace_payment(
        transaction_id=payload.transaction_id.strip() if payload.transaction_id else None,
        user_id=payload.user_id.strip() if payload.user_id else None,
        class_id=payload.class_id.strip() if payload.class_id else None,
        payment_choice=payload.payment_choice,
        session_id=payload.session_id,
        db=db,
    )

    if "error" in result:
        err = result["error"]
        if err == "CLASS_NOT_FOUND":
            raise HTTPException(status_code=404, detail=result.get("message", "Sınıf bulunamadı."))
        raise HTTPException(status_code=400, detail=result.get("message", "Ödeme onaylanamadı."))

    return result


@router.post("/iyzico/webhook", status_code=status.HTTP_200_OK)
async def iyzico_marketplace_webhook_endpoint(
    request: Request,
    db: Client = Depends(get_db)
):
    """
    iyzico Pazaryeri & Aylık Abonelik Webhook dinleyicisi.
    X-IYZ-SIGNATURE-V3 başlığını doğrular (veya X-Sandbox-Test: true kabul eder).
    - status=='SUCCESS' veya iyziEventType=='subscription.order.success' -> dersi / aboneliği aktive eder, hakediş planlar.
    - iyziEventType=='subscription.order.failure' -> class_subscriptions.status = 'past_due'.
    """
    raw_body = await request.body()
    sig_header = request.headers.get("X-IYZ-SIGNATURE-V3")
    is_sandbox = request.headers.get("X-Sandbox-Test", "").strip().lower() == "true"

    if not marketplace_payment_service.verify_iyzico_signature_v3(
        raw_body=raw_body,
        signature_header=sig_header,
        is_sandbox_test=is_sandbox,
    ):
        raise HTTPException(status_code=401, detail="Geçersiz iyzico webhook imzası.")

    try:
        data = json.loads(raw_body.decode("utf-8") or "{}")
    except Exception:
        raise HTTPException(status_code=400, detail="Geçersiz JSON payload.")

    meta = data.get("metadata") or data.get("customData") or {}
    if not isinstance(meta, dict):
        meta = {}

    event_type = str(data.get("iyziEventType") or data.get("eventType") or "").strip()
    status_val = str(data.get("status") or "").strip().upper()

    tx_id = data.get("transaction_id") or data.get("paymentId") or data.get("conversationId") or meta.get("transaction_id")
    user_id = data.get("user_id") or meta.get("user_id")
    source_type = data.get("source_type") or meta.get("source_type") or ("event" if (data.get("event_id") or meta.get("event_id")) else "classroom")
    class_id = data.get("class_id") or meta.get("class_id")
    source_id = data.get("source_id") or meta.get("source_id") or data.get("event_id") or meta.get("event_id") or class_id
    payment_choice = data.get("payment_choice") or meta.get("payment_choice")
    session_id = data.get("session_id") or meta.get("session_id")
    subscription_id = data.get("subscription_id") or data.get("subscriptionReferenceCode") or meta.get("subscription_id")

    if event_type in ("refund.success", "payment.refund", "payment.refunded") or status_val == "REFUNDED":
        res = marketplace_payment_service.mark_payout_refunded(
            transaction_id=str(tx_id) if tx_id else None,
            source_id=str(source_id) if source_id else None,
            user_id=str(user_id) if user_id else None,
            db=db,
        )
        return {"received": True, "provider": "iyzico", "event": event_type or "refund", **res}

    if event_type == "subscription.order.failure":
        res = marketplace_payment_service.mark_subscription_past_due(
            subscription_id=str(subscription_id) if subscription_id else None,
            class_id=str(class_id) if class_id else None,
            user_id=str(user_id) if user_id else None,
            db=db,
        )
        return {"received": True, "provider": "iyzico", "event": event_type, **res}

    if status_val == "SUCCESS" or event_type == "subscription.order.success":
        if not payment_choice and event_type == "subscription.order.success":
            payment_choice = "monthly"
        res = marketplace_payment_service.fulfill_marketplace_payment(
            transaction_id=str(tx_id) if tx_id else None,
            user_id=str(user_id) if user_id else None,
            class_id=str(class_id) if class_id else None,
            source_type=str(source_type),
            source_id=str(source_id) if source_id else None,
            payment_choice=str(payment_choice) if payment_choice else None,
            session_id=str(session_id) if session_id else None,
            db=db,
        )
        return {"received": True, "provider": "iyzico", "event": event_type or "payment.success", **res}

    return {"received": True, "provider": "iyzico", "ignored": True, "event": event_type, "status": status_val}


@router.post("/stripe/webhook", status_code=status.HTTP_200_OK)
async def stripe_connect_webhook_endpoint(
    request: Request,
    db: Client = Depends(get_db)
):
    """
    Stripe Connect & Subscription Webhook dinleyicisi.
    Stripe-Signature başlığını doğrular (veya X-Sandbox-Test: true kabul eder).
    - checkout.session.completed / invoice.paid -> dersi / aboneliği aktive eder, hakediş planlar.
    - invoice.payment_failed -> class_subscriptions.status = 'past_due'.
    """
    raw_body = await request.body()
    sig_header = request.headers.get("Stripe-Signature")
    is_sandbox = request.headers.get("X-Sandbox-Test", "").strip().lower() == "true"

    if not marketplace_payment_service.verify_stripe_signature(
        raw_body=raw_body,
        signature_header=sig_header,
        is_sandbox_test=is_sandbox,
    ):
        raise HTTPException(status_code=401, detail="Geçersiz Stripe webhook imzası.")

    try:
        data = json.loads(raw_body.decode("utf-8") or "{}")
    except Exception:
        raise HTTPException(status_code=400, detail="Geçersiz JSON payload.")

    event_type = str(data.get("type") or "").strip()
    obj = ((data.get("data") or {}).get("object") or data) if isinstance(data.get("data"), dict) else data
    if not isinstance(obj, dict):
        obj = {}

    meta = obj.get("metadata") or data.get("metadata") or {}
    if not isinstance(meta, dict):
        meta = {}

    tx_id = meta.get("transaction_id") or obj.get("client_reference_id") or data.get("transaction_id")
    user_id = meta.get("user_id") or data.get("user_id")
    source_type = meta.get("source_type") or data.get("source_type") or ("event" if (meta.get("event_id") or data.get("event_id")) else "classroom")
    class_id = meta.get("class_id") or data.get("class_id")
    source_id = meta.get("source_id") or data.get("source_id") or meta.get("event_id") or data.get("event_id") or class_id
    payment_choice = meta.get("payment_choice") or data.get("payment_choice")
    session_id = meta.get("session_id") or data.get("session_id")
    subscription_id = obj.get("subscription") or meta.get("subscription_id") or data.get("subscription_id")

    if event_type in ("charge.refunded", "refund.created", "payment_intent.canceled"):
        res = marketplace_payment_service.mark_payout_refunded(
            transaction_id=str(tx_id) if tx_id else None,
            source_id=str(source_id) if source_id else None,
            user_id=str(user_id) if user_id else None,
            db=db,
        )
        return {"received": True, "provider": "stripe", "event": event_type, **res}

    if event_type == "invoice.payment_failed":
        res = marketplace_payment_service.mark_subscription_past_due(
            subscription_id=str(subscription_id) if subscription_id else None,
            class_id=str(class_id) if class_id else None,
            user_id=str(user_id) if user_id else None,
            db=db,
        )
        return {"received": True, "provider": "stripe", "event": event_type, **res}

    if event_type in ("checkout.session.completed", "invoice.paid"):
        if not payment_choice and event_type == "invoice.paid":
            payment_choice = "monthly"
        res = marketplace_payment_service.fulfill_marketplace_payment(
            transaction_id=str(tx_id) if tx_id else None,
            user_id=str(user_id) if user_id else None,
            class_id=str(class_id) if class_id else None,
            source_type=str(source_type),
            source_id=str(source_id) if source_id else None,
            payment_choice=str(payment_choice) if payment_choice else None,
            session_id=str(session_id) if session_id else None,
            db=db,
        )
        return {"received": True, "provider": "stripe", "event": event_type, **res}

    return {"received": True, "provider": "stripe", "ignored": True, "event": event_type}


# =========================================================================
# BİREYSEL PRO ÜYELİK ÖDEMESİ & SINIF BİLETİ ONAY AKIŞI
# =========================================================================

class UpgradeProCheckoutRequest(BaseModel):
    user_id: str
    plan_period: Literal["monthly", "yearly"] = "monthly"
    provider: Literal["iyzico", "stripe", "sandbox"] = "sandbox"


class ConfirmProCheckoutRequest(BaseModel):
    user_id: str
    transaction_id: Optional[str] = None
    plan_period: Literal["monthly", "yearly"] = "monthly"


class ConfirmClassCheckoutRequest(BaseModel):
    user_id: str
    class_id: str
    session_id: Optional[str] = None
    transaction_id: Optional[str] = None


@router.post("/upgrade-pro", status_code=status.HTTP_200_OK)
def create_pro_checkout_endpoint(payload: UpgradeProCheckoutRequest):
    """
    Bireysel PRO üyelik ödemesi için İyzico / Stripe veya Sandbox checkout oturumu oluşturur.
    """
    if not payload.user_id.strip():
        raise HTTPException(status_code=400, detail="user_id zorunludur.")

    amount = 1790.0 if payload.plan_period == "yearly" else 199.0
    tx_id = f"pro-{uuid.uuid4().hex[:12]}"

    iyzico_key = os.getenv("IYZICO_API_KEY")
    stripe_key = os.getenv("STRIPE_SECRET_KEY")

    resolved_provider = payload.provider
    if payload.provider == "iyzico" and not iyzico_key:
        resolved_provider = "sandbox"
    elif payload.provider == "stripe" and not stripe_key:
        resolved_provider = "sandbox"

    checkout_url = (
        f"/payments/sandbox?tx={tx_id}&plan={payload.plan_period}&provider={resolved_provider}"
        if resolved_provider == "sandbox"
        else f"/payments/{resolved_provider}/checkout?tx={tx_id}&plan={payload.plan_period}"
    )

    session_data = {
        "success": True,
        "transaction_id": tx_id,
        "user_id": payload.user_id.strip(),
        "plan_period": payload.plan_period,
        "provider": resolved_provider,
        "amount": amount,
        "currency": "TRY",
        "checkout_url": checkout_url,
        "status": "pending",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    PRO_CHECKOUT_SESSIONS[tx_id] = session_data
    return session_data


@router.post("/confirm-pro", status_code=status.HTTP_200_OK)
def confirm_pro_checkout_endpoint(
    payload: ConfirmProCheckoutRequest,
    request: Request,
    db: Client = Depends(get_db),
):
    """
    Sandbox/test PRO üyelik onay ucu. Canlı ortamda (ENV=production veya ALLOW_SANDBOX_PAYMENTS!=true)
    yalnızca admin JWT'sine açıktır; canlı ödemeler Paddle confirm-client veya webhook üzerinden onaylanır.
    """
    require_sandbox_or_admin(request)
    user_id = payload.user_id.strip()
    if not user_id:
        raise HTTPException(status_code=400, detail="user_id zorunludur.")

    period = payload.plan_period
    if payload.transaction_id and payload.transaction_id in PRO_CHECKOUT_SESSIONS:
        sess = PRO_CHECKOUT_SESSIONS[payload.transaction_id]
        sess["status"] = "completed"
        period = sess.get("plan_period", period)

    days = 365 if period == "yearly" else 30
    expires_at = (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()

    update_fields = {
        "is_pro": True,
        "plan_tier": "pro",
        "subscription_status": "active",
        "pro_expires_at": expires_at,
    }

    if db:
        try:
            db.table("users").update(update_fields).eq("id", user_id).execute()
        except Exception as exc:
            print(f"[DB Confirm PRO Update Warning]: {exc}")

    try:
        _local_payment_db.table("users").update(update_fields).eq("id", user_id).execute()
    except Exception as exc:
        print(f"[LocalDB Confirm PRO Update Warning]: {exc}")

    return {
        "success": True,
        "user_id": user_id,
        "transaction_id": payload.transaction_id,
        "is_pro": True,
        "plan_tier": "pro",
        "subscription_status": "active",
        "pro_expires_at": expires_at,
    }


@router.post("/confirm-class", status_code=status.HTTP_200_OK)
def confirm_class_checkout_endpoint(
    payload: ConfirmClassCheckoutRequest,
    db: Client = Depends(get_db),
):
    """
    Ücretli sınıf/ders bilet ödemesini onaylar ve öğrenciye payment_status='paid' bileti tanımlar.
    """
    if payload.transaction_id:
        result = payment_service.process_successful_payment(
            transaction_id=payload.transaction_id.strip(),
            db=db,
            custom_data=payload.model_dump(),
        )
        if "error" not in result:
            return result

    if not payload.user_id.strip() or not payload.class_id.strip():
        raise HTTPException(status_code=400, detail="user_id ve class_id zorunludur.")

    now_iso = datetime.now(timezone.utc).isoformat()
    attendee_row = {
        "id": str(uuid.uuid4()),
        "class_id": payload.class_id.strip(),
        "session_id": payload.session_id,
        "user_id": payload.user_id.strip(),
        "payment_status": "paid",
        "joined_at": now_iso,
        "created_at": now_iso,
    }
    if db:
        try:
            db.table("session_attendees").insert(attendee_row).execute()
        except Exception as exc:
            print(f"[DB Confirm Class Insert Warning]: {exc}")

    return {
        "success": True,
        "class_id": payload.class_id.strip(),
        "user_id": payload.user_id.strip(),
        "payment_status": "paid",
        "access_granted": True,
    }


# =========================================================================
# PADDLE BILLING CHECKOUT & HMAC-SHA256 WEBHOOK ENTEGRASYONU
# =========================================================================

class PaddleCheckoutRequest(BaseModel):
    user_id: str
    email: Optional[str] = None
    plan_period: Literal["monthly", "yearly"] = "monthly"
    ref_code: Optional[str] = None
    currency: Optional[str] = "USD"


class PaddleConfirmClientRequest(BaseModel):
    user_id: str
    transaction_id: str


def _get_paddle_api_base() -> tuple[str, str]:
    env = (os.getenv("PADDLE_ENVIRONMENT") or "sandbox").strip().lower()
    if env == "production":
        return "production", "https://api.paddle.com"
    return "sandbox", "https://sandbox-api.paddle.com"


def _verify_paddle_signature(raw_body: bytes, signature_header: str, secret: str) -> bool:
    """
    Paddle-Signature: ts=<unix_ts>;h1=<hex_hmac_sha256>
    İmzalanan metin: "{ts}:{raw_body_utf8}"
    """
    if not signature_header or not secret:
        return False

    ts_val: Optional[str] = None
    signatures: list[str] = []
    for part in signature_header.split(";"):
        piece = part.strip()
        if "=" not in piece:
            continue
        k, v = piece.split("=", 1)
        k = k.strip().lower()
        v = v.strip()
        if k == "ts":
            ts_val = v
        elif k == "h1" and v:
            signatures.append(v)

    if not ts_val or not signatures:
        return False

    signed_payload = f"{ts_val}:{raw_body.decode('utf-8')}".encode("utf-8")
    expected = hmac.new(secret.encode("utf-8"), signed_payload, hashlib.sha256).hexdigest()
    return any(hmac.compare_digest(expected, sig) for sig in signatures)


def _extract_paddle_plan_and_amount(tx_or_event_data: Dict[str, Any]) -> tuple[str, float, str]:
    custom_data = tx_or_event_data.get("custom_data") or {}
    period = str(custom_data.get("plan_period") or "").strip().lower()
    if period not in ("monthly", "yearly"):
        for item in (tx_or_event_data.get("items") or []):
            if not isinstance(item, dict):
                continue
            bc = (item.get("price") or {}).get("billing_cycle") or {}
            interval = str(bc.get("interval") or "").strip().lower()
            if interval == "year":
                period = "yearly"
                break
            if interval == "month":
                period = "monthly"
                break
    if period not in ("monthly", "yearly"):
        period = "monthly"

    details_totals = (tx_or_event_data.get("details") or {}).get("totals") or {}
    currency = str(
        tx_or_event_data.get("currency_code")
        or details_totals.get("currency_code")
        or "USD"
    ).strip().upper()
    raw_minor = details_totals.get("total") or details_totals.get("grand_total")
    gross_amount = 0.0
    if raw_minor is not None:
        try:
            gross_amount = round(float(raw_minor) / 100.0, 2)
        except Exception:
            gross_amount = 0.0
    return period, gross_amount, currency


def _compute_paddle_pro_expires_at(
    db: Optional[Client],
    user_id: Optional[str],
    tx_or_event_data: Dict[str, Any],
) -> str:
    """
    Paddle işlem/abonelik verisinden aylık (+30 gün) veya yıllık (+365 gün)
    pro_expires_at bitiş tarihini hesaplar; mevcut ileri tarihli abonelik varsa üzerine ekler.
    """
    custom_data = tx_or_event_data.get("custom_data") or {}
    period = str(custom_data.get("plan_period") or "").strip().lower()
    if period not in ("monthly", "yearly"):
        # Items içindeki billing_cycle.interval bilgisini kontrol et
        items = tx_or_event_data.get("items") or []
        for item in items:
            if not isinstance(item, dict):
                continue
            price_obj = item.get("price") or {}
            bc = price_obj.get("billing_cycle") or {}
            interval = str(bc.get("interval") or "").strip().lower()
            if interval == "year":
                period = "yearly"
                break
            if interval == "month":
                period = "monthly"
                break
    add_days = 365 if period == "yearly" else 30

    now_utc = datetime.now(timezone.utc)
    base_dt = now_utc
    if user_id and db is not None:
        try:
            u_res = db.table("users").select("pro_expires_at").eq("id", user_id).limit(1).execute()
            if u_res.data and len(u_res.data) > 0:
                raw_exp = str(u_res.data[0].get("pro_expires_at") or "").strip()
                if raw_exp:
                    if raw_exp.endswith("Z"):
                        raw_exp = raw_exp[:-1] + "+00:00"
                    existing_dt = datetime.fromisoformat(raw_exp)
                    if existing_dt.tzinfo is None:
                        existing_dt = existing_dt.replace(tzinfo=timezone.utc)
                    if existing_dt > now_utc:
                        base_dt = existing_dt
        except Exception:
            pass
    return (base_dt + timedelta(days=add_days)).isoformat()


def _update_user_subscription(
    db: Optional[Client],
    updates: Dict[str, Any],
    user_id: Optional[str] = None,
    subscription_id: Optional[str] = None,
) -> None:
    if not user_id and not subscription_id:
        return

    def _apply(client: Any, label: str) -> None:
        if not client:
            return
        candidate = dict(updates)
        for _ in range(6):
            if not candidate:
                return
            try:
                q = client.table("users").update(candidate)
                if user_id:
                    q.eq("id", user_id).execute()
                elif subscription_id:
                    q.eq("lemon_subscription_id", subscription_id).execute()
                return
            except Exception as exc:
                err_str = str(exc)
                print(f"[{label} Paddle Update Warning]: {err_str}")
                # Eksik sütun varsa yalnızca o sütunu düşüp tekrar dene (pro_expires_at vb. korunur)
                removed_col = None
                for col in list(candidate.keys()):
                    if f"'{col}'" in err_str or f'"{col}"' in err_str:
                        removed_col = col
                        break
                if removed_col:
                    candidate.pop(removed_col, None)
                    continue
                safe_updates = {
                    k: v
                    for k, v in candidate.items()
                    if k in ("is_pro", "is_educator", "plan_tier", "subscription_status", "pro_expires_at")
                }
                if safe_updates and safe_updates != candidate:
                    candidate = safe_updates
                    continue
                return

    write_db = get_write_db() or db
    _apply(write_db, "PrimaryDB")
    _apply(_local_payment_db, "LocalDB")


@router.post("/paddle/checkout", status_code=status.HTTP_200_OK)
def create_paddle_checkout_endpoint(payload: PaddleCheckoutRequest):
    """
    Paddle Billing Transactions API üzerinden PRO abonelik checkout URL'i oluşturur.
    """
    user_id = payload.user_id.strip()
    if not user_id:
        raise HTTPException(status_code=400, detail="user_id zorunludur.")

    checkout_currency = str(payload.currency or "USD").strip().upper()
    if checkout_currency not in ("USD", "EUR", "TRY"):
        checkout_currency = "USD"

    referral_applied = False
    referral_warning: Optional[str] = None
    applied_ref_code: Optional[str] = None
    applied_referrer_id: Optional[str] = None
    discount_amount: float = 0.0
    base_price: float = 59.0 if payload.plan_period == "yearly" else 7.99

    try:
        from app.api.v1.endpoints.referrals import (
            DEFAULT_PRO_PRICES,
            apply_referral_code_for_user,
            compute_referral_amounts,
            _load_referrals_rows,
            _lookup_user_by_id,
        )
        base_price = float(DEFAULT_PRO_PRICES.get(checkout_currency, DEFAULT_PRO_PRICES["USD"])[payload.plan_period])
        user_row = _lookup_user_by_id(get_db(), user_id) or {}
        is_first_pro = not bool(user_row.get("is_pro"))
        existing_refs = _load_referrals_rows(get_db(), referred_user_id=user_id)
        already_converted = any(
            str(r.get("status") or "").lower() in ("locked", "available", "paid", "reversed")
            for r in existing_refs
        )

        if payload.ref_code and payload.ref_code.strip():
            ref_res = apply_referral_code_for_user(
                user_id=user_id,
                ref_code=payload.ref_code,
                currency=checkout_currency,
            )
            if ref_res.get("ok"):
                referral_applied = True
                applied_ref_code = str(ref_res.get("referral_code") or "").upper()
                applied_referrer_id = str(ref_res.get("referrer_id") or "")
                discount_amount = float(ref_res.get("discount_amount") or 0.0)
            else:
                referral_warning = str(ref_res.get("message") or "Geçersiz davet kodu.")
        elif is_first_pro and not already_converted:
            ref_by = str(user_row.get("referred_by") or "").strip()
            pending_row = next(
                (r for r in existing_refs if str(r.get("status") or "").lower() == "pending"),
                None,
            )
            if (ref_by and ref_by.lower() != user_id.lower()) or pending_row:
                referral_applied = True
                applied_referrer_id = ref_by or str((pending_row or {}).get("referrer_id") or "")
                applied_ref_code = str((pending_row or {}).get("referral_code") or "") or None
                discount_amount = float(compute_referral_amounts(checkout_currency)["discount_amount"])
    except Exception as ref_exc:
        logger.debug(f"[Paddle Checkout] Referral apply notice: {ref_exc}")

    api_key = (os.getenv("PADDLE_API_KEY") or "").strip()
    monthly_price_id = (os.getenv("PADDLE_MONTHLY_PRICE_ID") or "").strip()
    yearly_price_id = (os.getenv("PADDLE_YEARLY_PRICE_ID") or "").strip()
    selected_price_id = yearly_price_id if payload.plan_period == "yearly" else monthly_price_id
    env, base_url = _get_paddle_api_base()

    if not api_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Paddle ödeme altyapısı henüz yapılandırılmadı (PADDLE_API_KEY eksik).",
        )
    if not selected_price_id:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Seçilen plan ({payload.plan_period}) için Paddle price_id tanımlı değil.",
        )

    final_unit_price = max(0.01, round(base_price - discount_amount, 2))
    custom_data: Dict[str, Any] = {
        "user_id": user_id,
        "plan_period": payload.plan_period,
        "billing_cycle": payload.plan_period,
        "discount_amount": discount_amount,
    }
    if applied_ref_code:
        custom_data["ref_code"] = applied_ref_code
    if applied_referrer_id:
        custom_data["referrer_id"] = applied_referrer_id
    if payload.email and payload.email.strip():
        custom_data["email"] = payload.email.strip().lower()

    def _call_paddle_transactions(body_dict: Dict[str, Any]) -> Dict[str, Any]:
        url = f"{base_url}/transactions"
        req_bytes = json.dumps(body_dict).encode("utf-8")
        req = urllib.request.Request(
            url,
            data=req_bytes,
            method="POST",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
        )
        with urllib.request.urlopen(req, timeout=20) as resp:
            return json.loads(resp.read().decode("utf-8"))

    # İndirim varsa Paddle'da mevcut ürün üzerinden indirimli tek seferlik fiyat (ad-hoc price) dene;
    # katalog/ürün uyuşmazlığında katalog price_id ile güvenli fallback yap.
    resp_data: Optional[Dict[str, Any]] = None
    if referral_applied and discount_amount > 0:
        try:
            price_req = urllib.request.Request(
                f"{base_url}/prices/{selected_price_id}",
                method="GET",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Accept": "application/json",
                },
            )
            with urllib.request.urlopen(price_req, timeout=10) as p_resp:
                p_info = (json.loads(p_resp.read().decode("utf-8")) or {}).get("data") or {}
            product_id = str(p_info.get("product_id") or "").strip()
            p_unit = p_info.get("unit_price") or {}
            p_cur = str(p_unit.get("currency_code") or checkout_currency).upper()
            p_raw_minor = int(str(p_unit.get("amount") or "0"))
            if product_id and p_raw_minor > 0:
                from app.api.v1.endpoints.referrals import compute_referral_amounts
                disc_cur = compute_referral_amounts(p_cur)["discount_amount"]
                disc_minor = int(round(disc_cur * 100))
                final_minor = max(100, p_raw_minor - disc_minor)
                discounted_body: Dict[str, Any] = {
                    "items": [
                        {
                            "quantity": 1,
                            "price": {
                                "product_id": product_id,
                                "description": (
                                    f"VocaShip PRO ({payload.plan_period}) - Referral 10% 1st-month discount"
                                ),
                                "unit_price": {
                                    "amount": str(final_minor),
                                    "currency_code": p_cur,
                                },
                                "billing_cycle": {
                                    "interval": "year" if payload.plan_period == "yearly" else "month",
                                    "frequency": 1,
                                },
                            },
                        }
                    ],
                    "custom_data": custom_data,
                }
                resp_data = _call_paddle_transactions(discounted_body)
        except Exception as disc_exc:
            logger.debug(f"[Paddle Checkout] Inline discounted price fallback to catalog price_id: {disc_exc}")

    if resp_data is None:
        paddle_body: Dict[str, Any] = {
            "items": [
                {
                    "price_id": selected_price_id,
                    "quantity": 1,
                }
            ],
            "custom_data": custom_data,
        }
        try:
            resp_data = _call_paddle_transactions(paddle_body)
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
    checkout_obj = tx_data.get("checkout") or resp_data.get("checkout") or {}
    checkout_url = checkout_obj.get("url")
    tx_id = tx_data.get("id")

    if not checkout_url:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Paddle yanıtında checkout.url bulunamadı. Lütfen Paddle Checkout varsayılan ödeme bağlantısını kontrol edin.",
        )

    return {
        "success": True,
        "environment": env,
        "transaction_id": tx_id,
        "plan_period": payload.plan_period,
        "checkout_url": checkout_url,
        "checkout": {"url": checkout_url},
        "referral_applied": referral_applied,
        "discount_amount": discount_amount,
        "final_amount": final_unit_price,
        **({"referral_warning": referral_warning} if referral_warning else {}),
    }


@router.post("/paddle/confirm-client", status_code=status.HTTP_200_OK)
def confirm_paddle_client_endpoint(
    payload: PaddleConfirmClientRequest,
    db: Client = Depends(get_db),
):
    """
    Paddle.js Overlay Checkout 'checkout.completed' sonrasında client tarafından çağrılır.
    Paddle API üzerinden transaction_id durumunu (completed / paid) sunucu tarafında doğrular
    ve hem Supabase hem SQLite (local_db) users tablosunda kullanıcıyı anında PRO yapar.
    """
    user_id = payload.user_id.strip()
    transaction_id = payload.transaction_id.strip()
    if not user_id or not transaction_id:
        raise HTTPException(
            status_code=400,
            detail="user_id ve transaction_id alanları zorunludur.",
        )

    api_key = (os.getenv("PADDLE_API_KEY") or "").strip()
    if not api_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Paddle ödeme altyapısı henüz yapılandırılmadı (PADDLE_API_KEY eksik).",
        )

    env, base_url = _get_paddle_api_base()
    url = f"{base_url}/transactions/{transaction_id}"
    req = urllib.request.Request(
        url,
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
    tx_status = str(tx_data.get("status") or "").lower().strip()
    payments_list = tx_data.get("payments") or []
    has_captured_payment = any(
        str(p.get("status") or "").lower().strip() in ("captured", "authorized")
        for p in payments_list
        if isinstance(p, dict)
    )

    if tx_status not in ("completed", "paid") and not (tx_status == "billed" and has_captured_payment):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"İşlem henüz tamamlanmamış (status={tx_status or 'unknown'}).",
        )

    custom_data = tx_data.get("custom_data") or {}
    tx_custom_user_id = str(custom_data.get("user_id") or "").strip()
    if tx_custom_user_id and tx_custom_user_id != user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bu işlem başka bir kullanıcı hesabına aittir.",
        )

    target_user_id = tx_custom_user_id or user_id
    customer_id = tx_data.get("customer_id")
    subscription_id = tx_data.get("subscription_id") or transaction_id
    pro_expires_at = _compute_paddle_pro_expires_at(db, target_user_id, tx_data)

    # Eğer checkout sırasında custom_data.ref_code taşındıysa PRO yapmadan önce bağla
    tx_ref_code = str(custom_data.get("ref_code") or "").strip().upper()
    if tx_ref_code and target_user_id:
        try:
            from app.api.v1.endpoints.referrals import apply_referral_code_for_user
            _, _, ref_cur_pre = _extract_paddle_plan_and_amount(tx_data)
            apply_referral_code_for_user(
                user_id=target_user_id,
                ref_code=tx_ref_code,
                currency=ref_cur_pre,
                db=db,
            )
        except Exception as ref_pre_exc:
            print(f"[Paddle Confirm] Pre-link ref_code notice: {ref_pre_exc}")

    updates: Dict[str, Any] = {
        "is_pro": True,
        "is_educator": True,
        "plan_tier": "pro",
        "subscription_status": "active",
        "pro_expires_at": pro_expires_at,
        "lemon_customer_id": customer_id,
        "lemon_subscription_id": subscription_id,
    }
    _update_user_subscription(
        db=db,
        updates=updates,
        user_id=target_user_id,
        subscription_id=subscription_id,
    )

    # İlk PRO ödemesinde davet eden varsa tek seferlik komisyonu 14 gün kilitli olarak işle
    try:
        from app.api.v1.endpoints.referrals import credit_referral_on_first_pro_payment
        ref_period, ref_gross, ref_currency = _extract_paddle_plan_and_amount(tx_data)
        credit_referral_on_first_pro_payment(
            referred_user_id=target_user_id,
            plan_period=ref_period,
            gross_amount=ref_gross,
            currency=ref_currency,
            transaction_id=transaction_id,
            db=db,
        )
    except Exception as ref_exc:
        print(f"[Paddle Confirm] Referral credit notice: {ref_exc}")

    return {
        "success": True,
        "environment": env,
        "user_id": target_user_id,
        "transaction_id": transaction_id,
        "transaction_status": tx_status,
        "plan_tier": "pro",
        "is_pro": True,
        "subscription_status": "active",
        "pro_expires_at": pro_expires_at,
        "customer_id": customer_id,
        "subscription_id": subscription_id,
    }


@router.post("/paddle/webhook", status_code=status.HTTP_200_OK)
async def paddle_webhook_endpoint(
    request: Request,
    db: Client = Depends(get_db),
):
    """
    Paddle Billing webhook olaylarını Paddle-Signature (HMAC-SHA256) ile doğrular
    ve hem Supabase hem local_db users tablosundaki abonelik durumunu senkronize eder.
    """
    raw_body = await request.body()
    webhook_secret = (os.getenv("PADDLE_WEBHOOK_SECRET") or "").strip()
    signature_header = request.headers.get("Paddle-Signature") or request.headers.get("paddle-signature") or ""

    if not webhook_secret:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="PADDLE_WEBHOOK_SECRET tanımlı değil.",
        )

    if not _verify_paddle_signature(raw_body, signature_header, webhook_secret):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Geçersiz Paddle-Signature imzası.",
        )

    try:
        event = json.loads(raw_body.decode("utf-8"))
    except Exception as parse_exc:
        print(f"[Paddle Webhook] JSON parse hatası: {parse_exc}")
        raise HTTPException(status_code=400, detail=f"Geçersiz JSON webhook gövdesi: {parse_exc}")

    event_type = str(event.get("event_type") or "").strip()
    data = event.get("data") or {}
    custom_data = data.get("custom_data") or {}
    tx_kind = str(custom_data.get("tx_kind") or "").strip().lower()
    user_id = str(custom_data.get("user_id") or "").strip() or None
    customer_id = data.get("customer_id")
    subscription_id = data.get("subscription_id") or data.get("id")
    pro_expires_at: Optional[str] = None

    try:
        # Cüzdan bakiye yükleme webhook'ları: YALNIZCA 'transaction.completed' olayında idempotent bakiye ekle.
        # 'transaction.paid' veya 'transaction.updated' olaylarında tekrar yükleme yapma.
        if tx_kind == "wallet_topup":
            if event_type == "transaction.completed":
                from app.api.v1.endpoints.wallet import credit_paddle_wallet_topup

                paddle_tx_id = str(data.get("id") or "").strip()
                if not paddle_tx_id:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="Paddle wallet_topup webhook olayında transaction id eksik.",
                    )
                result = credit_paddle_wallet_topup(
                    tx_data=data,
                    clean_tx_id=paddle_tx_id,
                    expected_user_id=user_id,
                    db=db,
                )
                return {
                    "success": True,
                    "status": result.get("status", "already_processed"),
                    "already_processed": bool(result.get("already_processed")),
                    "event_type": event_type,
                    "tx_kind": "wallet_topup",
                    "transaction_id": paddle_tx_id,
                    "user_id": user_id,
                }
            return {
                "success": True,
                "status": "ignored",
                "event_type": event_type,
                "tx_kind": "wallet_topup",
                "user_id": user_id,
            }

        if event_type in ("transaction.completed", "subscription.activated"):
            wh_ref_code = str(custom_data.get("ref_code") or "").strip().upper()
            if wh_ref_code and user_id:
                try:
                    from app.api.v1.endpoints.referrals import apply_referral_code_for_user
                    _, _, wh_cur_pre = _extract_paddle_plan_and_amount(data)
                    apply_referral_code_for_user(
                        user_id=user_id,
                        ref_code=wh_ref_code,
                        currency=wh_cur_pre,
                        db=db,
                    )
                except Exception as wh_ref_pre_exc:
                    print(f"[Paddle Webhook] Pre-link ref_code notice: {wh_ref_pre_exc}")

            pro_expires_at = _compute_paddle_pro_expires_at(db, user_id, data)
            updates: Dict[str, Any] = {
                "is_pro": True,
                "is_educator": True,
                "plan_tier": "pro",
                "subscription_status": "active",
                "pro_expires_at": pro_expires_at,
                "lemon_customer_id": customer_id,
                "lemon_subscription_id": subscription_id,
            }
            _update_user_subscription(
                db=db,
                updates=updates,
                user_id=user_id,
                subscription_id=subscription_id,
            )
            if user_id:
                try:
                    from app.api.v1.endpoints.referrals import credit_referral_on_first_pro_payment
                    ref_period, ref_gross, ref_currency = _extract_paddle_plan_and_amount(data)
                    credit_referral_on_first_pro_payment(
                        referred_user_id=user_id,
                        plan_period=ref_period,
                        gross_amount=ref_gross,
                        currency=ref_currency,
                        transaction_id=str(data.get("id") or subscription_id or ""),
                        db=db,
                    )
                except Exception as ref_exc:
                    print(f"[Paddle Webhook] Referral credit notice: {ref_exc}")
        elif event_type == "subscription.canceled":
            _update_user_subscription(
                db=db,
                updates={"subscription_status": "canceled"},
                user_id=user_id,
                subscription_id=subscription_id,
            )
        elif event_type.startswith("adjustment.") or event_type == "adjustment":
            adj_action = str(data.get("action") or "").strip().lower()
            adj_status = str(data.get("status") or "").strip().lower()
            if adj_action in ("refund", "chargeback", "credit") and adj_status in ("approved", "completed", ""):
                now_iso = datetime.now(timezone.utc).isoformat()
                _update_user_subscription(
                    db=db,
                    updates={
                        "is_pro": False,
                        "plan_tier": "free",
                        "subscription_status": "refunded",
                        "pro_expires_at": now_iso,
                    },
                    user_id=user_id,
                    subscription_id=subscription_id,
                )
                try:
                    from app.api.v1.endpoints.referrals import cancel_referral_on_refund
                    cancel_referral_on_refund(
                        referred_user_id=user_id,
                        transaction_id=str(data.get("transaction_id") or ""),
                        db=db,
                    )
                except Exception as ref_cancel_exc:
                    print(f"[Paddle Webhook] Referral refund cancel notice: {ref_cancel_exc}")
    except HTTPException:
        raise
    except Exception as exc:
        print(f"[Paddle Webhook] İşleme hatası (event_type={event_type}, user_id={user_id}): {exc}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Paddle webhook işleme hatası ({event_type}): {exc}",
        )

    return {
        "success": True,
        "event_type": event_type,
        "user_id": user_id,
        "customer_id": customer_id,
        "subscription_id": subscription_id,
        "pro_expires_at": pro_expires_at,
    }


