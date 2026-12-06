-- JOJOSCORE V1 — Execute no Supabase SQL Editor ANTES de atualizar o Render.
-- Exige a migração 20261103_torneios_v2.sql já aplicada.
-- Não faz backfill e não modifica partidas antigas.
CREATE TABLE IF NOT EXISTS public.jojo_official_matches (
    match_key text PRIMARY KEY,
    kind text NOT NULL CHECK (kind IN ('desafio','torneio')),
    score1 integer NOT NULL DEFAULT 0,
    score2 integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.jojo_card_ratings (
    match_key text NOT NULL REFERENCES public.jojo_official_matches(match_key) ON DELETE CASCADE,
    card_id bigint NOT NULL,
    card_name text NOT NULL,
    position text NOT NULL CHECK (position IN ('GK','VL','PV')),
    rating numeric(3,1) NOT NULL CHECK (rating BETWEEN 0 AND 10),
    goals integer NOT NULL DEFAULT 0,
    assists integer NOT NULL DEFAULT 0,
    passes integer NOT NULL DEFAULT 0,
    dribbles integer NOT NULL DEFAULT 0,
    saves integer NOT NULL DEFAULT 0,
    blocks integer NOT NULL DEFAULT 0,
    own_goals integer NOT NULL DEFAULT 0,
    PRIMARY KEY(match_key,card_id)
);
CREATE INDEX IF NOT EXISTS jojo_card_ratings_card_idx ON public.jojo_card_ratings(card_id);
CREATE INDEX IF NOT EXISTS jojo_card_ratings_position_idx ON public.jojo_card_ratings(position,rating DESC);
-- Por segurança, não concede acesso de escrita anônimo às tabelas.
