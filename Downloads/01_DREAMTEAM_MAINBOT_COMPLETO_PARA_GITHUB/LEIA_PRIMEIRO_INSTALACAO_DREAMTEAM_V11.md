# DREAMTEAM WEB 1.1 — GUIA CERTO (GitHub + Render + VS Code)

## Qual arquivo vai para cada lugar?

- `01_DREAMTEAM_MAINBOT_COMPLETO_PARA_GITHUB.zip`: **extraia** e coloque o CONTEÚDO na raiz do repositório existente do **Mainbot** no GitHub. O arquivo ZIP em si **não** é enviado para o GitHub. Este pacote inclui todo o Mainbot, `src/bot.js`, `src/web/bridgeAuth.js`, `src/web/readOnlyBridge.js` e demais arquivos necessários para o Render. Não contém a pasta `local-web`.
- `02_DREAMTEAM_SITE_LOCAL_VSCODE.zip`: **extraia** em `J:\1a` e rode no VS Code. NÃO precisa subir ao GitHub/Render. Não usa token do bot nem banco de dados diretamente.

> Modo de testes local: consultar cartas/PC/torre reais SOMENTE LEITURA. Torre, Amistoso e Desafiar são PRÉVIAS sem partidas oficiais e sem conceder/reduzir PC. A conexão local↔Render só faz GET autenticado.

## PARTE A — Enviar o Mainbot para GitHub e Render

1. Faça backup do código atual e confirme qual repositório/branch o serviço Mainbot do Render usa. **Se você alterou o Mainbot depois do ZIP que passou para mim, compare o diff e não sobrescreva as correções recentes.**
2. Extraia `01_DREAMTEAM_MAINBOT_COMPLETO_PARA_GITHUB.zip` em uma pasta temporária, por exemplo `J:\1a\MAINBOT_PRONTO_GITHUB`. Ao abrir essa pasta, você deve ver **diretamente** `src`, `public`, `package.json`, `.gitignore` e arquivos `.md`. NÃO pode ter `haxball-dreamteam-bot-main` dentro de outra pasta `haxball-dreamteam-bot-main` no repositório.
3. Abra no VS Code sua **pasta real do repositório GitHub**, vinculada ao Render. Verifique o caminho usando no terminal: `git rev-parse --show-toplevel`. Se o comando disser que não é repositório Git, você abriu a pasta errada; clone o repositório existente primeiro.
4. Copie as pastas e arquivos extraídos da pasta temporária PARA DENTRO da raiz da pasta GitHub existente. Quando pedir sobre arquivos existentes, confirme apenas depois de comparar/ter backup. Não apague `.git` nem substitua o conteúdo de `.env`.
5. No terminal dessa pasta Git: `git status --short` e `git diff --stat`. Confira principalmente `src/bot.js`, `src/web/bridgeAuth.js`, `src/web/readOnlyBridge.js`, `src/web/webRoutes.js`.
6. Verifique que **NÃO existem** arquivos `.env`, `.env.local`, credenciais nem chaves entre os arquivos rastreados. Rode `git status --short` antes de enviar.
7. Publique: `git add -A`, `git commit -m "DreamTeam Web 1.1 bridge somente leitura"`, `git push`. Se o push falhar, verifique sua branch/remoto antes de repetir; não use push forçado.
8. No Render > serviço do Mainbot > Events, confirme deploy concluído no commit correto. O Render precisa expor sua URL HTTPS pública. O bot continua rodando só no Render.

### Variáveis NOVAS no Render > Environment

```dotenv
DT_BRIDGE_KEY=CHAVE_GERADA_LOCALMENTE_COM_PELO_MENOS_32_CARACTERES
DT_BRIDGE_ALLOWED_DISCORD_IDS=SEU_ID_DISCORD
DREAMTEAM_WEB_ALLOW_LIVE_ACTIONS=false
```

Não apague as variáveis existentes do Mainbot como `DISCORD_TOKEN` e `DATABASE_URL` no Render.

Para gerar `DT_BRIDGE_KEY` **no seu computador**:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Use EXATAMENTE a mesma chave no Render e no `.env.local` do computador; não a publique no GitHub. `DREAMTEAM_WEB_ALLOW_LIVE_ACTIONS=false` desativa ações oficiais da Web antiga (não dos comandos Discord).

### Conferir se a bridge está publicada

Abra esta URL no navegador, trocando pelo seu serviço:

`https://SEU-SERVICO.onrender.com/api/dt-bridge/v1/me`

Sem assinatura, **403** pode ser esperado (rota existe, acesso negado). **404** costuma significar rota ausente/versão antiga/URL incorreta. **503** pode indicar bridge desabilitada ou falha de consulta. Nenhuma resposta direta deve divulgar saldo ou cartas sem autenticação.

## PARTE B — Login Discord OAuth2

No Discord Developer Portal, abra a aplicação do bot principal > **OAuth2 > Redirects**, adicione e salve:

`http://localhost:3100/api/web/callback`

Use **Application ID** no `DREAMTEAM_WEB_DISCORD_CLIENT_ID` e **OAuth2 Client Secret** no `DREAMTEAM_WEB_DISCORD_CLIENT_SECRET`. Client Secret NÃO é Bot Token. Não precisa redefinir token.

## PARTE C — Rodar SITE LOCAL no VS Code

1. Extraia `02_DREAMTEAM_SITE_LOCAL_VSCODE.zip` em `J:\1a`. Vai criar a pasta `J:\1a\dreamteam-web-local`.
2. Abra essa pasta no VS Code (a que contém `package.json`).
3. No PowerShell:

```powershell
cd "J:\1a\dreamteam-web-local"
Copy-Item ".\local-web\.env.local.example" ".\local-web\.env.local"
```

4. Preencha `local-web/.env.local` (NÃO envie esse arquivo para GitHub):

```dotenv
LOCAL_PORT=3100
DREAMTEAM_LOCAL_ORIGIN=http://localhost:3100
RENDER_MAINBOT_ORIGIN=https://SEU-SERVICO.onrender.com
DREAMTEAM_WEB_DISCORD_CLIENT_ID=SEU_APPLICATION_ID
DREAMTEAM_WEB_DISCORD_CLIENT_SECRET=SEU_OAUTH2_CLIENT_SECRET
LOCAL_ALLOWED_DISCORD_IDS=SEU_ID_DISCORD
DT_BRIDGE_KEY=MESMA_CHAVE_DO_RENDER
```

5. Execute na pasta do site local:

```powershell
node -v
npm test
npm start
```

Não precisa `npm install` nem `DISCORD_TOKEN`. **NUNCA execute `npm start` na pasta do Mainbot do VS Code** para este teste: isso inicia outra cópia do bot.

6. Abra `http://localhost:3100/dreamteam/`. Modo Companion: `http://localhost:3100/dreamteam/?companion=1`.
7. Pare o site com `Ctrl+C` no terminal quando terminar. O Mainbot do Render continua online.

## Erros comuns

- `redirect_uri de OAuth2 inválido`: confira redirect exato em OAuth2, porta 3100, sem barra no fim, e Application ID da mesma aplicação.
- `HTTP 404 bridge`: patch do Mainbot não está no Render, o Render aponta para outra branch/serviço ou URL errada.
- `HTTP 403 bridge`: assinatura/chave diferentes ou Discord ID não autorizado. Se receber 403 **ao abrir a rota direto**, isso é normal.
- `HTTP 503 bridge`: configuração indisponível ou falha de leitura no servidor; confira logs Render.
- `DISCORD_TOKEN não configurado`: você rodou `npm start` na pasta do Mainbot em vez de `dreamteam-web-local`.
- `Database não conectado` no `npm test` do Mainbot: são testes do bot, não do site local; use `npm test` na pasta `dreamteam-web-local`.

## Segurança e limitações

- **Não existe teste de partidas oficiais sem banco e Mainbot de homologação separados.** O site local é prévia dos modos com leitura real.
- Nenhum ZIP aqui contém `DISCORD_TOKEN`, `DATABASE_URL`, `DT_BRIDGE_KEY` real, OAuth Client Secret real ou `.env.local` preenchido.
- O Mainbot foi montado da versão enviada como atualizada (`haxball-dreamteam-bot-main (4)(1).zip`) + DreamTeam Web 1.0/bridge 1.1. **Não confie em substituir sem diff se o repo GitHub mudou desde aquela versão.**
- Não há homologação de deploy real Render/Discord/PostgreSQL: rode testes locais e acompanhe logs de produção.
