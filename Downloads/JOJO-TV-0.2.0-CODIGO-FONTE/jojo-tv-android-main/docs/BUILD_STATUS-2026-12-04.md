# Build status — JOJO TV 0.2.0

Preparação do código concluída em 04/12/2026.

## Resultado disponível

- Fonte Kotlin e configuração Gradle atualizadas para 0.2.0 (`versionCode=2`).
- Manifest Android validado como XML bem formado.
- Verificação sintática do Kotlin não apontou erros de parser. Esta verificação não substitui uma compilação Gradle/Android.
- Script `build-apk-debug.ps1` incluído para Windows.
- Workflow do GitHub Actions ajustado para publicar versões `0.2.N` com `versionCode` monotônico acima do código de preparação, desde que os secrets permanentes de assinatura estejam configurados.

## Por que o APK não foi gerado aqui

O ambiente de trabalho não possui Android SDK Platform 36 nem Android Build Tools. A tentativa de iniciar o Gradle Wrapper também falhou porque o host `services.gradle.org` não pôde ser resolvido (`UnknownHostException`). Sem SDK e sem a distribuição Gradle, não é tecnicamente possível compilar ou verificar um APK neste ambiente.

## Como gerar no Windows

1. Instale Android Studio e Android SDK Platform 36 / Build Tools 36.0.0 pelo SDK Manager.
2. Abra a pasta extraída do projeto.
3. Execute em PowerShell: `./build-apk-debug.ps1`.
4. O APK debug ficará em `app/build/outputs/apk/debug/app-debug.apk`.

Um APK debug pode não atualizar uma instalação assinada com a chave de produção. Para distribuir uma atualização sobre uma instalação existente, gere `assembleRelease` usando exatamente o mesmo keystore de assinatura permanente configurado no GitHub Actions. Não compartilhe o keystore, senhas ou secrets.

## Dependências de produção

- O backend TV precisa ter as rotas `/api/tv/*` efetivamente instaladas. O manual recebido em 04/12/2026 registra o patch como preparado e exige verificar `/api/tv/health` com `migration="ready"`; não há confirmação de implantação neste trabalho.
- Para a lista real de combates, a API de catálogo precisa incluir `fight_card`. O APK apresenta a opção de card mas informa quando os dados ainda não foram publicados.
- A data/hora é exibida com base nos campos de horário presentes na resposta; o APK não cria horários ausentes.
