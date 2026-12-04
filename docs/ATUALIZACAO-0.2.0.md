# JOJO TV 0.2.0 — alterações preparadas

## Aplicativo

- Adicionado `coil-network-okhttp` para fornecer carregamento HTTPS das capas do Coil 3.
- A tela de uma companhia agora solicita o catálogo completo; a tela inicial continua usando a seleção de eventos com reprodução pública compatível.
- Adicionado filtro de **BRANDS / SHOWS** derivado dos campos `brand` e `show` do catálogo da companhia.
- Adicionadas marcações verdes **✅ COMPRADO** na loja, no Watch e na Conta, cruzando o catálogo com os acessos confirmados pelo backend.
- Adicionada data e contagem regressiva; o horário é apresentado somente quando a API fornece `event_time`, `start_time` ou uma data ISO com horário. Datas sem horário não recebem um horário inventado.
- PPVs comprados mostram **VER CARD** e **ASSISTIR AGORA**; PPVs não comprados mostram a opção de card e o checkout. A autorização de reprodução continua sendo verificada no servidor.
- Adicionada tela Conta com aparelho, versão, número de acessos, atualização de acessos, compras e desvinculação deste aparelho.
- Adicionadas preferências locais de companhias favoritas, persistidas em `SharedPreferences` neste aparelho.

## Dependências externas

- O fluxo Conta/compra/watch/revogação depende das rotas `/api/tv/*` estarem efetivamente instaladas e saudáveis na JOJOVendas. O manual de operação de 04/12/2026 registrou o patch como preparado, não como confirmação de produção.
- Para exibir as lutas reais, a resposta dos produtos precisa incluir `fight_card`; o contrato opcional está documentado em `BACKEND_TV_API_CONTRACT.md`. Sem esse campo, o app explica que o card ainda não está publicado.
- A hora real do show depende de `event_time`, `start_time` ou `event_starts_at` ISO no retorno da API.
- Imagens dependem de URLs HTTPS válidas fornecidas pelo catálogo/JOJOVendas.

## Build

Versão fonte local: `versionCode=2`, `versionName=0.2.0`. O APK precisa ser compilado com Android SDK Platform 36 e a assinatura permanente de release para atualizar uma instalação assinada existente.
