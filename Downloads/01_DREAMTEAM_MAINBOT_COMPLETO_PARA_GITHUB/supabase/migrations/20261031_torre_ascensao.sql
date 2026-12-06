-- Haxball DreamTeam — Torre: ascensões, ledger por ascensão e garantia de baú de relíquia.
-- Seguro para reaplicar: todas as alterações usam IF NOT EXISTS ou recriam a PK desejada.

BEGIN;

ALTER TABLE public.tower_progress
    ADD COLUMN IF NOT EXISTS ascension_level SMALLINT NOT NULL DEFAULT 0;

ALTER TABLE public.tower_progress
    ADD COLUMN IF NOT EXISTS bosses_since_relic_event SMALLINT NOT NULL DEFAULT 0;

-- Jogadores que já haviam concluído a Torre antiga recebem a primeira ascensão.
UPDATE public.tower_progress
SET ascension_level = 1,
    current_floor = 1,
    best_floor = 0,
    completed_at = NULL
WHERE current_floor > 50
  AND ascension_level = 0;

ALTER TABLE public.tower_floor_history
    ADD COLUMN IF NOT EXISTS ascension_level SMALLINT NOT NULL DEFAULT 0;

-- Permite repetir os mesmos 50 andares em cada faixa de ascensão sem bloquear
-- a recompensa da segunda, terceira, quarta ou quinta run.
ALTER TABLE public.tower_floor_history
    DROP CONSTRAINT IF EXISTS tower_floor_history_pkey;

ALTER TABLE public.tower_floor_history
    ADD CONSTRAINT tower_floor_history_pkey
    PRIMARY KEY (discord_id, season_key, ascension_level, floor);

CREATE INDEX IF NOT EXISTS idx_tower_history_user_season_ascension
    ON public.tower_floor_history (discord_id, season_key, ascension_level, floor);

COMMIT;
