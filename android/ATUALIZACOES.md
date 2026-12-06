# Atualizações automáticas do JOJO TV

O app consulta `https://github.com/jojomds11/wrestling-chronology-feed/releases/latest/download/jojo-tv-update.json` ao iniciar. O manifesto informa `versionCode`, `versionName`, `apkUrl`, `sha256` e `notes`. O APK é baixado, validado por SHA-256 e entregue ao instalador oficial do Android. A pessoa precisa confirmar a instalação; o Android pode exigir habilitar instalação desta origem.

## Configuração obrigatória antes da primeira publicação

As atualizações Android precisam ser assinadas sempre com a MESMA chave. Se a assinatura mudar, o Android recusa atualizar por cima do app instalado.

1. Gere uma chave de release permanente usando `keytool` (não perca o arquivo `.jks` nem a senha):

   `keytool -genkeypair -v -keystore jojo-tv-release.jks -alias jojo-tv -keyalg RSA -keysize 2048 -validity 10000`

2. Converta o arquivo para Base64 (Git Bash):

   `base64 -w 0 jojo-tv-release.jks > jojo-tv-release.b64`

3. No GitHub, Settings > Secrets and variables > Actions, crie estes Repository secrets:
   - `JOJO_TV_KEYSTORE_BASE64`: conteúdo completo de `jojo-tv-release.b64`
   - `JOJO_TV_KEYSTORE_PASSWORD`: senha do keystore
   - `JOJO_TV_KEY_ALIAS`: `jojo-tv` (ou alias escolhido)
   - `JOJO_TV_KEY_PASSWORD`: senha da chave

4. Não envie o `.jks`, o `.b64` ou senhas ao repositório/chat. Guarde uma cópia segura offline da chave.

Depois disso, cada push que alterar `app/**` (ou os arquivos de build) gera um APK assinado e publica uma GitHub Release marcada como latest, com `JOJO-TV.apk` e `jojo-tv-update.json`. O app detecta a versão na próxima abertura.

**Importante:** o primeiro APK instalado na TV também precisa ser assinado com essa mesma chave. Faça a primeira instalação a partir da release criada por este workflow. Se já instalou um APK de teste assinado com outra chave, será necessário desinstalá-lo antes da primeira instalação assinada (isso pode apagar dados locais).


## JOJO TV 0.2.0

Esta versão aumenta o `versionCode` local para 2 e `versionName` para 0.2.0. Para disponibilizar atualização automática, o APK precisa ser construído e assinado com o mesmo keystore de produção configurado nos secrets do GitHub Actions; não distribua um APK debug como substituto da release assinada.


## Versões publicadas pelo workflow

O workflow usa `versionName` `0.2.N` e `versionCode` `2000 + run_number`, mantendo a atualização acima do APK de preparação 0.2.0 (code 2) e acima das versões anteriores geradas pelo próprio workflow (que usavam `run_number`). Antes de publicar, confirme no GitHub Actions que os quatro secrets de assinatura listados acima já existem; sem a mesma chave permanente, não é possível atualizar a instalação atual por cima.
