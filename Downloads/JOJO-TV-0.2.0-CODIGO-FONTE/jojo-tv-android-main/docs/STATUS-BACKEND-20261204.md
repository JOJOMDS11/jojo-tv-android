# Status de integração JOJO TV — 04/12/2026

Foi preparado o pacote aditivo `JOJO_TV_BACKEND_PATCH_20261204.zip`, alinhado ao `server.js` fornecido na conversa.

O backend patch inclui pareamento, verificação do membro pela Oracle, token exclusivo do aparelho, consulta de entitlements, ticket de compra para o checkout PPV existente, autorização de reprodução baseada em entitlement/janela/`watch_enabled`, limite de duas sessões PPV e encerramento da sessão ao sair do player.

O pacote ainda precisa ser instalado na VM. A existência dos arquivos não significa que as rotas estejam ativas em produção. A confirmação objetiva é `GET /api/tv/health` com `success=true` e `migration="ready"`.

A página `web/tv/connect/index.html` e seu JS precisam ser publicados nos caminhos `tv/connect/index.html` e `assets/push2fast/tv-connect.js` no site JOJO Library.

A rota de reprodução entrega ao APK a fonte HTTPS configurada para o evento. Esta primeira fase não é DRM nem proxy de mídia, portanto não consegue cortar imediatamente uma reprodução já entregue por uma fonte externa.
