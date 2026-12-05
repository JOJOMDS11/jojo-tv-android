package com.jojo.tv.data

import org.json.JSONObject

class LibraryRepository(private val api: NetworkApi = NetworkApi()) {
    private val companyCache = mutableMapOf<String, List<LibraryEvent>>()
    private var bilibiliCache: BilibiliCatalogue? = null

    /** Fontes do Bilibili: id do evento -> página do vídeo, e eventos que só existem no updates.json. */
    private class BilibiliCatalogue(val byId: Map<String, String>, val extras: List<LibraryEvent>)

    /**
     * As fontes do Bilibili não estão nos <empresa>.json: vivem no updates.json (e em edições manuais).
     * Falha de rede aqui não derruba o acervo; só fica sem Bilibili até a próxima tentativa.
     */
    private suspend fun loadBilibili(): BilibiliCatalogue {
        bilibiliCache?.let { return it }
        val byId = mutableMapOf<String, String>()
        val extras = mutableListOf<LibraryEvent>()
        var complete = true
        try {
            val events = api.get("${NetworkApi.LIBRARY_BASE}/updates.json").optJSONArray("events")
            if (events != null) for (index in 0 until events.length()) {
                val row = events.optJSONObject(index) ?: continue
                val url = BilibiliLinks.fromSources(row.optJSONArray("sources"))
                val id = row.optString("id")
                if (url.isBlank() || id.isBlank()) continue
                byId[id] = url
                val title = row.optString("title").ifBlank { row.optString("show") }
                val company = row.optString("company")
                if (title.isBlank() || company.isBlank()) continue
                val show = row.optString("show")
                extras += LibraryEvent(
                    id = id,
                    company = company.uppercase(),
                    title = title,
                    date = row.optString("date"),
                    year = row.optInt("year"),
                    thumbnail = httpsOnly(row.optString("thumbnail")),
                    description = "",
                    durationSeconds = 0.0,
                    hasExternalSources = true,
                    show = show,
                    isPpv = show.trim().lowercase() in PPV_SHOWS,
                    brand = show.trim(),
                    bilibiliUrl = url,
                )
            }
        } catch (cancelled: kotlinx.coroutines.CancellationException) {
            throw cancelled
        } catch (_: Exception) { complete = false }
        try {
            // Edições manuais: só anexam o Bilibili a eventos que já existem no catálogo.
            val edits = api.get("${NetworkApi.LIBRARY_BASE}/config/event_edits.json").optJSONObject("events")
            if (edits != null) {
                val keys = edits.keys()
                while (keys.hasNext()) {
                    val id = keys.next()
                    val url = BilibiliLinks.fromSources(edits.optJSONObject(id)?.optJSONArray("added"))
                    if (url.isNotBlank()) byId.putIfAbsent(id, url)
                }
            }
        } catch (cancelled: kotlinx.coroutines.CancellationException) {
            throw cancelled
        } catch (_: Exception) { /* arquivo opcional */ }
        val result = BilibiliCatalogue(byId, extras)
        if (complete) bilibiliCache = result
        return result
    }

    /** Limpa os caches locais para que a atualização manual leia os JSONs publicados novamente. */
    fun invalidateCaches() {
        companyCache.clear()
        bilibiliCache = null
    }

    /** Prévia rápida da home. A ordem usa a data de aprovação no feed de novidades, não a data histórica do show. */
    suspend fun loadLibrary(): List<LibraryEvent> {
        val refreshKey = System.currentTimeMillis()
        val root = api.get("${NetworkApi.LIBRARY_BASE}/assets/fast-home.json?tv_refresh=$refreshKey")
        val companies = root.optJSONObject("companies") ?: return emptyList()
        val addedAtById = mutableMapOf<String, Long>()
        try {
            val updateRows = api.get("${NetworkApi.LIBRARY_BASE}/updates.json?tv_refresh=$refreshKey").optJSONArray("events")
            if (updateRows != null) for (index in 0 until updateRows.length()) {
                val row = updateRows.optJSONObject(index) ?: continue
                val id = row.optString("id")
                if (id.isBlank()) continue
                val timestamp = parsePpvTimestamp(firstNonBlank(row, "approvedAt", "addedAt", "updatedAt"))
                    ?: row.optLong("discoveredAt", 0L)
                if (timestamp > 0L) addedAtById[id] = timestamp
            }
        } catch (cancelled: kotlinx.coroutines.CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            // O preview continua disponível mesmo se o feed de aprovação estiver temporariamente fora.
        }

        val results = mutableListOf<LibraryEvent>()
        val keys = companies.keys()
        while (keys.hasNext()) {
            val company = keys.next()
            val rows = companies.optJSONArray(company) ?: continue
            for (index in 0 until rows.length()) {
                val row = rows.optJSONObject(index) ?: continue
                toEvent(company, row, index, requirePublicVideo = true)?.let { event ->
                    results += event.copy(addedAtMillis = addedAtById[event.id] ?: event.addedAtMillis)
                }
            }
        }
        return sortNewsEvents(results)
    }

    /** Agenda oficial separada da loja: não exige produto, preço ou configuração de venda. */
    suspend fun loadLiveSchedule(): List<ScheduledLiveEvent> {
        val root = api.get("${NetworkApi.LIBRARY_BASE}/config/schedule_exceptions.json?tv_refresh=${System.currentTimeMillis()}")
        val rows = root.optJSONArray("events") ?: return emptyList()
        return buildList {
            for (index in 0 until rows.length()) {
                val row = rows.optJSONObject(index) ?: continue
                if (row.optBoolean("provisional", false)) continue
                val id = row.optString("id").trim()
                val title = row.optString("title").ifBlank { row.optString("show") }.trim()
                if (id.isBlank() || title.isBlank()) continue
                val status = row.optString("status").trim()
                if (status.equals("cancelled", true) || status.equals("canceled", true)) continue
                add(
                    ScheduledLiveEvent(
                        id = id,
                        company = row.optString("company").uppercase(),
                        title = title,
                        show = row.optString("show"),
                        date = row.optString("date"),
                        startsAt = eventStartsAt(row),
                        endsAt = eventEndsAt(row),
                        timezone = row.optString("timezone"),
                        localStart = row.optString("local_start"),
                        brtStart = row.optString("brt_start"),
                        venue = row.optString("venue"),
                        officialUrl = httpsOnly(row.optString("official_url")),
                        status = status,
                        posterUrl = httpsOnly(
                            row.optString("poster").ifBlank { row.optString("thumbnail") }
                                .ifBlank { schedulePosterFallback(id, title) }
                        ),
                    )
                )
            }
        }.sortedWith(compareBy<ScheduledLiveEvent> { it.startsAt.ifBlank { it.date } }.thenBy { it.title })
    }

    private fun schedulePosterFallback(id: String, title: String): String = when {
        id.contains("final-battle-2026", ignoreCase = true) || title.contains("Final Battle 2026", true) ->
            "https://www.allelitewrestling.com/imgproxy/kAlrmXe-irlrKI01hLoQ1KR9DNkW2anlOhr42ndfUwM/rs%3Afit%3A3000%3A0%3A0/g%3Ace/q%3A90/aHR0cHM6Ly9zdG9yYWdlLmdvb2dsZWFwaXMuY29tL2FsbGVsaXRld3Jlc3RsaW5nLWNvbS1wcm9kLzIwMjYvMTAvMTkvODFiZGU5ODUtMzRhYi00NTJjLWIxOGMtNGFmNDNkYWJlNWNiLmpwZw.jpg"
        id.contains("worlds-end-2026", ignoreCase = true) || title.contains("Worlds End 2026", true) ->
            "https://s.yimg.com/lo/mysterio/api/e3f5a4126d4f4cc9cb066616d0f6999684f6444f8d85c76cfd4da4177711bb1f/lightyear_networkapi/resizefill_w1024_h576%3Bquality_80%3Bformat_webp/https%3A/media.zenfs.com/en/wrestle_zone_910/ce0067dfbf8b93443ce98f2b9c79d376.jpg"
        else -> ""
    }

    /** Catálogo completo de uma empresa (ex.: "WWE"), lido em streaming e guardado em memória. */
    suspend fun loadCompany(code: String): List<LibraryEvent> {
        val key = code.lowercase()
        companyCache[key]?.let { return it }
        val events = api.streamJson("${NetworkApi.LIBRARY_BASE}/$key.json?tv_refresh=${System.currentTimeMillis()}") { reader ->
            val results = mutableListOf<LibraryEvent>()
            reader.beginObject()
            while (reader.hasNext()) {
                if (reader.nextName() == "catalogue") {
                    reader.beginObject()
                    while (reader.hasNext()) {
                        if (reader.nextName() == "episodes") {
                            reader.beginArray()
                            var index = 0
                            while (reader.hasNext()) {
                                val row = readAny(reader) as? JSONObject
                                if (row != null) toEvent(key, row, index, requirePublicVideo = true)?.let { results += it }
                                index++
                            }
                            reader.endArray()
                        } else reader.skipValue()
                    }
                    reader.endObject()
                } else reader.skipValue()
            }
            reader.endObject()
            results
        }
        val bilibili = loadBilibili()
        val knownIds = events.map { it.id }.toSet()
        val merged = events.map { event ->
            bilibili.byId[event.id]?.let { event.copy(bilibiliUrl = it, hasExternalSources = true) } ?: event
        } + bilibili.extras.filter { it.company.equals(key, ignoreCase = true) && it.id !in knownIds && it.publicPlaybackUrl.isNotBlank() }
        val sorted = sortEvents(merged)
        companyCache[key] = sorted
        return sorted
    }

    private fun sortEvents(list: List<LibraryEvent>): List<LibraryEvent> =
        list.sortedWith(compareByDescending<LibraryEvent> { it.date }.thenBy { it.title })

    private fun sortNewsEvents(list: List<LibraryEvent>): List<LibraryEvent> =
        list.sortedWith(
            compareByDescending<LibraryEvent> {
                it.addedAtMillis.takeIf { timestamp -> timestamp > 0L }
                    ?: parsePpvTimestamp("${it.date.take(10)}T00:00:00")
                    ?: 0L
            }.thenByDescending { it.date }.thenBy { it.title }
        )

    /** Converte uma linha do catálogo; a tela inicial pode exigir um vídeo direto, a tela da empresa não. */
    private fun toEvent(company: String, row: JSONObject, index: Int, requirePublicVideo: Boolean): LibraryEvent? {
        val title = row.optString("title").ifBlank { row.optString("show") }
        if (title.isBlank()) return null
        val publicSource = findPublicArchiveSource(row.optJSONArray("sources"))
        if (requirePublicVideo && publicSource.first.isBlank()) return null
        val show = row.optString("show")
        val brand = row.optString("brand").ifBlank { show }
        return LibraryEvent(
            id = row.optString("id").ifBlank { "$company-$index" },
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
            show = show,
            isPpv = show.trim().lowercase() in PPV_SHOWS,
            brand = brand.trim(),
            fightCard = parseFightCard(row),
            addedAtMillis = parsePpvTimestamp(firstNonBlank(row, "approvedAt", "addedAt", "updatedAt"))
                ?: row.optLong("discoveredAt", 0L),
        )
    }

    private fun readAny(reader: android.util.JsonReader): Any? = when (reader.peek()) {
        android.util.JsonToken.BEGIN_OBJECT -> {
            val obj = JSONObject()
            reader.beginObject()
            while (reader.hasNext()) {
                val name = reader.nextName()
                obj.put(name, readAny(reader) ?: JSONObject.NULL)
            }
            reader.endObject()
            obj
        }
        android.util.JsonToken.BEGIN_ARRAY -> {
            val array = org.json.JSONArray()
            reader.beginArray()
            while (reader.hasNext()) array.put(readAny(reader) ?: JSONObject.NULL)
            reader.endArray()
            array
        }
        android.util.JsonToken.STRING -> reader.nextString()
        android.util.JsonToken.NUMBER -> reader.nextString().toDoubleOrNull() ?: 0.0
        android.util.JsonToken.BOOLEAN -> reader.nextBoolean()
        else -> {
            reader.skipValue()
            null
        }
    }

    private fun eventTime(row: JSONObject): String {
        val explicit = firstNonBlank(row, "event_time", "start_time")
        if (explicit.isNotBlank()) return explicit
        val startsAt = firstNonBlank(row, "event_starts_at", "starts_at", "start_at", "event_start_at", "scheduled_start_at")
        return Regex("T(\\d{2}:\\d{2}(?::\\d{2})?)").find(startsAt)?.groupValues?.getOrNull(1).orEmpty()
    }

    private fun firstNonBlank(row: JSONObject, vararg keys: String): String =
        keys.asSequence().map { row.optString(it).trim() }.firstOrNull { it.isNotBlank() && it != "null" }.orEmpty()

    private fun serverSaysLive(row: JSONObject): Boolean {
        if (row.optBoolean("is_live") || row.optBoolean("live_now") || row.optBoolean("isLive")) return true
        val status = firstNonBlank(row, "event_status", "watch_status", "status", "stream_status").lowercase()
        return status in setOf("live", "on_air", "on-air", "ongoing", "in_progress", "in-progress", "ao_vivo", "ao vivo")
    }

    private fun eventStartsAt(row: JSONObject): String = firstNonBlank(
        row, "event_starts_at", "starts_at", "start_at", "event_start_at", "scheduled_start_at"
    ).ifBlank {
        val date = firstNonBlank(row, "event_date", "date")
        val time = eventTime(row)
        if (date.contains('T')) date
        else if (date.matches(Regex("\\d{4}-\\d{2}-\\d{2}")) && time.matches(Regex("\\d{2}:\\d{2}(:\\d{2})?"))) {
            "${date}T${if (time.length == 5) "$time:00" else time}"
        } else ""
    }

    private fun eventEndsAt(row: JSONObject): String = firstNonBlank(
        row, "event_ends_at", "ends_at", "end_at", "event_end_at", "scheduled_end_at"
    )

    private fun cleanString(row: JSONObject, key: String): String =
        row.optString(key).trim().takeIf { it != "null" }.orEmpty()

    /** Aceita "A vs B", ["A", "B"] e [["A", "B"], ["C"]] (equipes). */
    private fun participantsText(value: Any?, nested: Boolean = false): String = when (value) {
        is String -> value.trim()
        is JSONObject -> cleanString(value, "name").ifBlank { cleanString(value, "wrestler") }
        is org.json.JSONArray -> buildList {
            for (i in 0 until value.length()) participantsText(value.opt(i), nested = true).takeIf(String::isNotBlank)?.let(::add)
        }.joinToString(if (nested) " & " else " vs ")
        else -> ""
    }

    private fun parseFightCard(row: JSONObject): List<FightCardMatch> {
        val cards = listOf("fight_card", "card", "matches", "fights", "match_card")
            .firstNotNullOfOrNull { key -> row.optJSONArray(key)?.takeIf { it.length() > 0 } }
            ?: return emptyList()
        return buildList {
            for (index in 0 until cards.length()) {
                val raw = cards.opt(index)
                if (raw is String) {
                    if (raw.isNotBlank()) add(FightCardMatch(title = raw.trim()))
                    continue
                }
                val item = raw as? JSONObject ?: continue
                val participants = participantsText(item.opt("participants"))
                    .ifBlank { cleanString(item, "match") }
                    .ifBlank {
                        listOf(
                            cleanString(item, "wrestler_1").ifBlank { cleanString(item, "participant_1") }.ifBlank { cleanString(item, "challenger") },
                            cleanString(item, "wrestler_2").ifBlank { cleanString(item, "participant_2") }.ifBlank { cleanString(item, "opponent") },
                        ).filter(String::isNotBlank).joinToString(" vs ")
                    }
                val title = cleanString(item, "title").ifBlank { participants }
                if (title.isBlank()) continue
                add(FightCardMatch(
                    title = title,
                    participants = participants,
                    stipulation = cleanString(item, "stipulation").ifBlank { cleanString(item, "type") },
                ))
            }
        }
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
                        eventTime = eventTime(row),
                        fightCard = parseFightCard(row),
                        eventStartsAt = eventStartsAt(row),
                        eventEndsAt = eventEndsAt(row),
                        liveNow = serverSaysLive(row),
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
                        eventTime = eventTime(row),
                        fightCard = parseFightCard(row),
                        eventStartsAt = eventStartsAt(row),
                        eventEndsAt = eventEndsAt(row),
                        liveNow = serverSaysLive(row),
                    )
                )
            }
        }
    }

    suspend fun requestPlayback(
        eventId: String,
        deviceToken: String,
        resumeSessionToken: String = "",
    ): PlaybackGrant {
        // The server resumes this same device/event session when its last heartbeat
        // is within the four-minute grace window. No new session slot is consumed.
        val resumeHeaders = if (resumeSessionToken.matches(Regex("^[A-Za-z0-9_-]{43}$"))) {
            mapOf("X-JOJO-WATCH-SESSION" to resumeSessionToken)
        } else emptyMap()
        val data = api.get(
            "${NetworkApi.PPV_API}/api/tv/watch/${eventId.encodePathSegment()}",
            deviceToken,
            resumeHeaders,
        )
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
            eventId = eventId,
        ).also {
            require(it.sessionToken.matches(Regex("^[A-Za-z0-9_-]{43}$"))) { "A API não retornou uma sessão JOJO WATCH válida." }
        }
    }

    suspend fun heartbeatPlayback(sessionToken: String, deviceToken: String) {
        require(sessionToken.matches(Regex("^[A-Za-z0-9_-]{43}$"))) { "Sessão de reprodução inválida." }
        val body = JSONObject().put("session_token", sessionToken)
        api.post("${NetworkApi.PPV_API}/api/tv/watch/heartbeat", body, deviceToken)
    }

    suspend fun closePlayback(sessionToken: String, deviceToken: String) {
        if (sessionToken.length < 40) return
        val body = JSONObject().put("session_token", sessionToken)
        api.post("${NetworkApi.PPV_API}/api/tv/watch/close", body, deviceToken)
    }

    suspend fun revokeDevice(deviceToken: String) {
        api.post("${NetworkApi.PPV_API}/api/tv/device/revoke", JSONObject(), deviceToken)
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

    private companion object {
        val PPV_SHOWS = setOf("ppv", "ple", "weekly ppv", "premium live event")
    }

    private fun String.encodePathSegment(): String = java.net.URLEncoder.encode(this, Charsets.UTF_8.name()).replace("+", "%20")
}
