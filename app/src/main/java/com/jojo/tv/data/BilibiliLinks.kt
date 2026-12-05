package com.jojo.tv.data

import org.json.JSONArray

/** Valida e monta endereços do Bilibili internacional (bilibili.tv). Só aceita páginas de vídeo https. */
object BilibiliLinks {
    private val VIDEO_PAGE = Regex("^https://(www\\.)?bilibili\\.tv/[a-z]{2}(-[a-z]{2})?/video/[0-9]{8,20}/?$")
    private val VIDEO_ID = Regex("^[0-9]{8,20}$")

    /** Navegação principal da WebView só pode ficar dentro do bilibili.tv. */
    fun isAllowedHost(host: String?): Boolean {
        val value = host?.lowercase() ?: return false
        return value == "bilibili.tv" || value.endsWith(".bilibili.tv")
    }

    /** Primeira fonte `type: "bilibili"` válida (videoId numérico ou url de página de vídeo), ou vazio. */
    fun fromSources(sources: JSONArray?): String {
        if (sources == null) return ""
        for (index in 0 until sources.length()) {
            val source = sources.optJSONObject(index) ?: continue
            if (!source.optString("type").equals("bilibili", ignoreCase = true)) continue
            val id = source.optString("videoId").trim()
            if (VIDEO_ID.matches(id)) return "https://www.bilibili.tv/en/video/" + id
            val url = source.optString("url").trim()
            if (VIDEO_PAGE.matches(url)) return url
        }
        return ""
    }
}
