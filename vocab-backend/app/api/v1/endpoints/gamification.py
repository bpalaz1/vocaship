from typing import Optional, Dict, Any
from fastapi import APIRouter, status, Query
from app.schemas.gamification import (
    AwardXPRequest,
    UserProfileResponse,
    LeaderboardResponse,
    LeaderboardOptInRequest,
    LeaderboardOptInResponse,
    ShopResponse,
    OpenChestRequest,
    OpenChestResponse,
    MyCharactersResponse,
    SetAvatarRequest,
    UnlockCharacterRequest,
    UnlockCharacterResponse,
)
from app.services.gamification_service import (
    award_xp,
    get_user_profile,
    get_leaderboard,
    get_classroom_leaderboard,
    set_leaderboard_opt_in,
    get_shop_info,
    open_chest,
    get_my_characters,
    set_active_avatar,
    unlock_store_character,
    rollover_weekly_league,
)

router = APIRouter(prefix="", tags=["Gamification, XP & Gacha Shop"])


@router.post("/award-xp", response_model=UserProfileResponse, status_code=status.HTTP_200_OK)
@router.post("/award", response_model=UserProfileResponse, status_code=status.HTTP_200_OK)
async def award_xp_endpoint(payload: AwardXPRequest):
    """
    Kullanıcıya belirli bir eylem için XP ve Altın kazandırır.
    Eylemler:
    - story_completed: +50 XP, +50 🪙
    - quiz_correct: +20 XP, +15 🪙
    - sm2_review: +10 XP, +10 🪙
    - card_added: +5 XP, +5 🪙
    - daily_login: +25 XP, +25 🪙
    - custom: amount alanında belirtilen kadar XP
    """
    profile = award_xp(
        action=payload.get_action(),
        amount=payload.get_amount(),
        user_id=payload.user_id,
        details=payload.details,
    )
    return profile


@router.get("/profile", response_model=UserProfileResponse, status_code=status.HTTP_200_OK)
async def get_profile_endpoint(user_id: Optional[str] = None):
    """
    Kullanıcının güncel seviye, unvan, toplam XP, altın ve günlük seri (streak 🔥) bilgilerini döner.
    """
    profile = get_user_profile(user_id=user_id)
    return profile


@router.get("/leaderboard", response_model=LeaderboardResponse, status_code=status.HTTP_200_OK)
async def get_leaderboard_endpoint(
    timeframe: str = Query("weekly", description="Zaman aralığı: weekly veya all_time"),
    user_id: Optional[str] = None,
    scope: str = Query("league", description="Katman: league (30 kişilik arena ligi) veya classroom (sınıf içi podyum)"),
    class_id: Optional[str] = Query(None, description="scope=classroom için sınıf kimliği"),
    activity: str = Query("all", description="Aktivite filtresi: all, reading veya games"),
):
    """
    Gerçek kayıtlı ve leaderboard_opt_in=True olan kullanıcılar için
    30 kişilik Arena Ligi veya İzole Sınıf İçi Podyum sıralamasını döner.
    """
    if str(scope or "").strip().lower() == "classroom" and class_id:
        return get_classroom_leaderboard(
            class_id=class_id,
            user_id=user_id,
            timeframe=timeframe,
            activity=activity,
        )
    return get_leaderboard(timeframe=timeframe, user_id=user_id, activity=activity)


@router.get("/leaderboard/class/{class_id}", response_model=LeaderboardResponse, status_code=status.HTTP_200_OK)
async def get_classroom_leaderboard_endpoint(
    class_id: str,
    timeframe: str = Query("weekly", description="Zaman aralığı: weekly veya all_time"),
    user_id: Optional[str] = None,
    activity: str = Query("all", description="Aktivite filtresi: all, reading veya games"),
):
    """
    Belirli bir sınıfa (class_id) kayıtlı ve yarışmaya katılmış öğrencilerin izole podyumunu döner.
    Sınıf eğitmeni asla rakip olarak eklenmez.
    """
    return get_classroom_leaderboard(
        class_id=class_id,
        user_id=user_id,
        timeframe=timeframe,
        activity=activity,
    )


@router.post("/leaderboard/opt-in", response_model=LeaderboardOptInResponse, status_code=status.HTTP_200_OK)
@router.patch("/leaderboard/opt-in", response_model=LeaderboardOptInResponse, status_code=status.HTTP_200_OK)
async def update_leaderboard_opt_in_endpoint(payload: LeaderboardOptInRequest):
    """
    Kullanıcının liderlik tablosunda görünme (opt-in) gizlilik tercihini günceller.
    Kapatıldığında total_xp ve weekly_xp silinmeden kullanıcı tüm podyumlardan gizlenir.
    """
    return set_leaderboard_opt_in(
        user_id=str(payload.user_id or "").strip(),
        opt_in=payload.get_opt_in(),
    )


@router.post("/rollover-weekly", status_code=status.HTTP_200_OK)
async def rollover_weekly_endpoint(user_id: Optional[str] = None):
    """
    Pazar gecesi döngüsü: total_xp sütununa KESİNLİKLE 'UPDATE users SET total_xp = 0' uygulamaz.
    Sadece haftalık ilk 3'e podyum ödül rozeti tahsis eder ve yeni haftanın zaman damgasını başlatır.
    """
    return rollover_weekly_league(user_id=user_id)


@router.get("/shop", response_model=ShopResponse, status_code=status.HTTP_200_OK)
async def get_shop_endpoint(user_id: Optional[str] = None):
    """
    Mağazadaki mevcut gizemli sandıkları, fiyatlarını ve kullanıcının altın bakiyesini döner.
    """
    return get_shop_info(user_id=user_id)


@router.post("/open-chest", response_model=OpenChestResponse, status_code=status.HTTP_200_OK)
async def open_chest_endpoint(payload: OpenChestRequest):
    """
    Sandık açıp olasılıklara göre yeni bir karakter kazandırır veya kopya ise altın iadesi yapar.
    """
    return open_chest(chest_id=payload.chest_id, user_id=payload.user_id)


@router.get("/my-characters", response_model=MyCharactersResponse, status_code=status.HTTP_200_OK)
async def get_my_characters_endpoint(user_id: Optional[str] = None):
    """
    Kullanıcının kilitli ve açtığı tüm karakterleri, istatistiklerini ve aktif avatarını döner.
    """
    return get_my_characters(user_id=user_id)


@router.patch("/set-avatar", status_code=status.HTTP_200_OK)
async def set_avatar_endpoint(payload: SetAvatarRequest):
    """
    Açılmış karakterlerden birini kullanıcının profil ve liderlik tablosundaki aktif avatarı yapar.
    """
    return set_active_avatar(character_id=payload.character_id, user_id=payload.user_id)


@router.post("/unlock-character", response_model=UnlockCharacterResponse, status_code=status.HTTP_200_OK)
async def unlock_character_endpoint(payload: UnlockCharacterRequest):
    """
    Kullanıcının altınını ve Milestone Lock (Seviye/Hikaye) gereksinimlerini anti-tamper ile doğrulayıp karakterin kilidini açar.
    """
    return unlock_store_character(
        character_id=payload.character_id,
        user_id=payload.user_id,
        user_level=payload.user_level,
        completed_stories_count=payload.completed_stories_count,
        language=payload.language,
    )


