# Brief para atualizar o JojosDTAdmin — Patrocínio V2

> Este documento é destinado à IA/desenvolvedor que fará a atualização do projeto administrativo (`jojohax.contato` / `padrejojos`). O Mainbot (`jojodsvideos`) já contém a lógica V2. **Não reimplementar o motor de partidas dentro do painel.**

## 1. Regra principal de compatibilidade

O schema administrativo existente possui `patrocinios` com `id`, `nome`, `descricao`, `bonus_atributo`, `bonus_valor`, `custo_purple_coins`, `ativo`, `criado_em`; `teams.patrocinio_id` é `INT` e `players.patrocinio_id` é legado.

A migração do Mainbot amplia `public.patrocinios` com:

- `codigo VARCHAR(50)` — chave estável (`monstro`, `spraite`, `flanta`, `camelo`, `gudam`, `bemlboro`, `jvidia`, `naik`, `macdonalds`, `wock`, `zina`, `panax`).
- `grupo`, `titulo`.
- `public_lines JSONB` — duas linhas fixas que podem aparecer ao usuário.
- `special_public TEXT` — descrição da habilidade especial, sem odds internas.
- `fixed_effects JSONB` e `special_effects JSONB` — valores do motor; não renderizar `chance`, `createBoost`, `onTargetBoost` ou outros parâmetros ocultos como parte da oferta pública.

**Não excluir nem recriar `patrocinios`, não renumerar IDs, não apagar `teams.patrocinio_id` e não apagar histórico.** O `codigo` é a chave V2; os IDs antigos continuam válidos como ponte de compatibilidade.

## 2. Tabela de contratos

A migração cria `patrocinio_contratos` com:

- `team_id`, `owner_discord_id`, `sponsor_code`, `sponsor_name`.
- `match_goal` (10), `matches_completed` (0–10), `reward_pc` (850–1200).
- `status`: `active`, `completed` ou `rescinded`.
- datas `created_at`, `updated_at`, `completed_at`, `rescinded_at`.

Há índice único parcial que impede mais de um contrato `active` para o mesmo time.

O Mainbot é fonte de verdade para progressão e pagamento. O painel deve apenas ler e apresentar status/progresso; não conceder PC nem atualizar progresso por conta própria.

## 3. Fluxo de contrato e economia

- Oferta tem 3 opções; patrocinador anterior/atual fica fixado no primeiro slot quando existir.
- Reroll substitui apenas um dos outros slots, mantendo o terceiro e seu valor.
- A recompensa exata da oferta fica gravada ao assinar; não recalcular após assinatura.
- Cada contrato requer 10 `/desafiar` concluídos.
- Ao concluir, o Mainbot paga `reward_pc` uma vez e marca `completed`.
- Rescisão custa `CEIL(reward_pc * 0.60)`, debitada pelo Mainbot; não há pagamento proporcional.
- Bônus por partida do jogador: vitória +4–9 PC; derrota/empate +3–7 PC.
- Os efeitos do patrocinador funcionam em `/desafiar`, `/amistoso` e `/torre`; somente `/desafiar` avança contrato.
- IA usa patrocinador em `/amistoso` e `/torre`, mas nunca recebe PC nem progresso.

## 4. Fonte de dados para análises de partidas

O schema existente em `api/_matchlog.js` já define `match_log` com:

- `p1_sponsor VARCHAR(80)`, `p2_sponsor VARCHAR(80)`.
- `p1_style`, `p2_style`, `p1_coach`, `p2_coach`.
- `meta JSONB NOT NULL DEFAULT '{}'::jsonb`.

O Mainbot grava `sponsorMetrics` dentro de `meta`:

```json
{
  "sponsorMetrics": {
    "team1": { "contra_ataque_monstro": 2, "rebote_flanta": 1 },
    "team2": { "interceptacao_gudam": 1 }
  }
}
```

No `/desafiar`, `team1` e `team2` em `meta.sponsorMetrics` já são convertidos para a ordem canônica do log (p1 = desafiante/iniciador, p2 = desafiado), mesmo quando o motor sorteia os lados internos. No `/amistoso` e `/torre`, p1 = jogador e p2 = IA.

Eventos de patrocinador atualmente registrados pelo motor:

- `contra_ataque_monstro`
- `segunda_chance_spraite`
- `rebote_flanta`
- `bloqueio_antecipado`
- `interceptacao_gudam`
- `recuperacao_construcao_jvidia`
- `finalizacao_repetida_naik`
- `tabela_especial`
- `passe_progressivo_wock`
- `jogada_individual_zina`
- `bloqueio_contra_panax`

A habilidade passiva do BEMLBORO é um modificador de defesa enquanto lidera o placar e não é contabilizada como evento aleatório; ela pode ser acompanhada por `p1_sponsor`/`p2_sponsor` e resultado.

## 5. Funcionalidades recomendadas para o painel

### Catálogo

- Listar os 12 códigos, nomes, grupo e título.
- Mostrar as duas linhas de benefício fixo e `special_public`.
- Não revelar probabilidades nem bônus condicionais escondidos.
- Permitir filtrar ativo/inativo sem apagar registros.

### Contratos

- Tabela com time, proprietário, patrocinador, progresso `matches_completed/match_goal`, PC prometidos, status e datas.
- Filtros por `active`, `completed`, `rescinded`, sponsor e intervalo de datas.
- Histórico de contratos por time/jogador.
- Nunca permitir ao painel editar PC, pagar recompensa ou alterar progresso sem uma ação administrativa explícita separada e auditada.

### Desempenho

- Win rate, gols pró/contra e amostra por patrocinador, separado por modo (`kind`).
- Comparação jogador/IA com `p1_sponsor` e `p2_sponsor`.
- Contagem de cada evento em `meta->'sponsorMetrics'` separada por lado.
- Separar partidas `/desafiar`, `/amistoso` e `arena`/Torre.
- Mostrar tamanho da amostra ao lado de todo percentual; evitar ranking sem mínimo de partidas.

Consultas de referência:

```sql
-- Contratos ativos
SELECT c.*, t.name AS team_name
FROM public.patrocinio_contratos c
LEFT JOIN public.teams t ON t.id = c.team_id
WHERE c.status = 'active'
ORDER BY c.updated_at DESC;

-- Resultado por patrocinador e modo (p1)
SELECT kind, p1_sponsor, COUNT(*) AS partidas,
       AVG(CASE WHEN winner = 1 THEN 1.0 WHEN winner = 0 THEN 0.5 ELSE 0.0 END) AS win_rate_com_empate_meio
FROM public.match_log
WHERE p1_sponsor IS NOT NULL
GROUP BY kind, p1_sponsor
ORDER BY kind, partidas DESC;

-- Métricas de eventos do patrocinador no lado p1
SELECT p1_sponsor, event_key, SUM(event_count) AS ativacoes
FROM public.match_log m
CROSS JOIN LATERAL jsonb_each_text(COALESCE(m.meta->'sponsorMetrics'->'team1', '{}'::jsonb)) AS e(event_key, event_count)
WHERE p1_sponsor IS NOT NULL
GROUP BY p1_sponsor, event_key
ORDER BY p1_sponsor, ativacoes DESC;
```

A fórmula exata de `winner` no painel deve respeitar a convenção já usada no `api/_matchlog.js`; validar os valores antes de publicar indicadores.

## 6. Segurança e limites

- Nunca incluir `.env`, URLs privadas de banco, tokens Discord ou segredos em exports.
- O painel deve respeitar RLS e autorização já usada pelo DTAdmin.
- Não expor `fixed_effects`/`special_effects` completos em endpoints públicos.
- Não assumir que a IA tem contrato ou recebe recompensas.
- Não migrar nem editar `players.patrocinio_id` sem confirmar o fluxo legado; V2 é associado ao time.

## 7. Critérios de aceite

1. Os 12 patrocinadores aparecem uma única vez e com `codigo` estável.
2. IDs e vínculos antigos continuam preservados.
3. Contratos ativos/completos/rescindidos são exibidos corretamente.
4. O progresso nunca avança por `/amistoso` ou `/torre`.
5. Métricas do `match_log` respeitam lado canônico e modo.
6. Odds e bônus condicionais ocultos não aparecem na interface pública.
7. Todas as consultas exibem contagem de partidas junto de win rate.
