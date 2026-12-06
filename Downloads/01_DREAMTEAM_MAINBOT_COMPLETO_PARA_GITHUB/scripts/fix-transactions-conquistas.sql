-- Corrige o ledger de transações para aceitar escritas sem item_type explícito.
ALTER TABLE public.player_transactions
    ADD COLUMN IF NOT EXISTS item_type VARCHAR(50);

UPDATE public.player_transactions
SET item_type = 'general'
WHERE item_type IS NULL;

ALTER TABLE public.player_transactions
    ALTER COLUMN item_type SET DEFAULT 'general';

ALTER TABLE public.player_transactions
    ALTER COLUMN item_type SET NOT NULL;

-- Tabela de ciclos de conquistas: discord_id é a chave primária; não existe coluna id.
CREATE TABLE IF NOT EXISTS public.player_conquista_cycles (
    discord_id VARCHAR(32) PRIMARY KEY,
    cycle_number INTEGER NOT NULL DEFAULT 1,
    baseline JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
