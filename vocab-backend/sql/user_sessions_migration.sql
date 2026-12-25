-- Concurrent Active Session Limit (Max 3 Devices) Migration
-- Stores per-JWT session records (jti) so oldest sessions can be auto-revoked
-- when a user logs in on more than MAX_CONCURRENT_SESSIONS devices.

CREATE TABLE IF NOT EXISTS public.user_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL,
    jti TEXT NOT NULL UNIQUE,
    device_label TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_active
    ON public.user_sessions (user_id, created_at ASC)
    WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_user_sessions_jti
    ON public.user_sessions (jti);
