-- Quality & cooldown migration for Global Language Clubs (/events)
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS description TEXT;

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS event_cooldown_until TIMESTAMPTZ;
