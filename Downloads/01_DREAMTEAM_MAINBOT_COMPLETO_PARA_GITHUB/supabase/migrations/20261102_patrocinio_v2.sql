-- DreamTeam · Patrocínio V2
-- Migração aditiva: preserva IDs/linhas antigas de patrocinios e o vínculo teams.patrocinio_id.
-- Execute uma única vez no Supabase SQL Editor. O arquivo é idempotente para reexecução segura.

BEGIN;

-- 1) Amplia o catálogo legado sem apagar colunas utilizadas pelo painel antigo.
ALTER TABLE public.patrocinios
    ADD COLUMN IF NOT EXISTS codigo VARCHAR(50),
    ADD COLUMN IF NOT EXISTS grupo VARCHAR(40),
    ADD COLUMN IF NOT EXISTS titulo VARCHAR(100),
    ADD COLUMN IF NOT EXISTS public_lines JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS special_public TEXT,
    ADD COLUMN IF NOT EXISTS fixed_effects JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS special_effects JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.teams
    ADD COLUMN IF NOT EXISTS patrocinio_id INTEGER,
    ADD COLUMN IF NOT EXISTS data_patrocinio TIMESTAMPTZ;

-- 2) Tenta reconhecer os patrocinadores antigos, mantendo seus IDs originais.
UPDATE public.patrocinios
SET codigo = CASE
    WHEN lower(trim(nome)) LIKE '%monster%' OR lower(trim(nome)) LIKE '%monstro%' THEN 'monstro'
    WHEN lower(trim(nome)) LIKE '%sprite%' OR lower(trim(nome)) LIKE '%spraite%' THEN 'spraite'
    WHEN lower(trim(nome)) LIKE '%fanta%' OR lower(trim(nome)) LIKE '%flanta%' THEN 'flanta'
    WHEN lower(trim(nome)) LIKE '%camel%' OR lower(trim(nome)) LIKE '%camelo%' THEN 'camelo'
    WHEN lower(trim(nome)) LIKE '%gudam%' THEN 'gudam'
    WHEN lower(trim(nome)) LIKE '%marlboro%' OR lower(trim(nome)) LIKE '%bemlboro%' THEN 'bemlboro'
    WHEN lower(trim(nome)) LIKE '%nvidia%' OR lower(trim(nome)) LIKE '%jvidia%' THEN 'jvidia'
    WHEN lower(trim(nome)) LIKE '%nike%' OR lower(trim(nome)) LIKE '%naik%' THEN 'naik'
    WHEN lower(trim(nome)) LIKE '%macdonald%' OR lower(trim(nome)) LIKE '%mcdonald%' THEN 'macdonalds'
    WHEN lower(trim(nome)) LIKE '%wock%' THEN 'wock'
    WHEN lower(trim(nome)) LIKE '%zina%' THEN 'zina'
    WHEN lower(trim(nome)) LIKE '%panax%' THEN 'panax'
    ELSE codigo
END
WHERE codigo IS NULL;

-- Caso uma instalação antiga tenha duplicatas com o mesmo nome/código,
-- primeiro migra os times para o menor ID e só depois desmarca os IDs duplicados.
WITH ranked AS (
    SELECT id, codigo,
           first_value(id) OVER (PARTITION BY codigo ORDER BY id) AS canonical_id,
           row_number() OVER (PARTITION BY codigo ORDER BY id) AS rn
    FROM public.patrocinios
    WHERE codigo IS NOT NULL
), duplicated AS (
    SELECT id, canonical_id
    FROM ranked
    WHERE rn > 1
)
UPDATE public.teams t
SET patrocinio_id = d.canonical_id
FROM duplicated d
WHERE t.patrocinio_id = d.id;

WITH duplicated AS (
    SELECT id, codigo,
           row_number() OVER (PARTITION BY codigo ORDER BY id) AS rn
    FROM public.patrocinios
    WHERE codigo IS NOT NULL
)
UPDATE public.patrocinios p
SET codigo = NULL
FROM duplicated d
WHERE p.id = d.id AND d.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS ux_patrocinios_codigo
    ON public.patrocinios (codigo);

-- 3) Catálogo dos 12 patrocinadores. Chance e bônus condicionais ficam no JSON interno;
-- a interface pública utiliza apenas public_lines e special_public.
INSERT INTO public.patrocinios
    (nome, descricao, bonus_atributo, bonus_valor, custo_purple_coins, ativo,
     codigo, grupo, titulo, public_lines, special_public, fixed_effects, special_effects)
VALUES
('⚡ MONSTRO', 'Velocidade e pressão', 'v2', 0, 0, TRUE, 'monstro', 'Bebidas', 'Velocidade e pressão',
 ' ["+1,5 pontos de ataque e +1,5 de defesa.", "+4 p.p. na criação de jogadas."]'::jsonb,
 'Pode ativar um contra-ataque fulminante após recuperar a bola.',
 '{"teamAttack":1.5,"teamDefense":1.5,"create":0.04}'::jsonb,
 '{"type":"counter_after_recovery","chance":0.04,"createBoost":0.07}'::jsonb),
('🧠 SPRAITE', 'Criação e distribuição', 'v2', 0, 0, TRUE, 'spraite', 'Bebidas', 'Criação e distribuição',
 '["+3 p.p. na criação de jogadas.", "+5 p.p. na chance de assistência."]'::jsonb,
 'Pode gerar uma segunda oportunidade após uma finalização defendida.',
 '{"create":0.03,"assist":0.05}'::jsonb,
 '{"type":"second_chance_after_save","chance":0.05,"onTargetBoost":0.02}'::jsonb),
('🍊 FLANTA', 'Finalização e rebote', 'v2', 0, 0, TRUE, 'flanta', 'Bebidas', 'Finalização e rebote',
 '["+4 p.p. na chance de chute no alvo.", "+2 pontos de finalização para o PV."]'::jsonb,
 'Pode recuperar a bola após uma finalização bloqueada ou defendida e criar outra oportunidade.',
 '{"onTarget":0.04,"cardStats":{"pv":{"finalizacao":2}}}'::jsonb,
 '{"type":"rebound_recovery","chance":0.05,"createBoost":0.06}'::jsonb),
('🐪 CAMELO', 'Proteção defensiva', 'v2', 0, 0, TRUE, 'camelo', 'Tabaco', 'Proteção defensiva',
 '["+2 pontos de defesa.", "+2 p.p. na chance de defesa do goleiro."]'::jsonb,
 'Pode executar um bloqueio antecipado, interrompendo uma construção adversária antes da finalização.',
 '{"teamDefense":2,"save":0.02}'::jsonb,
 '{"type":"early_block","chance":0.03,"nextCreateBoost":0.03}'::jsonb),
('🚬 GUDAM', 'Recuperação de bola', 'v2', 0, 0, TRUE, 'gudam', 'Tabaco', 'Recuperação de bola',
 '["+2 pontos de defesa.", "-2,2 p.p. na criação adversária."]'::jsonb,
 'Pode interceptar uma construção adversária, recuperar a posse e iniciar uma transição ofensiva.',
 '{"teamDefense":2,"oppCreate":-0.022}'::jsonb,
 '{"type":"interception","chance":0.06,"createBoost":0.05}'::jsonb),
('🔥 BEMLBORO', 'Desempenho sob pressão', 'v2', 0, 0, TRUE, 'bemlboro', 'Tabaco', 'Desempenho sob pressão',
 '["Se estiver perdendo: +5 p.p. na criação.", "Se estiver empatando: +3 p.p. na chance de chute no alvo."]'::jsonb,
 'Fortalece o poder defensivo do time enquanto estiver ganhando.',
 '{"trailingCreate":0.05,"drawingOnTarget":0.03}'::jsonb,
 '{"type":"leading_defense","multiplier":1.03}'::jsonb),
('🟢 JVIDIA', 'Inteligência tática', 'v2', 0, 0, TRUE, 'jvidia', 'Tecnologia', 'Inteligência tática',
 '["+4 p.p. na criação de jogadas.", "+5 p.p. na chance de assistência."]'::jsonb,
 'Pode recuperar uma construção que falhou, permitindo uma nova tentativa na mesma posse.',
 '{"create":0.04,"assist":0.05}'::jsonb,
 '{"type":"recover_failed_build","chance":0.05,"createBoost":0.015,"onTargetBoost":0.015}'::jsonb),
('👟 NAIK', 'Finalização inteligente', 'v2', 0, 0, TRUE, 'naik', 'Tecnologia', 'Finalização inteligente',
 '["+5 p.p. na chance de chute no alvo.", "+3 pontos de finalização para o PV."]'::jsonb,
 'Pode transformar uma finalização bloqueada em uma nova oportunidade de chute.',
 '{"onTarget":0.05,"cardStats":{"pv":{"finalizacao":3}}}'::jsonb,
 '{"type":"blocked_shot_replay","chance":0.03}'::jsonb),
('🍟 MACDONALDS', 'Construção coletiva', 'v2', 0, 0, TRUE, 'macdonalds', 'Tecnologia', 'Construção coletiva',
 '["+5 p.p. na chance de assistência.", "+3 p.p. na criação de jogadas combinadas."]'::jsonb,
 'Pode iniciar uma tabela especial que prepara uma finalização.',
 '{"assist":0.05,"comboCreate":0.03}'::jsonb,
 '{"type":"special_table","chance":0.06,"createBoost":0.03,"onTargetBoost":0.02}'::jsonb),
('💜 WOCK', 'Domínio físico', 'v2', 0, 0, TRUE, 'wock', 'Linha premium', 'Domínio físico',
 '["+3 pontos de ataque.", "+2 pontos de defesa."]'::jsonb,
 'Pode transformar um passe progressivo em uma oportunidade especial de finalização.',
 '{"teamAttack":3,"teamDefense":2}'::jsonb,
 '{"type":"progressive_pass","chance":0.05,"createBoost":0.06}'::jsonb),
('💉 ZINA', 'Instinto técnico', 'v2', 0, 0, TRUE, 'zina', 'Linha premium', 'Instinto técnico',
 '["+3 pontos de drible para VL e PV.", "+4 p.p. na chance de sucesso em dribles."]'::jsonb,
 'Pode transformar uma jogada individual bem-sucedida em uma finalização imediata.',
 '{"dribbleSuccess":0.04,"cardStats":{"vl":{"drible":3},"pv":{"drible":3}}}'::jsonb,
 '{"type":"individual_play","chance":0.05,"onTargetBoost":0.02}'::jsonb),
('💊 PANAX', 'Resiliência', 'v2', 0, 0, TRUE, 'panax', 'Linha premium', 'Resiliência',
 '["+2 pontos de defesa.", "+3 p.p. na chance de defesa do goleiro."]'::jsonb,
 'Pode transformar um bloqueio defensivo em recuperação de posse e contra-ataque.',
 '{"teamDefense":2,"save":0.03}'::jsonb,
 '{"type":"block_to_counter","chance":0.03}'::jsonb)
ON CONFLICT (codigo) DO UPDATE SET
    nome = EXCLUDED.nome,
    descricao = EXCLUDED.descricao,
    ativo = TRUE,
    grupo = EXCLUDED.grupo,
    titulo = EXCLUDED.titulo,
    public_lines = EXCLUDED.public_lines,
    special_public = EXCLUDED.special_public,
    fixed_effects = EXCLUDED.fixed_effects,
    special_effects = EXCLUDED.special_effects;

-- 4) Contratos: 10 /desafiar concluídos, recompensa contratada entre 850 e 1.200 PC.
CREATE TABLE IF NOT EXISTS public.patrocinio_contratos (
    id BIGSERIAL PRIMARY KEY,
    team_id BIGINT NOT NULL,
    owner_discord_id VARCHAR(32) NOT NULL,
    sponsor_code VARCHAR(50) NOT NULL,
    sponsor_name VARCHAR(100) NOT NULL,
    match_goal SMALLINT NOT NULL DEFAULT 10 CHECK (match_goal = 10),
    matches_completed SMALLINT NOT NULL DEFAULT 0 CHECK (matches_completed >= 0 AND matches_completed <= 10),
    reward_pc INTEGER NOT NULL CHECK (reward_pc BETWEEN 850 AND 1200),
    status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','rescinded')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    rescinded_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_patrocinio_contratos_owner_status
    ON public.patrocinio_contratos (owner_discord_id, status, id DESC);
CREATE INDEX IF NOT EXISTS idx_patrocinio_contratos_team_history
    ON public.patrocinio_contratos (team_id, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS ux_patrocinio_contrato_ativo_time
    ON public.patrocinio_contratos (team_id)
    WHERE status = 'active';

-- 5) Migra vínculos antigos para contratos ativos sem mudar os IDs canônicos do catálogo.
-- A recompensa contratada é sorteada uma vez na migração e fica fixa até completar/rescindir.
INSERT INTO public.patrocinio_contratos
    (team_id, owner_discord_id, sponsor_code, sponsor_name, match_goal, matches_completed, reward_pc, status)
SELECT
    t.id,
    t.owner_discord_id,
    p.codigo,
    p.nome,
    10,
    0,
    (850 + floor(random() * 351))::INTEGER,
    'active'
FROM public.teams t
JOIN public.patrocinios p ON p.id = t.patrocinio_id
WHERE t.patrocinio_id IS NOT NULL
  AND p.codigo IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM public.patrocinio_contratos c
      WHERE c.team_id = t.id
  );

COMMIT;

-- Pós-migração: validar catálogo/contratos.
-- SELECT codigo, nome, grupo FROM public.patrocinios WHERE codigo IS NOT NULL ORDER BY grupo, nome;
-- SELECT status, count(*) FROM public.patrocinio_contratos GROUP BY status;
