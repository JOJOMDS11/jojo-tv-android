# Instalação do HOTFIX — JojosTeamLegends

Este ZIP contém o **bot inteiro**, incluindo `src/`, `scripts/`, `supabase/`, `assets/`, configuração e notas. Não inclui tokens, variáveis secretas `.env` ou `node_modules`.

## Ordem de instalação (obrigatória)

1. Faça backup do banco do mainbot (Supabase/PostgreSQL) e do repositório/branch atual.
2. No **Supabase SQL Editor do banco do BOT**, execute:
   `supabase/migrations/20261103_hotfix_cards_and_purpleprime.sql`
   A migração é idempotente. Ela cria o campo `user_cards.position_changed` e `borda_codes.exclusivo_card_id`, **sem modificar cartas antigas**.
3. Confira se as migrações anteriores do bot (Orbs e Economia da Torre) já foram aplicadas na produção. Não execute scripts antigos cegamente se já foram aplicados; confira o histórico da sua instalação.
4. Faça o deploy do projeto completo no repositório do **mainbot**, nunca num dos sites administrativos. Preserve suas variáveis e credenciais existentes no Render.
5. Instale dependências normalmente (`npm ci`, se estiver fazendo instalação local) e inicie o bot (`npm start`). Os comandos slash já existentes mantêm seus nomes, portanto não é necessário redesenhar comandos; o bot registra comandos na inicialização.
6. Após testar uma carta nova, teste `/orb inventario`, `/orb usar` e confira o saldo explícito no resultado; depois verifique `/torre entrar` e o Mercador. **Não teste consumo de Orbs raras sem antes fazer backup/usar conta de teste.**
7. **Somente KNK #965:** depois de confirmar no banco que é a carta correta e que de fato está sem fundo/borda personalizados, execute manualmente `node scripts/repair-knk-965.js` no ambiente conectado ao PostgreSQL. O script verifica ID, nome, raridade e se os cosméticos estão vazios; caso contrário, não altera a carta. **Não há backfill de outras Purple Prime antigas.** A operação é segura para repetir: um visual já salvo é preservado.

## Purple Orbe: diferença entre teste e banco real

A lógica de uso atualiza o inventário na mesma transação que a carta, confirma exatamente uma linha atualizada e relê a quantidade. O teste automatizado confirma **10 → 9** para um despertar bem-sucedido e que uma segunda tentativa não debita. Não foi possível consultar o histórico do usuário que relatou 10 → 10 na produção; por isso o hotfix **não altera saldos antigos** nem assume que houve estorno. Acompanhe `/orb inventario` depois da atualização e compare com `orb_inventory` e `orb_usage_history` no PostgreSQL se houver nova divergência.

## Testes

- `npm test`
- `npm run test:hotfix`
- `node scripts/test-orbs.js` (inclui Purple Orbe 10 → 9)
- `node scripts/test-orb-result-image.js` (publicação do resultado e imagem)

A migração deve vir antes do código novo: o bot passa a usar `position_changed` nos novos INSERTs. A ausência da migração impedirá o registro de algumas cartas.

## Alterações não incluídas

Não há alteração de probabilidade das Orbs, de drops comuns de fragmentos, das chances de patrocinadores nem backfill geral das cartas Purple Prime existentes.
