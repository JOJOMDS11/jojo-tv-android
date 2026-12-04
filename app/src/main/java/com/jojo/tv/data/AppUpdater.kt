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
    private val client = OkHttpClient.Builder().callTimeout(300, TimeUnit.SECONDS).build()
    // Latest release publishes this manifest and JOJO-TV.apk automatically.
    private val manifestUrl = "https://github.com/JOJOMDS11/jojo-tv-android/releases/latest/download/jojo-tv-update.json"

    suspend fun check(): AppUpdate? = withContext(Dispatchers.IO) {
        val request = Request.Builder().url(manifestUrl).header("Cache-Control", "no-cache").build()
        client.newCall(request).execute().use { response ->
            if (!response.isSuccessful) return@withContext null
            val json = JSONObject(response.body?.string().orEmpty())
            val code = json.optInt("versionCode", 0)
            if (code <= currentVersionCode()) return@withContext null
            val apk = json.optString("apkUrl")
            val hash = json.optString("sha256").lowercase()
            if (!apk.startsWith("https://") || !apk.contains("github.com/") || !hash.matches(Regex("[a-f0-9]{64}"))) return@withContext null
            AppUpdate(code, json.optString("versionName", "Nova versão"), apk, hash, json.optString("notes", "Melhorias e correções."))
        }
    }

    /** O Android só deixa um app instalar outro se o usuário liberar "apps desconhecidos" para ele. */
    private suspend fun ensureInstallPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        if (context.packageManager.canRequestPackageInstalls()) return
        withContext(Dispatchers.Main) {
            val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.packageName))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            try {
                context.startActivity(intent)
            } catch (_: Exception) {
                // Algumas TVs não têm essa tela. O texto abaixo explica o caminho manual.
            }
        }
        throw IOException(
            "Para atualizar, libere \"Instalar apps desconhecidos\" para o JOJO TV na tela de configurações " +
                "(ou em Configurações > Apps > Segurança). Depois volte e toque em Atualizar agora."
        )
    }

    suspend fun downloadAndInstall(update: AppUpdate) {
        ensureInstallPermission()
        downloadVerifyAndOpen(update)
    }

    private suspend fun downloadVerifyAndOpen(update: AppUpdate) = withContext(Dispatchers.IO) {
        val request = Request.Builder().url(update.apkUrl).build()
        val apk = File(context.cacheDir, "jojo-tv-update.apk")
        apk.delete()
        var digest = ""
        client.newCall(request).execute().use { response ->
            if (!response.isSuccessful) error("Não foi possível baixar a atualização (${response.code}).")
            val body = response.body ?: error("Arquivo de atualização vazio.")
            val sha = MessageDigest.getInstance("SHA-256")
            body.byteStream().use { input ->
                apk.outputStream().use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        sha.update(buffer, 0, read)
                        output.write(buffer, 0, read)
                    }
                }
            }
            digest = sha.digest().joinToString("") { "%02x".format(it) }
        }
        if (!digest.equals(update.sha256, true)) { apk.delete(); error("A verificação de integridade do APK falhou.") }
        withContext(Dispatchers.Main) {
            val uri: Uri = FileProvider.getUriForFile(context, context.packageName + ".files", apk)
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            try {
                context.startActivity(intent)
            } catch (_: Exception) {
                throw IOException("Esta TV não abriu o instalador de apps. Instale o APK pelo Downloader.")
            }
        }
    }

    private fun currentVersionCode(): Int = try {
        @Suppress("DEPRECATION")
        context.packageManager.getPackageInfo(context.packageName, 0).versionCode
    } catch (_: Exception) { 0 }
}
