# DREAMTEAM — atualização Orbs, Prime Purple e Torre

Esta é uma cópia **completa do código do bot** baseada no ZIP (9), com o novo sistema de Orbs. Use a pasta inteira ao implantar. As cartas, contas, moedas e históricos são preservados: **não apague o banco de dados**.

## Ordem de instalação (importante)

1. **Faça backup** do PostgreSQL do Supabase, principalmente `user_cards`, `players`, `tower_progress`, `tower_floor_history` e `card_auctions`.
2. Abra o **Supabase → SQL Editor** e execute `supabase/migrations/20261103_orbs_torre_mercado.sql`. Este mesmo arquivo foi entregue separadamente como `SUPABASE_DREAMTEAM_ORBS.sql`. A migração é idempotente (pode ser executada novamente), **não apaga os dados existentes**, e presume que o esquema-base da Torre das migrações anteriores já existe.
3. Atualize o código do bot com esta pasta; mantenha suas próprias variáveis de ambiente, tokens e URLs em `.env`/painel da hospedagem. Instale as dependências com `npm ci` e inicie com `npm start`.
4. Confirme que o bot registrou os slash commands `/orb`, `/torre desistir`, `/torre lojaorbs` e `/leilao orb` no servidor. O registro é disparado pelo bot como no projeto original.
5. Execute `npm test` (inclui os testes novos) antes do deploy em produção e faça testes manuais numa conta de teste: anunciar e cancelar leilão Orb, dar lance, transferir Orb, usar Orb em carta, vencer um andar repetido e desistir da Torre.

## Resumo das regras

- `/orb inventario`, `/orb usar`, `/orb chances`: limite permanente de uma tentativa de cada Orb por carta, mesmo em caso de falha e após venda. Após usar uma Orb, a resposta inclui a imagem da carta e seus atributos atuais.
- Orbe do Refino: mudança de raridade com tabela de chances aprovada e atributos que não diminuem.
- Orbe do Wock: 5% vira Purple, 60% não muda, 35% penaliza; perde 1–3 OVR (mínimo 90) e 1–3 por atributo, com 15% dos negativos agravando um único atributo para 3–5 em vez de 1–3.
- Purple Orbe: desperta um dos quatro poderes da posição em uma Prime Purple sem poder. A posição trava após o despertar. Cartas Purple existentes começam sem poder.
- `/torre lojaorbs`: custa 15/35/75 fragmentos (Refino/Wock/Purple). Mercador: 10.000/25.000/50.000 PC; 30% dos eventos Mercador têm uma Orb dentre as ofertas, nas proporções de Refino 60%, Wock 30%, Purple 10% (com desbloqueio de andar 1/20/35).
- Drops das Orbs independentes de outras recompensas: escala ×(1 + 0,02 × Ascensão). Fragmentos comuns têm 25% de base e ×(1 + 0,15 × Ascensão), até 40% na Ascensão 4.
- `/torre desistir ascensao:<0..atual>`: reinicia no andar 1 sem recuperar vidas, preservando inventário e recorde. Requer reconquistar Ascensões superiores sequencialmente. Andares já premiados na mesma combinação de temporada/Ascensão/andar dão 75% dos PC e chances de drops, sem dupla penalidade em chefes.
- `/leilao orb`: anúncios separados de Orbs (uma unidade é reservada na criação). Lance inicial mínimo: 5.000 PC Refino, 12.500 PC Wock, 25.000 PC Purple; taxa usual de leilão 5%. Se ninguém comprar, a Orb volta ao vendedor.
- Nos cards, times e leilões, o poder Purple aparece com nome e descrição simples, sem porcentagem. As cartas mostram quais Orbs foram utilizadas, inclusive nos leilões, sem precisar de comando de histórico.

## Verificações realizadas

- `npm test`: testes existentes e novos de geração/limites/drops/poderes; também executa `scripts/test-orb-result-image.js` (imagem, atributos e poder após uso dos três tipos de Orbs, inclusive resultados sem efeito).
- `node --check`: todos os arquivos JavaScript de `src` e `scripts`.
- A conexão com o Supabase real e o Discord do servidor **não foi testada neste ambiente**. Teste em homologação antes de colocar no servidor principal.

## Arquivos de fonte e limpeza

Por restrições de redistribuição, o pacote não inclui o binário da fonte opcional `assets/fonts/NotoColorEmoji.ttf`; o código continua completo. A rotina de imagens já detecta sua ausência e registra um aviso. Se precisar preservar a renderização exata de emojis, mantenha no servidor a cópia da fonte que você já usa em `assets/fonts/`. Não foram removidos arquivos de código, configurações ou migrações históricas do projeto original.

## Atualização: loja de Orbs e economia de fragmentos

- **Aplique `supabase/migrations/20261103_tower_challenge_economy.sql` no SQL Editor do Supabase** antes de reiniciar o bot. O código também tenta criar as tabelas automaticamente se tiver permissão de DDL.
- `/torre lojaorbs` **não tem mais argumento**. Abre um menu privado com as três opções, os preços (15 / 35 / 75), a explicação e o saldo de fragmentos; a compra exige confirmação e usa token único para evitar duplicação.
- `/orb chances` continua como comando, mas agora apresenta **efeitos em linguagem natural** sem taxas numéricas. Os rótulos do seletor `/orb usar` são curtos.
- As Prime Purple passam a ter fundo e borda roxos **padrão** no gerador simples, respeitando cosméticos personalizados; isso não concede fundos/bordas raros do sistema Prime Especial.
- Nos resultados de Orb, a lista de atributos sempre aparece; quando mudam, mostra **valor anterior → atual** com setas verdes/vermelhas.
- A conversão de Lendária duplicada caiu de **36 para 12 fragmentos**, sem alterar as outras raridades.
- O Desafio do Ascendente paga até **2 recompensas por run e 2 por janela móvel de 24 horas**, com registro durável. Um chefe/Ascensão/temporada já recompensado concede **75% dos fragmentos**, arredondando para baixo. Recompensas anteriores ao novo ledger não são retroativamente inseridas.
- Os drops comuns da Torre não foram reduzidos.
