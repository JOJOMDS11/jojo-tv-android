-- Haxball DreamTeam — Torre roguelike, relíquias, leilão persistente e reroll de stats
-- Compatível com PostgreSQL / Supabase. Idempotente: pode executar mais de uma vez.
-- O bot conecta diretamente ao PostgreSQL; RLS fica habilitado para bloquear acesso via anon REST.

BEGIN;

-- -----------------------------------------------------------------------------
-- 1) Ledger de transações: garante item_type não nulo (evita falha no /obter,
--    compra de vida, reroll, mercador, relíquias e escrow do leilão).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.player_transactions (
    id BIGSERIAL PRIMARY KEY,
    discord_user_id VARCHAR(64) NOT NULL,
    discord_username VARCHAR(255),
    transaction_type VARCHAR(50) NOT NULL,
    item_type VARCHAR(50) NOT NULL DEFAULT 'general',
    item_name VARCHAR(255),
    amount INTEGER NOT NULL DEFAULT 0,
    balance_before BIGINT,
    balance_after BIGINT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.player_transactions
    ADD COLUMN IF NOT EXISTS item_type VARCHAR(50);
UPDATE public.player_transactions SET item_type = 'general' WHERE item_type IS NULL;
ALTER TABLE public.player_transactions ALTER COLUMN item_type SET DEFAULT 'general';
ALTER TABLE public.player_transactions ALTER COLUMN item_type SET NOT NULL;
ALTER TABLE public.player_transactions ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.player_transactions ADD COLUMN IF NOT EXISTS balance_before BIGINT;
ALTER TABLE public.player_transactions ADD COLUMN IF NOT EXISTS balance_after BIGINT;

-- Não cria outro índice por discord_user_id: o índice existente
-- idx_player_transactions_user_created_at já cobre (discord_user_id, created_at DESC).
CREATE INDEX IF NOT EXISTS idx_player_transactions_type
    ON public.player_transactions (transaction_type);

-- -----------------------------------------------------------------------------
-- 2) Progresso da Torre e histórico de andares.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tower_progress (
    discord_id VARCHAR(32) PRIMARY KEY,
    season_key VARCHAR(7) NOT NULL,
    current_floor INTEGER NOT NULL DEFAULT 1,
    best_floor INTEGER NOT NULL DEFAULT 0,
    all_time_best_floor INTEGER NOT NULL DEFAULT 0,
    lives INTEGER NOT NULL DEFAULT 3,
    lives_reset_date DATE NOT NULL DEFAULT CURRENT_DATE,
    match_active BOOLEAN NOT NULL DEFAULT FALSE,
    match_token VARCHAR(64),
    match_started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.tower_progress ADD COLUMN IF NOT EXISTS lives_purchased_today SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE public.tower_progress ADD COLUMN IF NOT EXISTS lives_purchase_date DATE;
ALTER TABLE public.tower_progress ADD COLUMN IF NOT EXISTS active_buff JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.tower_progress ADD COLUMN IF NOT EXISTS active_buff_until_floor INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.tower_progress ADD COLUMN IF NOT EXISTS buff_history JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.tower_progress ADD COLUMN IF NOT EXISTS pending_buff_options JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.tower_progress ADD COLUMN IF NOT EXISTS pending_buff_floor INTEGER;
ALTER TABLE public.tower_progress ADD COLUMN IF NOT EXISTS equipped_relics JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.tower_progress ADD COLUMN IF NOT EXISTS pending_event JSONB;
ALTER TABLE public.tower_progress ADD COLUMN IF NOT EXISTS active_contract JSONB;
ALTER TABLE public.tower_progress ADD COLUMN IF NOT EXISTS second_chance_used BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS public.tower_floor_history (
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
    ON public.tower_progress (season_key, best_floor DESC, updated_at ASC);

-- -----------------------------------------------------------------------------
-- 3) Inventário permanente de relíquias. A UNIQUE impede duplicata de relíquia
--    por usuário; duplicatas encontradas no evento viram 250 PC no código.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tower_relic_inventory (
    relic_id BIGSERIAL PRIMARY KEY,
    discord_id VARCHAR(32) NOT NULL,
    relic_code VARCHAR(50) NOT NULL,
    acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    source VARCHAR(50) NOT NULL DEFAULT 'tower_event',
    CONSTRAINT tower_relic_inventory_user_code_key UNIQUE (discord_id, relic_code)
);

CREATE INDEX IF NOT EXISTS idx_tower_relic_inventory_user
    ON public.tower_relic_inventory (discord_id, acquired_at DESC);

-- -----------------------------------------------------------------------------
-- 4) Leilões persistentes. A tabela mantém a maior oferta atual e o usuário do
--    escrow; o valor é debitado no lance e reembolsado ao ser superado.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.card_auctions (
    auction_id VARCHAR(64) PRIMARY KEY,
    card_id BIGINT NOT NULL,
    seller_discord_id VARCHAR(32) NOT NULL,
    seller_tag VARCHAR(255),
    starting_bid INTEGER NOT NULL CHECK (starting_bid >= 500),
    current_bid INTEGER NOT NULL,
    highest_bidder_id VARCHAR(32),
    highest_bidder_tag VARCHAR(255),
    ends_at TIMESTAMPTZ NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    guild_id VARCHAR(32),
    channel_id VARCHAR(32),
    message_id VARCHAR(32),
    card_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    image_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT card_auctions_status_check CHECK (status IN ('active', 'closed', 'cancelled'))
);

ALTER TABLE public.card_auctions ADD COLUMN IF NOT EXISTS seller_tag VARCHAR(255);
ALTER TABLE public.card_auctions ADD COLUMN IF NOT EXISTS highest_bidder_id VARCHAR(32);
ALTER TABLE public.card_auctions ADD COLUMN IF NOT EXISTS highest_bidder_tag VARCHAR(255);
ALTER TABLE public.card_auctions ADD COLUMN IF NOT EXISTS guild_id VARCHAR(32);
ALTER TABLE public.card_auctions ADD COLUMN IF NOT EXISTS channel_id VARCHAR(32);
ALTER TABLE public.card_auctions ADD COLUMN IF NOT EXISTS message_id VARCHAR(32);
ALTER TABLE public.card_auctions ADD COLUMN IF NOT EXISTS card_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.card_auctions ADD COLUMN IF NOT EXISTS image_url TEXT;
ALTER TABLE public.card_auctions ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE public.card_auctions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_card_auctions_active_ends
    ON public.card_auctions (status, ends_at);
CREATE INDEX IF NOT EXISTS idx_card_auctions_card_status
    ON public.card_auctions (card_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_card_auctions_one_active_card
    ON public.card_auctions (card_id) WHERE status = 'active';

-- Bloqueio no banco: nenhuma outra rotina pode apagar uma carta ou transferi-la
-- enquanto houver leilão ativo. A liquidação do leilão muda status para 'closed'
-- na mesma transação antes de transferir, portanto continua permitida.
CREATE OR REPLACE FUNCTION public.prevent_active_auction_card_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM public.card_auctions
        WHERE card_id = OLD.id AND status = 'active'
    ) THEN
        IF TG_OP = 'DELETE' THEN
            RAISE EXCEPTION 'A carta está em um leilão ativo e não pode ser removida.';
        ELSIF NEW.discord_id IS DISTINCT FROM OLD.discord_id THEN
            RAISE EXCEPTION 'A carta está em um leilão ativo e não pode ser transferida.';
        END IF;
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_block_active_auction_card_delete ON public.user_cards;
CREATE TRIGGER trg_block_active_auction_card_delete
BEFORE DELETE ON public.user_cards
FOR EACH ROW EXECUTE FUNCTION public.prevent_active_auction_card_mutation();

DROP TRIGGER IF EXISTS trg_block_active_auction_card_transfer ON public.user_cards;
CREATE TRIGGER trg_block_active_auction_card_transfer
BEFORE UPDATE OF discord_id ON public.user_cards
FOR EACH ROW EXECUTE FUNCTION public.prevent_active_auction_card_mutation();

-- -----------------------------------------------------------------------------
-- 5) Reroll único por carta. FALSE para cartas existentes, permitindo uma
--    única rolagem paga; após o reroll o bot marca TRUE dentro da transação.
-- -----------------------------------------------------------------------------
ALTER TABLE public.user_cards
    ADD COLUMN IF NOT EXISTS stats_rerolled BOOLEAN NOT NULL DEFAULT FALSE;

-- -----------------------------------------------------------------------------
-- 6) RLS: estas tabelas são acessadas pelo backend do bot via conexão privada.
--    Não ofereça SELECT/INSERT anon/auth diretamente pelo Supabase REST.
-- -----------------------------------------------------------------------------
ALTER TABLE public.tower_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tower_floor_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tower_relic_inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.card_auctions ENABLE ROW LEVEL SECURITY;

COMMIT;

-- Verificação opcional após executar:
-- SELECT tablename, rowsecurity FROM pg_tables
-- WHERE schemaname = 'public'
--   AND tablename IN ('tower_progress','tower_floor_history','tower_relic_inventory','card_auctions');
-- SELECT column_name FROM information_schema.columns
-- WHERE table_schema='public' AND table_name='user_cards' AND column_name='stats_rerolled';
