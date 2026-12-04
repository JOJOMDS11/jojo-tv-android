package com.jojo.tv.data

import org.json.JSONObject

class LibraryRepository(private val api: NetworkApi = NetworkApi()) {
    suspend fun loadLibrary(): List<LibraryEvent> {
        val root = api.get("${NetworkApi.LIBRARY_BASE}/assets/fast-home.json")
        val companies = root.optJSONObject("companies") ?: return emptyList()
        val results = mutableListOf<LibraryEvent>()
        val keys = companies.keys()
        while (keys.hasNext()) {
            val company = keys.next()
            val rows = companies.optJSONArray(company) ?: continue
            for (index in 0 until rows.length()) {
                val row = rows.optJSONObject(index) ?: continue
                val id = row.optString("id").ifBlank { "$company-$index" }
                val title = row.optString("title").ifBlank { row.optString("show") }
                if (title.isBlank()) continue
                val publicSource = findPublicArchiveSource(row.optJSONArray("sources"))
                results += LibraryEvent(
                    id = id,
                    company = company.uppercase(),
                    title = title,
                    date = row.optString("date"),
                    year = row.optInt("year"),
                    thumbnail = httpsOnly(row.optString("thumbnail").ifBlank { row.optString("poster") }),
                    description = row.optString("description"),
                    durationSeconds = row.optDouble("duration", 0.0),
                    publicPlaybackUrl = publicSource.first,
                    publicPlaybackType = publicSource.second,
                    hasExternalSources = (row.optJSONArray("sources")?.length() ?: 0) > 0,
                )
            }
        }
        return results.sortedWith(compareByDescending<LibraryEvent> { it.date }.thenBy { it.title })
    }

    suspend fun loadPpvCatalog(): List<PpvProduct> {
        val root = api.get("${NetworkApi.PPV_API}/api/ppv/catalog")
        val rows = root.optJSONArray("products") ?: return emptyList()
        return buildList {
            for (i in 0 until rows.length()) {
                val row = rows.optJSONObject(i) ?: continue
                add(
                    PpvProduct(
                        id = row.optString("id"),
                        eventId = row.optString("event_id"),
                        title = row.optString("event_title").ifBlank { row.optString("name", "PPV") },
                        company = row.optString("company").uppercase(),
                        description = row.optString("description"),
                        posterUrl = httpsOnly(row.optString("poster_url")),
                        eventDate = row.optString("event_date").ifBlank { row.optString("event_starts_at") },
                        priceCents = row.optLong("price_cents"),
                        watchEnabled = row.optBoolean("watch_enabled"),
                    )
                )
            }
        }
    }

    suspend fun loadMyAccess(deviceToken: String): List<PpvProduct> {
        val root = api.get("${NetworkApi.PPV_API}/api/tv/me/access", deviceToken)
        val rows = root.optJSONArray("access") ?: root.optJSONArray("products") ?: return emptyList()
        return buildList {
            for (i in 0 until rows.length()) {
                val row = rows.optJSONObject(i) ?: continue
                add(
                    PpvProduct(
                        id = row.optString("id", "owned-$i"),
                        eventId = row.optString("event_id"),
                        title = row.optString("event_title").ifBlank { row.optString("product_name", "PPV adquirido") },
                        company = row.optString("company").uppercase(),
                        description = row.optString("product_description").ifBlank { row.optString("note") },
                        posterUrl = httpsOnly(row.optString("poster_url")),
                        eventDate = row.optString("event_date").ifBlank { row.optString("event_starts_at") },
                        priceCents = row.optLong("price_cents"),
                        watchEnabled = row.optBoolean("watch_enabled"),
                    )
                )
            }
        }
    }

    suspend fun requestPlayback(eventId: String, deviceToken: String): PlaybackGrant {
        // This device endpoint is intentionally a new backend contract. It must validate
        // the linked member's entitlement before returning a short-lived playback grant.
        val data = api.get("${NetworkApi.PPV_API}/api/tv/watch/${eventId.encodePathSegment()}", deviceToken)
        val player = data.optJSONObject("player") ?: throw IllegalStateException("O JOJO WATCH não liberou um player para este evento.")
        val type = player.optString("type").lowercase()
        require(type in setOf("mp4", "file", "hls", "dash", "iframe")) { "Formato de player não suportado." }
        val url = httpsOnly(player.optString("url"))
        require(url.isNotBlank()) { "A fonte não passou pela validação HTTPS." }
        val hosts = player.optJSONArray("allowed_hosts")
        val allowed = buildSet {
            if (hosts != null) for (i in 0 until hosts.length()) hosts.optString(i).lowercase().takeIf(String::isNotBlank)?.let(::add)
        }
        return PlaybackGrant(
            title = data.optJSONObject("event")?.optString("title").orEmpty().ifBlank { "JOJO WATCH" },
            type = type,
            url = url,
            allowedHosts = allowed,
            sessionToken = data.optString("session_token"),
        ).also {
            require(it.sessionToken.length >= 40) { "A API não retornou uma sessão JOJO WATCH válida." }
        }
    }

    suspend fun closePlayback(sessionToken: String, deviceToken: String) {
        if (sessionToken.length < 40) return
        val body = JSONObject().put("session_token", sessionToken)
        api.post("${NetworkApi.PPV_API}/api/tv/watch/close", body, deviceToken)
    }

    suspend fun startCheckout(productId: String, deviceToken: String): String {
        val body = JSONObject().put("product_id", productId)
        val data = api.post("${NetworkApi.PPV_API}/api/tv/purchase/start", body, deviceToken)
        val url = httpsOnly(data.optString("checkout_url"))
        val uri = runCatching { java.net.URI(url) }.getOrNull()
        require(uri != null && uri.host?.equals("jojovendas.vercel.app", ignoreCase = true) == true && uri.userInfo == null) {
            "A JOJOVendas não retornou um endereço de checkout autorizado."
        }
        return url
    }


    /** Only expose direct public Internet Archive media URLs from the public index.
     * Private providers/embeds (VK, OK.ru, etc.) are deliberately not auto-played here.
     */
    private fun findPublicArchiveSource(sources: org.json.JSONArray?): Pair<String, String> {
        if (sources == null) return "" to ""
        for (index in 0 until sources.length()) {
            val source = sources.optJSONObject(index) ?: continue
            if (!source.optString("type").equals("archive", ignoreCase = true)) continue
            val candidates = buildList {
                source.optString("url").takeIf(String::isNotBlank)?.let(::add)
                val alternatives = source.optJSONArray("urls")
                if (alternatives != null) for (i in 0 until alternatives.length()) {
                    alternatives.optString(i).takeIf(String::isNotBlank)?.let(::add)
                }
            }
            for (raw in candidates) {
                val safeUrl = httpsOnly(raw)
                if (safeUrl.isBlank()) continue
                val uri = runCatching { java.net.URI(safeUrl) }.getOrNull() ?: continue
                val host = uri.host?.lowercase().orEmpty()
                if (host != "archive.org" && !host.endsWith(".archive.org")) continue
                val path = uri.path?.lowercase().orEmpty()
                val type = when {
                    path.endsWith(".mp4") || path.endsWith(".m4v") -> "mp4"
                    path.endsWith(".mkv") -> "file"
                    path.endsWith(".m3u8") -> "hls"
                    path.endsWith(".mpd") -> "dash"
                    else -> continue
                }
                return safeUrl to type
            }
        }
        return "" to ""
    }

    private fun httpsOnly(value: String): String = try {
        val uri = java.net.URI(value.trim())
        if (uri.scheme == "https" && uri.host != null && uri.userInfo == null) uri.toString() else ""
    } catch (_: Exception) { "" }

    private fun String.encodePathSegment(): String = java.net.URLEncoder.encode(this, Charsets.UTF_8.name()).replace("+", "%20")
}
