# DreamTeam · Patrocínio V2 e Torre — Hotfix de 02/11/2026

## Conteúdo
- Primeiro contrato: 3 propostas, 2 rerolls totais (persistidos por time no banco).
- Contrato concluído: opção 1 começa com a marca anterior, troca grátis da opção atual e outros 2 rerolls.
- Exibição pública: nome, foco em palavras (sem valores), e SOMENTE texto da habilidade especial nas propostas; a tela do contrato não expõe números de atributos ou p.p.
- Balanceamento dos 12 patrocinadores conforme revisão de 02/11/2026.
- Torre: patrocínio abaixo de OVR para jogador e IA, com descrição da habilidade especial; inventário de Supremas corrigido (consulta já retorna lista).
- Baú da Torre: prazo de 5 minutos, lembrete com menção ao proprietário aos 2 minutos, escolha automática na expiração, e reapresentação de baú pendente em `/torre entrar`.

## INSTALAÇÃO — bot
1. **Faça backup** de sua pasta do Mainbot e do banco.
2. **PATCH**: extraia o ZIP `dreamteam-hotfix-patrocinios-torre-ARQUIVOS-EDITADOS.zip` na raiz do Mainbot atualizado (onde fica `package.json`); substitua os arquivos existentes. Não use uma versão anterior aos estilos V2/Patrocínio V2.
   **COMPLETO**: como alternativa, extraia `dreamteam-mainbot-ATUALIZADO-COMPLETO.zip` em pasta nova, copie seu `.env` da instalação anterior e compare as configurações.
3. No Supabase SQL Editor, se já aplicou `20261102_patrocinio_v2.sql`, execute **apenas** `supabase/migrations/20261102_balanceamento_patrocinio_rerolls.sql`. Essa migração cria `patrocinio_ofertas_v2`, grava limites de reroll e atualiza só o catálogo V2. Não remove nenhuma linha legacy.
4. Reinicie o bot (`npm install`, `npm test`, depois processo padrão de inicialização).
5. Verifique `/patrocinio` sem contrato, com contrato e após completar o contrato; na Torre derrote o chefe e teste uma escolha de baú.

## Observações
- A notificação de 2 minutos e a resolução automática em 5 minutos dependem de o processo do bot permanecer ligado. Se reiniciar nesse intervalo, o evento continua gravado no banco e pode ser retomado com `/torre entrar`; baú vencido é resolvido ao reabrir.
- O prazo só é usado para eventos de baú (escolhido e surpresa), sem cancelar recompensas de outros eventos.
- As chances e bônus condicionais não são apresentados ao jogador; o banco e o motor mantêm os números.
- Testes locais (`npm test`) passaram em 02/11/2026, mas a execução conectada ao seu Discord/Supabase real não foi feita neste ambiente.
