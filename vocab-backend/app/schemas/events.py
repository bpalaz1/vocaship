from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field, field_validator


ALLOWED_EVENT_TOPIC_TAGS = (
    "general",
    "gaming",
    "stories",
    "art",
    "music",
    "sports",
    "movies",
    "travel",
    "cooking",
    "nature",
    "science",
    "exam",
)

_TOPIC_TAG_ALIASES = {
    "all": "general",
    "games": "gaming",
    "books": "stories",
    "exams": "exam",
}


def canonicalize_topic_tag(value: Any) -> str:
    clean = str(value or "general").strip().lower()
    clean = _TOPIC_TAG_ALIASES.get(clean, clean)
    if clean in ALLOWED_EVENT_TOPIC_TAGS:
        return clean
    return "general"


_DB_CEFR_MAP: Dict[str, str] = {
    "a1": "A1-A2",
    "a2": "A1-A2",
    "a1-a2": "A1-A2",
    "a1/a2": "A1-A2",
    "a1 - a2": "A1-A2",
    "beginner": "A1-A2",
    "başlangıç": "A1-A2",
    "baslangic": "A1-A2",
    "b1": "B1-B2",
    "b2": "B1-B2",
    "b1-b2": "B1-B2",
    "b1/b2": "B1-B2",
    "b1 - b2": "B1-B2",
    "intermediate": "B1-B2",
    "orta": "B1-B2",
    "c1": "C1-C2",
    "c2": "C1-C2",
    "c1-c2": "C1-C2",
    "c1/c2": "C1-C2",
    "c1 - c2": "C1-C2",
    "advanced": "C1-C2",
    "ileri": "C1-C2",
    "all": "ALL",
    "any": "ALL",
    "all level": "ALL",
    "all levels": "ALL",
    "tüm seviyeler": "ALL",
    "tum seviyeler": "ALL",
    "k-12": "ALL",
    "k12": "ALL",
    "university": "ALL",
    "üniversite": "ALL",
    "universite": "ALL",
}


def normalize_event_cefr_level(value: Any) -> str:
    """Normalizes CEFR or audience level labels to DB events_cefr_level_check values."""
    clean = str(value or "").strip().lower()
    if not clean:
        return "ALL"
    return _DB_CEFR_MAP.get(clean, "ALL")


class EventCreateRequest(BaseModel):
    host_id: str = Field(..., min_length=1, description="Etkinliği oluşturan PRO kullanıcının kimliği")
    title: str = Field(..., min_length=10, max_length=120, description="Kulüp / etkinlik başlığı (10-120 karakter)")
    description: str = Field(
        ...,
        min_length=30,
        max_length=600,
        description="Kısa kulüp açıklaması / amacı (30-600 karakter)",
    )
    club_type: Literal["speaking", "reading", "writing", "custom"] = Field(
        ..., description="Kulüp türü: speaking, reading, writing veya custom"
    )
    custom_club_type: Optional[str] = Field(
        default=None,
        max_length=40,
        description="club_type == 'custom' olduğunda özel kulüp türü adı (ör. Math Club)",
    )
    subject_category: Optional[str] = Field(
        default=None,
        max_length=60,
        description="Opsiyonel konu kategorisi (ör. Math & Science, Exam Prep, Tech & Coding)",
    )
    target_lang: str = Field(
        default="EN",
        min_length=2,
        max_length=16,
        description="Kulüp hedef dil kodu (TR, EN, DE, ES, FR, IT, RU)",
    )
    cefr_level: Optional[str] = Field(
        default="ALL",
        max_length=32,
        description="CEFR seviye aralığı (A1-A2, B1-B2, C1-C2, ALL) veya custom kulüp seviyesi (All Levels, Beginner, Intermediate, Advanced, K-12, University)",
    )
    age_group: Literal["kids", "teens", "adults", "all"] = Field(
        default="all", description="Hedef yaş grubu: all | kids | teens | adults"
    )
    topic_tag: Literal[
        "general",
        "gaming",
        "stories",
        "art",
        "music",
        "sports",
        "movies",
        "travel",
        "cooking",
        "nature",
        "science",
        "exam",
    ] = Field(
        default="general", description="Kulüp hobi / konu etiketi"
    )
    topic_tags: List[str] = Field(
        default_factory=list, description="Opsiyonel ek konu / hobi etiketleri (geriye uyumluluk)"
    )
    scheduled_at: datetime = Field(..., description="ISO 8601 UTC planlanan başlangıç zamanı")
    duration_minutes: int = Field(default=45, ge=1, description="Etkinlik süresi (15-60 dakika)")
    is_recurring: bool = Field(default=False, description="Her hafta aynı gün ve saatte otomatik tekrarla")
    max_participants: int = Field(default=12, ge=2, le=20, description="Maksimum konuşmacı kapasitesi (2-20)")
    discussion_prompts: List[str] = Field(
        ..., min_length=3, description="En az 3 tartışma / etkinlik sorusu"
    )
    reading_text: Optional[str] = Field(default=None, description="Opsiyonel okuma metni")
    target_vocabulary: List[Dict[str, Any]] = Field(
        default_factory=list, description="Opsiyonel hedef kelime listesi"
    )
    is_paid: Optional[bool] = Field(default=None, description="Ücretli kulüp bayrağı (False ise ücret 0 kabul edilir)")
    price: float = Field(default=0.0, ge=0.0, description="Etkinlik ücreti (varsayılan 0)")
    currency: Literal["TRY", "USD", "EUR"] = Field(default="TRY", description="Para birimi: TRY, USD veya EUR")
    linked_class_id: Optional[str] = Field(
        default=None, description="Varsa bağlantılı özel sınıf kimliği"
    )
    ui_lang: Optional[str] = Field(
        default="en",
        max_length=10,
        description="Aktif arayüz dili (tr, en, de, es, fr, it, ru) — moderasyon uyarı dili için kullanılır",
    )

    @field_validator("ui_lang", mode="before")
    @classmethod
    def normalize_ui_lang(cls, value: Any) -> str:
        raw = str(value or "en").strip().lower().split("-")[0].split("_")[0]
        if raw in ("tr", "en", "de", "es", "fr", "it", "ru"):
            return raw
        return "en"

    @field_validator("host_id")
    @classmethod
    def validate_host_id(cls, value: str) -> str:
        clean = value.strip()
        if not clean or clean.lower() in ("none", "null", "undefined"):
            raise ValueError("Geçerli bir host_id zorunludur.")
        return clean

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str) -> str:
        clean = value.strip()
        if len(clean) < 10 or len(clean) > 120:
            raise ValueError("Etkinlik başlığı 10 ile 120 karakter arasında olmalıdır.")
        return clean

    @field_validator("description")
    @classmethod
    def validate_description(cls, value: str) -> str:
        clean = value.strip()
        if len(clean) < 30 or len(clean) > 600:
            raise ValueError("Kulüp açıklaması en az 30, en fazla 600 karakter olmalıdır.")
        return clean

    @field_validator("currency", mode="before")
    @classmethod
    def normalize_currency(cls, value: Any) -> str:
        clean = str(value or "TRY").strip().upper()
        if clean not in ("TRY", "USD", "EUR"):
            raise ValueError("Para birimi TRY, USD veya EUR olmalıdır.")
        return clean

    @field_validator("custom_club_type", mode="before")
    @classmethod
    def normalize_custom_club_type(cls, value: Any) -> Optional[str]:
        if value is None:
            return None
        clean = str(value).strip()
        if not clean:
            return None
        return clean[:40]

    @field_validator("subject_category", mode="before")
    @classmethod
    def normalize_subject_category(cls, value: Any) -> Optional[str]:
        if value is None:
            return None
        clean = str(value).strip()
        if not clean:
            return None
        return clean[:60]

    @field_validator("cefr_level", mode="before")
    @classmethod
    def normalize_cefr_level(cls, value: Any) -> str:
        return normalize_event_cefr_level(value)

    @field_validator("target_lang")
    @classmethod
    def validate_target_lang(cls, value: str) -> str:
        clean = (value or "EN").strip().upper()
        return clean or "EN"

    @field_validator("scheduled_at")
    @classmethod
    def normalize_scheduled_at_utc(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)

    @field_validator("age_group", mode="before")
    @classmethod
    def normalize_age_group(cls, value: Any) -> str:
        clean = str(value or "all").strip().lower()
        if clean not in ("kids", "teens", "adults", "all"):
            return "all"
        return clean

    @field_validator("topic_tag", mode="before")
    @classmethod
    def normalize_topic_tag(cls, value: Any) -> str:
        return canonicalize_topic_tag(value)

    @field_validator("topic_tags", mode="before")
    @classmethod
    def validate_topic_tags(cls, value: Any) -> List[str]:
        if value is None:
            return []
        if isinstance(value, str):
            raw_list = [part.strip() for part in value.split(",") if part.strip()]
        elif isinstance(value, (list, tuple, set)):
            raw_list = [str(item or "").strip() for item in value]
        else:
            return []
        cleaned: List[str] = []
        seen = set()
        for tag in raw_list:
            slug = canonicalize_topic_tag(tag)
            if slug != "general" and slug not in seen:
                seen.add(slug)
                cleaned.append(slug)
        if len(cleaned) > 3:
            raise ValueError("En fazla 3 konu/hobi etiketi seçebilirsiniz.")
        return cleaned

    @field_validator("discussion_prompts")
    @classmethod
    def validate_discussion_prompts(cls, prompts: List[str]) -> List[str]:
        cleaned = [str(p).strip() for p in (prompts or []) if str(p or "").strip()]
        if len(cleaned) < 3:
            raise ValueError("En az 3 geçerli tartışma sorusu (discussion_prompts) girilmelidir.")
        too_short = [idx + 1 for idx, p in enumerate(cleaned) if len(p) < 10]
        if too_short:
            raise ValueError(
                f"Her konuşma sorusu en az 10 karakter olmalıdır (kısa maddeler: {', '.join(map(str, too_short))})."
            )
        return cleaned


class EventRegisterRequest(BaseModel):
    user_id: str = Field(..., min_length=1, description="Kayıt olacak kullanıcının kimliği")

    @field_validator("user_id")
    @classmethod
    def validate_user_id(cls, value: str) -> str:
        clean = value.strip()
        if not clean or clean.lower() in ("none", "null", "undefined"):
            raise ValueError("Geçerli bir user_id zorunludur.")
        return clean


class EventReportRequest(BaseModel):
    user_id: str = Field(..., min_length=1, description="Şikayeti bildiren kullanıcının kimliği")
    reason: Optional[str] = Field(default=None, max_length=500, description="Opsiyonel şikayet nedeni")

    @field_validator("user_id")
    @classmethod
    def validate_user_id(cls, value: str) -> str:
        clean = value.strip()
        if not clean or clean.lower() in ("none", "null", "undefined"):
            raise ValueError("Geçerli bir user_id zorunludur.")
        return clean


class EventActionRequest(BaseModel):
    host_id: Optional[str] = Field(
        default=None, description="Opsiyonel organizatör kimlik doğrulaması"
    )
    user_id: Optional[str] = Field(
        default=None, description="Opsiyonel kullanıcı/organizatör kimlik doğrulaması"
    )


class EventLiveKitTokenRequest(BaseModel):
    user_id: str = Field(..., min_length=1, description="Canlı kulüp odasına bağlanacak kullanıcının kimliği")

    @field_validator("user_id")
    @classmethod
    def validate_user_id(cls, value: str) -> str:
        clean = value.strip()
        if not clean or clean.lower() in ("none", "null", "undefined"):
            raise ValueError("Geçerli bir user_id zorunludur.")
        return clean


class EventRateRequest(BaseModel):
    user_id: str = Field(..., min_length=1, description="Puan veren katılımcının kimliği")
    rating: int = Field(..., ge=1, le=5, description="1 ile 5 arası organizatör yıldız puanı")
    tags: List[str] = Field(default_factory=list, description="Anonim pozitif geri bildirim etiketleri")
    ui_lang: Optional[str] = Field(default="tr", description="Hata mesajı dili (tr/en vb.)")

    @field_validator("user_id")
    @classmethod
    def validate_user_id(cls, value: str) -> str:
        clean = value.strip()
        if not clean or clean.lower() in ("none", "null", "undefined"):
            raise ValueError("Geçerli bir user_id zorunludur.")
        return clean


class EventImportVocabRequest(BaseModel):
    user_id: str = Field(..., min_length=1, description="Kelimeleri destesine aktaracak kullanıcının kimliği")
    deck_id: Optional[str] = Field(
        default=None, description="Hedef deste kimliği (boşsa 'Kulüp: {event.title}' adıyla yeni deste açılır)"
    )
    words: List[Dict[str, Any]] = Field(
        ..., min_length=1, description="Aktarılacak kelimeler ([{term, definition, example}])"
    )

    @field_validator("user_id")
    @classmethod
    def validate_user_id(cls, value: str) -> str:
        clean = value.strip()
        if not clean or clean.lower() in ("none", "null", "undefined"):
            raise ValueError("Geçerli bir user_id zorunludur.")
        return clean


class EventCheckoutRequest(BaseModel):
    user_id: str = Field(..., min_length=1, description="Bilet satın alacak katılımcının kimliği")
    confirm_sandbox: bool = Field(
        default=True,
        description="Sandbox modunda ödemeyi test onayıyla event_attendees.payment_status='paid' olarak işler",
    )

    @field_validator("user_id")
    @classmethod
    def validate_user_id(cls, value: str) -> str:
        clean = value.strip()
        if not clean or clean.lower() in ("none", "null", "undefined"):
            raise ValueError("Geçerli bir user_id zorunludur.")
        return clean


class EventPromoteRequest(BaseModel):
    host_id: str = Field(..., min_length=1, description="Yetki değişimini yapan organizatörün kimliği")
    target_user_id: str = Field(..., min_length=1, description="Rolü güncellenecek katılımcının kimliği")
    new_role: Literal["speaker", "listener"] = Field(
        ..., description="Yeni rol: speaker veya listener"
    )

    @field_validator("host_id", "target_user_id")
    @classmethod
    def validate_promote_ids(cls, value: str) -> str:
        clean = value.strip()
        if not clean or clean.lower() in ("none", "null", "undefined"):
            raise ValueError("Geçerli bir kullanıcı kimliği zorunludur.")
        return clean


class EventKickRequest(BaseModel):
    host_id: str = Field(..., min_length=1, description="Katılımcıyı odadan çıkaran organizatörün kimliği")
    target_user_id: str = Field(..., min_length=1, description="Odadan çıkarılıp kalıcı yasaklanacak kullanıcının kimliği")

    @field_validator("host_id", "target_user_id")
    @classmethod
    def validate_kick_ids(cls, value: str) -> str:
        clean = value.strip()
        if not clean or clean.lower() in ("none", "null", "undefined"):
            raise ValueError("Geçerli bir kullanıcı kimliği zorunludur.")
        return clean
