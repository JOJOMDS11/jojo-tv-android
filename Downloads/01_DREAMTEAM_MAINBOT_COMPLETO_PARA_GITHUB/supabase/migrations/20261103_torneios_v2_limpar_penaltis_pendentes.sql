-- OPCIONAL. USE SOMENTE se houve partidas do Torneios V2 anterior com empate e
-- desempate por pênaltis salvos, mas AINDA NÃO FINALIZADAS.
-- Faça backup e pare o bot antes de executar. Não altera torneios concluídos.
-- Não execute como migração obrigatória para torneios novos.
BEGIN;

-- Verifica antes: partidas que precisam de nova simulação com Gol de Ouro.
SELECT id, tournament_id, match_no, phase, status,
       snapshot->>'score1' AS score1, snapshot->>'score2' AS score2
FROM dt_tournament_matches
WHERE phase IN ('playin','knockout','third','final')
  AND status IN ('running','ready_resume')
  AND snapshot IS NOT NULL
  AND (snapshot ? 'pens_winner_id' OR snapshot ? 'penalties')
  AND snapshot->>'score1' = snapshot->>'score2'
  AND winner_id IS NULL
ORDER BY tournament_id, match_no;

-- Exclui somente snapshots NÃO concluídos que foram empatados e resolvidos
-- por penalidades no código antigo. Ao retomar, simula uma NOVA partida completa.
-- Nunca muda placares finais, classificados, cobranças ou prêmios já pagos.
UPDATE dt_tournament_matches
SET snapshot = NULL,
    status = 'pending',
    runner_token = NULL,
    started_at = NULL,
    public_message_id = NULL
WHERE phase IN ('playin','knockout','third','final')
  AND status IN ('running','ready_resume')
  AND snapshot IS NOT NULL
  AND (snapshot ? 'pens_winner_id' OR snapshot ? 'penalties')
  AND snapshot->>'score1' = snapshot->>'score2'
  AND winner_id IS NULL
RETURNING id, tournament_id, match_no, phase, status;

COMMIT;
