package com.jojo.tv.data

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

data class AppUpdate(val versionCode: Int, val versionName: String, val apkUrl: String, val sha256: String, val notes: String)

class AppUpdater(private val context: Context) {
    private val checkClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .callTimeout(30, TimeUnit.SECONDS)
        .build()

    // O download não pode ter limite total de tempo: em Wi-Fi fraco um APK grande demora mais que 5 minutos.
    private val downloadClient = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .callTimeout(0, TimeUnit.SECONDS)
        .build()

    // Latest release publishes this manifest and JOJO-TV.apk automatically.
    private val manifestUrl = "https://github.com/JOJOMDS11/jojo-tv-android/releases/latest/download/jojo-tv-update.json"
    private val apkFile: File get() = File(context.cacheDir, "jojo-tv-update.apk")

    /** Retorna a atualização disponível ou null se já está na versão mais recente. Lança erro se a consulta falhar. */
    suspend fun check(): AppUpdate? = withContext(Dispatchers.IO) {
        val request = Request.Builder().url(manifestUrl).header("Cache-Control", "no-cache").build()
        checkClient.newCall(request).execute().use { response ->
            if (!response.isSuccessful) throw IOException("Não foi possível consultar as atualizações (HTTP ${response.code}).")
            val json = JSONObject(response.body?.string().orEmpty())
            val code = json.optInt("versionCode", 0)
            if (code <= currentVersionCode()) return@withContext null
            val apk = json.optString("apkUrl")
            val hash = json.optString("sha256").lowercase()
            if (!apk.startsWith("https://") || !apk.contains("github.com/") || !hash.matches(Regex("[a-f0-9]{64}"))) {
                throw IOException("O manifesto de atualização está inválido.")
            }
            AppUpdate(code, json.optString("versionName", "Nova versão"), apk, hash, json.optString("notes", "Melhorias e correções."))
        }
    }

    /** O Android só deixa um app instalar outro se o usuário liberar "apps desconhecidos" para ele. */
    fun canInstall(): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.O || context.packageManager.canRequestPackageInstalls()

    fun openInstallPermissionSettings(): Boolean = try {
        context.startActivity(
            Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.packageName))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        )
        true
    } catch (_: Exception) { false }

    /** APK já baixado e íntegro (por exemplo, o app reiniciou depois de liberar a permissão). */
    suspend fun cachedApk(update: AppUpdate): File? = withContext(Dispatchers.IO) {
        val file = apkFile
        if (!file.exists() || file.length() == 0L) return@withContext null
        val digest = file.inputStream().use { input ->
            val sha = MessageDigest.getInstance("SHA-256")
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                sha.update(buffer, 0, read)
            }
            sha.digest().joinToString("") { "%02x".format(it) }
        }
        if (digest.equals(update.sha256, true)) file else null
    }

    /** Baixa e confere o SHA-256. [onProgress] recebe (bytes lidos, total ou -1 se desconhecido). */
    suspend fun download(update: AppUpdate, onProgress: (Long, Long) -> Unit): File = withContext(Dispatchers.IO) {
        val request = Request.Builder().url(update.apkUrl).build()
        val apk = apkFile
        apk.delete()
        var digest = ""
        downloadClient.newCall(request).execute().use { response ->
            if (!response.isSuccessful) error("Não foi possível baixar a atualização (${response.code}).")
            val body = response.body ?: error("Arquivo de atualização vazio.")
            val total = body.contentLength()
            val sha = MessageDigest.getInstance("SHA-256")
            var done = 0L
            var reported = 0L
            onProgress(0L, total)
            body.byteStream().use { input ->
                apk.outputStream().use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        sha.update(buffer, 0, read)
                        output.write(buffer, 0, read)
                        done += read
                        if (done - reported >= 256 * 1024) { reported = done; onProgress(done, total) }
                    }
                }
            }
            onProgress(done, if (total > 0) total else done)
            digest = sha.digest().joinToString("") { "%02x".format(it) }
        }
        if (!digest.equals(update.sha256, true)) { apk.delete(); error("A verificação de integridade do APK falhou. Tente novamente.") }
        apk
    }

    /** Abre o instalador do Android para o APK já verificado. Chamar na thread principal. */
    @Suppress("DEPRECATION")
    fun launchInstaller(apk: File) {
        val uri: Uri = FileProvider.getUriForFile(context, context.packageName + ".files", apk)
        val flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION
        val attempts = listOf(
            Intent(Intent.ACTION_INSTALL_PACKAGE).apply { data = uri; addFlags(flags) },
            Intent(Intent.ACTION_VIEW).apply { setDataAndType(uri, "application/vnd.android.package-archive"); addFlags(flags) },
        )
        for (intent in attempts) {
            try {
                context.startActivity(intent)
                return
            } catch (_: Exception) { /* tenta o próximo jeito de abrir o instalador */ }
        }
        throw IOException("Esta TV não abriu o instalador de apps. Instale o APK pelo Downloader.")
    }

    private fun currentVersionCode(): Int = try {
        @Suppress("DEPRECATION")
        context.packageManager.getPackageInfo(context.packageName, 0).versionCode
    } catch (_: Exception) { 0 }
}
