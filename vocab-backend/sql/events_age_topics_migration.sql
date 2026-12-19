-- Migration: Add age_group, topic_tag, and topic_tags columns to public.events
-- Safe to run multiple times (idempotent)

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS age_group TEXT NOT NULL DEFAULT 'all';

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS topic_tag TEXT NOT NULL DEFAULT 'general';

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS topic_tags TEXT[] NOT NULL DEFAULT '{}';

CREATE INDEX IF NOT EXISTS idx_events_age_group
  ON public.events (age_group);

CREATE INDEX IF NOT EXISTS idx_events_topic_tag
  ON public.events (topic_tag);

CREATE INDEX IF NOT EXISTS idx_events_topic_tags_gin
  ON public.events USING GIN (topic_tags);
