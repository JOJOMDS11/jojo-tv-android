-- JOJOSTEAMLEGENDS: Torneios V2 (PostgreSQL/Supabase)
-- Execute no SQL Editor ANTES do deploy. Reexecutável. Não apaga torneios anteriores.
BEGIN;
CREATE TABLE IF NOT EXISTS public.tournaments (
 id BIGSERIAL PRIMARY KEY, name TEXT NOT NULL, date TEXT, time TEXT,
 format TEXT NOT NULL DEFAULT 'knockout', max_teams INTEGER NOT NULL DEFAULT 8,
 prize_1st BIGINT NOT NULL DEFAULT 0, prize_2nd BIGINT NOT NULL DEFAULT 0, prize_3rd BIGINT NOT NULL DEFAULT 0,
 status TEXT NOT NULL DEFAULT 'upcoming', created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.tournaments ALTER COLUMN date DROP NOT NULL;
ALTER TABLE public.tournaments ALTER COLUMN time DROP NOT NULL;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS guild_id VARCHAR(32);
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS channel_id VARCHAR(32);
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS announcement_message_id VARCHAR(32);
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS control_message_id VARCHAR(32);
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS draw_message_id VARCHAR(32);
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS game_duration_group INTEGER NOT NULL DEFAULT 180;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS game_duration_ko INTEGER NOT NULL DEFAULT 360;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS game_duration_league INTEGER NOT NULL DEFAULT 360;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS double_round BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS games_per_team INTEGER;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS buy_in_pc BIGINT NOT NULL DEFAULT 0;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS prizes_json JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS stage_no INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS stage_key TEXT;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS stage_meta JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ;
ALTER TABLE public.tournaments ADD COLUMN IF NOT EXISTS finished_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.tournament_registrations (
 id BIGSERIAL PRIMARY KEY, tournament_id BIGINT NOT NULL,
 team_id BIGINT NOT NULL, owner_discord_id VARCHAR(32) NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_dt_tour_reg_team ON public.tournament_registrations(tournament_id,team_id);
CREATE UNIQUE INDEX IF NOT EXISTS ux_dt_tour_reg_owner ON public.tournament_registrations(tournament_id,owner_discord_id);

CREATE TABLE IF NOT EXISTS public.dt_tournament_entries (
 tournament_id BIGINT NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
 team_id BIGINT NOT NULL, owner_discord_id VARCHAR(32) NOT NULL,
 team_name TEXT NOT NULL, overall INTEGER NOT NULL, lineup JSONB NOT NULL,
 entered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(tournament_id,team_id), UNIQUE(tournament_id,owner_discord_id)
);
CREATE TABLE IF NOT EXISTS public.dt_tournament_matches (
 id BIGSERIAL PRIMARY KEY, tournament_id BIGINT NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
 match_no INTEGER NOT NULL, stage_no INTEGER NOT NULL, phase TEXT NOT NULL, round_no INTEGER NOT NULL,
 group_code VARCHAR(4), team1_id BIGINT NOT NULL, team2_id BIGINT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','running','ready_resume','finished')),
 score1 INTEGER, score2 INTEGER, winner_id BIGINT,
 snapshot JSONB, runner_token TEXT, public_message_id VARCHAR(32), started_at TIMESTAMPTZ, finished_at TIMESTAMPTZ,
 UNIQUE(tournament_id,match_no), CHECK(team1_id <> team2_id)
);
CREATE INDEX IF NOT EXISTS idx_dt_tour_matches_next ON public.dt_tournament_matches(tournament_id,stage_no,status,match_no);
CREATE TABLE IF NOT EXISTS public.dt_tournament_awards (
 tournament_id BIGINT NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
 placement SMALLINT NOT NULL CHECK(placement BETWEEN 1 AND 3), reward_code TEXT NOT NULL,
 owner_discord_id VARCHAR(32) NOT NULL, quantity BIGINT NOT NULL CHECK(quantity>0),
 paid_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(tournament_id,placement,reward_code)
);
-- Auditoria financeira de inscrição: cada jogador paga uma única vez.
CREATE TABLE IF NOT EXISTS public.dt_tournament_buyins (
 tournament_id BIGINT NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
 owner_discord_id VARCHAR(32) NOT NULL, team_id BIGINT NOT NULL, amount BIGINT NOT NULL CHECK(amount>=0),
 balance_before BIGINT NOT NULL, balance_after BIGINT NOT NULL,
 paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY(tournament_id, owner_discord_id)
);

COMMIT;
