# JOJOSCORE V1 — INSTALAÇÃO (03/11/2026)

## ORDEM OBRIGATÓRIA

1. Faça backup do banco de produção e do bot atual.
2. Como o **SQL de Torneios V2 já foi executado**, **não precisa repeti-lo**.
3. No **Supabase → SQL Editor → New query**, execute **somente a migração nova**:
   `supabase/migrations/20261103_jojoscore_v1.sql`.
4. Confirme a criação de `jojo_official_matches` e `jojo_card_ratings`.
5. Atualize o **repositório do bot principal** com o conteúdo deste ZIP completo; faça deploy no Render.
6. O bot registra `/jojoscore` automaticamente no Discord na inicialização; confirme no log que os comandos foram registrados. Caso a instalação exija redeploy manual, execute a rotina já usada no seu projeto.
7. Faça um Desafio oficial entre dois times completos e confirme o JOJOSCORE no placar e em `/jojoscore`.
8. Faça uma partida de torneio de teste e confirme a nota na carta e as estatísticas oficiais, **sem comprar buy-in nem distribuir prêmios reais no teste**.
9. Confira `/mostrarcarta`, `/meutime` e `/mostrartime` com cartas que participaram da partida.
10. Confirme que Torre/Amistoso mostram notas no fim mas **não aumentam o ranking nem jogos oficiais**.

## COMO FUNCIONA

- Nota de partida começa em **6,0**, tem teto **10,0**, podendo cair abaixo de 6 por desempenho negativo.
- Conta gols, assistências, passes e conduções identificados pelo simulador, chutes, defesas de GK, bloqueios de VL e gols contra.
- Não adiciona sorteios nem modifica as probabilidades da partida.
- O JOJOSCORE **normaliza os pontos pela duração regulamentar**, para uma partida de 6 minutos não inflar automaticamente a média em comparação com uma partida de grupos de 3 minutos.
- Mostra as 6 notas e o MVP **somente ao final** de Amistoso, Torre, Desafio e Torneio V2.
- Somente **Desafios e Torneios V2** gravam JOJOSCORE oficial e contam na média histórica.
- A nova gravação de estatísticas de torneio passa a atualizar `user_cards` (jogos, gols, assistências, GK), `teams` (jogos/vitórias/empates/derrotas/gols) e `players` (gols/clean sheets). Antes, o Torneios V2 não contabilizava esses campos nas cartas.
- Notas em `/mostrarcarta`, `/meutime`, `/mostrartime` vêm exclusivamente de `jojo_card_ratings`.
- `/jojoscore` lista TOP 5 por GK, VL e PV **pela média**; número de partidas aparece junto do valor para avaliar amostras pequenas.
- As notas são ligadas ao ID permanente da carta, incluindo após transferência.
- **Não há backfill**: jogos anteriores à instalação continuam com stats históricos existentes, mas não recebem notas JOJOSCORE artificiais.

## PROTEÇÃO CONTRA DUPLICAÇÃO

- `jojo_official_matches.match_key` é chave primária (ex.: `torneio:123`, `desafio:INTERACTION_ID`).
- `jojo_card_ratings` tem chave `(match_key, card_id)`.
- No Torneios V2, o registro das notas + stats oficiais acontece na **mesma transação** que finaliza o confronto e avança a fase / paga prêmios. Retomar narração após reinício não duplica pontos.
- Se esquecer de rodar o SQL, o fechamento do torneio poderá falhar e ser retomável. **Faça SQL ANTES do deploy.**

## TESTES E LIMITAÇÕES

`npm test` executa a bateria do projeto com `test:jojoscore`. Validado localmente com mocks; **não testado contra o Supabase/Discord/Render reais**.

**Precisão de passes/dribles:** o motor tem eventos completos de finalização, mas não simula cada passe como evento independente. O JOJOSCORE contabiliza os passes e as conduções *identificados pelas jogadas de criação*, não uma contagem inventada de posse bola a bola. No futuro pode-se ampliar o registro de eventos do motor, sem alterar estas notas passadas.

**O painel de administração ainda não foi alterado.** Instruções para ele em `INSTRUCOES_PAINEL_ADMIN_JOJOSCORE.md`.


## COMPLEMENTO V2 — MVP oficial (após JOJOSCORE V1)

1. Com V1 já instalada, execute **`supabase/migrations/20261103_jojoscore_mvp_v2.sql`** no Supabase SQL Editor **antes do deploy**. Não execute novamente a migração de Torneios V2.
2. Atualize o bot e faça um Desafio oficial ou uma partida de torneio de teste.
3. MVP em vitória: maior nota entre os três jogadores do vencedor. Empates de liga/grupo: maior nota entre todos os seis. Torre e Amistoso só mostram MVP, sem aumentar estatística oficial.
4. `/mostrarcarta` mostra média, partidas oficiais, quantidade de MVPs e melhor nota; `/meutime`, `/mostrartime` e `/jojoscore` também exibem a contagem.
5. **Sem backfill:** partidas JOJOSCORE anteriores a este patch mantêm as notas, mas não recebem MVP retroativo; `is_mvp` começa `false` para elas.
6. Um índice parcial único garante **no máximo um MVP por partida**, e `match_key` impede duplicação em reprocessamentos e retomadas.
