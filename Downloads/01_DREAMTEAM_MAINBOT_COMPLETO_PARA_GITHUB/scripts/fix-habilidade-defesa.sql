-- Corrige cartas que receberam Muralha/Pitbull na versão que gravava o bônus em stats.def.
-- Execute uma única vez no SQL Editor do Supabase, depois de fazer backup.
-- O valor em stats.def é o bônus antigo (8 a 12); ele é somado à defesa base e limitado a 99.

WITH cartas_corrigidas AS (
    SELECT
        id,
        LEAST(
            99,
            GREATEST(COALESCE(NULLIF(stats->>'defesa', '')::INTEGER, defesa, 0), 0)
            + GREATEST(COALESCE(NULLIF(stats->>'def', '')::INTEGER, 0), 0)
        ) AS nova_defesa
    FROM public.user_cards
    WHERE habilidade_equipada IN ('Muralha', 'Pitbull')
      AND stats IS NOT NULL
      AND stats ? 'def'
)
UPDATE public.user_cards AS uc
SET
    stats = (COALESCE(uc.stats, '{}'::jsonb) - 'def')
            || jsonb_build_object('defesa', cc.nova_defesa),
    defesa = cc.nova_defesa,
    updated_at = NOW()
FROM cartas_corrigidas AS cc
WHERE uc.id = cc.id;
