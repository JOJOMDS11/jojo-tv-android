# FUTURO PAINEL ADMIN — JOJOSCORE

**Escopo:** documento de integração futura; o site `jojosdtadmin` NÃO foi modificado nesta entrega. O bot é a fonte das notas.

## Dados (Supabase PostgreSQL)

- `jojo_official_matches`: `match_key`, `kind` (`desafio` ou `torneio`), `score1`, `score2`, `created_at`.
- `jojo_card_ratings`: `match_key`, `card_id`, `card_name`, `position`, `rating`, `goals`, `assists`, `passes`, `dribbles`, `saves`, `blocks`, `own_goals`, `is_mvp` (bool da migração V2).
- FK `jojo_card_ratings.match_key` -> `jojo_official_matches.match_key`.
- Unicidade `(match_key,card_id)` garante uma nota por carta por partida.
- `user_cards` continua com os stats oficiais históricos e agora recebe partidas de torneio.

## Consultas recomendadas para API ADMIN protegida

```sql
-- TOP 5 por posição (troque GK por VL/PV).
SELECT card_id, MAX(card_name) AS jogador, COUNT(*) AS partidas,
       ROUND(AVG(rating), 2) AS media, MAX(rating) AS melhor,
       SUM(goals) AS gols, SUM(assists) AS assistencias,
       SUM(saves) AS defesas, SUM(blocks) AS bloqueios,
       COUNT(*) FILTER (WHERE is_mvp) AS mvps
FROM jojo_card_ratings WHERE position = 'GK'
GROUP BY card_id
ORDER BY AVG(rating) DESC, COUNT(*) DESC, card_id ASC
LIMIT 5;

-- Evolução de uma carta por partida (mais recente primeiro).
SELECT m.created_at, m.kind, r.position, r.rating, r.goals,
       r.assists, r.passes, r.dribbles, r.saves, r.blocks
FROM jojo_card_ratings r
JOIN jojo_official_matches m USING (match_key)
WHERE r.card_id = 965
ORDER BY m.created_at DESC
LIMIT 50;
```

## Futuro UI

- Aba `🌟 JOJOSCORE` com filtros: posição GK/VL/PV, tipo de partida (Desafio/Torneio), últimos 7/30 dias, total.
- Ranking com média, número de partidas e melhor nota (evitar ranquear um único jogo como meta definitiva).
- Detalhe da carta: curva de notas, gols, assistências, ações e vezes MVP (agora `jojo_card_ratings.is_mvp` em V2; somente jogos após instalar o patch recebem essa marcação).
- Registrar métricas e criar consultas com **API autenticada do servidor**; nunca colocar `DATABASE_URL`, chave service-role ou token do bot no navegador.
- Verificar os limites do bot e adicionar paginação e cache ao painel antes de publicar ranking grande.

## Regras

Nunca somar notas de amistoso ou Torre no ranking oficial. O algoritmo do JOJOSCORE é do bot (`src/utils/jojoscore.js`), não deve ser reproduzido com fórmula diferente no painel.
