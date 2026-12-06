-- DREAMTEAM | Supabase PostgreSQL. Execute uma vez no SQL Editor ANTES de iniciar o bot.
-- Idempotente: NÃO apaga cartas, poderes, inventários, histórico nem moedas.
BEGIN;
ALTER TABLE user_cards ADD COLUMN IF NOT EXISTS purple_power VARCHAR(40);
ALTER TABLE user_cards ADD COLUMN IF NOT EXISTS orb_chance_used BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE user_cards ADD COLUMN IF NOT EXISTS orb_corruption_used BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE user_cards ADD COLUMN IF NOT EXISTS orb_exalted_used BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE IF NOT EXISTS orb_inventory (
  discord_id VARCHAR(32) NOT NULL,
  orb_code VARCHAR(16) NOT NULL CHECK (orb_code IN ('refino','wock','purple')),
  quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  PRIMARY KEY(discord_id, orb_code)
);
CREATE TABLE IF NOT EXISTS orb_usage_history (
  id BIGSERIAL PRIMARY KEY,
  card_id BIGINT NOT NULL,
  discord_id VARCHAR(32) NOT NULL,
  orb_code VARCHAR(16) NOT NULL,
  result VARCHAR(32) NOT NULL,
  rarity_before VARCHAR(40), rarity_after VARCHAR(40),
  overall_before INTEGER, overall_after INTEGER,
  stats_before JSONB, stats_after JSONB,
  purple_power VARCHAR(40),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(card_id, orb_code)
);
CREATE INDEX IF NOT EXISTS idx_orb_usage_card ON orb_usage_history(card_id,created_at);
-- Requer esquema-base DreamTeam Torre (migrations anteriores) já aplicado.
ALTER TABLE public.tower_progress ADD COLUMN IF NOT EXISTS highest_ascension_unlocked SMALLINT NOT NULL DEFAULT 0;
UPDATE public.tower_progress SET highest_ascension_unlocked = GREATEST(highest_ascension_unlocked, ascension_level);
-- Um andar pode ser completado novamente; histórico mantém primeira conquista e contabiliza repetições.
ALTER TABLE public.tower_floor_history ADD COLUMN IF NOT EXISTS repeat_wins INTEGER NOT NULL DEFAULT 0;
-- Mantém compatibilidade mesmo com instalações que nunca iniciaram um leilão.
CREATE TABLE IF NOT EXISTS public.card_auctions (
  auction_id VARCHAR(64) PRIMARY KEY,
  card_id BIGINT,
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
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE card_auctions ALTER COLUMN card_id DROP NOT NULL;
ALTER TABLE card_auctions ADD COLUMN IF NOT EXISTS item_type VARCHAR(8) NOT NULL DEFAULT 'card';
ALTER TABLE card_auctions ADD COLUMN IF NOT EXISTS orb_code VARCHAR(16);
CREATE INDEX IF NOT EXISTS idx_card_auctions_orb_active ON card_auctions (item_type, status,ends_at);
COMMIT;
