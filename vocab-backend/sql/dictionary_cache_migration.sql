-- Supabase / Postgres shared dictionary cache migration
-- Stores verified, context-aware word translations shared across all users.
-- Run in Supabase SQL Editor.

CREATE TABLE IF NOT EXISTS public.dictionary_cache (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    word text NOT NULL,
    target_lang text NOT NULL DEFAULT 'en',
    native_lang text NOT NULL DEFAULT 'tr',
    context_key text NOT NULL DEFAULT '',
    lemma text NOT NULL DEFAULT '',
    translation text NOT NULL,
    definition text NOT NULL DEFAULT '',
    phonetic text NOT NULL DEFAULT '',
    part_of_speech text NOT NULL DEFAULT '',
    example_target text NOT NULL DEFAULT '',
    example_native text NOT NULL DEFAULT '',
    notes text NOT NULL DEFAULT '',
    source text NOT NULL DEFAULT 'gemini',
    is_verified boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_dictionary_cache_lookup UNIQUE (word, target_lang, native_lang, context_key)
);

CREATE INDEX IF NOT EXISTS idx_dictionary_cache_word_langs
    ON public.dictionary_cache (word, target_lang, native_lang);
