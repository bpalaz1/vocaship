-- 5-Vote Threshold & Bayesian Host Rating Migration
-- Run safely multiple times (idempotent) in Supabase SQL Editor.

ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS avg_host_rating numeric(4, 2) NOT NULL DEFAULT 0.00;

ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS host_rating_count integer NOT NULL DEFAULT 0;
