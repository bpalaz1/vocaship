from typing import Optional, List, Dict, Any, Literal
from pydantic import BaseModel, Field, model_validator

# =========================================================================
# FAZ 6: SINIF YÖNETİMİ & EĞİTMEN PORTALI ŞEMALARI
# =========================================================================

class ClassroomCreateRequest(BaseModel):
    name: str = Field(..., description="Sınıf Adı (örn: C1 Business English)")
    grade_level: str = Field(default="Intermediate", description="Seviye (Elementary, Intermediate, Advanced, C1 Pro)")

class ClassroomResponse(BaseModel):
    id: str
    name: str
    code: str = Field(..., description="Benzersiz sınıf katılım kodu, örn: CLS-7K9W")
    student_count: int = 0
    grade_level: Optional[str] = "Intermediate"
    created_at: Optional[str] = None
    teacher_id: Optional[str] = None
    teacher_name: Optional[str] = None
    invite_slug: Optional[str] = None
    pin: Optional[str] = None
    price: float = 0.0
    monthly_price: float = 0.0
    currency: str = "TRY"
    billing_model: str = "free"
    schedule_type: str = "one_time"
    duration_minutes: int = 60
    total_sessions: int = 0
    completed_sessions: int = 0
    attended_sessions: int = 0
    missed_sessions: int = 0
    expired_sessions: int = 0
    overdue_sessions: int = 0
    active_sessions: int = 0
    next_session_at: Optional[str] = None
    next_session_status: Optional[str] = None
    is_overdue: bool = False
    is_live: bool = False
    is_archived: bool = False
    is_fully_completed: bool = False
    archive_status: Optional[str] = None
    user_role: str = "teacher"

class AssignmentExtractRequest(BaseModel):
    content: Optional[str] = Field(default="", description="Öğretmenin yapıştırdığı metin")
    text: Optional[str] = Field(default=None, description="Alternatif metin parametresi")
    level: Optional[str] = Field(default="Intermediate", description="Elementary, Intermediate, Advanced")

class AssignmentExtractResponse(BaseModel):
    title: Optional[str] = "Yeni Okuma Parçası"
    topic: Optional[str] = "Genel"
    target_words: List[Dict[str, Any]] = []
    questions: List[Dict[str, Any]] = []

class AssignmentCreateRequest(BaseModel):
    classroom_id: str = Field(..., description="Ödevin bağlanacağı sınıf ID'si veya kodu")
    title: str = Field(..., description="Ödev Başlığı")
    story_content: Optional[str] = Field(default=None, description="Okuma parçası metni")
    target_words: List[Dict[str, Any]] = Field(default=[], description="Hedef kelimeler")
    questions: List[Dict[str, Any]] = Field(default=[], description="Çoktan seçmeli sorular")
    due_date: Optional[str] = Field(default=None, description="Son teslim tarihi (örn: Bu Cuma, 18:00)")

class AssignmentResponse(BaseModel):
    id: str
    classroom_id: str
    class_code: Optional[str] = None
    title: str
    story_content: Optional[str] = None
    target_words: List[Dict[str, Any]] = []
    questions: List[Dict[str, Any]] = []
    due_date: Optional[str] = None
    created_at: Optional[str] = None
    completed_percent: Optional[int] = 0

# =========================================================================
# GERİYE DÖNÜK UYUMLULUK ŞEMALARI
# =========================================================================

class ExtractRequest(BaseModel):
    text: str = Field(..., description="Öğretmenin yapıştırdığı okuma metni")
    level: Optional[str] = Field(default="Intermediate", description="Elementary, Intermediate, Advanced")

class TargetWordItem(BaseModel):
    word: str
    phonetic: Optional[str] = ""
    meaning: str
    example: Optional[str] = ""

class QuestionItem(BaseModel):
    question: str
    options: List[str]
    correct_answer_index: int
    explanation: Optional[str] = ""

class ExtractResponse(BaseModel):
    title: Optional[str] = "Yeni Okuma Parçası"
    topic: Optional[str] = "Genel"
    target_vocabulary: List[Dict[str, Any]] = []
    comprehension_questions: List[Dict[str, Any]] = []

class TeacherStoryCreateRequest(BaseModel):
    title: str = Field(..., description="Hikaye / Okuma parçası başlığı")
    level: str = Field(default="Intermediate", description="Elementary, Intermediate, Advanced")
    content: str = Field(..., description="İngilizce okuma parçası metni")
    topic: Optional[str] = Field(default="Genel", description="Metin konusu")
    target_vocabulary: List[Dict[str, Any]] = Field(default=[], description="Hedef kelimeler")
    comprehension_questions: List[Dict[str, Any]] = Field(default=[], description="3 adet anlama sorusu")
    visibility: str = Field(default="class_only", description="class_only veya public")
    class_code: Optional[str] = Field(default=None, description="Sınıf kodu")

class TeacherStoryResponse(BaseModel):
    id: str
    title: str
    level: str
    content: str
    topic: str
    target_vocabulary: List[Dict[str, Any]] = []
    comprehension_questions: List[Dict[str, Any]] = []
    status: str = "pending"  # "pending" | "approved"
    visibility: str = "class_only"
    share_code: Optional[str] = None
    created_at: str

# =========================================================================
# 5. CANLI YARIŞMA PODYUM VE ADİL ÖDÜL MOTORU ŞEMALARI
# =========================================================================

class GameRewardClaimRequest(BaseModel):
    session_id: str = Field(..., description="Yarışma / Oturum Benzersiz Kimliği (örn: room-10a-xxxx)")
    user_id: Optional[str] = Field(default=None, description="Kullanıcı Kimliği")
    rank: int = Field(..., description="Kullanıcının yarışma derecesi (1, 2, 3...)")
    game_mode: Optional[str] = Field(default="live_arena", description="Oyun modu")

class GameRewardClaimResponse(BaseModel):
    success: bool
    session_id: str
    user_id: str
    rank: int
    awarded_xp: int
    awarded_gold: int
    awarded_key: Optional[str] = None
    key_name: Optional[str] = None
    new_total_xp: int
    new_coins: int
    message: str
    already_claimed: bool = False

# =========================================================================
# 6. KOLEKTİF İNTERAKTİF HİKAYE DOKUMA MOTORU (FAZ 6)
# =========================================================================

class StoryWeaveRequest(BaseModel):
    target_words: List[str] = Field(default=[], description="Hikayede yedirilmesi istenen hedef kelimeler")
    story_history: List[str] = Field(default=[], description="Şu ana kadar dokunan hikaye paragrafları")
    selected_choice: Optional[str] = Field(default=None, description="Sınıfın seçtiği son olay örgüsü hamlesi")
    grade_level: Optional[str] = Field(default="B1-B2", description="Dil seviyesi (A2, B1, B2, C1)")

class StoryWeaveResponse(BaseModel):
    next_segment: str = Field(..., description="Yeni oluşturulan 2-4 cümlelik hikaye parçası (hedef kelimeler **bold**)")
    used_words: List[str] = Field(default=[], description="Bu parçada kullanılan hedef kelimeler")
    choices: List[str] = Field(default=[], description="Sınıfın oylayacağı 3 alternatif olay örgüsü seçeneği")


# =========================================================================
# 7. AKILLI TAHTA DERS SONU YAPAY ZEKÂ ANALİZ ŞEMALARI (GEMINI 2.5 FLASH)
# =========================================================================

class BoardKeyTerm(BaseModel):
    word: str = Field(..., description="İngilizce terim")
    turkish: str = Field(..., description="Türkçe karşılığı")
    phonetic: Optional[str] = Field(default="", description="Fonetik telaffuz (IPA)")
    example: Optional[str] = Field(default="", description="Örnek cümle")

class BoardQuizQuestion(BaseModel):
    question: str = Field(..., description="Soru metni")
    options: List[str] = Field(..., description="4 şık (A, B, C, D)")
    correct_index: int = Field(default=0, description="Doğru şık indeksi (0-3)")
    explanation: Optional[str] = Field(default="", description="Pedagojik açıklama")

class BoardSummaryRequest(BaseModel):
    class_id: str = Field(default="cls-1", description="Sınıf ID'si veya kodu")
    transcript: str = Field(default="", description="Ders boyunca konuşulan yerel transkript (Zero-Audio)")
    pdf_text_context: Optional[str] = Field(default=None, description="PDF veya materyal bağlamı")
    highlighted_words: List[str] = Field(default=[], description="Tahtada vurgulanan kelimeler")

class BoardSummaryResponse(BaseModel):
    class_id: str
    title: str = Field(..., description="Ders Başlığı")
    summary_points: List[str] = Field(..., description="3-4 Maddelik Hap Yönetici Özeti")
    key_terms: List[BoardKeyTerm] = Field(..., description="Vurgulanan 5 Kritik Terim ve Türkçe Anlamları")
    quiz_questions: List[BoardQuizQuestion] = Field(..., description="3 Hızlı Anlama Sorusu")
    created_at: Optional[str] = None


# =========================================================================
# FAZ 2: TEKİL KULLANICI SINIF, BİLET, UTC TAKVİM & IBAN PROFİLİ ŞEMALARI
# =========================================================================

class PayoutProfileUpsert(BaseModel):
    user_id: str = Field(..., description="Kullanıcı benzersiz ID'si")
    country: Optional[str] = Field(default=None, description="Geri uyumlu bölge ('TR' | 'GLOBAL')")
    country_code: Optional[str] = Field(
        default=None,
        description="'TR', 'INTL' veya 2 harfli ISO ülke kodu (varsayılan 'TR')",
    )
    payout_method: Optional[Literal["tr_iban", "intl_bank", "wise_payoneer"]] = Field(
        default=None,
        description="'tr_iban' | 'intl_bank' | 'wise_payoneer'",
    )
    full_name: Optional[str] = Field(default=None, description="Hesap sahibi Ad Soyad")
    legal_full_name: Optional[str] = Field(default=None, description="Yasal Ad Soyad / Unvan")
    identity_number: Optional[str] = Field(
        default=None,
        description="Yalnızca TR için zorunlu TCKN (11) / VKN (10); uluslararası için NULL/opsiyonel",
    )
    account_type: Optional[str] = Field(default="individual", description="'individual' | 'company'")
    iban: Optional[str] = Field(default=None, description="Türkiye TR IBAN veya Uluslararası IBAN")
    swift_bic: Optional[str] = Field(
        default=None,
        description="Uluslararası banka hesabı için opsiyonel SWIFT/BIC kodu",
    )
    payout_email: Optional[str] = Field(
        default=None,
        description="Wise / Payoneer / Stripe hesap e-posta adresi",
    )


AML_LIMIT_ERROR_MSG = (
    "Ücretli ders için 0'dan büyük ve izin verilen üst limit içinde bir tutar girin."
)

AML_PRICING_LIMITS: Dict[str, Dict[str, tuple]] = {
    "TRY": {"per_session": (0.01, 7500.0), "monthly": (0.01, 30000.0)},
    "USD": {"per_session": (0.01, 250.0), "monthly": (0.01, 1000.0)},
    "EUR": {"per_session": (0.01, 250.0), "monthly": (0.01, 1000.0)},
}


def validate_aml_pricing_limits(
    billing_model: str,
    currency: str,
    price: float,
    monthly_price: float,
) -> None:
    model = str(billing_model or "free").strip().lower()
    curr = str(currency or "TRY").strip().upper()
    if curr not in AML_PRICING_LIMITS:
        raise ValueError(f"Desteklenmeyen para birimi: {curr}. İzin verilenler: TRY, USD, EUR.")
    if model not in ("free", "per_session", "monthly", "both"):
        raise ValueError("billing_model 'free', 'per_session', 'monthly' veya 'both' olmalıdır.")

    p = float(price or 0.0)
    mp = float(monthly_price or 0.0)

    if model == "free":
        if p != 0.0 or mp != 0.0:
            raise ValueError("Ücretsiz sınıf için tutar 0 olmalıdır.")
        return

    limits = AML_PRICING_LIMITS[curr]
    if model in ("per_session", "both"):
        _, max_p = limits["per_session"]
        if p <= 0.0:
            raise ValueError("Ücretli bilet için 0'dan büyük bir tutar girin.")
        if p > max_p:
            raise ValueError(f"Ders başı ücret izin verilen üst limiti aşamaz (Maks. {int(max_p)} {curr}).")
    if model in ("monthly", "both"):
        _, max_m = limits["monthly"]
        if mp <= 0.0:
            raise ValueError("Ücretli aylık paket için 0'dan büyük bir tutar girin.")
        if mp > max_m:
            raise ValueError(f"Aylık ücret izin verilen üst limiti aşamaz (Maks. {int(max_m)} {curr}).")


class ClassCreateRequest(BaseModel):
    teacher_id: str = Field(..., description="Dersi açan öğretmenin ID'si")
    teacher_name: Optional[str] = Field(default=None, description="Opsiyonel eğitmen adı")
    name: str = Field(..., description="Ders / Sınıf Başlığı")
    title: Optional[str] = Field(default=None, description="Opsiyonel oturum başlığı")
    price: float = Field(default=0.0, description="0 = Ücretsiz, > 0 = Ücretli (Ders başı fiyat)")
    monthly_price: float = Field(default=0.0, description="Aylık tek ödeme fiyatı")
    currency: str = Field(default="TRY", description="'TRY' | 'USD' | 'EUR'")
    schedule_type: str = Field(default="one_time", description="'one_time' | 'recurring'")
    billing_model: str = Field(default="free", description="'free' | 'per_session' | 'monthly' | 'both'")
    billing_type: str = Field(default="one_time", description="'one_time' | 'monthly'")
    schedule_mode: str = Field(default="fixed", description="'fixed' | 'slot_booking'")
    scheduled_dates_utc: List[str] = Field(default=[], description="ISO-8601 UTC tarih-saat listesi (Örn: ['2026-12-05T17:00:00Z'])")
    duration_minutes: int = Field(default=60, description="Ders süresi (dakika)")
    monthly_credits: int = Field(default=0, description="Aylık abonelik kredi hakkı")
    visibility: Literal["public", "invite_only"] = Field(default="invite_only", description="'public' | 'invite_only'")
    category: Literal["speaking", "exam", "business", "reading", "english", "other"] = Field(default="speaking", description="İngilizce oda kategorisi")
    teaching_lang: Optional[str] = Field(default=None, description="Geriye dönük uyumluluk için opsiyonel anlatım dili")
    teaching_language: Optional[str] = Field(default=None, description="Geriye dönük uyumluluk için opsiyonel alan")
    description: Optional[str] = Field(default=None, description="Ders açıklaması")
    target_audience: Optional[str] = Field(default=None, description="Hedef kitle")

    @model_validator(mode="before")
    @classmethod
    def _infer_legacy_billing_model(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        updated = dict(data)
        if "billing_model" not in updated or updated.get("billing_model") is None:
            p = float(updated.get("price") or 0.0)
            mp = float(updated.get("monthly_price") or 0.0)
            btype = str(updated.get("billing_type") or "one_time").strip().lower()
            if p > 0 and mp > 0:
                updated["billing_model"] = "both"
            elif mp > 0 or (p > 0 and btype == "monthly"):
                updated["billing_model"] = "monthly"
                if mp <= 0 and p > 0:
                    updated["monthly_price"] = p
                    updated["price"] = 0.0
            elif p > 0:
                updated["billing_model"] = "per_session"
            else:
                updated["billing_model"] = "free"
        return updated

    @model_validator(mode="after")
    def _validate_aml_limits(self) -> "ClassCreateRequest":
        self.currency = str(self.currency or "TRY").strip().upper()
        self.billing_model = str(self.billing_model or "free").strip().lower()
        validate_aml_pricing_limits(
            billing_model=self.billing_model,
            currency=self.currency,
            price=self.price,
            monthly_price=self.monthly_price,
        )
        return self


class EnrollClassRequest(BaseModel):
    user_id: str = Field(..., description="Kayıt olan kullanıcının ID'si")
    payment_choice: str = Field(default="free", description="'free' | 'per_session' | 'monthly'")
    session_id: Optional[str] = Field(default=None, description="'per_session' veya tek seferlik derslerde hedef oturum ID")


class JoinClassRequest(BaseModel):
    user_id: str = Field(..., description="Katılan kullanıcının ID'si")
    selected_session_id: Optional[str] = Field(default=None, description="Katılmak istediği belirli oturum ID'si")


class SendMaterialRequest(BaseModel):
    teacher_id: str = Field(..., description="Materyali gönderen öğretmenin ID'si")
    class_id: str = Field(..., description="İlgili sınıf ID'si")
    subject: str = Field(..., description="Materyal / E-posta konusu")
    message_body: str = Field(..., description="Mesaj veya ödev açıklaması")
    attachment_url: Optional[str] = Field(default=None, description="Ek dosya veya link URL'i")


# =========================================================================
# FAZ 5: ÖDEME GEÇİDİ, SPLIT PAYMENT VE WEBHOOK ŞEMALARI
# =========================================================================

class CheckoutRequest(BaseModel):
    user_id: str = Field(..., description="Ödemeyi yapan öğrencinin ID'si")
    class_id: str = Field(..., description="Satın alınmak istenen sınıf ID'si")
    session_id: Optional[str] = Field(default=None, description="Opsiyonel belirli seans ID'si")


class WebhookPaymentRequest(BaseModel):
    transaction_id: str = Field(..., description="Ödeme işlemi benzersiz takip numarası")
    status: str = Field(default="success", description="'success' | 'failed'")
    user_id: Optional[str] = Field(default=None, description="Öğrenci ID'si")
    class_id: Optional[str] = Field(default=None, description="Sınıf ID'si")
    session_id: Optional[str] = Field(default=None, description="Seans ID'si")
    amount: Optional[float] = Field(default=None, description="Ödenen tutar")




