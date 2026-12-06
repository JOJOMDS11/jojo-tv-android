package com.jojo.tv.data

import android.os.Build
import org.json.JSONObject

class PairingRepository(private val api: NetworkApi = NetworkApi()) {
    suspend fun start(): PairingStart {
        val body = JSONObject()
            .put("device_name", Build.MODEL ?: "Android TV")
            .put("platform", "android_tv")
            .put("app_version", com.jojo.tv.BuildConfig.VERSION_NAME)
        val data = api.post("${NetworkApi.PPV_API}/api/tv/pair/start", body)
        val pairId = data.optString("pair_id")
        val secret = data.optString("device_secret")
        val code = data.optString("user_code")
        val url = data.optString("connect_url")
        require(pairId.isNotBlank() && secret.length >= 24 && code.isNotBlank()) {
            "A resposta de pareamento não contém os dados esperados."
        }
        val parsed = java.net.URI(url)
        val expected = java.net.URI(NetworkApi.TV_CONNECT_BASE)
        require(
            parsed.scheme == "https" && parsed.host == expected.host &&
                (parsed.path == expected.path || parsed.path.startsWith(expected.path + "/")) && parsed.userInfo == null && parsed.port == -1
        ) { "A API retornou um endereço de pareamento não autorizado." }
        return PairingStart(pairId, secret, code, url, data.optLong("expires_in", 300).coerceIn(30, 600))
    }

    suspend fun poll(pairing: PairingStart): String? {
        val body = JSONObject()
            .put("pair_id", pairing.pairId)
            .put("device_secret", pairing.deviceSecret)
        val data = api.post("${NetworkApi.PPV_API}/api/tv/pair/poll", body)
        return if (data.optString("status") == "approved") {
            data.optString("device_token").takeIf { it.length >= 40 }
                ?: throw IllegalStateException("Pareamento aprovado sem sessão de dispositivo válida.")
        } else null
    }
}
