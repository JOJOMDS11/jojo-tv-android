# 💜 DreamTeam Web Companion 1.0 — integração ao Mainbot

**Base:** o ZIP do Mainbot entregue pelo usuário em 04/11/2026, `haxball-dreamteam-bot-main (4)(1).zip`.

O site está incluído neste projeto e usa a **mesma instância do Mainbot**: nenhuma alteração nos cálculos do simulador, drop rate, JOJOSCORE, vidas, fragmentos, preços, payouts, cartões, cooldowns ou META. As ações são executadas pelo próprio comando de `src/commands` a partir de um adaptador de interação web.

## 1. Como publicar

1. Faça backup do banco de produção e do deploy atual do Mainbot. Em ambiente de testes, instale o ZIP completo como projeto Node.js existente (mantenha suas variáveis `DISCORD_TOKEN`, `DATABASE_URL` etc.).
2. No [Discord Developer Portal](https://discord.com/developers/applications), abra a aplicação Discord utilizada para autenticação. Em **OAuth2**, registre o Redirect URI **exato**: `https://SEU-DOMINIO/api/web/callback`. Exige permissão **identify**; não exige autorização de bot para login.
3. No servidor do Mainbot (por exemplo, Render), configure:

   ```dotenv
   DREAMTEAM_WEB_ORIGIN=https://SEU-DOMINIO
   DREAMTEAM_WEB_DISCORD_CLIENT_ID=CLIENT_ID_DA_APLICACAO
   DREAMTEAM_WEB_DISCORD_CLIENT_SECRET=CLIENT_SECRET_DA_APLICACAO
   ```

   Troque o domínio de exemplo pela origem HTTPS real, sem `/` final. Nunca publique segredos no frontend, Git ou em capturas de tela. As variáveis de banco/Discord já existentes continuam inalteradas.
4. Acesse `https://SEU-DOMINIO/dreamteam/`. Faça login via Discord e teste com **contas de homologação**, banco de homologação e sem PC real. A aplicação cria três tabelas auxiliares no mesmo PostgreSQL na primeira autenticação (exige `CREATE TABLE`/`CREATE INDEX`); não remove tabelas antigas.
5. Teste login, expiração de sessão, `GET /api/web/me`, `POST /api/web/play`, eventos da Torre, convite PvP, aceite pelo site e pelo Discord, desligamento durante partida e tentativa de replay da mesma chave de idempotência. Em seguida, habilite jogadores gradualmente.

**A URL usa o mesmo domínio do Mainbot.** Não configure Vercel para frontend separado sem adaptar corretamente política de cookies, proxy e origem; usar a mesma origem reduz CORS e CSRF. O Mainbot precisa rodar em **uma única instância/processo** nesta versão, porque os convites do `/desafiar` e menus/coletores da Torre originais ficam em memória. Não habilite autoscaling horizontal com duas réplicas sem migrar esses estados para PostgreSQL/Redis e adicionar trava distribuída.

## 2. O que está no site

- **OAuth2 Discord:** `scope=identify` somente; `state` aleatório anti-CSRF, troca de código no servidor, cookie de sessão HttpOnly/Secure/SameSite, expiração em 7 dias, token de sessão com hash no banco e CSRF no POST.
- **Dashboard:** time, GK/VL/PV, histórico das ações web, PC, progresso da Torre e vidas.
- **Amistoso:** chama exatamente `/amistoso`, mostra placar, evolução e JOJOSCORE sem copiar a simulação; limitador e recompensas são os do Mainbot.
- **Torre:** `/torre entrar`, status, ranking, recompensas, fragmentos, relíquias, fabricação, reparos, vidas, orbs e desistência. Eventos, menus e decisões são apresentados como escolhas com token de uso único. O código do Mainbot segue responsável por aplicar efeitos e cobrar PC.
- **Desafiar:** envia um convite real pelo comando `/desafiar` e tenta avisar via DM; o adversário pode aceitar ou recusar pelo site ou pelo Discord enquanto a instância estiver viva. Aceites feitos **pelo site** exibem a mesma partida e recompensas no painel do jogador que aceitou. Aceites feitos pelo Discord continuam sendo narrados no Discord; o espelhamento dessa narração para os dois navegadores não está implementado nesta entrega.
- **Companion:** layout compacto `?companion=1`, PWA instalável onde suportado, carregamento leve, sem framework de interface/CDN e sem polling quando não é necessário, avisos por Notification API após autorização **enquanto o site estiver aberto**. Notificações push com o site fechado ainda precisam de infraestrutura web push (VAPID + assinaturas). Não é extensão de navegador e não modifica HaxBall.

**Importante:** o modo `/amistoso` atual não possui um parâmetro de dificuldade. A interface usa a dificuldade já definida no próprio Mainbot para não alterar a META nem criar regras novas.

## 3. Segurança

O navegador só envia `type`, `subcommand`, `target` (ID do adversário) ou um **token de ação emitido pelo servidor**. Não há campo de PC, saldo, OVR, stats, drop, vida, posição, número de gols ou resultado nas rotas de escrita. O servidor valida a sessão, usuário, origem, CSRF, limite de requisições (incluindo limite específico de convites), ação permitida, expiração e uso único do token. Comandos oficiais aplicam as mesmas verificações de time, vidas, custos, contratos e reservas de partida que no Discord. Requisições de início têm chave UUID de idempotência com unicidade `(discord_id, idem_key)` no banco.

**Limitações:** nenhuma implementação torna a plataforma 100% imune a exploits. As travas do `liveMatchGuard` são parte da proteção e pressupõem o mesmo processo. Existem caminhos legados do bot que ainda precisam de auditoria de concorrência em ambiente real; esta integração não é uma prova de segurança formal. Após reinício, ações pendentes em memória expiram, e jobs interrompidos **não são reexecutados automaticamente** para evitar pagamento duplicado. O histórico pode exibir um job `interrupted`, mas o estado oficial sempre é o do banco/Discord.

## 4. Testes e manutenção

```bash
npm ci
npm run test:web
npm test
npm start
```

O `test:web` independe de Discord/banco e testa o adaptador. `npm test` executa o conjunto de regressão existente da versão fornecida. Os testes deste pacote **não foram executados contra uma conta real, um banco PostgreSQL online ou a API do Discord**; faça os testes de integração de homologação antes de liberar PC real.

- `src/web/virtualInteraction.js`: serializa mensagens/embeds/componentes Discord para o frontend sem expor anexos binários.
- `src/web/webRoutes.js`: OAuth, sessões, CSRF, painel, jobs, ações assinadas por entropia (tokens aleatórios de uso único), desafio e status.
- `public/dreamteam/`: HTML/CSS/JS, manifesto PWA, service worker de **assets estáticos somente** (nunca armazena `/api` ou saldos).
- `src/bot.js`: inclui o router `'/api/web'`, com headers básicos de proteção na página.
- `src/commands/desafiar.js`: ao aceitar um desafio via Web, aguarda a execução oficial para que o painel mostre seu resultado final; a execução normal no Discord continua assíncrona e inalterada.

## 5. Monetização

Não foram instalados anúncios nem scripts de rastreamento. Para monetizar, é preciso configurar um domínio próprio, política de privacidade, eventuais consentimentos exigidos e submeter o site à plataforma de anúncios. Evite anúncios que encubram botões de evento/compra ou incentivem cliques acidentais. A monetização não pode influenciar PC ou chance de drops.

## 6. Lista de verificações para homologação

- [ ] Abrir em desktop e modo Companion no Chrome e Opera GX.
- [ ] Troca de login e logout de duas contas sem ver dados da outra.
- [ ] Sem Client Secret ou origem configurados, login permanece desabilitado.
- [ ] CSRF/Origin inválidos retornam `403`.
- [ ] Token de menu de outro usuário/repetido/expirado retorna `409`.
- [ ] Amistoso gera **uma** entrada e paga uma vez, inclusive após cliques duplos ou reconexão.
- [ ] Torre: buffs, contrato, Mercador, escolha de evento, espelho, relíquias e reset, verificando débito/itens no banco.
- [ ] Desafiar por Web: aceitar no Web e aceitar no Discord; não duplicar recompensas.
- [ ] Após crash durante uma partida, reconciliar status do bot e verificar ledger de PC (sem reexecutar job).
- [ ] Confirmar que o JOJOSCORE e os históricos são consistentes com as partidas no Discord.
