package com.jojo.tv.data

/**
 * Converts public Dailymotion links to the same embed shape used by JOJO Library.
 *
 * A configured Player ID takes precedence for public video links. An already
 * supplied Geo embed is preserved exactly (its Player ID may be event-specific).
 * Internal JOJO record IDs are intentionally never accepted as video IDs.
 */
internal object DailymotionUrlNormalizer {
    private val videoIdPattern = Regex("^[A-Za-z0-9]{5,64}$")
    private val playerIdPattern = Regex("^[A-Za-z0-9]{1,40}$")

    fun embedUrl(rawUrl: String, sourceVideoId: String = "", playerId: String = ""): String {
        val uri = runCatching { java.net.URI(rawUrl.trim()) }.getOrNull() ?: return ""
        if (uri.scheme != "https" || uri.userInfo != null || uri.port != -1 ||
            uri.host.isNullOrBlank() || uri.host.endsWith(".") || uri.fragment != null) return ""

        val host = uri.host.lowercase()
        val path = uri.path.orEmpty()
        var idFromUrl = ""

        when (host) {
            "geo.dailymotion.com" -> {
                val player = Regex("^/player/([A-Za-z0-9]{1,40})\\.html$").matchEntire(path)
                    ?.groupValues?.getOrNull(1) ?: return ""
                val query = uri.rawQuery.orEmpty()
                val video = Regex("^video=([A-Za-z0-9]{5,64})$").matchEntire(query)
                    ?.groupValues?.getOrNull(1) ?: return ""
                // Keep the official Player ID already attached to this exact video.
                return "https://geo.dailymotion.com/player/$player.html?video=$video"
            }
            "dailymotion.com", "www.dailymotion.com" -> {
                idFromUrl = Regex("^/(?:embed/)?video/([A-Za-z0-9]{5,64})/?$")
                    .matchEntire(path)?.groupValues?.getOrNull(1).orEmpty()
                if (uri.rawQuery != null) return ""
            }
            "dai.ly" -> {
                idFromUrl = Regex("^/([A-Za-z0-9]{5,64})/?$")
                    .matchEntire(path)?.groupValues?.getOrNull(1).orEmpty()
                if (uri.rawQuery != null) return ""
            }
            else -> return ""
        }

        val video = idFromUrl.ifBlank {
            sourceVideoId.trim().takeIf { videoIdPattern.matches(it) }.orEmpty()
        }
        if (!videoIdPattern.matches(video)) return ""

        val sharedPlayer = playerId.trim()
        return if (playerIdPattern.matches(sharedPlayer)) {
            "https://geo.dailymotion.com/player/$sharedPlayer.html?video=$video"
        } else {
            "https://www.dailymotion.com/embed/video/$video"
        }
    }
}
