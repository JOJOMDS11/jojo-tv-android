# Atualização Haxball DreamTeam — Torre, cartas e conquistas

## O que foi incluído

- `/torre`: campanha de 50 andares, 3 vidas diárias (horário America/Sao_Paulo), chefes, recompensas e cartas extras.
- Drops de cartas na Torre:
  - Andares 1–4: 45% de carta extra; pesos Bagre 75 / Médio 25.
  - 6–9: 45%; Bagre 45 / Médio 50 / GOAT 5.
  - 11–14: 45%; pesos informados Bagre 35 / Médio 55 / GOAT 5. Como somam 95, o seletor normaliza proporcionalmente para 100.
  - 16–19, 21–24 e 26–29: 45%; Bagre 30 / Médio 55 / GOAT 15.
  - 31–34: 60%; Bagre 25 / Médio 50 / GOAT 23 / Prime 2.
  - 36–44: 60%; Bagre 25 / Médio 50 / GOAT 20 / Prime 5. Inclui o chefe do andar 40.
  - 46–49: 80%; Médio 50 / GOAT 30 / Prime 20.
- `/obter` e `/pacote` exigem time registrado antes de gerar cartas ou iniciar cooldown.
- `/conquistas` reinicia o ciclo quando todas as 33 conquistas forem resgatadas. O progresso histórico dos jogadores não é zerado; as novas metas contam apenas o progresso após a linha-base do novo ciclo.
- `/resgatarconquista` abre o seletor direto das conquistas disponíveis. Também verifica o ciclo ao entrar diretamente pelo comando.
- `/ajuda` e `/novaseason` atualizados.
- Correções anteriores da engine, aliases de atributos e identificação de gols contra mantidas.
- A proteção de `src/routes/adminRoutes.js` com `ADMIN_API_KEY` foi preservada.

## Arquivos principais alterados

- `src/commands/torre.js`
- `src/commands/obter.js`
- `src/commands/pacote.js`
- `src/commands/conquistas.js`
- `src/commands/resgatarconquista.js`
- `src/commands/ajuda.js`
- `src/commands/novaseason.js`
- `src/commands/comprarpacote.js` (exporta a configuração de pacotes para a Torre)
- `src/commands/desafiar.js`
- `src/commands/amistoso.js`
- `src/utils/matchSimulator.js`
- `scripts/setup-torre-conquistas.sql`

## Instalação

1. Faça backup do repositório e do banco antes de substituir arquivos.
2. Substitua o conteúdo do projeto pelos arquivos deste pacote, preservando suas variáveis privadas no Render.
3. No Supabase SQL Editor, execute `scripts/setup-torre-conquistas.sql`. O script usa `CREATE TABLE IF NOT EXISTS` e não apaga dados existentes.
4. Faça commit e push para o GitHub; aguarde o deploy do Render.
5. Teste `/ajuda`, `/novaseason`, `/obter`, `/pacote`, `/conquistas`, `/resgatarconquista` e os subcomandos `/torre`.
6. Para validar bloqueio de obtenção: teste `/obter` e `/pacote` com uma conta que ainda não tenha registro em `teams`; a mensagem deve pedir `/registrartime` e não consumir cooldown.

## Observações

- Não há novas variáveis ENV para as mudanças desta atualização.
- As tabelas `tower_progress`, `tower_floor_history` e `player_conquista_cycles` também são criadas pelo código quando necessário; o SQL é oferecido para instalação explícita e conferência.
- A faixa 11–14 foi normalizada proporcionalmente porque os percentuais enviados totalizam 95%. Se a intenção era que os 5 pontos percentuais restantes fossem uma raridade específica, ajuste `FLOOR_CARD_DROPS` em `src/commands/torre.js`.
- Testes de sintaxe JavaScript não substituem um teste ponta a ponta com o Discord e o PostgreSQL de produção.

## Testes locais incluídos

- `node scripts/test-torre-config.js` — valida as chances de carta extra em todas as faixas, a distribuição configurada, a inclusão do andar 40 e a monotonicidade da curva de dificuldade.
- `find src -type f -name '*.js' -print0 | xargs -0 -n1 node --check` — verifica a sintaxe de todos os arquivos JavaScript em `src`.

Esses testes não substituem uma validação ponta a ponta com Discord e PostgreSQL de produção.
