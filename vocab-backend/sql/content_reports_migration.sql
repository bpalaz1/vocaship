-- Smart Report Flow & Graduated Moderation Queue Migration
-- Run safely multiple times (idempotent) in Supabase SQL Editor.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.content_reports (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id text NULL,
    reporter_id uuid NULL,
    reporter_email text NULL,
    reported_user_id uuid NULL,
    reported_user_email text NULL,
    category text NOT NULL CHECK (
        category IN (
            'audio_disruption',
            'off_topic',
            'disrespect',
            'spam',
            'harassment',
            'inappropriate_media',
            'other'
        )
    ),
    severity text NOT NULL CHECK (severity IN ('low', 'medium', 'critical')),
    details text NULL,
    status text NOT NULL DEFAULT 'pending' CHECK (
        status IN ('pending', 'warned', 'cooldown_24h', 'banned', 'dismissed')
    ),
    admin_note text NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_content_reports_status_created
    ON public.content_reports (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_content_reports_reported_user
    ON public.content_reports (reported_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_content_reports_reporter_created
    ON public.content_reports (reporter_id, created_at DESC);

-- 24-hour live events cooldown column on public.users (keeps vocab/reading open)
ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS events_cooldown_until timestamptz NULL;
