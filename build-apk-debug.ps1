$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $ProjectRoot

$Sdk = $env:ANDROID_HOME
if ([string]::IsNullOrWhiteSpace($Sdk)) { $Sdk = $env:ANDROID_SDK_ROOT }
if ([string]::IsNullOrWhiteSpace($Sdk)) {
    throw 'Android SDK não encontrado. Instale o Android Studio e o SDK Platform 36; depois defina ANDROID_HOME ou ANDROID_SDK_ROOT.'
}

$AndroidJar = Join-Path $Sdk 'platforms/android-36/android.jar'
if (-not (Test-Path $AndroidJar)) {
    throw "Android SDK Platform 36 não encontrado em $AndroidJar. Instale pelo SDK Manager."
}

$Wrapper = Join-Path $ProjectRoot 'gradlew.bat'
if (-not (Test-Path $Wrapper)) { throw 'gradlew.bat não encontrado.' }

Write-Host 'Compilando JOJO TV 0.2.0 (APK debug)...' -ForegroundColor Cyan
& $Wrapper --no-daemon assembleDebug -PappVersionCode=2 -PappVersionName=0.2.0
if ($LASTEXITCODE -ne 0) { throw "Gradle terminou com código $LASTEXITCODE." }

$Apk = Join-Path $ProjectRoot 'app/build/outputs/apk/debug/app-debug.apk'
if (-not (Test-Path $Apk)) { throw 'O Gradle terminou, mas o APK esperado não foi encontrado.' }
$Hash = (Get-FileHash -Algorithm SHA256 $Apk).Hash.ToLowerInvariant()
Write-Host ''
Write-Host 'APK gerado:' -ForegroundColor Green
Write-Host $Apk
Write-Host "SHA-256: $Hash"
