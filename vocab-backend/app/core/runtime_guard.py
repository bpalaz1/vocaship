import os
import json
import time
import asyncio
import logging
import threading
import urllib.request
from collections import deque
from typing import Any, Deque, Dict, Optional, Set, Tuple

logger = logging.getLogger("vocaship.runtime_guard")

MODEL_CHAIN = [
    "gemini-3.5-flash-lite",
    "gemini-flash-lite-latest",
    "gemini-3-flash-preview",
    "gemini-flash-latest",
]

AI_PROTECTED_KEYWORDS = (
    "stories",
    "speaking",
    "writing",
    "analyze",
    "/ai/enrich",
    "/ai/generate",
    "/reading/generate",
)

AI_RATE_LIMIT_PATHS = (
    "/ai/",
    "/api/v1/ai/",
    "/reading/generate",
    "/api/v1/reading/generate",
    "/speaking/",
    "/api/v1/speaking/",
    "/writing/analyze",
    "/api/v1/writing/analyze",
)

AUTH_RATE_LIMIT_PATHS = (
    "/auth/login",
    "/api/v1/auth/login",
    "/auth/register",
    "/api/v1/auth/register",
)

CRUD_LIMIT_PER_MIN = 240       # Klasör, deste, kart, çalışma ve GET istekleri
AI_LIMIT_PER_MIN = 30          # Yapay zekâ & sözlük uç noktaları (kullanıcı/IP başına)
AUTH_LIMIT_PER_15M = 10        # /auth/login ve /auth/register kaba kuvvet koruması
AUTH_WINDOW_SECONDS = 900.0    # 15 dakika

RATE_GUARD_SKIP_PREFIXES = (
    "/health",
    "/api/v1/health",
    "/admin",
    "/api/v1/admin",
    "/auth/me",
    "/api/v1/auth/me",
)

AI_MAINTENANCE_MESSAGE = (
    "Yapay zekâ servisi yoğunluk nedeniyle kısa süreli bakımda, "
    "kelime ve canlı ders modüllerini kullanabilirsiniz."
)


def _post_webhook_sync(url: str, text: str) -> None:
    try:
        clean_url = url.strip()
        if not clean_url:
            return
        if "api.telegram.org" in clean_url:
            # Telegram sendMessage endpoint (chat_id query param veya ADMIN_ALERT_CHAT_ID)
            chat_id = os.getenv("ADMIN_ALERT_CHAT_ID", "").strip()
            body: Dict[str, Any] = {"text": text}
            if chat_id:
                body["chat_id"] = chat_id
        elif "discord.com/api/webhooks" in clean_url or "discordapp.com/api/webhooks" in clean_url:
            body = {"content": text}
        else:
            body = {"text": text, "content": text}

        data = json.dumps(body).encode("utf-8")
        req = urllib.request.Request(
            clean_url,
            data=data,
            headers={"Content-Type": "application/json", "User-Agent": "VocaShip-Guard/1.0"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=5):
            pass
    except Exception as exc:
        logger.debug(f"[Webhook] Bildirim gönderilemedi: {exc}")


async def _post_webhook_async(url: str, text: str) -> None:
    await asyncio.to_thread(_post_webhook_sync, url, text)


def dispatch_critical_webhook(event_type: str, message: str, path: Optional[str] = None) -> None:
    """
    ADMIN_ALERT_WEBHOOK_URL tanımlıysa severity=='critical' olaylarda arka planda
    (asyncio.create_task veya daemon thread ile) anlık bildirim gönderir.
    """
    webhook_url = (os.getenv("ADMIN_ALERT_WEBHOOK_URL") or "").strip()
    if not webhook_url:
        return

    text = f"🚨 [VocaShip KRİTİK UYARI] {event_type}\n{message}"
    if path:
        text += f"\nEndpoint: {path}"

    try:
        loop = asyncio.get_running_loop()
        loop.create_task(_post_webhook_async(webhook_url, text))
    except RuntimeError:
        t = threading.Thread(target=_post_webhook_sync, args=(webhook_url, text), daemon=True)
        t.start()
    except Exception as exc:
        logger.debug(f"[Webhook] Task başlatılamadı: {exc}")


class RuntimeGuard:
    """
    Bellek içi + Supabase destekli Self-Healing & Rate-Guard çalışma zamanı yöneticisi.
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.ai_circuit_open: bool = False
        self.ai_circuit_auto_until: float = 0.0
        self.blocked_ips: Dict[str, float] = {}
        self.auth_blocked_ips: Dict[str, float] = {}
        self.suspended_user_ids: Set[str] = set()
        self.last_used_model: str = "gemini-3.5-flash-lite"
        self.last_model_version: str = ""
        self._gemini_error_timestamps: Deque[float] = deque(maxlen=30)
        self._ai_recent_calls: Deque[Tuple[float, bool]] = deque(maxlen=200)
        self._crud_windows: Dict[str, Deque[float]] = {}
        self._ai_windows: Dict[str, Deque[float]] = {}
        self._auth_windows: Dict[str, Deque[float]] = {}
        self._suspended_hydrated: bool = False

    def _prune_locked(self, now: float) -> None:
        expired_ips = [ip for ip, until in self.blocked_ips.items() if until <= now]
        for ip in expired_ips:
            self.blocked_ips.pop(ip, None)

        expired_auth_ips = [ip for ip, until in self.auth_blocked_ips.items() if until <= now]
        for ip in expired_auth_ips:
            self.auth_blocked_ips.pop(ip, None)

        if self.ai_circuit_auto_until and self.ai_circuit_auto_until <= now:
            self.ai_circuit_auto_until = 0.0

        while self._gemini_error_timestamps and now - self._gemini_error_timestamps[0] > 60.0:
            self._gemini_error_timestamps.popleft()

        while self._ai_recent_calls and now - self._ai_recent_calls[0][0] > 60.0:
            self._ai_recent_calls.popleft()

    def is_ai_circuit_active(self) -> bool:
        now = time.time()
        with self._lock:
            self._prune_locked(now)
            return self.ai_circuit_open or (self.ai_circuit_auto_until > now)

    def is_ai_protected_path(self, path: str) -> bool:
        p = (path or "").lower()
        return any(kw in p for kw in AI_PROTECTED_KEYWORDS)

    def set_ai_circuit_manual(self, enabled: bool) -> Dict[str, Any]:
        with self._lock:
            self.ai_circuit_open = bool(enabled)
            if not enabled:
                self.ai_circuit_auto_until = 0.0
                self._gemini_error_timestamps.clear()
        return self.get_status()

    def record_gemini_success(self) -> None:
        with self._lock:
            self._gemini_error_timestamps.clear()

    def record_ai_result(
        self,
        success: bool,
        actor: Optional[str] = None,
        detail: str = "",
        model_used: Optional[str] = None,
        model_version: Optional[str] = None,
    ) -> bool:
        """
        Her Gemini çağrısının sonucunu, kullanılan modeli ve Google'dan dönen gerçek
        model_version bilgisini kaydeder; son 1 dakikalık hata oranını günceller.
        """
        now = time.time()
        with self._lock:
            self._prune_locked(now)
            self._ai_recent_calls.append((now, bool(success)))
            if success:
                self._gemini_error_timestamps.clear()
                if model_used and str(model_used).strip():
                    self.last_used_model = str(model_used).strip()
                if model_version and str(model_version).strip():
                    self.last_model_version = str(model_version).strip()
                return False

        err_str = str(detail or "")
        if any(code in err_str for code in ("429", "503", "RESOURCE_EXHAUSTED", "UNAVAILABLE")):
            return self.record_gemini_error(err_str)
        return False

    def get_ai_error_rate_1m(self) -> float:
        now = time.time()
        with self._lock:
            self._prune_locked(now)
            total = len(self._ai_recent_calls)
            if total == 0:
                return 0.0
            failures = sum(1 for _, ok in self._ai_recent_calls if not ok)
            return round((failures / total) * 100.0, 1)

    def record_gemini_error(self, detail: str = "") -> bool:
        """
        1 dakikada 5+ ardışık Gemini 429/503 hatası olursa AI devre kesicisini
        3 dakikalığına (180 sn) otomatik açar ve telemetriye critical kayıt düşer.
        """
        now = time.time()
        auto_tripped = False
        with self._lock:
            self._prune_locked(now)
            self._gemini_error_timestamps.append(now)
            if len(self._gemini_error_timestamps) >= 5 and self.ai_circuit_auto_until <= now:
                self.ai_circuit_auto_until = now + 180.0
                auto_tripped = True

        if auto_tripped:
            try:
                from app.services.telemetry_service import record_telemetry

                record_telemetry(
                    event_type="auto_mitigation",
                    severity="critical",
                    message=(
                        "1 dakikada 5+ ardışık Gemini 429/503 hatası algılandı; "
                        "AI Güvenli Mod (circuit breaker) 3 dakikalığına otomatik devreye alındı. "
                        f"Son hata: {detail[:180]}"
                    ),
                    path="/ai/circuit-breaker",
                )
            except Exception:
                pass
        return auto_tripped

    def block_ip(self, ip: str, duration_seconds: int = 900) -> None:
        clean_ip = (ip or "").strip()
        if not clean_ip:
            return
        until = time.time() + max(60, int(duration_seconds))
        with self._lock:
            self.blocked_ips[clean_ip] = until

    @staticmethod
    def _is_auth_rate_path(path: str) -> bool:
        p = (path or "").lower().rstrip("/")
        return p in AUTH_RATE_LIMIT_PATHS

    @staticmethod
    def _is_ai_rate_path(path: str) -> bool:
        p = (path or "").lower()
        # TTS ses sentezi normal okuma/dinleme akışıdır, AI metin üretimi kotasına dahil etmeyelim
        if "/tts" in p:
            return False
        return any(kw in p for kw in AI_RATE_LIMIT_PATHS)

    def check_and_track_ip(
        self,
        ip: str,
        path: str,
        method: str = "GET",
        user_id: Optional[str] = None,
    ) -> Tuple[bool, Optional[str]]:
        """
        3 katmanlı hız sınırlandırma:
        1) Auth (/auth/login, /auth/register): IP başına 15 dakikada maks. 10 istek;
           aşılırsa yalnızca /auth uç noktalarını 15 dk kısıtlar.
        2) Yapay Zekâ (/ai/*, /reading/generate, /speaking/*): Kullanıcı/IP başına 1 dakikada 10 istek;
           global IP banı atmaz.
        3) Normal CRUD & Okuma (/folders, /decks, /cards, /study, GET vb.): 240 istek/dakika;
           hiçbir zaman 15 dakikalık IP banına yol açmaz.
        """
        clean_ip = (ip or "").strip()
        if not clean_ip or clean_ip in ("127.0.0.1", "::1", "localhost"):
            return False, None

        now = time.time()
        p = (path or "").lower()
        if any(p.startswith(pref) for pref in RATE_GUARD_SKIP_PREFIXES):
            return False, None

        is_auth_endpoint = self._is_auth_rate_path(p)
        is_ai_endpoint = (not is_auth_endpoint) and self._is_ai_rate_path(p)
        newly_auth_blocked = False

        with self._lock:
            self._prune_locked(now)

            # Admin tarafından manuel bloklanmış IP kontrolü
            if clean_ip in self.blocked_ips and self.blocked_ips[clean_ip] > now:
                remaining_min = max(1, int((self.blocked_ips[clean_ip] - now) / 60))
                return True, f"IP erişiminiz geçici olarak kısıtlandı ({remaining_min} dk kaldı)."

            # Katman 3: /auth/login ve /auth/register (10 istek / 15 dk, yalnızca /auth kısıtlanır)
            if is_auth_endpoint:
                if clean_ip in self.auth_blocked_ips and self.auth_blocked_ips[clean_ip] > now:
                    remaining_min = max(1, int((self.auth_blocked_ips[clean_ip] - now) / 60))
                    return True, f"Çok fazla kimlik doğrulama denemesi. Lütfen {remaining_min} dakika sonra tekrar deneyin."

                auth_win = self._auth_windows.get(clean_ip)
                if auth_win is None:
                    auth_win = deque(maxlen=AUTH_LIMIT_PER_15M + 5)
                    self._auth_windows[clean_ip] = auth_win
                while auth_win and now - auth_win[0] > AUTH_WINDOW_SECONDS:
                    auth_win.popleft()
                auth_win.append(now)

                if len(auth_win) > AUTH_LIMIT_PER_15M:
                    self.auth_blocked_ips[clean_ip] = now + AUTH_WINDOW_SECONDS
                    auth_win.clear()
                    newly_auth_blocked = True

            # Katman 2: Yapay Zekâ Uç Noktaları (10 istek / dakika, kullanıcı veya IP başına)
            elif is_ai_endpoint:
                actor_key = f"u:{user_id.strip()}" if (user_id and user_id.strip()) else f"ip:{clean_ip}"
                ai_win = self._ai_windows.get(actor_key)
                if ai_win is None:
                    ai_win = deque(maxlen=AI_LIMIT_PER_MIN + 5)
                    self._ai_windows[actor_key] = ai_win
                while ai_win and now - ai_win[0] > 60.0:
                    ai_win.popleft()
                if len(ai_win) >= AI_LIMIT_PER_MIN:
                    return True, "Yapay zekâ istek limitine ulaştınız (10 istek/dk). Lütfen 1 dakika bekleyip tekrar deneyin."
                ai_win.append(now)

            # Katman 1: Normal CRUD & Okuma İşlemleri (240 istek / dakika, 15 dk ban yok)
            else:
                crud_win = self._crud_windows.get(clean_ip)
                if crud_win is None:
                    crud_win = deque(maxlen=CRUD_LIMIT_PER_MIN + 10)
                    self._crud_windows[clean_ip] = crud_win
                while crud_win and now - crud_win[0] > 60.0:
                    crud_win.popleft()
                if len(crud_win) >= CRUD_LIMIT_PER_MIN:
                    return True, "Kısa sürede çok fazla istek gönderildi (240/dk). Lütfen birkaç saniye bekleyin."
                crud_win.append(now)

        if newly_auth_blocked:
            try:
                from app.services.telemetry_service import record_telemetry

                record_telemetry(
                    event_type="auth_rate_limit",
                    severity="warning",
                    message=(
                        f"Kimlik doğrulama kaba kuvvet koruması: {clean_ip} adresi 15 dakikada "
                        f"10+ /auth denemesi yaptığı için /auth uç noktalarında 15 dk kısıtlandı."
                    ),
                    path=path,
                    metadata={"ip": clean_ip, "scope": "auth_only", "block_minutes": 15},
                )
            except Exception:
                pass
            return True, "Çok fazla kimlik doğrulama denemesi algılandı. Giriş/kayıt işlemi 15 dakika süreyle kısıtlandı."

        return False, None

    def hydrate_suspended_users(self, db: Any) -> None:
        if self._suspended_hydrated:
            return
        if type(db).__name__ in ("FallbackDB", "FallbackDatabaseClient"):
            return
        try:
            res = db.table("users").select("id").eq("role", "suspended").execute()
            ids = {str(r["id"]).strip() for r in (res.data or []) if r.get("id")}
            with self._lock:
                self.suspended_user_ids.update(ids)
                self._suspended_hydrated = True
        except Exception as exc:
            logger.debug(f"[RuntimeGuard] Suspended kullanıcılar yüklenemedi: {exc}")

    def suspend_user(self, user_id: str, db: Any = None) -> bool:
        uid = (user_id or "").strip()
        if not uid:
            return False
        with self._lock:
            self.suspended_user_ids.add(uid)

        db_updated = False
        if db is not None and type(db).__name__ not in ("FallbackDB", "FallbackDatabaseClient"):
            try:
                db.table("users").update({"role": "suspended"}).eq("id", uid).execute()
                db_updated = True
            except Exception as exc:
                logger.warning(f"[RuntimeGuard] users.role='suspended' güncellenemedi: {exc}")
        return db_updated

    def is_user_suspended(self, user_id: Optional[str]) -> bool:
        uid = (user_id or "").strip()
        if not uid:
            return False
        with self._lock:
            return uid in self.suspended_user_ids

    def get_status(self) -> Dict[str, Any]:
        now = time.time()
        with self._lock:
            self._prune_locked(now)
            auto_rem = max(0, int(self.ai_circuit_auto_until - now)) if self.ai_circuit_auto_until > now else 0
            return {
                "ai_circuit_open": self.ai_circuit_open or (auto_rem > 0),
                "ai_circuit_manual": self.ai_circuit_open,
                "ai_circuit_auto_remaining_sec": auto_rem,
                "blocked_ips_count": len(self.blocked_ips),
                "blocked_ips": [
                    {
                        "ip": ip,
                        "remaining_sec": max(0, int(until - now)),
                    }
                    for ip, until in self.blocked_ips.items()
                ],
                "suspended_users_count": len(self.suspended_user_ids),
                "model_chain": list(MODEL_CHAIN),
                "last_used_model": self.last_used_model,
                "last_model_version": self.last_model_version or self.last_used_model,
                "ai_error_rate_1m": round(
                    (
                        sum(1 for _, ok in self._ai_recent_calls if not ok)
                        / len(self._ai_recent_calls)
                        * 100.0
                    )
                    if self._ai_recent_calls
                    else 0.0,
                    1,
                ),
            }


runtime_guard = RuntimeGuard()
