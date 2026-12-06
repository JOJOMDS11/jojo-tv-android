# Correções — Haxball DreamTeam Bot

Data: 31/10/2026

## Equipar habilidade

- `/equiparhabilidade` deixa explícito que equipar custa **0 PC**. A operação consome apenas uma cópia da habilidade já comprada no inventário.
- O equipamento da carta e a retirada de uma unidade do inventário agora acontecem na mesma transação PostgreSQL. Se uma das gravações falhar, ocorre rollback.
- Depois do `COMMIT`, falhas ao editar a mensagem original do Discord não são mais tratadas como falha do equipamento. O bot tenta enviar uma confirmação alternativa por follow-up.
- A confirmação e a resposta final exibem o custo real da etapa: `0 PC · 1 unidade do inventário`.

## Correção dos atributos de defesa

- As habilidades **Muralha** e **Pitbull** agora aplicam o bônus na chave `defesa`, usada pelas cartas e pelo banco.
- Cartas que já receberam essas habilidades na versão antiga podem ter o bônus gravado incorretamente em `stats.def`. O script `scripts/fix-habilidade-defesa.sql` corrige esses registros antigos.
- A migração é opcional para quem ainda não equipou Muralha/Pitbull com a versão antiga. Faça backup e execute uma única vez no SQL Editor do Supabase; ela não foi executada automaticamente neste pacote.

## Patrocínio

- O código antigo do `handlePatrocinioInteraction` tentava importar `./commands/patrocinio` e esperava exports que não existem no comando atual.
- Removi esse handler legado. O fluxo atual é o comando `/patronicio`, implementado em `src/commands/patronicio.js`, que já gerencia o menu de seleção e seu coletor.

## Lembretes

- Corrigi os imports: `/obter`, `/pacote`, `/torre` e o roteador do bot agora apontam para `src/commands/lembrete.js`.
- Os tempos exibidos na ajuda conferem com o código: `/obter` 15 min (padrão), 10 min (Sub/Booster), 8 min (Purple); `/pacote` 2h30, 2h e 1h40; a Torre agenda para a renovação diária à meia-noite de Brasília.
- O lembrete tenta enviar DM e, se a DM estiver fechada, usa o canal onde o botão foi acionado. Como os timers ficam em memória, reiniciar o processo antes do horário cancela os lembretes pendentes.

## Conquistas e ajuda

- Conferidas diretamente as 33 recompensas configuradas em `src/commands/conquistas.js`: **20.871 PC por ciclo completo**.
- O valor total e a distribuição por grupo foram adicionados a `/dicas`, `/ajuda comando conquistas` e ao manual geral. A distribuição é: GOAT 1.736; Prime 2.150; Prime Purple 5.375; vitórias 2.022; gols 1.997; clean sheets 1.748; trocas 2.151; cartas 2.192; Magnata 1.500 PC.
- O texto explica que o ciclo reinicia depois do resgate de todas as 33 conquistas.

## Arquivos duplicados da raiz

- Removi `bot.js` e `ajuda.js` da raiz do pacote.
- O ponto de entrada efetivo é `src/bot.js` (`package.json`, Render e Nixpacks apontam para ele). Os comandos são carregados de `src/commands`, onde está `src/commands/ajuda.js`.
- O `bot.js` antigo da raiz usa caminhos como `./database` e `./commands` que não existem nesse nível, portanto não era o ponto de entrada válido.

## Verificações

- `node --check` em todos os arquivos JavaScript de `src` e `scripts`: aprovado.
- `npm test`: aprovado (testes existentes da Torre e novo teste isolado de equipamento).
- O novo teste verifica: chaves corretas de DEF, bônus de Muralha, consumo de apenas uma cópia, ausência de desconto de PC, commit em sucesso e rollback em falha.
- Não foi possível executar teste integrado com Discord/Supabase reais neste ambiente. O SQL de reparo de cartas antigas precisa ser executado manualmente quando aplicável.

## Observação preexistente

A auditoria encontrou um `require('../config/database')` sem destino em `src/models/Colecao.js`. Não há referência a esse módulo no código ativo pesquisado; por isso, não alterei esse arquivo legado nesta correção.
