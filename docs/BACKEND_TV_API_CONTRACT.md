# JOJO TV — contrato necessário no backend JOJOVendas

**Status: contrato alinhado ao patch aditivo `JOJO_TV_BACKEND_PATCH_20261204`. As rotas só passam a existir depois de aplicar a migração SQL e executar o instalador no `server.js` da VM. Até o health check retornar `migration="ready"`, o APK não deve tratar ausência dessas rotas como autorização.

Base atual da API: `https://jojovendas.vercel.app`

## 1. Pareamento da televisão

### `POST /api/tv/pair/start`

Implementada no patch. Pública, com rate limit por IP. Cria uma solicitação pendente com expiração de cinco minutos.

Request:

```json
{
  "device_name": "Android TV",
  "platform": "android_tv",
  "app_version": "0.1.0"
}
```

Response:

```json
{
  "success": true,
  "pair_id": "opaque-pair-id",
  "device_secret": "high-entropy-device-proof",
  "user_code": "ABCD-EFGH",
  "connect_url": "https://wrestling-collection.pwlover.workers.dev/tv/connect?code=ABCD-EFGH",
  "expires_in": 300
}
```

O patch armazena hash do código e do `device_secret`, usa TTL de cinco minutos e limita tentativas de aprovação. Depois da aprovação o código curto deixa de ser aceito; a TV continua consultando com `pair_id` + `device_secret` até obter seu próprio token. O QR só abre a tela de conexão e nunca é uma credencial de reprodução.

### `POST /api/tv/pair/approve`

Implementada no patch. Chamado pela página HTTPS aberta no celular. Recebe o código curto da TV e o código de membro digitado pelo próprio membro na página segura. O código individual nunca é gravado em banco, log, analytics ou URL.

Request conceitual:

```json
{
  "user_code": "ABCD-EFGH",
  "member_code": "<digitado pelo membro no celular>"
}
```

O patch valida o membro pelo fluxo de autenticação da JOJO Library/Oracle já existente (ação `login` e validação `me`), obtém o `member.id` confiável e associa esse ID à solicitação da TV. O token `jm1_` do membro não é retornado ao APK. A rota não aceita `member_id` enviado pelo cliente como prova de identidade. A página móvel pronta em `web/tv/connect/index.html` envia o código em JSON por HTTPS e apaga o campo após a resposta; ela nunca o coloca na URL, `localStorage` ou logs. A rota responde `{ "success": true, "status": "approved" }` depois da associação. A rota valida o cabeçalho `Origin` contra `JOJO_TV_CONNECT_ORIGIN` (padrão `https://wrestling-collection.pwlover.workers.dev`). O middleware CORS global existente na API foi preservado para não interromper as outras telas; a segurança da aprovação não depende de CORS, pois o próprio endpoint rejeita origens diferentes.

### `POST /api/tv/pair/poll`

Implementada no patch. Request:

```json
{
  "pair_id": "opaque-pair-id",
  "device_secret": "high-entropy-device-proof"
}
```

Pendente:

```json
{ "success": true, "status": "pending" }
```

Aprovado:

```json
{
  "success": true,
  "status": "approved",
  "device_token": "opaque-device-scoped-session-token"
}
```

O `device_token` é exclusivo daquele aparelho, revogável, expira no prazo configurado e é de escopo limitado. Para obter um token novo, faça novo pareamento. Guardar seu hash no servidor e o token no Android Keystore do aparelho. Não reutilizar a sessão do navegador do celular.

## 2. Consulta do usuário e acessos PPV

### `GET /api/tv/me/access`

Implementada no patch. Exige `Authorization: Bearer <device_token>`. O servidor resolve o membro associado ao dispositivo e consulta as autorizações ativas usando as mesmas condições já aplicadas pelo JOJOVendas: `status = active`, `valid_from <= NOW()` e `valid_until` nulo ou futuro. Não confiar em `is_admin`, `owned`, `watch_enabled` ou `member_id` fornecidos pelo APK.

Response compatível com a tela inicial:

```json
{
  "success": true,
  "access": [
    {
      "id": "grant-id",
      "event_id": "event-id",
      "event_title": "Nome do evento",
      "product_name": "Oferta PPV",
      "company": "AEW",
      "event_date": "2026-12-31",
      "event_starts_at": "2026-12-31T20:00:00-03:00",
      "event_ends_at": "2026-12-31T23:45:00-03:00",
      "is_live": false,
      "poster_url": "https://...",
      "watch_enabled": true,
      "price_cents": 4990
    }
  ]
}
```


### 2.1 Sinalização de PPV ao vivo na aba JOJO WATCH (APK 0.2.2)

Para que o APK mostre `WATCH · 1 AO VIVO` e destaque uma compra que está acontecendo agora, cada item retornado por `GET /api/tv/me/access` precisa incluir:

- `event_starts_at`: início do PPV em ISO-8601, com fuso explícito (por exemplo `2026-12-04T20:00:00-03:00`).
- `event_ends_at`: encerramento previsto em ISO-8601, também com fuso explícito.
- `is_live`: booleano calculado no backend para indicar que a transmissão está no ar. Quando houver timestamps, o servidor deve calcular o estado considerando o horário atual do servidor e a janela do evento.
- `watch_enabled`: continua sendo obrigatório para que o APK destaque o evento como disponível para assistir.

Exemplo de item em `access`:

```json
{
  "id": "grant-id",
  "event_id": "event-id",
  "event_title": "Nome do evento",
  "product_name": "Oferta PPV",
  "company": "AEW",
  "event_date": "2026-12-04",
  "event_starts_at": "2026-12-04T20:00:00-03:00",
  "event_ends_at": "2026-12-04T23:45:00-03:00",
  "is_live": true,
  "poster_url": "https://example.com/poster.jpg",
  "watch_enabled": true,
  "price_cents": 4990
}
```

O APK atualiza `/api/tv/me/access` a cada 30 segundos enquanto está aberto. A aba WATCH exibe um contador vermelho somente para compras que continuam autorizadas, têm `watch_enabled=true` e estão dentro da janela do evento ou recebem `is_live=true` do servidor. Uma data sem horário não é suficiente para marcar um PPV como ao vivo.

Quando o usuário seleciona um PPV ao vivo, o APK chama `GET /api/tv/watch/:eventId` com o token exclusivo da TV. O backend continua sendo a autoridade: valida a compra e a janela de reprodução e cria a sessão curta; somente então o aplicativo abre o player com o retorno autorizado. Ao sair do player, o APK chama `POST /api/tv/watch/close` para encerrar a sessão. O contador visual nunca concede acesso por si só.

### 2.2 Campos opcionais para card e horário do PPV (consumidos pelo APK 0.2.0)

O APK aceita os seguintes campos adicionais em cada objeto de `products` de `/api/ppv/catalog` e em cada item de `access` de `/api/tv/me/access`:

```json
{
  "event_time": "20:00",
  "fight_card": [
    {
      "match_id": "match-id",
      "title": "Combate pelo campeonato",
      "participants": "Wrestler A vs Wrestler B",
      "stipulation": "Luta pelo título",
      "sources": [
        {
          "source_id": "match-source-1",
          "type": "okru",
          "videoId": "ID_REAL_DO_VIDEO",
          "label": "OK.ru"
        },
        {
          "source_id": "match-source-2",
          "type": "bilibili",
          "videoId": "ID_REAL_DO_VIDEO",
          "label": "Bilibili"
        }
      ]
    }
  ]
}
```

`event_starts_at` também pode trazer data e hora ISO 8601. `fight_card` é opcional: quando não for enviado, o APK mostra a opção **VER CARD**, mas informa que os combates ainda não foram publicados. O backend atual descrito neste contrato não garante esses campos; para exibir a lista real de lutas, a API da loja precisa incluí-los a partir dos dados de card usados pela JOJO Library. O APK não inventa nem busca combates por aproximação.

### Fontes por luta e seleção no Android TV

O campo opcional `sources` pertence a cada luta, não ao player. Quando há mais de uma fonte válida, a TV mostra **ESCOLHER FONTE** e mantém o mesmo player interno JOJO TV. Não enviar uma escolha de aplicativo/player externo.

A lista aceita somente provedores reconhecidos com HTTPS e hosts permitidos pelo app (incluindo OK.ru, Bilibili, YouTube, Dailymotion, VK Video, Youku e arquivos diretos do Internet Archive). Para links por ID, envie o tipo do provedor e o ID real nos campos `videoId` ou `video_id`; para links completos, use `url` ou `video_url`. O app não cria nem adivinha IDs e não exibe fontes que não passem pela validação do provedor.

O mesmo formato `sources[]` pode ser enviado em cada evento de `updates.json` e em cada edição manual de `config/event_edits.json`.

## 3. Checkout a partir da TV

### `POST /api/tv/purchase/start`

Implementada no patch. Exige sessão de dispositivo. Recebe somente `product_id`; o servidor consulta produto, preço vigente, disponibilidade e membro associado. Cria o ticket de transferência de sessão já utilizado pelo checkout PPV existente e devolve `checkout_url` HTTPS para ser exibida como QR Code na TV. Nunca aceitar o valor enviado pelo APK e nunca conceder acesso na criação do checkout.

```json
{
  "success": true,
  "checkout_url": "https://jojovendas.vercel.app/..."
}
```

A autorização continua sendo criada somente após confirmação do pagamento pelo fluxo confiável atual do Mercado Pago.

## 4. Reprodução JOJO WATCH

### `GET /api/tv/watch/:eventId`

Implementada no patch. Exige sessão de dispositivo. O backend faz:

1. Resolve a conta vinculada ao token de dispositivo no servidor.
2. Consulta o evento e verifica a janela de acesso e `watch_enabled`.
3. Verifica entitlement ativo com a lógica existente (`ppvMemberHasEventAccess`) para o `member_id` vinculado.
4. Aplica o limite de sessões por membro e as regras existentes de revogação/expiração.
5. Cria uma sessão PPV limitada e devolve os dados mínimos do player autorizado.
6. O APK encerra a sessão ao sair do player por meio de `POST /api/tv/watch/close`.

Resposta conceitual:

```json
{
  "success": true,
  "event": { "event_id": "event-id", "title": "Nome do evento" },
  "player": {
    "type": "hls",
    "url": "https://provedor-autorizado.example/master.m3u8",
    "allowed_hosts": ["provedor-autorizado.example"]
  }
}
```

O patch também retorna `session_token` e `expires_in`; o APK chama `POST /api/tv/watch/close` ao sair do player. A sessão expira automaticamente em `PPV_SESSION_HOURS` se o app for encerrado inesperadamente. Para `iframe`, `allowed_hosts` é produzido pelo servidor a partir da fonte configurada, nunca aceito do cliente.

### `POST /api/tv/watch/close`

Revoga a sessão PPV da reprodução atual. Exige token do dispositivo e `session_token` devolvido por `/api/tv/watch/:eventId`.

### `POST /api/tv/device/revoke`

Revoga o token do próprio dispositivo. Próximos pedidos com esse token recebem HTTP 401.

### `POST /api/tv/cleanup-pairings`

Remove solicitações de pareamento antigas; exige o `CRON_SECRET` já usado no backend.

## 5. Rotas já existentes preservadas

O cliente web atual usa:

- `GET /api/ppv/catalog` para ofertas públicas.
- `GET /api/ppv/library/my-access` com token de membro da Library.
- `/api/ppv/watch/:hostToken/:pathToken`, `/api/ppv/watch/login` e `/api/ppv/watch/redeem` no fluxo JOJO WATCH web.

O APK não chama `my-access` com token de membro nem tenta reutilizar a sessão local do navegador. As novas rotas `/api/tv/*` são uma ponte de dispositivos que deve manter os mesmos controles de entitlement; elas não os substituem.


## Limite técnico importante

O endpoint retorna a fonte HTTPS configurada no PPV para reprodução nativa. Esta versão não implementa DRM nem proxy de mídia. O backend verifica o direito antes de liberar cada reprodução e registra/encerra a sessão JOJO, mas não pode interromper imediatamente mídia que já tenha sido entregue diretamente a um player externo. Consulte `../JOJO_TV_BACKEND_PATCH_20261204/docs/ROTAS-JOJO-TV.md` para o comportamento instalado.
