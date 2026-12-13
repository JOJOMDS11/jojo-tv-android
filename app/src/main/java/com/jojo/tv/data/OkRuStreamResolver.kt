package com.jojo.tv.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.FormBody
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.io.IOException
import java.net.URI
import java.util.concurrent.TimeUnit

data class OkRuResolvedStream(
    val url: String,
    val type: String,
    val quality: String,
)

/**
 * Resolve um vídeo público do OK.ru para a URL de mídia publicada pelo próprio player.
 * A reprodução fica a cargo do Media3, não do Chromium/WebView.
 */
object OkRuStreamResolver {
    const val ORIGIN = "https://ok.ru"
    const val AUTO = 0
    const val USER_AGENT =
        "Mozilla/5.0 (Linux; Android 13; TV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

    private val client by lazy {
        OkHttpClient.Builder()
            .connectTimeout(12, TimeUnit.SECONDS)
            .readTimeout(18, TimeUnit.SECONDS)
            .callTimeout(30, TimeUnit.SECONDS)
            .followRedirects(true)
            .retryOnConnectionFailure(true)
            .build()
    }

    suspend fun resolve(
        sourceUrl: String,
        maxHeight: Int = AUTO,
        allowHls: Boolean = true,
    ): OkRuResolvedStream = withContext(Dispatchers.IO) {
        val videoId = Regex("""/video(?:embed)?/(\d{8,})(?:[-/?]|$)""", RegexOption.IGNORE_CASE)
            .find(sourceUrl)?.groupValues?.getOrNull(1)
            ?: throw IOException("O link do OK.ru não contém um ID de vídeo reconhecido.")

        val headers = mapOf(
            "User-Agent" to USER_AGENT,
            "Referer" to "$ORIGIN/",
            "Origin" to ORIGIN,
            "Accept-Language" to "ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7",
        )

        var metadata: JSONObject? = null
        var metadataUrl = ""
        var location = ""

        val embedRequest = Request.Builder()
            .url("$ORIGIN/videoembed/$videoId")
            .get()
            .header("User-Agent", USER_AGENT)
            .header("Referer", "$ORIGIN/")
            .header("Origin", ORIGIN)
            .header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
            .header("Accept-Language", headers.getValue("Accept-Language"))
            .build()

        client.newCall(embedRequest).execute().use { response ->
            if (response.isSuccessful) {
                val html = response.body?.string().orEmpty()
                val config = extractPlayerConfig(html)
                if (config != null) {
                    val flashvars = config.optJSONObject("flashvars")
                    if (flashvars != null) {
                        location = flashvars.optString("location")
                        metadataUrl = flashvars.optString("metadataUrl")
                        metadata = parseMetadataValue(flashvars)
                    }
                }
            } else {
                throw IOException("O OK.ru recusou a leitura dos metadados (HTTP \${response.code}).")
            }
        }

        if (metadata == null && metadataUrl.isNotBlank()) {
            metadata = requestMetadataUrl(metadataUrl, location, headers)
        }
        if (metadata == null) {
            metadata = requestMetadataApi(videoId, headers)
        }

        val data = metadata ?: throw IOException("O OK.ru não entregou os metadados do vídeo.")
        val variants = parseVariants(data)
        val hls = selectHlsUrl(data)
        // AUTO prioriza uma variante MP4 previsível (480p quando publicada).
        // HLS fica como fallback: alguns dispositivos/links adaptativos oscilam
        // e podem trocar de resolução durante a reprodução.
        val chosen = if (maxHeight == AUTO) selectAutoVariant(variants) else selectPreferredVariant(variants, maxHeight)
        if (chosen != null) {
            val safeUrl = normalizeMediaUrl(chosen.url)
            val host = runCatching { URI(safeUrl).host.orEmpty() }.getOrDefault("")
            if (!safeUrl.startsWith("https://") || host.isBlank()) throw IOException("O OK.ru retornou um endereço de vídeo inválido.")
            val prefix = if (maxHeight == AUTO) "AUTO · " else ""
            return@withContext OkRuResolvedStream(safeUrl, "mp4", prefix + chosen.name.uppercase() + " · " + chosen.height + "p")
        }
        if (allowHls && hls != null) return@withContext OkRuResolvedStream(hls, "hls", "HLS adaptativo")

        throw IOException("O OK.ru não publicou uma variante MP4 ou HLS reproduzível.")
    }

    private fun extractPlayerConfig(html: String): JSONObject? {
        val expression = Regex(
            """data-options\s*=\s*(["'])(.*?)\1""",
            setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL),
        )
        for (match in expression.findAll(html)) {
            val raw = decodeHtmlEntities(match.groupValues.getOrNull(2).orEmpty())
            val config = runCatching { JSONObject(raw) }.getOrNull() ?: continue
            if (config.optJSONObject("flashvars") != null) return config
        }
        return null
    }

    private fun parseMetadataValue(flashvars: JSONObject): JSONObject? {
        flashvars.optJSONObject("metadata")?.let { return it }
        val raw = flashvars.optString("metadata")
        if (raw.isNotBlank() && raw != "null") {
            val decoded = decodeHtmlEntities(raw)
            runCatching { JSONObject(decoded) }.getOrNull()?.let { return it }
        }
        return null
    }

    private fun requestMetadataUrl(
        rawUrl: String,
        location: String,
        headers: Map<String, String>,
    ): JSONObject? {
        val url = when {
            rawUrl.startsWith("//") -> "https:$rawUrl"
            rawUrl.startsWith("/") -> "$ORIGIN$rawUrl"
            else -> rawUrl
        }
        if (!url.startsWith("https://")) return null
        val form = FormBody.Builder().apply {
            if (location.isNotBlank()) add("st.location", location)
        }.build()
        val request = Request.Builder().url(url).post(form)
            .header("User-Agent", headers.getValue("User-Agent"))
            .header("Referer", "$ORIGIN/")
            .header("Origin", ORIGIN)
            .header("Accept", "application/json, text/plain, */*")
            .build()
        return runCatching {
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return@use null
                response.body?.string()?.let(::parseJsonObject)
            }
        }.getOrNull()
    }

    private fun requestMetadataApi(videoId: String, headers: Map<String, String>): JSONObject? {
        val form = FormBody.Builder().add("mid", videoId).build()
        val request = Request.Builder()
            .url("https://www.ok.ru/dk?cmd=videoPlayerMetadata")
            .post(form)
            .header("User-Agent", headers.getValue("User-Agent"))
            .header("Referer", "$ORIGIN/")
            .header("Origin", ORIGIN)
            .header("Accept", "application/json, text/plain, */*")
            .build()
        return runCatching {
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return@use null
                response.body?.string()?.let(::parseJsonObject)
            }
        }.getOrNull()
    }

    private fun parseJsonObject(raw: String): JSONObject? {
        val value = raw.trim()
        if (value.isBlank()) return null
        return runCatching { JSONObject(value) }.getOrNull()
    }

    private fun parseVariants(metadata: JSONObject): List<OkRuVideoVariant> {
        val rows = metadata.optJSONArray("videos") ?: return emptyList()
        val variants = ArrayList<OkRuVideoVariant>(rows.length())
        for (index in 0 until rows.length()) {
            val row = rows.optJSONObject(index) ?: continue
            val name = row.optString("name").trim().lowercase()
            val url = row.optString("url").trim()
            val height = qualityHeight(name)
            if (name.isNotBlank() && height > 0 && url.startsWith("https://")) {
                variants += OkRuVideoVariant(name, url, height)
            }
        }
        return variants
    }

    internal fun qualityHeight(name: String): Int {
        val normalized = name.trim().lowercase().replace(" ", "")
        return when (normalized) {
            "ultra", "4k", "2160p" -> 2160
            "quad", "1440p" -> 1440
            "full", "1080p" -> 1080
            "hd", "720p" -> 720
            "sd", "480p" -> 480
            "low", "360p" -> 360
            "lowest", "240p" -> 240
            "mobile", "144p" -> 144
            else -> Regex("""(\d{3,4})p?""").matchEntire(normalized)?.groupValues?.getOrNull(1)?.toIntOrNull() ?: 0
        }
    }

    internal fun selectAutoVariant(variants: List<OkRuVideoVariant>): OkRuVideoVariant? {
        if (variants.isEmpty()) return null
        val atLeast480 = variants.filter { it.height >= 480 }
        return atLeast480.minByOrNull { it.height }
            ?: variants.maxByOrNull { it.height }
    }

    internal fun selectHlsUrl(metadata: JSONObject): String? =
        listOf("hlsManifestUrl", "hlsMasterPlaylistUrl", "ondemandHls").asSequence()
            .map { normalizeMediaUrl(metadata.optString(it)) }
            .firstOrNull { url -> url.startsWith("https://") && !runCatching { URI(url).host }.getOrNull().isNullOrBlank() }

    internal fun selectPreferredVariant(variants: List<OkRuVideoVariant>, maxHeight: Int = 720): OkRuVideoVariant? {
        if (variants.isEmpty()) return null
        return variants
            .filter { it.height <= maxHeight.coerceAtLeast(144) }
            .maxByOrNull { it.height }
    }

    private fun normalizeMediaUrl(raw: String): String = when {
        raw.startsWith("//") -> "https:$raw"
        else -> raw.trim()
    }

    private fun decodeHtmlEntities(raw: String): String = raw
        .replace("&quot;", "\"", ignoreCase = true)
        .replace("&#34;", "\"", ignoreCase = true)
        .replace("&#x22;", "\"", ignoreCase = true)
        .replace("&#39;", "'", ignoreCase = true)
        .replace("&lt;", "<", ignoreCase = true)
        .replace("&gt;", ">", ignoreCase = true)
        .replace("&amp;", "&", ignoreCase = true)
}

internal data class OkRuVideoVariant(
    val name: String,
    val url: String,
    val height: Int,
)
