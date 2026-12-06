-- Patrocínio V2 | Balanceamento 2026-11-02 + persistência de rerolls
-- Executar DEPOIS da migração 20261102_patrocinio_v2.sql.
-- Não apaga nenhum patrocinador Legacy nem muda contratos já assinados.
BEGIN;

CREATE TABLE IF NOT EXISTS public.patrocinio_ofertas_v2 (
    team_id BIGINT PRIMARY KEY,
    cycle_id BIGINT NOT NULL DEFAULT 0,
    pinned_code VARCHAR(50),
    offers JSONB NOT NULL DEFAULT '[]'::jsonb,
    rerolls_remaining SMALLINT NOT NULL DEFAULT 2 CHECK (rerolls_remaining BETWEEN 0 AND 2),
    free_current_available BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Atualiza exclusivamente os 12 códigos V2. Linhas antigas sem código ficam intactas.

UPDATE public.patrocinios
SET public_lines = '["⚔️ Ataque · 🛡️ Defesa · ⚡ Criação e contra-ataques"]'::jsonb,
    fixed_effects = '{"teamAttack": 1.5, "teamDefense": 1.5, "create": 0.02}'::jsonb,
    special_effects = '{"type": "counter_after_recovery", "chance": 0.04, "createBoost": 0.07}'::jsonb
WHERE codigo = 'monstro';

UPDATE public.patrocinios
SET public_lines = '["🧠 Criação de jogadas · 🎯 Assistências"]'::jsonb,
    fixed_effects = '{"create": 0.045, "assist": 0.05}'::jsonb,
    special_effects = '{"type": "second_chance_after_save", "chance": 0.1, "onTargetBoost": 0.03}'::jsonb
WHERE codigo = 'spraite';

UPDATE public.patrocinios
SET public_lines = '["🎯 Chutes no alvo · ⚽ Finalização e rebotes"]'::jsonb,
    fixed_effects = '{"onTarget": 0.05, "cardStats": {"pv": {"finalizacao": 2}}}'::jsonb,
    special_effects = '{"type": "rebound_recovery", "chance": 0.07, "createBoost": 0.06}'::jsonb
WHERE codigo = 'flanta';

UPDATE public.patrocinios
SET public_lines = '["🛡️ Defesa · 🧤 Defesa do goleiro"]'::jsonb,
    fixed_effects = '{"teamDefense": 2, "save": 0.015}'::jsonb,
    special_effects = '{"type": "early_block", "chance": 0.03, "nextCreateBoost": 0.03}'::jsonb
WHERE codigo = 'camelo';

UPDATE public.patrocinios
SET public_lines = '["🛡️ Defesa · 🚫 Bloqueio da criação rival · ⚡ Transições"]'::jsonb,
    fixed_effects = '{"teamDefense": 1.5, "oppCreate": -0.012}'::jsonb,
    special_effects = '{"type": "interception", "chance": 0.04, "createBoost": 0.05}'::jsonb
WHERE codigo = 'gudam';

UPDATE public.patrocinios
SET public_lines = '["🔥 Criação quando está perdendo · 🎯 Chutes quando empata · 🛡️ Defesa quando vence"]'::jsonb,
    fixed_effects = '{"create": 0.01, "trailingCreate": 0.07, "drawingOnTarget": 0.05}'::jsonb,
    special_effects = '{"type": "leading_defense", "multiplier": 1.05}'::jsonb
WHERE codigo = 'bemlboro';

UPDATE public.patrocinios
SET public_lines = '["🧠 Criação e assistências · 🎯 Chutes no alvo"]'::jsonb,
    fixed_effects = '{"create": 0.04, "assist": 0.05, "onTarget": 0.02}'::jsonb,
    special_effects = '{"type": "recover_failed_build", "chance": 0.05, "createBoost": 0.015, "onTargetBoost": 0.015}'::jsonb
WHERE codigo = 'jvidia';

UPDATE public.patrocinios
SET public_lines = '["⚔️ Ataque · 🎯 Chutes e finalização"]'::jsonb,
    fixed_effects = '{"teamAttack": 1, "onTarget": 0.05, "cardStats": {"pv": {"finalizacao": 3}}}'::jsonb,
    special_effects = '{"type": "blocked_shot_replay", "chance": 0.08}'::jsonb
WHERE codigo = 'naik';

UPDATE public.patrocinios
SET public_lines = '["🤝 Assistências e tabelas · ⚡ Criação · 🎯 Chutes no alvo"]'::jsonb,
    fixed_effects = '{"assist": 0.05, "comboCreate": 0.03, "create": 0.03, "onTarget": 0.03}'::jsonb,
    special_effects = '{"type": "special_table", "chance": 0.12, "createBoost": 0.05, "onTargetBoost": 0.03}'::jsonb
WHERE codigo = 'macdonalds';

UPDATE public.patrocinios
SET public_lines = '["⚔️ Ataque · 🛡️ Defesa · ➡️ Passe progressivo"]'::jsonb,
    fixed_effects = '{"teamAttack": 3, "teamDefense": 1}'::jsonb,
    special_effects = '{"type": "progressive_pass", "chance": 0.05, "createBoost": 0.06}'::jsonb
WHERE codigo = 'wock';

UPDATE public.patrocinios
SET public_lines = '["🌀 Dribles · ⚡ Criação · 🎯 Chutes no alvo"]'::jsonb,
    fixed_effects = '{"dribbleSuccess": 0.04, "create": 0.035, "onTarget": 0.025, "cardStats": {"vl": {"drible": 3}, "pv": {"drible": 3}}}'::jsonb,
    special_effects = '{"type": "individual_play", "chance": 0.12, "onTargetBoost": 0.04}'::jsonb
WHERE codigo = 'zina';

UPDATE public.patrocinios
SET public_lines = '["🛡️ Defesa · 🧤 Defesa do goleiro · ⚡ Contra-ataque"]'::jsonb,
    fixed_effects = '{"teamDefense": 1.5, "save": 0.02}'::jsonb,
    special_effects = '{"type": "block_to_counter", "chance": 0.03}'::jsonb
WHERE codigo = 'panax';

COMMIT;

-- Para conferir os 12 após executar:
-- SELECT codigo, fixed_effects, special_effects FROM public.patrocinios
-- WHERE codigo IS NOT NULL ORDER BY codigo;
