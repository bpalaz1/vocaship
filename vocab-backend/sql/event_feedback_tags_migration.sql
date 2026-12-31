-- Phase 3: Anonymous Positive Feedback Tags & Per-Event Archive Ratings
-- Run safely multiple times (idempotent) in Supabase SQL Editor.

ALTER TABLE public.event_attendees
    ADD COLUMN IF NOT EXISTS feedback_tags text[] NOT NULL DEFAULT '{}';

ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS host_rating_tags jsonb NOT NULL DEFAULT '{}'::jsonb;
