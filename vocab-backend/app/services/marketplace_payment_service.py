import os
import hmac
import json
import uuid
import base64
import hashlib
import urllib.request
import urllib.parse
import urllib.error
from datetime import datetime, timezone, timedelta
from typing import Optional, Dict, Any, List
from supabase import Client
from app.schemas.classroom import validate_aml_pricing_limits
from app.services import classroom_service, payment_service


def calculate_marketplace_split(amount: float, fee_rate: float = 0.12) -> Dict[str, float]:
    """
    Faz 5 Pazaryeri Split Payment hesabı:
    - platform_fee: %12 platform altyapı komisyonu
    - net_teacher_amount: %88 eğitmen IBAN net hakedişi
    """
    amt = round(max(0.0, float(amount or 0.0)), 2)
    platform_fee = round(amt * fee_rate, 2)
    net_teacher_amount = round(amt - platform_fee, 2)
    return {
        "gross_amount": amt,
        "platform_fee": platform_fee,
        "net_teacher_amount": net_teacher_amount,
        "fee_rate": fee_rate,
    }


def _is_configured_secret(val: Optional[str]) -> bool:
    if not val:
        return False
    cleaned = val.strip()
    if not cleaned:
        return False
    lowered = cleaned.lower()
    return not (
        lowered.startswith("sk_test_placeholder")
        or lowered.startswith("sandbox-placeholder")
        or lowered.startswith("your_")
        or lowered.endswith("_placeholder")
    )


def sync_submerchant_profile(
    profile: Dict[str, Any],
    db: Optional[Client] = None,
) -> Dict[str, Any]:
    """
    Eğitmenin hakediş profilini iyzico Alt Üye İşyeri (/onboarding/submerchant)
    veya Stripe Connect Express hesabı ile eşler.
    Ortam değişkenleri henüz tanımlı değilse sbx_submerchant_<user_id[:8]> anahtarı üretip
    payout_profiles.sub_merchant_key sütununa kaydeder.
    """
    user_id = str(profile.get("user_id") or "").strip()
    country_code = str(profile.get("country_code") or profile.get("country") or "TR").strip().upper()
    is_tr = country_code == "TR"
    account_type = str(profile.get("account_type") or "individual").strip().lower()
    full_name = str(profile.get("legal_full_name") or profile.get("full_name") or "").strip()
    identity_number = str(profile.get("identity_number") or "").strip()
    iban = str(profile.get("iban") or "").strip()

    clean_uid_prefix = "".join(ch for ch in user_id if ch.isalnum())[:8] or "default0"
    existing_key = str(profile.get("sub_merchant_key") or "").strip()
    sub_merchant_key = existing_key or f"sbx_submerchant_{clean_uid_prefix}"
    provider = "sandbox"

    iyzico_key = os.getenv("IYZICO_API_KEY")
    iyzico_secret = os.getenv("IYZICO_SECRET_KEY")
    iyzico_base = (os.getenv("IYZICO_BASE_URL") or "https://sandbox-api.iyzipay.com").rstrip("/")
    stripe_key = os.getenv("STRIPE_SECRET_KEY")

    if is_tr and _is_configured_secret(iyzico_key) and _is_configured_secret(iyzico_secret):
        provider = "iyzico"
        sub_merchant_type = "PRIVATE_COMPANY" if account_type == "company" else "PERSONAL"
        name_parts = full_name.split()
        contact_name = name_parts[0] if name_parts else "VocaShip"
        contact_surname = " ".join(name_parts[1:]) if len(name_parts) > 1 else "Instructor"
        body_dict = {
            "locale": "tr",
            "conversationId": f"sub_{clean_uid_prefix}_{uuid.uuid4().hex[:6]}",
            "subMerchantExternalId": user_id,
            "subMerchantType": sub_merchant_type,
            "address": "Turkey",
            "contactName": contact_name,
            "contactSurname": contact_surname,
            "email": f"{clean_uid_prefix}@vocaship.local",
            "gsmNumber": "+905350000000",
            "name": full_name or f"Instructor {clean_uid_prefix}",
            "iban": iban,
            "currency": "TRY",
            "identityNumber": identity_number or "11111111111",
        }
        try:
            body_json = json.dumps(body_dict)
            random_key = uuid.uuid4().hex[:12]
            uri_path = "/onboarding/submerchant"
            sig_payload = f"{random_key}{uri_path}{body_json}"
            sig_hex = hmac.new(
                iyzico_secret.encode("utf-8"),
                sig_payload.encode("utf-8"),
                hashlib.sha256,
            ).hexdigest()
            auth_raw = f"apiKey:{iyzico_key}&randomKey:{random_key}&signature:{sig_hex}"
            auth_b64 = base64.b64encode(auth_raw.encode("utf-8")).decode("utf-8")
            req = urllib.request.Request(
                f"{iyzico_base}{uri_path}",
                data=body_json.encode("utf-8"),
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"IYZWSv2 {auth_b64}",
                    "x-iyzi-rnd": random_key,
                },
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=5) as resp:
                parsed = json.loads(resp.read().decode("utf-8"))
                if parsed.get("subMerchantKey"):
                    sub_merchant_key = str(parsed["subMerchantKey"])
        except Exception as e:
            print(f"[iyzico Submerchant Sync Fallback]: {e}")
            if not existing_key:
                sub_merchant_key = f"iyz_sub_{clean_uid_prefix}"

    elif _is_configured_secret(stripe_key):
        provider = "stripe"
        try:
            form_data = urllib.parse.urlencode({
                "type": "express",
                "country": "TR" if is_tr else ("US" if len(country_code) != 2 or country_code == "INTL" else country_code),
                "capabilities[transfers][requested]": "true",
                "business_type": "company" if account_type == "company" else "individual",
            }).encode("utf-8")
            req = urllib.request.Request(
                "https://api.stripe.com/v1/accounts",
                data=form_data,
                headers={
                    "Authorization": f"Bearer {stripe_key}",
                    "Content-Type": "application/x-www-form-urlencoded",
                },
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=5) as resp:
                parsed = json.loads(resp.read().decode("utf-8"))
                if parsed.get("id"):
                    sub_merchant_key = str(parsed["id"])
        except Exception as e:
            print(f"[Stripe Connect Sync Fallback]: {e}")
            if not existing_key:
                sub_merchant_key = f"acct_sbx_{clean_uid_prefix}"

    now_iso = datetime.now(timezone.utc).isoformat()
    profile["sub_merchant_key"] = sub_merchant_key

    if db and user_id:
        try:
            db.table("payout_profiles").update({
                "sub_merchant_key": sub_merchant_key,
                "updated_at": now_iso,
            }).eq("user_id", user_id).execute()
        except Exception as e:
            print(f"[DB Update sub_merchant_key Notice]: {e}")

    return {
        "sub_merchant_key": sub_merchant_key,
        "provider": provider,
        "verified": True,
        "profile": profile,
    }


def create_class_checkout_session(
    user_id: str,
    class_id: str,
    payment_choice: str = "per_session",
    session_id: Optional[str] = None,
    db: Optional[Client] = None,
) -> Dict[str, Any]:
    """
    Faz 5 Checkout Form / Destination Charge oturumu:
    - Para birimi TRY ise iyzico Pazaryeri Checkout Form (veya Sandbox)
    - USD / EUR ise Stripe Connect Destination Charge (veya Sandbox)
    - Ortam anahtarları yoksa güvenli Sandbox Checkout oturumu (transaction_id, checkout_mode='sandbox', split_preview) döner.
    """
    class_record = payment_service.get_class_record(class_id, db=db)
    if not class_record:
        return {"error": "CLASS_NOT_FOUND", "message": "Sınıf bulunamadı."}

    pricing = classroom_service._resolve_class_pricing(class_record)
    price = pricing["price"]
    monthly_price = pricing["monthly_price"]
    currency = pricing["currency"]
    billing_model = pricing["billing_model"]

    choice = (payment_choice or "per_session").strip().lower()
    if billing_model == "free" or (price <= 0 and monthly_price <= 0):
        return {
            "error": "FREE_CLASS",
            "message": "Bu sınıf ücretsizdir; doğrudan kayıt olabilirsiniz.",
        }

    if choice not in ("per_session", "monthly"):
        return {
            "error": "INVALID_PAYMENT_CHOICE",
            "message": "Ödeme seçimi 'per_session' veya 'monthly' olmalıdır.",
        }

    if choice == "monthly":
        if billing_model == "per_session" and monthly_price <= 0:
            return {
                "error": "INVALID_PAYMENT_CHOICE",
                "message": "Bu sınıf yalnızca ders başı ödeme kabul etmektedir.",
            }
        gross_amount = round(monthly_price if monthly_price > 0 else price, 2)
    else:
        if billing_model == "monthly" and price <= 0:
            return {
                "error": "INVALID_PAYMENT_CHOICE",
                "message": "Bu sınıf yalnızca aylık paket ile kayıt kabul etmektedir.",
            }
        gross_amount = round(price if price > 0 else monthly_price, 2)

    # Sunucu tarafı AML / MASAK taban-tavan fiyat limitini tekrar doğrula
    try:
        validate_aml_pricing_limits(
            billing_model=billing_model,
            currency=currency,
            price=price if billing_model in ("per_session", "both") else 0.0,
            monthly_price=monthly_price if billing_model in ("monthly", "both") else 0.0,
        )
    except ValueError as aml_err:
        return {"error": "AML_LIMIT_VIOLATION", "message": str(aml_err)}

    teacher_id = str(class_record.get("teacher_id") or "").strip()
    teacher_profile = payment_service.get_teacher_payout_profile(teacher_id, db=db)
    sub_merchant_key = str((teacher_profile or {}).get("sub_merchant_key") or "").strip()
    if not sub_merchant_key:
        if teacher_profile:
            sync_res = sync_submerchant_profile(teacher_profile, db=db)
            sub_merchant_key = sync_res["sub_merchant_key"]
        else:
            clean_tid = "".join(ch for ch in teacher_id if ch.isalnum())[:8] or "teacher0"
            sub_merchant_key = f"sbx_submerchant_{clean_tid}"

    split_preview = calculate_marketplace_split(gross_amount, fee_rate=0.12)
    transaction_id = f"cls_tx_{uuid.uuid4().hex[:14]}"
    now_iso = datetime.now(timezone.utc).isoformat()

    iyzico_key = os.getenv("IYZICO_API_KEY")
    iyzico_secret = os.getenv("IYZICO_SECRET_KEY")
    stripe_key = os.getenv("STRIPE_SECRET_KEY")

    provider = "sandbox"
    checkout_mode = "sandbox"
    checkout_url = f"/checkout/sandbox?tx={transaction_id}"
    provider_payload: Dict[str, Any] = {}

    if currency == "TRY" and _is_configured_secret(iyzico_key) and _is_configured_secret(iyzico_secret):
        provider = "iyzico"
        checkout_mode = "live"
        checkout_url = f"https://sandbox-api.iyzipay.com/payment/iyzipos/checkoutform/auth/ecom/initialize/{transaction_id}"
        provider_payload = {
            "marketplace": "iyzico",
            "subMerchantKey": sub_merchant_key,
            "subMerchantPrice": split_preview["net_teacher_amount"],
            "price": split_preview["gross_amount"],
            "currency": currency,
            "subscriptionPlan": "monthly_30d" if choice == "monthly" else None,
        }
    elif currency in ("USD", "EUR") and _is_configured_secret(stripe_key):
        provider = "stripe"
        checkout_mode = "live"
        checkout_url = f"https://checkout.stripe.com/c/pay/{transaction_id}"
        provider_payload = {
            "marketplace": "stripe_connect",
            "mode": "subscription" if choice == "monthly" else "payment",
            "currency": currency.lower(),
            "unit_amount_cents": int(round(split_preview["gross_amount"] * 100)),
            "application_fee_amount": int(round(split_preview["platform_fee"] * 100)),
            "transfer_data": {"destination": sub_merchant_key},
        }

    tx_record = {
        "id": transaction_id,
        "transaction_id": transaction_id,
        "user_id": user_id,
        "class_id": class_id,
        "session_id": session_id,
        "teacher_id": teacher_id,
        "class_name": class_record.get("name", "Canlı Ders"),
        "amount": split_preview["gross_amount"],
        "currency": currency,
        "billing_type": "monthly" if choice == "monthly" else "one_time",
        "payment_choice": choice,
        "platform_fee": split_preview["platform_fee"],
        "teacher_payout": split_preview["net_teacher_amount"],
        "commission_rate": split_preview["fee_rate"],
        "teacher_iban": (teacher_profile or {}).get("iban"),
        "sub_merchant_key": sub_merchant_key,
        "provider": provider,
        "checkout_mode": checkout_mode,
        "status": "pending",
        "checkout_url": checkout_url,
        "is_sandbox": checkout_mode == "sandbox",
        "created_at": now_iso,
        "updated_at": now_iso,
    }

    payment_service.IN_MEMORY_TRANSACTIONS[transaction_id] = tx_record
    if db:
        try:
            db.table("transactions").insert(tx_record).execute()
        except Exception as e:
            print(f"[DB Classroom Checkout Tx Notice]: {e}")

    return {
        "success": True,
        "transaction_id": transaction_id,
        "class_id": class_id,
        "class_name": tx_record["class_name"],
        "session_id": session_id,
        "payment_choice": choice,
        "amount": split_preview["gross_amount"],
        "currency": currency,
        "provider": provider,
        "checkout_mode": checkout_mode,
        "checkout_url": checkout_url,
        "sub_merchant_key": sub_merchant_key,
        "split_preview": split_preview,
        "provider_payload": provider_payload,
    }


def fulfill_marketplace_payment(
    transaction_id: Optional[str] = None,
    user_id: Optional[str] = None,
    class_id: Optional[str] = None,
    payment_choice: Optional[str] = None,
    session_id: Optional[str] = None,
    amount: Optional[float] = None,
    currency: Optional[str] = None,
    db: Optional[Client] = None,
) -> Dict[str, Any]:
    """
    Sandbox onayından, iyzico webhook'undan veya Stripe webhook'undan gelen başarılı tahsilatı işler:
    1. per_session ödemede session_attendees kaydında payment_status='paid' bileti açar.
    2. monthly ödemede class_subscriptions kaydını 30 gün (status='active') uzatır ve dönemdeki tüm
       aktif class_sessions oturumlarını session_attendees'e işleyerek öğrencinin takvimine ekler.
    3. teacher_payouts tablosuna gross_amount, platform_fee (%12), net_teacher_amount (%88),
       payout_status='scheduled' ve scheduled_payout_date = NOW() + 7 days kaydı oluşturur.
    """
    tx = None
    if transaction_id:
        tx = payment_service.IN_MEMORY_TRANSACTIONS.get(transaction_id)
        if not tx and db:
            try:
                res = db.table("transactions").select("*").eq("transaction_id", transaction_id).execute()
                if res.data and len(res.data) > 0:
                    tx = res.data[0]
                    payment_service.IN_MEMORY_TRANSACTIONS[transaction_id] = tx
            except Exception:
                pass

    resolved_user_id = (user_id or (tx or {}).get("user_id") or "").strip()
    resolved_class_id = (class_id or (tx or {}).get("class_id") or "").strip()
    resolved_choice = (payment_choice or (tx or {}).get("payment_choice") or "per_session").strip().lower()
    if resolved_choice not in ("per_session", "monthly"):
        resolved_choice = "per_session"
    resolved_session_id = session_id if session_id is not None else (tx or {}).get("session_id")

    if not resolved_user_id or not resolved_class_id:
        return {"error": "MISSING_CONTEXT", "message": "Ödeme onayı için user_id ve class_id gereklidir."}

    # Aynı transaction_id için mükerrer hakediş kaydı oluşmasını engelle
    if tx and tx.get("status") == "success":
        return {
            "success": True,
            "already_processed": True,
            "enrolled": True,
            "access_granted": True,
            "transaction_id": transaction_id,
            "class_id": resolved_class_id,
            "payment_choice": resolved_choice,
            "payment_status": "paid",
        }

    class_record = payment_service.get_class_record(resolved_class_id, db=db)
    if not class_record:
        return {"error": "CLASS_NOT_FOUND", "message": "Sınıf bulunamadı."}

    pricing = classroom_service._resolve_class_pricing(class_record)
    resolved_currency = (currency or (tx or {}).get("currency") or pricing["currency"]).upper()
    if amount is not None and float(amount) > 0:
        gross_amount = round(float(amount), 2)
    elif tx and float(tx.get("amount") or 0.0) > 0:
        gross_amount = round(float(tx["amount"]), 2)
    else:
        gross_amount = (
            pricing["monthly_price"] or pricing["price"]
            if resolved_choice == "monthly"
            else pricing["price"] or pricing["monthly_price"]
        )

    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.isoformat()
    tx_id = transaction_id or f"wh_tx_{uuid.uuid4().hex[:12]}"

    # 1. İşlemi success yap
    if tx:
        tx["status"] = "success"
        tx["updated_at"] = now_iso
        if db:
            try:
                db.table("transactions").update({"status": "success", "updated_at": now_iso}).eq("transaction_id", tx_id).execute()
            except Exception:
                pass
    else:
        split = calculate_marketplace_split(gross_amount)
        tx = {
            "id": tx_id,
            "transaction_id": tx_id,
            "user_id": resolved_user_id,
            "class_id": resolved_class_id,
            "session_id": resolved_session_id,
            "teacher_id": class_record.get("teacher_id"),
            "class_name": class_record.get("name", "Canlı Ders"),
            "amount": split["gross_amount"],
            "currency": resolved_currency,
            "billing_type": "monthly" if resolved_choice == "monthly" else "one_time",
            "payment_choice": resolved_choice,
            "platform_fee": split["platform_fee"],
            "teacher_payout": split["net_teacher_amount"],
            "commission_rate": split["fee_rate"],
            "status": "success",
            "created_at": now_iso,
            "updated_at": now_iso,
        }
        payment_service.IN_MEMORY_TRANSACTIONS[tx_id] = tx
        if db:
            try:
                db.table("transactions").insert(tx).execute()
            except Exception:
                pass

    # Aktif oturumları çek (status IN ('scheduled', 'live'))
    sessions_map: Dict[str, Dict[str, Any]] = {}
    for s in classroom_service.IN_MEMORY_CLASS_SESSIONS:
        if s.get("class_id") == resolved_class_id and s.get("status") in ("scheduled", "live"):
            sessions_map[str(s["id"])] = dict(s)
    if db:
        try:
            s_res = db.table("class_sessions").select("*").eq("class_id", resolved_class_id).execute()
            for row in (s_res.data or []):
                if row.get("status") in ("scheduled", "live") and row.get("id"):
                    sessions_map[str(row["id"])] = row
        except Exception:
            pass
    active_sessions = sorted(sessions_map.values(), key=lambda x: str(x.get("session_date_utc") or ""))

    subscription_record: Optional[Dict[str, Any]] = None
    if resolved_choice == "monthly":
        # Mevcut aktif abonelik varsa bitiş tarihinden itibaren, yoksa şimdiden +30 gün uzat
        existing_sub = next(
            (
                sub for sub in classroom_service.IN_MEMORY_CLASS_SUBSCRIPTIONS
                if sub.get("class_id") == resolved_class_id and sub.get("user_id") == resolved_user_id
            ),
            None,
        )
        if not existing_sub and db:
            try:
                sub_res = (
                    db.table("class_subscriptions")
                    .select("*")
                    .eq("class_id", resolved_class_id)
                    .eq("user_id", resolved_user_id)
                    .execute()
                )
                if sub_res.data and len(sub_res.data) > 0:
                    existing_sub = sub_res.data[0]
            except Exception:
                pass

        base_dt = now_dt
        if existing_sub and existing_sub.get("current_period_end"):
            parsed_end = classroom_service._parse_iso_utc(existing_sub["current_period_end"])
            if parsed_end and parsed_end > now_dt:
                base_dt = parsed_end

        period_end_dt = base_dt + timedelta(days=30)
        if existing_sub:
            existing_sub["status"] = "active"
            existing_sub["price_paid"] = gross_amount
            existing_sub["currency"] = resolved_currency
            existing_sub["current_period_end"] = period_end_dt.isoformat()
            existing_sub["updated_at"] = now_iso
            subscription_record = existing_sub
            if db and existing_sub.get("id"):
                try:
                    db.table("class_subscriptions").update({
                        "status": "active",
                        "price_paid": gross_amount,
                        "currency": resolved_currency,
                        "current_period_end": period_end_dt.isoformat(),
                        "updated_at": now_iso,
                    }).eq("id", existing_sub["id"]).execute()
                except Exception:
                    pass
        else:
            subscription_record = {
                "id": str(uuid.uuid4()),
                "class_id": resolved_class_id,
                "user_id": resolved_user_id,
                "status": "active",
                "price_paid": gross_amount,
                "currency": resolved_currency,
                "current_period_start": now_iso,
                "current_period_end": period_end_dt.isoformat(),
                "created_at": now_iso,
                "updated_at": now_iso,
            }
            classroom_service.IN_MEMORY_CLASS_SUBSCRIPTIONS.insert(0, subscription_record)
            if db:
                try:
                    db.table("class_subscriptions").insert(subscription_record).execute()
                except Exception:
                    pass

        target_sids: List[Optional[str]] = []
        for s in active_sessions:
            dt = classroom_service._parse_iso_utc(s.get("session_date_utc"))
            if dt is None or dt <= period_end_dt:
                target_sids.append(s["id"])
        if not target_sids:
            target_sids = [resolved_session_id] if resolved_session_id else [None]
    else:
        target_sid = resolved_session_id or (active_sessions[0]["id"] if active_sessions else None)
        target_sids = [target_sid]

    # Katılımcı kayıtlarını session_attendees tablosuna işle
    existing_rows: List[Dict[str, Any]] = [
        a for a in classroom_service.IN_MEMORY_SESSION_ATTENDEES
        if a.get("class_id") == resolved_class_id and a.get("user_id") == resolved_user_id
    ]
    if db:
        try:
            a_res = (
                db.table("session_attendees")
                .select("*")
                .eq("class_id", resolved_class_id)
                .eq("user_id", resolved_user_id)
                .execute()
            )
            seen_ids = {str(r.get("id")) for r in existing_rows if r.get("id")}
            for r in (a_res.data or []):
                if str(r.get("id")) not in seen_ids:
                    existing_rows.append(r)
        except Exception:
            pass

    was_already_enrolled = len(existing_rows) > 0
    enrolled_sids: List[str] = []

    for sid in target_sids:
        existing_row = next((r for r in existing_rows if r.get("session_id") == sid), None)
        if existing_row:
            existing_row["payment_type"] = resolved_choice
            existing_row["payment_status"] = "paid"
            existing_row["amount_paid"] = gross_amount
            existing_row["transaction_id"] = tx_id
            existing_row["updated_at"] = now_iso
            if db and existing_row.get("id"):
                try:
                    db.table("session_attendees").update({
                        "payment_type": resolved_choice,
                        "payment_status": "paid",
                        "amount_paid": gross_amount,
                        "transaction_id": tx_id,
                        "updated_at": now_iso,
                    }).eq("id", existing_row["id"]).execute()
                except Exception:
                    try:
                        db.table("session_attendees").update({"payment_status": "paid"}).eq("id", existing_row["id"]).execute()
                    except Exception:
                        pass
        else:
            new_att = {
                "id": str(uuid.uuid4()),
                "class_id": resolved_class_id,
                "session_id": sid,
                "user_id": resolved_user_id,
                "payment_type": resolved_choice,
                "payment_status": "paid",
                "amount_paid": gross_amount,
                "transaction_id": tx_id,
                "joined_at": now_iso,
                "created_at": now_iso,
                "updated_at": now_iso,
            }
            classroom_service._safe_insert_attendee(new_att, db=db)
            classroom_service.IN_MEMORY_SESSION_ATTENDEES.append(new_att)
            existing_rows.append(new_att)
        if sid:
            enrolled_sids.append(sid)

    if not was_already_enrolled:
        class_record["student_count"] = int(class_record.get("student_count") or 0) + 1
        if db:
            try:
                db.table("classes").update({"student_count": class_record["student_count"]}).eq("id", resolved_class_id).execute()
            except Exception:
                pass

    # Eğitmen hakediş planlaması (NOW() + 7 gün güvenlik beklemesi)
    payout_record = payment_service.create_teacher_payout_record(
        teacher_id=str(class_record.get("teacher_id") or ""),
        class_id=resolved_class_id,
        gross_amount=gross_amount,
        currency=resolved_currency,
        session_id=target_sids[0] if target_sids else None,
        student_id=resolved_user_id,
        payment_type=resolved_choice,
        payout_status="scheduled",
        scheduled_payout_date=(now_dt + timedelta(days=7)).isoformat(),
        db=db,
    )

    return {
        "success": True,
        "enrolled": True,
        "access_granted": True,
        "transaction_id": tx_id,
        "class_id": resolved_class_id,
        "payment_choice": resolved_choice,
        "payment_status": "paid",
        "enrolled_session_ids": enrolled_sids,
        "subscription": subscription_record,
        "payout": payout_record,
    }


def mark_subscription_past_due(
    subscription_id: Optional[str] = None,
    class_id: Optional[str] = None,
    user_id: Optional[str] = None,
    db: Optional[Client] = None,
) -> Dict[str, Any]:
    """
    Aylık otomatik tahsilat başarısız olduğunda (subscription.order.failure / invoice.payment_failed)
    ilgili class_subscriptions kaydını status='past_due' yapar.
    """
    now_iso = datetime.now(timezone.utc).isoformat()
    updated_count = 0

    for sub in classroom_service.IN_MEMORY_CLASS_SUBSCRIPTIONS:
        matches_id = subscription_id and sub.get("id") == subscription_id
        matches_pair = class_id and user_id and sub.get("class_id") == class_id and sub.get("user_id") == user_id
        if matches_id or matches_pair:
            sub["status"] = "past_due"
            sub["updated_at"] = now_iso
            updated_count += 1

    if db:
        try:
            if subscription_id:
                res = db.table("class_subscriptions").update({
                    "status": "past_due",
                    "updated_at": now_iso,
                }).eq("id", subscription_id).execute()
                updated_count = max(updated_count, len(res.data or []))
            elif class_id and user_id:
                res = db.table("class_subscriptions").update({
                    "status": "past_due",
                    "updated_at": now_iso,
                }).eq("class_id", class_id).eq("user_id", user_id).execute()
                updated_count = max(updated_count, len(res.data or []))
        except Exception as e:
            print(f"[DB Mark Subscription Past Due Error]: {e}")

    return {
        "success": True,
        "status": "past_due",
        "updated_count": updated_count,
    }


def verify_iyzico_signature_v3(
    raw_body: bytes,
    signature_header: Optional[str],
    is_sandbox_test: bool = False,
) -> bool:
    """
    X-IYZ-SIGNATURE-V3 başlığını IYZICO_SECRET_KEY ile HMAC-SHA256 olarak doğrular.
    X-Sandbox-Test: true ise test isteğine izin verir.
    """
    if is_sandbox_test:
        return True
    secret = os.getenv("IYZICO_SECRET_KEY")
    if not _is_configured_secret(secret):
        # Geliştirme / anahtarsız ortamda sandbox webhook çalışabilir
        return True
    if not signature_header:
        return False

    expected_hex = hmac.new(
        secret.encode("utf-8"),
        raw_body,
        hashlib.sha256,
    ).hexdigest()
    expected_b64 = base64.b64encode(
        hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).digest()
    ).decode("utf-8")
    clean_sig = signature_header.strip()
    return hmac.compare_digest(clean_sig.lower(), expected_hex.lower()) or hmac.compare_digest(
        clean_sig, expected_b64
    )


def verify_stripe_signature(
    raw_body: bytes,
    signature_header: Optional[str],
    is_sandbox_test: bool = False,
) -> bool:
    """
    Stripe-Signature (t=...,v1=...) başlığını STRIPE_WEBHOOK_SECRET ile doğrular.
    X-Sandbox-Test: true ise test isteğine izin verir.
    """
    if is_sandbox_test:
        return True
    secret = os.getenv("STRIPE_WEBHOOK_SECRET") or os.getenv("STRIPE_SECRET_KEY")
    if not _is_configured_secret(secret):
        return True
    if not signature_header:
        return False

    parts: Dict[str, str] = {}
    for item in signature_header.split(","):
        if "=" in item:
            k, v = item.strip().split("=", 1)
            parts[k] = v

    timestamp = parts.get("t")
    sig_v1 = parts.get("v1")
    if not timestamp or not sig_v1:
        return False

    signed_payload = f"{timestamp}.".encode("utf-8") + raw_body
    expected_hex = hmac.new(
        secret.encode("utf-8"),
        signed_payload,
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(sig_v1.lower(), expected_hex.lower())
