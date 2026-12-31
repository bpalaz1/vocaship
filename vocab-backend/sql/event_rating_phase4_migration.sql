-- Phase 4: Attendance Duration Gate, Rolling 20-Session Average & Super Host Badge
-- Run safely multiple times (idempotent) in Supabase SQL Editor.

ALTER TABLE public.event_attendees
    ADD COLUMN IF NOT EXISTS joined_at timestamptz NULL;

ALTER TABLE public.event_attendees
    ADD COLUMN IF NOT EXISTS left_at timestamptz NULL;

ALTER TABLE public.event_attendees
    ADD COLUMN IF NOT EXISTS duration_minutes integer NOT NULL DEFAULT 0;

ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS host_badge text NOT NULL DEFAULT 'new';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'users_host_badge_check'
    ) THEN
        ALTER TABLE public.users
            ADD CONSTRAINT users_host_badge_check
            CHECK (host_badge IN ('new', 'trusted', 'super'));
    END IF;
END $$;
