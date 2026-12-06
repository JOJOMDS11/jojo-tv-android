-- Execute no Supabase SQL Editor antes de atualizar o bot.
-- O canal por servidor é salvo na tabela guild_config existente.
CREATE TABLE IF NOT EXISTS public.mitadas_announcements (
    guild_id TEXT NOT NULL,
    event_key TEXT NOT NULL,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY(guild_id,event_key)
);
