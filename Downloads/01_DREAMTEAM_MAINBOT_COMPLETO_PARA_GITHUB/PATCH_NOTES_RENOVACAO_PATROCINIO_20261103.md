# HOTFIX — Renovação obrigatória do patrocínio

## Corrigido

- **/torre entrar:** se o último contrato de patrocínio foi concluído (10/10 desafios), a Torre não inicia outra luta. A verificação ocorre antes de reservar a partida, consumir vida ou abrir o draft.
- **/amistoso:** contrato concluído bloqueia nova partida, com aviso privado explicando como renovar.
- **/desafiar:** verifica **os dois jogadores** ao criar o convite **e novamente ao aceitar**. Se um contrato venceu no intervalo, cancela o desafio sem iniciar a simulação.
- Em qualquer modo bloqueado, a mensagem orienta o jogador a usar **/patrocinio** para renovar ou escolher outra proposta.
- Uma conta que **nunca assinou patrocínio** não é bloqueada. Um contrato recém-renovado volta a permitir partidas.
- Uma falha de consulta ao banco não é interpretada como liberação automática; o bot informa que não pôde verificar a situação.

## Regra preservada

Somente partidas **concluídas de /desafiar** avançam o contador do contrato (10 partidas). Torre e Amistoso utilizam o patrocínio mas **não avançam o contador**. O décimo desafio segue até o fim normalmente, paga a recompensa e já envia a notificação de encerramento existente; a **partida seguinte** exige renovação.

## Como instalar

Copiar os arquivos deste patch para a raiz do **bot principal**, preservando `src/` e `scripts/`, e fazer deploy/reiniciar no Render. **Não exige SQL novo nem registro de comandos slash.**

Teste dedicado: `npm run test:sponsor:renewal` (funciona sem Supabase/Discord). A bateria completa exige as dependências do projeto instaladas (`npm ci`).
