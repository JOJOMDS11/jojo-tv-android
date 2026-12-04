# Build status — JOJO TV 0.2.2

Preparação do código atualizada em 04/12/2026. Esta revisão acrescenta a experiência de PPV ao vivo na aba JOJO WATCH, mantendo as mudanças de conta, preferências, brands e carregamento de imagens da versão 0.2.1.

## O que foi alterado

- Versão Android local atualizada para `0.2.2` (`versionCode=4`).
- A navegação superior mostra o contador vermelho `N AO VIVO` no botão WATCH quando há uma compra autorizada em transmissão.
- A aba WATCH ganhou um banner de destaque `AO VIVO` e a ação `ASSISTIR AGORA`. Os PPVs comprados ficam listados abaixo e os ao vivo são ordenados primeiro.
- O app sincroniza `/api/tv/me/access` a cada 30 segundos enquanto está aberto e atualiza o relógio da interface a cada 15 segundos; existe atualização manual.
- A ação de assistir chama `/api/tv/watch/:eventId` com o token da TV, abre o player com a sessão retornada pelo backend e encerra a sessão com `/api/tv/watch/close` ao sair.
- O contador só é apresentado para acesso autorizado com `watch_enabled=true` e `is_live=true` ou uma janela completa `event_starts_at`–`event_ends_at` que inclua o horário atual. Data isolada não cria aviso ao vivo.
- `Models.kt` foi compilado isoladamente com Kotlin, e um teste executável validou os cenários: dentro da janela, antes, depois, live informado pelo servidor e data sem horário.
- Manifesto e scripts do projeto foram preservados.

## Dependência da API JOJOVendas

O contrato Android agora exige que `GET /api/tv/me/access` devolva por PPV: `event_starts_at`, `event_ends_at`, `is_live` e `watch_enabled`. O contrato completo e o exemplo JSON estão em `docs/BACKEND_TV_API_CONTRACT.md`. O backend deve calcular/fornecer o estado ao vivo com fuso explícito.

A aba e o selo não liberam conteúdo. O acesso ao player continua dependendo da validação server-side de entitlement e da janela no endpoint `GET /api/tv/watch/:eventId`.

**O pacote Android não modifica a JOJOVendas automaticamente.** As rotas `/api/tv/*` precisam estar instaladas e saudáveis em produção; confirme `/api/tv/health` com `migration="ready"`. Caso a versão atual da JOJOVendas não envie os campos ao vivo, o backend precisará do ajuste correspondente.

## Estado da compilação

Não foi possível gerar o APK neste ambiente. `bash gradlew --version` falhou porque `services.gradle.org` não pôde ser resolvido (`UnknownHostException`); também não há `ANDROID_HOME`/`ANDROID_SDK_ROOT` nem Android SDK Platform 36 instalados. O teste Kotlin isolado não substitui `assembleDebug` ou `assembleRelease`.

Para gerar no Windows, instalar Android Studio + SDK Platform 36 / Build Tools 36.0.0 e executar `build-apk-debug.ps1` ou `gradlew.bat assembleDebug`. Para atualizar uma instalação assinada, usar `assembleRelease` com o mesmo keystore permanente configurado no GitHub Actions.
