package com.jojo.tv.data

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap

class LibraryRepository(private val api: NetworkApi = NetworkApi()) {
    @Volatile
    var individualMatchesEndpointMissing: Boolean = false
        private set

    @Volatile
    var legendaryFeedError: String = ""
        private set

    @Volatile
    var individualMatchesFeedError: String = ""
        private set

    /**
     * Acervo público contém somente mídia reproduzível. Uma fonte individual de luta
     * também conta, mesmo quando o show completo não tem vídeo.
     */
    private fun LibraryEvent.hasPlayableCatalogVideo(): Boolean =
        sources.any { it.url.isNotBlank() } ||
            publicPlaybackUrl.isNotBlank() ||
            bilibiliUrl.isNotBlank() ||
            fightCard.any { match -> match.sources.any { it.url.isNotBlank() } }

    // Snapshots públicos ficam em memória por pouco tempo; o refresh manual invalida tudo.
    // O LRU dos catálogos mantém 4 companhias para evitar downloads ao alternar filtros.
    private val companyCache = TimedLruCache<String, List<LibraryEvent>>(maxEntries = 4, ttlMillis = 8 * 60_000L)
    private val sourceCache = TimedLruCache<String, SourceCatalogue>(maxEntries = 1, ttlMillis = 3 * 60_000L)
    private val libraryCache = TimedLruCache<String, List<LibraryEvent>>(maxEntries = 1, ttlMillis = 90_000L)
    private val scheduleCache = TimedLruCache<String, List<ScheduledLiveEvent>>(maxEntries = 1, ttlMillis = 60_000L)
    private val ppvCatalogCache = TimedLruCache<String, List<PpvProduct>>(maxEntries = 1, ttlMillis = 60_000L)

    private val sourceMutex = Mutex()
    private val libraryMutex = Mutex()
    private val scheduleMutex = Mutex()
    private val ppvCatalogMutex = Mutex()
    private val companyMutexes = ConcurrentHashMap<String, Mutex>()

    /** Fontes do updates.json, sem presumir que todos os vídeos estejam no Bilibili. */
    private class SourceCatalogue(
        val byId: Map<String, List<LibraryVideoSource>>,
        val byIdentity: Map<String, List<LibraryVideoSource>>,
        val approvedById: Map<String, List<LibraryVideoSource>>,
        val approvedByIdentity: Map<String, List<LibraryVideoSource>>,
        val manualAddedById: Map<String, List<LibraryVideoSource>>,
        val manualAddedByIdentity: Map<String, List<LibraryVideoSource>>,
        val artworkById: Map<String, String>,
        val artworkByIdentity: Map<String, String>,
        val removedById: Map<String, Set<String>>,
        val removedByIdentity: Map<String, Set<String>>,
        val extras: List<LibraryEvent>,
        val addedAtById: Map<String, Long>,
    )

    private suspend fun loadSourceCatalogue(): SourceCatalogue = sourceMutex.withLock {
        sourceCache.get("feed")?.let { return@withLock it }
        val byId = mutableMapOf<String, List<LibraryVideoSource>>()
        val byIdentity = mutableMapOf<String, List<LibraryVideoSource>>()
        val approvedById = mutableMapOf<String, List<LibraryVideoSource>>()
        val approvedByIdentity = mutableMapOf<String, List<LibraryVideoSource>>()
        val manualAddedById = mutableMapOf<String, List<LibraryVideoSource>>()
        val manualAddedByIdentity = mutableMapOf<String, List<LibraryVideoSource>>()
        val artworkById = mutableMapOf<String, String>()
        val artworkByIdentity = mutableMapOf<String, String>()
        val removedById = mutableMapOf<String, Set<String>>()
        val removedByIdentity = mutableMapOf<String, Set<String>>()
        val identityById = mutableMapOf<String, String>()
        val extras = mutableListOf<LibraryEvent>()
        val addedAtById = mutableMapOf<String, Long>()
        var complete = true
        try {
            val events = api.get(
                "${NetworkApi.LIBRARY_BASE}/updates.json",
                timeoutSeconds = 45L,
            ).optJSONArray("events")
            if (events != null) for (index in 0 until events.length()) {
                val row = events.optJSONObject(index) ?: continue
                val id = row.optString("id").trim()
                val company = row.optString("company").trim()
                val date = row.optString("date").take(10)
                val title = row.optString("title").ifBlank { row.optString("show") }.trim()
                if (id.isBlank() || company.isBlank() || title.isBlank() || !date.matches(Regex("\\d{4}-\\d{2}-\\d{2}"))) continue
                if (row.optBoolean("provisional", false)) continue
                val addedAt = parsePpvTimestamp(firstNonBlank(row, "approvedAt", "addedAt", "updatedAt"))
                    ?: row.optLong("discoveredAt", 0L)
                if (addedAt > 0L) addedAtById[id] = addedAt
                val sources = parseVideoSources(row.optJSONArray("sources"))
                if (sources.isNotEmpty()) {
                    byId[id] = (byId[id].orEmpty() + sources).distinctBy { it.url }
                    sourceIdentity(company, date, title)?.let { key ->
                        byIdentity[key] = (byIdentity[key].orEmpty() + sources).distinctBy { it.url }
                    }
                }
                toEvent(company, row, index, requirePublicVideo = false)?.let(extras::add)
            }
        } catch (cancelled: kotlinx.coroutines.CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            complete = false
        }
        try {
            // Edições manuais: remoções ocultam fontes herdadas/aprovadas; "added" volta a incluí-las.
            val editRoot = api.get("${NetworkApi.LIBRARY_BASE}/config/event_edits.json")
            val edits = editRoot.optJSONObject("events")
            val manualEvents = editRoot.optJSONObject("manualEvents")
            if (manualEvents != null) {
                val manualKeys = manualEvents.keys()
                while (manualKeys.hasNext()) {
                    val id = manualKeys.next()
                    val row = manualEvents.optJSONObject(id) ?: continue
                    val company = row.optString("company").trim()
                    val date = row.optString("date").take(10)
                    val title = row.optString("title").ifBlank { row.optString("show") }.trim()
                    val identity = sourceIdentity(company, date, title)
                    if (identity != null) identityById[row.optString("id").ifBlank { id }] = identity
                }
            }
            if (edits != null) {
                val keys = edits.keys()
                while (keys.hasNext()) {
                    val id = keys.next()
                    val edit = edits.optJSONObject(id) ?: continue
                    val manualArtwork = httpsOnly(
                        firstNonBlank(
                            edit, "thumbnailUrl", "thumbnail_url", "thumbnail",
                            "posterUrl", "poster_url", "event_poster_url",
                            "imageUrl", "image_url", "coverUrl", "cover_url",
                        )
                    )
                    if (manualArtwork.isNotBlank()) {
                        artworkById[id] = manualArtwork
                        sourceIdentityFromEditId(id)?.let { artworkByIdentity[it] = manualArtwork }
                    }
                    val added = parseVideoSources(edit.optJSONArray("added"))
                    val removed = edit.optJSONArray("removed")
                    val removedKeys = buildSet {
                        if (removed != null) for (i in 0 until removed.length()) {
                            val key = removed.optString(i).trim()
                            if (key.matches(Regex("[a-z]+\\|[^\\x00-\\x1f]{1,650}"))) add(key)
                        }
                    }
                    if (removedKeys.isNotEmpty()) {
                        removedById[id] = removedKeys
                        sourceIdentityFromEditId(id)?.let { key -> removedByIdentity[key] = removedKeys }
                    }
                    if (added.isNotEmpty()) {
                        manualAddedById[id] = (manualAddedById[id].orEmpty() + added).distinctBy { it.url }
                        sourceIdentityFromEditId(id)?.let { key ->
                            manualAddedByIdentity[key] = (manualAddedByIdentity[key].orEmpty() + added).distinctBy { it.url }
                        }
                    }
                }
            }
        } catch (cancelled: kotlinx.coroutines.CancellationException) {
            throw cancelled
        } catch (_: Exception) { /* arquivo opcional */ }

        // A lista pública da Oracle contém somente IDs aprovados; nenhuma sessão ou credencial.
        // O host HTTPS vem do monitor_api.json publicado junto ao feed, não é configurado no app.
        try {
            val config = api.get(
                "${NetworkApi.LIBRARY_BASE}/config/monitor_api.json",
                timeoutSeconds = 8L,
            )
            val apiBase = httpsOnly(config.optString("apiBase")).trimEnd('/')
            val apiUri = runCatching { java.net.URI(apiBase) }.getOrNull()
            val apiHost = apiUri?.host?.lowercase().orEmpty()
            if (apiUri?.scheme == "https" && apiUri.rawUserInfo == null &&
                apiUri.rawQuery == null && apiUri.rawFragment == null &&
                apiUri.rawPath.orEmpty().isEmpty() && apiHost.endsWith(".ts.net")) {
                val rows = api.get("$apiBase/api/jojo-monitor/approved", timeoutSeconds = 7L).optJSONArray("approved")
                if (rows != null) for (index in 0 until rows.length()) {
                    val row = rows.optJSONObject(index) ?: continue
                    val eventId = row.optString("eventId").trim()
                    val platform = row.optString("platform").trim().lowercase()
                    if (eventId.isBlank()) continue
                    val normalized = JSONObject()
                        .put("type", platform)
                        .put("videoId", row.optString("videoId"))
                        .put("url", row.optString("url"))
                        .put("label", "AutoMatch · aprovado na Oracle")
                    val thumb = httpsOnly(row.optString("thumbnailUrl"))
                    if (thumb.isNotBlank()) normalized.put("thumbnailUrl", thumb)
                    val source = parseVideoSources(org.json.JSONArray().put(normalized)).firstOrNull() ?: continue
                    approvedById[eventId] = (approvedById[eventId].orEmpty() + source).distinctBy { it.url }
                    (identityById[eventId] ?: sourceIdentityFromEditId(eventId))?.let { key ->
                        approvedByIdentity[key] = (approvedByIdentity[key].orEmpty() + source).distinctBy { it.url }
                    }
                }
            }
        } catch (cancelled: kotlinx.coroutines.CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            // Indisponibilidade da Oracle não bloqueia o catálogo público.
        }

        val result = SourceCatalogue(
            byId, byIdentity, approvedById, approvedByIdentity,
            manualAddedById, manualAddedByIdentity, artworkById, artworkByIdentity,
            removedById, removedByIdentity, extras, addedAtById,
        )
        if (complete) sourceCache.put("feed", result)
        result
    }

    /**
     * Os IDs de evento da Biblioteca, do feed Oracle e de event_edits.json nem sempre
     * usam a mesma convenção. Mantém o ID exato como primeira opção e também cria uma
     * identidade estável por companhia/data/título para anexar fontes manuais aprovadas.
     */
    private fun sourceIdentity(company: String, date: String, title: String): String? {
        val day = date.trim().take(10)
        if (!day.matches(Regex("\\d{4}-\\d{2}-\\d{2}")) || company.isBlank() || title.isBlank()) return null
        val companyKey = company.lowercase().trim()
        val companyTitle = companyKey.replace(Regex("[^a-z0-9]+"), "")
        var titleKey = title.lowercase()
            .replace(Regex("\\b(?:19|20)\\d{2}\\b"), " ")
            .replace(Regex("[^a-z0-9]+"), " ")
            .split(Regex("\\s+"))
            .filter { it.isNotBlank() && it !in setOf("official", "reference", "auto", "ppv") }
            .joinToString("")
        if (companyTitle.isNotBlank() && titleKey.startsWith(companyTitle) && titleKey.length > companyTitle.length) {
            titleKey = titleKey.removePrefix(companyTitle)
        }
        if (titleKey.isBlank()) return null
        return "$companyKey|$day|$titleKey"
    }

    private fun sourceIdentityFromEditId(id: String): String? {
        val parts = id.split(':').filter(String::isNotBlank)
        val companies = setOf("wwe", "wcw", "ecw", "tna", "roh", "njpw", "nxt", "aew", "lucha", "stardom")
        val companyIndex = parts.indexOfFirst { it.lowercase() in companies }
        if (companyIndex < 0 || parts.size <= companyIndex + 2) return null
        val company = parts[companyIndex].lowercase()
        val date = parts[companyIndex + 1]
        val titleSlug = parts.drop(companyIndex + 2).joinToString(" ")
        return sourceIdentity(company, date, titleSlug)
    }

    private fun sourcesForEvent(event: LibraryEvent, catalogue: SourceCatalogue): List<LibraryVideoSource> {
        val identity = sourceIdentity(event.company, event.date, event.title)
        val identitySources = identity?.let { catalogue.byIdentity[it].orEmpty() }.orEmpty()
        val identityApproved = identity?.let { catalogue.approvedByIdentity[it].orEmpty() }.orEmpty()
        val identityAdded = identity?.let { catalogue.manualAddedByIdentity[it].orEmpty() }.orEmpty()
        val removed = catalogue.removedById[event.id].orEmpty() +
            identity?.let { catalogue.removedByIdentity[it].orEmpty() }.orEmpty()
        fun key(source: LibraryVideoSource): String {
            val host = runCatching { java.net.URI(source.url).host?.lowercase().orEmpty() }.getOrDefault("")
            val videoId = when (source.provider) {
                "okru" -> Regex("/video(?:embed)?/([0-9]{8,20})").find(runCatching { java.net.URI(source.url).path.orEmpty() }.getOrDefault(""))?.groupValues?.getOrNull(1).orEmpty()
                "bilibili" -> Regex("/video/([0-9]{8,20})").find(runCatching { java.net.URI(source.url).path.orEmpty() }.getOrDefault(""))?.groupValues?.getOrNull(1).orEmpty()
                "archive" -> source.url
                else -> source.id
            }
            return "${source.provider}|${videoId.ifBlank { host }}"
        }
        val inherited = (event.sources + catalogue.byId[event.id].orEmpty() + identitySources +
            catalogue.approvedById[event.id].orEmpty() + identityApproved)
            .filterNot { key(it) in removed }
        // Como no editor do site, fontes manualmente adicionadas vêm por último e prevalecem.
        return (inherited + catalogue.manualAddedById[event.id].orEmpty() + identityAdded)
            .distinctBy { it.url }
    }

    private fun enrichEventSources(event: LibraryEvent, catalogue: SourceCatalogue): LibraryEvent {
        val sources = sourcesForEvent(event, catalogue)
        val identity = sourceIdentity(event.company, event.date, event.title)
        val manualArtwork = catalogue.artworkById[event.id]
            ?: identity?.let { catalogue.artworkByIdentity[it] }
        val sourceArtwork = sources.firstOrNull { it.thumbnail.isNotBlank() }?.thumbnail.orEmpty()
        val artwork = manualArtwork?.takeIf(String::isNotBlank)
            ?: event.thumbnail.ifBlank { sourceArtwork }
        return event.copy(
            thumbnail = artwork,
            sources = sources,
            hasExternalSources = event.hasExternalSources || sources.isNotEmpty(),
            bilibiliUrl = event.bilibiliUrl.ifBlank { sources.firstOrNull { it.provider == "bilibili" }?.url.orEmpty() },
        )
    }

    private fun mergeFeedEvent(primary: LibraryEvent, extra: LibraryEvent): LibraryEvent {
        val sources = (primary.sources + extra.sources).distinctBy { it.url }
        return primary.copy(
            thumbnail = primary.thumbnail.ifBlank { extra.thumbnail },
            description = primary.description.ifBlank { extra.description },
            publicPlaybackUrl = primary.publicPlaybackUrl.ifBlank { extra.publicPlaybackUrl },
            publicPlaybackType = primary.publicPlaybackType.ifBlank { extra.publicPlaybackType },
            hasExternalSources = primary.hasExternalSources || extra.hasExternalSources || sources.isNotEmpty(),
            fightCard = primary.fightCard.ifEmpty { extra.fightCard },
            bilibiliUrl = primary.bilibiliUrl.ifBlank { extra.bilibiliUrl.ifBlank { sources.firstOrNull { it.provider == "bilibili" }?.url.orEmpty() } },
            sources = sources,
            venue = primary.venue.ifBlank { extra.venue },
            location = primary.location.ifBlank { extra.location },
            officialUrl = primary.officialUrl.ifBlank { extra.officialUrl },
            addedAtMillis = maxOf(primary.addedAtMillis, extra.addedAtMillis),
        )
    }

    /** Limpa os caches locais para que a atualização manual leia os JSONs publicados novamente. */
    fun invalidateCaches() {
        companyCache.clear()
        sourceCache.clear()
        libraryCache.clear()
        scheduleCache.clear()
        ppvCatalogCache.clear()
    }

    /**
     * Catálogo da home com fallback: fast-home é uma otimização, não a única fonte.
     * Se esse índice estiver lento/indisponível, updates.json continua alimentando
     * as novidades sem transformar um timeout do índice rápido em uma tela vazia.
     */
    suspend fun loadLibrary(): List<LibraryEvent> = libraryMutex.withLock {
        libraryCache.get("home")?.let { return@withLock it }
        val homeRoot = try {
            api.get(
                "${NetworkApi.LIBRARY_BASE}/assets/fast-home.json",
                timeoutSeconds = 45L,
            )
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            null
        }

        // updates.json é a fonte de fallback e também associa fontes aprovadas aos shows.
        val feed = loadSourceCatalogue()
        val addedAtById = feed.addedAtById
        val companies = homeRoot?.optJSONObject("companies")
        val results = mutableListOf<LibraryEvent>()
        if (companies != null) {
            val keys = companies.keys()
            while (keys.hasNext()) {
                val company = keys.next()
                val rows = companies.optJSONArray(company) ?: continue
                for (index in 0 until rows.length()) {
                    val row = rows.optJSONObject(index) ?: continue
                    toEvent(company, row, index, requirePublicVideo = false)?.let { event ->
                        results += event.copy(addedAtMillis = addedAtById[event.id] ?: event.addedAtMillis)
                    }
                }
            }
        }

        val recentCutoff = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.ROOT)
            .format(java.util.Date(System.currentTimeMillis() - 60L * 24L * 60L * 60L * 1000L))
        val today = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.ROOT)
            .format(java.util.Date())
        val enriched = results.map { event ->
            enrichEventSources(event, feed).copy(
                addedAtMillis = addedAtById[event.id] ?: event.addedAtMillis,
            )
        }.toMutableList()
        val indexByKey = enriched.indices.associateBy { index ->
            val event = enriched[index]
            "${event.company.lowercase()}|${event.date.take(10)}|${normalizeEventTitle(event.title)}"
        }.toMutableMap()
        // Quando fast-home falha, as próprias entradas recentes do feed passam a ser a base.
        feed.extras.map { enrichEventSources(it, feed) }.forEach { extra ->
            val key = "${extra.company.lowercase()}|${extra.date.take(10)}|${normalizeEventTitle(extra.title)}"
            val existingIndex = indexByKey[key]
            if (existingIndex != null) {
                enriched[existingIndex] = mergeFeedEvent(enriched[existingIndex], extra)
            } else if (extra.date.take(10) >= recentCutoff || extra.sources.isNotEmpty()) {
                indexByKey[key] = enriched.size
                enriched += extra
            }
        }
        // Recent editorial rows stay visible while their video source is being linked.
        val sorted = sortNewsEvents(enriched.filter {
            val eventDate = it.date.take(10)
            it.hasPlayableCatalogVideo() ||
                (eventDate >= recentCutoff && (it.thumbnail.isNotBlank() || eventDate <= today))
        })
        if (sorted.isNotEmpty()) libraryCache.put("home", sorted)
        sorted
    }

    /** Agenda oficial separada da loja: não exige produto, preço ou configuração de venda. */
    suspend fun loadLiveSchedule(): List<ScheduledLiveEvent> = scheduleMutex.withLock {
        scheduleCache.get("live")?.let { return@withLock it }
        loadLiveScheduleFresh().also { scheduleCache.put("live", it) }
    }

    private suspend fun optionalPublicJson(url: String): JSONObject? = try {
        api.get(url)
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (_: Exception) {
        null
    }

    private suspend fun loadLiveScheduleFresh(): List<ScheduledLiveEvent> {
        val merged = linkedMapOf<String, ScheduledLiveEvent>()

        fun add(row: JSONObject, index: Int, source: String) {
            if (row.optBoolean("provisional", false)) return
            val id = row.optString("id").trim().ifBlank { "$source-$index" }
            val company = row.optString("company").trim().uppercase()
            val title = firstNonBlank(row, "title", "show").trim()
            val date = firstNonBlank(row, "date", "event_date").take(10)
            if (company.isBlank() || title.isBlank() || !date.matches(Regex("\\d{4}-\\d{2}-\\d{2}"))) return
            val status = row.optString("status").trim()
            if (status.equals("cancelled", true) || status.equals("canceled", true)) return
            val event = ScheduledLiveEvent(
                id = id,
                company = company,
                title = title,
                show = row.optString("show"),
                date = date,
                startsAt = eventStartsAt(row),
                endsAt = eventEndsAt(row),
                timezone = row.optString("timezone"),
                localStart = row.optString("local_start"),
                brtStart = row.optString("brt_start"),
                venue = firstNonBlank(row, "venue", "arena"),
                location = firstNonBlank(row, "location", "city"),
                officialUrl = httpsOnly(firstNonBlank(row, "official_url", "officialUrl")),
                status = status,
                posterUrl = httpsOnly(firstNonBlank(row, "poster", "poster_url", "event_poster_url", "thumbnail", "image_url"))
                    .ifBlank { schedulePosterFallback(id, title, date) },
                description = firstNonBlank(row, "description", "summary", "synopsis"),
            )
            val key = "$company|$date|${normalizeEventTitle(title)}"
            val previous = merged[key]
            merged[key] = if (previous == null) event else previous.copy(
                startsAt = previous.startsAt.ifBlank { event.startsAt },
                endsAt = previous.endsAt.ifBlank { event.endsAt },
                timezone = previous.timezone.ifBlank { event.timezone },
                localStart = previous.localStart.ifBlank { event.localStart },
                brtStart = previous.brtStart.ifBlank { event.brtStart },
                venue = previous.venue.ifBlank { event.venue },
                location = previous.location.ifBlank { event.location },
                officialUrl = previous.officialUrl.ifBlank { event.officialUrl },
                posterUrl = previous.posterUrl.ifBlank { event.posterUrl },
                description = previous.description.ifBlank { event.description },
            )
        }

        // Faz os três downloads independentes em paralelo; aplica depois na mesma ordem de prioridade.
        val (editorialRoot, feedRoot, stardomRoot) = coroutineScope {
            val editorial = async { optionalPublicJson("${NetworkApi.LIBRARY_BASE}/config/schedule_exceptions.json") }
            val feed = async { optionalPublicJson("${NetworkApi.LIBRARY_BASE}/updates.json") }
            val stardom = async { optionalPublicJson("${NetworkApi.LIBRARY_BASE}/stardom.json") }
            Triple(editorial.await(), feed.await(), stardom.await())
        }

        // Programação editorial/manual mantém prioridade, mas não é a única origem do catálogo.
        try {
            val rows = editorialRoot?.optJSONArray("events")
            if (rows != null) for (index in 0 until rows.length()) {
                rows.optJSONObject(index)?.let { add(it, index, "schedule") }
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            // O feed central ainda poderá preencher a agenda se o arquivo de exceções estiver ausente.
        }

        try {
            val rows = feedRoot?.optJSONArray("events")
            if (rows != null) {
                val cutoff = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.ROOT)
                    .format(java.util.Date(System.currentTimeMillis() - 7L * 24L * 60L * 60L * 1000L))
                val horizon = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.ROOT)
                    .format(java.util.Date(System.currentTimeMillis() + 365L * 24L * 60L * 60L * 1000L))
                for (index in 0 until rows.length()) {
                    val row = rows.optJSONObject(index) ?: continue
                    val date = firstNonBlank(row, "date", "event_date").take(10)
                    if (date < cutoff || date > horizon) continue
                    add(row, index, "feed")
                }
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            // A falha do feed não apaga a programação carregada no arquivo principal.
        }

        // A agenda própria da Stardom é publicada no catálogo da companhia, não em updates.json.
        // Lemos a lista de episódios diretamente para que shows futuros sem vídeo/capa/horário
        // também façam parte da programação da TV.
        try {
            val rows = stardomRoot?.optJSONObject("catalogue")?.optJSONArray("episodes")
                ?: stardomRoot?.optJSONArray("events")
            if (rows != null) {
                val cutoff = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.ROOT)
                    .format(java.util.Date(System.currentTimeMillis() - 7L * 24L * 60L * 60L * 1000L))
                for (index in 0 until rows.length()) {
                    val row = rows.optJSONObject(index) ?: continue
                    val date = firstNonBlank(row, "date", "event_date").take(10)
                    // Mantém todos os eventos futuros (sem horizonte artificial) e a semana recente.
                    if (date < cutoff) continue
                    if (!row.optString("company").equals("stardom", true)) continue
                    add(row, index, "stardom")
                }
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            // A falha do catálogo Stardom não apaga a programação já carregada das outras fontes.
        }

        return merged.values.sortedWith(
            compareBy<ScheduledLiveEvent> { it.date.take(10) }
                .thenBy { it.startsAt.ifBlank { it.localStart } }
                .thenBy { it.title }
        )
    }

    private fun schedulePosterFallback(id: String, title: String, date: String = ""): String = when {
        (id.contains("nxt-tlc-2026", ignoreCase = true) ||
            (title.contains("NXT TLC", true) && date == "2026-12-12")) ->
            "https://www.wwe.com/f/styles/wwe_16_9_xl/public/2026/12/20261212_NXTTLC26_FC.jpg"
        (id.contains("raw", ignoreCase = true) || title.contains("Raw", true)) && date == "2026-12-07" ->
            "https://www.wwe.com/f/styles/wwe_16_9_xl/public/2026/12/20261207_RAW_feed.jpg"
        id.contains("finalbattle", ignoreCase = true) || (title.contains("Final Battle", true) && (date.startsWith("2026") || id.contains("2026"))) ->
            "https://www.allelitewrestling.com/imgproxy/kAlrmXe-irlrKI01hLoQ1KR9DNkW2anlOhr42ndfUwM/rs%3Afit%3A3000%3A0%3A0/g%3Ace/q%3A90/aHR0cHM6Ly9zdG9yYWdlLmdvb2dsZWFwaXMuY29tL2FsbGVsaWV0d3Jlc3RsaW5nLWNvbS1wcm9kLzIwMjYvMTAvMTkvODFiZGU5ODUtMzRhYi00NTJjLWIxOGMtNGFmNDNkYWJlNWNiLmpwZw.jpg"
        id.contains("worlds-end-2026", ignoreCase = true) || title.contains("Worlds End 2026", true) ->
            "https://s.yimg.com/lo/mysterio/api/e3f5a4126d4f4cc9cb066616d0f6999684f6444f8d85c76cfd4da4177711bb1f/lightyear_networkapi/resizefill_w1024_h576%3Bquality_80%3Bformat_webp/https%3A/media.zenfs.com/en/wrestle_zone_910/ce0067dfbf8b93443ce98f2b9c79d376.jpg"
        else -> ""
    }

    /** Catálogo completo de uma empresa (ex.: "WWE"), lido em streaming e guardado em memória. */
    suspend fun loadCompany(code: String): List<LibraryEvent> {
        val key = code.trim().lowercase()
        require(key.matches(Regex("[a-z0-9_-]{2,24}"))) { "Companhia inválida." }
        val lock = companyMutexes.getOrPut(key) { Mutex() }
        return lock.withLock {
            companyCache.get(key)?.let { return@withLock it }
            loadCompanyFresh(key).also { companyCache.put(key, it) }
        }
    }

    private suspend fun loadCompanyFresh(key: String): List<LibraryEvent> {
        val events = api.streamJson("${NetworkApi.LIBRARY_BASE}/$key.json") { reader ->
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
                                if (row != null) toEvent(key, row, index, requirePublicVideo = false)?.let { results += it }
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
        val feed = loadSourceCatalogue()
        val enriched = events.map { event -> enrichEventSources(event, feed) }.toMutableList()
        val indexByKey = enriched.indices.associateBy { index ->
            val event = enriched[index]
            "${event.company.lowercase()}|${event.date.take(10)}|${normalizeEventTitle(event.title)}"
        }.toMutableMap()
        feed.extras.filter { it.company.equals(key, true) && it.date.take(10) >= "2025-01-01" }
            .map { enrichEventSources(it, feed) }.forEach { extra ->
            val eventKey = "${extra.company.lowercase()}|${extra.date.take(10)}|${normalizeEventTitle(extra.title)}"
            val existingIndex = indexByKey[eventKey]
            if (existingIndex != null) {
                enriched[existingIndex] = mergeFeedEvent(enriched[existingIndex], extra)
            } else {
                indexByKey[eventKey] = enriched.size
                enriched += extra
            }
        }
        val recentCutoff = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.ROOT)
            .format(java.util.Date(System.currentTimeMillis() - 60L * 24L * 60L * 60L * 1000L))
        val today = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.ROOT)
            .format(java.util.Date())
        return sortEvents(enriched.filter {
            val eventDate = it.date.take(10)
            it.hasPlayableCatalogVideo() ||
                (eventDate >= recentCutoff && (it.thumbnail.isNotBlank() || eventDate <= today))
        })
    }

    private fun sortEvents(list: List<LibraryEvent>): List<LibraryEvent> =
        list.sortedWith(compareByDescending<LibraryEvent> { it.date }.thenBy { it.title })

    // Novidades e Acervo seguem a data em que o programa aconteceu, não a data
    // em que alguém aprovou/adicionou o registro ao feed.
    private fun sortNewsEvents(list: List<LibraryEvent>): List<LibraryEvent> =
        list.sortedWith(compareByDescending<LibraryEvent> { it.date.take(10) }.thenBy { it.title })

    /** Converte uma linha do catálogo; a tela inicial pode exigir um vídeo direto, a tela da empresa não. */
    private fun toEvent(company: String, row: JSONObject, index: Int, requirePublicVideo: Boolean): LibraryEvent? {
        val title = row.optString("title").ifBlank { row.optString("show") }
        if (title.isBlank()) return null
        val rawSources = row.optJSONArray("sources")
        val sources = parseVideoSources(rawSources)
        val publicSource = findPublicArchiveSource(rawSources)
        if (requirePublicVideo && sources.isEmpty() && publicSource.first.isBlank()) return null
        val show = row.optString("show")
        val brand = row.optString("brand").ifBlank { show }
        return LibraryEvent(
            id = row.optString("id").ifBlank { "$company-$index" },
            company = company.uppercase(),
            title = title,
            date = row.optString("date"),
            year = row.optInt("year"),
            thumbnail = httpsOnly(
                firstNonBlank(
                    row,
                    "thumbnail", "thumbnailUrl", "thumbnail_url",
                    "poster", "posterUrl", "poster_url", "event_poster_url",
                    "image", "imageUrl", "image_url", "photo_url", "photoUrl",
                    "cover", "coverUrl", "cover_url",
                )
            ).ifBlank { schedulePosterFallback(row.optString("id"), title, row.optString("date").take(10)) },
            description = firstNonBlank(row, "description", "summary", "synopsis"),
            durationSeconds = row.optDouble("duration", 0.0),
            publicPlaybackUrl = publicSource.first,
            publicPlaybackType = publicSource.second,
            hasExternalSources = sources.isNotEmpty() || (rawSources?.length() ?: 0) > 0,
            show = show,
            isPpv = show.trim().lowercase() in PPV_SHOWS,
            brand = brand.trim(),
            fightCard = parseFightCard(row),
            addedAtMillis = parsePpvTimestamp(firstNonBlank(row, "approvedAt", "addedAt", "updatedAt"))
                ?: row.optLong("discoveredAt", 0L),
            sources = sources,
            venue = firstNonBlank(row, "venue", "arena"),
            location = firstNonBlank(row, "location", "city"),
            officialUrl = httpsOnly(firstNonBlank(row, "official_url", "officialUrl")),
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
                    sources = parseVideoSources(item.optJSONArray("sources")),
                    id = firstNonBlank(item, "match_id", "id").ifBlank { "fight-$index" },
                ))
            }
        }
    }

    suspend fun loadPpvCatalog(): List<PpvProduct> = ppvCatalogMutex.withLock {
        ppvCatalogCache.get("ppv")?.let { return@withLock it }
        loadPpvCatalogFresh().also { ppvCatalogCache.put("ppv", it) }
    }

    private suspend fun loadPpvCatalogFresh(): List<PpvProduct> {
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
                        posterUrl = httpsOnly(firstNonBlank(row, "poster_url", "event_poster_url", "image_url", "thumbnail")),
                        eventDate = row.optString("event_date").ifBlank { row.optString("event_starts_at") },
                        priceCents = row.optLong("price_cents"),
                        watchEnabled = row.optBoolean("watch_enabled"),
                        eventTime = eventTime(row),
                        fightCard = parseFightCard(row),
                        eventStartsAt = eventStartsAt(row),
                        eventEndsAt = eventEndsAt(row),
                        liveNow = serverSaysLive(row),
                        billingType = row.optString("billing_type"),
                        eventType = row.optString("event_type"),
                        eventKind = row.optString("event_kind"),
                        featured = row.optBoolean("featured"),
                        archivedAt = row.optString("archived_at"),
                        watchEndedAt = row.optString("watch_ended_at"),
                        accessCloseAt = row.optString("access_close_at"),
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
                        posterUrl = httpsOnly(firstNonBlank(row, "poster_url", "event_poster_url", "image_url", "thumbnail")),
                        eventDate = row.optString("event_date").ifBlank { row.optString("event_starts_at") },
                        priceCents = row.optLong("price_cents"),
                        watchEnabled = row.optBoolean("watch_enabled"),
                        eventTime = eventTime(row),
                        fightCard = parseFightCard(row),
                        eventStartsAt = eventStartsAt(row),
                        eventEndsAt = eventEndsAt(row),
                        liveNow = serverSaysLive(row),
                        billingType = row.optString("billing_type"),
                        eventType = row.optString("event_type"),
                        eventKind = row.optString("event_kind"),
                        featured = row.optBoolean("featured"),
                        archivedAt = row.optString("archived_at"),
                        watchEndedAt = row.optString("watch_ended_at"),
                        accessCloseAt = row.optString("access_close_at"),
                    )
                )
            }
        }
    }

    /** Resgata uma oferta PPV de R$ 0,00 usando a conta já vinculada à própria TV. */
    suspend fun rescueFreeOffer(productId: String, deviceToken: String) {
        require(productId.matches(Regex("^[0-9a-fA-F-]{36}$"))) { "Oferta gratuita inválida." }
        val body = JSONObject().put("product_id", productId)
        api.post("${NetworkApi.PPV_API}/api/tv/free-access", body, deviceToken)
    }

    /**
     * Lê a curadoria Oracle "Lutas lendárias" pelo proxy autenticado da TV.
     * O token Oracle permanece no backend; o app envia somente o device token.
     */
    suspend fun loadLegendaryMatches(deviceToken: String): List<LegendaryMatch> {
        require(deviceToken.isNotBlank()) { "Conecte esta TV à sua conta JOJO." }
        legendaryFeedError = ""
        // Oracle é uma fonte complementar: uma recusa upstream não pode impedir
        // que a TV consulte a rota independente de lutas individuais.
        val root = try {
            api.get("${NetworkApi.PPV_API}/api/tv/legendary", deviceToken, timeoutSeconds = 25)
        } catch (error: ApiException) {
            if (error.code == "TV_DEVICE_INVALID") throw error
            legendaryFeedError = error.message.orEmpty().ifBlank {
                "A curadoria Oracle está indisponível no momento."
            }
            JSONObject()
        } catch (cancelled: kotlinx.coroutines.CancellationException) {
            throw cancelled
        } catch (error: Exception) {
            legendaryFeedError = error.message.orEmpty().ifBlank {
                "Não foi possível consultar a curadoria Oracle."
            }
            JSONObject()
        }
        val criticRows = parseLegendaryRows(root.optJSONArray("rows"))
        val communityRows = parseLegendaryRows(root.optJSONArray("community_notes"))
        val withCuratedSnapshot = mergeLegendaryRatings(criticRows, curatedLegendaryRows())
        return mergeLegendaryRatings(withCuratedSnapshot, communityRows)
            .filter { (it.stars ?: 0.0) >= 4.25 || (it.cage ?: 0.0) >= 8.0 }
    }

    /**
     * Lutas individuais cadastradas na JOJO Library (vídeo próprio ou trecho de um evento).
     * A rota é consultada mesmo quando a curadoria Oracle está temporariamente recusando acesso.
     */
    suspend fun loadIndividualMatches(deviceToken: String): List<Match> {
        individualMatchesEndpointMissing = false
        individualMatchesFeedError = ""
        if (deviceToken.isBlank()) return emptyList()
        val root = try {
            api.get("${NetworkApi.PPV_API}/api/tv/matches", deviceToken, timeoutSeconds = 25)
        } catch (error: ApiException) {
            if (error.code == "TV_DEVICE_INVALID") throw error
            if (error.status == 404 || error.status == 405) {
                individualMatchesEndpointMissing = true
            } else {
                individualMatchesFeedError = error.message.orEmpty().ifBlank {
                    "Não foi possível carregar as lutas individuais aprovadas."
                }
            }
            return emptyList()
        } catch (cancelled: kotlinx.coroutines.CancellationException) {
            throw cancelled
        } catch (error: Exception) {
            individualMatchesFeedError = error.message.orEmpty().ifBlank {
                "Não foi possível carregar as lutas individuais aprovadas."
            }
            return emptyList()
        }
        return parseMatchRows(root.optJSONArray("matches") ?: root.optJSONArray("rows"))
    }

    /** Lendárias (com nota) + lutas individuais, por id estável. */
    suspend fun loadLegendaryWithIndividual(deviceToken: String): Pair<List<LegendaryMatch>, List<Match>> {
        // loadLegendaryMatches agora usa snapshot em caso de falha Oracle e não aborta
        // antes da consulta /api/tv/matches. TV_DEVICE_INVALID continua sendo fatal.
        val rated = loadLegendaryMatches(deviceToken)
        val individual = loadIndividualMatches(deviceToken)
        val byId = LinkedHashMap<String, LegendaryMatch>()
        rated.forEach { byId[it.id] = it }
        individual.forEach { match ->
            val bridged = match.toLegendaryMatch()
            val existing = byId[bridged.id]
            byId[bridged.id] = if (existing == null) bridged else existing.copy(
                videoMatch = existing.videoMatch ?: bridged.videoMatch,
                videoShow = existing.videoShow ?: bridged.videoShow,
                eventId = existing.eventId.ifBlank { bridged.eventId },
                individual = true,
                startSec = bridged.startSec,
                addedAtMillis = maxOf(existing.addedAtMillis, bridged.addedAtMillis),
            )
        }
        return byId.values.toList() to individual
    }

    private fun parseMatchRows(rows: org.json.JSONArray?): List<Match> {
        if (rows == null) return emptyList()
        val output = ArrayList<Match>()
        for (index in 0 until rows.length()) {
            val row = rows.optJSONObject(index) ?: continue
            val rawParticipants = row.opt("participants")
            val participants: List<String> = when (rawParticipants) {
                is org.json.JSONArray -> buildList {
                    for (j in 0 until rawParticipants.length()) participantsText(rawParticipants.opt(j), nested = true).takeIf(String::isNotBlank)?.let(::add)
                }
                is String -> rawParticipants.split(Regex("\\s+(?:vs\\.?|v\\.?)\\s+", RegexOption.IGNORE_CASE)).map(String::trim).filter(String::isNotBlank)
                else -> emptyList()
            }
            val title = cleanString(row, "title").ifBlank { participants.joinToString(" vs ") }
            if (title.isBlank()) continue
            val company = cleanString(row, "company")
            val date = cleanString(row, "date")
            val eventId = firstNonBlank(row, "eventId", "event_id")
            val order = row.optInt("matchOrder", row.optInt("match_order", row.optInt("order", 0)))
            val sourceRows = row.optJSONArray("sources")
            val sources = parseVideoSources(sourceRows)
            val firstSource = sourceRows?.optJSONObject(0)
            val startSec = firstSource?.optInt("startSec", firstSource.optInt("start_sec", 0))
                ?: row.optInt("startSec", row.optInt("start_sec", 0))
            val scope = (firstSource?.optString("scope").orEmpty() + row.optString("source_scope")).lowercase()
            val stableId = cleanString(row, "id").ifBlank {
                val seed = listOf(company, date, eventId, order.toString(), participants.joinToString("|").lowercase()).joinToString("#")
                "match:" + java.security.MessageDigest.getInstance("SHA-1").digest(seed.toByteArray())
                    .joinToString("") { "%02x".format(it) }.take(16)
            }
            output += Match(
                id = stableId,
                eventId = eventId,
                title = title,
                company = company,
                date = date,
                year = row.optInt("year", date.take(4).toIntOrNull() ?: 0),
                thumbnail = httpsOnly(firstNonBlank(row, "thumbnail", "image", "photo_url", "photoUrl")),
                description = cleanString(row, "description"),
                matchOrder = order,
                stipulation = cleanString(row, "stipulation"),
                status = cleanString(row, "status"),
                winner = cleanString(row, "winner"),
                participants = participants,
                sources = sources,
                startSec = startSec,
                eventSource = scope.contains("event") || startSec > 0,
                addedAtMillis = parsePpvTimestamp(firstNonBlank(row, "added_at", "addedAt", "approved_at", "created_at", "updated_at")) ?: 0L,
            )
        }
        return output
    }

    private fun parseLegendaryRows(rows: org.json.JSONArray?): List<LegendaryMatch> {
        if (rows == null) return emptyList()
        return buildList {
            for (index in 0 until rows.length()) {
                val row = rows.optJSONObject(index) ?: continue
                val company = firstNonBlank(row, "company", "promotion").lowercase()
                val date = firstNonBlank(row, "date", "event_date").take(10)
                val title = firstNonBlank(row, "title", "event_title", "event")
                val label = firstNonBlank(row, "label", "match_label", "match", "wrestlers")
                if (company.isBlank() || !date.matches(Regex("\\d{4}-\\d{2}-\\d{2}")) ||
                    title.isBlank() || label.isBlank()) continue

                val external = row.optJSONObject("external")
                fun number(primary: String, secondary: String): Double? {
                    val raw = if (row.has(primary) && !row.isNull(primary)) row.opt(primary)
                        else external?.opt(secondary)
                    val value = when (raw) {
                        is Number -> raw.toDouble()
                        is String -> raw.replace(',', '.').toDoubleOrNull()
                        else -> null
                    }
                    return value?.takeIf { it.isFinite() }
                }
                val eventId = firstNonBlank(row, "event_id", "eventId", "event_reference")
                val scope = firstNonBlank(row, "video_scope", "videoScope").lowercase()
                val genericVideo = firstNonBlank(row, "video_url", "videoUrl")
                val matchUrl = firstNonBlank(row, "video_match", "videoMatch")
                    .ifBlank { genericVideo.takeIf { scope == "match" }.orEmpty() }
                val showUrl = firstNonBlank(row, "video_show", "videoShow")
                    .ifBlank { genericVideo.takeIf { scope == "show" }.orEmpty() }
                val matchSource = parseLegendarySource(matchUrl, "Vídeo da luta")
                val showSource = parseLegendarySource(showUrl, "Show completo")
                val extraSources = parseVideoSources(row.optJSONArray("sources"))
                val finalMatchSource = matchSource ?: extraSources.firstOrNull()
                val wonSource = firstNonBlank(row, "source", "won_source", "wonSource")
                val cageSource = firstNonBlank(row, "cageSource", "cage_source")
                    .ifBlank { external?.optString("cageSource").orEmpty() }
                val cageVotes = row.optInt("cageVotes", row.optInt("cage_votes", 0))
                val id = firstNonBlank(row, "id", "match_id")
                    .ifBlank { "critic-$company-$date-$index" }

                add(
                    LegendaryMatch(
                        id = id,
                        company = company,
                        date = date,
                        title = title,
                        label = label,
                        stars = number("stars", "stars"),
                        cage = number("cage", "cage"),
                        cageVotes = cageVotes.coerceAtLeast(0),
                        cageSource = cageSource,
                        wonSource = wonSource,
                        photoUrl = httpsOnly(firstNonBlank(row, "photo", "photo_url", "image_url")),
                        photoSource = httpsOnly(firstNonBlank(row, "photoSource", "photo_source")),
                        credit = firstNonBlank(row, "credit", "photo_credit"),
                        license = httpsOnly(firstNonBlank(row, "license", "photo_license")),
                        eventId = eventId,
                        videoMatch = finalMatchSource,
                        videoShow = showSource,
                        watched = row.optBoolean("watched", false),
                        externalOnly = row.optBoolean("externalOnly", row.optBoolean("external_only", false)),
                        addedAtMillis = parsePpvTimestamp(
                            firstNonBlank(
                                row, "approvedAt", "approved_at", "addedAt", "added_at", "linkedAt", "linked_at",
                                "videoAddedAt", "video_added_at", "createdAt", "created_at", "updatedAt", "updated_at",
                            )
                        ) ?: 0L,
                    )
                )
            }
        }
    }

    private fun parseLegendarySource(raw: String, label: String): LibraryVideoSource? {
        val safe = httpsOnly(raw)
        if (safe.isBlank()) return null
        val uri = runCatching { java.net.URI(safe) }.getOrNull() ?: return null
        val host = uri.host?.lowercase().orEmpty()
        val provider = when {
            host == "ok.ru" || host.endsWith(".ok.ru") -> "okru"
            host == "bilibili.tv" || host.endsWith(".bilibili.tv") -> "bilibili"
            host == "youtube.com" || host.endsWith(".youtube.com") ||
                host == "youtube-nocookie.com" || host.endsWith(".youtube-nocookie.com") ||
                host == "youtu.be" -> "youtube"
            host == "dailymotion.com" || host.endsWith(".dailymotion.com") || host == "dai.ly" -> "dailymotion"
            host == "vk.com" || host.endsWith(".vk.com") || host == "vkvideo.ru" || host.endsWith(".vkvideo.ru") -> "vk"
            host == "v.youku.com" || host == "player.youku.com" -> "youku"
            host == "archive.org" || host.endsWith(".archive.org") -> "archive"
            else -> return null
        }
        val row = JSONObject().put("type", provider).put("url", safe).put("label", label)
        return parseVideoSources(org.json.JSONArray().put(row)).firstOrNull()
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


    private fun normalizeEventTitle(value: String): String =
        value.lowercase().replace(Regex("[^a-z0-9]+"), " ").trim()

    /**
     * Converte somente provedores conhecidos para URLs HTTPS. Não abre URLs arbitrárias
     * fornecidas pelo feed e não trata grade de TV como se fosse link de vídeo.
     */
    private fun parseVideoSources(rows: org.json.JSONArray?): List<LibraryVideoSource> {
        if (rows == null) return emptyList()
        val output = mutableListOf<LibraryVideoSource>()
        val knownHosts = mapOf(
            "okru" to setOf("ok.ru", "www.ok.ru", "m.ok.ru"),
            "bilibili" to setOf("bilibili.tv", "www.bilibili.tv", "m.bilibili.tv"),
            "youtube" to setOf(
                "youtube.com", "www.youtube.com", "m.youtube.com",
                "youtube-nocookie.com", "www.youtube-nocookie.com", "m.youtube-nocookie.com",
                "youtu.be",
            ),
            "dailymotion" to setOf("dailymotion.com", "www.dailymotion.com", "geo.dailymotion.com", "dai.ly"),
            "vk" to setOf("vkvideo.ru", "www.vkvideo.ru", "vk.ru", "www.vk.ru", "vk.com", "www.vk.com"),
            "youku" to setOf("v.youku.com", "player.youku.com"),
        )
        for (index in 0 until rows.length()) {
            val item = rows.optJSONObject(index) ?: continue
            val rawType = firstNonBlank(item, "type", "provider", "source_type", "platform").lowercase()
            val provider = when (rawType) {
                "ok", "ok.ru", "odnoklassniki", "okru" -> "okru"
                "bili", "bilibili.tv", "bilibili" -> "bilibili"
                "youtube", "yt" -> "youtube"
                "dm", "dailymotion" -> "dailymotion"
                "vkvideo", "vk", "vk video" -> "vk"
                "youku" -> "youku"
                "archive", "internet_archive" -> "archive"
                else -> ""
            }
            val rawUrl = if (provider == "dailymotion") {
                firstNonBlank(item, "embed_url", "embedUrl", "player_url", "playerUrl", "url", "video_url", "source_url")
            } else {
                firstNonBlank(item, "url", "video_url", "source_url", "embed_url", "embedUrl")
            }
            // Dailymotion's generic "id" can be the JOJO source/match ID, not the video ID.
            // Its video ID must come from videoId/video_id or, preferably, the canonical URL.
            val videoId = if (provider == "dailymotion") {
                firstNonBlank(item, "videoId", "video_id")
            } else {
                firstNonBlank(item, "videoId", "video_id", "id")
            }
            var url = ""
            var playbackType = "iframe"
            var allowedHosts = emptySet<String>()
            when (provider) {
                "archive" -> {
                    val candidates = buildList {
                        rawUrl.takeIf(String::isNotBlank)?.let(::add)
                        val alternatives = item.optJSONArray("urls")
                        if (alternatives != null) for (i in 0 until alternatives.length()) alternatives.optString(i).takeIf(String::isNotBlank)?.let(::add)
                    }
                    for (candidate in candidates) {
                        val safe = httpsOnly(candidate)
                        val uri = runCatching { java.net.URI(safe) }.getOrNull() ?: continue
                        val host = uri.host?.lowercase().orEmpty()
                        val path = uri.path?.lowercase().orEmpty()
                        if ((host == "archive.org" || host.endsWith(".archive.org")) &&
                            path.startsWith("/download/")) {
                            playbackType = when {
                                path.endsWith(".mp4") || path.endsWith(".m4v") -> "mp4"
                                path.endsWith(".mkv") -> "file"
                                path.endsWith(".m3u8") -> "hls"
                                path.endsWith(".mpd") -> "dash"
                                else -> continue
                            }
                            url = safe
                            break
                        }
                    }
                    allowedHosts = emptySet()
                }
                "okru" -> {
                    val safe = httpsOnly(rawUrl)
                    val uri = runCatching { java.net.URI(safe) }.getOrNull()
                    val host = uri?.host?.lowercase().orEmpty()
                    val pathId = Regex("/video(?:embed)?/(\\d{8,20})").find(uri?.path.orEmpty())?.groupValues?.getOrNull(1).orEmpty()
                    val id = videoId.takeIf { it.matches(Regex("\\d{8,20}")) }.orEmpty().ifBlank { pathId }
                    url = if (id.isNotBlank()) "https://ok.ru/videoembed/$id?autoplay=1" else safe.takeIf {
                        host in knownHosts.getValue("okru") && uri?.path?.startsWith("/video") == true
                    }.orEmpty()
                    allowedHosts = knownHosts.getValue("okru")
                }
                "bilibili" -> {
                    val safe = httpsOnly(rawUrl)
                    val uri = runCatching { java.net.URI(safe) }.getOrNull()
                    val host = uri?.host?.lowercase().orEmpty()
                    val id = videoId.takeIf { it.matches(Regex("\\d{8,20}")) }.orEmpty()
                    url = when {
                        id.isNotBlank() -> "https://www.bilibili.tv/en/video/$id"
                        host in knownHosts.getValue("bilibili") -> safe
                        else -> BilibiliLinks.fromSources(org.json.JSONArray().put(item))
                    }
                    allowedHosts = knownHosts.getValue("bilibili")
                }
                "youtube" -> {
                    val safe = httpsOnly(rawUrl)
                    val uri = runCatching { java.net.URI(safe) }.getOrNull()
                    val host = uri?.host?.lowercase().orEmpty()
                    val id = Regex("(?:youtu\\.be/|youtube(?:-nocookie)?\\.com/(?:embed/|watch\\?.*v=))([A-Za-z0-9_-]{11})")
                        .find(safe)?.groupValues?.getOrNull(1).orEmpty()
                    url = if (id.isNotBlank()) "https://www.youtube-nocookie.com/embed/$id" else safe.takeIf { host in knownHosts.getValue("youtube") }.orEmpty()
                    allowedHosts = knownHosts.getValue("youtube")
                }
                "dailymotion" -> {
                    val safe = httpsOnly(rawUrl)
                    val playerId = firstNonBlank(
                        item, "playerId", "player_id", "dailymotionPlayerId", "dailymotion_player_id"
                    )
                    // Keep the official Geo embed from /api/tv/matches. Do not replace it
                    // with the generic embed when videoId is also present in the same row.
                    url = DailymotionUrlNormalizer.embedUrl(safe, videoId, playerId)
                    allowedHosts = knownHosts.getValue("dailymotion")
                }
                "vk" -> {
                    val safe = httpsOnly(rawUrl)
                    val uri = runCatching { java.net.URI(safe) }.getOrNull()
                    val host = uri?.host?.lowercase().orEmpty()
                    url = safe.takeIf { host in knownHosts.getValue("vk") && uri?.path?.contains("/video") == true }.orEmpty()
                    allowedHosts = knownHosts.getValue("vk")
                }
                "youku" -> {
                    val safe = httpsOnly(rawUrl)
                    val uri = runCatching { java.net.URI(safe) }.getOrNull()
                    val host = uri?.host?.lowercase().orEmpty()
                    url = safe.takeIf { (host in knownHosts.getValue("youku") && uri?.path?.contains("embed") == true) || host == "v.youku.com" }.orEmpty()
                    allowedHosts = knownHosts.getValue("youku")
                }
            }
            if (url.isBlank()) continue
            val label = firstNonBlank(item, "label", "name", "title").ifBlank {
                when (provider) {
                    "okru" -> "OK.ru"
                    "bilibili" -> "Bilibili"
                    "youtube" -> "YouTube"
                    "dailymotion" -> "Dailymotion"
                    "vk" -> "VK Video"
                    "youku" -> "Youku"
                    "archive" -> "Internet Archive"
                    else -> "Fonte"
                }
            }
            val autoplayParameters = when (provider) {
                "youtube" -> linkedMapOf("autoplay" to "1", "mute" to "1", "playsinline" to "1")
                "dailymotion" -> linkedMapOf("autoplay" to "1", "mute" to "1")
                "okru", "bilibili", "vk", "youku" -> linkedMapOf("autoplay" to "1")
                else -> emptyMap()
            }
            val finalUrl = appendPlaybackParameters(url, autoplayParameters)
            val source = LibraryVideoSource(
                id = firstNonBlank(item, "source_id", "id").ifBlank { "$provider-$index" },
                provider = provider,
                label = label,
                url = finalUrl,
                playbackType = playbackType,
                allowedHosts = allowedHosts,
                thumbnail = httpsOnly(
                    firstNonBlank(item, "thumbnail", "thumbnailUrl", "thumbnail_url", "thumb", "image_url", "poster_url")
                ),
            )
            if (output.none { it.url == source.url }) output += source
        }
        return output
    }

    /** Compatibilidade com catálogos antigos que só traziam um arquivo direto do Internet Archive. */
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

    private fun appendPlaybackParameters(url: String, parameters: Map<String, String>): String {
        if (url.isBlank() || parameters.isEmpty()) return url
        val fragmentAt = url.indexOf('#')
        val base = if (fragmentAt >= 0) url.substring(0, fragmentAt) else url
        val fragment = if (fragmentAt >= 0) url.substring(fragmentAt) else ""
        val existingKeys = base.substringAfter('?', "")
            .split('&')
            .filter(String::isNotBlank)
            .map { it.substringBefore('=') }
            .toSet()
        val additions = parameters.filterKeys { it !in existingKeys }
            .entries.joinToString("&") { "${it.key}=${it.value}" }
        if (additions.isBlank()) return url
        return base + (if (base.contains('?')) "&" else "?") + additions + fragment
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
