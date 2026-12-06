# Haxball DreamTeam — Atualização Roguelike, Reroll e Leilão

## O que foi incluído

### Torre
- `/torre comprarvida`: compra até duas vidas extras por dia. A primeira custa 1.000 PC e a segunda 2.500 PC. O limite diário fica salvo no PostgreSQL e as vidas extras entram no limite total de 5 vidas.
- Draft de 3 buffs antes de cada chefe. Apenas 1 buff fica ativo: vale para o chefe escolhido e para os andares comuns até antes do próximo chefe; há 15% de chance de quebrar após cada vitória em andar comum.
- Relíquias permanentes: inventário salvo no banco; o jogador equipa no máximo duas.
- `Núcleo Purple`: aumenta em 5 pontos percentuais a chance de carta extra nos andares que já possuem drop.
- `Segunda Chance`: evita uma perda de vida uma vez por temporada.
- Eventos aleatórios depois dos chefes: médico, baú de relíquia, laboratório, mercador e arena amaldiçoada. O baú aparece em 35% dos eventos de chefe; se o jogador passar um chefe sem receber uma relíquia, o próximo chefe garante um baú. A garantia só é consumida quando o baú é aberto e a relíquia (ou compensação por duplicata) é entregue.
- Contratos opcionais de chefe: Sem Misericórdia, Canhão de Vidro e Última Vida.
- Histórico antigo de buffs não concede mais bônus cumulativos. O buff anterior é encerrado automaticamente ao chegar no próximo chefe. Cada chefe derrotado aumenta a dificuldade da IA em +2 pontos percentuais no bloco seguinte.
- Eventos são processados em transação com lock da linha do jogador para impedir cobrança duplicada do Mercador por cliques repetidos.

### Reroll de atributos — `/rolarstats carta:<id>`
- O comando mostra atributos atuais, custo e pede confirmação antes de cobrar.
- Cada carta só pode fazer um reroll; a flag `stats_rerolled` é persistida no banco.
- O OVR, raridade, posição, habilidade e identidade da carta permanecem iguais; apenas os atributos são sorteados novamente dentro da faixa definida por `generateStats` para o OVR/posição.
- Custos configurados inicialmente (ajustáveis em `src/commands/rolarstats.js`):
  - Bagre: 250 PC
  - Médio: 750 PC
  - GOAT: 2.000 PC
  - Prime: 4.000 PC
  - Prime Purple: 6.500 PC
- Cartas em leilão ativo não podem receber reroll.

### Leilão persistente — `/leilao`
- Leilões e prazos ficam em `card_auctions`, não apenas em memória.
- O bot restaura os leilões ativos e os timers no `clientReady`.
- Um lance reserva o valor imediatamente, debitando as PC do licitante.
- Quando o lance é superado, o escrow anterior é reembolsado automaticamente.
- Ao terminar, a carta é transferida e o vendedor recebe o valor reservado; se a posse da carta estiver inconsistente ou ela estiver em um time, o leilão é cancelado e o maior lance é devolvido.
- O banco bloqueia exclusão/transferência de uma carta enquanto o leilão estiver ativo. A liquidação fecha o leilão na mesma transação antes de transferir a carta.

## Migração Supabase

Execute no Supabase → SQL Editor → New Query:

`supabase/migrations/20261031_torre_roguelike_leilao_reroll.sql`

A migração é idempotente e:
- garante `item_type` não nulo em `player_transactions`;
- cria/atualiza `tower_progress`, `tower_floor_history` e `tower_relic_inventory`;
- cria `card_auctions` e seus índices;
- adiciona `user_cards.stats_rerolled`;
- instala gatilhos que impedem apagar/transferir cartas em leilão ativo;
- ativa RLS nas tabelas novas da Torre e de leilão, sem expor essas tabelas pela API anon.

O bot acessa o PostgreSQL pelo backend. Não adicione políticas anon para essas tabelas.

## Instalação no Render

1. Faça backup do repositório e do banco.
2. Execute o SQL acima no Supabase.
3. Substitua os arquivos do projeto pelos arquivos deste pacote.
4. Faça commit e push para o GitHub.
5. Aguarde o deploy do Render.
6. Teste `/torre status`, `/torre comprarvida`, `/torre reliquias`, `/rolarstats carta:<id>` e crie um leilão de teste com uma carta não escalada.

Não há novas variáveis ENV.

## Testes recomendados após deploy

1. `/torre comprarvida`: confirmar os custos 1.000 PC e 2.500 PC; a terceira compra deve ser bloqueada no mesmo dia.
2. `/torre entrar`: escolher buff no menu e verificar que a seleção persiste ao reiniciar o bot.
3. `/torre reliquias`: equipar no máximo duas relíquias.
4. `/torre evento`: testar Mercador; confirmar que dois cliques não cobram duas vezes.
5. `/rolarstats carta:<id>`: cancelar sem cobrança; confirmar uma vez; tentar novamente e receber bloqueio.
6. `/leilao`: dar lance, superar com outra conta, verificar reembolso; deixar um leilão terminar e verificar transferência/crédito ao vendedor.
7. Reiniciar o Render com um leilão aberto e conferir a restauração do anúncio e do horário de encerramento.

A sintaxe dos arquivos JavaScript foi verificada localmente. Os fluxos de dinheiro, Supabase e Discord precisam ser confirmados no ambiente de produção com um leilão e uma carta de teste.

### Fusão de cartas
- A fusão já existe no comando `/trocarjogadores`; esta atualização não duplica nem altera essa mecânica.

## Ajustes de balanceamento e relíquias — 31/10/2026

- Buffs de chefe não acumulam: a aplicação considera somente `active_buff`; `buff_history` fica apenas como registro do último buff escolhido.
- Chegar no próximo chefe encerra o buff anterior automaticamente, inclusive para progresso legado.
- A IA recebe +2 pontos percentuais de dificuldade por chefe derrotado nos blocos seguintes (até +18 p.p. antes do último chefe na ascensão base).
- Proteção de azar de relíquias: 35% de chance de baú no evento; após um chefe sem relíquia recebida, a vitória sobre o próximo chefe libera um baú garantido. Ignorar o baú não zera a garantia.
- Os efeitos das cinco relíquias permanecem vinculados ao equipamento: Luvas do Titã (+3 DEF GK), Chuteira Fantasma (+4 DRI PV), Cérebro Tático (+2 ao atributo aumentado pelo buff), Núcleo Purple (+5 p.p. na chance de carta extra) e Segunda Chance (evita uma perda de vida uma vez por temporada).
