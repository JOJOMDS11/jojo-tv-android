-- Haxball DreamTeam: tabelas da Torre e ciclos repetíveis de conquistas.
-- Execute no Supabase SQL Editor se preferir criar as tabelas manualmente.
-- O bot também possui CREATE TABLE IF NOT EXISTS automático para estas estruturas.

CREATE TABLE IF NOT EXISTS tower_progress (
    discord_id VARCHAR(32) PRIMARY KEY,
    season_key VARCHAR(7) NOT NULL,
    current_floor INTEGER NOT NULL DEFAULT 1,
    best_floor INTEGER NOT NULL DEFAULT 0,
    all_time_best_floor INTEGER NOT NULL DEFAULT 0,
    lives INTEGER NOT NULL DEFAULT 3,
    lives_reset_date DATE NOT NULL,
    match_active BOOLEAN NOT NULL DEFAULT FALSE,
    match_token VARCHAR(64),
    match_started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tower_floor_history (
    discord_id VARCHAR(32) NOT NULL,
    season_key VARCHAR(7) NOT NULL,
    floor INTEGER NOT NULL,
    reward_coins INTEGER NOT NULL DEFAULT 0,
    pack_type VARCHAR(32),
    reward_cards JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (discord_id, season_key, floor)
);

CREATE INDEX IF NOT EXISTS idx_tower_progress_season_rank
    ON tower_progress (season_key, best_floor DESC, updated_at ASC);

CREATE INDEX IF NOT EXISTS idx_tower_history_user_season
    ON tower_floor_history (discord_id, season_key, floor);

CREATE TABLE IF NOT EXISTS player_conquista_cycles (
    discord_id VARCHAR(32) PRIMARY KEY,
    cycle_number INTEGER NOT NULL DEFAULT 1,
    baseline JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Ledger financeiro usado pelas recompensas da Torre.
-- Não substitui nem apaga uma tabela player_transactions já existente.
CREATE TABLE IF NOT EXISTS player_transactions (
    id SERIAL PRIMARY KEY,
    discord_user_id VARCHAR(64) NOT NULL,
    discord_username VARCHAR(255),
    transaction_type VARCHAR(50) NOT NULL,
    item_type VARCHAR(50),
    item_name VARCHAR(255),
    amount INTEGER NOT NULL DEFAULT 0,
    balance_before INTEGER,
    balance_after INTEGER,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
