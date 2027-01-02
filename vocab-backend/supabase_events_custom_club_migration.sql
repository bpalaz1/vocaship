-- Custom / Subject Club desteği için public.events tablosuna opsiyonel sütunlar ekler.
-- Supabase SQL Editor üzerinde güvenle çalıştırabilirsiniz (idempotent).

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS custom_club_type TEXT,
  ADD COLUMN IF NOT EXISTS subject_category TEXT;

-- events_club_type_check kısıtını 'custom' değerini de kabul edecek şekilde güncelle (idempotent)
ALTER TABLE public.events
  DROP CONSTRAINT IF EXISTS events_club_type_check;

ALTER TABLE public.events
  ADD CONSTRAINT events_club_type_check
  CHECK (club_type = ANY (ARRAY['speaking'::text, 'reading'::text, 'writing'::text, 'custom'::text]));
