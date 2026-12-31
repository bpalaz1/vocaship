"""
API v1 Router endpoints.
"""
from fastapi import APIRouter
from app.core.config import settings
from app.core.database import get_db, get_supabase_key_diagnostics
from app.schemas import HealthCheck
from app.api.v1.endpoints.ai import router as ai_router
from app.api.v1.endpoints.importer import router as importer_router
from app.api.v1.endpoints.study import router as study_router
from app.api.v1.endpoints.decks import router as decks_router
from app.api.v1.endpoints.folders import router as folders_router
from app.api.v1.endpoints.share import router as share_router
from app.api.v1.endpoints.gamification import router as gamification_router
from app.api.v1.endpoints.classroom import router as classroom_router
from app.api.v1.endpoints.cards import router as cards_router
from app.api.v1.endpoints.speaking import router as speaking_router
from app.api.v1.endpoints.career_hubs import router as career_hubs_router
from app.api.v1.endpoints.auth import router as auth_router
from app.api.v1.endpoints.avatar import router as avatar_router
from app.api.v1.endpoints.translate import router as translate_router
from app.api.v1.endpoints.tts import router as tts_router
from app.api.v1.endpoints.payments import router as payments_router
from app.api.v1.endpoints.wallet import router as wallet_router
from app.api.v1.endpoints.writing import router as writing_router
from app.api.v1.endpoints.admin import router as admin_router
from app.api.v1.endpoints.events import router as events_router
from app.api.v1.endpoints.referrals import router as referrals_router
from app.api.v1.endpoints.reports import router as reports_router, admin_reports_router

router = APIRouter()

router.include_router(auth_router, prefix="/auth", tags=["Authentication"])
router.include_router(payments_router, prefix="/payments", tags=["Payments & Payouts"])
router.include_router(wallet_router, prefix="/wallet", tags=["Prepaid Wallet"])
router.include_router(referrals_router, prefix="/referrals", tags=["Referrals & Commissions"])
router.include_router(admin_router, prefix="/admin", tags=["Admin & Telemetry"])
router.include_router(admin_reports_router, prefix="/admin", tags=["Admin & Moderation"])
router.include_router(reports_router, prefix="/reports", tags=["Moderation Reports"])

router.include_router(ai_router, prefix="/ai", tags=["AI Flashcards"])
router.include_router(ai_router, prefix="/dictionary", tags=["Dictionary & Instant Lookup"])
router.include_router(importer_router, prefix="/import", tags=["Importer"])
router.include_router(study_router, prefix="/study", tags=["Study & SM-2"])
router.include_router(cards_router, prefix="/cards", tags=["Cards & Weak-Spot Hunter"])
router.include_router(decks_router, prefix="/decks", tags=["Decks"])
router.include_router(folders_router, prefix="/folders", tags=["Folders"])
router.include_router(share_router, tags=["Share & Classroom Code"])
router.include_router(gamification_router, prefix="/gamification", tags=["Gamification & XP"])
router.include_router(classroom_router, prefix="/classroom", tags=["Classroom & Teacher"])
router.include_router(events_router, prefix="/events", tags=["Events & Clubs"])
router.include_router(avatar_router, prefix="/avatar", tags=["Avatar Studio"])
router.include_router(translate_router, prefix="/translate", tags=["Live Translator"])
router.include_router(writing_router, prefix="/writing", tags=["Writing Studio"])
router.include_router(career_hubs_router, tags=["Specialized Career Hubs"])


@router.get("/health", response_model=HealthCheck, tags=["Health"])
def health_check():
    db_connected = False
    try:
        db = get_db()
        db.table("users").select("*", count="exact").execute()
        db_connected = True
    except Exception:
        db_connected = False

    diag = get_supabase_key_diagnostics()
    return HealthCheck(
        status="healthy",
        project_name=settings.PROJECT_NAME,
        api_version="v1",
        database_connected=db_connected,
        supabase_key_source=diag["supabase_key_source"],
        supabase_key_prefix=diag["supabase_key_prefix"],
    )