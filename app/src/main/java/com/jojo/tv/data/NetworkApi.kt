package com.jojo.tv.data

import com.jojo.tv.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

class NetworkApi {
    private val client = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .callTimeout(25, TimeUnit.SECONDS)
        .build()

    private val streamClient = client.newBuilder()
        .readTimeout(40, TimeUnit.SECONDS)
        .callTimeout(180, TimeUnit.SECONDS)
        .build()

    suspend fun get(
        url: String,
        bearer: String? = null,
        extraHeaders: Map<String, String> = emptyMap(),
        timeoutSeconds: Long? = null,
    ): JSONObject = withContext(Dispatchers.IO) {
        val builder = Request.Builder().url(url).get()
            .header("Accept", "application/json")
            // Revalida dados públicos sem proibir o armazenamento pelo CDN.
            .header("Cache-Control", "no-cache")
        // Dados autenticados nunca podem ser armazenados por caches compartilhados.
        // Leituras públicas deixam a política de cache do CDN/servidor prevalecer.
        if (!bearer.isNullOrBlank()) {
            builder.header("Authorization", "Bearer $bearer")
            builder.header("Cache-Control", "no-store")
        }
        extraHeaders.forEach { (name, value) ->
            if (name.isNotBlank() && value.isNotBlank()) builder.header(name, value)
        }
        execute(builder.build(), timeoutSeconds)
    }

    suspend fun post(url: String, json: JSONObject, bearer: String? = null): JSONObject = withContext(Dispatchers.IO) {
        val body = json.toString().toRequestBody("application/json; charset=utf-8".toMediaType())
        val builder = Request.Builder().url(url).post(body)
            .header("Accept", "application/json")
            .header("Cache-Control", "no-store")
        if (!bearer.isNullOrBlank()) builder.header("Authorization", "Bearer $bearer")
        execute(builder.build())
    }

    /** Lê um JSON grande em streaming, sem carregar o arquivo inteiro na memória da TV. */
    suspend fun <T> streamJson(url: String, block: (android.util.JsonReader) -> T): T = withContext(Dispatchers.IO) {
        // Os JSONs públicos e imutáveis por versão podem aproveitar o cache do CDN.
        val request = Request.Builder().url(url).get()
            .header("Accept", "application/json")
            .header("Cache-Control", "no-cache")
            .build()
        streamClient.newCall(request).execute().use { response ->
            if (!response.isSuccessful) throw ApiException(response.code, "Erro HTTP ${response.code}")
            val body = response.body ?: throw ApiException(response.code, "Resposta vazia do servidor.")
            android.util.JsonReader(java.io.InputStreamReader(body.byteStream(), Charsets.UTF_8)).use(block)
        }
    }

    private fun execute(request: Request, timeoutSeconds: Long? = null): JSONObject {
        val requestClient = if (timeoutSeconds != null && timeoutSeconds > 0L) {
            client.newBuilder()
                .readTimeout(timeoutSeconds, TimeUnit.SECONDS)
                .callTimeout(timeoutSeconds, TimeUnit.SECONDS)
                .build()
        } else client
        val call = requestClient.newCall(request)
        call.execute().use { response ->
            val raw = response.body?.string().orEmpty()
            val data = try {
                if (raw.trimStart().startsWith("[")) JSONObject().put("events", JSONArray(raw))
                else JSONObject(raw)
            } catch (_: Exception) {
                JSONObject().put("message", "A API retornou uma resposta inválida (${response.code}).")
            }
            if (!response.isSuccessful) {
                val message = data.optString("message").ifBlank { "Erro HTTP ${response.code}" }
                val errorCode = data.optString("code").takeIf { it.isNotBlank() }
                throw ApiException(response.code, message, errorCode)
            }
            if (data.has("success") && !data.optBoolean("success", true)) {
                throw ApiException(response.code, data.optString("message", "Operação não concluída."))
            }
            return data
        }
    }

    companion object {
        const val PPV_API = BuildConfig.PPV_API_BASE
        const val LIBRARY_BASE = BuildConfig.LIBRARY_BASE
        const val TV_CONNECT_BASE = BuildConfig.TV_CONNECT_BASE
    }
}

class ApiException(val status: Int, message: String, val code: String? = null) : IOException(message)
