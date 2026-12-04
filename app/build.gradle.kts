name: Build and publish JOJO TV update

on:
  workflow_dispatch:

  push:
    branches: [ main, master ]
    paths:
      - 'app/**'
      - 'build.gradle.kts'
      - 'settings.gradle.kts'
      - 'gradle/**'
      - '.github/workflows/build-android-tv.yml'

permissions:
  contents: write

jobs:
  build:
    runs-on: ubuntu-latest

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Setup Java 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '17'

      - name: Setup Android SDK
        uses: android-actions/setup-android@v4
        with:
          packages: platform-tools

      - name: Install Android SDK packages
        run: |
          sdkmanager "platforms;android-36" "build-tools;36.0.0"

      - name: Setup Gradle 8.13
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '8.13'
          validate-wrappers: false

      - name: Regenerate Gradle Wrapper using trusted Gradle
        run: |
          gradle --no-daemon :wrapper \
            --gradle-version 8.13 \
            --distribution-type bin \
            --gradle-distribution-sha256-sum 20f1b1176237254a6fc204d8434196fa11a4cfb387567519c61556e8710aed78

      - name: Validate regenerated Gradle Wrapper
        uses: gradle/actions/wrapper-validation@v4

      - name: Configure persistent signing key
        env:
          KEYSTORE_B64: ${{ secrets.JOJO_TV_KEYSTORE_BASE64 }}
        run: |
          test -n "$KEYSTORE_B64" || {
            echo "Missing JOJO_TV_KEYSTORE_BASE64 repository secret"
            exit 1
          }

          echo "$KEYSTORE_B64" | base64 --decode > "$RUNNER_TEMP/jojo-tv-release.jks"

          test -s "$RUNNER_TEMP/jojo-tv-release.jks" || {
            echo "Keystore file is empty or invalid"
            exit 1
          }

          echo "JOJO_TV_KEYSTORE_PATH=$RUNNER_TEMP/jojo-tv-release.jks" >> "$GITHUB_ENV"

      - name: Verify signing key (diagnostico, nao imprime senhas)
        env:
          JOJO_TV_KEYSTORE_PASSWORD: ${{ secrets.JOJO_TV_KEYSTORE_PASSWORD }}
          JOJO_TV_KEY_ALIAS: ${{ secrets.JOJO_TV_KEY_ALIAS }}
          JOJO_TV_KEY_PASSWORD: ${{ secrets.JOJO_TV_KEY_PASSWORD }}
        run: |
          echo "keystore bytes: $(stat -c%s "$JOJO_TV_KEYSTORE_PATH")"
          echo "storepass length: ${#JOJO_TV_KEYSTORE_PASSWORD}"
          echo "keypass length: ${#JOJO_TV_KEY_PASSWORD}"
          echo "alias length: ${#JOJO_TV_KEY_ALIAS}"
          SP=$(printf '%s' "$JOJO_TV_KEYSTORE_PASSWORD" | tr -d '\r\n')
          if keytool -list -keystore "$JOJO_TV_KEYSTORE_PATH" -storepass "$SP" > /dev/null 2>&1; then
            echo "OK: senha da keystore confere"
          else
            echo "ERRO: senha da keystore NAO confere (ou arquivo corrompido)"
            keytool -list -keystore "$JOJO_TV_KEYSTORE_PATH" -storepass "$SP" 2>&1 | grep -iv "$SP" | head -3 || true
            exit 1
          fi

      - name: Build signed APK
        env:
          JOJO_TV_KEYSTORE_PASSWORD: ${{ secrets.JOJO_TV_KEYSTORE_PASSWORD }}
          JOJO_TV_KEY_ALIAS: ${{ secrets.JOJO_TV_KEY_ALIAS }}
          JOJO_TV_KEY_PASSWORD: ${{ secrets.JOJO_TV_KEY_PASSWORD }}
        run: |
          gradle assembleRelease \
            -PappVersionCode=${{ github.run_number }} \
            -PappVersionName=1.${{ github.run_number }}.0

      - name: Create update manifest
        run: |
          APK="app/build/outputs/apk/release/app-release.apk"

          test -f "$APK" || {
            echo "Release APK was not generated"
            exit 1
          }

          SHA=$(sha256sum "$APK" | cut -d' ' -f1)

          mkdir -p release
          cp "$APK" release/JOJO-TV.apk

          cat > release/jojo-tv-update.json <<EOF
          {
            "versionCode": ${{ github.run_number }},
            "versionName": "1.${{ github.run_number }}.0",
            "apkUrl": "https://github.com/${{ github.repository }}/releases/latest/download/JOJO-TV.apk",
            "sha256": "$SHA",
            "notes": "Nova versão do JOJO TV. Atualização publicada automaticamente pelo GitHub."
          }
          EOF

          echo "APK SHA256: $SHA"
          cat release/jojo-tv-update.json

      - name: Publish latest release assets
        env:
          GH_TOKEN: ${{ github.token }}
        run: |
          TAG="jojo-tv-${{ github.run_number }}"

          gh release create "$TAG" \
            release/JOJO-TV.apk \
            release/jojo-tv-update.json \
            --title "JOJO TV 1.${{ github.run_number }}.0" \
            --notes "Versão automática do JOJO TV. O aplicativo verifica esta release ao iniciar." \
            --latest
