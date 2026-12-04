package com.jojo.tv.data

import com.jojo.tv.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

class NetworkApi {
    private val client = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .callTimeout(25, TimeUnit.SECONDS)
        .build()

    suspend fun get(url: String, bearer: String? = null): JSONObject = withContext(Dispatchers.IO) {
        val builder = Request.Builder().url(url).get()
            .header("Accept", "application/json")
            .header("Cache-Control", "no-store")
        if (!bearer.isNullOrBlank()) builder.header("Authorization", "Bearer $bearer")
        execute(builder.build())
    }

    suspend fun post(url: String, json: JSONObject, bearer: String? = null): JSONObject = withContext(Dispatchers.IO) {
        val body = json.toString().toRequestBody("application/json; charset=utf-8".toMediaType())
        val builder = Request.Builder().url(url).post(body)
            .header("Accept", "application/json")
            .header("Cache-Control", "no-store")
        if (!bearer.isNullOrBlank()) builder.header("Authorization", "Bearer $bearer")
        execute(builder.build())
    }

    private fun execute(request: Request): JSONObject {
        client.newCall(request).execute().use { response ->
            val raw = response.body?.string().orEmpty()
            val data = try { JSONObject(raw) } catch (_: Exception) {
                JSONObject().put("message", "A API retornou uma resposta inválida (${response.code}).")
            }
            if (!response.isSuccessful) {
                val message = data.optString("message").ifBlank { "Erro HTTP ${response.code}" }
                throw ApiException(response.code, message)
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

class ApiException(val status: Int, message: String) : IOException(message)
