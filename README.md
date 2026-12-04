# JOJO TV — Android TV / Google TV starter

Projeto Android nativo para instalação em Android TV e Google TV por APK. Interface paisagem, pensada para controle remoto, com as áreas Início, Acervo, Loja PPV, JOJO WATCH e Conectar TV.

## O que já está no projeto

- Launcher Android TV com `CATEGORY_LEANBACK_LAUNCHER`, suporte Leanback, touchscreen opcional e banner para a tela inicial.
- Interface Compose for TV com foco de D-pad, cards e navegação horizontal.
- Carregamento do índice público `assets/fast-home.json` do repositório JOJO Library.
- Carregamento do catálogo de ofertas `GET https://jojovendas.vercel.app/api/ppv/catalog`.
- Tela de pareamento por QR pronta para consumir a rota de início e consultar aprovação. O código não é gerado localmente como se já estivesse vinculado.
- Token de dispositivo guardado com AES/GCM por chave no Android Keystore.
- Player Media3: MP4/MKV públicos do Internet Archive no acervo e MP4/HLS/DASH quando liberados pelo JOJO WATCH. VK/OK.ru e outros provedores sem arquivo direto são identificados, mas não são forçados a abrir como vídeo direto; precisam de integração e testes específicos para TV.
- Página móvel de aprovação do pareamento (`web/tv/connect/index.html` + `web/assets/push2fast/tv-connect.js`), pronta para copiar ao repositório JOJO Library.
- Integração compatível com o patch aditivo do backend: pareamento, acessos PPV, checkout pelo celular e sessão de reprodução com encerramento ao sair.

## Limites desta entrega

**Isto é o código-fonte inicial, não um APK já compilado.** Neste ambiente não há Android SDK nem Gradle instalado, então não foi possível gerar/validar o binário APK em emulador ou TV física.

As rotas `/api/tv/*` estão preparadas no pacote separado `JOJO_TV_BACKEND_PATCH_20261204`. Ainda precisam ser instaladas na JOJOVendas e a migração SQL precisa ser aplicada. A página móvel incluída precisa ser copiada para o repositório JOJO Library e publicada no caminho `/tv/connect`. Até isso acontecer:

- O catálogo público pode carregar.
- O aplicativo informa que o pareamento geral ainda não está habilitado.
- Não existe login de TV funcional, checkout iniciado pelo APK ou reprodução PPV liberada por este esqueleto.
- A ausência das rotas não libera conteúdo nem cria direitos de compra.

Veja `docs/BACKEND_TV_API_CONTRACT.md` e o arquivo `INSTALAR-NO-BACKEND.txt` do patch. Para publicar a página do celular, copie `web/tv/connect/index.html` para `tv/connect/index.html` e `web/assets/push2fast/tv-connect.js` para `assets/push2fast/tv-connect.js` na raiz do repositório JOJO Library. Use o pacote separado `JOJO_TV_BACKEND_PATCH_20261204.zip` para instalar as rotas aditivas. Não substitua o `server.js` inteiro.

## Construir o APK no Windows

1. Instale o Android Studio estável e o Android SDK Platform 36 / Build Tools pelo SDK Manager.
2. Abra esta pasta no Android Studio com **Open**.
3. Aguarde a sincronização do Gradle. O bootstrap incluído (`gradle/wrapper/GradleWrapperMain.java` + JAR) baixa a distribuição oficial Gradle 8.13 se ela ainda não estiver disponível na pasta do projeto. É necessária internet na máquina de build.
4. No terminal integrado do Android Studio, execute:

```bat
gradlew.bat assembleDebug
```

O APK de teste deve sair em:

```text
app\build\outputs\apk\debug\app-debug.apk
```

Para gerar uma versão assinada de distribuição, use **Build > Generate Signed Bundle / APK > APK** e mantenha a chave de assinatura fora do repositório Git.

## Construir no Linux/macOS

Com Android SDK Platform 36, JDK 17 e conexão à internet na primeira execução:

```bash
./gradlew assembleDebug
```

Saída: `app/build/outputs/apk/debug/app-debug.apk`.

## Teste em Android TV / Google TV

Ative as opções de desenvolvedor e depuração USB/rede no dispositivo, conecte com ADB e instale o APK:

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Valide foco por setas/OK/voltar, carregamento do catálogo, QR de pareamento após implantação do backend e player em um dispositivo real. Uma reprodução iniciada em emulador não garante compatibilidade com todos os firmwares e provedores.

## Versões base

- Android Gradle Plugin: 8.13.2
- Kotlin: 2.2.21
- Jetpack Compose BOM: 2026.09.00
- Compose for TV: 1.0.0
- AndroidX Media3: 1.11.1
- minSdk 23, targetSdk 36, compileSdk 36

Dependências e recomendações de TV seguem os guias oficiais do Android Developers. Antes de distribuir publicamente, atualizar versões e executar a matriz de compatibilidade em aparelhos reais.
