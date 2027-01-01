import re
import json
import uuid
import random
import string
from datetime import datetime, timezone, timedelta
from typing import Optional, List, Dict, Any
import asyncio
from app.services.ai_service import async_extract_reading_analysis, call_gemini_with_fallback, async_call_gemini_with_fallback
from app.api.v1.endpoints.ai import COMMON_VOCAB

# Bellek içi yedek havuz (Veritabanı erişilemezse bile çalışmayı garanti eder)
IN_MEMORY_TEACHER_STORIES: List[Dict[str, Any]] = [
    {
        "id": "demo-teacher-story-1",
        "title": "The Whispering Forest",
        "level": "Intermediate",
        "topic": "Doğa & Macera",
        "content": "Deep in the misty valley lay the Whispering Forest. The tall ancient pines murmured secrets to the wind. Clara, a young botanist, walked quietly across the mossy ground. She was searching for a rare luminescent flower that only bloomed under the full moon. Her notebook was filled with meticulous sketches of flora and fauna. As dusk settled, a faint azure glow appeared behind the silver birch trees, rewarding her patience.",
        "target_vocabulary": [
            {"word": "misty", "phonetic": "/ˈmɪs.ti/", "meaning": "sisli, puslu", "example": "Deep in the misty valley lay the forest."},
            {"word": "murmured", "phonetic": "/ˈmɜː.məd/", "meaning": "fısıldadı, mırıldandı", "example": "The tall ancient pines murmured secrets."},
            {"word": "botanist", "phonetic": "/ˈbɒt.ən.ɪst/", "meaning": "botanikçi, bitki bilimci", "example": "Clara, a young botanist, walked quietly."},
            {"word": "luminescent", "phonetic": "/ˌluː.mɪˈnes.ənt/", "meaning": "ışık saçan, parıldayan", "example": "She was searching for a rare luminescent flower."},
            {"word": "meticulous", "phonetic": "/məˈtɪk.jə.ləs/", "meaning": "titiz, özenli", "example": "Her notebook was filled with meticulous sketches."}
        ],
        "comprehension_questions": [
            {
                "question": "What was Clara primarily searching for in the Whispering Forest?",
                "options": [
                    "A lost ancient artifact",
                    "A rare luminescent flower blooming under full moon",
                    "Her runaway pet dog",
                    "A hidden mountain cave"
                ],
                "correct_answer_index": 1,
                "explanation": "Metinde Clara'nın sadece dolunayda açan nadir ışık saçan bir çiçeği aradığı belirtilmektedir."
            },
            {
                "question": "What profession does Clara have?",
                "options": [
                    "A young botanist",
                    "A high school teacher",
                    "An archaeologist",
                    "A wildlife photographer"
                ],
                "correct_answer_index": 0,
                "explanation": "Metinde 'Clara, a young botanist' ifadesi açıkça yer almaktadır."
            },
            {
                "question": "When did the faint azure glow appear?",
                "options": [
                    "At early dawn",
                    "At noon in broad daylight",
                    "As dusk settled",
                    "During a heavy thunderstorm"
                ],
                "correct_answer_index": 2,
                "explanation": "Metne göre 'As dusk settled, a faint azure glow appeared behind the silver birch trees'."
            }
        ],
        "status": "approved",
        "visibility": "class_only",
        "share_code": "WRD-5T2N",
        "created_at": "2026-10-22T10:00:00Z"
    }
]

# Sınıf Yönetimi & Öğretmen Portalı Bellek İçi Havuzları
IN_MEMORY_CLASSES: List[Dict[str, Any]] = []

IN_MEMORY_ASSIGNMENTS: List[Dict[str, Any]] = [
    {
        "id": "assign-1",
        "classroom_id": "cls-1",
        "class_code": "CLS-7K9W",
        "title": "The Architecture of Deep Focus",
        "story_content": "Deep focus is the ability to concentrate without distraction on a demanding task. Cultivating resilience against superficial distractions is essential for complex problem solving.",
        "target_words": [
            {"word": "resilience", "meaning": "Direnç, toparlanma gücü", "phonetic": "/rɪˈzɪl.jənt/", "example": "Building cognitive resilience."},
            {"word": "cognitive", "meaning": "Bilişsel, zihinsel", "phonetic": "/ˈkɒɡ.nə.tɪv/", "example": "Demanding cognitive work."},
            {"word": "superficial", "meaning": "Yüzeysel", "phonetic": "/ˌsuː.pəˈfɪʃ.əl/", "example": "Superficial interruptions."},
            {"word": "mitigate", "meaning": "Azaltmak, hafifletmek", "phonetic": "/ˈmɪt.ɪ.ɡeɪt/", "example": "Mitigate daily distractions."},
            {"word": "substantiate", "meaning": "Doğrulamak, kanıtlamak", "phonetic": "/səbˈstæn.ʃi.eɪt/", "example": "Substantiate findings with data."}
        ],
        "questions": [
            {
                "question": "What is the primary definition of deep focus according to the text?",
                "options": [
                    "Concentrating without distraction on a demanding task",
                    "Multitasking several light tasks simultaneously",
                    "Ignoring team communications indefinitely",
                    "Working only during late evening hours"
                ],
                "correct_index": 0,
                "correct_answer_index": 0,
                "explanation": "Metnin ilk cümlesinde açıkça tanımlanmıştır."
            },
            {
                "question": "Why is cultivating resilience against distractions important?",
                "options": [
                    "To protect cognitive energy from superficial interruptions",
                    "To reduce internet bandwidth usage",
                    "To eliminate all meetings",
                    "To stop reading technical documentation"
                ],
                "correct_index": 0,
                "correct_answer_index": 0,
                "explanation": "Zihinsel enerjiyi korumak için gereklidir."
            },
            {
                "question": "What kind of tasks require deep focus?",
                "options": [
                    "Cognitively demanding tasks",
                    "Routine administrative check-ins",
                    "Automated email sorting",
                    "Casual social browsing"
                ],
                "correct_index": 0,
                "correct_answer_index": 0,
                "explanation": "Zihinsel efor gerektiren işlerde derin odaklanma şarttır."
            }
        ],
        "due_date": "Bu Cuma, 18:00",
        "completed_percent": 88,
        "created_at": "2026-10-23T11:00:00Z"
    },
    {
        "id": "assign-2",
        "classroom_id": "cls-1",
        "class_code": "CLS-7K9W",
        "title": "FIDIC Sözleşmeleri & Delay Claims",
        "story_content": "Under FIDIC Clause 20.1, the Contractor must give notice of any claim within 28 days of becoming aware of the event.",
        "target_words": [
            {"word": "mitigate", "meaning": "Etkisini azaltmak, hafifletmek", "phonetic": "/ˈmɪt.ɪ.ɡeɪt/", "example": "Mitigate project delays."},
            {"word": "contingency", "meaning": "Yedek akçe, beklenmedik durum payı", "phonetic": "/kənˈtɪn.dʒən.si/", "example": "Allocate budget contingency."},
            {"word": "substantiate", "meaning": "Somut delillerle ispatlamak", "phonetic": "/səbˈstæn.ʃi.eɪt/", "example": "Substantiate claim narrative."},
            {"word": "clause", "meaning": "Sözleşme maddesi", "phonetic": "/klɔːz/", "example": "Clause 20.1 notification."},
            {"word": "dispute", "meaning": "Uyuşmazlık, anlaşmazlık", "phonetic": "/dɪˈspjuːt/", "example": "Dispute Adjudication Board."}
        ],
        "questions": [
            {
                "question": "Within how many days must notice of claim be provided?",
                "options": ["28 days", "14 days", "60 days", "90 days"],
                "correct_index": 0,
                "correct_answer_index": 0,
                "explanation": "Clause 20.1 uyarınca 28 günlük bildirim süresi şarttır."
            }
        ],
        "due_date": "Pazar, 23:59",
        "completed_percent": 100,
        "created_at": "2026-10-24T09:00:00Z"
    },
    {
        "id": "assign-3-isolated",
        "classroom_id": "cls-2",
        "class_code": "CLS-8M4X",
        "title": "FIDIC Dispute Adjudication Board Strategy (Yetkisiz Sınıf Ödevi)",
        "story_content": "Alternative Dispute Resolution (ADR) under multilateral development banks guidelines.",
        "target_words": [
            {"word": "arbitration", "meaning": "Tahkim, hakemlik", "phonetic": "/ˌɑː.bɪˈtreɪ.ʃən/", "example": "International arbitration tribunal."}
        ],
        "questions": [],
        "due_date": "Haftaya Salı, 17:00",
        "completed_percent": 40,
        "created_at": "2026-10-25T14:00:00Z"
    }
]

IN_MEMORY_CLASS_MEMBERS: List[Dict[str, Any]] = []

def generate_classroom_code() -> str:
    """CLS- önekiyle benzersiz 4 karakterli sınıf kodu üretir (örn: CLS-7K9W)."""
    from app.core.pin_codes import generate_pin_code

    def _exists(candidate: str) -> bool:
        return any(str(c.get("code") or "").upper() == candidate for c in IN_MEMORY_CLASSES) or any(
            str(c.get("invite_slug") or "").upper() == candidate for c in IN_MEMORY_CLASSES_V2
        )

    return generate_pin_code("CLS", length=4, exists_fn=_exists)

def generate_share_code() -> str:
    """WRD- önekiyle benzersiz paylaşım kodu üretir (örn: WRD-5T2N)."""
    from app.core.pin_codes import generate_pin_code

    return generate_pin_code("WRD", length=4)

def normalize_class_code(code: str) -> str:
    """Sınıf kodunu CLS-XXXX formatına standartlaştırır."""
    from app.core.pin_codes import normalize_pin_code

    return normalize_pin_code(code, default_prefix="CLS")

def create_classroom(name: str, grade_level: str = "Intermediate", db=None) -> Dict[str, Any]:
    """Yeni bir sınıf açar ve benzersiz CLS-XXXX kodu üretir."""
    cls_id = str(uuid.uuid4())
    code = generate_classroom_code()
    now_iso = datetime.now(timezone.utc).isoformat()

    new_cls = {
        "id": cls_id,
        "name": name.strip(),
        "grade_level": grade_level.strip(),
        "code": code,
        "student_count": 0,
        "created_at": now_iso
    }

    IN_MEMORY_CLASSES.insert(0, new_cls)

    if db:
        try:
            db.table("classrooms").insert(new_cls).execute()
        except Exception as e:
            print(f"[DB Classroom Insert]: {e}")

    return new_cls

_DEMO_CLASS_NAMES = {
    "10-A İngilizce",
    "Genel Pratik Grubu",
    "9-B Dil Sınıfı",
    "C1 Advanced Business & Engineering English",
    "FIDIC & EPC Project Control Lab",
}


_STALE_TEST_CLASS_NAMES_LOWER = {
    "dfd",
    "aaa",
    "dsa",
    "test",
    "asdasd",
    "deneme",
}


def _normalize_session_row(row: Dict[str, Any]) -> Dict[str, Any]:
    """Supabase class_sessions (scheduled_at) ve local_db (session_date_utc) satırlarını normalize eder."""
    norm = dict(row)
    date_val = norm.get("session_date_utc") or norm.get("scheduled_at") or norm.get("created_at")
    if date_val:
        norm["session_date_utc"] = date_val
        norm.setdefault("scheduled_at", date_val)
    return norm


def _query_by_student_or_user(db, table_name: str, user_id: str, columns: str = "*") -> List[Dict[str, Any]]:
    """Supabase (student_id) ve local_db (user_id) sütun farkını güvenle sorgular."""
    clean_uid = str(user_id or "").strip()
    if not db or not clean_uid:
        return []
    rows_by_id: Dict[str, Dict[str, Any]] = {}
    for col in ("student_id", "user_id"):
        try:
            res = db.table(table_name).select(columns).eq(col, clean_uid).execute()
            for r in (res.data or []):
                key = str(r.get("id") or f"{r.get('class_id')}_{r.get('session_id')}_{len(rows_by_id)}")
                rows_by_id[key] = r
        except Exception:
            pass
    return list(rows_by_id.values())


def delete_class_permanently(class_id: str, db=None) -> Dict[str, Any]:
    """
    Sınıfı ve ona bağlı tüm alt tablo kayıtlarını (FK 23503 engelini aşarak) kalıcı olarak siler.
    Silinen satır yoksa not_found=True döner.
    """
    from app.core.database import get_write_db

    clean_id = str(class_id or "").strip()
    if not clean_id:
        return {"deleted": False, "not_found": True}

    write_db = db if db is not None else get_write_db()
    if not write_db:
        raise RuntimeError("Veritabanı istemcisi başlatılamadı.")

    # 1. Yabancı anahtar (23503) hatasını önlemek için bağlı alt tabloları temizle
    dependent_tables = (
        "session_attendees",
        "class_subscriptions",
        "class_members",
        "lesson_archives",
        "class_sessions",
        "class_materials",
        "class_assignments",
        "board_states",
    )
    for tbl in dependent_tables:
        try:
            write_db.table(tbl).delete().eq("class_id", clean_id).execute()
        except Exception as dep_err:
            print(f"[DB delete_class cascade skip {tbl}]: {dep_err}")

    for col_name in ("class_id", "classroom_id"):
        try:
            write_db.table("classroom_assignments").delete().eq(col_name, clean_id).execute()
        except Exception as dep_err:
            print(f"[DB delete_class cascade skip classroom_assignments.{col_name}]: {dep_err}")

    # 2. Ana public.classes kaydını kalıcı sil
    del_res = write_db.table("classes").delete().eq("id", clean_id).execute()
    deleted_rows = getattr(del_res, "data", None) or []

    # Bellek içi eski kopya varsa temizle
    was_in_memory = any(str(c.get("id") or "") == clean_id for c in IN_MEMORY_CLASSES)
    IN_MEMORY_CLASSES[:] = [c for c in IN_MEMORY_CLASSES if str(c.get("id") or "") != clean_id]

    if not deleted_rows and not was_in_memory:
        try:
            check_res = write_db.table("classes").select("id").eq("id", clean_id).limit(1).execute()
            if getattr(check_res, "data", None):
                raise RuntimeError("Sınıf kaydı Supabase yetki/RLS engeli nedeniyle silinemedi.")
        except RuntimeError:
            raise
        except Exception:
            pass

    return {
        "deleted": True,
        "id": clean_id,
        "message": "Sınıf kalıcı olarak silindi.",
    }


def _mark_session_expired_in_db(db, session_id: str, ended_at_iso: str) -> str:
    """
    Süresi geçmiş bir 'scheduled' oturumu veritabanında 'expired' olarak işaretler.
    Olası CHECK kısıtı veya kolon eksikliğinde güvenli düşüş uygular.
    """
    if not db or not session_id:
        return "expired"
    for payload in (
        {"status": "expired", "ended_at": ended_at_iso},
        {"status": "expired"},
        {"status": "completed", "ended_at": ended_at_iso},
        {"status": "completed"},
    ):
        try:
            db.table("class_sessions").update(payload).eq("id", session_id).execute()
            return str(payload["status"])
        except Exception:
            continue
    return "expired"


def _apply_auto_expiry_to_rows(db, session_rows: List[Dict[str, Any]], now_utc: Optional[datetime] = None) -> int:
    """
    status == 'scheduled' ve (scheduled_at + duration_minutes + 2 saat < şu_an_utc) olan
    oturumları DB'de ve bellek içi listede 'expired' durumuna geçirir.
    """
    now = now_utc or datetime.now(timezone.utc)
    now_iso = now.isoformat()
    expired_count = 0

    for row in session_rows:
        st = str(row.get("status") or "scheduled").strip().lower()
        if st != "scheduled":
            continue
        start_dt = _parse_iso_utc(row.get("scheduled_at") or row.get("session_date_utc"))
        if not start_dt:
            continue
        dur_min = max(1, int(row.get("duration_minutes") or 60))
        expire_at = start_dt + timedelta(minutes=dur_min) + timedelta(hours=2)
        if expire_at < now:
            sid = str(row.get("id") or "").strip()
            new_status = _mark_session_expired_in_db(db, sid, now_iso) if sid else "expired"
            row["status"] = new_status
            if not row.get("ended_at"):
                row["ended_at"] = now_iso
            expired_count += 1
            for mem_s in IN_MEMORY_CLASS_SESSIONS:
                if sid and str(mem_s.get("id") or "").strip() == sid:
                    mem_s["status"] = new_status
                    mem_s["ended_at"] = now_iso

    return expired_count


def auto_expire_overdue_sessions(db=None) -> int:
    """
    class_sessions tablosundaki tüm status='scheduled' oturumları tarayıp
    (scheduled_at + duration_minutes + 2 saat < şu_an_utc) olanları 'expired' yapar.
    """
    if not db:
        return 0
    try:
        res = db.table("class_sessions").select("*").eq("status", "scheduled").execute()
        rows = [_normalize_session_row(r) for r in (getattr(res, "data", None) or []) if r]
        return _apply_auto_expiry_to_rows(db, rows)
    except Exception as e:
        print(f"[DB auto_expire_overdue_sessions warning]: {e}")
        return 0


def archive_class_sessions(class_id: str, db=None) -> Dict[str, Any]:
    """
    Eğitmen kart üzerinden 'Arşive Al' dediğinde, ilgili sınıfa ait tüm açık
    'scheduled' oturumları 'expired', 'live' oturumları 'completed' yaparak
    sınıfı anında pasif arşive taşır.
    """
    clean_cid = str(class_id or "").strip()
    if not clean_cid:
        return {"status": "archived", "class_id": clean_cid, "archived_count": 0}

    now_iso = datetime.now(timezone.utc).isoformat()
    archived_count = 0

    if db:
        rows: List[Dict[str, Any]] = []
        try:
            res = db.table("class_sessions").select("*").eq("class_id", clean_cid).execute()
            rows = [_normalize_session_row(r) for r in (getattr(res, "data", None) or []) if r]
        except Exception as e:
            print(f"[DB archive_class_sessions select warning]: {e}")

        for row in rows:
            sid = str(row.get("id") or "").strip()
            st = str(row.get("status") or "scheduled").strip().lower()
            if st == "scheduled":
                if sid:
                    _mark_session_expired_in_db(db, sid, now_iso)
                archived_count += 1
            elif st == "live":
                if sid:
                    try:
                        db.table("class_sessions").update(
                            {"status": "completed", "ended_at": now_iso}
                        ).eq("id", sid).execute()
                    except Exception:
                        try:
                            db.table("class_sessions").update({"status": "completed"}).eq("id", sid).execute()
                        except Exception:
                            pass
                archived_count += 1

        # Satır bazlı listeye düşemeyen olası açık oturumlar için sınıf bazlı toplu yedek güncelleme
        if not rows:
            for target_st, next_st in (("scheduled", "expired"), ("live", "completed")):
                try:
                    db.table("class_sessions").update(
                        {"status": next_st, "ended_at": now_iso}
                    ).eq("class_id", clean_cid).eq("status", target_st).execute()
                except Exception:
                    try:
                        db.table("class_sessions").update(
                            {"status": next_st}
                        ).eq("class_id", clean_cid).eq("status", target_st).execute()
                    except Exception:
                        pass

        # Oturumsuz (esnek takvim) sınıfların da pasif arşive geçebilmesi için classes.status='archived' güncelle
        try:
            db.table("classes").update({"status": "archived"}).eq("id", clean_cid).execute()
        except Exception:
            pass

    for mem_s in IN_MEMORY_CLASS_SESSIONS:
        if str(mem_s.get("class_id") or "").strip().lower() == clean_cid.lower():
            st = str(mem_s.get("status") or "scheduled").strip().lower()
            if st == "scheduled":
                mem_s["status"] = "expired"
                mem_s["ended_at"] = now_iso
                archived_count += 1
            elif st == "live":
                mem_s["status"] = "completed"
                mem_s["ended_at"] = now_iso
                archived_count += 1

    return {
        "status": "archived",
        "class_id": clean_cid,
        "archived_count": archived_count,
        "archived_at": now_iso,
    }


def _pick_user_display_name(row: Dict[str, Any]) -> str:
    """Kullanıcı/profil satırından güvenli bir görünen ad türetir."""
    for field in ("full_name", "display_name", "username"):
        val = str(row.get(field) or "").strip()
        if val:
            return val
    email = str(row.get("email") or "").strip()
    if email and "@" in email:
        prefix = email.split("@", 1)[0].strip()
        if prefix:
            return prefix
    return ""


def _resolve_teacher_names(db, teacher_ids: List[str]) -> Dict[str, str]:
    """Birden fazla teacher_id için users/profiles tablolarından tek seferde eğitmen adlarını çözer."""
    resolved: Dict[str, str] = {}
    unique_ids = list({str(tid).strip() for tid in teacher_ids if str(tid or "").strip()})
    if not db or not unique_ids:
        return resolved

    def _fetch_from_table(table_name: str, target_ids: List[str]) -> None:
        if not target_ids:
            return
        for cols in (
            "id, full_name, display_name, username, email",
            "id, full_name, username, email",
            "id, full_name, username",
        ):
            try:
                res = db.table(table_name).select(cols).in_("id", target_ids).execute()
                for row in (getattr(res, "data", None) or []):
                    uid = str(row.get("id") or "").strip().lower()
                    if not uid or uid in resolved:
                        continue
                    name = _pick_user_display_name(row)
                    if name:
                        resolved[uid] = name
                return
            except Exception:
                continue

    _fetch_from_table("users", unique_ids)
    missing_ids = [tid for tid in unique_ids if tid.lower() not in resolved]
    if missing_ids:
        _fetch_from_table("profiles", missing_ids)
    return resolved


def list_classrooms(db=None, user_id: Optional[str] = None) -> List[Dict[str, Any]]:
    """
    Kullanıcının hem eğitmen (teacher_id == user_id) hem öğrenci (session_attendees / class_subscriptions)
    olarak yer aldığı tüm sınıfları doğrudan kalıcı DB (Supabase public.classes, public.class_sessions,
    public.session_attendees) üzerinden oturum özetleriyle döndürür.
    """
    clean_uid = str(user_id or "").strip()
    if not clean_uid or not db:
        return []

    # 1. Kullanıcının öğrenci olarak katıldığı sınıf ID'lerini kalıcı DB'den topla
    joined_class_ids = set()
    for tbl in ("session_attendees", "class_subscriptions"):
        for row in _query_by_student_or_user(db, tbl, clean_uid, "class_id"):
            if row.get("class_id"):
                if tbl == "class_subscriptions" and str(row.get("status") or "active").lower() in ("cancelled", "canceled"):
                    continue
                joined_class_ids.add(str(row["class_id"]))

    for col in ("user_id", "student_id"):
        try:
            res_m = db.table("class_members").select("class_id").eq(col, clean_uid).execute()
            for row in (res_m.data or []):
                if row.get("class_id"):
                    joined_class_ids.add(str(row["class_id"]))
        except Exception:
            pass

    # 2. Eğitmen olunan ve katılınan sınıfları doğrudan public.classes tablosundan çek (price == 0 ve price > 0 ayrımı yok)
    merged_classes: Dict[str, Dict[str, Any]] = {}
    in_mem_by_id: Dict[str, Dict[str, Any]] = {}
    for mc in IN_MEMORY_CLASSES_V2:
        mcid = str(mc.get("id") or "").strip()
        if mcid:
            in_mem_by_id[mcid] = dict(mc)

    try:
        try:
            t_res = db.table("classes").select("*").eq("teacher_id", clean_uid).order("created_at", desc=True).execute()
        except Exception:
            t_res = db.table("classes").select("*").eq("teacher_id", clean_uid).execute()
        for row in (t_res.data or []):
            rid = str(row.get("id") or "").strip()
            if rid:
                merged_classes[rid] = row
    except Exception as e:
        print(f"[DB list_classrooms teacher query error]: {e}")

    # Alternatif owner_id sütunu varsa onunla da eşleştir
    try:
        o_res = db.table("classes").select("*").eq("owner_id", clean_uid).execute()
        for row in (o_res.data or []):
            rid = str(row.get("id") or "").strip()
            if rid and rid not in merged_classes:
                merged_classes[rid] = row
    except Exception:
        pass

    # class_sessions tablosunda teacher_id == user_id olan oturumlara bağlı eksik class_id'leri de topla
    session_linked_teacher_cids = set()
    try:
        st_res = db.table("class_sessions").select("class_id").eq("teacher_id", clean_uid).execute()
        for s_row in (st_res.data or []):
            scid = str(s_row.get("class_id") or "").strip()
            if scid:
                session_linked_teacher_cids.add(scid)
    except Exception:
        pass

    for mcid, mc in in_mem_by_id.items():
        if str(mc.get("teacher_id") or "").strip().lower() == clean_uid.lower():
            session_linked_teacher_cids.add(mcid)

    missing_cids = (joined_class_ids | session_linked_teacher_cids) - set(merged_classes.keys())
    for mcid in missing_cids:
        fetched_row: Optional[Dict[str, Any]] = None
        try:
            j_res = db.table("classes").select("*").eq("id", mcid).limit(1).execute()
            for row in (j_res.data or []):
                if str(row.get("id") or "").strip():
                    fetched_row = row
                    break
        except Exception:
            pass
        if fetched_row:
            merged_classes[mcid] = fetched_row
        elif mcid in in_mem_by_id:
            merged_classes[mcid] = in_mem_by_id[mcid]

    # DB'de opsiyonel fiyat/billing_model sütunu yoksa bellek kaydından zenginleştir
    for rid, c_row in list(merged_classes.items()):
        mem_c = in_mem_by_id.get(rid)
        if mem_c:
            enriched_row = dict(c_row)
            if not enriched_row.get("monthly_price") and mem_c.get("monthly_price"):
                enriched_row["monthly_price"] = mem_c["monthly_price"]
            if (not enriched_row.get("billing_model") or enriched_row.get("billing_model") == "free") and mem_c.get("billing_model") and mem_c.get("billing_model") != "free":
                enriched_row["billing_model"] = mem_c["billing_model"]
            if not float(enriched_row.get("price") or 0.0) and float(mem_c.get("price") or 0.0) > 0:
                enriched_row["price"] = mem_c["price"]
            merged_classes[rid] = enriched_row

    # 3. Demo/test çöplerini ele ve oturum özetlerini hesapla (class_sessions boşsa bile ana classes kaydını döndür)
    user_classes: List[Dict[str, Any]] = []
    for rid, c in merged_classes.items():
        rname = str(c.get("name") or "").strip()
        r_teacher = str(c.get("teacher_id") or c.get("owner_id") or "").strip()
        is_teacher = (
            r_teacher.lower() == clean_uid.lower()
            or rid in session_linked_teacher_cids
        )
        is_joined = rid in joined_class_ids

        if str(c.get("status") or "").strip().lower() == "deleted" or c.get("is_active") is False:
            continue
        if rname in _DEMO_CLASS_NAMES or rname.lower() in _STALE_TEST_CLASS_NAMES_LOWER:
            continue
        if not (is_teacher or is_joined):
            continue

        sessions_map: Dict[str, Dict[str, Any]] = {}
        try:
            s_res = db.table("class_sessions").select("*").eq("class_id", rid).execute()
            for s_row in (s_res.data or []):
                sid = str(s_row.get("id") or "").strip()
                if sid:
                    sessions_map[sid] = _normalize_session_row(s_row)
        except Exception:
            pass

        sessions_list = list(sessions_map.values())
        now_utc = datetime.now(timezone.utc)
        _apply_auto_expiry_to_rows(db, sessions_list, now_utc=now_utc)

        # Öğrenci sayısını ve kullanıcının gerçek katılım kayıtlarını session_attendees üzerinden çek
        stu_count = int(c.get("student_count") or 0)
        att_rows_for_class: List[Dict[str, Any]] = []
        try:
            att_res = db.table("session_attendees").select("*").eq("class_id", rid).execute()
            att_rows_for_class = [dict(a) for a in (att_res.data or [])]
            att_uids = {
                str(a.get("student_id") or a.get("user_id"))
                for a in att_rows_for_class
                if a.get("student_id") or a.get("user_id")
            }
            if len(att_uids) > stu_count:
                stu_count = len(att_uids)
        except Exception:
            pass

        clean_req_uid = str(user_id or "").strip().lower()
        user_attended_session_ids = set()
        for a_row in att_rows_for_class:
            row_uid = str(a_row.get("student_id") or a_row.get("user_id") or "").strip().lower()
            if not clean_req_uid or row_uid != clean_req_uid:
                continue
            row_sid = str(a_row.get("session_id") or "").strip()
            did_attend_row = bool(
                a_row.get("attended") is True
                or a_row.get("joined_at")
                or str(a_row.get("attendance_status") or "").strip().lower() == "attended"
            )
            if row_sid and did_attend_row:
                user_attended_session_ids.add(row_sid)

        total_sessions = len(sessions_list)
        completed_sessions = sum(
            1 for s in sessions_list if str(s.get("status") or "").lower() == "completed"
        )
        expired_sessions = sum(
            1 for s in sessions_list if str(s.get("status") or "").lower() == "expired"
        )

        # Katılım bazlı ilerleme ayrımı: attended_sessions vs missed_sessions
        attended_sessions = 0
        missed_sessions = 0
        for s in sessions_list:
            s_status = str(s.get("status") or "scheduled").strip().lower()
            sid = str(s.get("id") or "").strip()
            s_dt = _parse_iso_utc(s.get("scheduled_at") or s.get("session_date_utc"))
            s_dur = max(1, int(s.get("duration_minutes") or c.get("duration_minutes") or 60))
            s_is_past = bool(s_dt and (s_dt + timedelta(minutes=s_dur)) < now_utc)
            if is_teacher:
                if s_status == "completed":
                    attended_sessions += 1
                elif s_status == "expired" or (s_status == "scheduled" and s_is_past):
                    missed_sessions += 1
            else:
                if sid and sid in user_attended_session_ids and (s_status == "completed" or s_is_past):
                    attended_sessions += 1
                elif s_status in ("completed", "expired") or (s_status == "scheduled" and s_is_past):
                    missed_sessions += 1

        # Gerçek aktif / gecikmiş (overdue) / canlı oturum ayrımı
        live_session_rows: List[Dict[str, Any]] = []
        upcoming_scheduled_rows: List[Dict[str, Any]] = []
        overdue_session_rows: List[Dict[str, Any]] = []
        for s in sessions_list:
            s_status = str(s.get("status") or "scheduled").strip().lower()
            if s_status == "live":
                live_session_rows.append(s)
            elif s_status == "scheduled":
                s_dt = _parse_iso_utc(s.get("scheduled_at") or s.get("session_date_utc"))
                s_dur = max(1, int(s.get("duration_minutes") or c.get("duration_minutes") or 60))
                if s_dt and (s_dt + timedelta(minutes=s_dur)) <= now_utc:
                    overdue_session_rows.append(s)
                else:
                    upcoming_scheduled_rows.append(s)

        active_session_rows = live_session_rows + upcoming_scheduled_rows
        active_sessions = len(active_session_rows)
        overdue_sessions = len(overdue_session_rows)
        is_live = len(live_session_rows) > 0

        is_archived_class = (
            c.get("is_archived") is True
            or str(c.get("status") or "").strip().lower() == "archived"
        )
        is_fully_completed = bool(
            is_archived_class
            or (total_sessions > 0 and completed_sessions >= total_sessions)
            or (total_sessions > 0 and attended_sessions >= total_sessions and active_sessions == 0 and not is_live)
            or (total_sessions > 0 and active_sessions == 0 and overdue_sessions == 0)
        )

        # Yaklaşan en yakın aktif oturum (live öncelikli, ardından tarihsel en yakın)
        next_session_at: Optional[str] = None
        next_session_status: Optional[str] = None
        is_overdue = False
        if not is_fully_completed and active_session_rows:
            active_session_rows.sort(
                key=lambda s: (
                    0 if str(s.get("status") or "").lower() == "live" else 1,
                    str(s.get("session_date_utc") or s.get("scheduled_at") or "9999-12-31T23:59:59Z"),
                )
            )
            nearest_session = active_session_rows[0]
            next_session_at = nearest_session.get("session_date_utc") or nearest_session.get("scheduled_at")
            next_session_status = str(nearest_session.get("status") or "scheduled").lower()
        elif not is_fully_completed and overdue_session_rows:
            overdue_session_rows.sort(
                key=lambda s: str(s.get("session_date_utc") or s.get("scheduled_at") or "9999-12-31T23:59:59Z")
            )
            nearest_overdue = overdue_session_rows[0]
            next_session_at = nearest_overdue.get("session_date_utc") or nearest_overdue.get("scheduled_at")
            next_session_status = "scheduled"
            is_overdue = True

        archive_status: Optional[str] = None
        if is_fully_completed:
            archive_status = "completed" if (attended_sessions > 0 or completed_sessions > 0) else "expired"
        user_role = "teacher" if is_teacher else "student"

        pricing = _resolve_class_pricing(c)
        invite_slug = str(c.get("invite_slug") or c.get("join_code") or c.get("pin") or c.get("code") or f"VCS-{rid[:4].upper()}").strip().upper()
        resolved_code = invite_slug

        enriched = {
            **c,
            "id": rid,
            "name": rname or "Canlı Sınıf",
            "code": resolved_code,
            "invite_slug": invite_slug,
            "pin": invite_slug,
            "teacher_id": r_teacher or None,
            "student_count": stu_count,
            "grade_level": c.get("grade_level") or "Intermediate",
            "price": pricing["price"],
            "monthly_price": pricing["monthly_price"],
            "currency": pricing["currency"],
            "billing_model": pricing["billing_model"],
            "schedule_type": c.get("schedule_type") or c.get("schedule_mode") or "one_time",
            "duration_minutes": int(c.get("duration_minutes") or (sessions_list[0].get("duration_minutes") if sessions_list else 60) or 60),
            "total_sessions": total_sessions,
            "completed_sessions": completed_sessions,
            "attended_sessions": attended_sessions,
            "missed_sessions": missed_sessions,
            "expired_sessions": expired_sessions,
            "overdue_sessions": overdue_sessions,
            "active_sessions": active_sessions,
            "next_session_at": next_session_at,
            "next_session_status": next_session_status,
            "is_overdue": is_overdue,
            "is_live": is_live,
            "is_archived": is_archived_class,
            "is_fully_completed": is_fully_completed,
            "archive_status": archive_status,
            "user_role": user_role,
        }
        user_classes.append(enriched)

    teacher_ids_for_classes = [
        str(item.get("teacher_id") or "").strip()
        for item in user_classes
        if item.get("teacher_id")
    ]
    teacher_names_map = _resolve_teacher_names(db, teacher_ids_for_classes)
    for item in user_classes:
        tid_key = str(item.get("teacher_id") or "").strip().lower()
        resolved_name = (
            teacher_names_map.get(tid_key)
            or str(item.get("teacher_name") or "").strip()
            or "Eğitmen"
        )
        item["teacher_name"] = resolved_name

    user_classes.sort(key=lambda x: str(x.get("created_at") or ""), reverse=True)
    return user_classes

def create_assignment(data: dict, db=None) -> Dict[str, Any]:
    """Sınıfa yeni bir ödev bağlar."""
    assign_id = str(uuid.uuid4())
    now_iso = datetime.now(timezone.utc).isoformat()
    classroom_id = data.get("classroom_id", "")

    # Sınıf kodunu bul
    matching_cls = next(
        (c for c in IN_MEMORY_CLASSES if c["id"] == classroom_id or c["code"] == classroom_id),
        None
    )
    class_code = matching_cls["code"] if matching_cls else (classroom_id if "CLS" in classroom_id else "CLS-7K9W")

    target_words = data.get("target_words") or data.get("target_vocabulary") or []
    raw_questions = data.get("questions") or data.get("comprehension_questions") or []
    
    formatted_questions = []
    for q in raw_questions:
        c_idx = q.get("correct_index", q.get("correct_answer_index", 0))
        formatted_questions.append({
            "question": q.get("question", ""),
            "options": q.get("options", []),
            "correct_index": c_idx,
            "correct_answer_index": c_idx,
            "explanation": q.get("explanation", "")
        })

    new_assign = {
        "id": assign_id,
        "classroom_id": classroom_id,
        "class_code": class_code,
        "title": data.get("title", "Yeni Sınıf Ödevi"),
        "story_content": data.get("story_content") or data.get("content"),
        "target_words": target_words,
        "questions": formatted_questions,
        "due_date": data.get("due_date", "Bu Cuma, 18:00"),
        "completed_percent": 0,
        "created_at": now_iso
    }

    IN_MEMORY_ASSIGNMENTS.insert(0, new_assign)

    if db:
        try:
            db_payload = {
                **new_assign,
                "target_words": json.dumps(target_words, ensure_ascii=False) if isinstance(target_words, list) else target_words,
                "questions": json.dumps(formatted_questions, ensure_ascii=False) if isinstance(formatted_questions, list) else formatted_questions,
            }
            db.table("classroom_assignments").insert(db_payload).execute()
        except Exception as e:
            print(f"[DB Assignment Insert]: {e}")

    return new_assign

def get_assignments_by_code(code: str, student_id: Optional[str] = None, db=None) -> List[Dict[str, Any]]:
    """Öğrencinin girdiği 6 haneli sınıf koduna ait ödevleri listeler (Öğrenci izolasyonu destekli)."""
    norm_code = normalize_class_code(code)

    if student_id:
        return get_student_assignments(user_id=student_id, class_code=norm_code, db=db)

    if db:
        try:
            res = db.table("classroom_assignments").select("*").eq("class_code", norm_code).execute()
            if res.data:
                parsed_list = []
                for row in res.data:
                    tw = row.get("target_words")
                    if isinstance(tw, str):
                        try:
                            tw = json.loads(tw)
                        except Exception:
                            pass
                    qs = row.get("questions")
                    if isinstance(qs, str):
                        try:
                            qs = json.loads(qs)
                        except Exception:
                            pass
                    parsed_list.append({**row, "target_words": tw or [], "questions": qs or []})
                return parsed_list
        except Exception as e:
            print(f"[DB Assignment Select By Code]: {e}")

    # Fallback to memory
    clean_search = norm_code.replace("-", "").upper()
    return [
        a for a in IN_MEMORY_ASSIGNMENTS
        if a.get("class_code", "").replace("-", "").upper() == clean_search
    ]

def get_student_assignments(user_id: str, class_code: Optional[str] = None, db=None) -> List[Dict[str, Any]]:
    """
    ÖĞRENCİ ÖDEV VERİ İZOLASYONU MOTORU:
    1. Sadece kullanıcının üye olduğu class_id listesini sorgular:
       SELECT class_id FROM class_members WHERE student_id = current_user_id
    2. Ödevleri sadece bu sınıflarla sınırlandırır:
       WHERE class_id IN (kullanıcının_sınıfları) AND (target_student_id IS NULL OR target_student_id = current_user_id)
    Yetkisiz sınıfların ödevleri asla döndürülmez.
    """
    enrolled_classes = set()
    enrolled_codes = set()

    # 1. DB sorgusu: Sadece kullanıcının üye olduğu class_members kayıtları
    if db:
        try:
            res = db.table("class_members").select("*").eq("user_id", user_id).execute()
            if res and res.data:
                for row in res.data:
                    if row.get("class_id"):
                        enrolled_classes.add(str(row["class_id"]))
                    if row.get("class_code"):
                        enrolled_codes.add(str(row["class_code"]).replace("-", "").upper())
        except Exception as e:
            print(f"[DB class_members lookup]: {e}")

    # Bellek içi class_members kontrolü
    for m in IN_MEMORY_CLASS_MEMBERS:
        if m.get("user_id") == user_id or m.get("student_id") == user_id:
            if m.get("class_id"):
                enrolled_classes.add(str(m["class_id"]))
            if m.get("class_code"):
                enrolled_codes.add(str(m["class_code"]).replace("-", "").upper())

    # Eğer class_code belirtilmişse ve öğrenci bu sınıfa kayıtlı değilse bile, geçerli bir kodla PIN katılımı yapıyorsa üyeliği aç
    if class_code:
        norm_code = class_code.replace("-", "").upper()
        matching_cls = next(
            (c for c in IN_MEMORY_CLASSES if c["code"].replace("-", "").upper() == norm_code or c["id"] == norm_code),
            None
        )
        if matching_cls:
            enrolled_classes.add(str(matching_cls["id"]))
            enrolled_codes.add(str(matching_cls["code"]).replace("-", "").upper())
            # Üyeliği kaydet
            join_member = {
                "id": str(uuid.uuid4()),
                "class_id": matching_cls["id"],
                "class_code": matching_cls["code"],
                "user_id": user_id,
                "joined_at": datetime.now(timezone.utc).isoformat()
            }
            IN_MEMORY_CLASS_MEMBERS.append(join_member)
            if db:
                try:
                    db.table("class_members").insert(join_member).execute()
                except Exception:
                    pass

    # Öğrencinin kayıtlı olduğu bir sınıf yoksa veri izolasyonu gereği boş liste dön
    if not enrolled_classes and not enrolled_codes:
        return []

    results = []

    # DB üzerinden çek
    if db:
        try:
            res = db.table("classroom_assignments").select("*").execute()
            if res and res.data:
                for row in res.data:
                    cid = str(row.get("classroom_id") or "")
                    ccode = str(row.get("class_code") or "").replace("-", "").upper()
                    target_std = row.get("target_student_id")

                    if (cid in enrolled_classes or ccode in enrolled_codes) and (not target_std or target_std == user_id):
                        tw = row.get("target_words")
                        if isinstance(tw, str):
                            try: tw = json.loads(tw)
                            except Exception: pass
                        qs = row.get("questions")
                        if isinstance(qs, str):
                            try: qs = json.loads(qs)
                            except Exception: pass
                        results.append({**row, "target_words": tw or [], "questions": qs or []})
        except Exception as e:
            print(f"[DB filtered assignments]: {e}")

    # Bellek içi filtreleme (DB'de olmayan demo/bellek içi ödevleri de dahil et)
    seen_ids = {r.get("id") for r in results}
    for a in IN_MEMORY_ASSIGNMENTS:
        aid = a.get("id")
        if aid in seen_ids:
            continue
        cid = str(a.get("classroom_id") or "")
        ccode = str(a.get("class_code") or "").replace("-", "").upper()
        target_std = a.get("target_student_id")

        if (cid in enrolled_classes or ccode in enrolled_codes) and (not target_std or target_std == user_id):
            results.append(a)

    return results

async def extract_questions_and_vocab_from_text(text: str, level: str = "Intermediate") -> Dict[str, Any]:
    """
    Öğretmenin yapıştırdığı metni Gemini API ile asenkron analiz ederek:
    1. Başlık ve konu
    2. 4-5 hedef kelime (anlam, fonetik ve örnek cümle)
    3. 3 adet 4 şıklı okuma anlama sorusu
    hızlı ve kompakt JSON şemasıyla otomatik çıkartır.
    """
    clean_text = text.strip()
    if not clean_text:
        return {
            "title": "Yeni Okuma Parçası",
            "topic": "Genel",
            "target_vocabulary": [],
            "comprehension_questions": []
        }

    try:
        gemini_res = await async_extract_reading_analysis(clean_text, level=level)
        if isinstance(gemini_res, dict):
            vocab = gemini_res.get("target_vocabulary") or gemini_res.get("target_words") or []
            raw_qs = gemini_res.get("comprehension_questions") or gemini_res.get("questions") or []
            if vocab or raw_qs:
                mapped_qs = []
                for q in raw_qs:
                    c_idx = q.get("correct_index", q.get("correct_answer_index", 0))
                    mapped_qs.append({
                        "question": q.get("question", ""),
                        "options": q.get("options", []),
                        "correct_index": c_idx,
                        "correct_answer_index": c_idx,
                        "explanation": q.get("explanation", "")
                    })
                return {
                    "title": gemini_res.get("title", clean_text[:40].strip().title() or "Yeni Okuma Parçası"),
                    "topic": gemini_res.get("topic", "Genel"),
                    "target_words": vocab,
                    "questions": mapped_qs,
                    "target_vocabulary": vocab,
                    "comprehension_questions": mapped_qs
                }
    except Exception as e:
        print(f"[Classroom Gemini Extract Hatası]: {e}")

    # Fallback (Çevrimdışı veya Kota durumunda akıllı yerel çıkarıcı)
    words = re.findall(r"\b[A-Za-z]{5,}\b", clean_text)
    unique_words = list(dict.fromkeys([w.lower() for w in words]))[:5]
    vocab_items = []
    for w in unique_words:
        cached = COMMON_VOCAB.get(w, {})
        vocab_items.append({
            "word": w,
            "phonetic": cached.get("phonetic", f"/{w}/"),
            "meaning": cached.get("translations", {}).get("tr", "önemli kelime"),
            "example": cached.get("example_en", f"The word '{w}' is used in the text.")
        })

    # Cümlelerden soru türet
    sentences = [s.strip() for s in re.split(r"[.!?]", clean_text) if len(s.strip()) > 15][:3]
    questions = []
    for idx, s in enumerate(sentences):
        opts = [
            s[:70].strip(),
            "The passage does not support this claim",
            "It contradicts the main theme of the context",
            "It occurred only in the distant past"
        ]
        correct_val = opts[0]
        random.shuffle(opts)
        c_idx = opts.index(correct_val)
        questions.append({
            "question": f"According to the text, what is stated about: '{s[:40]}...'?",
            "options": opts,
            "correct_index": c_idx,
            "correct_answer_index": c_idx,
            "explanation": "Metindeki ifadeye doğrudan dayanmaktadır."
        })

    if len(questions) < 3:
        theme_opts = ["Daily life and exploration", "Scientific research and discovery", "Historical event and evolution", "Fictional adventure"]
        correct_theme = theme_opts[0]
        random.shuffle(theme_opts)
        c_idx = theme_opts.index(correct_theme)
        questions.append({
            "question": "What is the primary theme of the reading passage?",
            "options": theme_opts,
            "correct_index": c_idx,
            "correct_answer_index": c_idx,
            "explanation": "Metnin genel bağlamına uygundur."
        })

    final_title = clean_text[:40].strip().title() if clean_text else "Yeni Okuma Parçası"
    return {
        "title": final_title,
        "topic": "Genel Okuma",
        "target_words": vocab_items,
        "questions": questions[:3],
        "target_vocabulary": vocab_items,
        "comprehension_questions": questions[:3]
    }

def extract_questions_and_vocab_from_text_sync(text: str, level: str = "Intermediate") -> Dict[str, Any]:
    """Senkron ortamlardan çağırmak için sarmalayıcı fonksiyon."""
    try:
        loop = asyncio.get_event_loop()
        if loop.is_running():
            import concurrent.futures
            with concurrent.futures.ThreadPoolExecutor() as executor:
                return executor.submit(lambda: asyncio.run(extract_questions_and_vocab_from_text(text, level))).result()
        return loop.run_until_complete(extract_questions_and_vocab_from_text(text, level))
    except Exception:
        return asyncio.run(extract_questions_and_vocab_from_text(text, level))


def create_teacher_story(story_data: dict, db=None) -> dict:
    """Yeni bir öğretmen hikayesini veritabanına ve belleğe kaydeder."""
    story_id = str(uuid.uuid4())
    share_code = generate_share_code()
    now_iso = datetime.now(timezone.utc).isoformat()

    status = story_data.get("status") or ("approved" if story_data.get("visibility") == "class_only" else "pending")

    new_story = {
        "id": story_id,
        "title": story_data["title"],
        "level": story_data.get("level", "Intermediate"),
        "topic": story_data.get("topic", "Genel"),
        "content": story_data["content"],
        "target_vocabulary": story_data.get("target_vocabulary") or [],
        "comprehension_questions": story_data.get("comprehension_questions") or [],
        "status": status,
        "visibility": story_data.get("visibility", "class_only"),
        "share_code": share_code,
        "created_at": now_iso
    }

    # Belleğe ekle
    IN_MEMORY_TEACHER_STORIES.insert(0, new_story)

    # Veritabanına kaydet
    if db:
        try:
            db.table("teacher_stories").insert(new_story).execute()
        except Exception as e:
            print(f"[DB Teacher Story Insert]: {e}")

    return new_story

def list_teacher_stories(status: Optional[str] = None, db=None) -> List[dict]:
    """Öğretmen hikayelerini veritabanından veya bellekten listeler."""
    if db:
        try:
            query = db.table("teacher_stories").select("*").order("created_at", desc=True)
            if status:
                query = query.eq("status", status)
            res = query.execute()
            if res.data:
                return res.data
        except Exception as e:
            print(f"[DB Teacher Story Select]: {e}")

    # Fallback to memory
    if status:
        return [s for s in IN_MEMORY_TEACHER_STORIES if s.get("status") == status]
    return IN_MEMORY_TEACHER_STORIES

def approve_teacher_story(story_id: str, db=None) -> Optional[dict]:
    """Hikayeyi onaylar (status='approved')."""
    # Bellekte güncelle
    target = None
    for s in IN_MEMORY_TEACHER_STORIES:
        if s.get("id") == story_id:
            s["status"] = "approved"
            target = s
            break

    # DB'de güncelle
    if db:
        try:
            res = db.table("teacher_stories").update({"status": "approved"}).eq("id", story_id).execute()
            if res.data:
                return res.data[0]
        except Exception as e:
            print(f"[DB Teacher Story Approve]: {e}")

    return target

# =========================================================================
# 5. CANLI YARIŞMA PODYUM VE ADİL ÖDÜL MOTORU
# =========================================================================

# Anti-cheat: Oturum başına talep edilen ödülleri tutan bellek içi hızlı önbellek
CLAIMED_SESSION_REWARDS: Dict[str, Dict[str, Any]] = {}

REWARD_RULES: Dict[int, Dict[str, Any]] = {
    1: {"xp": 100, "coins": 50, "key": "chest_key_epic", "key_name": "Epik Sandık Anahtarı 🔑"},
    2: {"xp": 70, "coins": 35, "key": "chest_key_rare", "key_name": "Nadir Sandık Anahtarı 🔑"},
    3: {"xp": 50, "coins": 25, "key": "chest_key_common", "key_name": "Standart Sandık Anahtarı 🔑"},
}
DEFAULT_PARTICIPATION_REWARD = {"xp": 20, "coins": 10, "key": None, "key_name": None}

def claim_game_rewards(
    session_id: str,
    rank: int,
    user_id: Optional[str] = None,
    game_mode: str = "live_arena",
    db=None
) -> Dict[str, Any]:
    from app.services.gamification_service import get_or_create_user, calculate_level_info

    actual_user_id = str(user_id or "default_user_001").strip()
    norm_session_id = str(session_id or "").strip().upper()
    claim_key = f"{norm_session_id}:{actual_user_id}"

    # Anti-cheat: Mükerrer talep kontrolü (Memory Cache)
    if claim_key in CLAIMED_SESSION_REWARDS:
        prev = CLAIMED_SESSION_REWARDS[claim_key]
        return {
            "success": True,
            "session_id": norm_session_id,
            "user_id": actual_user_id,
            "rank": rank,
            "awarded_xp": prev["xp"],
            "awarded_gold": prev["coins"],
            "awarded_key": prev.get("key"),
            "key_name": prev.get("key_name"),
            "new_total_xp": prev.get("new_total_xp", 0),
            "new_coins": prev.get("new_coins", 0),
            "message": "Bu yarışmanın ödülleri daha önce güvenle cüzdanınıza aktarılmıştır.",
            "already_claimed": True
        }

    # Anti-cheat: DB Session Rewards & shared_items Persistent Check
    if db:
        try:
            res = db.table("session_rewards").select("*").eq("session_id", norm_session_id).eq("user_id", actual_user_id).execute()
            if res and res.data and len(res.data) > 0:
                row = res.data[0]
                CLAIMED_SESSION_REWARDS[claim_key] = {
                    "xp": row["xp"],
                    "coins": row["coins"],
                    "key": row.get("key_reward"),
                    "key_name": "Sandık Anahtarı" if row.get("key_reward") else None,
                    "new_total_xp": 0,
                    "new_coins": 0,
                }
                return {
                    "success": True,
                    "session_id": norm_session_id,
                    "user_id": actual_user_id,
                    "rank": rank,
                    "awarded_xp": row["xp"],
                    "awarded_gold": row["coins"],
                    "awarded_key": row.get("key_reward"),
                    "key_name": "Sandık Anahtarı" if row.get("key_reward") else None,
                    "new_total_xp": 0,
                    "new_coins": 0,
                    "message": "Bu yarışmanın ödülleri daha önce güvenle cüzdanınıza aktarılmıştır.",
                    "already_claimed": True
                }
        except Exception as e:
            print(f"[DB Session Check]: {e}")

        try:
            shared_res = (
                db.table("shared_items")
                .select("*")
                .eq("pin", claim_key)
                .eq("item_type", "claimed_reward")
                .limit(1)
                .execute()
            )
            if shared_res and shared_res.data and len(shared_res.data) > 0:
                saved = shared_res.data[0].get("payload") or {}
                CLAIMED_SESSION_REWARDS[claim_key] = {
                    "xp": int(saved.get("xp") or 0),
                    "coins": int(saved.get("coins") or 0),
                    "key": saved.get("key"),
                    "key_name": saved.get("key_name"),
                    "new_total_xp": int(saved.get("new_total_xp") or 0),
                    "new_coins": int(saved.get("new_coins") or 0),
                }
                return {
                    "success": True,
                    "session_id": norm_session_id,
                    "user_id": actual_user_id,
                    "rank": rank,
                    "awarded_xp": int(saved.get("xp") or 0),
                    "awarded_gold": int(saved.get("coins") or 0),
                    "awarded_key": saved.get("key"),
                    "key_name": saved.get("key_name"),
                    "new_total_xp": int(saved.get("new_total_xp") or 0),
                    "new_coins": int(saved.get("new_coins") or 0),
                    "message": "Bu yarışmanın ödülleri daha önce güvenle cüzdanınıza aktarılmıştır.",
                    "already_claimed": True
                }
        except Exception:
            pass

    # Dereceye Göre Dağıtım Hesabı
    rule = REWARD_RULES.get(rank, DEFAULT_PARTICIPATION_REWARD)
    xp_to_add = rule["xp"]
    coins_to_add = rule["coins"]
    key_reward = rule["key"]
    key_name = rule["key_name"]

    # Kullanıcı bakiyesini güvenle arttır (increment)
    user = get_or_create_user(db, actual_user_id)
    curr_xp = int(user.get("total_xp") or 0)
    curr_coins = int(user.get("coins") if user.get("coins") is not None else 300)

    new_total_xp = curr_xp + xp_to_add
    new_coins = curr_coins + coins_to_add

    # Inventory Keys
    inv_keys_raw = user.get("inventory_keys")
    inv_keys = {}
    if isinstance(inv_keys_raw, str):
        try:
            inv_keys = json.loads(inv_keys_raw)
        except Exception:
            inv_keys = {}
    elif isinstance(inv_keys_raw, dict):
        inv_keys = dict(inv_keys_raw)

    if key_reward:
        inv_keys[key_reward] = inv_keys.get(key_reward, 0) + 1

    lvl_info = calculate_level_info(new_total_xp)

    update_payload = {
        "total_xp": new_total_xp,
        "coins": new_coins,
        "level": lvl_info["level"],
        "inventory_keys": json.dumps(inv_keys)
    }

    if db:
        try:
            db.table("users").update(update_payload).eq("id", user["id"]).execute()
            db.table("session_rewards").insert({
                "id": str(uuid.uuid4()),
                "session_id": norm_session_id,
                "user_id": actual_user_id,
                "rank": rank,
                "xp": xp_to_add,
                "coins": coins_to_add,
                "key_reward": key_reward,
                "claimed_at": datetime.now(timezone.utc).isoformat()
            }).execute()
        except Exception as e:
            print(f"[DB Reward Update Error]: {e}")

        try:
            db.table("shared_items").insert({
                "pin": claim_key,
                "item_type": "claimed_reward",
                "item_id": actual_user_id,
                "title": f"{norm_session_id} reward",
                "payload": {
                    "session_id": norm_session_id,
                    "user_id": actual_user_id,
                    "rank": rank,
                    "xp": xp_to_add,
                    "coins": coins_to_add,
                    "key": key_reward,
                    "key_name": key_name,
                    "new_total_xp": new_total_xp,
                    "new_coins": new_coins,
                },
                "created_at": datetime.now(timezone.utc).isoformat(),
            }).execute()
        except Exception:
            pass

    # Önbelleğe kaydet (Anti-cheat)
    CLAIMED_SESSION_REWARDS[claim_key] = {
        "xp": xp_to_add,
        "coins": coins_to_add,
        "key": key_reward,
        "key_name": key_name,
        "new_total_xp": new_total_xp,
        "new_coins": new_coins,
        "claimed_at": datetime.now(timezone.utc).isoformat()
    }

    key_msg = f", 1x {key_name}" if key_name else ""
    return {
        "success": True,
        "session_id": session_id,
        "user_id": actual_user_id,
        "rank": rank,
        "awarded_xp": xp_to_add,
        "awarded_gold": coins_to_add,
        "awarded_key": key_reward,
        "key_name": key_name,
        "new_total_xp": new_total_xp,
        "new_coins": new_coins,
        "message": f"Tebrikler! {rank}. sıra ödülleri (+{xp_to_add} XP, +{coins_to_add} 🪙{key_msg}) başarıyla cüzdanınıza aktarıldı!",
        "already_claimed": False
    }


# =========================================================================
# 6. KOLEKTİF İNTERAKTİF HİKAYE DOKUMA MOTORU (FAZ 6)
# =========================================================================

async def weave_collective_story(
    target_words: List[str],
    story_history: List[str],
    selected_choice: Optional[str] = None,
    grade_level: str = "B1-B2"
) -> Dict[str, Any]:
    """
    Verilen hedef kelimeleri, sınıfın geçmiş paragraf akışına ve seçtiği son karara göre
    Gemini 2.5/Flash AI ile interaktif bir macera örgüsüne dönüştürür.
    """
    cleaned_words = [w.strip() for w in target_words if w and w.strip()]
    if not cleaned_words:
        cleaned_words = ["mitochondria", "photosynthesis", "osmosis", "homeostasis"]

    history_text = "\n\n".join(story_history) if story_history else "(Beginning of the story)"
    choice_text = selected_choice or "Begin the adventure with an intriguing discovery"

    prompt = f"""
You are an interactive, creative storytelling AI designed for high-engagement smart-board classroom lessons.
Target CEFR English Level: {grade_level}.

TARGET VOCABULARY TO WEAVE:
{', '.join(cleaned_words)}

STORY HISTORY SO FAR:
{history_text}

LATEST CLASS VOTE / PROMPT:
{choice_text}

STRICT INSTRUCTIONS:
1. Write the NEXT SEGMENT (2 to 4 evocative, grammatically clear sentences).
2. Naturally weave 1 to 3 of the target vocabulary words into this segment in proper academic/narrative context.
3. Every time you use any of the target words, format it strictly with double asterisks, like **word**.
4. Generate 3 engaging, distinct, interactive choices (labeled A, B, C) for the classroom to vote on what should happen next.
5. Return ONLY a valid JSON object with EXACTLY this structure:
{{
  "next_segment": "...",
  "used_words": ["..."],
  "choices": [
    "A) ...",
    "B) ...",
    "C) ..."
  ]
}}
"""

    try:
        data = await async_call_gemini_with_fallback(prompt, temperature=0.7)
        if isinstance(data, dict) and "next_segment" in data and "choices" in data:
            segment = str(data["next_segment"])
            used_words = list(data.get("used_words", []))

            # Saptanan hedef kelimeleri tespit et ve formatla
            for tw in cleaned_words:
                if re.search(rf"\b{re.escape(tw)}\b", segment, re.IGNORECASE):
                    if not any(u.lower() == tw.lower() for u in used_words):
                        used_words.append(tw)
                    if f"**{tw}**" not in segment:
                        segment = re.sub(rf"\b({re.escape(tw)})\b", r"**\1**", segment, flags=re.IGNORECASE)

            choices = data.get("choices", [])
            if len(choices) < 3:
                choices = [
                    "A) Investigate the anomalies with the portable sensor kit.",
                    "B) Signal the rest of the research academy before taking another step.",
                    "C) Formulate a preliminary hypothesis and document the specimen."
                ]

            return {
                "next_segment": segment,
                "used_words": used_words,
                "choices": choices[:3]
            }
    except Exception as e:
        print(f"[Story Weave Gemini Error, using fallback generator]: {e}")

    # Fallback Procedural Story Generator
    turn_idx = len(story_history)
    selected_word_candidates = [
        w for w in cleaned_words if not any(w.lower() in p.lower() for p in story_history)
    ]
    if not selected_word_candidates:
        selected_word_candidates = cleaned_words

    picked_word = selected_word_candidates[0] if selected_word_candidates else "discovery"
    second_word = selected_word_candidates[1] if len(selected_word_candidates) > 1 else None

    cleaned_choice_title = (
        choice_text.lower()
        .replace("a) ", "")
        .replace("b) ", "")
        .replace("c) ", "")
    )

    if turn_idx == 0:
        segment = f"The expedition team arrived at the deep underground research sanctum, their biosensors glowing in the dim chamber. Dr. Elena immediately observed that the anomalous specimens were generating energy akin to a living **{picked_word}**."
        if second_word:
            segment += f" Ambient light filtered through the crystalline ceiling, sparking a spontaneous reaction reminiscent of **{second_word}**."
        choices = [
            "A) Approach the central altar to extract an active energy sample.",
            "B) Scan the perimeter walls for ancient hieroglyphs and warnings.",
            "C) Deploy autonomous surveillance drones down the eastern corridor."
        ]
        used = [picked_word] + ([second_word] if second_word else [])
    elif turn_idx == 1:
        segment = f"Following the class's decision to {cleaned_choice_title}, a hidden hydraulic valve clicked open. The liquid inside the glass tube shifted rapidly, demonstrating intense **{picked_word}** across the semi-permeable boundary."
        choices = [
            "A) Stabilize the thermal core before the pressure threshold is exceeded.",
            "B) Record audio frequencies of the strange rhythmic hum echoing inside.",
            "C) Follow the luminescent conduits leading toward the subterranean lake."
        ]
        used = [picked_word]
    else:
        segment = f"Guided by the latest collective decision, the team cautiously advanced as the environmental monitors stabilized into steady **{picked_word}**. The discoveries in this forgotten laboratory proved that collaborative science could unlock secrets buried for millennia."
        choices = [
            "A) Seal the vault and transmit the findings to the Global Science Council.",
            "B) Vent the containment chamber to prevent critical overload.",
            "C) Initiate the final synthesis protocol to complete the experiment."
        ]
        used = [picked_word]

    return {
        "next_segment": segment,
        "used_words": used,
        "choices": choices
    }


# =========================================================================
# 7. AKILLI TAHTA DERS SONU YAPAY ZEKÂ ANALİZİ & SM-2 ÖDEV MOTORU
# =========================================================================

def _extract_real_context_terms_and_summary(
    class_id: str,
    transcript: str,
    pdf_text_context: Optional[str] = None,
    highlighted_words: Optional[List[str]] = None
) -> Dict[str, Any]:
    """
    Herhangi bir mock veya sabit biyoloji kalıbı içermeyen,
    doğrudan tahtadaki PDF metni ve transkriptten kilit kavramları çıkaran dinamik analizci.
    """
    pdf_text = (pdf_text_context or "").strip()
    clean_transcript = (transcript or "").strip()
    combined_text = f"{pdf_text} {clean_transcript}".strip()

    # 1. Başlık Belirleme (Doğrudan konuya odaklanır, soyut eğitim metodolojisi başlıkları atmaz)
    derived_title = "Ders Konusu & Temel Kavramlar"
    if highlighted_words and len(highlighted_words) > 0 and highlighted_words[0].strip():
        derived_title = f"{highlighted_words[0].strip().title()} ve Temel Kavramlar"
    elif pdf_text:
        first_clean_line = ""
        for line in pdf_text.split("\n"):
            line_str = line.strip()
            # Başlık satırlarını ve konu adını bul
            if line_str.startswith("[Sayfa"):
                line_str = re.sub(r"^\[Sayfa \d+\]:\s*", "", line_str).strip()
            if len(line_str) >= 4 and not line_str.startswith("%") and not line_str.startswith("/"):
                first_clean_line = line_str[:60]
                break
        if first_clean_line:
            # Genel kalıp kelimeleri başlıktan ayıkla
            clean_title = re.sub(r"^(konu|ünite|bölüm|ders|öğrenme|metin)\s*[:\-]\s*", "", first_clean_line, flags=re.I)
            derived_title = clean_title.strip().capitalize()
    elif clean_transcript:
        first_words = " ".join(clean_transcript.split()[:5])
        derived_title = f"{first_words.capitalize()}..."

    # 2. Metindeki Gerçek Kelimeleri ve Frekansları Çıkar
    words = re.findall(r"[a-zA-ZçğıöşüÇĞİÖŞÜ]{3,}", combined_text)
    stop_words = {
        "bir", "bu", "ve", "ile", "için", "olan", "daha", "çok", "kadar", "gibi",
        "veya", "ama", "fakat", "ancak", "çünkü", "nasıl", "neden", "diye", "olarak",
        "tarafından", "üzerine", "sonra", "önce", "kendi", "tüm", "her", "bazı",
        "the", "and", "that", "this", "with", "from", "for", "are", "was", "were", "been",
        "have", "has", "had", "will", "would", "can", "could", "should", "their", "there",
        "ders", "öğretmen", "öğrenci", "tahta", "sayfa", "konu", "olan", "göre", "bunu",
        "eğitim", "metodoloji", "değerlendirme", "çalışma", "kağıdı", "ünite", "kazanım", "etkinlik"
    }

    freq: Dict[str, int] = {}
    for w in words:
        wl = w.lower()
        if wl not in stop_words and len(wl) >= 3:
            cap = w.capitalize()
            freq[cap] = freq.get(cap, 0) + 1

    sorted_candidates = sorted(freq.keys(), key=lambda k: freq[k], reverse=True)

    key_terms: List[Dict[str, str]] = []
    used_words = set()

    # Vurgulanan kelimeleri öncelikli al
    for hw in (highlighted_words or []):
        clean_hw = hw.strip().capitalize()
        if clean_hw and clean_hw.lower() not in used_words:
            used_words.add(clean_hw.lower())
            key_terms.append({
                "word": clean_hw,
                "turkish": f"{clean_hw} (Derste vurgulanan anahtar kavram)",
                "phonetic": "",
                "example": f"Öğretmen ders anlatımında {clean_hw} kavramı üzerinde durdu."
            })
        if len(key_terms) >= 5:
            break

    # Metinden çıkan en sık kavramlarla tamamla
    for cand in sorted_candidates:
        if len(key_terms) >= 5:
            break
        if cand.lower() not in used_words:
            used_words.add(cand.lower())
            key_terms.append({
                "word": cand,
                "turkish": f"{cand} (Ders materyalinde geçen temel kavram)",
                "phonetic": "",
                "example": f"Ders içeriğinde {cand} konusu detaylıca açıklandı."
            })

    # Eğer metin tamamen boşsa ders branşına uygun dinamik genel kavramlar
    fallback_academic = ["Kavram Analizi", "Temel İlke", "Uygulama Metodu", "Problem Çözümü", "Kritik Çıkarım"]
    for fb in fallback_academic:
        if len(key_terms) >= 5:
            break
        if fb.lower() not in used_words:
            key_terms.append({
                "word": fb,
                "turkish": f"{fb} (Ders kazanımlarının ana bileşeni)",
                "phonetic": "",
                "example": f"Bu derste {fb} üzerinde durularak pekiştirme yapıldı."
            })

    first_term = key_terms[0]["word"] if key_terms else "Temel Konu"
    second_term = key_terms[1]["word"] if len(key_terms) > 1 else "Anahtar Kavram"

    summary_points = [
        f"'{derived_title}' konusunda metinde yer alan temel bilgiler, ilkeler ve örnekler incelendi.",
        f"Öğrencilerle interaktif işlenerek '{first_term}' ve '{second_term}' kavramlarının ders bağlamındaki yeri pekiştirildi.",
        f"Dersin kilit noktaları tamamlanarak '{derived_title}' kazanımları somutlaştırıldı."
    ]

    quiz_questions = [
        {
            "question": f"Bugünkü derste işlenen '{first_term}' kavramının temel önemi nedir?",
            "options": [
                f"{key_terms[0]['turkish']} olarak dersin merkezinde yer alması",
                "Yalnızca ikincil bir detay olması",
                "Ders konusuyla herhangi bir ilgisinin bulunmaması",
                "Sadece eski metinlerde geçmesi"
            ],
            "correct_index": 0,
            "explanation": f"'{first_term}' dersin anahtar kavramlarından biridir."
        },
        {
            "question": f"Derste geçen '{second_term}' hangi amaca yönelik pekiştirilmiştir?",
            "options": [
                "Konunun pratik ve mantıksal kavranmasını sağlamak için",
                "Sadece ezber amaçlı",
                "Dersi uzatmak için",
                "Herhangi bir amaca hizmet etmemektedir"
            ],
            "correct_index": 0,
            "explanation": "Kavramların doğru bağlamda kullanımı kalıcı öğrenmeyi hedefler."
        },
        {
            "question": "Bu derste öğrenilen kavramların kalıcılığı için en etkili çalışma yöntemi nedir?",
            "options": [
                "SM-2 aralıklı tekrar sistemiyle terimleri periyodik pekiştirmek",
                "Ders notlarına bir daha hiç bakmamak",
                "Yalnızca sınav sabahı hızlıca göz gezdirmek",
                "Tüm konuları tek seferde ezberlemeye çalışmak"
            ],
            "correct_index": 0,
            "explanation": "SM-2 algoritması unutma eğrisini kırarak bilgiyi uzun süreli belleğe taşır."
        }
    ]

    return {
        "class_id": class_id,
        "title": derived_title,
        "summary_points": summary_points,
        "key_terms": key_terms[:5],
        "quiz_questions": quiz_questions[:3],
        "created_at": datetime.now(timezone.utc).isoformat()
    }


async def generate_board_summary(
    class_id: str,
    transcript: str,
    pdf_text_context: Optional[str] = None,
    highlighted_words: Optional[List[str]] = None,
    db=None
) -> Dict[str, Any]:
    """
    Öğretmenin yerel transkriptini, PDF metin bağlamını ve vurgulanan terimleri
    Gemini 2.5 Flash ile analiz ederek o dersin gerçek branşına (Din Kültürü, Matematik,
    Tarih, İngilizce vb.) tam uyumlu 3-4 maddelik hap özet, 5 kilit kavram ve 3 anlama sorusu üretir.
    """
    highlighted_words = [w.strip() for w in (highlighted_words or []) if w and w.strip()]
    cleaned_transcript = (transcript or "").strip()
    pdf_context = (pdf_text_context or "").strip()

    prompt = f"""
Sen akıllı tahtada işlenen canlı bir dersi analiz eden uzman bir pedagojik yapay zekâ asistanısın.
GÖREV: Sana verilen PDF metninin ve ders transkriptinin DOĞRUDAN KONUSUNU (Örn: Melekler, Varlıklar Âlemi, Fonksiyonlar, Kurtuluş Savaşı, Kimyasal Bağlar, DNA vb.) analiz et.
Asla "eğitim metodolojisi", "çalışma kağıdı değerlendirmesi", "interaktif ders çalışması" gibi genel ve soyut başlıklar atma!
Metinde anlatılan dini, fen, matematik, tarih veya edebiyat konusunun özünü 3 maddede özetle ve o konudan 5 anahtar terim çıkar.

DERS BAĞLAMI:
Sınıf / Ders: {class_id}
Öğretmen Konuşma Transkripti:
{cleaned_transcript if cleaned_transcript else "(Sesli transkript kaydedilmedi - PDF materyal metnine odaklan)"}

Açık PDF / Ders Materyali Metni (Tam İçerik):
{pdf_context if pdf_context else "(PDF metni girilmedi - transkript ve sınıf bilgisine odaklan)"}

Vurgulanan Anahtar Kelimeler:
{", ".join(highlighted_words) if highlighted_words else "(Özel vurgulama yapılmadı)"}

KRİTİK TALİMATLAR:
1. Kesinlikle varsayılan kalıp veya alakasız branş (örn. fen/biyoloji) uydurma! Açık olan metin hangi ders ve konuysa (örn. Din Kültürü ise Melekler, Cebrail, Mikail, Ahiret, Varlıklar Âlemi vb., Matematik ise Fonksiyonlar/Üslü Sayılar vb., Tarih ise Kurtuluş Savaşı vb.) DOĞRUDAN o konunun özünü analiz et.
2. "title": Belgenin veya dersin anlattığı asıl konuyu belirten net başlık (Örn: "Melekler ve Varlıklar Âlemi", "Fonksiyon Grafikleri", "Kurtuluş Savaşı Cepheleri").
3. "summary_points": Metinde anlatılan konunun özünü ve temel bilgilerini doğrudan aktaran 3 maddelik konu özeti (Türkçe).
4. "key_terms": O konudan çıkarılan en kritik 5 anahtar terim veya kavram.
   Her terim için:
   - "word": Terimin adı (İngilizce dersi ise İngilizce kelime, Türkçe/Tarih/Din/Matematik ise Türkçe terim)
   - "turkish": Terimin bu ders konusundaki net tanımı ve anlamı
   - "phonetic": Varsa okunuşu veya alanı (örn. Din Kültürü, Matematik)
   - "example": Bu kavramın kullanıldığı doğal bir örnek cümle
5. "quiz_questions": Bu dersin konusunu ölçen TAM 3 ADET çoktan seçmeli soru.
   Her soru için:
   - "question": Net soru kökü
   - "options": 4 mantıklı seçenek [A, B, C, D]
   - "correct_index": Doğru seçeneğin indeksi (0-3)
   - "explanation": Doğru cevabın pedagojik açıklaması

JSON FORMATI (YALNIZCA GEÇERLİ JSON):
{{
  "title": "...",
  "summary_points": ["...", "...", "..."],
  "key_terms": [
    {{"word": "...", "turkish": "...", "phonetic": "...", "example": "..."}},
    {{"word": "...", "turkish": "...", "phonetic": "...", "example": "..."}},
    {{"word": "...", "turkish": "...", "phonetic": "...", "example": "..."}},
    {{"word": "...", "turkish": "...", "phonetic": "...", "example": "..."}},
    {{"word": "...", "turkish": "...", "phonetic": "...", "example": "..."}}
  ],
  "quiz_questions": [
    {{"question": "...", "options": ["...", "...", "...", "..."], "correct_index": 0, "explanation": "..."}},
    {{"question": "...", "options": ["...", "...", "...", "..."], "correct_index": 1, "explanation": "..."}},
    {{"question": "...", "options": ["...", "...", "...", "..."], "correct_index": 2, "explanation": "..."}}
  ]
}}
"""

    try:
        data = await asyncio.wait_for(async_call_gemini_with_fallback(prompt, temperature=0.3), timeout=8.0)
        if isinstance(data, dict) and "summary_points" in data and "key_terms" in data:
            title = str(data.get("title") or "Akıllı Tahta İnteraktif Ders Özeti")
            summary_points = list(data.get("summary_points", []))
            if len(summary_points) < 3:
                summary_points.append("Ders boyunca kilit kavramlar ve pratik örnekler pekiştirildi.")

            raw_terms = list(data.get("key_terms", []))
            key_terms = []
            for t in raw_terms[:5]:
                key_terms.append({
                    "word": str(t.get("word", "")),
                    "turkish": str(t.get("turkish", "")),
                    "phonetic": str(t.get("phonetic", "")),
                    "example": str(t.get("example", ""))
                })

            raw_questions = list(data.get("quiz_questions", []))
            quiz_questions = []
            for q in raw_questions[:3]:
                opts = list(q.get("options", []))
                if len(opts) < 4:
                    opts = ["Seçenek A", "Seçenek B", "Seçenek C", "Seçenek D"]
                c_idx = int(q.get("correct_index", 0))
                if c_idx < 0 or c_idx >= len(opts):
                    c_idx = 0
                quiz_questions.append({
                    "question": str(q.get("question", "")),
                    "options": opts[:4],
                    "correct_index": c_idx,
                    "explanation": str(q.get("explanation", ""))
                })

            # Eğer 5 kelime veya 3 soru eksikse dinamik içerikten tamamla
            if len(key_terms) < 5 or len(quiz_questions) < 3:
                dyn = _extract_real_context_terms_and_summary(class_id, cleaned_transcript, pdf_context, highlighted_words)
                for dt in dyn["key_terms"]:
                    if len(key_terms) >= 5:
                        break
                    if not any(k["word"].lower() == dt["word"].lower() for k in key_terms):
                        key_terms.append(dt)
                for dq in dyn["quiz_questions"]:
                    if len(quiz_questions) >= 3:
                        break
                    quiz_questions.append(dq)

            return {
                "class_id": class_id,
                "title": title,
                "summary_points": summary_points[:4],
                "key_terms": key_terms[:5],
                "quiz_questions": quiz_questions[:3],
                "created_at": datetime.now(timezone.utc).isoformat()
            }
    except Exception as e:
        print(f"[Board Summary AI Gemini Error, using dynamic real-context fallback]: {e}")

    # Yapay zekâ yanıt vermezse dinamik gerçek metin çıkarıcısını kullan
    return _extract_real_context_terms_and_summary(
        class_id=class_id,
        transcript=cleaned_transcript,
        pdf_text_context=pdf_context,
        highlighted_words=highlighted_words
    )


def assign_board_lesson_to_class(
    class_id: str,
    title: str,
    summary_points: List[str],
    key_terms: List[Dict[str, Any]],
    quiz_questions: List[Dict[str, Any]],
    db=None
) -> Dict[str, Any]:
    """
    Ders özetini, 5 kritik kelimeyi ve 3 soruyu sınıfa ödev olarak fırlatır;
    kelimeleri öğrencilerin SM-2 tekrar kuyruğuna (needs_review=True, interval=1) ekler.
    """
    from app.services.study_service import process_card_review_result

    # 1. Ödev kaydı oluştur
    assign_payload = {
        "classroom_id": class_id,
        "title": f"⚡ Tahta Dersi Ödevi: {title}",
        "story_content": "\n".join(summary_points),
        "target_words": [
            {
                "word": t.get("word", ""),
                "meaning": t.get("turkish", ""),
                "phonetic": t.get("phonetic", ""),
                "example": t.get("example", "")
            }
            for t in key_terms
        ],
        "questions": [
            {
                "question": q.get("question", ""),
                "options": q.get("options", []),
                "correct_index": q.get("correct_index", 0),
                "explanation": q.get("explanation", "")
            }
            for q in quiz_questions
        ],
        "due_date": "Bu Hafta Sonu, 23:59"
    }

    assignment = create_assignment(assign_payload, db=db)

    # 2. SM-2 Tekrar Kuyruğuna Ekle (Zayıf Nokta / Öncelikli Tekrar)
    sm2_enqueued_words = []
    for t in key_terms:
        word = t.get("word")
        if word:
            try:
                # needs_review=True ve tekrar başlatmak için rating=2 ile sisteme kaydet
                process_card_review_result(card_id=word, is_correct=False, rating=2)
                sm2_enqueued_words.append(word)
            except Exception as e:
                print(f"[SM-2 enqueue warning for {word}]: {e}")

    return {
        "success": True,
        "assignment": assignment,
        "enqueued_terms_count": len(sm2_enqueued_words),
        "enqueued_terms": sm2_enqueued_words,
        "message": f"Ders özeti sınıfa ödev olarak fırlatıldı ve {len(sm2_enqueued_words)} kelime SM-2 kuyruğuna alındı! 🚀"
    }


# =========================================================================
# FAZ 2: TEKİL KULLANICI SINIF, BİLET, UTC TAKVİM, IBAN & MANUEL GÖNDERİM
# =========================================================================

IN_MEMORY_CLASSES_V2: List[Dict[str, Any]] = []
IN_MEMORY_CLASS_SESSIONS: List[Dict[str, Any]] = []
IN_MEMORY_SESSION_ATTENDEES: List[Dict[str, Any]] = []
IN_MEMORY_CLASS_SUBSCRIPTIONS: List[Dict[str, Any]] = []
IN_MEMORY_MATERIAL_DELIVERIES: List[Dict[str, Any]] = []


def generate_invite_slug(db=None) -> str:
    """CLS- önekiyle benzersiz kısa sınıf davet / PIN kodu üretir (Örn: CLS-7K9W)."""
    from app.core.pin_codes import generate_pin_code

    def _exists(slug: str) -> bool:
        if any(str(c.get("invite_slug") or "").upper() == slug for c in IN_MEMORY_CLASSES_V2):
            return True
        if db is not None:
            res = db.table("classes").select("id").eq("invite_slug", slug).limit(1).execute()
            if res.data and len(res.data) > 0:
                return True
        return False

    return generate_pin_code("CLS", length=4, exists_fn=_exists)


def _resolve_class_invite_slug(class_id: str, db=None) -> Optional[str]:
    """Bir sınıfın tek canonical invite_slug (PIN) kodunu döner."""
    cid = str(class_id or "").strip()
    if not cid:
        return None

    mem_cls = next((c for c in IN_MEMORY_CLASSES_V2 if str(c.get("id") or "") == cid), None)
    if mem_cls:
        slug = str(mem_cls.get("invite_slug") or mem_cls.get("pin") or mem_cls.get("code") or "").strip().upper()
        if slug:
            return slug

    if db:
        for tbl in ("classes", "classrooms"):
            try:
                c_res = db.table(tbl).select("*").eq("id", cid).limit(1).execute()
                if c_res.data and len(c_res.data) > 0:
                    row = c_res.data[0]
                    slug = str(row.get("invite_slug") or row.get("pin") or row.get("code") or "").strip().upper()
                    if slug:
                        return slug
            except Exception:
                pass

    mem_legacy = next((c for c in IN_MEMORY_CLASSES if str(c.get("id") or "") == cid), None)
    if mem_legacy:
        slug = str(mem_legacy.get("invite_slug") or mem_legacy.get("code") or "").strip().upper()
        if slug:
            return slug
    return None


def get_class_by_id(class_id: str, db=None) -> Optional[Dict[str, Any]]:
    """Tek bir sınıfı id ile doğrudan kalıcı DB üzerinden getirir; invite_slug / pin / code alanlarını eşitler."""
    cid = str(class_id or "").strip()
    if not cid:
        return None

    class_record: Optional[Dict[str, Any]] = None
    if db:
        try:
            res = db.table("classes").select("*").eq("id", cid).limit(1).execute()
            if res.data and len(res.data) > 0:
                class_record = dict(res.data[0])
        except Exception as e:
            print(f"[DB get_class_by_id error]: {e}")

    if not class_record:
        class_record = next(
            (dict(c) for c in IN_MEMORY_CLASSES_V2 if str(c.get("id") or "") == cid),
            None,
        )
    if not class_record:
        class_record = next(
            (dict(c) for c in IN_MEMORY_CLASSES if str(c.get("id") or "") == cid),
            None,
        )

    if not class_record:
        return None

    pricing = _resolve_class_pricing(class_record)
    canonical_slug = str(
        class_record.get("invite_slug")
        or class_record.get("join_code")
        or class_record.get("pin")
        or class_record.get("code")
        or ""
    ).strip().upper()

    return {
        **class_record,
        **pricing,
        "id": str(class_record.get("id") or cid),
        "invite_slug": canonical_slug,
        "pin": canonical_slug,
        "code": canonical_slug,
    }


_MODERATION_BLOCKLIST = re.compile(
    r"\b(orospu|piç|siktir|amına|göt|yarrak|fuck|shit|bitch|porn|xxx|sex\s*cam|escort|kumar|bahis|betting|crypto\s*giveaway|bedava\s*para|kolay\s*para|dolandır)\b",
    re.IGNORECASE,
)


async def moderate_public_class_content(
    title: str,
    description: Optional[str] = None,
    target_audience: Optional[str] = None,
) -> bool:
    """
    Açık vitrin (public) dersleri için 2 saniyelik Gemini + yerel kural tabanlı içerik moderasyonu.
    Uygunsuz içerik (küfür, argo, dolandırıcılık, cinsel içerik, spam) varsa False döner.
    """
    combined = " | ".join(
        p.strip() for p in [title or "", description or "", target_audience or ""] if p and p.strip()
    )
    if not combined:
        return True

    if _MODERATION_BLOCKLIST.search(combined):
        return False

    prompt = (
        "You are a strict community safety moderator for an educational platform.\n"
        "Inspect the following public class listing (title, description, target audience) for:\n"
        "- profanity, slurs, or hate speech\n"
        "- scams, fraud, financial schemes, or gambling\n"
        "- sexual or adult/inappropriate content\n"
        "- obvious spam or gibberish\n\n"
        f"Content:\n{combined[:1200]}\n\n"
        'Return ONLY valid JSON: {"safe": true} or {"safe": false}.'
    )
    try:
        res = await asyncio.wait_for(
            async_call_gemini_with_fallback(prompt, temperature=0.0),
            timeout=2.0,
        )
        if isinstance(res, dict) and res.get("safe") is False:
            return False
    except Exception:
        # 2 saniye zaman aşımı veya ağ hatasında yerel filtreyi koruyarak akışı kilitleme
        pass
    return True


def _format_supabase_error(err: Exception) -> str:
    """Supabase/PostgREST istisnalarından code, message, details ve hint alanlarını eksiksiz biçimde okur."""
    parts: List[str] = []
    for attr in ("code", "message", "details", "hint"):
        val = getattr(err, attr, None)
        if val:
            parts.append(f"{attr}={val}")
    if hasattr(err, "json") and callable(getattr(err, "json", None)):
        try:
            j = err.json()
            if isinstance(j, dict):
                for attr in ("code", "message", "details", "hint"):
                    val = j.get(attr)
                    if val and f"{attr}=" not in " | ".join(parts):
                        parts.append(f"{attr}={val}")
        except Exception:
            pass
    if parts:
        return f"{' | '.join(parts)} | raw={err}"
    return str(err)


def create_faz2_class(
    teacher_id: str,
    name: str,
    price: float = 0.0,
    monthly_price: float = 0.0,
    currency: str = "TRY",
    billing_type: str = "one_time",
    billing_model: str = "free",
    schedule_mode: str = "fixed",
    schedule_type: str = "one_time",
    scheduled_dates_utc: Optional[List[str]] = None,
    duration_minutes: int = 60,
    monthly_credits: int = 0,
    visibility: str = "invite_only",
    category: str = "english",
    teaching_lang: str = "TR",
    description: Optional[str] = None,
    target_audience: Optional[str] = None,
    session_title: Optional[str] = None,
    db=None
) -> Dict[str, Any]:
    """
    Yeni tekil sınıf açar.
    Eğer price > 0 veya monthly_price > 0 ise payout_profiles tablosunda IBAN/hakediş profili doğrulaması yapar.
    Oturumları class_sessions tablosuna status='scheduled' olarak toplu ekler.
    """
    from app.api.v1.endpoints.payments import has_payout_profile
    from app.core.database import get_write_db

    teacher_id_clean = str(teacher_id or "").strip()
    if not teacher_id_clean or teacher_id_clean.lower() in ("none", "null", "undefined"):
        raise ValueError("TEACHER_ID_REQUIRED: Sınıf oluşturmak için geçerli bir teacher_id zorunludur.")

    if db is None:
        db = get_write_db()

    resolved_price = max(0.0, float(price or 0.0))
    resolved_monthly_price = max(0.0, float(monthly_price or 0.0))

    # Geriye dönük uyumluluk: eski frontend billing_type='monthly' + price > 0 gönderirse
    raw_billing_model = (billing_model or "free").strip().lower()
    if raw_billing_model == "free" and (resolved_price > 0 or resolved_monthly_price > 0):
        if resolved_price > 0 and resolved_monthly_price > 0:
            raw_billing_model = "both"
        elif resolved_monthly_price > 0 or billing_type == "monthly":
            raw_billing_model = "monthly"
            if resolved_monthly_price <= 0 and resolved_price > 0:
                resolved_monthly_price = resolved_price
        else:
            raw_billing_model = "per_session"

    if raw_billing_model == "monthly" and resolved_monthly_price <= 0 and resolved_price > 0:
        resolved_monthly_price = resolved_price

    # Ücretli ders ise IBAN / hakediş profili kontrolü
    if resolved_price > 0 or resolved_monthly_price > 0:
        if not has_payout_profile(teacher_id_clean, db=db):
            return {
                "error": "IBAN_REQUIRED",
                "message": "Ücretli ders açabilmek için önce IBAN ve hakediş bilgilerinizi tanımlamalısınız."
            }

    resolved_schedule_type = (schedule_type or "one_time").strip().lower()
    if resolved_schedule_type not in ("one_time", "recurring"):
        resolved_schedule_type = "recurring" if len(scheduled_dates_utc or []) > 1 else "one_time"

    class_id = str(uuid.uuid4())
    invite_slug = generate_invite_slug(db=db)
    now_iso = datetime.now(timezone.utc).isoformat()

    class_record = {
        "id": class_id,
        "teacher_id": teacher_id_clean,
        "name": name.strip(),
        "price": resolved_price,
        "monthly_price": resolved_monthly_price,
        "currency": currency.upper(),
        "billing_type": billing_type or ("monthly" if raw_billing_model == "monthly" else "one_time"),
        "billing_model": raw_billing_model,
        "schedule_mode": schedule_mode,
        "schedule_type": resolved_schedule_type,
        "monthly_credits": int(monthly_credits),
        "invite_slug": invite_slug,
        "join_code": invite_slug,
        "visibility": visibility or "invite_only",
        "category": category or "english",
        "teaching_lang": teaching_lang or "TR",
        "description": (description or "").strip(),
        "target_audience": (target_audience or "").strip(),
        "status": "active",
        "is_active": True,
        "report_count": 0,
        "is_hidden": False,
        "created_at": now_iso,
    }

    persisted_row: Optional[Dict[str, Any]] = None
    if db:
        candidate_payload = dict(class_record)
        last_insert_err: Optional[Exception] = None
        for _ in range(12):
            try:
                ins_res = db.table("classes").insert(candidate_payload).execute()
                persisted_row = ins_res.data[0] if getattr(ins_res, "data", None) else candidate_payload
                last_insert_err = None
                break
            except Exception as e:
                last_insert_err = e
                err_str = _format_supabase_error(e)
                col_match = re.search(r"Could not find the '([^']+)' column", err_str) or re.search(
                    r'column "([^"]+)" of relation "classes" does not exist', err_str
                )
                if col_match:
                    bad_col = col_match.group(1)
                    if bad_col in candidate_payload and bad_col not in ("id", "teacher_id", "name"):
                        print(f"[DB classes Insert] Dropping unknown column '{bad_col}' and retrying")
                        candidate_payload.pop(bad_col, None)
                        # monthly_price sütunu DB'de yoksa aylık fiyatı price sütununda koru
                        if bad_col == "monthly_price" and resolved_monthly_price > 0 and float(candidate_payload.get("price") or 0) <= 0:
                            candidate_payload["price"] = resolved_monthly_price
                        continue
                break

        if persisted_row is None:
            print(f"[DB classes Insert Fallback]: {_format_supabase_error(last_insert_err) if last_insert_err else 'unknown'}")
            fallback_price = resolved_price if resolved_price > 0 else resolved_monthly_price
            minimal_record = {
                "id": class_id,
                "teacher_id": teacher_id_clean,
                "name": name.strip(),
                "price": fallback_price,
                "currency": currency.upper(),
                "billing_type": class_record["billing_type"],
                "schedule_mode": schedule_mode,
                "monthly_credits": int(monthly_credits),
                "invite_slug": invite_slug,
                "created_at": now_iso,
            }
            try:
                ins_res2 = db.table("classes").insert(minimal_record).execute()
                persisted_row = ins_res2.data[0] if getattr(ins_res2, "data", None) else minimal_record
            except Exception as e2:
                err_detail = _format_supabase_error(e2)
                print(f"[DB classes Core Insert Error]: {err_detail}")
                raise RuntimeError(f"DB_CLASS_INSERT_FAILED: {err_detail}")

    persisted_id = str((persisted_row or {}).get("id") or class_id)
    persisted_teacher_id = str((persisted_row or {}).get("teacher_id") or teacher_id_clean)
    persisted_slug = str((persisted_row or {}).get("invite_slug") or invite_slug).strip().upper()

    # Sıcak bellek yedeğine ekle (opsiyonel sütunların geriye uyumlu korunması için)
    IN_MEMORY_CLASSES_V2[:] = [c for c in IN_MEMORY_CLASSES_V2 if str(c.get("id") or "") != persisted_id]
    IN_MEMORY_CLASSES_V2.insert(0, {**class_record, "id": persisted_id, "teacher_id": persisted_teacher_id, "invite_slug": persisted_slug})

    # İlk aktif oturumu daima public.class_sessions (status='scheduled') tablosuna gerçek sütunlarla kalıcı yaz
    created_sessions: List[Dict[str, Any]] = []
    db_sessions_payload: List[Dict[str, Any]] = []
    dates = scheduled_dates_utc if scheduled_dates_utc else [now_iso]
    base_session_title = (
        str(session_title or (persisted_row or {}).get("title") or (persisted_row or {}).get("name") or class_record["name"] or "").strip()
        or "1. Ders Oturumu"
    )
    session_desc = str(class_record.get("description") or "").strip()
    resolved_duration = int(duration_minutes or 60)

    for idx, date_str in enumerate(dates, start=1):
        session_id = str(uuid.uuid4())
        session_title = base_session_title if len(dates) == 1 else f"{base_session_title} - {idx}. Ders Oturumu"
        db_session_row = {
            "id": session_id,
            "class_id": persisted_id,
            "title": session_title,
            "description": session_desc,
            "scheduled_at": date_str,
            "duration_minutes": resolved_duration,
            "status": "scheduled",
            "created_at": now_iso,
        }
        db_sessions_payload.append(db_session_row)
        created_sessions.append({
            **db_session_row,
            "session_date_utc": date_str,
            "started_at": None,
            "ended_at": None,
        })

    if db and db_sessions_payload:
        try:
            db.table("class_sessions").insert(db_sessions_payload).execute()
        except Exception as e:
            print(f"[DB class_sessions Bulk Insert Fallback]: {_format_supabase_error(e)}")
            for s_row in db_sessions_payload:
                try:
                    db.table("class_sessions").insert(s_row).execute()
                except Exception:
                    try:
                        minimal_session_row = {
                            "class_id": s_row["class_id"],
                            "title": s_row["title"] or "1. Ders Oturumu",
                            "scheduled_at": s_row["scheduled_at"],
                            "duration_minutes": s_row["duration_minutes"],
                            "status": "scheduled",
                        }
                        db.table("class_sessions").insert(minimal_session_row).execute()
                    except Exception as e2:
                        sess_err_detail = _format_supabase_error(e2)
                        print(f"[DB class_sessions Insert Error]: {sess_err_detail}")
                        raise RuntimeError(f"DB_CLASS_INSERT_FAILED: class_sessions insert failed: {sess_err_detail}")

    return {
        "id": persisted_id,
        "teacher_id": persisted_teacher_id,
        "name": (persisted_row or {}).get("name") or class_record["name"],
        "price": class_record["price"],
        "monthly_price": class_record["monthly_price"],
        "currency": class_record["currency"],
        "billing_type": class_record["billing_type"],
        "billing_model": class_record["billing_model"],
        "schedule_mode": class_record["schedule_mode"],
        "schedule_type": class_record["schedule_type"],
        "duration_minutes": int(duration_minutes),
        "monthly_credits": class_record["monthly_credits"],
        "visibility": class_record["visibility"],
        "category": class_record["category"],
        "teaching_lang": class_record["teaching_lang"],
        "description": class_record["description"],
        "target_audience": class_record["target_audience"],
        "report_count": class_record["report_count"],
        "is_hidden": class_record["is_hidden"],
        "invite_slug": persisted_slug,
        "pin": persisted_slug,
        "code": persisted_slug,
        "sessions": created_sessions,
        "created_at": (persisted_row or {}).get("created_at") or now_iso
    }


def _parse_iso_utc(date_str: Optional[str]) -> Optional[datetime]:
    if not date_str:
        return None
    try:
        cleaned = str(date_str).strip().replace("Z", "+00:00")
        dt = datetime.fromisoformat(cleaned)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return None


def get_public_showcase_classes(
    category: Optional[str] = None,
    teaching_lang: Optional[str] = None,
    search: Optional[str] = None,
    free_only: bool = False,
    db=None,
) -> List[Dict[str, Any]]:
    """
    Açık Dersler Vitrini (Public Showcase):
    visibility == 'public', is_hidden == False olan ve yaklaşan/aktif dersleri
    tarih sırasıyla döndürür; attendee_count ve teacher_name ekler.
    """
    now_utc = datetime.now(timezone.utc)
    merged: Dict[str, Dict[str, Any]] = {}

    for c in IN_MEMORY_CLASSES_V2:
        if c.get("id"):
            merged[str(c["id"])] = dict(c)

    all_sessions: List[Dict[str, Any]] = list(IN_MEMORY_CLASS_SESSIONS)
    attendee_counts: Dict[str, int] = {}
    teacher_names: Dict[str, str] = {}

    if db:
        try:
            db_classes = db.table("classes").select("*").execute().data or []
            for row in db_classes:
                cid = str(row.get("id") or "")
                if not cid:
                    continue
                mem = merged.get(cid, {})
                merged[cid] = {**mem, **row}
        except Exception as e:
            print(f"[Public Showcase Classes Query Error]: {e}")

        try:
            db_sessions = db.table("class_sessions").select("*").execute().data or []
            seen_sids = {str(s.get("id")) for s in all_sessions if s.get("id")}
            for s in db_sessions:
                if str(s.get("id")) not in seen_sids:
                    all_sessions.append(s)
        except Exception:
            pass

        try:
            db_att = db.table("session_attendees").select("class_id").execute().data or []
            for a in db_att:
                cid = str(a.get("class_id") or "")
                if cid:
                    attendee_counts[cid] = attendee_counts.get(cid, 0) + 1
        except Exception:
            pass

        try:
            teacher_ids = list({str(c.get("teacher_id") or "") for c in merged.values() if c.get("teacher_id")})
            if teacher_ids:
                users_res = db.table("users").select("id, full_name, username").execute().data or []
                for u in users_res:
                    uid = str(u.get("id") or "")
                    if uid:
                        teacher_names[uid] = (u.get("full_name") or u.get("username") or "Eğitmen").strip()
        except Exception:
            pass

    results: List[Dict[str, Any]] = []
    search_q = (search or "").strip().lower()
    cat_filter = (category or "").strip().lower()
    lang_filter = (teaching_lang or "").strip().upper()

    for cid, cls in merged.items():
        if str(cls.get("visibility") or "invite_only").lower() != "public":
            continue
        if bool(cls.get("is_hidden")) or int(cls.get("report_count") or 0) >= 3:
            continue

        if cat_filter and cat_filter != "all" and str(cls.get("category") or "english").lower() != cat_filter:
            continue
        if lang_filter and lang_filter != "ALL" and str(cls.get("teaching_lang") or "TR").upper() != lang_filter:
            continue
        if free_only and float(cls.get("price") or 0.0) > 0:
            continue

        title_text = str(cls.get("name") or "")
        desc_text = str(cls.get("description") or "")
        if search_q and search_q not in title_text.lower() and search_q not in desc_text.lower():
            continue

        class_sessions = [s for s in all_sessions if str(s.get("class_id") or "") == cid]
        upcoming_sessions = []
        for s in class_sessions:
            if str(s.get("status") or "scheduled") == "completed":
                continue
            dt = _parse_iso_utc(s.get("session_date_utc"))
            if dt is None or dt >= now_utc:
                upcoming_sessions.append((dt or now_utc, s))

        # Eğer sınıfa bağlı oturumlar varsa ve hepsi geçmişte kalmışsa vitrinde gösterme
        if class_sessions and not upcoming_sessions:
            continue

        upcoming_sessions.sort(key=lambda item: item[0])
        next_session_dt = upcoming_sessions[0][0] if upcoming_sessions else (_parse_iso_utc(cls.get("created_at")) or now_utc)
        next_session_utc = upcoming_sessions[0][1].get("session_date_utc") if upcoming_sessions else cls.get("created_at")

        tid = str(cls.get("teacher_id") or "")
        results.append({
            **cls,
            "attendee_count": max(attendee_counts.get(cid, 0), int(cls.get("student_count") or 0)),
            "teacher_name": teacher_names.get(tid) or "VocaShip Eğitmeni",
            "next_session_utc": next_session_utc,
            "sessions": [s for _, s in upcoming_sessions],
            "_sort_dt": next_session_dt,
        })

    results.sort(key=lambda item: item["_sort_dt"])
    for item in results:
        item.pop("_sort_dt", None)
    return results


def report_public_class(class_id: str, db=None) -> Optional[Dict[str, Any]]:
    """
    Vitrin dersini şikayet eder; report_count'u 1 artırır ve 3'e ulaşınca is_hidden = True yapar.
    """
    target: Optional[Dict[str, Any]] = None
    for c in IN_MEMORY_CLASSES_V2:
        if str(c.get("id") or "") == class_id:
            target = c
            break

    db_row: Optional[Dict[str, Any]] = None
    if db:
        try:
            res = db.table("classes").select("*").eq("id", class_id).execute()
            if res.data and len(res.data) > 0:
                db_row = res.data[0]
        except Exception as e:
            print(f"[Report Class DB Lookup Error]: {e}")

    if not target and not db_row:
        return None

    current_count = int((target or db_row or {}).get("report_count") or 0)
    if db_row and int(db_row.get("report_count") or 0) > current_count:
        current_count = int(db_row.get("report_count") or 0)

    new_count = current_count + 1
    is_hidden = new_count >= 3

    if target:
        target["report_count"] = new_count
        target["is_hidden"] = is_hidden

    if db:
        try:
            db.table("classes").update({
                "report_count": new_count,
                "is_hidden": is_hidden,
            }).eq("id", class_id).execute()
        except Exception as e:
            print(f"[Report Class DB Update Error]: {e}")

    return {
        "success": True,
        "class_id": class_id,
        "report_count": new_count,
        "is_hidden": is_hidden,
    }


def _resolve_class_pricing(class_record: Dict[str, Any]) -> Dict[str, Any]:
    price = max(0.0, float(class_record.get("price") or 0.0))
    monthly_price = max(0.0, float(class_record.get("monthly_price") or 0.0))
    billing_type = str(class_record.get("billing_type") or "one_time").strip().lower()
    billing_model = str(class_record.get("billing_model") or "").strip().lower()
    if not billing_model:
        if price <= 0 and monthly_price <= 0:
            billing_model = "free"
        elif price > 0 and monthly_price > 0:
            billing_model = "both"
        elif monthly_price > 0 or billing_type == "monthly":
            billing_model = "monthly"
            if monthly_price <= 0 and price > 0:
                monthly_price = price
        else:
            billing_model = "per_session"
    elif billing_model == "monthly" and monthly_price <= 0 and price > 0:
        monthly_price = price

    schedule_type = str(class_record.get("schedule_type") or "").strip().lower()
    if schedule_type not in ("one_time", "recurring"):
        schedule_type = "recurring" if class_record.get("schedule_mode") == "slot_booking" else "one_time"

    return {
        "price": price,
        "monthly_price": monthly_price,
        "currency": str(class_record.get("currency") or "TRY").upper(),
        "billing_model": billing_model,
        "schedule_type": schedule_type,
    }


def _safe_insert_attendee(attendee_record: Dict[str, Any], db=None) -> None:
    if not db:
        return
    uid = attendee_record.get("student_id") or attendee_record.get("user_id")
    supabase_attendee = {
        "id": attendee_record["id"],
        "class_id": attendee_record["class_id"],
        "session_id": attendee_record.get("session_id"),
        "student_id": uid,
        "payment_status": attendee_record.get("payment_status", "free"),
        "amount_paid": float(attendee_record.get("amount_paid") or 0.0),
        "joined_at": attendee_record.get("joined_at"),
    }
    try:
        db.table("session_attendees").insert(supabase_attendee).execute()
        return
    except Exception as e:
        print(f"[DB Attendee Insert Fallback]: {e}")
        legacy_attendee = {
            "id": attendee_record["id"],
            "class_id": attendee_record["class_id"],
            "session_id": attendee_record.get("session_id"),
            "user_id": uid,
            "payment_status": attendee_record.get("payment_status", "free"),
            "amount_paid": float(attendee_record.get("amount_paid") or 0.0),
            "joined_at": attendee_record.get("joined_at"),
            "created_at": attendee_record.get("created_at"),
        }
        try:
            db.table("session_attendees").insert(legacy_attendee).execute()
        except Exception as e2:
            print(f"[DB Attendee Core Insert Error]: {e2}")


def get_class_by_invite_slug(slug: str, db=None) -> Optional[Dict[str, Any]]:
    """
    Davet linki veya PIN (invite_slug) ile büyük/küçük harf duyarsız olarak sınıfı ve aktif oturumlarını getirir.
    """
    clean_slug = slug.strip().upper()
    if not clean_slug:
        return None
    class_record = None

    if db:
        for col in ("invite_slug", "join_code", "pin", "code"):
            try:
                res = db.table("classes").select("*").eq(col, clean_slug).execute()
                if res.data and len(res.data) > 0:
                    class_record = res.data[0]
                    break
            except Exception:
                pass
            try:
                res_ilike = db.table("classes").select("*").ilike(col, clean_slug).execute()
                if res_ilike.data and len(res_ilike.data) > 0:
                    class_record = res_ilike.data[0]
                    break
            except Exception:
                pass

        # Canlı oturum PIN kodu (join_code) ile geriye dönük eşleştirme
        if not class_record:
            try:
                sess_res = (
                    db.table("class_sessions")
                    .select("class_id")
                    .eq("join_code", clean_slug)
                    .limit(1)
                    .execute()
                )
                if sess_res.data and sess_res.data[0].get("class_id"):
                    cid = sess_res.data[0]["class_id"]
                    c_res = db.table("classes").select("*").eq("id", cid).limit(1).execute()
                    if c_res.data and len(c_res.data) > 0:
                        class_record = c_res.data[0]
            except Exception as e:
                print(f"[DB Get Class by JoinCode Error]: {e}")

    if not class_record:
        class_record = next(
            (
                c
                for c in IN_MEMORY_CLASSES_V2
                if str(c.get("invite_slug") or "").strip().upper() == clean_slug
                or str(c.get("pin") or "").strip().upper() == clean_slug
                or str(c.get("code") or "").strip().upper() == clean_slug
            ),
            None,
        )
    if not class_record:
        matched_sess = next(
            (s for s in IN_MEMORY_CLASS_SESSIONS if str(s.get("join_code") or "").upper() == clean_slug),
            None,
        )
        if matched_sess and matched_sess.get("class_id"):
            cid = matched_sess["class_id"]
            class_record = next((c for c in IN_MEMORY_CLASSES_V2 if c.get("id") == cid), None)
            if not class_record and db:
                try:
                    c_res = db.table("classes").select("*").eq("id", cid).limit(1).execute()
                    if c_res.data:
                        class_record = c_res.data[0]
                except Exception:
                    pass

    if not class_record:
        return None

    class_id = class_record["id"]
    pricing = _resolve_class_pricing(class_record)
    enriched_class = {**class_record, **pricing}

    # Aktif oturumları çek (status IN ('scheduled', 'live'))
    sessions_by_id: Dict[str, Dict[str, Any]] = {}
    for s in IN_MEMORY_CLASS_SESSIONS:
        if s.get("class_id") == class_id and s.get("status") in ("scheduled", "live"):
            sessions_by_id[str(s["id"])] = dict(s)

    if db:
        try:
            s_res = db.table("class_sessions").select("*").eq("class_id", class_id).execute()
            for row in (s_res.data or []):
                if row.get("status") in ("scheduled", "live") and row.get("id"):
                    sessions_by_id[str(row["id"])] = _normalize_session_row(row)
        except Exception as e:
            print(f"[DB Get Sessions Error]: {e}")

    upcoming_sessions = sorted(sessions_by_id.values(), key=lambda x: str(x.get("session_date_utc") or x.get("scheduled_at") or ""))

    # Öğretmen bilgisi
    teacher_name = "Eğitmen"
    teacher_id = class_record.get("teacher_id")
    if teacher_id and db:
        try:
            u_res = db.table("users").select("full_name, username").eq("id", teacher_id).execute()
            if u_res.data and len(u_res.data) > 0:
                teacher_name = u_res.data[0].get("full_name") or u_res.data[0].get("username") or "Eğitmen"
        except Exception:
            pass

    return {
        "class_id": class_id,
        "name": enriched_class.get("name"),
        "invite_slug": enriched_class.get("invite_slug"),
        "price": pricing["price"],
        "monthly_price": pricing["monthly_price"],
        "currency": pricing["currency"],
        "schedule_type": pricing["schedule_type"],
        "billing_model": pricing["billing_model"],
        "teacher_name": teacher_name,
        "class": enriched_class,
        "upcoming_sessions": upcoming_sessions,
        "active_sessions": upcoming_sessions,
        "sessions": upcoming_sessions,
        "teacher": {
            "id": teacher_id,
            "name": teacher_name
        }
    }


def _is_class_paid(class_record: Dict[str, Any]) -> bool:
    """Sınıfın ücretli olup olmadığını fiyat ve billing_model üzerinden deterministik belirler."""
    price = float(class_record.get("price") or 0.0)
    monthly_price = float(class_record.get("monthly_price") or 0.0)
    billing_model = str(class_record.get("billing_model") or "free").strip().lower()
    return price > 0.0 or monthly_price > 0.0 or billing_model != "free"


def _has_paid_class_access(class_id: str, user_id: Optional[str], db=None) -> Optional[str]:
    """
    Ücretli sınıfta kullanıcının onaylı ödemesi ('paid'/'subscription_active') veya aktif aboneliği
    ('active') varsa ödeme durumunu döndürür; yoksa None döner.
    """
    clean_uid = str(user_id or "").strip()
    if not clean_uid:
        return None

    for a in IN_MEMORY_SESSION_ATTENDEES:
        if (
            str(a.get("class_id") or "") == class_id
            and str(a.get("user_id") or "").strip() == clean_uid
            and str(a.get("payment_status") or "").lower() in ("paid", "subscription_active")
        ):
            return str(a.get("payment_status") or "paid")

    for sub in IN_MEMORY_CLASS_SUBSCRIPTIONS:
        if (
            str(sub.get("class_id") or "") == class_id
            and str(sub.get("user_id") or "").strip() == clean_uid
            and str(sub.get("status") or "").lower() == "active"
        ):
            return "subscription_active"

    if db:
        for row in _query_by_student_or_user(db, "session_attendees", clean_uid, "class_id, payment_status"):
            if str(row.get("class_id") or "") == class_id:
                ps = str(row.get("payment_status") or "").lower()
                if ps in ("paid", "subscription_active"):
                    return ps

        for row in _query_by_student_or_user(db, "class_subscriptions", clean_uid, "class_id, status"):
            if str(row.get("class_id") or "") == class_id and str(row.get("status") or "").lower() == "active":
                return "subscription_active"

    return None


def _has_free_class_enrollment(class_id: str, user_id: Optional[str], db=None) -> Optional[str]:
    """Ücretsiz sınıfta kullanıcının kayıtlı (free/paid/subscription_active) olup olmadığını kontrol eder."""
    clean_uid = str(user_id or "").strip()
    if not clean_uid:
        return None

    paid_status = _has_paid_class_access(class_id, clean_uid, db=db)
    if paid_status:
        return paid_status

    if not db:
        for a in IN_MEMORY_SESSION_ATTENDEES:
            if (
                str(a.get("class_id") or "") == class_id
                and str(a.get("user_id") or "").strip() == clean_uid
                and str(a.get("payment_status") or "").lower() in ("free", "paid", "subscription_active")
            ):
                return str(a.get("payment_status") or "free")
        return None

    for row in _query_by_student_or_user(db, "session_attendees", clean_uid, "class_id, payment_status"):
        if str(row.get("class_id") or "") == class_id:
            ps = str(row.get("payment_status") or "").lower()
            if ps in ("free", "paid", "subscription_active"):
                return ps

    return None


def _ensure_student_attendee_rows_for_active_sessions(
    class_id: str,
    user_id: str,
    active_sessions: List[Dict[str, Any]],
    payment_type: str = "free",
    payment_status: str = "free",
    amount_paid: float = 0.0,
    selected_session_id: Optional[str] = None,
    db=None,
) -> tuple[bool, List[str]]:
    """
    Öğrenci PIN/kod veya davet linki ile bir sınıfa katıldığında ilgili sınıfın tüm aktif
    class_sessions kayıtları için session_attendees satırlarını anında ve idempotent oluşturur.
    Dönüş: (was_already_in_class, ensured_session_ids)
    """
    clean_uid = str(user_id or "").strip()
    if not clean_uid or not class_id:
        return False, []

    now_iso = datetime.now(timezone.utc).isoformat()
    existing_rows: List[Dict[str, Any]] = []
    if db:
        existing_rows = [
            r
            for r in _query_by_student_or_user(db, "session_attendees", clean_uid)
            if str(r.get("class_id") or "") == str(class_id)
        ]
    for a in IN_MEMORY_SESSION_ATTENDEES:
        if (
            str(a.get("class_id") or "") == str(class_id)
            and str(a.get("user_id") or a.get("student_id") or "").strip() == clean_uid
        ):
            existing_rows.append(a)

    was_already_in_class = len(existing_rows) > 0
    existing_sids = {
        str(r.get("session_id") or "").strip() or None for r in existing_rows
    }

    if selected_session_id:
        target_sids: List[Optional[str]] = [str(selected_session_id).strip()]
    elif active_sessions:
        target_sids = [
            str(s["id"]).strip()
            for s in active_sessions
            if s and s.get("id")
        ] or [None]
    else:
        target_sids = [None]

    ensured_sids: List[str] = []
    for sid in target_sids:
        if sid in existing_sids:
            if sid:
                ensured_sids.append(sid)
            continue
        new_attendee = {
            "id": str(uuid.uuid4()),
            "class_id": class_id,
            "session_id": sid,
            "user_id": clean_uid,
            "student_id": clean_uid,
            "payment_type": payment_type,
            "payment_status": payment_status,
            "amount_paid": float(amount_paid or 0.0),
            "joined_at": now_iso,
            "created_at": now_iso,
        }
        _safe_insert_attendee(new_attendee, db=db)
        IN_MEMORY_SESSION_ATTENDEES.append(new_attendee)
        existing_sids.add(sid)
        if sid:
            ensured_sids.append(sid)

    return was_already_in_class, ensured_sids


def join_class_by_slug(slug: str, user_id: str, selected_session_id: Optional[str] = None, db=None) -> Dict[str, Any]:
    """
    Sınıfa katılma işlemi:
    - Eğitmen (teacher_id == user_id): doğrudan erişim.
    - Ücretsiz sınıf: sınıfın tüm aktif class_sessions kayıtları için session_attendees tablosuna
      payment_status='free' olarak anında kaydeder ki öğrencinin yerleşik takvimine otomatik düşsün.
    - Ücretli sınıf: session_attendees ('paid'/'subscription_active') veya class_subscriptions ('active') kontrolü yapar;
      yetkiliyse eksik aktif oturum satırlarını da tamamlayıp erişim verir.
    """
    class_info = get_class_by_invite_slug(slug, db=db)
    if not class_info:
        return {"error": "NOT_FOUND", "message": "Sınıf bulunamadı."}

    class_record = class_info["class"]
    class_id = class_record["id"]
    invite_slug = class_info.get("invite_slug") or class_record.get("invite_slug") or ""
    active_sessions = class_info.get("active_sessions") or class_info.get("upcoming_sessions") or []
    clean_uid = str(user_id or "").strip()
    price = float(class_record.get("price") or 0.0)
    monthly_price = float(class_record.get("monthly_price") or 0.0)

    if clean_uid and str(class_record.get("teacher_id") or "").strip().lower() == clean_uid.lower():
        return {
            "access_granted": True,
            "requires_payment": False,
            "role": "teacher",
            "class_id": class_id,
            "invite_slug": invite_slug,
            "session_id": selected_session_id,
            "payment_status": "teacher",
        }

    if not _is_class_paid(class_record):
        # Ücretsiz sınıf: tüm aktif oturumlar için session_attendees kaydını anında oluştur
        was_already_in_class, ensured_sids = _ensure_student_attendee_rows_for_active_sessions(
            class_id=class_id,
            user_id=clean_uid,
            active_sessions=active_sessions,
            payment_type="free",
            payment_status="free",
            amount_paid=0.0,
            selected_session_id=selected_session_id,
            db=db,
        )

        if not was_already_in_class and clean_uid:
            class_record["student_count"] = int(class_record.get("student_count") or 0) + 1
            if db:
                try:
                    db.table("classes").update({"student_count": class_record["student_count"]}).eq("id", class_id).execute()
                except Exception:
                    pass

        return {
            "access_granted": True,
            "requires_payment": False,
            "role": "student",
            "class_id": class_id,
            "invite_slug": invite_slug,
            "session_id": selected_session_id or (ensured_sids[0] if ensured_sids else None),
            "enrolled_session_ids": ensured_sids,
            "payment_status": "free",
        }

    # Ücretli sınıf: Ödeme veya aktif abonelik zorunlu (kayıtsız/ödemesiz kullanıcıyı asla ekleme)
    paid_status = _has_paid_class_access(class_id, clean_uid, db=db)
    if paid_status:
        # Yetkili öğrenci için aktif oturum kayıtlarının takvime düşmesini garanti et
        _, ensured_sids = _ensure_student_attendee_rows_for_active_sessions(
            class_id=class_id,
            user_id=clean_uid,
            active_sessions=active_sessions,
            payment_type="monthly" if paid_status == "subscription_active" else "per_session",
            payment_status=paid_status,
            amount_paid=0.0,
            selected_session_id=selected_session_id,
            db=db,
        )
        return {
            "access_granted": True,
            "requires_payment": False,
            "role": "student",
            "class_id": class_id,
            "invite_slug": invite_slug,
            "session_id": selected_session_id or (ensured_sids[0] if ensured_sids else None),
            "enrolled_session_ids": ensured_sids,
            "payment_status": paid_status,
        }

    return {
        "access_granted": False,
        "requires_payment": True,
        "price": price,
        "monthly_price": monthly_price,
        "currency": class_record.get("currency", "TRY"),
        "class_id": class_id,
        "invite_slug": invite_slug,
        "billing_type": class_record.get("billing_type", "one_time"),
        "billing_model": class_record.get("billing_model", "per_session"),
    }


def join_by_pin(pin: str, user_id: Optional[str] = None, db=None) -> Dict[str, Any]:
    """
    PIN / davet kodu ile katılım doğrulaması:
    - Ücretli sınıfta ödeme/abonelik kaydı yoksa kullanıcıyı EKLEMEZ, requires_payment=True döner.
    - Eğitmen veya ödemesi onaylı öğrenciyse access_granted=True döner.
    """
    class_info = get_class_by_invite_slug(pin, db=db)
    if not class_info:
        return {"error": "NOT_FOUND", "message": "Bu PIN koduna ait aktif bir sınıf bulunamadı."}

    class_record = class_info["class"]
    class_id = class_record["id"]
    invite_slug = class_info.get("invite_slug") or class_record.get("invite_slug") or ""
    clean_uid = str(user_id or "").strip()

    if clean_uid and str(class_record.get("teacher_id") or "").strip().lower() == clean_uid.lower():
        return {
            "access_granted": True,
            "requires_payment": False,
            "role": "teacher",
            "class_id": class_id,
            "invite_slug": invite_slug,
        }

    if _is_class_paid(class_record):
        paid_status = _has_paid_class_access(class_id, clean_uid, db=db)
        if paid_status:
            active_sessions = class_info.get("active_sessions") or class_info.get("upcoming_sessions") or []
            _, ensured_sids = _ensure_student_attendee_rows_for_active_sessions(
                class_id=class_id,
                user_id=clean_uid,
                active_sessions=active_sessions,
                payment_type="monthly" if paid_status == "subscription_active" else "per_session",
                payment_status=paid_status,
                amount_paid=0.0,
                selected_session_id=None,
                db=db,
            )
            return {
                "access_granted": True,
                "requires_payment": False,
                "role": "student",
                "class_id": class_id,
                "invite_slug": invite_slug,
                "enrolled_session_ids": ensured_sids,
                "payment_status": paid_status,
            }
        return {
            "access_granted": False,
            "requires_payment": True,
            "class_id": class_id,
            "class_name": class_record.get("name"),
            "teacher_name": class_info.get("teacher_name") or "Eğitmen",
            "invite_slug": invite_slug,
            "price": float(class_record.get("price") or 0.0),
            "monthly_price": float(class_record.get("monthly_price") or 0.0),
            "currency": class_record.get("currency", "TRY"),
            "billing_model": class_record.get("billing_model", "per_session"),
        }

    # Ücretsiz sınıf: user_id varsa ücretsiz kaydı garanti et, yoksa /join/[slug] kayıt kapısına yönlendir
    if not clean_uid:
        return {
            "access_granted": False,
            "requires_payment": False,
            "requires_auth": True,
            "class_id": class_id,
            "invite_slug": invite_slug,
        }

    return join_class_by_slug(slug=invite_slug or pin, user_id=clean_uid, db=db)


def verify_class_access(class_id: str, user_id: Optional[str] = None, db=None) -> Dict[str, Any]:
    """
    Oda ve tahta URL koruması:
    Eğitmen (teacher_id == user_id) veya geçerli kaydı ('free' / 'paid' / 'subscription_active') olan öğrenci
    dışındaki hiçbir kullanıcının doğrudan URL ile odaya girmesine izin vermez.
    """
    class_record = get_class_by_id(class_id, db=db)
    if not class_record:
        return {
            "allowed": False,
            "requires_payment": False,
            "class_id": class_id,
            "invite_slug": None,
            "reason": "NOT_FOUND",
        }

    invite_slug = class_record.get("invite_slug") or ""
    clean_uid = str(user_id or "").strip()
    is_paid = _is_class_paid(class_record)

    if clean_uid and str(class_record.get("teacher_id") or "").strip().lower() == clean_uid.lower():
        return {
            "allowed": True,
            "requires_payment": False,
            "is_paid": is_paid,
            "role": "teacher",
            "class_id": class_record["id"],
            "invite_slug": invite_slug,
        }

    if is_paid:
        paid_status = _has_paid_class_access(class_record["id"], clean_uid, db=db)
        if paid_status:
            return {
                "allowed": True,
                "requires_payment": False,
                "is_paid": True,
                "role": "student",
                "payment_status": paid_status,
                "class_id": class_record["id"],
                "invite_slug": invite_slug,
            }
        pricing = _resolve_class_pricing(class_record)
        teacher_name = str(class_record.get("teacher_name") or "").strip() or "Eğitmen"
        teacher_id = class_record.get("teacher_id")
        if teacher_name == "Eğitmen" and teacher_id and db:
            try:
                u_res = db.table("users").select("full_name, username").eq("id", teacher_id).execute()
                if u_res.data and len(u_res.data) > 0:
                    teacher_name = u_res.data[0].get("full_name") or u_res.data[0].get("username") or "Eğitmen"
            except Exception:
                pass
        return {
            "allowed": False,
            "requires_payment": True,
            "is_paid": True,
            "class_id": class_record["id"],
            "class_name": class_record.get("name"),
            "teacher_name": teacher_name,
            "price": pricing["price"],
            "monthly_price": pricing["monthly_price"],
            "currency": pricing["currency"],
            "billing_model": pricing["billing_model"],
            "invite_slug": invite_slug,
        }

    free_status = _has_free_class_enrollment(class_record["id"], clean_uid, db=db)
    if free_status:
        return {
            "allowed": True,
            "requires_payment": False,
            "is_paid": False,
            "role": "student",
            "payment_status": free_status,
            "class_id": class_record["id"],
            "invite_slug": invite_slug,
        }

    return {
        "allowed": False,
        "requires_payment": False,
        "is_paid": False,
        "class_id": class_record["id"],
        "invite_slug": invite_slug,
    }


def enroll_class_by_slug(
    slug: str,
    user_id: str,
    payment_choice: str = "free",
    session_id: Optional[str] = None,
    db=None,
) -> Dict[str, Any]:
    """
    Faz 2 çift ödemeli sınıf kayıt motoru:
    - Ücretsiz sınıfta seçilen oturum veya tüm aktif oturumlar için payment_type='free', payment_status='free' işler.
    - Ücretli sınıfta 'per_session' (tek oturum) veya 'monthly' (30 günlük class_subscriptions + tüm aktif oturumlar)
      kayıt açar ve her iki durumda teacher_payouts tablosuna %12 komisyon / %88 net hakediş kaydı oluşturur.
    """
    from app.services import payment_service

    class_info = get_class_by_invite_slug(slug, db=db)
    if not class_info:
        return {"error": "NOT_FOUND", "message": "Sınıf bulunamadı."}

    class_record = class_info["class"]
    class_id = class_record["id"]
    teacher_id = class_record.get("teacher_id") or ""
    price = float(class_record.get("price") or 0.0)
    monthly_price = float(class_record.get("monthly_price") or 0.0)
    currency = str(class_record.get("currency") or "TRY").upper()
    billing_model = str(class_record.get("billing_model") or "free").lower()
    active_sessions = class_info.get("active_sessions") or []

    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.isoformat()

    # Kullanıcının bu sınıfta mevcut kayıtlarını DB'den topla (mükerrerliği önlemek için)
    existing_rows: List[Dict[str, Any]] = []
    if db:
        existing_rows = [
            r for r in _query_by_student_or_user(db, "session_attendees", user_id)
            if str(r.get("class_id") or "") == class_id
        ]
    else:
        existing_rows = [
            a for a in IN_MEMORY_SESSION_ATTENDEES
            if a.get("class_id") == class_id and a.get("user_id") == user_id
        ]

    was_already_in_class = len(existing_rows) > 0
    existing_sids = {r.get("session_id") for r in existing_rows}

    is_free_class = billing_model == "free" or (price <= 0 and monthly_price <= 0)
    if is_free_class:
        if session_id:
            target_sids: List[Optional[str]] = [session_id]
        elif active_sessions:
            target_sids = [s["id"] for s in active_sessions]
        else:
            target_sids = [None]

        enrolled_sids: List[str] = []
        for sid in target_sids:
            if sid in existing_sids:
                if sid:
                    enrolled_sids.append(sid)
                continue
            new_att = {
                "id": str(uuid.uuid4()),
                "class_id": class_id,
                "session_id": sid,
                "user_id": user_id,
                "payment_type": "free",
                "payment_status": "free",
                "amount_paid": 0.0,
                "joined_at": now_iso,
                "created_at": now_iso,
                "updated_at": now_iso,
            }
            _safe_insert_attendee(new_att, db=db)
            IN_MEMORY_SESSION_ATTENDEES.append(new_att)
            existing_sids.add(sid)
            if sid:
                enrolled_sids.append(sid)

        if not was_already_in_class:
            class_record["student_count"] = int(class_record.get("student_count") or 0) + 1
            if db:
                try:
                    db.table("classes").update({"student_count": class_record["student_count"]}).eq("id", class_id).execute()
                except Exception:
                    pass

        return {
            "enrolled": True,
            "requires_payment": False,
            "access_granted": True,
            "class_id": class_id,
            "payment_type": "free",
            "payment_status": "free",
            "enrolled_session_ids": enrolled_sids,
        }

    # Ücretli sınıf akışı
    choice = (payment_choice or "free").strip().lower()
    if choice == "free":
        return {
            "enrolled": False,
            "requires_payment": True,
            "access_granted": False,
            "class_id": class_id,
            "price": price,
            "monthly_price": monthly_price,
            "currency": currency,
            "billing_model": billing_model,
        }

    if choice not in ("per_session", "monthly"):
        return {
            "error": "INVALID_PAYMENT_CHOICE",
            "message": "Geçersiz ödeme seçimi. 'per_session' veya 'monthly' seçilmelidir.",
        }

    subscription_record: Optional[Dict[str, Any]] = None
    if choice == "per_session":
        if billing_model == "monthly" and price <= 0:
            return {
                "error": "INVALID_PAYMENT_CHOICE",
                "message": "Bu sınıf yalnızca aylık abonelik ile kayıt kabul etmektedir.",
            }
        gross_amount = round(price if price > 0 else monthly_price, 2)
        target_sid = session_id or (active_sessions[0]["id"] if active_sessions else None)
        target_sids = [target_sid]
    else:
        # choice == "monthly"
        if billing_model == "per_session" and monthly_price <= 0:
            return {
                "error": "INVALID_PAYMENT_CHOICE",
                "message": "Bu sınıf yalnızca ders başı ödeme ile kayıt kabul etmektedir.",
            }
        gross_amount = round(monthly_price if monthly_price > 0 else price, 2)
        period_end_dt = now_dt + timedelta(days=30)
        subscription_record = {
            "id": str(uuid.uuid4()),
            "class_id": class_id,
            "student_id": user_id,
            "status": "active",
            "currency": currency,
            "current_period_start": now_iso,
            "current_period_end": period_end_dt.isoformat(),
            "created_at": now_iso,
        }
        if db:
            try:
                db.table("class_subscriptions").insert(subscription_record).execute()
            except Exception as e:
                print(f"[DB Class Subscription Insert Fallback]: {e}")
                try:
                    db.table("class_subscriptions").insert({
                        "id": subscription_record["id"],
                        "class_id": class_id,
                        "user_id": user_id,
                        "status": "active",
                        "price_paid": gross_amount,
                        "currency": currency,
                        "current_period_start": now_iso,
                        "current_period_end": period_end_dt.isoformat(),
                        "created_at": now_iso,
                    }).execute()
                except Exception as e2:
                    print(f"[DB Class Subscription Insert Error]: {e2}")
        else:
            IN_MEMORY_CLASS_SUBSCRIPTIONS.insert(0, {**subscription_record, "user_id": user_id})

        target_sids = []
        for s in active_sessions:
            dt = _parse_iso_utc(s.get("session_date_utc"))
            if dt is None or dt <= period_end_dt:
                target_sids.append(s["id"])
        if not target_sids:
            target_sids = [session_id] if session_id else [None]

    enrolled_sids = []
    for sid in target_sids:
        existing_row = next((r for r in existing_rows if r.get("session_id") == sid), None)
        if existing_row:
            existing_row["payment_type"] = choice
            existing_row["payment_status"] = "paid"
            existing_row["amount_paid"] = gross_amount
            existing_row["updated_at"] = now_iso
            if db and existing_row.get("id"):
                try:
                    db.table("session_attendees").update({
                        "payment_type": choice,
                        "payment_status": "paid",
                        "amount_paid": gross_amount,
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
                "class_id": class_id,
                "session_id": sid,
                "user_id": user_id,
                "payment_type": choice,
                "payment_status": "paid",
                "amount_paid": gross_amount,
                "joined_at": now_iso,
                "created_at": now_iso,
                "updated_at": now_iso,
            }
            _safe_insert_attendee(new_att, db=db)
            IN_MEMORY_SESSION_ATTENDEES.append(new_att)
            existing_rows.append(new_att)
        if sid:
            enrolled_sids.append(sid)

    if not was_already_in_class:
        class_record["student_count"] = int(class_record.get("student_count") or 0) + 1
        if db:
            try:
                db.table("classes").update({"student_count": class_record["student_count"]}).eq("id", class_id).execute()
            except Exception:
                pass

    payout_record = payment_service.create_teacher_payout_record(
        teacher_id=teacher_id,
        class_id=class_id,
        gross_amount=gross_amount,
        currency=currency,
        session_id=target_sids[0] if target_sids else None,
        student_id=user_id,
        payment_type=choice,
        payout_status="scheduled",
        db=db,
    )

    return {
        "enrolled": True,
        "requires_payment": False,
        "access_granted": True,
        "class_id": class_id,
        "payment_type": choice,
        "payment_status": "paid",
        "enrolled_session_ids": enrolled_sids,
        "subscription": subscription_record,
        "payout": payout_record,
    }


def _compute_actual_duration_minutes(session_row: Dict[str, Any]) -> Optional[int]:
    """ended_at mevcutsa oturumun gerçekleşen süresini (dakika) hesaplar."""
    ended_raw = session_row.get("ended_at")
    if not ended_raw:
        return None
    ended_dt = _parse_iso_utc(str(ended_raw))
    sched_raw = session_row.get("session_date_utc") or session_row.get("started_at")
    sched_dt = _parse_iso_utc(str(sched_raw)) if sched_raw else None
    if ended_dt and sched_dt:
        return max(1, round((ended_dt - sched_dt).total_seconds() / 60))
    return int(session_row.get("duration_minutes") or 60)


def _batch_select_in(
    db: Any,
    table: str,
    columns: str,
    col_name: str,
    values: List[str],
    chunk_size: int = 100,
) -> List[Dict[str, Any]]:
    """Supabase/PostgREST .in_() sorgusunu güvenli parçalar halinde çalıştırır; eksik sütun hatasında '*' ile yedeklenir."""
    clean_vals = list(dict.fromkeys([str(v).strip() for v in values if v and str(v).strip()]))
    if not clean_vals or not db:
        return []
    out: List[Dict[str, Any]] = []
    for i in range(0, len(clean_vals), chunk_size):
        chunk = clean_vals[i : i + chunk_size]
        try:
            res = db.table(table).select(columns).in_(col_name, chunk).execute()
            out.extend(getattr(res, "data", None) or [])
        except Exception:
            if columns != "*":
                try:
                    res = db.table(table).select("*").in_(col_name, chunk).execute()
                    out.extend(getattr(res, "data", None) or [])
                except Exception:
                    pass
    return out


def get_user_timeline(user_id: str, db=None, archive_limit: int = 50) -> Dict[str, Any]:
    """
    Tekil kullanıcı için doğrudan kalıcı DB (public.classes, public.class_sessions, public.session_attendees,
    public.class_subscriptions) üzerinden N+1 sorgusuz toplu sorgularla 4 net liste döndürür:
    1. teaching_active: teacher_id == user_id ve status IN ('scheduled', 'live')
    2. attending_active: session_attendees/class_subscriptions üzerinden kayıtlı ve status IN ('scheduled', 'live')
    3. teaching_archive: teacher_id == user_id ve status IN ('completed', 'expired') (son archive_limit kayıt)
    4. attending_archive: öğrenci olarak katıldığı ve status IN ('completed', 'expired') (son archive_limit kayıt)
    """
    clean_uid = str(user_id or "").strip()
    if not clean_uid or not db:
        return {
            "teaching_active": [],
            "attending_active": [],
            "teaching_archive": [],
            "attending_archive": [],
            "teaching_sessions": [],
            "attending_sessions": [],
        }

    class_cols = "id, name, teacher_id, invite_slug, join_code, price, monthly_price, currency, billing_model"
    session_cols = "id, class_id, scheduled_at, session_date_utc, duration_minutes, status, started_at, ended_at"
    attendee_cols = "id, class_id, session_id, student_id, user_id, payment_type, payment_status"

    # 1. Eğitmen olunan sınıfları tek sorguda çek
    teaching_classes_map: Dict[str, Dict[str, Any]] = {}
    try:
        try:
            c_res = db.table("classes").select(class_cols).eq("teacher_id", clean_uid).execute()
        except Exception:
            c_res = db.table("classes").select("*").eq("teacher_id", clean_uid).execute()
        for row in (c_res.data or []):
            if row.get("id"):
                teaching_classes_map[str(row["id"])] = row
    except Exception as e:
        print(f"[DB Get Teaching Classes Error]: {e}")

    teaching_cids = list(teaching_classes_map.keys())
    teaching_sessions_by_cid: Dict[str, List[Dict[str, Any]]] = {}
    teaching_attendees_by_cid: Dict[str, List[Dict[str, Any]]] = {}
    all_user_ids_needed: set[str] = set()
    all_fetched_sessions: List[Dict[str, Any]] = []

    if teaching_cids:
        raw_t_sessions = _batch_select_in(db, "class_sessions", session_cols, "class_id", teaching_cids)
        seen_ts: set[str] = set()
        for row in raw_t_sessions:
            sid = str(row.get("id") or "").strip()
            cid = str(row.get("class_id") or "").strip()
            if not sid or not cid or sid in seen_ts:
                continue
            seen_ts.add(sid)
            norm = _normalize_session_row(row)
            teaching_sessions_by_cid.setdefault(cid, []).append(norm)
            all_fetched_sessions.append(norm)

        raw_t_atts = _batch_select_in(db, "session_attendees", attendee_cols, "class_id", teaching_cids)
        seen_ta: set[str] = set()
        for row in raw_t_atts:
            aid = str(row.get("id") or "").strip()
            cid = str(row.get("class_id") or "").strip()
            if not aid or not cid or aid in seen_ta:
                continue
            seen_ta.add(aid)
            teaching_attendees_by_cid.setdefault(cid, []).append(row)
            uid = str(row.get("student_id") or row.get("user_id") or "").strip()
            if uid:
                all_user_ids_needed.add(uid)

    # 2. Öğrenci olarak katılım kayıtlarını çek (session_attendees + class_subscriptions + class_members)
    attended_map: Dict[str, Dict[str, Any]] = {}
    for row in _query_by_student_or_user(db, "session_attendees", clean_uid):
        if row.get("id"):
            attended_map[str(row["id"])] = row

    for sub in _query_by_student_or_user(db, "class_subscriptions", clean_uid):
        if str(sub.get("status") or "active").lower() in ("cancelled", "canceled"):
            continue
        scid = str(sub.get("class_id") or "").strip()
        if scid:
            # Aktif abonelik, sınıfın tüm aktif oturumlarını otomatik takvime dahil eder
            attended_map[f"sub_{scid}"] = {
                "id": f"sub_{scid}",
                "class_id": scid,
                "student_id": clean_uid,
                "session_id": None,
                "payment_type": "monthly",
                "payment_status": "subscription_active",
            }

    for member_row in _query_by_student_or_user(db, "class_members", clean_uid, "id, class_id"):
        mcid = str(member_row.get("class_id") or "").strip()
        if mcid and f"sub_{mcid}" not in attended_map and f"mem_{mcid}" not in attended_map:
            attended_map[f"mem_{mcid}"] = {
                "id": f"mem_{mcid}",
                "class_id": mcid,
                "student_id": clean_uid,
                "session_id": None,
                "payment_type": "free",
                "payment_status": "free",
            }

    # Öğrenci olunan sınıfları ve oturumları toplu çek (N+1 yok!)
    attending_cids = list({str(a.get("class_id") or "").strip() for a in attended_map.values() if a.get("class_id")})
    attending_classes_map: Dict[str, Dict[str, Any]] = {}
    missing_cids = [cid for cid in attending_cids if cid not in teaching_classes_map]
    for cid in attending_cids:
        if cid in teaching_classes_map:
            attending_classes_map[cid] = teaching_classes_map[cid]
    if missing_cids:
        for row in _batch_select_in(db, "classes", class_cols, "id", missing_cids):
            if row.get("id"):
                attending_classes_map[str(row["id"])] = row

    for c_rec in attending_classes_map.values():
        tid = str(c_rec.get("teacher_id") or "").strip()
        if tid:
            all_user_ids_needed.add(tid)

    specific_sids = list({str(a.get("session_id") or "").strip() for a in attended_map.values() if a.get("session_id")})
    whole_class_cids = list({str(a.get("class_id") or "").strip() for a in attended_map.values() if a.get("class_id") and not a.get("session_id")})

    sessions_by_id: Dict[str, Dict[str, Any]] = {}
    sessions_by_cid_for_att: Dict[str, List[Dict[str, Any]]] = {}

    if specific_sids:
        for row in _batch_select_in(db, "class_sessions", session_cols, "id", specific_sids):
            sid = str(row.get("id") or "").strip()
            if sid and sid not in sessions_by_id:
                norm = _normalize_session_row(row)
                sessions_by_id[sid] = norm
                all_fetched_sessions.append(norm)

    if whole_class_cids:
        for row in _batch_select_in(db, "class_sessions", session_cols, "class_id", whole_class_cids):
            sid = str(row.get("id") or "").strip()
            cid = str(row.get("class_id") or "").strip()
            if sid and cid:
                norm = sessions_by_id.get(sid) or _normalize_session_row(row)
                if sid not in sessions_by_id:
                    sessions_by_id[sid] = norm
                    all_fetched_sessions.append(norm)
                sessions_by_cid_for_att.setdefault(cid, []).append(norm)

    # 3. Tüm gerekli kullanıcı adlarını (öğrenci + eğitmen) TEK toplu sorguda çek
    user_names_map: Dict[str, str] = {}
    if all_user_ids_needed:
        for u_row in _batch_select_in(db, "users", "id, full_name, username", "id", list(all_user_ids_needed)):
            uid = str(u_row.get("id") or "").strip()
            if uid:
                user_names_map[uid] = u_row.get("full_name") or u_row.get("username") or "Kullanıcı"

    # 4. Yalnızca kullanıcının kendi scheduled oturumları için tek seferde auto-expiry uygula
    scheduled_user_sessions = [
        s for s in all_fetched_sessions if str(s.get("status") or "scheduled").lower() == "scheduled"
    ]
    if scheduled_user_sessions:
        _apply_auto_expiry_to_rows(db, scheduled_user_sessions)

    # 5. Eğitmen listelerini derle
    teaching_active: List[Dict[str, Any]] = []
    teaching_archive: List[Dict[str, Any]] = []

    for cid, c_data in teaching_classes_map.items():
        attendees = teaching_attendees_by_cid.get(cid, [])
        sessions_list_for_cid = teaching_sessions_by_cid.get(cid, [])
        canonical_slug = c_data.get("invite_slug") or c_data.get("join_code")

        for s in sessions_list_for_cid:
            sid = s["id"]
            sess_attendees = [
                a for a in attendees
                if a.get("session_id") == sid or a.get("session_id") is None
            ]
            sess_uids = list(dict.fromkeys(
                str(a.get("student_id") or a.get("user_id"))
                for a in sess_attendees
                if a.get("student_id") or a.get("user_id")
            ))
            sess_names = [user_names_map.get(uid, f"Öğrenci-{uid[:4]}") for uid in sess_uids]
            status_val = str(s.get("status") or "scheduled").lower()
            actual_duration = _compute_actual_duration_minutes(s)

            entry = {
                "session_id": sid,
                "class_id": cid,
                "class_name": c_data.get("name", "Sınıf"),
                "session_date_utc": s.get("session_date_utc") or s.get("scheduled_at"),
                "duration_minutes": int(s.get("duration_minutes") or 60),
                "actual_duration_minutes": actual_duration,
                "status": status_val,
                "started_at": s.get("started_at"),
                "ended_at": s.get("ended_at"),
                "join_code": canonical_slug,
                "price": c_data.get("price", 0.0),
                "monthly_price": c_data.get("monthly_price", 0.0),
                "currency": c_data.get("currency", "TRY"),
                "billing_model": c_data.get("billing_model", "free"),
                "attendee_names": sess_names,
                "attendees": [{"user_id": uid, "name": user_names_map.get(uid, f"Öğrenci-{uid[:4]}")} for uid in sess_uids],
                "attendees_count": len(sess_uids),
                "invite_slug": canonical_slug,
            }

            if status_val in ("completed", "expired"):
                teaching_archive.append(entry)
            else:
                teaching_active.append(entry)

    teaching_active.sort(key=lambda x: str(x.get("session_date_utc") or ""))
    teaching_archive.sort(key=lambda x: str(x.get("ended_at") or x.get("session_date_utc") or ""), reverse=True)
    teaching_archive = teaching_archive[: max(1, archive_limit)]
    teaching_sessions = sorted(
        teaching_active + teaching_archive,
        key=lambda x: str(x.get("session_date_utc") or ""),
        reverse=True,
    )

    # 6. Öğrenci listelerini derle
    attending_active: List[Dict[str, Any]] = []
    attending_archive: List[Dict[str, Any]] = []
    seen_session_keys: set[str] = set()

    for a in attended_map.values():
        cid = str(a.get("class_id") or "").strip()
        if not cid or cid in teaching_classes_map:
            continue
        c_record = attending_classes_map.get(cid)
        if not c_record:
            continue

        class_name = c_record.get("name", "Sınıf")
        teacher_id = c_record.get("teacher_id")
        canonical_slug = c_record.get("invite_slug") or c_record.get("join_code")
        teacher_name = user_names_map.get(str(teacher_id or "").strip(), "Eğitmen")

        sid = str(a.get("session_id") or "").strip()
        if sid:
            found = sessions_by_id.get(sid)
            sessions_to_add = [found] if found else []
        else:
            sessions_to_add = sessions_by_cid_for_att.get(cid, [])

        for s in sessions_to_add:
            key = f"{cid}_{s['id']}"
            if key not in seen_session_keys:
                seen_session_keys.add(key)
                status_val = str(s.get("status") or "scheduled").lower()
                actual_duration = _compute_actual_duration_minutes(s)
                entry = {
                    "session_id": s["id"],
                    "class_id": cid,
                    "class_name": class_name,
                    "teacher_id": teacher_id,
                    "teacher_name": teacher_name,
                    "teacher": {"id": teacher_id, "name": teacher_name},
                    "session_date_utc": s.get("session_date_utc") or s.get("scheduled_at"),
                    "duration_minutes": int(s.get("duration_minutes") or 60),
                    "actual_duration_minutes": actual_duration,
                    "status": status_val,
                    "started_at": s.get("started_at"),
                    "ended_at": s.get("ended_at"),
                    "join_code": canonical_slug,
                    "invite_slug": canonical_slug,
                    "payment_type": a.get("payment_type", "free"),
                    "payment_status": a.get("payment_status", "free"),
                }
                if status_val in ("completed", "expired"):
                    attending_archive.append(entry)
                else:
                    attending_active.append(entry)

    attending_active.sort(key=lambda x: str(x.get("session_date_utc") or ""))
    attending_archive.sort(key=lambda x: str(x.get("ended_at") or x.get("session_date_utc") or ""), reverse=True)
    attending_archive = attending_archive[: max(1, archive_limit)]
    attending_sessions = sorted(
        attending_active + attending_archive,
        key=lambda x: str(x.get("session_date_utc") or ""),
        reverse=True,
    )

    return {
        "teaching_active": teaching_active,
        "attending_active": attending_active,
        "teaching_archive": teaching_archive,
        "attending_archive": attending_archive,
        "teaching_sessions": teaching_sessions,
        "attending_sessions": attending_sessions,
    }


def _generate_live_join_code() -> str:
    """CLS-XXXX formatında kısa ve okunaklı canlı ders katılım kodu üretir."""
    from app.core.pin_codes import generate_pin_code

    return generate_pin_code("CLS", length=4)


def start_live_session(
    class_id: str,
    teacher_id: Optional[str] = None,
    class_name: Optional[str] = None,
    db=None,
) -> Dict[str, Any]:
    """
    Sınıf için tek dokunuşla canlı ders oturumu başlatır.
    Eğer bu sınıfta halihazırda status='live' olan bir oturum varsa onu döner,
    yoksa yeni bir 'live' oturum açıp kısa katılım kodu (XXX-XXX) üretir.
    """
    now_iso = datetime.now(timezone.utc).isoformat()
    resolved_name = class_name

    # Sınıf adını bul (opsiyonel)
    if not resolved_name:
        if db:
            for tbl in ("classes", "classrooms"):
                try:
                    c_res = db.table(tbl).select("name").eq("id", class_id).execute()
                    if c_res.data and len(c_res.data) > 0:
                        resolved_name = c_res.data[0].get("name")
                        break
                except Exception:
                    pass
        if not resolved_name:
            mem_cls = next((c for c in IN_MEMORY_CLASSES if c.get("id") == class_id), None)
            resolved_name = mem_cls.get("name") if mem_cls else "Canlı Ders Odası"

    # 1. Mevcut canlı oturumu DB ve bellekte kontrol et
    existing_live = None
    if db:
        try:
            res = db.table("class_sessions").select("*").eq("class_id", class_id).eq("status", "live").execute()
            if res.data and len(res.data) > 0:
                existing_live = res.data[0]
        except Exception as e:
            print(f"[DB Start Live Select Error]: {e}")

    if not existing_live:
        existing_live = next(
            (s for s in IN_MEMORY_CLASS_SESSIONS if s.get("class_id") == class_id and s.get("status") == "live"),
            None,
        )

    if existing_live:
        class_invite_slug = _resolve_class_invite_slug(class_id, db=db)
        join_code = class_invite_slug or existing_live.get("join_code") or generate_invite_slug(db=db)
        if existing_live.get("join_code") != join_code:
            existing_live["join_code"] = join_code
            if db:
                try:
                    db.table("class_sessions").update({"join_code": join_code}).eq("id", existing_live["id"]).execute()
                except Exception:
                    pass
        return {
            "success": True,
            "session_id": existing_live["id"],
            "class_id": class_id,
            "class_name": resolved_name,
            "status": "live",
            "invite_slug": join_code,
            "join_code": join_code,
            "started_at": existing_live.get("started_at") or now_iso,
            "already_live": True,
        }

    # 2. Yeni canlı oturum oluştur (sınıfın tek canonical invite_slug kodu ve zorunlu title sütunu ile)
    session_id = str(uuid.uuid4())
    join_code = _resolve_class_invite_slug(class_id, db=db) or generate_invite_slug(db=db)
    live_title = str(resolved_name or "").strip() or "Canlı Ders Oturumu"
    db_session = {
        "id": session_id,
        "class_id": class_id,
        "title": live_title,
        "description": "",
        "scheduled_at": now_iso,
        "duration_minutes": 60,
        "status": "live",
        "created_at": now_iso,
    }
    IN_MEMORY_CLASS_SESSIONS.insert(0, {**db_session, "session_date_utc": now_iso, "join_code": join_code, "started_at": now_iso})

    if db:
        try:
            db.table("class_sessions").insert(db_session).execute()
        except Exception as e:
            print(f"[DB Start Live Insert Fallback]: {_format_supabase_error(e)}")
            try:
                db.table("class_sessions").insert({
                    "class_id": class_id,
                    "title": live_title,
                    "scheduled_at": now_iso,
                    "duration_minutes": 60,
                    "status": "live",
                }).execute()
            except Exception as e2:
                print(f"[DB Start Live Insert Error]: {_format_supabase_error(e2)}")

    return {
        "success": True,
        "session_id": session_id,
        "class_id": class_id,
        "class_name": resolved_name,
        "status": "live",
        "invite_slug": join_code,
        "join_code": join_code,
        "started_at": now_iso,
        "already_live": False,
    }


def start_session_by_id(session_id: str, db=None) -> Optional[Dict[str, Any]]:
    """
    Eğitmen planlı oturumu başlattığında class_sessions kaydının status='live' olmasını sağlar.
    """
    session_record = None
    if db:
        try:
            res = db.table("class_sessions").select("*").eq("id", session_id).execute()
            if res.data and len(res.data) > 0:
                session_record = res.data[0]
        except Exception as e:
            print(f"[DB Start Session Select Error]: {e}")

    if not session_record:
        session_record = next((s for s in IN_MEMORY_CLASS_SESSIONS if s.get("id") == session_id), None)

    if not session_record:
        return None

    now_iso = datetime.now(timezone.utc).isoformat()
    started_at = session_record.get("started_at") or now_iso
    class_id = session_record.get("class_id") or ""
    join_code = _resolve_class_invite_slug(class_id, db=db) or session_record.get("join_code") or generate_invite_slug(db=db)

    session_record["status"] = "live"
    session_record["started_at"] = started_at
    session_record["join_code"] = join_code

    for mem_s in IN_MEMORY_CLASS_SESSIONS:
        if mem_s.get("id") == session_id:
            mem_s["status"] = "live"
            mem_s["started_at"] = started_at
            mem_s["join_code"] = join_code

    if db:
        try:
            db.table("class_sessions").update({
                "status": "live",
            }).eq("id", session_id).execute()
        except Exception as e:
            print(f"[DB Start Session Update Error]: {e}")

    class_name = "Canlı Ders Odası"
    mem_cls = next((c for c in IN_MEMORY_CLASSES_V2 if c.get("id") == class_id), None)
    if mem_cls and mem_cls.get("name"):
        class_name = mem_cls["name"]
    elif db and class_id:
        try:
            c_res = db.table("classes").select("name").eq("id", class_id).limit(1).execute()
            if c_res.data and c_res.data[0].get("name"):
                class_name = c_res.data[0]["name"]
        except Exception:
            pass

    return {
        "success": True,
        "session_id": session_id,
        "class_id": class_id,
        "class_name": class_name,
        "status": "live",
        "invite_slug": join_code,
        "join_code": join_code,
        "started_at": started_at,
    }


def complete_session(
    session_id: str,
    duration_minutes: Optional[int] = None,
    notes: Optional[str] = None,
    db=None,
) -> Optional[Dict[str, Any]]:
    """
    Eğitmen dersi bitirdiğinde status='completed' ve ended_at=NOW() yapar.
    Otomatik AI özeti veya SM-2 kartı üretilmez.
    """
    session_record = None
    if db:
        try:
            res = db.table("class_sessions").select("*").eq("id", session_id).execute()
            if res.data and len(res.data) > 0:
                session_record = res.data[0]
        except Exception as e:
            print(f"[DB Complete Session Select Error]: {e}")

    if not session_record:
        session_record = next((s for s in IN_MEMORY_CLASS_SESSIONS if s.get("id") == session_id), None)

    if not session_record:
        return None

    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.isoformat()

    computed_duration = duration_minutes
    if computed_duration is None and session_record.get("started_at"):
        try:
            started_dt = datetime.fromisoformat(str(session_record["started_at"]).replace("Z", "+00:00"))
            elapsed_mins = max(1, int(round((now_dt - started_dt).total_seconds() / 60)))
            computed_duration = elapsed_mins
        except Exception:
            computed_duration = session_record.get("duration_minutes", 60)

    session_record["status"] = "completed"
    session_record["ended_at"] = now_iso
    if computed_duration is not None:
        session_record["duration_minutes"] = computed_duration
    if notes is not None:
        session_record["notes"] = notes

    # Bellek içi kopyayı da senkron tut
    for mem_s in IN_MEMORY_CLASS_SESSIONS:
        if mem_s.get("id") == session_id:
            mem_s["status"] = "completed"
            mem_s["ended_at"] = now_iso
            if computed_duration is not None:
                mem_s["duration_minutes"] = computed_duration
            if notes is not None:
                mem_s["notes"] = notes

    update_payload: Dict[str, Any] = {
        "status": "completed",
        "ended_at": now_iso,
    }
    if computed_duration is not None:
        update_payload["duration_minutes"] = computed_duration

    if db:
        try:
            db.table("class_sessions").update(update_payload).eq("id", session_id).execute()
        except Exception as e:
            print(f"[DB Complete Session Update Error]: {e}")

    return {
        "success": True,
        "session_id": session_id,
        "class_id": session_record.get("class_id"),
        "status": "completed",
        "ended_at": now_iso,
        "duration_minutes": computed_duration or session_record.get("duration_minutes", 60),
    }


def send_material_to_class(
    teacher_id: str,
    class_id: str,
    subject: str,
    message_body: str,
    attachment_url: Optional[str] = None,
    db=None
) -> Dict[str, Any]:
    """
    Sadece öğretmenin manuel isteğiyle çalışır; ilgili sınıftaki katılımcıların listesini çeker,
    gönderim kaydını döner.
    """
    attendees = []
    if db:
        try:
            res = db.table("session_attendees").select("user_id").eq("class_id", class_id).execute()
            if res.data:
                attendees = res.data
        except Exception as e:
            print(f"[DB Send Material Attendees Error]: {e}")

    if not attendees:
        attendees = [a for a in IN_MEMORY_SESSION_ATTENDEES if a.get("class_id") == class_id]

    if not attendees and db:
        try:
            m_res = db.table("class_members").select("user_id").eq("class_id", class_id).execute()
            if m_res.data:
                attendees = m_res.data
        except Exception:
            pass

    unique_students = list({a["user_id"] for a in attendees if a.get("user_id")})
    sent_count = len(unique_students)
    delivery_id = str(uuid.uuid4())
    now_iso = datetime.now(timezone.utc).isoformat()

    delivery_record = {
        "id": delivery_id,
        "teacher_id": teacher_id,
        "class_id": class_id,
        "subject": subject.strip(),
        "message_body": message_body.strip(),
        "attachment_url": attachment_url,
        "sent_count": sent_count,
        "status": "delivered",
        "created_at": now_iso
    }

    if db:
        try:
            db.table("material_deliveries").insert(delivery_record).execute()
        except Exception as e:
            print(f"[DB Material Deliveries Insert Error]: {e}")

    IN_MEMORY_MATERIAL_DELIVERIES.append(delivery_record)

    return {
        "sent_count": sent_count,
        "status": "delivered",
        "subject": subject.strip(),
        "delivered_at": now_iso
    }




