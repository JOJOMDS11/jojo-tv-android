# JOJOSCORE MVP V2 — INSTALAÇÃO

Esta atualização parte do ZIP `DREAMTEAM_JOJOSCORE_BOT_COMPLETO_GOL_DE_OURO.zip` e preserva o Torneios V2 e o Gol de Ouro.

## Ordem obrigatória

1. Faça backup do banco e do bot atual.
2. **Já executou o SQL de JOJOSCORE V1?** Então execute **apenas** `supabase/migrations/20261103_jojoscore_mvp_v2.sql` no Supabase SQL Editor. Ele adiciona `is_mvp` e garante no máximo um MVP por partida. O SQL é seguro para ser executado mais de uma vez.
3. Só depois atualize o bot no Render, com o ZIP completo ou os arquivos do patch.
4. Faça um Desafio oficial de teste, confirme que o MVP pertence ao time vencedor e que `/mostrarcarta` mostra 🏆 MVPs. Confira `/jojoscore`.
5. Teste um empate em grupo/liga; o melhor JOJOSCORE dos dois times deve receber MVP.

## Regras

- Em vitória, MVP é obrigatoriamente de uma das três cartas do time vencedor, mesmo se uma carta derrotada tiver nota maior.
- Em empate, MVP é a maior nota da partida toda. Empates em grupos/liga são possíveis; mata-mata segue por Gol de Ouro.
- Contagem oficial de MVP só em Desafio e Torneio. Torre e Amistoso mostram o MVP daquela partida, **sem gravar** MVP oficial.
- Sem backfill: jogos anteriores à V2 conservam suas notas, mas não recebem MVP retroativo.
- Em empate técnico de notas há desempate por contribuições e depois ID da carta, seguindo o algoritmo já usado pelo JOJOSCORE V1.
- Não é necessário repetir o SQL de Torneios V2 ou de JOJOSCORE V1 se eles já foram aplicados.

## Testes

`npm test` passou localmente; veja `TESTES_JOJOSCORE_MVP_V2.log`. Testes do Discord e Supabase de produção ainda não foram executados.
