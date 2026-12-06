# Status de integração JOJO TV — 04/12/2026

Foi preparado o pacote aditivo `JOJO_TV_BACKEND_PATCH_20261204.zip`, alinhado ao `server.js` fornecido na conversa.

O backend patch inclui pareamento, verificação do membro pela Oracle, token exclusivo do aparelho, consulta de entitlements, ticket de compra para o checkout PPV existente, autorização de reprodução baseada em entitlement/janela/`watch_enabled`, limite de duas sessões PPV e encerramento da sessão ao sair do player.

O pacote ainda precisa ser instalado na VM. A existência dos arquivos não significa que as rotas estejam ativas em produção. A confirmação objetiva é `GET /api/tv/health` com `success=true` e `migration="ready"`.

A página `web/tv/connect/index.html` e seu JS precisam ser publicados nos caminhos `tv/connect/index.html` e `assets/push2fast/tv-connect.js` no site JOJO Library.

A rota de reprodução entrega ao APK a fonte HTTPS configurada para o evento. Esta primeira fase não é DRM nem proxy de mídia, portanto não consegue cortar imediatamente uma reprodução já entregue por uma fonte externa.


## Integração da chamada de PPV ao vivo no APK 0.2.2

O APK verifica os acessos a cada 30 segundos enquanto está aberto. Para mostrar o contador `WATCH · N AO VIVO`, a resposta de `GET /api/tv/me/access` precisa devolver `event_starts_at`, `event_ends_at`, `is_live` e `watch_enabled` por PPV. A especificação foi adicionada em `BACKEND_TV_API_CONTRACT.md`.

Ao selecionar um evento destacado, o APK solicita uma sessão individual em `GET /api/tv/watch/:eventId` e abre o player com a fonte autorizada que a API devolve. O player não libera um PPV por confiar no contador: a API valida entitlement, janela e `watch_enabled` antes de emitir a sessão. Ao sair, o APK solicita o encerramento da sessão.

**Atenção:** a inclusão desses campos no contrato Android não altera automaticamente o backend em produção. A JOJOVendas precisa retornar os campos no endpoint de acessos; a instalação/saúde das rotas `/api/tv/*` ainda deve ser confirmada com `/api/tv/health`.
