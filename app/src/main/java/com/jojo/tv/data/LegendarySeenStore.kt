package com.jojo.tv.data

import android.content.Context

/**
 * Guarda no aparelho quando cada luta individual apareceu pela primeira vez, para ordenar as Novidades por
 * "mais recente adicionada" mesmo que o backend não informe a data de postagem.
 * Na primeira execução tudo vira "linha de base" (tempo 0); só o que aparecer depois sobe para o topo.
 */
class LegendarySeenStore(context: Context, namespace: String = "legacy") {
    private val prefsName = if (namespace == "legacy") {
        "jojo_tv_legendary_seen"
    } else {
        "jojo_tv_legendary_seen_$namespace"
    }
    private val prefs = context.getSharedPreferences(prefsName, Context.MODE_PRIVATE)

    fun watchedIds(): Set<String> = prefs.getStringSet("watched_ids", emptySet()).orEmpty().toSet()

    fun setWatched(id: String, watched: Boolean) {
        if (id.isBlank()) return
        val next = watchedIds().toMutableSet()
        if (watched) next += id else next -= id
        prefs.edit().putStringSet("watched_ids", next).commit()
    }

    /** Replaces the member-scoped cache with the latest account snapshot. */
    fun replaceWatchedIds(ids: Set<String>) {
        prefs.edit().putStringSet("watched_ids", ids.filter(String::isNotBlank).toSet()).commit()
    }

    fun stamp(rows: List<LegendaryMatch>): List<LegendaryMatch> {
        val initialized = prefs.getBoolean("initialized", false)
        val seen = LinkedHashMap<String, Long>()
        prefs.getString("seen", "").orEmpty().lineSequence().forEach { line ->
            val parts = line.split('|')
            if (parts.size == 2) parts[1].toLongOrNull()?.let { seen[parts[0]] = it }
        }
        val now = System.currentTimeMillis()
        var changed = !initialized
        val result = rows.map { row ->
            if (row.videoMatch == null) return@map row
            val known = seen[row.id]
            val firstSeen = when {
                known != null -> known
                initialized -> now.also { seen[row.id] = it; changed = true }
                else -> 0L.also { seen[row.id] = it }
            }
            // A data do backend, quando existe, vale mais que a data em que a TV viu pela primeira vez.
            if (row.addedAtMillis > 0L) row else row.copy(addedAtMillis = firstSeen)
        }
        if (changed) {
            prefs.edit()
                .putBoolean("initialized", true)
                .putString("seen", seen.entries.joinToString("\n") { it.key + "|" + it.value })
                .apply()
        }
        return result
    }
}
