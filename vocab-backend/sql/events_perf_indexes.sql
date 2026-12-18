-- Performance indexes for Global Language Clubs (/events) discovery & managed lists
-- Safe to run multiple times (idempotent) in Supabase SQL Editor.

CREATE INDEX IF NOT EXISTS idx_events_visibility_scheduled_at
  ON public.events (visibility_status, scheduled_at);

CREATE INDEX IF NOT EXISTS idx_events_host_visibility_created
  ON public.events (host_id, visibility_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_event_attendees_event_user
  ON public.event_attendees (event_id, user_id);

CREATE INDEX IF NOT EXISTS idx_event_attendees_user
  ON public.event_attendees (user_id);
