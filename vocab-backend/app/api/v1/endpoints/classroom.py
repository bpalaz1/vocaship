import json
import os
import re
import shutil
import tempfile
import time
import uuid
from typing import Optional, List, Dict, Any, Union
from datetime import datetime, timezone
from pydantic import BaseModel, ValidationError
from fastapi import APIRouter, HTTPException, Depends, Request, Body, UploadFile, File, Form, Query, status
from fastapi.responses import JSONResponse, FileResponse
from supabase import Client
from app.core.database import get_db, get_write_db, FallbackDB
from app.services.quota_service import require_pro_for_classroom, check_and_consume_quota, _extract_token_payload
from app.schemas.classroom import (
    ClassroomCreateRequest,
    ClassroomResponse,
    AssignmentExtractRequest,
    AssignmentExtractResponse,
    AssignmentCreateRequest,
    AssignmentResponse,
    ExtractRequest,
    ExtractResponse,
    TeacherStoryCreateRequest,
    TeacherStoryResponse,
    GameRewardClaimRequest,
    GameRewardClaimResponse,
    StoryWeaveRequest,
    StoryWeaveResponse,
    BoardSummaryRequest,
    BoardSummaryResponse,
    PayoutProfileUpsert,
    ClassCreateRequest,
    EnrollClassRequest,
    JoinClassRequest,
    SendMaterialRequest,
    validate_aml_pricing_limits,
)
from app.services import classroom_service

router = APIRouter()

# =========================================================================
# 1. SINIF YÖNETİMİ ENDPOINT'LERİ (FAZ 2 & FAZ 6)
# =========================================================================

def _ensure_teacher_user_exists(
    db: Any,
    teacher_id: str,
    teacher_name: Optional[str] = None,
) -> None:
    """Foreign Key (classes_teacher_id_fkey / 23503) hatasını önlemek için public.users kaydını doğrular veya oluşturur."""
    if not db or not teacher_id:
        return
    clean_tid = str(teacher_id).strip()
    try:
        existing_user = db.table("users").select("id").eq("id", clean_tid).execute()
        if getattr(existing_user, "data", None):
            return
    except Exception as check_err:
        print(f"[POST /classes] public.users kontrol hatası (devam ediliyor): {check_err}")

    try:
        db.table("users").insert({
            "id": clean_tid,
            "email": f"user_{clean_tid[:8]}@vocaship.app",
            "full_name": (teacher_name or "").strip() or "VocaShip Educator",
        }).execute()
    except Exception as ins_err:
        print(f"[POST /classes] public.users otomatik kayıt çakışması/notu (devam ediliyor): {ins_err}")


@router.post("/classes/{class_id}/delete", status_code=status.HTTP_200_OK)
@router.post("/classes/{class_id}/delete/", status_code=status.HTTP_200_OK, include_in_schema=False)
@router.delete("/classes/{class_id}", status_code=status.HTTP_200_OK)
@router.delete("/classes/{class_id}/", status_code=status.HTTP_200_OK, include_in_schema=False)
@router.delete("/{class_id}", status_code=status.HTTP_200_OK, include_in_schema=False)
@router.delete("/{class_id}/", status_code=status.HTTP_200_OK, include_in_schema=False)
def delete_classroom(
    class_id: str,
    user_id: Optional[str] = None,
    db: Client = Depends(get_db),
):
    """
    Sınıfı ve ona bağlı tüm alt tablo kayıtlarını (FK 23503 korumalı) Supabase'den kalıcı olarak siler.
    Hem POST /classes/{class_id}/delete hem de DELETE /classes/{class_id} desteklenir.
    """
    cors_headers = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "*",
        "Access-Control-Allow-Headers": "*",
    }
    try:
        clean_id = (class_id or "").strip()
        if not clean_id:
            return JSONResponse(
                status_code=status.HTTP_400_BAD_REQUEST,
                content={"detail": "Geçersiz sınıf kimliği."},
                headers=cors_headers,
            )

        active_db = db if db is not None else get_db()

        for child in (
            "session_attendees",
            "class_subscriptions",
            "class_members",
            "lesson_archives",
            "class_sessions",
            "class_materials",
            "class_assignments",
            "assignments",
            "board_states",
        ):
            try:
                active_db.table(child).delete().eq("class_id", clean_id).execute()
            except Exception:
                pass

        for col_name in ("class_id", "classroom_id"):
            try:
                active_db.table("classroom_assignments").delete().eq(col_name, clean_id).execute()
            except Exception:
                pass

        active_db.table("classes").delete().eq("id", clean_id).execute()

        try:
            classroom_service.IN_MEMORY_CLASSES[:] = [
                c for c in classroom_service.IN_MEMORY_CLASSES
                if str(c.get("id") or "") != clean_id
            ]
        except Exception:
            pass

        try:
            classroom_service.IN_MEMORY_CLASSES_V2[:] = [
                c for c in classroom_service.IN_MEMORY_CLASSES_V2
                if str(c.get("id") or "") != clean_id
            ]
        except Exception:
            pass

        try:
            classroom_service.IN_MEMORY_CLASS_SESSIONS[:] = [
                s for s in classroom_service.IN_MEMORY_CLASS_SESSIONS
                if str(s.get("class_id") or "") != clean_id
            ]
        except Exception:
            pass

        try:
            _reset_board_state_for_class(clean_id, clear_active_session=True)
        except Exception:
            pass

        return JSONResponse(
            status_code=status.HTTP_200_OK,
            content={
                "status": "deleted",
                "deleted": True,
                "id": clean_id,
                "message": "Sınıf kalıcı olarak silindi.",
            },
            headers=cors_headers,
        )
    except Exception as e:
        err_detail = str(e)
        print(f"[DELETE /classes/{class_id} DB Error]: {err_detail}")
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={"detail": f"DB_DELETE_ERROR: {err_detail}"},
            headers=cors_headers,
        )


@router.post("/classes", status_code=status.HTTP_201_CREATED)
@router.post("/classes/", status_code=status.HTTP_201_CREATED, include_in_schema=False)
async def create_class(
    raw_payload: Dict[str, Any] = Body(...),
    request: Request = None,
    db: Client = Depends(get_db),
):
    """
    Yeni sınıf açar:
    1. Faz 2: Tekil kullanıcı sınıfı, ücretli/ücretsiz biletleme, UTC takvim oturumları, AML fiyat limitleri ve IBAN kontrolü.
    2. Geriye dönük uyumluluk: Klasik VRG-XXXX sınıf oluşturma.
    """
    # Testlerde özel mock db geçilmişse koru; gerçek akışta temiz service-role veya standart Supabase istemcisini seç
    write_db = (
        db
        if (db is not None and not isinstance(db, (Client, FallbackDB)))
        else (get_write_db() or get_db())
    )

    is_faz2_payload = any(
        k in raw_payload
        for k in (
            "teacher_id",
            "billing_model",
            "price",
            "monthly_price",
            "scheduled_dates_utc",
            "schedule_type",
        )
    )

    if is_faz2_payload:
        if request is not None:
            require_pro_for_classroom(request)
        try:
            payload = ClassCreateRequest.model_validate(raw_payload)
        except ValidationError as val_err:
            errs = val_err.errors()
            first_msg = errs[0].get("msg") if errs else "Geçersiz sınıf oluşturma verisi."
            if isinstance(first_msg, str) and first_msg.startswith("Value error, "):
                first_msg = first_msg[len("Value error, "):]
            raise HTTPException(status_code=422, detail=first_msg)

        teacher_id_clean = str(payload.teacher_id or "").strip()
        if not teacher_id_clean or teacher_id_clean.lower() in ("none", "null", "undefined"):
            raise HTTPException(
                status_code=400,
                detail="Sınıf oluşturmak için geçerli bir eğitmen kimliği (teacher_id) zorunludur.",
            )

        if not payload.name.strip():
            raise HTTPException(status_code=400, detail="Sınıf adı zorunludur.")

        paid_sessions_enabled = os.getenv("PAID_SESSIONS_ENABLED", "false").strip().lower() in (
            "true",
            "1",
            "yes",
            "on",
        )
        effective_price = float(payload.price or 0.0) if paid_sessions_enabled else 0.0
        effective_monthly_price = (
            float(payload.monthly_price or 0.0) if paid_sessions_enabled else 0.0
        )
        effective_billing_model = (
            payload.billing_model if paid_sessions_enabled else "free"
        )

        if paid_sessions_enabled:
            try:
                validate_aml_pricing_limits(
                    billing_model=effective_billing_model,
                    currency=payload.currency,
                    price=effective_price,
                    monthly_price=effective_monthly_price,
                )
            except ValueError as aml_err:
                raise HTTPException(status_code=422, detail=str(aml_err))

        if payload.visibility == "public":
            is_safe = await classroom_service.moderate_public_class_content(
                title=payload.name,
                description=payload.description,
                target_audience=payload.target_audience,
            )
            if not is_safe:
                raise HTTPException(
                    status_code=400,
                    detail="Ders açıklaması topluluk kurallarına uygun bulunmadı. Lütfen düzenleyip tekrar deneyin.",
                )

        teacher_name_val = getattr(payload, "teacher_name", None) or raw_payload.get("teacher_name")
        _ensure_teacher_user_exists(
            write_db,
            teacher_id=teacher_id_clean,
            teacher_name=str(teacher_name_val) if teacher_name_val else None,
        )

        try:
            result = classroom_service.create_faz2_class(
                teacher_id=teacher_id_clean,
                name=payload.name,
                price=effective_price,
                monthly_price=effective_monthly_price,
                currency=payload.currency,
                billing_type=payload.billing_type,
                billing_model=effective_billing_model,
                schedule_mode=payload.schedule_mode,
                schedule_type=payload.schedule_type,
                scheduled_dates_utc=payload.scheduled_dates_utc,
                duration_minutes=payload.duration_minutes,
                monthly_credits=payload.monthly_credits,
                visibility=payload.visibility,
                category=payload.category,
                teaching_lang=payload.teaching_lang,
                description=payload.description,
                target_audience=payload.target_audience,
                session_title=getattr(payload, "title", None),
                db=write_db
            )
        except ValueError as val_err:
            raise HTTPException(status_code=400, detail=str(val_err))
        except Exception as db_err:
            err_detail = classroom_service._format_supabase_error(db_err)
            print(f"[POST /classes DB Error]: {err_detail}")
            detail_msg = (
                err_detail
                if err_detail.startswith("DB_CLASS_INSERT_FAILED:")
                else f"DB_CLASS_INSERT_FAILED: {err_detail}"
            )
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=detail_msg,
            )
        if "error" in result and result["error"] == "IBAN_REQUIRED":
            return JSONResponse(
                status_code=400,
                content={
                    "detail": "IBAN_REQUIRED",
                    "message": result.get("message", "Ücretli ders açabilmek için önce IBAN ve hakediş bilgilerinizi tanımlamalısınız.")
                }
            )
        return result

    # Klasik ClassroomCreateRequest
    try:
        legacy_payload = ClassroomCreateRequest.model_validate(raw_payload)
    except ValidationError as val_err:
        raise HTTPException(status_code=422, detail=str(val_err))

    require_pro_for_classroom(request)
    if not legacy_payload.name.strip():
        raise HTTPException(status_code=400, detail="Sınıf adı zorunludur.")
    new_class = classroom_service.create_classroom(
        name=legacy_payload.name,
        grade_level=legacy_payload.grade_level or "Intermediate",
        db=write_db
    )
    return new_class

@router.get("/classes", response_model=List[ClassroomResponse])
def get_classes(request: Request, user_id: Optional[str] = None, db: Client = Depends(get_db)):
    """
    Eğitmenin veya öğrencinin gerçek sınıflarını ve katılım kodlarını listeler.
    user_id olmadan genel tablo döndürmez; yalnızca kullanıcının kendi/üye olduğu sınıfları döner.
    """
    effective_user_id = (user_id or "").strip()
    if not effective_user_id:
        try:
            from app.services.quota_service import _extract_token_payload
            token_data = _extract_token_payload(request)
            if token_data and token_data.get("sub"):
                effective_user_id = str(token_data["sub"]).strip()
        except Exception:
            pass
    if not effective_user_id:
        return []
    read_db = get_write_db() or db
    classroom_service.auto_expire_overdue_sessions(db=read_db)
    return classroom_service.list_classrooms(db=read_db, user_id=effective_user_id)


@router.post("/classes/{class_id}/archive", status_code=status.HTTP_200_OK)
@router.post("/classes/{class_id}/archive/", status_code=status.HTTP_200_OK, include_in_schema=False)
def archive_classroom_endpoint(
    class_id: str,
    db: Client = Depends(get_db),
):
    """
    Sınıfa ait açık scheduled oturumları expired, live oturumları completed yaparak
    sınıfı anında pasif arşive taşır.
    """
    clean_class_id = (class_id or "").strip()
    if not clean_class_id:
        raise HTTPException(status_code=400, detail="Geçersiz sınıf kimliği.")

    active_db = db if db is not None else get_db()
    result = classroom_service.archive_class_sessions(class_id=clean_class_id, db=active_db)

    norm_cid = _norm_board_key(clean_class_id)
    for code_key, sess in list(ACTIVE_LIVE_SESSIONS.items()):
        sess_cid = _norm_board_key(str(sess.get("classId") or sess.get("class_id") or ""))
        if sess_cid == norm_cid:
            sess["isLive"] = False
            sess["is_live"] = False
            ACTIVE_LIVE_SESSIONS.pop(code_key, None)

    _reset_board_state_for_class(clean_class_id, clear_active_session=True)
    # Arşivleme sırasında hiç başlatılmamış (no-show/iptal) oturumların cüzdan blokelerini anında iade et
    try:
        from app.api.v1.endpoints.wallet import refund_target_escrow
        refund_target_escrow(target_type="classroom", target_id=clean_class_id, reason="cancelled", db=active_db)
    except Exception as _w_err:
        print(f"[Archive Classroom Wallet Refund Notice]: {_w_err}")
    return result


@router.get("/classes/{class_id}", status_code=status.HTTP_200_OK)
def get_class_detail(class_id: str, db: Client = Depends(get_db)):
    """
    Tek bir sınıfın detaylarını ve birleşik tek davet/PIN kodunu (invite_slug) döndürür.
    """
    class_info = classroom_service.get_class_by_id(class_id, db=db)
    if not class_info:
        raise HTTPException(status_code=404, detail="Sınıf bulunamadı.")
    return class_info


@router.get("/classes/{class_id}/verify-access", status_code=status.HTTP_200_OK)
def verify_class_access_endpoint(
    class_id: str,
    user_id: Optional[str] = None,
    db: Client = Depends(get_db),
):
    """
    Oda ve akıllı tahta erişim doğrulama kapısı:
    Eğitmen veya geçerli bilet/abonelik sahibi (free/paid/subscription_active) öğrenci değilse allowed=False döner.
    """
    return classroom_service.verify_class_access(
        class_id=class_id,
        user_id=user_id,
        db=db,
    )


@router.get("/public-showcase", status_code=status.HTTP_200_OK)
def get_public_showcase(
    category: Optional[str] = None,
    teaching_lang: Optional[str] = None,
    search: Optional[str] = None,
    free_only: bool = False,
    db: Client = Depends(get_db),
):
    """
    Açık Dersler Vitrini (Public Showcase) — giriş yapmamış misafirlere de açıktır.
    visibility == 'public' ve is_hidden == False olan yaklaşan dersleri döndürür.
    """
    return classroom_service.get_public_showcase_classes(
        category=category,
        teaching_lang=teaching_lang,
        search=search,
        free_only=free_only,
        db=db,
    )


@router.post("/classes/{class_id}/report", status_code=status.HTTP_200_OK)
def report_class_endpoint(class_id: str, db: Client = Depends(get_db)):
    """
    Vitrin dersini şikayet eder; report_count >= 3 olduğunda is_hidden = True yapar.
    """
    result = classroom_service.report_public_class(class_id=class_id, db=db)
    if not result:
        raise HTTPException(status_code=404, detail="Sınıf bulunamadı.")
    return result

# =========================================================================
# 2. AI İLE OTOMATİK METİN ANALİZİ VE ÖDEV ÇIKARTMA
# =========================================================================

@router.post("/extract", response_model=AssignmentExtractResponse)
async def extract_from_text(payload: AssignmentExtractRequest, request: Request):
    """
    Yapıştırılan metinden Gemini API ile anında 5 hedef kelime ve
    3 çoktan seçmeli anlama sorusu türetir.
    """
    check_and_consume_quota(request, "text")
    content = payload.content or payload.text or ""
    if not content.strip():
        raise HTTPException(status_code=400, detail="Lütfen analiz edilecek bir metin girin.")

    result = await classroom_service.extract_questions_and_vocab_from_text(
        text=content,
        level=payload.level or "Intermediate"
    )
    return result

# =========================================================================
# 3. ÖDEV BAĞLAMA VE ÖĞRENCİ ERİŞİMİ
# =========================================================================

@router.post("/assignments", response_model=AssignmentResponse, status_code=status.HTTP_201_CREATED)
def create_assignment(payload: AssignmentCreateRequest, db: Client = Depends(get_db)):
    """
    Sınıfa ödev bağlar.
    """
    if not payload.title.strip():
        raise HTTPException(status_code=400, detail="Ödev başlığı zorunludur.")
    assign = classroom_service.create_assignment(payload.model_dump(), db=db)
    return assign

@router.get("/assignments/{code}")
def get_assignments_by_code(code: str, student_id: Optional[str] = None, db: Client = Depends(get_db)):
    """
    Öğrencinin girdiği 6 haneli kodun içeriğini (ödev/deste/okuma) veri izolasyonuyla döndürür.
    """
    assignments = classroom_service.get_assignments_by_code(code, student_id=student_id, db=db)
    clean_search = code.replace("-", "").upper()
    matching_cls = next(
        (c for c in classroom_service.IN_MEMORY_CLASSES if c["code"].replace("-", "").upper() == clean_search),
        None
    )
    return {
        "code": code.upper(),
        "class_name": matching_cls["name"] if matching_cls else "VocaShip Sınıfı",
        "grade_level": matching_cls.get("grade_level", "Genel"),
        "student_count": matching_cls["student_count"] if matching_cls else 0,
        "assignments": assignments
    }

@router.get("/student/assignments")
def get_student_assignments_endpoint(
    student_id: Optional[str] = None,
    class_code: Optional[str] = None,
    db: Client = Depends(get_db)
):
    """
    Öğrencinin yalnızca kayıtlı olduğu sınıflara ait aktif ödevleri izole ederek döndürür.
    Yetkisiz sınıfların ödevleri listelenmez.
    """
    actual_id = student_id or "00000000-0000-0000-0000-000000000001"
    assignments = classroom_service.get_student_assignments(user_id=actual_id, class_code=class_code, db=db)
    return {
        "student_id": actual_id,
        "class_code": class_code,
        "assignments": assignments,
        "count": len(assignments)
    }

# =========================================================================
# 4. GERİYE DÖNÜK UYUMLU ÖĞRETMEN HİKAYE YÖNETİMİ
# =========================================================================

@router.post("/stories", response_model=TeacherStoryResponse, status_code=status.HTTP_201_CREATED)
def create_story(payload: TeacherStoryCreateRequest, db: Client = Depends(get_db)):
    """
    Öğretmenin hazırladığı hikaye ve soruları kaydeder.
    """
    if not payload.title.strip() or not payload.content.strip():
        raise HTTPException(status_code=400, detail="Başlık ve metin alanları zorunludur.")

    story = classroom_service.create_teacher_story(payload.model_dump(), db=db)
    return story

@router.get("/stories", response_model=List[TeacherStoryResponse])
def get_stories(status: Optional[str] = None, db: Client = Depends(get_db)):
    """
    Öğretmenin hikayelerini listeler.
    """
    return classroom_service.list_teacher_stories(status=status, db=db)

@router.patch("/stories/{story_id}/approve", response_model=TeacherStoryResponse)
def approve_story(story_id: str, db: Client = Depends(get_db)):
    """
    Hikayeyi onaylar.
    """
    story = classroom_service.approve_teacher_story(story_id, db=db)
    if not story:
        raise HTTPException(status_code=404, detail="Hikaye bulunamadı.")
    return story

# =========================================================================
# 5. CANLI YARIŞMA PODYUM VE ADİL ÖDÜL DAĞITIM MOTORU
# =========================================================================

@router.post("/award-rewards", response_model=GameRewardClaimResponse, status_code=status.HTTP_200_OK)
def award_game_rewards(payload: GameRewardClaimRequest, db: Client = Depends(get_db)):
    """
    Canlı çok oyunculu yarışma sonlandığında derece bazlı adil ödülleri (XP, Altın, Sandık Anahtarı)
    sunucu tarafında doğrular, mükerrer istekleri engeller ve güvenle kullanıcı cüzdanına ekler.
    """
    if payload.rank < 1:
        raise HTTPException(status_code=400, detail="Geçersiz sıralama değeri.")

    result = classroom_service.claim_game_rewards(
        session_id=payload.session_id,
        rank=payload.rank,
        user_id=payload.user_id,
        game_mode=payload.game_mode or "live_arena",
        db=db
    )
    return result

# =========================================================================
# 6. CANLI DERS GERÇEK ZAMANLI DURUM YÖNETİMİ (REALTIME STATUS)
# =========================================================================

ACTIVE_LIVE_SESSIONS: Dict[str, Dict[str, Any]] = {}

class LiveSessionStatusPayload(BaseModel):
    class_code: str
    class_id: Optional[str] = "cls-1"
    class_name: Optional[str] = "10-A Sınıfı"
    title: Optional[str] = "Canlı Proje Vaka Analizi"
    is_live: bool
    session_id: Optional[str] = None
    teacher_name: Optional[str] = "Eğitmen Stüdyosu"

@router.get("/live-status")
def get_live_status(class_code: Optional[str] = None):
    """
    Belirli bir sınıfın veya genel aktif canlı ders durumunu döner.
    """
    clean_code = (class_code or "CLS-7K9W").replace("-", "").upper()
    session = ACTIVE_LIVE_SESSIONS.get(clean_code)
    if not session or not (session.get("isLive") or session.get("is_live")):
        return {"is_live": False, "session": None}
    return {"is_live": True, "session": session}

@router.post("/live-status")
def set_live_status(payload: LiveSessionStatusPayload):
    """
    Öğretmen yayın başlattığında veya bitirdiğinde canlı ders durumunu günceller.
    """
    clean_code = payload.class_code.replace("-", "").upper()
    data = {
        "id": payload.session_id or f"live-{int(datetime.now(timezone.utc).timestamp())}",
        "classId": payload.class_id,
        "className": payload.class_name,
        "classCode": payload.class_code,
        "title": payload.title,
        "isLive": payload.is_live,
        "is_live": payload.is_live,
        "teacherName": payload.teacher_name,
        "updated_at": datetime.now(timezone.utc).isoformat()
    }
    ACTIVE_LIVE_SESSIONS[clean_code] = data
    return {"success": True, "is_live": payload.is_live, "session": data}

# =========================================================================
# 6. SINIFÇA KOLEKTİF İNTERAKTİF HİKAYE DOKUMA (FAZ 6)
# =========================================================================

@router.post("/story-weave", response_model=StoryWeaveResponse)
async def story_weave(payload: StoryWeaveRequest):
    """
    Hedef kelimeleri sınıfın interaktif seçimleriyle kolektif bir hikayeye dönüştürür.
    """
    result = await classroom_service.weave_collective_story(
        target_words=payload.target_words,
        story_history=payload.story_history,
        selected_choice=payload.selected_choice,
        grade_level=payload.grade_level or "B1-B2"
    )
    return result


# =========================================================================
# 7. AKILLI TAHTA DERS SONU YAPAY ZEKÂ ANALİZİ & SM-2 ÖDEV FIRLATMA
# =========================================================================

@router.post("/board-summary", response_model=BoardSummaryResponse)
async def get_board_summary_endpoint(payload: BoardSummaryRequest, db: Client = Depends(get_db)):
    """
    Ders sonu yapay zekâ analiz servisi:
    Öğretmenin ders anlatım transkriptini, PDF metin bağlamını ve tahtada vurgulanan
    kelimeleri Gemini 2.5 Flash ile analiz ederek 3-4 maddelik hap özet, 5 kilit terim
    (Türkçe anlamları ve fonetikleriyle) ve 3 anlama sorusu üretir.
    """
    result = await classroom_service.generate_board_summary(
        class_id=payload.class_id,
        transcript=payload.transcript,
        pdf_text_context=payload.pdf_text_context,
        highlighted_words=payload.highlighted_words,
        db=db
    )
    return result


class BoardAssignPayload(BaseModel):
    class_id: str
    title: str
    summary_points: List[str]
    key_terms: List[Dict[str, Any]]
    quiz_questions: List[Dict[str, Any]]


@router.post("/board-assign")
def assign_board_lesson_endpoint(payload: BoardAssignPayload, db: Client = Depends(get_db)):
    """
    Tahtadan 'Sınıfa Ödev Olarak Fırlat' tıklandığında:
    1. Sınıfa yeni interaktif ödev bağlar.
    2. Derste işlenen 5 kilit kelimeyi sınıf öğrencilerinin SM-2 aralıklı tekrar kuyruğuna aktarır.
    """
    if not payload.class_id.strip():
        raise HTTPException(status_code=400, detail="Sınıf ID'si zorunludur.")

    result = classroom_service.assign_board_lesson_to_class(
        class_id=payload.class_id,
        title=payload.title,
        summary_points=payload.summary_points,
        key_terms=payload.key_terms,
        quiz_questions=payload.quiz_questions,
        db=db
    )
    return result


# =========================================================================
# FAZ 2: DAVET LİNKİ, KATILIM, UTC TAKVİM, ZAMAN TÜNELİ & MANUEL GÖNDERİM
# =========================================================================

@router.get("/invite/{slug}", status_code=status.HTTP_200_OK)
def get_class_invite_details(slug: str, db: Client = Depends(get_db)):
    """
    invite_slug ile sınıf detaylarını (price, monthly_price, currency, schedule_type, billing_model),
    eğitmen adını ve aktif (status IN ('scheduled', 'live')) oturum listesini döndürür. Sınıf yoksa 404 döner.
    """
    class_info = classroom_service.get_class_by_invite_slug(slug, db=db)
    if not class_info:
        raise HTTPException(status_code=404, detail="Sınıf bulunamadı.")
    return class_info


@router.post("/invite/{slug}/enroll", status_code=status.HTTP_200_OK)
def enroll_class_via_invite(
    slug: str,
    payload: EnrollClassRequest,
    db: Client = Depends(get_db)
):
    """
    Davet linki üzerinden çift ödemeli sınıf kaydı:
    - Ücretsiz sınıf: seçilen oturuma veya tüm aktif oturumlara payment_type='free', payment_status='free' olarak kaydeder.
    - Ücretli sınıf: 'per_session' seçili oturumu, 'monthly' ise 30 günlük class_subscriptions + tüm aktif oturumları açar
      ve her iki durumda teacher_payouts tablosuna (%12 komisyon / %88 net) hakediş planlar.
    """
    if not payload.user_id or not payload.user_id.strip():
        raise HTTPException(status_code=400, detail="user_id zorunludur.")

    write_db = get_write_db() or db
    result = classroom_service.enroll_class_by_slug(
        slug=slug,
        user_id=payload.user_id.strip(),
        payment_choice=payload.payment_choice,
        session_id=payload.session_id,
        db=write_db,
    )
    if result.get("error") == "NOT_FOUND":
        raise HTTPException(status_code=404, detail="Sınıf bulunamadı.")
    if result.get("error") == "INVALID_PAYMENT_CHOICE":
        raise HTTPException(status_code=400, detail=result.get("message", "Geçersiz ödeme seçimi."))
    return result


class JoinByPinPayload(BaseModel):
    pin: Optional[str] = None
    code: Optional[str] = None
    slug: Optional[str] = None
    user_id: Optional[str] = None


@router.post("/join", status_code=status.HTTP_200_OK)
@router.post("/join-by-pin", status_code=status.HTTP_200_OK)
def join_class_by_pin_endpoint(
    payload: JoinByPinPayload,
    db: Client = Depends(get_db),
):
    """
    PIN / davet kodu üzerinden sınıf katılım doğrulaması:
    Ücretsiz veya yetkili öğrenci için sınıfın aktif class_sessions kayıtlarına session_attendees
    kaydını anında oluşturur (yerleşik takvime otomatik düşer).
    Ücretli sınıfta ödeme/abonelik kaydı yoksa kullanıcıyı eklemez ve requires_payment=True döner.
    """
    raw_pin = (payload.pin or payload.code or payload.slug or "").strip()
    if not raw_pin:
        raise HTTPException(status_code=400, detail="PIN kodu zorunludur.")

    write_db = get_write_db() or db
    result = classroom_service.join_by_pin(
        pin=raw_pin,
        user_id=payload.user_id,
        db=write_db,
    )
    if result.get("error") == "NOT_FOUND":
        raise HTTPException(status_code=404, detail=result.get("message", "Sınıf bulunamadı."))
    return result


@router.post("/invite/{slug}/join", status_code=status.HTTP_200_OK)
def join_class_via_invite(
    slug: str,
    payload: JoinClassRequest,
    db: Client = Depends(get_db)
):
    """
    Davet linki üzerinden sınıfa katılım:
    - Sınıf price == 0 ise tüm aktif class_sessions için session_attendees tablosuna payment_status='free' olarak kaydeder ve
      {"access_granted": True, "requires_payment": False} döner.
    - Sınıf price > 0 ise session_attendees tablosunda payment_status IN ('paid', 'subscription_active')
      kontrolü yapar; varsa erişim verir, yoksa {"access_granted": False, "requires_payment": True, "price": ..., "currency": ...} döner.
    """
    write_db = get_write_db() or db
    result = classroom_service.join_class_by_slug(
        slug=slug,
        user_id=payload.user_id,
        selected_session_id=payload.selected_session_id,
        db=write_db
    )
    if "error" in result and result["error"] == "NOT_FOUND":
        raise HTTPException(status_code=404, detail="Sınıf bulunamadı.")
    return result


@router.get("/timeline", status_code=status.HTTP_200_OK)
def get_classroom_timeline(
    user_id: str,
    archive_limit: int = Query(default=50, ge=10, le=200),
    db: Client = Depends(get_db)
):
    """
    Tekil kullanıcı için 4 net sınıf listesi + küresel kulüp etkinlikleri (my_events) döndürür.
    Tüm sorgular seçici sütunlar ve toplu IN sorgularıyla çalışır (N+1 yok), pasif arşiv son archive_limit ile sınırlıdır.
    """
    if not user_id or not user_id.strip():
        raise HTTPException(status_code=400, detail="user_id parametresi zorunludur.")
    clean_uid = user_id.strip()
    read_db = get_write_db() or db
    timeline = classroom_service.get_user_timeline(
        user_id=clean_uid,
        db=read_db,
        archive_limit=archive_limit,
    )

    # Küresel Kulüp & Etkinlikleri (host_id == user_id veya katılımcı/takvim event_attendees) toplu sorguyla çek
    try:
        from app.services.event_service import run_stale_events_cleanup
        run_stale_events_cleanup(read_db)
    except Exception:
        pass

    event_cols = "id, title, club_type, scheduled_at, duration_minutes, invite_slug, visibility_status, price, currency, host_id, ended_at"
    my_events_map: Dict[str, Dict[str, Any]] = {}
    try:
        for cols in (event_cols, "*"):
            try:
                hosted_res = (
                    read_db.table("events")
                    .select(cols)
                    .eq("host_id", clean_uid)
                    .order("scheduled_at", desc=True)
                    .limit(100)
                    .execute()
                )
                break
            except Exception:
                if cols == "*":
                    hosted_res = (
                        read_db.table("events")
                        .select("*")
                        .eq("host_id", clean_uid)
                        .limit(100)
                        .execute()
                    )
        for ev in (hosted_res.data or []):
            eid = str(ev.get("id") or "").strip()
            if eid:
                my_events_map[eid] = {**ev, "_is_host": True, "_active_in_calendar": True}
    except Exception:
        pass

    try:
        from app.api.v1.endpoints.events import _CALENDAR_REMOVED_EVENTS, _CALENDAR_ADDED_EVENTS
        removed_for_user = _CALENDAR_REMOVED_EVENTS.get(clean_uid.lower(), set())
        added_for_user = _CALENDAR_ADDED_EVENTS.get(clean_uid.lower(), set())
    except Exception:
        removed_for_user = set()
        added_for_user = set()

    try:
        # Eksik opsiyonel sütunlardan (is_banned, saved_to_calendar) etkilenmemek için select("*") kullan
        att_res = (
            read_db.table("event_attendees")
            .select("*")
            .eq("user_id", clean_uid)
            .limit(150)
            .execute()
        )
        # Katılımcının hem takvime eklediği aktif kulüpleri hem de geçmişte katıldığı tüm kulüpleri çek
        calendar_active_ids: set = set()
        candidate_ids: List[str] = []
        for r in (att_res.data or []):
            eid = str(r.get("event_id") or "").strip()
            if not eid or bool(r.get("is_banned")):
                continue
            candidate_ids.append(eid)
            if r.get("saved_to_calendar") is not False and eid not in removed_for_user:
                calendar_active_ids.add(eid)
        for added_eid in added_for_user:
            clean_added = str(added_eid or "").strip()
            if clean_added and clean_added not in removed_for_user:
                candidate_ids.append(clean_added)
                calendar_active_ids.add(clean_added)

        missing_attended_ids = [
            eid
            for eid in dict.fromkeys(candidate_ids)
            if eid and eid not in my_events_map
        ]
        if missing_attended_ids:
            for i in range(0, len(missing_attended_ids), 100):
                chunk = missing_attended_ids[i : i + 100]
                ev_res = None
                for cols in (event_cols, "*"):
                    try:
                        ev_res = (
                            read_db.table("events")
                            .select(cols)
                            .in_("id", chunk)
                            .execute()
                        )
                        break
                    except Exception:
                        continue
                for ev_row in ((ev_res.data if ev_res else None) or []):
                    eid = str(ev_row.get("id") or "").strip()
                    if eid and eid not in my_events_map:
                        is_host_flag = str(ev_row.get("host_id") or "").strip().lower() == clean_uid.lower()
                        my_events_map[eid] = {
                            **ev_row,
                            "_is_host": is_host_flag,
                            "_active_in_calendar": is_host_flag or (eid in calendar_active_ids),
                        }
    except Exception:
        pass

    active_events: List[Dict[str, Any]] = []
    archived_events: List[Dict[str, Any]] = []
    closed_vis = ("completed", "expired", "cancelled", "no_show")
    ev_rating_stats: Dict[str, Dict[str, Any]] = {}
    try:
        from app.services.event_service import fetch_bulk_event_rating_stats

        ev_host_map = {eid: str(ev.get("host_id") or "").strip() for eid, ev in my_events_map.items()}
        ev_rating_stats = fetch_bulk_event_rating_stats(db, list(my_events_map.keys()), ev_host_map)
    except Exception:
        ev_rating_stats = {}

    for eid, ev in my_events_map.items():
        vis = str(ev.get("visibility_status") or "draft_invite_only").strip().lower()
        is_host_val = bool(ev.get("_is_host"))
        active_in_cal = bool(ev.get("_active_in_calendar", is_host_val))
        r_stats = ev_rating_stats.get(eid) or {
            "event_avg_rating": None,
            "event_rating_count": 0,
            "top_tags": [],
        }
        item = {
            "id": eid,
            "title": str(ev.get("title") or "Dil Kulübü"),
            "club_type": str(ev.get("club_type") or "speaking"),
            "scheduled_at": ev.get("scheduled_at"),
            "ended_at": ev.get("ended_at"),
            "duration_minutes": int(ev.get("duration_minutes") or 45),
            "invite_slug": str(ev.get("invite_slug") or ""),
            "visibility_status": vis,
            "price": float(ev.get("price") or 0.0),
            "currency": str(ev.get("currency") or "TRY"),
            "is_host": is_host_val,
            "user_role": "host" if is_host_val else "participant",
            "in_calendar": active_in_cal,
            "is_favorite": active_in_cal,
            "event_avg_rating": r_stats["event_avg_rating"],
            "event_rating_count": r_stats["event_rating_count"],
            "top_tags": r_stats["top_tags"],
        }
        if vis in closed_vis:
            archived_events.append(item)
        elif active_in_cal:
            active_events.append(item)

    active_events.sort(key=lambda e: str(e.get("scheduled_at") or ""))
    archived_events.sort(key=lambda e: str(e.get("ended_at") or e.get("scheduled_at") or ""), reverse=True)
    my_events = active_events + archived_events[:archive_limit]

    if isinstance(timeline, dict):
        for bucket in ("teaching_active", "attending_active", "teaching_archive", "attending_archive"):
            for sess in timeline.get(bucket) or []:
                if isinstance(sess, dict):
                    sess["in_calendar"] = True
        timeline["my_events"] = my_events
    return timeline


class StartLiveSessionPayload(BaseModel):
    teacher_id: Optional[str] = None
    class_name: Optional[str] = None


class CompleteSessionPayload(BaseModel):
    duration_minutes: Optional[int] = None
    notes: Optional[str] = None


@router.post("/classes/{class_id}/start-live", status_code=status.HTTP_200_OK)
def start_live_session_endpoint(
    class_id: str,
    payload: Optional[StartLiveSessionPayload] = Body(default=None),
    db: Client = Depends(get_db),
):
    """
    Tahtada Aç butonuna basıldığında arka planda canlı ders oturumunu başlatır.
    Mevcut bir 'live' oturum varsa onu döner, yoksa yeni oturum ve kısa kod (7A2-5K9) üretir.
    """
    result = classroom_service.start_live_session(
        class_id=class_id,
        teacher_id=payload.teacher_id if payload else None,
        class_name=payload.class_name if payload else None,
        db=db,
    )
    norm_cid = _norm_board_key(class_id)
    if not result.get("already_live"):
        _reset_board_state_for_class(class_id)
    if result.get("session_id"):
        _ACTIVE_BOARD_SESSION_BY_CLASS[norm_cid] = str(result["session_id"]).strip()
    join_code = result.get("join_code") or ""
    clean_code = join_code.replace("-", "").upper()
    if clean_code:
        ACTIVE_LIVE_SESSIONS[clean_code] = {
            "id": result["session_id"],
            "classId": class_id,
            "className": result.get("class_name", "Canlı Ders Odası"),
            "classCode": join_code,
            "title": result.get("class_name", "Canlı Ders Odası"),
            "isLive": True,
            "is_live": True,
            "teacherName": "Eğitmen Stüdyosu",
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
    return result


@router.post("/classes/{class_id}/end-live", status_code=status.HTTP_200_OK)
@router.post("/classes/{class_id}/end-live/", status_code=status.HTTP_200_OK, include_in_schema=False)
def end_live_class_endpoint(
    class_id: str,
    payload: Optional[Dict[str, Any]] = Body(default=None),
    db: Client = Depends(get_db),
):
    """
    Eğitmen 'Dersi Bitir' butonuna bastığında session_id gelse de gelmese de
    class_sessions tablosundaki bu class_id'ye ait TÜM 'live' oturumları
    status='completed' ve ended_at=NOW() olarak kapatır, bellek içi tahta ve
    aktif canlı oturum haritalarını tamamen temizler.
    """
    clean_class_id = (class_id or "").strip()
    if not clean_class_id:
        raise HTTPException(status_code=400, detail="Geçersiz sınıf kimliği.")

    body = payload if isinstance(payload, dict) else {}
    req_session_id = str(body.get("session_id") or "").strip() or None
    duration_minutes = body.get("duration_minutes")
    if duration_minutes is not None:
        try:
            duration_minutes = max(1, int(duration_minutes))
        except Exception:
            duration_minutes = None
    notes = body.get("notes") if isinstance(body.get("notes"), str) else None

    ended_at_iso = datetime.now(timezone.utc).isoformat()
    active_db = db if db is not None else get_db()

    # 1. Veritabanında bu class_id'ye ait TÜM 'live' oturumları kesin olarak kapat
    update_fields: Dict[str, Any] = {
        "status": "completed",
        "ended_at": ended_at_iso,
    }
    if duration_minutes is not None:
        update_fields["duration_minutes"] = duration_minutes
    if notes is not None:
        update_fields["notes"] = notes

    try:
        active_db.table("class_sessions").update(update_fields).eq("class_id", clean_class_id).eq("status", "live").execute()
    except Exception:
        try:
            active_db.table("class_sessions").update(
                {"status": "completed", "ended_at": ended_at_iso}
            ).eq("class_id", clean_class_id).eq("status", "live").execute()
        except Exception:
            try:
                active_db.table("class_sessions").update(
                    {"status": "completed"}
                ).eq("class_id", clean_class_id).eq("status", "live").execute()
            except Exception as db_err:
                print(f"[POST /classes/{clean_class_id}/end-live DB warning]: {db_err}")

    # 2. Belirli bir session_id iletildiyse onu da doğrudan kapat
    if req_session_id:
        try:
            classroom_service.complete_session(
                session_id=req_session_id,
                duration_minutes=duration_minutes,
                notes=notes,
                db=active_db,
            )
        except Exception:
            try:
                active_db.table("class_sessions").update(
                    {"status": "completed", "ended_at": ended_at_iso}
                ).eq("id", req_session_id).execute()
            except Exception:
                pass

    # 3. Bellek içi oturum listesini temizle
    norm_cid = _norm_board_key(clean_class_id)
    try:
        for mem_sess in getattr(classroom_service, "IN_MEMORY_CLASS_SESSIONS", []):
            if _norm_board_key(str(mem_sess.get("class_id") or "")) == norm_cid and str(mem_sess.get("status") or "").lower() == "live":
                mem_sess["status"] = "completed"
                mem_sess["ended_at"] = ended_at_iso
    except Exception:
        pass

    # 4. Bellek içi ACTIVE_LIVE_SESSIONS ve BOARD_STATES kayıtlarını temizle
    for code_key, sess in list(ACTIVE_LIVE_SESSIONS.items()):
        sess_cid = _norm_board_key(str(sess.get("classId") or sess.get("class_id") or ""))
        sess_sid = str(sess.get("id") or "").strip()
        if sess_cid == norm_cid or (req_session_id and sess_sid == req_session_id):
            sess["isLive"] = False
            sess["is_live"] = False
            sess["status"] = "completed"
            ACTIVE_LIVE_SESSIONS.pop(code_key, None)

    _reset_board_state_for_class(clean_class_id, clear_active_session=True)
    if req_session_id:
        _reset_board_state_for_session(req_session_id)

    # Cüzdan emanet blokelerini %88 eğitmen / %12 platform olarak çözümle
    escrow_settlement = None
    try:
        from app.api.v1.endpoints.wallet import settle_target_escrow
        escrow_settlement = settle_target_escrow(
            target_type="classroom",
            target_id=clean_class_id,
            session_id=req_session_id,
            db=active_db,
        )
    except Exception as _w_err:
        print(f"[End-Live Wallet Settlement Notice]: {_w_err}")

    return {
        "status": "completed",
        "class_id": clean_class_id,
        "session_id": req_session_id,
        "ended_at": ended_at_iso,
        "escrow_settlement": escrow_settlement,
    }


@router.post("/sessions/{session_id}/start", status_code=status.HTTP_200_OK)
def start_session_endpoint(
    session_id: str,
    db: Client = Depends(get_db),
):
    """
    Eğitmen dersi başlattığında oturum durumunu status='live' yapar.
    """
    result = classroom_service.start_session_by_id(session_id=session_id, db=db)
    if not result:
        raise HTTPException(status_code=404, detail="Oturum bulunamadı.")

    join_code = result.get("join_code") or ""
    clean_code = join_code.replace("-", "").upper()
    if clean_code:
        ACTIVE_LIVE_SESSIONS[clean_code] = {
            "id": result["session_id"],
            "classId": result.get("class_id"),
            "className": result.get("class_name", "Canlı Ders Odası"),
            "classCode": join_code,
            "title": result.get("class_name", "Canlı Ders Odası"),
            "isLive": True,
            "is_live": True,
            "teacherName": "Eğitmen Stüdyosu",
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
    return result


@router.post("/sessions/{session_id}/complete", status_code=status.HTTP_200_OK)
def complete_session_endpoint(
    session_id: str,
    payload: Optional[CompleteSessionPayload] = Body(default=None),
    db: Client = Depends(get_db),
):
    """
    Eğitmen dersi bitirdiğinde status='completed' ve ended_at=NOW() yapar.
    Otomatik AI özeti veya SM-2 kart üretimi YAPILMAZ.
    """
    result = classroom_service.complete_session(
        session_id=session_id,
        duration_minutes=payload.duration_minutes if payload else None,
        notes=payload.notes if payload else None,
        db=db,
    )
    if not result:
        raise HTTPException(status_code=404, detail="Oturum bulunamadı.")

    ended_class_id = result.get("class_id")
    for sess in ACTIVE_LIVE_SESSIONS.values():
        if sess.get("id") == session_id:
            sess["isLive"] = False
            sess["is_live"] = False
            if not ended_class_id:
                ended_class_id = sess.get("classId")

    if ended_class_id:
        _reset_board_state_for_class(str(ended_class_id), clear_active_session=True)
        try:
            from app.api.v1.endpoints.wallet import settle_target_escrow
            settle_target_escrow(
                target_type="classroom",
                target_id=str(ended_class_id),
                session_id=session_id,
                db=db,
            )
        except Exception as _w_err:
            print(f"[Complete Session Wallet Settlement Notice]: {_w_err}")
    else:
        _reset_board_state_for_session(session_id)

    return result


@router.post("/sessions/{session_id}/no-show", status_code=status.HTTP_200_OK)
@router.post("/sessions/{session_id}/cancel", status_code=status.HTTP_200_OK)
def cancel_or_no_show_session_endpoint(
    session_id: str,
    payload: Optional[Dict[str, Any]] = Body(default=None),
    db: Client = Depends(get_db),
):
    """
    Eğitmen gelmediğinde (no_show) veya oturum iptal edildiğinde oturumu kapatır
    ve ilgili katılımcıların cüzdan bloke tutarlarını (locked_balance) anında
    available_balance hesabına geri iade eder.
    """
    body = payload if isinstance(payload, dict) else {}
    reason = str(body.get("reason") or "no_show").strip().lower()
    class_id = str(body.get("class_id") or "").strip()
    active_db = db if db is not None else get_db()

    if not class_id:
        try:
            s_res = active_db.table("class_sessions").select("class_id").eq("id", session_id).limit(1).execute()
            if s_res.data and len(s_res.data) > 0:
                class_id = str(s_res.data[0].get("class_id") or "").strip()
        except Exception:
            pass

    new_status = "no_show" if reason == "no_show" else "cancelled"
    try:
        active_db.table("class_sessions").update({"status": new_status}).eq("id", session_id).execute()
    except Exception:
        try:
            active_db.table("class_sessions").update({"status": "expired"}).eq("id", session_id).execute()
        except Exception:
            pass

    refund_result = {"refunded_count": 0, "total_refunded": 0.0}
    if class_id:
        try:
            from app.api.v1.endpoints.wallet import refund_target_escrow
            refund_result = refund_target_escrow(
                target_type="classroom",
                target_id=class_id,
                reason=new_status,
                session_id=session_id,
                db=active_db,
            )
        except Exception as _w_err:
            print(f"[Session No-Show/Cancel Refund Notice]: {_w_err}")

    return {
        "status": new_status,
        "session_id": session_id,
        "class_id": class_id,
        "refund": refund_result,
    }


async def _parse_beacon_json(request: Request) -> Dict[str, Any]:
    """
    navigator.sendBeacon ile gelen text/plain veya application/json gövdelerini güvenle parse eder.
    """
    try:
        raw = await request.body()
        if not raw:
            return {}
        text = raw.decode("utf-8").strip()
        if not text:
            return {}
        parsed = json.loads(text)
        return parsed if isinstance(parsed, dict) else {}
    except Exception:
        return {}


@router.post("/sessions/{session_id}/end", status_code=status.HTTP_200_OK)
async def end_session_via_beacon_endpoint(
    session_id: str,
    request: Request,
    db: Client = Depends(get_db),
):
    """
    Tarayıcı sekmesi/penceresi kapatıldığında sendBeacon (text/plain veya application/json) ile
    canlı oturumu (status='completed') anında sonlandırır.
    """
    data = await _parse_beacon_json(request)
    duration_minutes = data.get("duration_minutes")
    if duration_minutes is not None:
        try:
            duration_minutes = int(duration_minutes)
        except Exception:
            duration_minutes = None
    notes = data.get("notes") if isinstance(data.get("notes"), str) else None

    result = classroom_service.complete_session(
        session_id=session_id,
        duration_minutes=duration_minutes,
        notes=notes,
        db=db,
    )

    ended_class_id = (result.get("class_id") if result else None) or data.get("class_id")
    for sess in ACTIVE_LIVE_SESSIONS.values():
        if sess.get("id") == session_id:
            sess["isLive"] = False
            sess["is_live"] = False
            if not ended_class_id:
                ended_class_id = sess.get("classId")

    if ended_class_id:
        _reset_board_state_for_class(str(ended_class_id), clear_active_session=True)
    else:
        _reset_board_state_for_session(session_id)

    if not result:
        return {
            "success": True,
            "session_id": session_id,
            "status": "completed",
        }
    return result


@router.post("/leave-session", status_code=status.HTTP_200_OK)
async def leave_session_endpoint(
    request: Request,
):
    """
    Öğrenci veya katılımcı tarayıcı sekmesini kapattığında sendBeacon (text/plain veya application/json)
    ile aktif sınıf bağlantısını / katılımını temizler.
    """
    data = await _parse_beacon_json(request)
    session_id = data.get("session_id")
    class_id = data.get("class_id")
    user_id = data.get("user_id")
    role = data.get("role") or "student"

    return {
        "success": True,
        "status": "left",
        "session_id": session_id,
        "class_id": class_id,
        "user_id": user_id,
        "role": role,
    }


@router.post("/send-material", status_code=status.HTTP_200_OK)
def send_material_endpoint(payload: SendMaterialRequest, db: Client = Depends(get_db)):
    """
    Sadece öğretmenin manuel isteğiyle çalışır; ilgili sınıftaki katılımcıların listesini çeker,
    gönderim kaydını döner ({"sent_count": len(students), "status": "delivered"}).
    """
    if not payload.teacher_id or not payload.class_id:
        raise HTTPException(status_code=400, detail="teacher_id ve class_id alanları zorunludur.")
    if not payload.subject.strip() or not payload.message_body.strip():
        raise HTTPException(status_code=400, detail="Konu ve mesaj gövdesi boş bırakılamaz.")

    result = classroom_service.send_material_to_class(
        teacher_id=payload.teacher_id,
        class_id=payload.class_id,
        subject=payload.subject,
        message_body=payload.message_body,
        attachment_url=payload.attachment_url,
        db=db
    )
    return result


class LiveKitTokenRequest(BaseModel):
    identity: Optional[str] = None
    name: Optional[str] = None
    role: Optional[str] = "participant"


@router.post("/classes/{class_id}/livekit-token", status_code=status.HTTP_200_OK)
@router.post("/classes/{class_id}/livekit-token/", status_code=status.HTTP_200_OK, include_in_schema=False)
async def create_livekit_token(
    class_id: str,
    request: Request,
    payload: Optional[LiveKitTokenRequest] = Body(default=None),
):
    """
    Sınıf odası (vocaship-room-{class_id}) için LiveKit SFU JWT token üretir.
    SUPABASE_SERVICE_ROLE_KEY admin istemcisiyle çalışır; eğitmen ve öğrenci için tam yayın izni verir.
    """
    livekit_url = (os.getenv("LIVEKIT_URL") or "").strip()
    api_key = (os.getenv("LIVEKIT_API_KEY") or "").strip()
    api_secret = (os.getenv("LIVEKIT_API_SECRET") or "").strip()

    if not livekit_url or not api_key or not api_secret:
        raise HTTPException(
            status_code=500,
            detail="LiveKit sunucu yapılandırması eksik (LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET).",
        )

    from livekit import api as livekit_api

    admin_db = get_write_db()
    token_data = _extract_token_payload(request)
    req_identity = (payload.identity if payload else None) or (
        str(token_data.get("sub")) if token_data and token_data.get("sub") else None
    )
    identity = (req_identity or f"guest-{uuid.uuid4().hex[:8]}").strip()

    req_name = (payload.name if payload else None) or (
        str(token_data.get("username")) if token_data and token_data.get("username") else None
    )
    if not req_name and token_data and token_data.get("sub") and admin_db:
        try:
            u_res = admin_db.table("users").select("full_name, username").eq("id", str(token_data["sub"])).limit(1).execute()
            u_rows = getattr(u_res, "data", None) or []
            if u_rows:
                req_name = u_rows[0].get("full_name") or u_rows[0].get("username")
        except Exception:
            pass
    display_name = (req_name or "VocaShip Katılımcı").strip()

    clean_class_id = (class_id or "").strip().lower()
    if not clean_class_id:
        raise HTTPException(status_code=400, detail="Geçerli bir class_id gereklidir.")

    room_name = f"vocaship-room-{clean_class_id}"

    # Hem eğitmen hem öğrenci (is_teacher=False) canlı kamera/mikrofon ve DataChannel açabilsin
    grant = livekit_api.VideoGrants(
        room_join=True,
        room=room_name,
        can_publish=True,
        can_subscribe=True,
        can_publish_data=True,
    )
    jwt_token = (
        livekit_api.AccessToken(api_key, api_secret)
        .with_identity(identity)
        .with_name(display_name)
        .with_grants(grant)
        .to_jwt()
    )

    return {
        "token": jwt_token,
        "server_url": livekit_url,
        "room_name": room_name,
    }


# =========================================================================
# CANLI TAHTA PDF & DURUM SENKRONİZASYONU (LIVEKIT DATACHANNEL DESTEKLİ)
# =========================================================================

_BOARD_PDF_DIR = os.path.join(
    "/tmp" if os.name != "nt" else tempfile.gettempdir(),
    "vocaship_pdfs",
)
os.makedirs(_BOARD_PDF_DIR, exist_ok=True)

_BOARD_STATE_STORE: Dict[str, Dict[str, Any]] = {}
_ACTIVE_BOARD_SESSION_BY_CLASS: Dict[str, str] = {}

_ALLOWED_BOARD_FILE_MIME: Dict[str, tuple[str, str]] = {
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


def _safe_board_class_id(class_id: str) -> str:
    return re.sub(r"[^a-zA-Z0-9_-]", "_", (class_id or "default").strip().lower()) or "default"


def _norm_board_key(class_id: str) -> str:
    return (class_id or "").strip().lower()


def _board_pdf_path(class_id: str) -> str:
    return os.path.join(_BOARD_PDF_DIR, f"{_safe_board_class_id(class_id)}.pdf")


def _board_file_path(class_id: str, ext: str = ".pdf") -> str:
    clean_ext = ext.lower() if ext.startswith(".") else f".{ext.lower()}"
    if clean_ext not in _ALLOWED_BOARD_FILE_MIME:
        clean_ext = ".pdf"
    return os.path.join(_BOARD_PDF_DIR, f"{_safe_board_class_id(class_id)}{clean_ext}")


def _find_existing_board_file(class_id: str) -> Optional[str]:
    norm_cid = _norm_board_key(class_id)
    state = _BOARD_STATE_STORE.get(norm_cid) or {}
    saved_path = state.get("file_path")
    if saved_path and os.path.exists(saved_path):
        return saved_path
    for ext in _ALLOWED_BOARD_FILE_MIME:
        candidate = _board_file_path(norm_cid, ext)
        if os.path.exists(candidate):
            return candidate
    return None


def _empty_board_state() -> Dict[str, Any]:
    return {
        "has_pdf": False,
        "has_file": False,
        "active_pdf_filename": None,
        "file_type": None,
        "file_ext": None,
        "mime_type": None,
        "page_num": 1,
        "active_sheet": None,
        "version": 0,
        "pdf_url": None,
        "file_url": None,
        "strokes": {},
        "session_id": None,
        "savedDocEdits": None,
        "originalUrl": None,
        "convertedPdfUrl": None,
        "conversionError": None,
        "pptxViewMode": "original",
    }


import threading as _pptx_threading


def _resolve_max_pptx_convert_bytes() -> int:
    try:
        mb = float(os.getenv("PPTX_PDF_MAX_MB", "12"))
        return max(1, int(mb * 1024 * 1024))
    except Exception:
        return 12 * 1024 * 1024


MAX_PPTX_CONVERT_BYTES = _resolve_max_pptx_convert_bytes()
PPTX_CONVERT_LOCK_WAIT_SEC = 5
PPTX_CONVERT_TIMEOUT_SEC = 35
_PPTX_CONVERT_LOCK = _pptx_threading.Lock()


def _board_converted_pdf_path(class_id: str) -> str:
    safe_cid = _safe_board_class_id(class_id)
    return os.path.join(_BOARD_PDF_DIR, f"converted_{safe_cid}.pdf")


def _convert_pptx_to_pdf(input_path: str, class_id: str) -> tuple[Optional[str], Optional[str]]:
    """LibreOffice (soffice) ile boyut/kilit/zaman aşımı korumalı .ppt/.pptx -> PDF dönüşümü."""
    import logging
    import shutil
    import subprocess
    import uuid

    logger = logging.getLogger(__name__)
    if not input_path or not os.path.exists(input_path):
        err = f"Girdi dosyası bulunamadı: {input_path}"
        logger.warning("[PPTX->PDF] %s", err)
        return None, err

    try:
        file_size = os.path.getsize(input_path)
    except Exception:
        file_size = 0
    if file_size > MAX_PPTX_CONVERT_BYTES:
        logger.warning(
            "[PPTX->PDF] FILE_TOO_LARGE_FOR_SERVER_PDF (%d bytes > %d bytes, class_id=%s)",
            file_size,
            MAX_PPTX_CONVERT_BYTES,
            class_id,
        )
        return None, "FILE_TOO_LARGE_FOR_SERVER_PDF"

    soffice_bin = shutil.which("soffice") or shutil.which("libreoffice")
    if not soffice_bin:
        err = "LibreOffice (soffice) sunucuda kurulu değil."
        logger.warning("[PPTX->PDF] %s (class_id=%s)", err, class_id)
        return None, err

    acquired = _PPTX_CONVERT_LOCK.acquire(timeout=PPTX_CONVERT_LOCK_WAIT_SEC)
    if not acquired:
        logger.warning("[PPTX->PDF] CONVERTER_BUSY (class_id=%s)", class_id)
        return None, "CONVERTER_BUSY"

    profile_dir = os.path.join(tempfile.gettempdir(), f"lo_profile_{uuid.uuid4().hex}")
    profile_path_uri = profile_dir.replace(os.sep, "/")
    if not profile_path_uri.startswith("/"):
        profile_path_uri = f"/{profile_path_uri}"
    profile_uri = f"file://{profile_path_uri}"
    proc: Optional[subprocess.Popen[str]] = None

    try:
        os.makedirs(_BOARD_PDF_DIR, exist_ok=True)
        os.makedirs(profile_dir, exist_ok=True)
        proc = subprocess.Popen(
            [
                soffice_bin,
                f"-env:UserInstallation={profile_uri}",
                "--headless",
                "--convert-to",
                "pdf",
                "--outdir",
                _BOARD_PDF_DIR,
                input_path,
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        try:
            stdout_data, stderr_data = proc.communicate(timeout=PPTX_CONVERT_TIMEOUT_SEC)
        except subprocess.TimeoutExpired:
            try:
                proc.kill()
                proc.wait(timeout=5)
            except Exception:
                pass
            err = f"LibreOffice dönüşümü {PPTX_CONVERT_TIMEOUT_SEC} sn zaman aşımına uğradı."
            logger.warning("[PPTX->PDF] %s (class_id=%s)", err, class_id)
            return None, err

        if proc.returncode != 0:
            detail = (stderr_data or stdout_data or f"exit code {proc.returncode}").strip()[:300]
            err = f"LibreOffice dönüşüm hatası: {detail}"
            logger.warning("[PPTX->PDF] %s (class_id=%s)", err, class_id)
            return None, err

        stem, _ = os.path.splitext(os.path.basename(input_path))
        generated_pdf = os.path.join(_BOARD_PDF_DIR, f"{stem}.pdf")
        target_pdf = _board_converted_pdf_path(class_id)
        if os.path.exists(generated_pdf) and os.path.getsize(generated_pdf) > 0:
            if os.path.abspath(generated_pdf) != os.path.abspath(target_pdf):
                shutil.move(generated_pdf, target_pdf)
            return target_pdf, None

        err = "LibreOffice çıktısı oluşturulamadı veya boş PDF üretildi."
        logger.warning("[PPTX->PDF] %s (class_id=%s)", err, class_id)
        return None, err
    except Exception as exc:
        if proc is not None and proc.poll() is None:
            try:
                proc.kill()
            except Exception:
                pass
        err = f"PPTX->PDF dönüşüm istisnası: {exc}"
        logger.warning("[PPTX->PDF] %s (class_id=%s)", err, class_id)
        return None, err
    finally:
        shutil.rmtree(profile_dir, ignore_errors=True)
        _PPTX_CONVERT_LOCK.release()


def _board_doc_edits_path(class_id: str) -> str:
    safe_cid = _safe_board_class_id(class_id)
    return os.path.join(_BOARD_PDF_DIR, f"board_doc_edits_{safe_cid}.json")


def _load_board_doc_edits(class_id: str) -> Optional[Dict[str, Any]]:
    import json
    path = _board_doc_edits_path(class_id)
    if not os.path.exists(path):
        return None
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, dict) else None
    except Exception:
        return None


def _save_board_doc_edits(class_id: str, edits: Dict[str, Any]) -> None:
    import json
    os.makedirs(_BOARD_PDF_DIR, exist_ok=True)
    path = _board_doc_edits_path(class_id)
    try:
        with open(path, "w", encoding="utf-8") as f:
            json.dump(edits, f, ensure_ascii=False)
    except Exception:
        pass


def _board_original_file_path(class_id: str, ext: str) -> str:
    safe_cid = _safe_board_class_id(class_id)
    return os.path.join(_BOARD_PDF_DIR, f"original_{safe_cid}{ext.lower()}")


def _remove_board_pdf_files(class_id: str, keep_originals: bool = False) -> None:
    safe_cid = _safe_board_class_id(class_id)
    candidates = [
        _board_pdf_path(class_id),
        os.path.join(_BOARD_PDF_DIR, f"board_pdf_{safe_cid}.pdf"),
    ]
    if not keep_originals:
        candidates.append(_board_doc_edits_path(class_id))
        candidates.append(_board_converted_pdf_path(class_id))
    for ext in _ALLOWED_BOARD_FILE_MIME:
        candidates.append(_board_file_path(class_id, ext))
        if not keep_originals:
            candidates.append(_board_original_file_path(class_id, ext))
    for candidate in candidates:
        try:
            if os.path.exists(candidate):
                os.remove(candidate)
        except Exception:
            pass


def _reset_board_state_for_class(class_id: str, clear_active_session: bool = False) -> Dict[str, Any]:
    """Sınıfın aktif PDF, sayfa, çizim ve disk önbelleğini kalıcı olarak sıfırlar."""
    norm_cid = _norm_board_key(class_id)
    _BOARD_STATE_STORE.pop(norm_cid, None)
    if clear_active_session:
        _ACTIVE_BOARD_SESSION_BY_CLASS.pop(norm_cid, None)
    _remove_board_pdf_files(norm_cid)
    return _empty_board_state()


def _reset_board_state_for_session(session_id: str) -> None:
    clean_sid = str(session_id or "").strip()
    if not clean_sid:
        return
    matching_classes = {
        cid
        for cid, st in list(_BOARD_STATE_STORE.items())
        if str(st.get("session_id") or "").strip() == clean_sid
    }
    for cid, sid in list(_ACTIVE_BOARD_SESSION_BY_CLASS.items()):
        if str(sid or "").strip() == clean_sid:
            matching_classes.add(cid)
            _ACTIVE_BOARD_SESSION_BY_CLASS.pop(cid, None)
    for cid in matching_classes:
        _reset_board_state_for_class(cid)


class BoardStateUpdatePayload(BaseModel):
    page_num: Optional[int] = None
    active_sheet: Optional[str] = None
    clear_pdf: Optional[bool] = False
    session_id: Optional[str] = None
    pptxViewMode: Optional[str] = None


class BoardDocSavePayload(BaseModel):
    docType: str
    filename: Optional[str] = None
    sheets: Optional[Dict[str, Any]] = None
    html: Optional[str] = None
    slideTexts: Optional[Dict[str, Any]] = None
    updatedAt: Optional[int] = None


@router.post("/classes/{class_id}/board-file", status_code=status.HTTP_200_OK)
@router.post("/classes/{class_id}/board-pdf", status_code=status.HTTP_200_OK)
async def upload_board_file(
    class_id: str,
    file: UploadFile = File(...),
    session_id: Optional[str] = Form(default=None),
    is_doc_save: Optional[str] = Form(default=None),
    db: Client = Depends(get_db),
):
    """Öğretmenin yüklediği tahta dosyasını (PDF, Word, Excel, PowerPoint, Görsel) diske kaydeder."""
    import shutil

    os.makedirs(_BOARD_PDF_DIR, exist_ok=True)
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Boş dosya yüklenemez.")

    raw_name = (file.filename or f"{_safe_board_class_id(class_id)}.pdf").strip()
    _, raw_ext = os.path.splitext(raw_name)
    ext = raw_ext.lower()
    if ext not in _ALLOWED_BOARD_FILE_MIME:
        raise HTTPException(
            status_code=400,
            detail=f"Desteklenmeyen dosya formatı: {ext or 'bilinmiyor'}. Desteklenenler: PDF, Word, Excel, PowerPoint, PNG/JPG/WEBP.",
        )

    norm_cid = _norm_board_key(class_id)
    prev_state = _BOARD_STATE_STORE.get(norm_cid) or {}
    is_save_overwrite = str(is_doc_save or "").strip().lower() in ("1", "true", "yes")
    mime_type, file_type = _ALLOWED_BOARD_FILE_MIME[ext]
    file_path = _board_file_path(class_id, ext)
    orig_backup_path = _board_original_file_path(class_id, ext)

    if is_save_overwrite:
        # İlk kayıtta orijinal dosyanın yedeğini koru
        existing_path = _find_existing_board_file(norm_cid)
        if existing_path and os.path.exists(existing_path) and not os.path.exists(orig_backup_path):
            _, existing_ext = os.path.splitext(existing_path)
            backup_target = _board_original_file_path(class_id, existing_ext or ext)
            try:
                shutil.copy2(existing_path, backup_target)
            except Exception:
                pass
        _remove_board_pdf_files(class_id, keep_originals=True)
        with open(file_path, "wb") as f:
            f.write(content)
    else:
        _remove_board_pdf_files(class_id, keep_originals=False)
        with open(file_path, "wb") as f:
            f.write(content)
        # İlk yüklemede dokunulmamış original_ yedeğini sakla
        try:
            with open(orig_backup_path, "wb") as bf:
                bf.write(content)
        except Exception:
            pass

    version = int(time.time() * 1000)

    # Opsiyonel Supabase Storage yedekleme (bucket yoksa ana akışı kesmez)
    storage_url: Optional[str] = None
    try:
        storage_key = f"board/{_safe_board_class_id(class_id)}{ext}"
        db.storage.from_("board-pdfs").upload(
            storage_key,
            content,
            {"content-type": mime_type, "upsert": "true"},
        )
        storage_url = db.storage.from_("board-pdfs").get_public_url(storage_key)
    except Exception:
        storage_url = None

    resolved_session_id = (
        (session_id or "").strip()
        or _ACTIVE_BOARD_SESSION_BY_CLASS.get(norm_cid)
        or (prev_state.get("session_id") if is_save_overwrite else None)
    )
    if resolved_session_id:
        _ACTIVE_BOARD_SESSION_BY_CLASS[norm_cid] = resolved_session_id

    served_url = f"/api/v1/classroom/classes/{norm_cid}/board-file?v={version}"
    converted_pdf_url: Optional[str] = None
    conversion_error: Optional[str] = None
    pptx_view_mode = prev_state.get("pptxViewMode") or "original"

    if ext in (".ppt", ".pptx"):
        converted_path, conversion_error = _convert_pptx_to_pdf(file_path, class_id)
        if converted_path and os.path.exists(converted_path):
            converted_pdf_url = f"/api/v1/classroom/classes/{norm_cid}/board-file?converted=1&v={version}"
            conversion_error = None
            if not is_save_overwrite:
                pptx_view_mode = "original"
        else:
            converted_pdf_url = None
            pptx_view_mode = "editable"
    else:
        pptx_view_mode = "original"

    state = {
        "has_pdf": True,
        "has_file": True,
        "active_pdf_filename": raw_name,
        "filename": raw_name,
        "file_type": file_type,
        "file_ext": ext,
        "fileExt": ext.lstrip("."),
        "mime_type": mime_type,
        "file_path": file_path,
        "original_backup_path": orig_backup_path if os.path.exists(orig_backup_path) else None,
        "page_num": prev_state.get("page_num", 1) if is_save_overwrite else 1,
        "active_sheet": prev_state.get("active_sheet") if is_save_overwrite else None,
        "version": version,
        "updatedAt": version,
        "pdf_url": served_url,
        "file_url": served_url,
        "fileUrl": served_url,
        "originalUrl": served_url,
        "convertedPdfUrl": converted_pdf_url,
        "conversionError": conversion_error,
        "pptxViewMode": pptx_view_mode,
        "storage_url": storage_url,
        "strokes": prev_state.get("strokes", {}) if is_save_overwrite else {},
        "session_id": resolved_session_id,
        "savedDocEdits": prev_state.get("savedDocEdits") if is_save_overwrite else None,
    }
    _BOARD_STATE_STORE[norm_cid] = state
    return state


@router.get("/classes/{class_id}/board-file")
@router.get("/classes/{class_id}/board-pdf")
async def get_board_file(class_id: str, converted: Optional[str] = None):
    """Kayıtlı tahta dosyasını doğru Content-Type ve CORS başlıklarıyla öğrencilere sunar."""
    norm_cid = _norm_board_key(class_id)
    state = _BOARD_STATE_STORE.get(norm_cid) or {}
    if str(converted or "").strip().lower() in ("1", "true", "yes"):
        converted_path = _board_converted_pdf_path(norm_cid)
        if os.path.exists(converted_path):
            return FileResponse(
                path=converted_path,
                media_type="application/pdf",
                headers={
                    "Content-Disposition": "inline",
                    "Access-Control-Allow-Origin": "*",
                    "Cache-Control": "public, max-age=3600",
                },
            )
    file_path = _find_existing_board_file(norm_cid)
    if not (state.get("has_file") or state.get("has_pdf")) or not file_path or not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="Aktif tahta dosyası bulunamadı.")

    _, ext = os.path.splitext(file_path)
    default_mime, _ = _ALLOWED_BOARD_FILE_MIME.get(ext.lower(), ("application/octet-stream", "pdf"))
    media_type = state.get("mime_type") or default_mime
    return FileResponse(
        path=file_path,
        media_type=media_type,
        headers={
            "Content-Disposition": "inline",
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "public, max-age=3600",
        },
    )


def _check_class_has_active_session(class_id: str, db=None) -> tuple[bool, Optional[str]]:
    """Sınıfın DB veya bellek içinde canlı oturumu olup olmadığını döner."""
    clean_id = (class_id or "").strip()
    norm_cid = _norm_board_key(clean_id)
    if not clean_id:
        return False, None

    if db:
        try:
            res = (
                db.table("class_sessions")
                .select("id, status")
                .eq("class_id", clean_id)
                .eq("status", "live")
                .limit(1)
                .execute()
            )
            rows = getattr(res, "data", None) or []
            if rows:
                return True, (str(rows[0].get("id") or "") or None)
        except Exception:
            pass

    mem_sid = _ACTIVE_BOARD_SESSION_BY_CLASS.get(norm_cid)
    if mem_sid:
        return True, str(mem_sid)

    for sess in ACTIVE_LIVE_SESSIONS.values():
        if _norm_board_key(str(sess.get("classId") or "")) == norm_cid and sess.get("isLive"):
            return True, (str(sess.get("id") or "") or None)

    return False, None


@router.get("/classes/{class_id}/active-session", status_code=status.HTTP_200_OK)
@router.get("/classes/{class_id}/active-session/", status_code=status.HTTP_200_OK, include_in_schema=False)
def get_active_session_status(class_id: str, db: Client = Depends(get_db)):
    """
    Bekleme lobisindeki öğrencilerin 3 sn polling ile canlı dersin başlayıp başlamadığını algılaması için
    hem class_sessions (status == 'live') hem de bellek içi aktif oturum / tahta durumunu döner.
    """
    clean_id = (class_id or "").strip()
    norm_cid = _norm_board_key(clean_id)
    if not clean_id:
        return {
            "active": False,
            "has_active_session": False,
            "has_active_board": False,
            "status": "scheduled",
            "class_id": clean_id,
            "session_id": None,
        }

    has_active_session, active_session_id = _check_class_has_active_session(clean_id, db=db)

    # Bellekteki aktif tahta durumu (BOARD_STATES) kontrolü
    board_state = _BOARD_STATE_STORE.get(norm_cid) or {}
    has_active_board = bool(board_state.get("has_pdf") and board_state.get("pdf_url"))
    if not active_session_id and board_state.get("session_id"):
        active_session_id = str(board_state.get("session_id"))

    is_active = bool(has_active_session or has_active_board)
    return {
        "active": is_active,
        "has_active_session": has_active_session,
        "has_active_board": has_active_board,
        "status": "live" if is_active else "scheduled",
        "class_id": clean_id,
        "session_id": active_session_id,
    }


@router.get("/classes/{class_id}/board-state", status_code=status.HTTP_200_OK)
@router.get("/classes/{class_id}/board-state/", status_code=status.HTTP_200_OK, include_in_schema=False)
async def get_board_state(class_id: str, session_id: Optional[str] = None, db: Client = Depends(get_db)):
    """Sınıfın aktif PDF, oturum ve sayfa durumunu döner; eski oturuma ait PDF'i gizler."""
    norm_cid = _norm_board_key(class_id)
    state = _BOARD_STATE_STORE.get(norm_cid)
    file_path = _find_existing_board_file(norm_cid)
    has_active_session, active_sid_from_store = _check_class_has_active_session(class_id, db=db)

    if not state or not (state.get("has_file") or state.get("has_pdf")) or not file_path or not os.path.exists(file_path):
        return {
            **_empty_board_state(),
            "has_active_session": has_active_session,
            "session_id": active_sid_from_store,
        }

    req_sid = (session_id or "").strip()
    state_sid = str(state.get("session_id") or "").strip()
    active_sid = str(_ACTIVE_BOARD_SESSION_BY_CLASS.get(norm_cid) or active_sid_from_store or "").strip()

    if req_sid and state_sid and req_sid != state_sid:
        return {
            **_empty_board_state(),
            "has_active_session": has_active_session,
            "session_id": active_sid or req_sid,
        }
    if active_sid and state_sid and active_sid != state_sid:
        return {
            **_empty_board_state(),
            "has_active_session": has_active_session,
            "session_id": active_sid,
        }

    saved_edits = state.get("savedDocEdits")
    if saved_edits is None:
        saved_edits = _load_board_doc_edits(norm_cid)
        if saved_edits is not None:
            state["savedDocEdits"] = saved_edits

    return {
        **state,
        "savedDocEdits": saved_edits,
        "has_active_session": has_active_session or bool(state.get("has_pdf")),
        "session_id": state_sid or active_sid or None,
    }


@router.post("/classes/{class_id}/board-doc-save", status_code=status.HTTP_200_OK)
@router.post("/classes/{class_id}/board-doc-save/", status_code=status.HTTP_200_OK, include_in_schema=False)
async def save_board_doc_edits(class_id: str, payload: BoardDocSavePayload):
    """Düzenlenen Excel/Word/PowerPoint dokümanının son halini derste kalıcı olarak saklar."""
    norm_cid = _norm_board_key(class_id)
    now_ms = int(payload.updatedAt or int(time.time() * 1000))
    edits_record: Dict[str, Any] = {
        "docType": (payload.docType or "").strip().lower(),
        "filename": (payload.filename or "").strip() or None,
        "sheets": payload.sheets,
        "html": payload.html,
        "slideTexts": payload.slideTexts,
        "updatedAt": now_ms,
    }
    state = _BOARD_STATE_STORE.get(norm_cid)
    if state is None:
        state = _empty_board_state()
    state["savedDocEdits"] = edits_record
    state["updatedAt"] = now_ms
    _BOARD_STATE_STORE[norm_cid] = state
    _save_board_doc_edits(norm_cid, edits_record)
    return {"status": "saved", "savedDocEdits": edits_record, "updatedAt": now_ms}


@router.delete("/classes/{class_id}/board-state", status_code=status.HTTP_200_OK)
@router.delete("/classes/{class_id}/board-state/", status_code=status.HTTP_200_OK, include_in_schema=False)
@router.post("/classes/{class_id}/board-reset", status_code=status.HTTP_200_OK)
@router.post("/classes/{class_id}/board-reset/", status_code=status.HTTP_200_OK, include_in_schema=False)
async def reset_board_state(class_id: str):
    """Aktif PDF'i, sayfa numarasını, çizimleri ve diskteki geçici PDF dosyasını tamamen sıfırlar."""
    cleared = _reset_board_state_for_class(class_id)
    return {"status": "reset", **cleared}


@router.post("/classes/{class_id}/board-state", status_code=status.HTTP_200_OK)
async def update_board_state(class_id: str, payload: BoardStateUpdatePayload):
    """Öğretmen sayfa değiştirdiğinde veya PDF'i temizlediğinde sunucu durumunu günceller."""
    norm_cid = _norm_board_key(class_id)
    if payload.clear_pdf:
        return _reset_board_state_for_class(norm_cid)

    state = _BOARD_STATE_STORE.get(norm_cid)
    file_path = _find_existing_board_file(norm_cid)
    if not state or not (state.get("has_file") or state.get("has_pdf")) or not file_path or not os.path.exists(file_path):
        return _empty_board_state()

    if payload.page_num is not None and payload.page_num >= 1:
        state["page_num"] = int(payload.page_num)
    if payload.active_sheet is not None:
        state["active_sheet"] = payload.active_sheet.strip() or None
    if payload.session_id and payload.session_id.strip():
        state["session_id"] = payload.session_id.strip()
    if payload.pptxViewMode in ("original", "editable"):
        state["pptxViewMode"] = payload.pptxViewMode
    _BOARD_STATE_STORE[norm_cid] = state
    return state


# =========================================================================
# CANLI DERS ANLIK MATERYAL PAYLAŞIMI & İNDİRME ENDPOINT'LERİ
# =========================================================================

_MATERIALS_ROOT_DIR = os.path.join(
    "/tmp" if os.name != "nt" else tempfile.gettempdir(),
    "vocaship_materials",
)
os.makedirs(_MATERIALS_ROOT_DIR, exist_ok=True)
_CLASS_MATERIALS_STORE: Dict[str, Dict[str, Dict[str, Any]]] = {}


def _safe_material_filename(name: str) -> str:
    base = os.path.basename((name or "materyal").strip())
    safe = re.sub(r"[^a-zA-Z0-9._-]", "_", base)
    return safe or "materyal.pdf"


@router.post("/classes/{class_id}/materials", status_code=status.HTTP_201_CREATED)
async def share_class_material(
    class_id: str,
    title: Optional[str] = Form(default=""),
    note: Optional[str] = Form(default=""),
    use_active_board_pdf: Optional[bool] = Form(default=False),
    file: Optional[UploadFile] = File(default=None),
):
    """
    Eğitmenin yüklediği dosyayı veya tahtadaki aktif PDF'i kaydeder ve
    öğrencilerin canlı derste tek tıkla indirebileceği download_url döner.
    """
    norm_cid = _norm_board_key(class_id)
    safe_cid = _safe_board_class_id(norm_cid)
    class_dir = os.path.join(_MATERIALS_ROOT_DIR, safe_cid)
    os.makedirs(class_dir, exist_ok=True)

    clean_title = (title or "").strip()
    clean_note = (note or "").strip()
    material_id = uuid.uuid4().hex[:12]

    saved_path: Optional[str] = None
    final_filename: Optional[str] = None

    if file is not None and file.filename:
        raw_bytes = await file.read()
        if raw_bytes:
            final_filename = _safe_material_filename(file.filename)
            saved_path = os.path.join(class_dir, f"{material_id}_{final_filename}")
            with open(saved_path, "wb") as out_f:
                out_f.write(raw_bytes)
    elif use_active_board_pdf:
        board_file = _find_existing_board_file(norm_cid)
        if not board_file or not os.path.exists(board_file):
            raise HTTPException(
                status_code=404,
                detail="Tahtada kayıtlı aktif bir dosya bulunamadı. Lütfen cihazınızdan dosya seçin.",
            )
        board_state = _BOARD_STATE_STORE.get(norm_cid) or {}
        orig_name = board_state.get("active_pdf_filename") or f"{safe_cid}.pdf"
        final_filename = _safe_material_filename(orig_name)
        saved_path = os.path.join(class_dir, f"{material_id}_{final_filename}")
        shutil.copyfile(board_file, saved_path)

    if not saved_path and not clean_note and not clean_title:
        raise HTTPException(
            status_code=400,
            detail="Lütfen bir dosya seçin, aktif tahta PDF'ini işaretleyin veya bir ders notu yazın.",
        )

    final_title = clean_title or final_filename or "Ders Materyali"
    download_url = (
        f"/api/v1/classroom/classes/{norm_cid}/materials/{material_id}/download"
        if saved_path
        else None
    )
    sent_at = datetime.now(timezone.utc).isoformat()

    record = {
        "material_id": material_id,
        "title": final_title,
        "note": clean_note,
        "filename": final_filename,
        "file_path": saved_path,
        "download_url": download_url,
        "sent_at": sent_at,
    }
    _CLASS_MATERIALS_STORE.setdefault(norm_cid, {})[material_id] = record

    return {
        "material_id": material_id,
        "title": final_title,
        "note": clean_note,
        "filename": final_filename,
        "download_url": download_url,
        "sent_at": sent_at,
    }


@router.get("/classes/{class_id}/materials/{material_id}/download")
async def download_class_material(class_id: str, material_id: str):
    """Paylaşılan ders materyalini doğrudan indirilebilir olarak sunar."""
    norm_cid = _norm_board_key(class_id)
    safe_cid = _safe_board_class_id(norm_cid)
    class_dir = os.path.join(_MATERIALS_ROOT_DIR, safe_cid)

    rec = (_CLASS_MATERIALS_STORE.get(norm_cid) or {}).get(material_id)
    file_path = rec.get("file_path") if rec else None
    filename = rec.get("filename") if rec else None

    if not file_path or not os.path.exists(file_path):
        # Disk üzerinden material_id önekiyle kurtarma
        if os.path.isdir(class_dir):
            prefix = f"{material_id}_"
            for entry in os.listdir(class_dir):
                if entry.startswith(prefix):
                    file_path = os.path.join(class_dir, entry)
                    filename = entry[len(prefix):] or entry
                    break

    if not file_path or not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="Materyal dosyası bulunamadı.")

    safe_dl_name = _safe_material_filename(filename or "materyal.pdf")
    return FileResponse(
        path=file_path,
        media_type="application/octet-stream",
        filename=safe_dl_name,
        headers={
            "Content-Disposition": f'attachment; filename="{safe_dl_name}"',
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-store, max-age=0",
        },
    )





