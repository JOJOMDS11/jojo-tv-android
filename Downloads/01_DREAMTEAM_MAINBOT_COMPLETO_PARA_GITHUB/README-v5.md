# Haxball DreamTeam Bot — Visão geral e arquitetura (v5)

Este documento explica, sem mexer no código, como funciona o bot do Discord e como ele se conecta ao painel admin do `jojosdtadmin-main`.

## 1) O que é este projeto

O projeto `haxball-dreamteam-bot` é o "motor de gameplay" do sistema:

- gera cartas de jogadores
- distribui Purple Coins
- controla desafios, time, trocas, torneios e inventário
- gerencia habilidades, itens, raridades, time e cartas dos jogadores
- usa o Discord como interface principal

Ele é o sistema operacional da economia do jogo. A lógica principal fica no bot, em `src/`.

## 2) Estrutura prática do bot

Arquitetura conceitual:

- `src/bot.js` → inicia o bot, registra comandos e conecta ao Discord
- `src/commands/` → comandos do Discord (`/obter`, `/pacote`, `/elenco`, `/vender`, etc.)
- `src/database/` → conexão com PostgreSQL e modelos do banco
- `src/models/` → entidades e funções de domínio
- `src/utils/` → geração de cartas, raridades, cálculos e utilitários
- `assets/` → imagens e fontes usadas para renderizar cartas

## 3) Como o fluxo de jogo funciona

### 3.1. Criar jogador / obter carta

O fluxo típico é:

1. usuário usa `/obter` ou `/pacote`
2. o bot verifica cooldown, chance de raridade e inventário
3. gera uma carta com stats, raridade e dados do jogador
4. salva no banco
5. atualiza Purple Coins e/ou inventário
6. publica a resposta no Discord

### 3.2. Purple Coins

As Purple Coins são a moeda virtual do sistema. Elas podem ser:

- recebidas por recompensa
- gastas em compras de habilidade
- gastas em pacotes ou itens
- usadas em loja / marketplace / sistema de transação interno

O ponto principal é que a economia precisa ser consistente. O ideal é que qualquer gasto relevante seja feito em uma única transação SQL para evitar inconsistências.

### 3.3. Habilidades

As habilidades são um componente importante:

- o jogador equipa uma habilidade em uma carta ou em um perfil
- esse efeito altera stats ou bônus de performance
- o valor do efeito pode depender da raridade ou do tipo de habilidade
- existem compras e equips que precisam deixar rastreio claro

A parte delicada aqui é que não basta "gravar o JSON" no banco. Se a gente quiser evitar bugs de corrida, deve-se usar:

- transação com `UPDATE ... WHERE purple_coins >= valor`
- verificação em um único passo
- gravação de histórico em tabela separada

## 4) Banco de dados: o que importa

A base do bot usa PostgreSQL e possui tabelas como:

- `players` → dados dos usuários do Discord
- `cards` → cartas do inventário
- `teams` → times cadastrados
- `custom_templates` → templates de jogadores personalizados
- `tournaments` / outros módulos de eventos

Além disso, em uma aplicação em produção, as tabelas de economia / habilidades / histórico devem seguir uma estrutura mais forte, como:

- `player_skills` ou `player_habilidades`
- `player_transactions`
- `skill_purchases`
- `equip_history`

## 5) Como o bot e o admin se conectam

O projeto `haxball-dreamteam-bot` e o painel `jojosdtadmin-main` são duas camadas distintas:

- o bot é o sistema operacional de gameplay
- o admin é o painel para administrar, consultar e auditar dados

A relação ideal é:

- o bot grava dados no banco PostgreSQL
- o painel lê o banco para exibir:
  - jogadores
  - saldo de Purple Coins
  - histórico de gastos
  - elenco e cartas
  - torneios, recompensas, time e status geral

Em outras palavras, o admin não substitui o bot; ele apenas consulta e organiza a base de dados para suporte e gestão.

## 6) O que o admin precisa mostrar

O painel de administração deve ser capaz de responder perguntas como:

- quem comprou qual habilidade?
- quanto foi gasto em Purple Coins?
- quando ocorreu a compra?
- qual jogador recebeu ou equipou o item?
- houve inconsistência no saldo?
- houve compra sem equip ou com item desaparecido?

Para isso, é ideal criar uma tabela de histórico no banco, e o admin só lê essa tabela.

## 7) Regra de ouro para histórico de gastos

O registro de transação não deve ficar só no bot. Ele deve ser persistido no banco e consultado pelo painel.

Estrutura sugerida:

```sql
CREATE TABLE IF NOT EXISTS player_transactions (
  id SERIAL PRIMARY KEY,
  discord_user_id TEXT NOT NULL,
  discord_username TEXT,
  transaction_type TEXT NOT NULL,
  item_type TEXT NOT NULL,
  item_name TEXT,
  amount INTEGER NOT NULL DEFAULT 0,
  balance_after INTEGER,
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

Exemplos de tipos:

- `skill_purchase`
- `skill_equip`
- `package_purchase`
- `reward`
- `refund`
- `manual_adjustment`

Isso permite que o admin mostre um histórico limpo e auditável para cada jogador.

## 8) Como o bot deveria registrar transações

O bot deve gravar em duas etapas, dentro da mesma operação:

1. validar saldo e bloquear a compra
2. atualizar saldo e inserir o registro no histórico
3. confirmar tudo em uma transação

Exemplo conceitual:

```sql
BEGIN;

UPDATE players
SET purple_coins = purple_coins - 800
WHERE discord_user_id = $1 AND purple_coins >= 800;

-- se a linha acima afeta 0 linhas, aborta
INSERT INTO player_transactions (...)
VALUES (...);

COMMIT;
```

Se o update não afetar linhas, a compra falha sem custo e sem inventário inconsistente.

## 9) O papel do admin no controle do jogo

O painel admin deve servir como ferramenta de:

- auditoria de saldo
- revisão de compras e equips
- apoio a reclamações de "perdi moeda" / "minha habilidade sumiu"
- checagem de inconsistências por evento ou por jogador

Não é um sistema de gameplay. Ele não deve assumir a regra da economia pela boa vontade; ele deve apenas consultar e apresentar dados confiáveis.

## 10) Recomendação de implementação realista

Se a equipe quiser evoluir sem quebrar o bot atual, o caminho mais seguro é:

- manter o bot como fonte da regra operacional
- criar tabela `player_transactions` no banco
- escrever registro de compra/equip no mesmo ponto em que a ação é validada
- deixar o admin ler esse histórico
- em uma segunda etapa, migrar `player_habilidades` para tabela própria

## 11) Resumo curto

O `haxball-dreamteam-bot` é o coração do jogo: gera cartas, controla economia, inventário, dificuldade e aprendizado do sistema. O `jojosdtadmin-main` é o espelho administrativo: lê o banco, mostra jogadores e gastos, facilita suporte e reduz dúvidas do usuário.

A regra central é simples:

- o bot faz a mudança
- o banco guarda a fonte da verdade
- o admin consulta o histórico para auditoria e suporte

---

Se quiser, na próxima etapa eu posso transformar este `README-v5.md` em um documento ainda mais "operacional", com:

- diagrama de fluxo por compra de habilidade
- modelo SQL completo do histórico
- checklist de implementação do admin
- lista de rotas necessárias no painel para exibir o histórico
