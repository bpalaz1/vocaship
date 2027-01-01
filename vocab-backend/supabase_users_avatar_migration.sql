-- Add persistent avatar_url column to public.users so selected avatars render on /events and /classroom cards
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS avatar_url TEXT;
