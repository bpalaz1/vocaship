-- Custom / Subject Club desteği için public.events tablosuna opsiyonel sütunlar ekler.
-- Supabase SQL Editor üzerinde güvenle çalıştırabilirsiniz (idempotent).

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS custom_club_type TEXT,
  ADD COLUMN IF NOT EXISTS subject_category TEXT;
