package com.jojo.tv.data

import android.content.Context
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest

data class MemberActivitySnapshot(
    val ratings: Map<String, Int>,
    val watchedShowIds: Set<String>,
    val pendingCount: Int = 0,
)

/**
 * Cloud sync for a paired JOJO Library member.
 * Local state and the retry queue are partitioned by a one-way hash of the TV
 * device token. The raw token is never persisted by this repository.
 */
class MemberActivityRepository(
    context: Context,
    private val api: NetworkApi = NetworkApi(),
) {
    private val prefs = context.getSharedPreferences("jojo_tv_member_activity_v1", Context.MODE_PRIVATE)
    private val syncMutex = Mutex()
    private val lock = Any()

    fun namespaceFor(deviceToken: String): String {
        require(deviceToken.isNotBlank()) { "A TV precisa estar pareada para sincronizar." }
        val digest = MessageDigest.getInstance("SHA-256").digest(deviceToken.toByteArray(Charsets.UTF_8))
        return digest.take(12).joinToString("") { "%02x".format(it.toInt() and 0xff) }
    }

    fun cachedRatings(deviceToken: String): Map<String, Int> =
        if (deviceToken.isBlank()) emptyMap() else readRatings(namespaceFor(deviceToken))

    fun cachedWatchedShowIds(deviceToken: String): Set<String> =
        if (deviceToken.isBlank()) emptySet() else readWatched(namespaceFor(deviceToken))

    /** Saves locally first and adds an idempotent operation to the retry queue. */
    fun recordRating(deviceToken: String, key: String, score: Int) {
        if (deviceToken.isBlank() || score !in 1..5) return
        val parts = key.split(':', limit = 2)
        if (parts.size != 2 || parts[0] !in setOf("show", "match") || parts[1].isBlank()) return
        val namespace = namespaceFor(deviceToken)
        synchronized(lock) {
            val ratings = readRatings(namespace).toMutableMap()
            ratings[key] = score
            writeRatings(namespace, ratings)
            enqueue(namespace, JSONObject()
                .put("op_id", java.util.UUID.randomUUID().toString())
                .put("operation", "rating").put("type", parts[0]).put("id", parts[1])
                .put("score", score).put("queue_key", "rating:$key"))
        }
    }

    /** Saves the show's watched state locally and queues its cloud update. */
    fun recordWatched(deviceToken: String, eventId: String, watched: Boolean) {
        if (deviceToken.isBlank() || eventId.isBlank()) return
        val namespace = namespaceFor(deviceToken)
        synchronized(lock) {
            val ids = readWatched(namespace).toMutableSet()
            if (watched) ids += eventId else ids -= eventId
            writeWatched(namespace, ids)
            enqueue(namespace, JSONObject()
                .put("op_id", java.util.UUID.randomUUID().toString())
                .put("operation", "watched").put("id", eventId)
                .put("watched", watched).put("queue_key", "watched:$eventId"))
        }
    }

    /**
     * Imports the previous TV-wide local cache once on this TV, for its first
     * paired member, without replacing values already in that account.
     */
    suspend fun synchronize(
        deviceToken: String,
        legacyRatings: Map<String, Int>,
        legacyWatchedShowIds: Set<String>,
    ): MemberActivitySnapshot = syncMutex.withLock {
        require(deviceToken.isNotBlank()) { "Conecte esta TV à sua conta JOJO Library." }
        val namespace = namespaceFor(deviceToken)
        val url = "${NetworkApi.PPV_API}/api/tv/me/activity"

        // Read the account first so old local values cannot overwrite newer cloud values.
        val beforeMigration = parseSnapshot(api.get(url, deviceToken))
        val migrationKey = "legacy_imported_once"
        if (!prefs.getBoolean(migrationKey, false)) {
            synchronized(lock) {
                val localRatings = readRatings(namespace)
                val localWatched = readWatched(namespace)
                val queuedKeys = buildSet {
                    val pending = readQueue(namespace)
                    for (index in 0 until pending.length()) {
                        val queuedKey = pending.optJSONObject(index)?.optString("queue_key").orEmpty()
                        if (queuedKey.isNotBlank()) add(queuedKey)
                    }
                }
                legacyRatings.forEach { (key, score) ->
                    val parts = key.split(':', limit = 2)
                    if (parts.size == 2 && parts[0] in setOf("show", "match") &&
                        parts[1].isNotBlank() && score in 1..5 && key !in beforeMigration.ratings &&
                        key !in localRatings && "rating:$key" !in queuedKeys
                    ) {
                        val ratings = readRatings(namespace).toMutableMap()
                        ratings[key] = score
                        writeRatings(namespace, ratings)
                        enqueue(namespace, JSONObject()
                            .put("op_id", java.util.UUID.randomUUID().toString())
                            .put("operation", "rating").put("type", parts[0]).put("id", parts[1])
                            .put("score", score).put("queue_key", "rating:$key"))
                    }
                }
                legacyWatchedShowIds.forEach { id ->
                    if (id.isNotBlank() && id !in beforeMigration.watchedShowIds &&
                        id !in localWatched && "watched:$id" !in queuedKeys
                    ) {
                        val ids = readWatched(namespace).toMutableSet()
                        ids += id
                        writeWatched(namespace, ids)
                        enqueue(namespace, JSONObject()
                            .put("op_id", java.util.UUID.randomUUID().toString())
                            .put("operation", "watched").put("id", id).put("watched", true)
                            .put("queue_key", "watched:$id"))
                    }
                }
                prefs.edit().putBoolean(migrationKey, true).commit()
            }
        }

        flushPending(deviceToken, namespace)
        val latest = parseSnapshot(api.get(url, deviceToken))

        // Keep unsent values visible and queued when the connection/backend is unavailable.
        synchronized(lock) {
            val ratings = latest.ratings.toMutableMap()
            val watched = latest.watchedShowIds.toMutableSet()
            val queue = readQueue(namespace)
            for (i in 0 until queue.length()) {
                val item = queue.optJSONObject(i) ?: continue
                when (item.optString("operation")) {
                    "rating" -> {
                        val type = item.optString("type")
                        val id = item.optString("id")
                        val score = item.optInt("score")
                        if (type in setOf("show", "match") && id.isNotBlank() && score in 1..5) ratings["$type:$id"] = score
                    }
                    "watched" -> {
                        val id = item.optString("id")
                        if (id.isNotBlank()) {
                            if (item.optBoolean("watched")) watched += id else watched -= id
                        }
                    }
                }
            }
            MemberActivitySnapshot(ratings, watched, queue.length()).also {
                writeRatings(namespace, it.ratings)
                writeWatched(namespace, it.watchedShowIds)
            }
        }
    }

    private suspend fun flushPending(deviceToken: String, namespace: String) {
        val url = "${NetworkApi.PPV_API}/api/tv/me/activity"
        val initial = synchronized(lock) { readQueue(namespace) }
        val operations = (0 until initial.length()).mapNotNull { initial.optJSONObject(it)?.let { item -> JSONObject(item.toString()) } }
        for (operation in operations) {
            try {
                when (operation.optString("operation")) {
                    "rating" -> api.post("$url/rating", JSONObject()
                        .put("type", operation.optString("type"))
                        .put("id", operation.optString("id"))
                        .put("score", operation.optInt("score")), deviceToken)
                    "watched" -> api.post("$url/watched", JSONObject()
                        .put("event_id", operation.optString("id"))
                        .put("watched", operation.optBoolean("watched")), deviceToken)
                    else -> Unit
                }
                removeQueueOperation(namespace, operation.optString("op_id"))
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                // Keep this and later operations queued for the next retry.
                break
            }
        }
    }

    private fun parseSnapshot(root: JSONObject): MemberActivitySnapshot {
        val ratings = mutableMapOf<String, Int>()
        val ratingObject = root.optJSONObject("ratings")
        if (ratingObject != null) {
            val keys = ratingObject.keys()
            while (keys.hasNext()) {
                val key = keys.next()
                val score = ratingObject.optInt(key, 0)
                val parts = key.split(':', limit = 2)
                if (parts.size == 2 && parts[0] in setOf("show", "match") &&
                    parts[1].isNotBlank() && score in 1..5
                ) ratings[key] = score
            }
        }
        val watched = mutableSetOf<String>()
        val array = root.optJSONArray("watched_show_ids")
        if (array != null) for (index in 0 until array.length()) {
            array.optString(index).takeIf(String::isNotBlank)?.let(watched::add)
        }
        return MemberActivitySnapshot(ratings, watched)
    }

    private fun enqueue(namespace: String, operation: JSONObject) {
        val queue = readQueue(namespace)
        val queueKey = operation.optString("queue_key")
        val kept = JSONArray()
        for (i in 0 until queue.length()) {
            val current = queue.optJSONObject(i) ?: continue
            if (current.optString("queue_key") != queueKey) kept.put(current)
        }
        kept.put(operation)
        prefs.edit().putString(queueKey(namespace), kept.toString()).commit()
    }

    private fun removeQueueOperation(namespace: String, opId: String) {
        if (opId.isBlank()) return
        synchronized(lock) {
            val queue = readQueue(namespace)
            val kept = JSONArray()
            for (i in 0 until queue.length()) {
                val item = queue.optJSONObject(i) ?: continue
                if (item.optString("op_id") != opId) kept.put(item)
            }
            prefs.edit().putString(queueKey(namespace), kept.toString()).commit()
        }
    }

    private fun readQueue(namespace: String): JSONArray = runCatching {
        JSONArray(prefs.getString(queueKey(namespace), "[]").orEmpty())
    }.getOrDefault(JSONArray())

    private fun readRatings(namespace: String): Map<String, Int> = runCatching {
        val json = JSONObject(prefs.getString(ratingsKey(namespace), "{}").orEmpty())
        val output = mutableMapOf<String, Int>()
        val keys = json.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            val score = json.optInt(key, 0)
            val parts = key.split(':', limit = 2)
            if (parts.size == 2 && parts[0] in setOf("show", "match") &&
                parts[1].isNotBlank() && score in 1..5
            ) output[key] = score
        }
        output.toMap()
    }.getOrDefault(emptyMap())

    private fun writeRatings(namespace: String, ratings: Map<String, Int>) {
        val json = JSONObject()
        ratings.forEach { (key, score) -> if (score in 1..5) json.put(key, score) }
        prefs.edit().putString(ratingsKey(namespace), json.toString()).commit()
    }

    private fun readWatched(namespace: String): Set<String> =
        prefs.getStringSet(watchedKey(namespace), emptySet()).orEmpty().toSet()

    private fun writeWatched(namespace: String, ids: Set<String>) {
        prefs.edit().putStringSet(watchedKey(namespace), ids.toSet()).commit()
    }

    private fun queueKey(namespace: String) = "pending_$namespace"
    private fun ratingsKey(namespace: String) = "ratings_$namespace"
    private fun watchedKey(namespace: String) = "watched_$namespace"
}
