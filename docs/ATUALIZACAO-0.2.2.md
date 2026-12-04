# JOJO TV 0.2.2 — aviso de PPV ao vivo e entrada no player

## Experiência do usuário

- A navegação superior mostra um selo vermelho `N AO VIVO` dentro do botão WATCH quando a conta vinculada possui um PPV comprado, autorizado e em transmissão.
- A aba JOJO WATCH mostra um destaque grande `AO VIVO`, título do evento e botão `ASSISTIR AGORA`.
- Os PPVs adquiridos continuam visíveis abaixo, com selo `COMPRADO`; os eventos no ar recebem também `AO VIVO`.
- Os acessos são consultados automaticamente a cada 30 segundos enquanto o app está aberto. A hora corrente é atualizada a cada 15 segundos para o contador acompanhar o início/fim programado.
- Há também o botão manual `ATUALIZAR`.

## Fluxo de reprodução

1. O APK lista apenas o que a API de dispositivo retornou como acesso ativo.
2. Para o evento selecionado, solicita `GET /api/tv/watch/:eventId` com o token desta TV.
3. O backend JOJOVendas valida a autorização e a janela e devolve um ticket/sessão e dados mínimos de player.
4. O APK abre o player integrado JOJO WATCH (Media3 para MP4/HLS/DASH ou WebView restrita a hosts HTTPS autorizados para iframe).
5. Ao sair, chama `POST /api/tv/watch/close` e encerra a sessão.

## Campos necessários no endpoint de acessos

A especificação do backend foi ampliada em `BACKEND_TV_API_CONTRACT.md`: `event_starts_at`, `event_ends_at`, `is_live` e `watch_enabled`. A data isolada (`YYYY-MM-DD`) não é usada para dizer que uma transmissão está acontecendo. O APK pode calcular a janela com início e fim; `is_live` permite ao servidor indicar o estado em tempo real.

## Limite operacional

A aplicação Android não consegue ativar rotas que não estejam implantadas na JOJOVendas. Antes de testar com uma compra real, confirme `/api/tv/health` com `migration="ready"` e verifique se `/api/tv/me/access` envia os campos de estado ao vivo. O botão e o contador não concedem autorização; a sessão de player continua dependendo do backend.
