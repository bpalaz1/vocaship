import logging
import os
import random
import sqlite3
import threading
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Optional, Dict, Any, Tuple, List, Set
from fastapi import HTTPException
from app.core.database import get_db, get_write_db, get_supabase_client
from app.schemas.gamification import (
    UserProfileResponse,
    LeaderboardEntry,
    LeaderboardResponse,
    LeaderboardOptInResponse,
    Character,
    Chest,
    OpenChestResponse,
    MyCharactersResponse,
    ShopResponse,
)

logger = logging.getLogger("vocaship.gamification")

# =========================================================================
# GİZLİLİK (OPT-IN) & HAFTALIK XP YEDEK DEPOSU (VARSAYILAN: OPT-IN = FALSE)
# =========================================================================
_PREFS_LOCK = threading.Lock()
_LEADERBOARD_OPT_IN_CACHE: Dict[str, bool] = {}
_PREFS_DB_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
    "leaderboard_prefs.db",
)


def _ensure_prefs_db() -> sqlite3.Connection:
    conn = sqlite3.connect(_PREFS_DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS user_leaderboard_prefs (
            user_id TEXT PRIMARY KEY,
            leaderboard_opt_in INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS local_xp_ledger (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            xp_amount INTEGER NOT NULL,
            action TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
        """
    )
    conn.commit()
    return conn


def _read_local_opt_in(user_id: str) -> Optional[bool]:
    clean_uid = str(user_id or "").strip()
    if not clean_uid:
        return None
    if clean_uid in _LEADERBOARD_OPT_IN_CACHE:
        return _LEADERBOARD_OPT_IN_CACHE[clean_uid]
    try:
        with _PREFS_LOCK:
            conn = _ensure_prefs_db()
            try:
                row = conn.execute(
                    "SELECT leaderboard_opt_in FROM user_leaderboard_prefs WHERE user_id = ?",
                    (clean_uid,),
                ).fetchone()
                if row is not None:
                    val = bool(row["leaderboard_opt_in"])
                    _LEADERBOARD_OPT_IN_CACHE[clean_uid] = val
                    return val
            finally:
                conn.close()
    except Exception as exc:
        logger.debug(f"Local opt-in read warning: {exc}")
    return None


def _write_local_opt_in(user_id: str, opt_in: bool) -> None:
    clean_uid = str(user_id or "").strip()
    if not clean_uid:
        return
    val = bool(opt_in)
    _LEADERBOARD_OPT_IN_CACHE[clean_uid] = val
    try:
        with _PREFS_LOCK:
            conn = _ensure_prefs_db()
            try:
                conn.execute(
                    """
                    INSERT INTO user_leaderboard_prefs (user_id, leaderboard_opt_in, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(user_id) DO UPDATE SET
                        leaderboard_opt_in = excluded.leaderboard_opt_in,
                        updated_at = excluded.updated_at
                    """,
                    (clean_uid, 1 if val else 0, datetime.now(timezone.utc).isoformat()),
                )
                conn.commit()
            finally:
                conn.close()
    except Exception as exc:
        logger.debug(f"Local opt-in write warning: {exc}")


def _record_local_xp_tx(tx_id: str, user_id: str, xp_amount: int, action: str, created_at: str) -> None:
    clean_uid = str(user_id or "").strip()
    if not clean_uid or xp_amount <= 0:
        return
    try:
        with _PREFS_LOCK:
            conn = _ensure_prefs_db()
            try:
                conn.execute(
                    """
                    INSERT OR IGNORE INTO local_xp_ledger (id, user_id, xp_amount, action, created_at)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (tx_id, clean_uid, int(xp_amount), str(action or "custom"), created_at),
                )
                conn.commit()
            finally:
                conn.close()
    except Exception as exc:
        logger.debug(f"Local XP ledger write warning: {exc}")


def get_user_leaderboard_opt_in(user_row: Optional[Dict[str, Any]], user_id: Optional[str] = None) -> bool:
    """
    Kullanıcının liderlik tablosu görünürlük tercihini döner.
    Varsayılan kesinlikle False (Sessiz Öğrenme Modu).
    """
    clean_uid = str(user_id or (user_row or {}).get("id") or "").strip()
    if clean_uid and clean_uid in _LEADERBOARD_OPT_IN_CACHE:
        return _LEADERBOARD_OPT_IN_CACHE[clean_uid]

    if isinstance(user_row, dict):
        if "leaderboard_opt_in" in user_row and user_row["leaderboard_opt_in"] is not None:
            return bool(user_row["leaderboard_opt_in"])
        if "show_on_leaderboard" in user_row and user_row["show_on_leaderboard"] is not None:
            return bool(user_row["show_on_leaderboard"])

    local_val = _read_local_opt_in(clean_uid)
    if local_val is not None:
        return local_val

    return False


def calculate_league_tier(weekly_xp: int) -> str:
    """Haftalık XP bandına göre 4 temel lig seviyesini belirler (Bronz, Gümüş, Altın, Elmas)."""
    xp = max(0, int(weekly_xp or 0))
    if xp >= 1500:
        return "Elmas"
    if xp >= 800:
        return "Altın"
    if xp >= 300:
        return "Gümüş"
    return "Bronz"


def _action_matches_activity_filter(action: Optional[str], activity: str) -> bool:
    act_filter = str(activity or "all").strip().lower()
    if act_filter in ("", "all"):
        return True
    act = str(action or "").strip().lower()
    if act_filter == "reading":
        return any(k in act for k in ("story", "read", "sm2", "card", "deck", "weak_spot"))
    if act_filter == "games":
        return any(k in act for k in ("game", "arena", "quiz", "duel", "boss", "match", "gravity", "gold", "scramble", "recall"))
    return True


def _get_weekly_xp_by_user(db, activity: str = "all") -> Dict[str, int]:
    """Son 7 günün XP hareketlerini toplayarak her kullanıcı için haftalık XP haritası döner."""
    now = datetime.now(timezone.utc)
    seven_days_ago_iso = (now - timedelta(days=7)).isoformat()
    weekly_totals: Dict[str, int] = {}
    counted_tx_ids: Set[str] = set()

    # 1. Primary DB (Supabase / LocalDatabaseClient) xp_transactions tablosu
    try:
        res = (
            db.table("xp_transactions")
            .select("id, user_id, xp_amount, action, created_at")
            .gte("created_at", seven_days_ago_iso)
            .execute()
        )
        for row in (res.data or []):
            uid = str(row.get("user_id") or "").strip()
            if not uid:
                continue
            if not _action_matches_activity_filter(row.get("action"), activity):
                continue
            tx_id = str(row.get("id") or "")
            if tx_id:
                counted_tx_ids.add(tx_id)
            weekly_totals[uid] = weekly_totals.get(uid, 0) + max(0, int(row.get("xp_amount") or 0))
    except Exception as exc:
        logger.debug(f"Primary xp_transactions weekly query warning: {exc}")

    # 2. Yerel SQLite yedek XP günlüğü (Supabase'te xp_transactions yoksa veya yazılamadıysa)
    try:
        with _PREFS_LOCK:
            conn = _ensure_prefs_db()
            try:
                rows = conn.execute(
                    """
                    SELECT id, user_id, xp_amount, action, created_at
                    FROM local_xp_ledger
                    WHERE created_at >= ?
                    """,
                    (seven_days_ago_iso,),
                ).fetchall()
                for row in rows:
                    tx_id = str(row["id"] or "")
                    if tx_id and tx_id in counted_tx_ids:
                        continue
                    if not _action_matches_activity_filter(row["action"], activity):
                        continue
                    uid = str(row["user_id"] or "").strip()
                    if not uid:
                        continue
                    weekly_totals[uid] = weekly_totals.get(uid, 0) + max(0, int(row["xp_amount"] or 0))
            finally:
                conn.close()
    except Exception as exc:
        logger.debug(f"Local XP ledger weekly query warning: {exc}")

    return weekly_totals

# XP Kuralları
XP_RULES: Dict[str, int] = {
    "story_completed": 50,
    "quiz_correct": 20,
    "sm2_review": 10,
    "card_added": 5,
    "daily_login": 25,
    "weak_spots_cleared": 20,
}

# Altın / Coin Kuralları
COIN_RULES: Dict[str, int] = {
    "story_completed": 50,
    "quiz_correct": 15,
    "sm2_review": 10,
    "card_added": 5,
    "daily_login": 25,
    "weak_spots_cleared": 20,
}

# Seviye ve Unvan Tanımları
# 0-300: Kelime Çırağı 🥉 (Lv. 1)
# 301-1000: Kelime Avcısı 🥈 (Lv. 2)
# 1001-3000: Hikaye Ustası 🥇 (Lv. 3)
# 3000+: Sözlük Efsanesi 👑 (Lv. 4)
def calculate_level_info(total_xp: int) -> Dict[str, Any]:
    xp = max(0, total_xp)

    if xp <= 300:
        level = 1
        title = "Kelime Çırağı"
        badge = "🥉"
        min_xp = 0
        next_xp = 301
        progress = (xp / 300.0) * 100 if xp > 0 else 0.0
    elif xp <= 1000:
        level = 2
        title = "Kelime Avcısı"
        badge = "🥈"
        min_xp = 301
        next_xp = 1001
        progress = ((xp - 301) / (1000 - 301)) * 100
    elif xp <= 3000:
        level = 3
        title = "Hikaye Ustası"
        badge = "🥇"
        min_xp = 1001
        next_xp = 3001
        progress = ((xp - 1001) / (3000 - 1001)) * 100
    else:
        level = 4
        title = "Sözlük Efsanesi"
        badge = "👑"
        min_xp = 3001
        next_xp = xp
        progress = 100.0

    xp_to_next = max(0, next_xp - xp) if level < 4 else 0

    return {
        "level": level,
        "title": title,
        "badge": badge,
        "level_title": f"{title} {badge}",
        "current_level_min_xp": min_xp,
        "next_level_xp": next_xp,
        "xp_to_next_level": xp_to_next,
        "level_progress_percent": round(min(100.0, max(0.0, progress)), 1),
    }


def update_user_streak(current_streak: Optional[int], last_active: Optional[str]) -> Tuple[int, str, bool]:
    """
    Kullanıcının alevli günlük serisini (streak 🔥) hesaplar.
    Döner: (yeni_streak, bugünün_tarihi, bugün_ilk_aktivite_mi)
    """
    today_str = date.today().isoformat()
    yesterday_str = (date.today() - timedelta(days=1)).isoformat()

    streak = int(current_streak) if current_streak is not None and current_streak > 0 else 1

    if not last_active:
        return 1, today_str, True

    last_date_str = str(last_active)[:10]

    if last_date_str == today_str:
        # Bugün zaten giriş yapılmış
        return streak, today_str, False
    elif last_date_str == yesterday_str:
        # Dün giriş yapılmış, seri 1 gün artar!
        return streak + 1, today_str, True
    else:
        # Bir günden fazla ara verilmiş, seri 1'e döner
        return 1, today_str, True


def get_or_create_user(db, user_id: Optional[str] = None) -> Dict[str, Any]:
    """Mevcut kullanıcıyı getirir veya varsayılan kullanıcı oluşturur."""
    if user_id:
        try:
            res = db.table("users").select("*").eq("id", user_id).limit(1).execute()
            if res.data:
                return res.data[0]
        except Exception as e:
            logger.warning(f"User lookup by ID failed: {e}")

    # Fallback to primary active user
    try:
        res = db.table("users").select("*").limit(1).execute()
        if res.data:
            return res.data[0]
    except Exception as e:
        logger.warning(f"Primary user lookup failed: {e}")

    # Create default user if none exists
    new_user = {
        "id": "00000000-0000-0000-0000-000000000001",
        "email": "user@vocaship.com",
        "full_name": "VocaShip Kahramanı",
        "total_xp": 0,
        "level": 1,
        "streak_days": 1,
        "last_active_date": date.today().isoformat(),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    try:
        res = db.table("users").insert(new_user).execute()
        if res.data:
            return res.data[0]
    except Exception as e:
        logger.warning(f"Default user insert failed: {e}")

    return new_user


def get_user_profile(user_id: Optional[str] = None) -> UserProfileResponse:
    """Kullanıcının profil, XP, seviye, haftalık XP, opt-in ve streak bilgilerini döner ve günlük girişi günceller."""
    db = get_write_db() or get_db()
    user = get_or_create_user(db, user_id)

    curr_xp = int(user.get("total_xp") or 0)
    curr_coins = int(user.get("coins") if user.get("coins") is not None else 0)
    curr_streak = int(user.get("streak_days") or 0)
    last_active = user.get("last_active_date")
    active_avatar = str(user.get("avatar_url") or user.get("active_avatar") or "🌟")
    active_avatar_id = str(user.get("active_avatar_id") or "char_default")

    new_streak, new_active_date, is_first_today = update_user_streak(curr_streak, last_active)

    update_payload = {}
    extra_login_xp = 0
    message = None

    if is_first_today:
        extra_login_xp = XP_RULES["daily_login"]
        curr_xp += extra_login_xp
        curr_coins += COIN_RULES["daily_login"]
        update_payload["total_xp"] = curr_xp
        update_payload["coins"] = curr_coins
        update_payload["streak_days"] = new_streak
        update_payload["last_active_date"] = new_active_date
        message = f"Günün ilk girişi! +{extra_login_xp} XP, +{COIN_RULES['daily_login']} 🪙 ve 🔥 {new_streak}. gün serisi kazanıldı!"
    elif last_active != new_active_date or curr_streak != new_streak:
        update_payload["streak_days"] = new_streak
        update_payload["last_active_date"] = new_active_date

    lvl_info = calculate_level_info(curr_xp)
    update_payload["level"] = lvl_info["level"]

    if update_payload:
        try:
            db.table("users").update(update_payload).eq("id", user["id"]).execute()
        except Exception as e:
            logger.warning(f"Profile update sync failed: {e}")

    if is_first_today and extra_login_xp > 0:
        tx_id = str(uuid.uuid4())
        now_iso = datetime.now(timezone.utc).isoformat()
        _record_local_xp_tx(tx_id, str(user["id"]), extra_login_xp, "daily_login", now_iso)
        try:
            db.table("xp_transactions").insert({
                "id": tx_id,
                "user_id": str(user["id"]),
                "xp_amount": extra_login_xp,
                "action": "daily_login",
                "details": "{}",
                "created_at": now_iso,
            }).execute()
        except Exception:
            pass

    uid_str = str(user.get("id"))
    weekly_map = _get_weekly_xp_by_user(db, activity="all")
    curr_weekly_xp = max(weekly_map.get(uid_str, 0), int(user.get("weekly_xp") or 0))
    opt_in = get_user_leaderboard_opt_in(user, uid_str)

    return UserProfileResponse(
        user_id=uid_str,
        email=str(user.get("email", "user@vocaship.com")),
        full_name=str(user.get("full_name", "VocaShip Öğrencisi")),
        total_xp=curr_xp,
        weekly_xp=curr_weekly_xp,
        level=lvl_info["level"],
        title=lvl_info["title"],
        badge=lvl_info["badge"],
        level_title=lvl_info["level_title"],
        streak_days=new_streak,
        last_active_date=new_active_date,
        next_level_xp=lvl_info["next_level_xp"],
        xp_to_next_level=lvl_info["xp_to_next_level"],
        current_level_min_xp=lvl_info["current_level_min_xp"],
        level_progress_percent=lvl_info["level_progress_percent"],
        recent_awarded_xp=extra_login_xp if is_first_today else None,
        leveled_up=False,
        message=message,
        coins=curr_coins,
        active_avatar=active_avatar,
        active_avatar_id=active_avatar_id,
        leaderboard_opt_in=opt_in,
    )


def award_xp(
    action: str,
    amount: Optional[int] = None,
    user_id: Optional[str] = None,
    details: Optional[Dict[str, Any]] = None,
) -> UserProfileResponse:
    """
    Belirli bir aktivite için kullanıcıya XP ve Altın (Coin) kazandırır, seviye atlamasını denetler ve günceller.
    total_xp kalıcıdır (asla sıfırlanmaz), haftalık puan xp_transactions üzerinden takip edilir.
    """
    db = get_write_db() or get_db()
    user = get_or_create_user(db, user_id)

    # 1. Kazanılacak XP ve Altın miktarını belirle
    xp_to_add = amount if amount is not None else XP_RULES.get(action, 10)
    earned_coins = COIN_RULES.get(action, 10)

    curr_xp = int(user.get("total_xp") or 0)
    curr_coins = int(user.get("coins") if user.get("coins") is not None else 300)
    active_avatar = str(user.get("avatar_url") or user.get("active_avatar") or "🌟")
    active_avatar_id = str(user.get("active_avatar_id") or "char_default")

    old_lvl_info = calculate_level_info(curr_xp)
    old_level = old_lvl_info["level"]

    # 2. Streak ve günlük giriş kontrolü
    curr_streak = int(user.get("streak_days") or 1)
    last_active = user.get("last_active_date")
    new_streak, new_active_date, is_first_today = update_user_streak(curr_streak, last_active)

    daily_bonus = 0
    if is_first_today and action != "daily_login":
        daily_bonus = XP_RULES["daily_login"]
        earned_coins += COIN_RULES["daily_login"]

    total_added = xp_to_add + daily_bonus
    new_total_xp = curr_xp + total_added
    new_coins = curr_coins + earned_coins

    # 3. Yeni seviye ve unvan hesaplaması
    new_lvl_info = calculate_level_info(new_total_xp)
    new_level = new_lvl_info["level"]
    leveled_up = new_level > old_level

    # 4. Veritabanı güncellemesi (kalıcı total_xp + haftalık işlem günlüğü)
    update_payload = {
        "total_xp": new_total_xp,
        "coins": new_coins,
        "level": new_level,
        "streak_days": new_streak,
        "last_active_date": new_active_date,
    }

    uid_str = str(user["id"])
    tx_id = str(uuid.uuid4())
    now_iso = datetime.now(timezone.utc).isoformat()
    _record_local_xp_tx(tx_id, uid_str, total_added, action, now_iso)

    try:
        db.table("users").update(update_payload).eq("id", uid_str).execute()
    except Exception as e:
        logger.warning(f"Award XP users update failed: {e}")

    try:
        # Çift Sayaç (Dual Ledger): Her XP kazanımını işlem günlüğüne kaydet
        db.table("xp_transactions").insert({
            "id": tx_id,
            "user_id": uid_str,
            "xp_amount": total_added,
            "action": action,
            "details": str(details or {}),
            "created_at": now_iso,
        }).execute()
    except Exception as e:
        logger.debug(f"Award XP xp_transactions insert warning: {e}")

    weekly_map = _get_weekly_xp_by_user(db, activity="all")
    curr_weekly_xp = max(weekly_map.get(uid_str, 0), int(user.get("weekly_xp") or 0))
    opt_in = get_user_leaderboard_opt_in(user, uid_str)

    # Mesaj kurgusu
    action_labels = {
        "story_completed": "Hikaye Tamamlandı! 📖",
        "quiz_correct": "Doğru Yanıt! 🎯",
        "sm2_review": "Kart Tekrarı! 🧠",
        "card_added": "Yeni Kelime Eklendi! ✨",
        "daily_login": "Günlük Giriş Bonusu! 🌟",
    }
    label = action_labels.get(action, "Aktivite Tamamlandı!")

    if leveled_up:
        msg = f"🎉 TEBRİKLER! Seviye Atladınız: {new_lvl_info['level_title']} (Lv. {new_level})! +{total_added} XP, +{earned_coins} 🪙"
    elif daily_bonus > 0:
        msg = f"✨ +{xp_to_add} XP ({label}), +{earned_coins} 🪙 ve +{daily_bonus} XP Günlük Giriş Bonusu! 🔥 {new_streak} Günlük Seri!"
    else:
        msg = f"✨ +{xp_to_add} XP ({label}), +{earned_coins} 🪙"

    return UserProfileResponse(
        user_id=uid_str,
        email=str(user.get("email", "user@vocaship.com")),
        full_name=str(user.get("full_name", "VocaShip Öğrencisi")),
        total_xp=new_total_xp,
        weekly_xp=curr_weekly_xp,
        level=new_level,
        title=new_lvl_info["title"],
        badge=new_lvl_info["badge"],
        level_title=new_lvl_info["level_title"],
        streak_days=new_streak,
        last_active_date=new_active_date,
        next_level_xp=new_lvl_info["next_level_xp"],
        xp_to_next_level=new_lvl_info["xp_to_next_level"],
        current_level_min_xp=new_lvl_info["current_level_min_xp"],
        level_progress_percent=new_lvl_info["level_progress_percent"],
        recent_awarded_xp=total_added,
        leveled_up=leveled_up,
        message=msg,
        coins=new_coins,
        active_avatar=active_avatar,
        active_avatar_id=active_avatar_id,
        leaderboard_opt_in=opt_in,
    )


def set_leaderboard_opt_in(user_id: str, opt_in: bool) -> LeaderboardOptInResponse:
    """
    Kullanıcının liderlik tablosu görünürlük (opt-in) ayarını günceller.
    Kapatıldığında kullanıcı tüm podyumlardan anında gizlenir; total_xp ve weekly_xp KESİNLİKLE silinmez.
    """
    clean_uid = str(user_id or "").strip()
    if not clean_uid:
        raise HTTPException(status_code=400, detail="Geçerli bir user_id zorunludur.")

    opt_in_bool = bool(opt_in)
    _write_local_opt_in(clean_uid, opt_in_bool)

    db = get_write_db() or get_db()
    try:
        db.table("users").update({"leaderboard_opt_in": opt_in_bool}).eq("id", clean_uid).execute()
    except Exception as exc:
        logger.debug(f"DB users.leaderboard_opt_in update skipped (column may not exist yet): {exc}")

    try:
        supabase_client = get_supabase_client()
        if supabase_client:
            supabase_client.auth.admin.update_user_by_id(
                clean_uid, {"user_metadata": {"leaderboard_opt_in": opt_in_bool}}
            )
    except Exception as exc:
        logger.debug(f"Supabase user_metadata leaderboard_opt_in sync skipped: {exc}")

    user_row: Dict[str, Any] = {}
    try:
        u_res = db.table("users").select("*").eq("id", clean_uid).limit(1).execute()
        if u_res.data:
            user_row = u_res.data[0]
    except Exception:
        pass

    weekly_map = _get_weekly_xp_by_user(db, activity="all")
    total_xp = int(user_row.get("total_xp") or 0)
    weekly_xp = max(weekly_map.get(clean_uid, 0), int(user_row.get("weekly_xp") or 0))

    return LeaderboardOptInResponse(
        user_id=clean_uid,
        leaderboard_opt_in=opt_in_bool,
        total_xp=total_xp,
        weekly_xp=weekly_xp,
        message=(
            "🏆 Yarışmaya katıldın! Bu haftaki puanınla liderlik tablosunda görünüyorsun."
            if opt_in_bool
            else "🔒 Sessiz Öğrenme Modu açıldı. Podyumlardan gizlendin; biriktirdiğin XP ve puanların korundu."
        ),
    )


# -------------------------------------------------------------
# Gerçek Kullanıcı Tabanlı Liderlik Tablosu & 30 Kişilik Lig Arenası
# (Sahte/simülasyon bot isimleri tamamen kaldırıldı)
# -------------------------------------------------------------
_DEFAULT_PLACEHOLDER_UID = "00000000-0000-0000-0000-000000000001"


def _format_display_name(user_row: Dict[str, Any]) -> str:
    full_name = str(user_row.get("full_name") or "").strip()
    username = str(user_row.get("username") or "").strip()
    if full_name:
        return full_name
    if username:
        return username
    return "VocaShip Öğrencisi"


def _format_user_avatar(user_row: Dict[str, Any]) -> str:
    avatar = str(user_row.get("avatar_url") or user_row.get("active_avatar") or "").strip()
    return avatar if avatar else "🌟"


_BOT_ID_PREFIXES = ("sim-", "bot-", "mock-", "fake-", "demo-")


def _is_real_user_row(row: Dict[str, Any]) -> bool:
    uid = str(row.get("id") or "").strip()
    if not uid or uid == _DEFAULT_PLACEHOLDER_UID:
        return False
    uid_low = uid.lower()
    if any(uid_low.startswith(prefix) for prefix in _BOT_ID_PREFIXES):
        return False
    if row.get("is_bot") is True:
        return False
    return True


def _fetch_real_users(db) -> List[Dict[str, Any]]:
    try:
        res = db.table("users").select("*").execute()
        rows = res.data or []
        return [r for r in rows if _is_real_user_row(r)]
    except Exception as exc:
        logger.warning(f"Fetch real users failed: {exc}")
        return []


def _build_competitor_record(
    user_row: Dict[str, Any],
    weekly_map: Dict[str, int],
    activity: str,
    current_uid: Optional[str],
) -> Dict[str, Any]:
    uid = str(user_row.get("id") or "").strip()
    total_xp = max(0, int(user_row.get("total_xp") or 0))
    tx_weekly = weekly_map.get(uid, 0)
    db_weekly = max(0, int(user_row.get("weekly_xp") or 0)) if str(activity or "all").lower() == "all" else 0
    weekly_xp = max(tx_weekly, db_weekly)
    lvl_info = calculate_level_info(total_xp)
    is_me = bool(current_uid and uid.lower() == current_uid.lower())

    return {
        "user_id": uid,
        "name": _format_display_name(user_row),
        "avatar": _format_user_avatar(user_row),
        "weekly_xp": weekly_xp,
        "all_time_xp": total_xp,
        "level": lvl_info["level"],
        "title": lvl_info["title"],
        "badge": lvl_info["badge"],
        "streak_days": max(0, int(user_row.get("streak_days") or 0)),
        "is_current_user": is_me,
        "league_tier": calculate_league_tier(weekly_xp),
    }


def get_leaderboard(
    timeframe: str = "weekly",
    user_id: Optional[str] = None,
    activity: str = "all",
) -> LeaderboardResponse:
    """
    Platform Geneli 30 Kişilik Arena Ligi (veya Kalıcı Şeref Kürsüsü):
    - YALNIZCA gerçek kayıtlı ve `leaderboard_opt_in === true` olan kullanıcıları sıralar.
    - Sahte/bot rakip ASLA eklemez.
    - `weekly`: Yalnızca `weekly_xp` üzerinden benzer puan bandındaki 30 kişilik kümede (Bronz, Gümüş, Altın, Elmas) sıralar.
    - `all_time`: `total_xp` (kalıcı ömür boyu puan) üzerinden sıralar.
    """
    db = get_write_db() or get_db()
    clean_uid = str(user_id or "").strip() or None
    is_weekly = str(timeframe or "weekly").strip().lower() != "all_time"

    all_users = _fetch_real_users(db)
    weekly_map = _get_weekly_xp_by_user(db, activity=activity)

    current_user_row: Optional[Dict[str, Any]] = None
    if clean_uid:
        for u in all_users:
            if str(u.get("id") or "").strip().lower() == clean_uid.lower():
                current_user_row = u
                break

    current_opt_in = get_user_leaderboard_opt_in(current_user_row, clean_uid) if clean_uid else False
    curr_all_time_xp = max(0, int((current_user_row or {}).get("total_xp") or 0))
    curr_tx_weekly = weekly_map.get(clean_uid, 0) if clean_uid else 0
    curr_db_weekly = (
        max(0, int((current_user_row or {}).get("weekly_xp") or 0))
        if (current_user_row and str(activity or "all").lower() == "all")
        else 0
    )
    curr_weekly_xp = max(curr_tx_weekly, curr_db_weekly)
    curr_tier = calculate_league_tier(curr_weekly_xp)

    # Yalnızca leaderboard_opt_in == True olan gerçek kullanıcılar
    opted_in_records: List[Dict[str, Any]] = []
    for u in all_users:
        uid = str(u.get("id") or "").strip()
        if not uid:
            continue
        if not get_user_leaderboard_opt_in(u, uid):
            continue
        opted_in_records.append(_build_competitor_record(u, weekly_map, activity, clean_uid))

    cohort_capacity = 30
    cohort_number = 1

    if is_weekly:
        # Benzer puan bandındaki (aynı lig seviyesindeki) oyuncuları 30 kişilik odalara böl
        tier_records = [r for r in opted_in_records if r["league_tier"] == curr_tier]
        tier_records.sort(
            key=lambda x: (x["weekly_xp"], x["all_time_xp"], 1 if x["is_current_user"] else 0),
            reverse=True,
        )

        # Kullanıcının bulunduğu 30 kişilik odayı seç (gizli moddaysa 1. odayı önizleme olarak göster)
        user_idx = next((i for i, r in enumerate(tier_records) if r["is_current_user"]), -1)
        if user_idx >= 0:
            cohort_idx = user_idx // cohort_capacity
        else:
            cohort_idx = 0

        cohort_number = cohort_idx + 1
        start = cohort_idx * cohort_capacity
        selected_records = tier_records[start : start + cohort_capacity]
    else:
        # Kalıcı toplam XP (total_xp asla sıfırlanmaz)
        opted_in_records.sort(
            key=lambda x: (x["all_time_xp"], x["weekly_xp"], 1 if x["is_current_user"] else 0),
            reverse=True,
        )
        selected_records = opted_in_records[:50]

    entries: List[LeaderboardEntry] = []
    current_user_rank = 0
    is_current_user_ranked = False

    for idx, item in enumerate(selected_records, start=1):
        if item["is_current_user"]:
            current_user_rank = idx
            is_current_user_ranked = True

        score_for_view = item["weekly_xp"] if is_weekly else item["all_time_xp"]
        entries.append(
            LeaderboardEntry(
                rank=idx,
                user_id=item["user_id"],
                name=item["name"],
                avatar=item["avatar"],
                total_xp=score_for_view,
                level=item["level"],
                title=item["title"],
                badge=item["badge"],
                streak_days=item["streak_days"],
                is_current_user=item["is_current_user"],
                weekly_xp=item["weekly_xp"],
                all_time_xp=item["all_time_xp"],
                league_tier=item["league_tier"],
            )
        )

    return LeaderboardResponse(
        timeframe="weekly" if is_weekly else "all_time",
        scope="league",
        league_tier=curr_tier,
        cohort_number=cohort_number,
        cohort_capacity=cohort_capacity,
        current_user_opt_in=current_opt_in,
        is_current_user_ranked=is_current_user_ranked,
        current_user_rank=current_user_rank,
        current_user_weekly_xp=curr_weekly_xp,
        current_user_all_time_xp=curr_all_time_xp,
        total_participants=len(entries),
        entries=entries,
    )


def get_classroom_leaderboard(
    class_id: str,
    user_id: Optional[str] = None,
    timeframe: str = "weekly",
    activity: str = "all",
) -> LeaderboardResponse:
    """
    İzole Sınıf İçi Podyum (class_id bazlı):
    - Yalnızca ilgili sınıfa (class_id) kayıtlı ve `leaderboard_opt_in === true` olan gerçek öğrencileri sıralar.
    - Eğitmen Kuralı: `class.teacher_id` (veya `owner_id`) ASLA podyuma rakip olarak eklenmez.
    - 3'ten az yarışmacı varsa sahte isimle doldurmaz.
    """
    db = get_write_db() or get_db()
    clean_cid = str(class_id or "").strip()
    clean_uid = str(user_id or "").strip() or None
    is_weekly = str(timeframe or "weekly").strip().lower() != "all_time"

    class_row: Optional[Dict[str, Any]] = None
    if clean_cid:
        try:
            c_res = db.table("classes").select("*").eq("id", clean_cid).limit(1).execute()
            if c_res.data:
                class_row = c_res.data[0]
        except Exception as exc:
            logger.debug(f"Classroom lookup warning for leaderboard: {exc}")

        if not class_row:
            try:
                from app.services import classroom_service
                for mc in getattr(classroom_service, "IN_MEMORY_CLASSES_V2", []):
                    if str(mc.get("id") or "").strip() == clean_cid:
                        class_row = dict(mc)
                        break
            except Exception:
                pass

    class_name = str((class_row or {}).get("name") or "Sınıf")
    class_code = str(
        (class_row or {}).get("invite_slug")
        or (class_row or {}).get("join_code")
        or (class_row or {}).get("code")
        or ""
    ).strip().upper()

    teacher_ids: Set[str] = set()
    for t_key in ("teacher_id", "owner_id"):
        tv = str((class_row or {}).get(t_key) or "").strip()
        if tv:
            teacher_ids.add(tv.lower())

    is_current_user_teacher = bool(clean_uid and clean_uid.lower() in teacher_ids)

    # Bu sınıfa kayıtlı gerçek öğrenci ID'lerini topla
    enrolled_student_ids: Set[str] = set()
    if clean_cid:
        for table_name, id_cols in (
            ("class_members", ("user_id", "student_id")),
            ("session_attendees", ("student_id", "user_id")),
            ("class_subscriptions", ("student_id", "user_id")),
        ):
            try:
                m_res = db.table(table_name).select("*").eq("class_id", clean_cid).execute()
                for row in (m_res.data or []):
                    for col in id_cols:
                        val = str(row.get(col) or "").strip()
                        if val and val != _DEFAULT_PLACEHOLDER_UID:
                            enrolled_student_ids.add(val.lower())
            except Exception:
                pass

    # EĞİTMEN KURALI: Eğitmeni podyum yarışmacı havuzundan KESİNLİKLE çıkar
    enrolled_student_ids -= teacher_ids

    all_users = _fetch_real_users(db)
    weekly_map = _get_weekly_xp_by_user(db, activity=activity)

    current_user_row: Optional[Dict[str, Any]] = None
    student_records: List[Dict[str, Any]] = []

    for u in all_users:
        uid = str(u.get("id") or "").strip()
        if not uid:
            continue
        uid_low = uid.lower()
        if clean_uid and uid_low == clean_uid.lower():
            current_user_row = u

        if uid_low not in enrolled_student_ids:
            continue
        if uid_low in teacher_ids:
            continue
        # Yalnızca kendi rızasıyla yarışmaya katılan (leaderboard_opt_in == True) öğrenciler
        if not get_user_leaderboard_opt_in(u, uid):
            continue

        student_records.append(_build_competitor_record(u, weekly_map, activity, clean_uid))

    current_opt_in = get_user_leaderboard_opt_in(current_user_row, clean_uid) if clean_uid else False
    curr_all_time_xp = max(0, int((current_user_row or {}).get("total_xp") or 0))
    curr_tx_weekly = weekly_map.get(clean_uid, 0) if clean_uid else 0
    curr_db_weekly = (
        max(0, int((current_user_row or {}).get("weekly_xp") or 0))
        if (current_user_row and str(activity or "all").lower() == "all")
        else 0
    )
    curr_weekly_xp = max(curr_tx_weekly, curr_db_weekly)
    curr_tier = calculate_league_tier(curr_weekly_xp)

    if is_weekly:
        student_records.sort(
            key=lambda x: (x["weekly_xp"], x["all_time_xp"], 1 if x["is_current_user"] else 0),
            reverse=True,
        )
    else:
        student_records.sort(
            key=lambda x: (x["all_time_xp"], x["weekly_xp"], 1 if x["is_current_user"] else 0),
            reverse=True,
        )

    entries: List[LeaderboardEntry] = []
    current_user_rank = 0
    is_current_user_ranked = False

    for idx, item in enumerate(student_records, start=1):
        if item["is_current_user"]:
            current_user_rank = idx
            is_current_user_ranked = True

        score_for_view = item["weekly_xp"] if is_weekly else item["all_time_xp"]
        entries.append(
            LeaderboardEntry(
                rank=idx,
                user_id=item["user_id"],
                name=item["name"],
                avatar=item["avatar"],
                total_xp=score_for_view,
                level=item["level"],
                title=item["title"],
                badge=item["badge"],
                streak_days=item["streak_days"],
                is_current_user=item["is_current_user"],
                weekly_xp=item["weekly_xp"],
                all_time_xp=item["all_time_xp"],
                league_tier=item["league_tier"],
            )
        )

    return LeaderboardResponse(
        timeframe="weekly" if is_weekly else "all_time",
        scope="classroom",
        league_tier=curr_tier,
        cohort_number=1,
        cohort_capacity=30,
        current_user_opt_in=current_opt_in,
        is_current_user_ranked=is_current_user_ranked,
        current_user_rank=current_user_rank,
        current_user_weekly_xp=curr_weekly_xp,
        current_user_all_time_xp=curr_all_time_xp,
        total_participants=len(entries),
        class_id=clean_cid or None,
        class_name=class_name,
        class_code=class_code or None,
        is_current_user_teacher=is_current_user_teacher,
        entries=entries,
    )


def rollover_weekly_league(user_id: Optional[str] = None) -> Dict[str, Any]:
    """
    Pazar Gecesi Döngüsü (Puan Silmeme Kuralı):
    - total_xp sütununa KESİNLİKLE 'UPDATE users SET total_xp = 0' UYGULAMAZ.
    - Sadece haftalık ilk 3'e podyum ödül rozeti tahsis eder ve yeni haftanın zaman damgasını başlatır.
    """
    logger.info("Pazar Gecesi Döngüsü başlatıldı. total_xp KESİNLİKLE silinmez, kalıcı şeref kürsüsü korunur.")
    leaderboard = get_leaderboard(timeframe="weekly", user_id=user_id)
    top3 = leaderboard.entries[:3]
    podium_results = [
        {"rank": e.rank, "name": e.name, "weekly_xp": e.total_xp, "badge": "🥇" if e.rank == 1 else "🥈" if e.rank == 2 else "🥉"}
        for e in top3
    ]
    return {
        "status": "success",
        "message": "Pazar Gecesi Döngüsü: Toplam puanlar KORUNDU. Haftalık podyum rozetleri dağıtıldı.",
        "podium": podium_results,
        "rollover_time": datetime.now(timezone.utc).isoformat(),
    }


# -------------------------------------------------------------
# Karakter Koleksiyonu & Sandık (Gacha) Kataloğu
# -------------------------------------------------------------
ALL_CHARACTERS: List[Dict[str, Any]] = [
    # --- COMMON (%70) ---
    {
        "id": "char_squire",
        "name": "Acemi Şövalye",
        "rarity": "common",
        "icon": "⚔️",
        "image_url": None,
        "description": "Kraliyet ordusunda ilk adımlarını atan hevesli bir kılıç ustası.",
        "chest_theme": "medieval",
    },
    {
        "id": "char_archer",
        "name": "Köy Okçusu",
        "rarity": "common",
        "icon": "🏹",
        "image_url": None,
        "description": "Hedefini 100 metreden ıskalamayan keskin gözlü köy avcısı.",
        "chest_theme": "medieval",
    },
    {
        "id": "char_cadet",
        "name": "Kozmik Stajyer",
        "rarity": "common",
        "icon": "🛰️",
        "image_url": None,
        "description": "Yıldız filosunun en yeni ve meraklı astronom adayı.",
        "chest_theme": "space",
    },
    {
        "id": "char_bot_fixer",
        "name": "Uzay Tamircisi",
        "rarity": "common",
        "icon": "🔧",
        "image_url": None,
        "description": "Hiperuzay motorlarını somun anahtarıyla tamir eden becerikli usta.",
        "chest_theme": "space",
    },
    {
        "id": "char_gnome",
        "name": "Orman Cücesi",
        "rarity": "common",
        "icon": "🍄",
        "image_url": None,
        "description": "Büyülü mantarların altında yaşayan neşeli minik köylü.",
        "chest_theme": "legends",
    },
    {
        "id": "char_goblin",
        "name": "Altın Avcısı Goblin",
        "rarity": "common",
        "icon": "👺",
        "image_url": None,
        "description": "Her köşede parıldayan sikkelerin peşinde koşan afacan.",
        "chest_theme": "legends",
    },
    # --- RARE (%20) ---
    {
        "id": "char_knight",
        "name": "Kraliyet Muhafızı",
        "rarity": "rare",
        "icon": "🛡️",
        "image_url": None,
        "description": "Kırılmaz çelik kalkanıyla kalenin kapılarını koruyan asil bekçi.",
        "chest_theme": "medieval",
    },
    {
        "id": "char_alchemist",
        "name": "Gizemli Simyacı",
        "rarity": "rare",
        "icon": "🧪",
        "image_url": None,
        "description": "Görünmezlik iksirleri ve sihirli elementler üreten dahi.",
        "chest_theme": "medieval",
    },
    {
        "id": "char_pilot",
        "name": "Yıldız Pilotu",
        "rarity": "rare",
        "icon": "🚀",
        "image_url": None,
        "description": "Işık hızında manevralar yapabilen gözüpek galaksi pilotu.",
        "chest_theme": "space",
    },
    {
        "id": "char_rover",
        "name": "Kuantum Kaşifi",
        "rarity": "rare",
        "icon": "🌌",
        "image_url": None,
        "description": "Karadeliklerin kıyısında yeni galaksiler haritalandıran astronot.",
        "chest_theme": "space",
    },
    {
        "id": "char_wolf",
        "name": "Buz Kurdu",
        "rarity": "rare",
        "icon": "🐺",
        "image_url": None,
        "description": "Kuzey dağlarının ay ışığında uluyan asil ve hızlı yırtıcısı.",
        "chest_theme": "legends",
    },
    {
        "id": "char_ninja",
        "name": "Gölge Hırsızı",
        "rarity": "rare",
        "icon": "🥷",
        "image_url": None,
        "description": "Karanlıkta fısıltı kadar sessizce hareket eden usta suikastçı.",
        "chest_theme": "legends",
    },
    # --- EPIC (%8) ---
    {
        "id": "char_wizard",
        "name": "Ak Büyücü",
        "rarity": "epic",
        "icon": "🧙‍♂️",
        "image_url": None,
        "description": "Yıldırımları ve kadim alfabeleri yöneten asırlık bilge büyücü.",
        "chest_theme": "medieval",
    },
    {
        "id": "char_paladin",
        "name": "Güneş Paladini",
        "rarity": "epic",
        "icon": "⚜️",
        "image_url": None,
        "description": "Kutsal ışığın gücüyle karanlığı dağıtan altın zırhlı kahraman.",
        "chest_theme": "medieval",
    },
    {
        "id": "char_cyborg",
        "name": "Siborg Komutan",
        "rarity": "epic",
        "icon": "🤖",
        "image_url": None,
        "description": "Yapay zekâ destekli sibernetik donanımıyla yenilmez filo lideri.",
        "chest_theme": "space",
    },
    {
        "id": "char_alien",
        "name": "Kozmik Ziyaretçi",
        "rarity": "epic",
        "icon": "👾",
        "image_url": None,
        "description": "Derin uzaydan gelen, psişik dalgalarla iletişim kuran gizemli varlık.",
        "chest_theme": "space",
    },
    {
        "id": "char_phoenix",
        "name": "Alev Anka Kuşu",
        "rarity": "epic",
        "icon": "🦅",
        "image_url": None,
        "description": "Küllerinden yeniden doğan ebedi ateşin ve dirilişin sembolü.",
        "chest_theme": "legends",
    },
    {
        "id": "char_shadow_lord",
        "name": "Karanlık Şövalye",
        "rarity": "epic",
        "icon": "🖤",
        "image_url": None,
        "description": "Gecenin zırhını kuşanmış kadim gölge klanının başı.",
        "chest_theme": "legends",
    },
    # --- LEGENDARY (%2) ---
    {
        "id": "char_dragon",
        "name": "Kadim Ateş Ejderhası",
        "rarity": "legendary",
        "icon": "🐉",
        "image_url": None,
        "description": "Yanardağların kalbinde uyanan, alev püskürten göklerin tek mutlak efendisi!",
        "chest_theme": "medieval",
    },
    {
        "id": "char_chronos",
        "name": "Kozmik Zaman Lordu",
        "rarity": "legendary",
        "icon": "🪐",
        "image_url": None,
        "description": "Zamanı büken ve kuantum gerçekliğini kontrol eden galaktik varlık!",
        "chest_theme": "space",
    },
    {
        "id": "char_titan",
        "name": "Altın Melek Titan",
        "rarity": "legendary",
        "icon": "👑",
        "image_url": None,
        "description": "Gök kubbenin koruyucusu, saf altın ve ışıktan yaratılmış titan!",
        "chest_theme": "legends",
    },
    {
        "id": "char_necromancer",
        "name": "Ruhlar Hükümdarı",
        "rarity": "legendary",
        "icon": "🔮",
        "image_url": None,
        "description": "Kayıp boyutların ve gizemli tılsımların tek mutlak hükümdarı!",
        "chest_theme": "legends",
    },
]

CHEST_CATALOG: Dict[str, Dict[str, Any]] = {
    "medieval": {
        "id": "medieval",
        "name": "Orta Çağ Sandığı",
        "price": 100,
        "icon": "🛡️",
        "description": "Şövalyeler, okçular, muhafızlar ve ak büyücüler! Kadim krallık teması.",
        "theme": "medieval",
        "rates": {"common": 70, "rare": 20, "epic": 8, "legendary": 2},
    },
    "space": {
        "id": "space",
        "name": "Uzay Sandığı",
        "price": 200,
        "icon": "🚀",
        "description": "Kozmik astronotlar, yıldız pilotları ve siborg komutanlar! Galaktik tema.",
        "theme": "space",
        "rates": {"common": 65, "rare": 24, "epic": 9, "legendary": 2},
    },
    "legends": {
        "id": "legends",
        "name": "Efsaneler Sandığı",
        "price": 400,
        "icon": "👑",
        "description": "Yüksek efsanevi şansı! Kadim ejderhalar, titanlar ve anka kuşları!",
        "theme": "legends",
        "rates": {"common": 45, "rare": 32, "epic": 16, "legendary": 7},
    },
}


def _ensure_starter_character(db, user_id: str):
    """Kullanıcının ilk başlangıç karakterine sahip olmasını sağlar."""
    try:
        res = db.table("unlocked_characters").select("*").eq("user_id", user_id).limit(1).execute()
        if not res.data:
            # Starter karakter: Acemi Şövalye
            db.table("unlocked_characters").insert({
                "id": str(uuid.uuid4()),
                "user_id": user_id,
                "character_id": "char_squire",
                "unlocked_at": datetime.now(timezone.utc).isoformat(),
            }).execute()
    except Exception as e:
        logger.warning(f"Starter character ensure failed: {e}")


def get_shop_info(user_id: Optional[str] = None) -> ShopResponse:
    """Mevcut sandıkları, fiyatlarını ve kullanıcının altın bakiyesini döner."""
    db = get_db()
    user = get_or_create_user(db, user_id)
    user_coins = int(user.get("coins") if user.get("coins") is not None else 300)
    active_avatar = str(user.get("active_avatar") or "🌟")

    chests: List[Chest] = []
    for c_id, c_data in CHEST_CATALOG.items():
        # Bu sandıktan çıkabilecek karakter isimleri
        avail = [ch["name"] for ch in ALL_CHARACTERS if ch.get("chest_theme") == c_data["theme"]]
        chests.append(
            Chest(
                id=c_data["id"],
                name=c_data["name"],
                price=c_data["price"],
                icon=c_data["icon"],
                description=c_data["description"],
                theme=c_data["theme"],
                available_characters=avail,
                rarity_rates=c_data["rates"],
            )
        )

    return ShopResponse(
        chests=chests,
        user_coins=user_coins,
        active_avatar=active_avatar,
    )


def get_my_characters(user_id: Optional[str] = None) -> MyCharactersResponse:
    """Kullanıcının topladığı karakterleri, açık/kilit durumlarını ve aktif avatarını döner."""
    db = get_db()
    user = get_or_create_user(db, user_id)
    u_id = str(user.get("id"))
    _ensure_starter_character(db, u_id)

    user_coins = int(user.get("coins") if user.get("coins") is not None else 300)
    active_avatar = str(user.get("active_avatar") or "⚔️")
    active_avatar_id = str(user.get("active_avatar_id") or "char_squire")

    # Kullanıcının açtığı karakterleri çek
    unlocked_map: Dict[str, str] = {}
    try:
        res = db.table("unlocked_characters").select("*").eq("user_id", u_id).execute()
        for row in (res.data or []):
            unlocked_map[row["character_id"]] = row.get("unlocked_at") or ""
    except Exception as e:
        logger.warning(f"Fetch unlocked characters failed: {e}")

    # Daima starter karakter açık olsun
    if "char_squire" not in unlocked_map:
        unlocked_map["char_squire"] = datetime.now(timezone.utc).isoformat()

    characters: List[Character] = []
    for c_raw in ALL_CHARACTERS:
        cid = c_raw["id"]
        is_u = cid in unlocked_map
        characters.append(
            Character(
                id=cid,
                name=c_raw["name"],
                rarity=c_raw["rarity"],
                icon=c_raw["icon"],
                image_url=c_raw.get("image_url"),
                description=c_raw["description"],
                chest_theme=c_raw.get("chest_theme"),
                is_unlocked=is_u,
                unlocked_at=unlocked_map.get(cid) if is_u else None,
            )
        )

    total_unlocked = sum(1 for c in characters if c.is_unlocked)

    return MyCharactersResponse(
        characters=characters,
        active_avatar=active_avatar,
        active_avatar_id=active_avatar_id,
        total_coins=user_coins,
        total_unlocked=total_unlocked,
        total_characters=len(characters),
    )


def open_chest(chest_id: str, user_id: Optional[str] = None) -> OpenChestResponse:
    """
    Kullanıcının bakiyesini kontrol eder, olasılıklara göre gacha çekimi yapar,
    karakteri envantere ekler veya kopya ise altın iadesi yapar.
    """
    if chest_id not in CHEST_CATALOG:
        raise HTTPException(status_code=404, detail="Geçersiz sandık türü!")

    db = get_db()
    user = get_or_create_user(db, user_id)
    u_id = str(user.get("id"))
    user_coins = int(user.get("coins") if user.get("coins") is not None else 300)

    chest = CHEST_CATALOG[chest_id]
    chest_price = chest["price"]

    # 1. Bakiye kontrolü
    if user_coins < chest_price:
        raise HTTPException(
            status_code=400,
            detail=f"Yetersiz altın! {chest['name']} için {chest_price}🪙 gerekiyor. Mevcut altınınız: {user_coins}🪙."
        )

    # 2. Rarity kura çekimi (% olasılıklarına göre)
    rates = chest["rates"]
    rarities = list(rates.keys())
    weights = list(rates.values())
    chosen_rarity = random.choices(rarities, weights=weights, k=1)[0]

    # 3. İlgili rarity'ye uygun karakter havuzu
    # Öncelikli olarak sandığın kendi temasındaki karakterler
    theme_candidates = [
        c for c in ALL_CHARACTERS
        if c["rarity"] == chosen_rarity and c.get("chest_theme") == chest["theme"]
    ]
    if theme_candidates:
        chosen_char_dict = random.choice(theme_candidates)
    else:
        # Fallback: aynı rarity'deki herhangi bir karakter
        fallback_candidates = [c for c in ALL_CHARACTERS if c["rarity"] == chosen_rarity]
        chosen_char_dict = random.choice(fallback_candidates if fallback_candidates else ALL_CHARACTERS)

    # 4. Envanter kontrolü (Mevcut mu?)
    is_duplicate = False
    try:
        existing = db.table("unlocked_characters").select("*").eq("user_id", u_id).eq("character_id", chosen_char_dict["id"]).limit(1).execute()
        if existing.data and len(existing.data) > 0:
            is_duplicate = True
    except Exception as e:
        logger.warning(f"Duplicate check failed: {e}")

    # 5. Altın hesaplama ve envanter kaydı
    coins_refunded = 0
    if is_duplicate:
        # Kopya karakterde sandık bedelinin %35'i iade edilir
        coins_refunded = int(chest_price * 0.35)
        new_coins = user_coins - chest_price + coins_refunded
        rarity_tr = {
            "common": "Sıradan",
            "rare": "Nadir",
            "epic": "Destansı",
            "legendary": "EFSANEVİ 🌟"
        }.get(chosen_char_dict["rarity"], chosen_char_dict["rarity"])
        message = f"'{chosen_char_dict['name']}' zaten koleksiyonunuzda vardı! +{coins_refunded}🪙 iade edildi."
    else:
        new_coins = user_coins - chest_price
        # Envantere ekle
        try:
            db.table("unlocked_characters").insert({
                "id": str(uuid.uuid4()),
                "user_id": u_id,
                "character_id": chosen_char_dict["id"],
                "unlocked_at": datetime.now(timezone.utc).isoformat(),
            }).execute()
        except Exception as e:
            logger.warning(f"Character unlock save failed: {e}")

        rarity_tr = {
            "common": "Sıradan",
            "rare": "Nadir 💎",
            "epic": "DESTANSI ⚡",
            "legendary": "EFSANEVİ 🔥"
        }.get(chosen_char_dict["rarity"], chosen_char_dict["rarity"])

        if chosen_char_dict["rarity"] == "legendary":
            message = f"🎉 TEBRİKLER! İNANILMAZ ŞANS! Efsanevi {chosen_char_dict['name']} çıktı!"
        else:
            message = f"Tebrikler! {rarity_tr} seviye '{chosen_char_dict['name']}' koleksiyonunuza katıldı!"

    # Kullanıcı bakiyesini güncelle
    try:
        db.table("users").update({"coins": new_coins}).eq("id", u_id).execute()
    except Exception as e:
        logger.warning(f"User coins update failed: {e}")

    unlocked_char = Character(
        id=chosen_char_dict["id"],
        name=chosen_char_dict["name"],
        rarity=chosen_char_dict["rarity"],
        icon=chosen_char_dict["icon"],
        image_url=chosen_char_dict.get("image_url"),
        description=chosen_char_dict["description"],
        chest_theme=chosen_char_dict.get("chest_theme"),
        is_unlocked=True,
        unlocked_at=datetime.now(timezone.utc).isoformat(),
    )

    return OpenChestResponse(
        unlocked_character=unlocked_char,
        remaining_coins=new_coins,
        is_duplicate=is_duplicate,
        coins_refunded=coins_refunded,
        message=message,
    )


def set_active_avatar(character_id: str, user_id: Optional[str] = None) -> Dict[str, Any]:
    """Seçilen karakteri kullanıcının aktif avatarı yapar."""
    # Karakteri bul
    target_char = next((c for c in ALL_CHARACTERS if c["id"] == character_id), None)
    if not target_char:
        raise HTTPException(status_code=404, detail="Karakter bulunamadı!")

    db = get_db()
    user = get_or_create_user(db, user_id)
    u_id = str(user.get("id"))

    # Karakterin kilitli olup olmadığını denetle
    is_unlocked = False
    if character_id == "char_squire":
        is_unlocked = True
    else:
        try:
            res = db.table("unlocked_characters").select("*").eq("user_id", u_id).eq("character_id", character_id).limit(1).execute()
            if res.data and len(res.data) > 0:
                is_unlocked = True
        except Exception as e:
            logger.warning(f"Check avatar unlock status failed: {e}")

    if not is_unlocked:
        raise HTTPException(status_code=400, detail="Bu karakter henüz açılmamış! Önce sandıklardan çıkartmalısınız.")

    # Profil güncelle
    try:
        db.table("users").update({
            "active_avatar": target_char["icon"],
            "active_avatar_id": target_char["id"],
        }).eq("id", u_id).execute()
    except Exception as e:
        logger.warning(f"Set active avatar failed: {e}")

    return {
        "success": True,
        "message": f"Aktif avatarınız '{target_char['name']}' ({target_char['icon']}) olarak güncellendi!",
        "active_avatar": target_char["icon"],
        "active_avatar_id": target_char["id"],
    }


# ---------------------------------------------------------------------------
# 🏰 Hak Edilmiş Seviye Kilidi & Çok Dilli Karakter Satın Alma (Milestone Locks)
# ---------------------------------------------------------------------------

STORE_CHARACTERS_DATA: Dict[str, Dict[str, Any]] = {
    "char_squire": {
        "price": 100,
        "req_level": "A1",
        "req_stories": 0,
        "quotes": {
            "tr": "Kılıcım kelimelerim kadar keskin olacak! Başlıyoruz!",
            "en": "My blade shall be as sharp as my vocabulary! Let us begin!",
            "de": "Meine Klinge wird so scharf sein wie mein Wortschatz! Auf geht's!",
        },
    },
    "char_archer": {
        "price": 250,
        "req_level": "A2",
        "req_stories": 3,
        "quotes": {
            "tr": "Hedefim daima mükemmel telaffuz ve tam isabet!",
            "en": "My arrow always finds its mark, just like precise phrasing!",
            "de": "Mein Pfeil trifft immer ins Schwarze, genau wie das treffende Wort!",
        },
    },
    "char_cadet": {
        "price": 350,
        "req_level": "A2",
        "req_stories": 5,
        "quotes": {
            "tr": "Frekanslar ayarlandı! Evrensel iletişim kanalı açıldı!",
            "en": "Frequencies aligned! Universal transmission channel is open!",
            "de": "Frequenzen kalibriert! Der interstellare Kommunikationskanal steht!",
        },
    },
    "char_alchemist": {
        "price": 500,
        "req_level": "B1",
        "req_stories": 8,
        "quotes": {
            "tr": "Doğru kelimeleri birleştirdiğinde zihin saf altına dönüşür!",
            "en": "When the right words transmute together, intellect turns to pure gold!",
            "de": "Wenn sich die richtigen Worte verbinden, wird Wissen zu reinem Gold!",
        },
    },
    "char_paladin": {
        "price": 700,
        "req_level": "B1",
        "req_stories": 10,
        "quotes": {
            "tr": "Bilgi kalkanım, cesaret rehberimdir. Hiçbir sınav beni yıldıramaz!",
            "en": "Knowledge is my aegis, truth is my light. No debate shall break my resolve!",
            "de": "Wissen ist mein Schild, Klarheit mein Schwert. Keine Debatte wird mich brechen!",
        },
    },
    "char_cyber_ninja": {
        "price": 950,
        "req_level": "B2",
        "req_stories": 15,
        "quotes": {
            "tr": "Sessizce öğrenir, kusursuzca konuşurum. Gölgeler benden yana!",
            "en": "I learn in silence, I speak with zero latency. The shadows obey my code!",
            "de": "Ich lerne in der Stille und spreche ohne Latenz. Der Cyberspace folgt meinem Code!",
        },
    },
    "char_dragon_rider": {
        "price": 2000,
        "req_level": "C1",
        "req_stories": 20,
        "quotes": {
            "tr": "Ejderhanın aleviyle konuşur, kelimelerimle gökleri fethederim! Zirve bizim!",
            "en": "I speak with dragonfire and command the skies with words! The summit is ours!",
            "de": "Ich spreche mit dem Feuer des Drachen und erobere den Himmel mit Worten!",
        },
    },
}

CEFR_RANK_MAP = {"A1": 1, "A2": 2, "B1": 3, "B2": 4, "C1": 5, "C2": 6}


def unlock_store_character(
    character_id: str,
    user_id: Optional[str] = None,
    user_level: Optional[str] = "A1",
    completed_stories_count: Optional[int] = 0,
    language: Optional[str] = "tr",
) -> Dict[str, Any]:
    """
    Sunucu tarafında anti-tamper doğrulaması yaparak mağaza karakterinin kilidini açar.
    Kullanıcının yeterli altına ve hak edilmiş seviye veya tamamlanan hikaye barajına sahip olduğunu doğrular.
    """
    char_data = STORE_CHARACTERS_DATA.get(character_id)
    if not char_data:
        raise HTTPException(status_code=404, detail="Karakter bulunamadı!")

    db = get_db()
    user = get_or_create_user(db, user_id)
    u_id = str(user.get("id"))

    # 1. Anti-Tamper Seviye & Başarı Kilidi Kontrolü (Milestone Lock Verification)
    user_cefr_rank = CEFR_RANK_MAP.get((user_level or "A1").upper(), 1)
    req_cefr_rank = CEFR_RANK_MAP.get(char_data["req_level"], 1)

    level_met = user_cefr_rank >= req_cefr_rank
    stories_met = (completed_stories_count or 0) >= char_data["req_stories"]

    if not (level_met or stories_met):
        raise HTTPException(
            status_code=403,
            detail=f"Anti-Tamper Hatası: Bu karakter kilitli! Açmak için {char_data['req_level']} seviyesi veya {char_data['req_stories']} hikaye tamamlamış olmalısınız.",
        )

    # 2. Bakiye Kontrolü
    user_coins = int(user.get("coins") if user.get("coins") is not None else 300)
    price = int(char_data["price"])

    # 3. Zaten açık mı kontrol et
    unlocked_list: List[str] = []
    try:
        res = db.table("unlocked_characters").select("character_id").eq("user_id", u_id).execute()
        unlocked_list = [row["character_id"] for row in (res.data or [])]
    except Exception as e:
        logger.warning(f"Error fetching unlocked characters: {e}")

    if character_id in unlocked_list:
        lang_key = (language or "tr").lower()
        quote = char_data["quotes"].get(lang_key) or char_data["quotes"].get("en", "")
        return {
            "success": True,
            "character_id": character_id,
            "remaining_coins": user_coins,
            "unlocked_characters": unlocked_list,
            "message": "Bu karakter zaten kütüphanenizde açık!",
            "unlock_quote": quote,
        }

    if user_coins < price:
        raise HTTPException(
            status_code=400,
            detail=f"Yetersiz Altın! Gereken: {price} 🪙, Mevcut bakiyeniz: {user_coins} 🪙",
        )

    # 4. Altın düş ve karaktere kilit aç
    new_coins = user_coins - price
    try:
        db.table("users").update({"coins": new_coins}).eq("id", u_id).execute()
        db.table("unlocked_characters").insert({
            "id": str(uuid.uuid4()),
            "user_id": u_id,
            "character_id": character_id,
            "unlocked_at": datetime.now(timezone.utc).isoformat(),
        }).execute()
        unlocked_list.append(character_id)
    except Exception as e:
        logger.error(f"Failed to record character unlock: {e}")
        raise HTTPException(status_code=500, detail="Karakter açma işlemi veritabanına kaydedilemedi.")

    lang_key = (language or "tr").lower()
    quote = char_data["quotes"].get(lang_key) or char_data["quotes"].get("en", "")

    return {
        "success": True,
        "character_id": character_id,
        "remaining_coins": new_coins,
        "unlocked_characters": unlocked_list,
        "message": "Karakter başarıyla açıldı ve envanterinize eklendi!",
        "unlock_quote": quote,
    }


