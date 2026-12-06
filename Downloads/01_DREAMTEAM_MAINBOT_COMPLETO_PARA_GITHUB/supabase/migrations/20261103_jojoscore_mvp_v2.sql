-- JOJOSCORE MVP V2 — rode no Supabase SQL Editor ANTES do deploy do bot atualizado.
-- Requer 20261103_jojoscore_v1.sql já aplicada.
-- Não recalcula notas nem atribui MVPs a partidas antigas.
ALTER TABLE public.jojo_card_ratings
  ADD COLUMN IF NOT EXISTS is_mvp boolean NOT NULL DEFAULT false;

-- Garante no máximo um MVP oficial por partida, inclusive em empates.
CREATE UNIQUE INDEX IF NOT EXISTS jojo_card_ratings_one_mvp_per_match
  ON public.jojo_card_ratings(match_key) WHERE is_mvp = true;

-- Consulta opcional para confirmar a migração:
-- SELECT COUNT(*) AS jogos_com_mvp FROM public.jojo_card_ratings WHERE is_mvp;
