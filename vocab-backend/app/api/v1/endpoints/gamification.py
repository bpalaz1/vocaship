from datetime import datetime, timezone
import logging
from typing import Optional, Dict, Any, List
from fastapi import APIRouter, HTTPException, status, Query
from pydantic import BaseModel
from app.core.database import get_db
from app.core.pin_codes import generate_pin_code, normalize_pin_code

logger = logging.getLogger("vocaship.gamification")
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


# ==============================================================================
# CANLI OYUN LOBİSİ (LIVE GAME LOBBY — MERKEZİ BACKEND + SUPABASE DB KAYDI)
# ==============================================================================
LIVE_GAME_LOBBIES: Dict[str, Dict[str, Any]] = {}


class LiveLobbySyncRequest(BaseModel):
    room_code: Optional[str] = None
    host_id: Optional[str] = None
    host_name: Optional[str] = None
    mode: str = "coop_boss"
    duration_goal: str = "boss_barrage"
    room_name: str = "Sosyal Oyun Odası"
    status: str = "lobby"  # "lobby" | "running" | "ended"
    deck_title: Optional[str] = None
    deck_cards: Optional[List[Dict[str, Any]]] = None


class LiveLobbyJoinRequest(BaseModel):
    player_id: str
    name: str
    avatar: str = ""
    avatar_url: Optional[str] = None
    mode: Optional[str] = None


class LiveLobbyLeaveRequest(BaseModel):
    player_id: str


def _merge_players(base_players: List[Dict[str, Any]], incoming_players: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    merged: Dict[str, Dict[str, Any]] = {}
    for p in base_players or []:
        pid = str(p.get("id") or "").strip()
        if pid:
            merged[pid] = dict(p)
    for p in incoming_players or []:
        pid = str(p.get("id") or "").strip()
        if pid:
            prev = merged.get(pid, {})
            merged[pid] = {**prev, **p, "id": pid}
    return list(merged.values())


def _load_lobby_from_db(code: str) -> Optional[Dict[str, Any]]:
    try:
        db = get_db()
        res = (
            db.table("shared_items")
            .select("*")
            .eq("pin", code)
            .eq("item_type", "game_lobby")
            .limit(1)
            .execute()
        )
        if res.data:
            payload = res.data[0].get("payload")
            if isinstance(payload, dict):
                return payload
    except Exception as exc:
        logger.warning(f"[LiveLobby] DB load skipped for {code}: {exc}")
    return None


def _save_lobby_to_db(code: str, lobby: Dict[str, Any]) -> None:
    try:
        db = get_db()
        existing = (
            db.table("shared_items")
            .select("pin")
            .eq("pin", code)
            .eq("item_type", "game_lobby")
            .limit(1)
            .execute()
        )
        if existing.data:
            (
                db.table("shared_items")
                .update(
                    {
                        "title": lobby.get("room_name") or "Sosyal Oyun Odası",
                        "item_id": lobby.get("host_id") or "",
                        "payload": lobby,
                    }
                )
                .eq("pin", code)
                .eq("item_type", "game_lobby")
                .execute()
            )
        else:
            db.table("shared_items").insert(
                {
                    "pin": code,
                    "item_type": "game_lobby",
                    "item_id": lobby.get("host_id") or "",
                    "title": lobby.get("room_name") or "Sosyal Oyun Odası",
                    "payload": lobby,
                    "created_at": lobby.get("created_at") or datetime.now(timezone.utc).isoformat(),
                }
            ).execute()
    except Exception as exc:
        logger.warning(f"[LiveLobby] DB save skipped for {code}: {exc}")


def _resolve_existing_lobby(room_code: str) -> Optional[Dict[str, Any]]:
    code = normalize_pin_code(room_code, default_prefix="GAM")
    mem_lobby = LIVE_GAME_LOBBIES.get(code)
    db_lobby = _load_lobby_from_db(code)

    if db_lobby and mem_lobby:
        # En güncel kaydı seç, oyuncuları kaybetmeden birleştir
        db_ts = str(db_lobby.get("updated_at") or "")
        mem_ts = str(mem_lobby.get("updated_at") or "")
        newer = dict(db_lobby if db_ts >= mem_ts else mem_lobby)
        older = mem_lobby if db_ts >= mem_ts else db_lobby
        newer["players"] = _merge_players(older.get("players", []), newer.get("players", []))
        LIVE_GAME_LOBBIES[code] = newer
        return newer

    if db_lobby:
        LIVE_GAME_LOBBIES[code] = dict(db_lobby)
        return LIVE_GAME_LOBBIES[code]

    return mem_lobby


def _lobby_code_exists(code: str) -> bool:
    if code in LIVE_GAME_LOBBIES:
        return True
    return _load_lobby_from_db(code) is not None


def generate_game_pin() -> str:
    """
    Kriptografik olarak güvenli (secrets.choice) ve aktif odalarla çakışmayan
    benzersiz GAM-XXXX oda kodu üretir.
    """
    return generate_pin_code("GAM", length=4, exists_fn=_lobby_code_exists)


def _sanitize_deck_cards(raw_cards: Optional[List[Dict[str, Any]]]) -> List[Dict[str, Any]]:
    sanitized: List[Dict[str, Any]] = []
    for idx, c in enumerate(raw_cards or []):
        if not isinstance(c, dict):
            continue
        word = str(c.get("word") or "").strip()
        translation = str(c.get("translation") or c.get("meaning") or "").strip()
        if not word or not translation:
            continue
        sanitized.append(
            {
                "id": str(c.get("id") or f"card-{idx}"),
                "word": word,
                "translation": translation,
                "meaning": translation,
                "phonetic": str(c.get("phonetic") or "").strip() or None,
            }
        )
        if len(sanitized) >= 120:
            break
    return sanitized


@router.post("/lobby/create", status_code=status.HTTP_200_OK)
async def create_live_lobby(payload: LiveLobbySyncRequest):
    """Her yeni oyun lobisi veya yenileme için benzersiz, çakışmasız GAM-XXXX oda kodu üretir ve kaydeder."""
    code = generate_game_pin()
    now_iso = datetime.now(timezone.utc).isoformat()
    lobby: Dict[str, Any] = {
        "room_code": code,
        "host_id": payload.host_id or "",
        "host_name": payload.host_name or "",
        "mode": payload.mode or "coop_boss",
        "duration_goal": payload.duration_goal or "boss_barrage",
        "room_name": payload.room_name or "Sosyal Oyun Odası",
        "status": "lobby",
        "deck_title": payload.deck_title or "",
        "deck_cards": _sanitize_deck_cards(payload.deck_cards),
        "players": [],
        "created_at": now_iso,
        "updated_at": now_iso,
    }
    LIVE_GAME_LOBBIES[code] = lobby
    _save_lobby_to_db(code, lobby)
    return {"exists": True, **lobby}


@router.post("/lobby", status_code=status.HTTP_200_OK)
@router.post("/lobby/sync", status_code=status.HTTP_200_OK)
async def sync_live_lobby(payload: LiveLobbySyncRequest):
    """Oda kurucusu (Host) canlı oyun odasını oluşturur veya mod/deste/durum bilgilerini merkezi DB'ye senkronize eder."""
    code = (
        normalize_pin_code(payload.room_code, default_prefix="GAM")
        if payload.room_code and payload.room_code.strip()
        else generate_game_pin()
    )
    now_iso = datetime.now(timezone.utc).isoformat()
    existing = _resolve_existing_lobby(code)

    lobby: Dict[str, Any] = dict(existing) if existing else {
        "room_code": code,
        "host_id": payload.host_id or "",
        "host_name": payload.host_name or "",
        "mode": payload.mode or "coop_boss",
        "duration_goal": payload.duration_goal or "boss_barrage",
        "room_name": payload.room_name or "Sosyal Oyun Odası",
        "status": "lobby",
        "deck_title": "",
        "deck_cards": [],
        "players": [],
        "created_at": now_iso,
        "updated_at": now_iso,
    }

    if payload.host_id:
        lobby["host_id"] = payload.host_id
    if payload.host_name:
        lobby["host_name"] = payload.host_name
    lobby["mode"] = payload.mode or lobby.get("mode") or "coop_boss"
    lobby["duration_goal"] = payload.duration_goal or lobby.get("duration_goal") or "boss_barrage"
    if payload.room_name:
        lobby["room_name"] = payload.room_name
    if payload.deck_title is not None and payload.deck_title.strip():
        lobby["deck_title"] = payload.deck_title.strip()
    if payload.deck_cards is not None:
        cleaned_cards = _sanitize_deck_cards(payload.deck_cards)
        if cleaned_cards:
            lobby["deck_cards"] = cleaned_cards
    if payload.status in ("lobby", "running", "ended"):
        lobby["status"] = payload.status
    lobby["updated_at"] = now_iso

    LIVE_GAME_LOBBIES[code] = lobby
    _save_lobby_to_db(code, lobby)
    return {"exists": True, **lobby}


@router.get("/lobby/{room_code}", status_code=status.HTTP_200_OK)
async def get_live_lobby(room_code: str):
    """Belirli bir canlı oyun odasının durumunu, seçili modunu ve bağlı oyuncuları merkezi DB'den döner."""
    code = normalize_pin_code(room_code, default_prefix="GAM")
    lobby = _resolve_existing_lobby(code)
    if not lobby:
        return {
            "exists": False,
            "room_code": code,
            "detail": f"Oda bulunamadı: {code}",
            "mode": "coop_boss",
            "duration_goal": "boss_barrage",
            "room_name": "Sosyal Oyun Odası",
            "status": "not_found",
            "players": [],
        }
    return {"exists": True, **lobby}


@router.post("/lobby/{room_code}/join", status_code=status.HTTP_200_OK)
async def join_live_lobby(room_code: str, payload: LiveLobbyJoinRequest):
    """QR kod veya PIN ile gelen oyuncuyu mevcut canlı oyun odasına benzersiz kimliğiyle kaydeder."""
    code = normalize_pin_code(room_code, default_prefix="GAM")
    lobby = _resolve_existing_lobby(code)
    if not lobby:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Oda bulunamadı ({code}). Lütfen kodu kontrol edin veya oda kurucusunun lobiyi açtığından emin olun.",
        )

    now_iso = datetime.now(timezone.utc).isoformat()
    pid = str(payload.player_id or "").strip() or f"guest-{int(datetime.now(timezone.utc).timestamp())}"
    pname = str(payload.name or "").strip()[:32] or "Oyuncu"
    pavatar_url = str(payload.avatar_url or "").strip()

    players: List[Dict[str, Any]] = list(lobby.get("players") or [])
    existing_player = next((p for p in players if str(p.get("id")) == pid), None)
    if existing_player:
        existing_player["name"] = pname
        existing_player["avatar_url"] = pavatar_url
        existing_player["status"] = "in_game" if lobby.get("status") == "running" else "ready"
        existing_player["last_seen"] = now_iso
    else:
        players.append(
            {
                "id": pid,
                "name": pname,
                "avatar_url": pavatar_url,
                "status": "in_game" if lobby.get("status") == "running" else "ready",
                "joined_at": now_iso,
                "last_seen": now_iso,
            }
        )
    lobby["players"] = players
    lobby["updated_at"] = now_iso

    LIVE_GAME_LOBBIES[code] = lobby
    _save_lobby_to_db(code, lobby)
    return {"exists": True, "joined": True, **lobby}


@router.post("/lobby/{room_code}/leave", status_code=status.HTTP_200_OK)
async def leave_live_lobby(room_code: str, payload: LiveLobbyLeaveRequest):
    """Oyuncu bekleme odasından ayrıldığında listeden çıkarır."""
    code = normalize_pin_code(room_code, default_prefix="GAM")
    lobby = _resolve_existing_lobby(code)
    if lobby:
        lobby["players"] = [
            p for p in (lobby.get("players") or []) if str(p.get("id")) != str(payload.player_id)
        ]
        lobby["updated_at"] = datetime.now(timezone.utc).isoformat()
        LIVE_GAME_LOBBIES[code] = lobby
        _save_lobby_to_db(code, lobby)
    return {"ok": True, "room_code": code}



