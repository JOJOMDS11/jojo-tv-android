package com.jojo.tv.data

import org.json.JSONArray
import org.json.JSONObject

data class InboxMessage(
    val id: String,
    val title: String,
    val body: String,
    val kind: String,
    val createdAt: Long,
    val readAt: Long?,
)

data class InboxSnapshot(
    val messages: List<InboxMessage>,
    val unreadCount: Int,
)

data class MemberPreferencesSnapshot(
    val saved: Boolean,
    val companies: Set<String>,
    val shows: Set<String>,
)

/** One shared Oracle inbox for the paired member on the website and JOJO TV. */
class InboxRepository(
    private val api: NetworkApi = NetworkApi(),
) {
    private val baseUrl = "${NetworkApi.PPV_API}/api/tv/me"

    suspend fun load(deviceToken: String): InboxSnapshot {
        require(deviceToken.isNotBlank()) { "Conecte esta TV à sua conta JOJO." }
        val root = api.get("$baseUrl/messages", bearer = deviceToken)
        val rows = root.optJSONArray("messages") ?: JSONArray()
        val messages = buildList {
            for (index in 0 until rows.length()) {
                val item = rows.optJSONObject(index) ?: continue
                val readValue = item.opt("read_at")
                val readAt = when (readValue) {
                    null, JSONObject.NULL -> null
                    is Number -> readValue.toLong().takeIf { it > 0L }
                    else -> readValue.toString().toLongOrNull()?.takeIf { it > 0L }
                }
                add(
                    InboxMessage(
                        id = item.optString("id"),
                        title = item.optString("title", "Mensagem JOJO"),
                        body = item.optString("body"),
                        kind = item.optString("kind", "general"),
                        createdAt = item.optLong("created_at", 0L),
                        readAt = readAt,
                    )
                )
            }
        }
        return InboxSnapshot(messages, root.optInt("unread_count", 0).coerceAtLeast(0))
    }

    suspend fun markRead(deviceToken: String, ids: List<String> = emptyList(), all: Boolean = false): Int {
        require(deviceToken.isNotBlank()) { "Conecte esta TV à sua conta JOJO." }
        val body = JSONObject().put("mark_all", all).put("ids", JSONArray(ids))
        val root = api.post("$baseUrl/messages/read", body, bearer = deviceToken)
        return root.optInt("unread_count", 0).coerceAtLeast(0)
    }

    suspend fun loadPreferences(deviceToken: String): MemberPreferencesSnapshot {
        require(deviceToken.isNotBlank()) { "Conecte esta TV à sua conta JOJO." }
        val root = api.get("$baseUrl/preferences", bearer = deviceToken)
        return MemberPreferencesSnapshot(
            saved = root.optBoolean("saved", false),
            companies = readCodes(root.optJSONArray("companies")),
            shows = readCodes(root.optJSONArray("shows")),
        )
    }

    suspend fun savePreferences(
        deviceToken: String,
        companies: Set<String>,
        shows: Set<String> = emptySet(),
    ): MemberPreferencesSnapshot {
        require(deviceToken.isNotBlank()) { "Conecte esta TV à sua conta JOJO." }
        val body = JSONObject()
            .put("companies", JSONArray(companies.map(::normalizeCode).filter(String::isNotBlank).distinct()))
            .put("shows", JSONArray(shows.map(::normalizeCode).filter(String::isNotBlank).distinct()))
        val root = api.post("$baseUrl/preferences", body, bearer = deviceToken)
        return MemberPreferencesSnapshot(
            saved = true,
            companies = readCodes(root.optJSONArray("companies")),
            shows = readCodes(root.optJSONArray("shows")),
        )
    }

    private fun readCodes(values: JSONArray?): Set<String> = buildSet {
        if (values == null) return@buildSet
        for (index in 0 until values.length()) {
            normalizeCode(values.optString(index)).takeIf(String::isNotBlank)?.let(::add)
        }
    }

    private fun normalizeCode(value: String): String =
        value.trim().lowercase().replace(Regex("[^a-z0-9_-]"), "").take(40)
}
