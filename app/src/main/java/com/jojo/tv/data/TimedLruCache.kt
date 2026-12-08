package com.jojo.tv.data

import java.util.LinkedHashMap

/**
 * Small, synchronized in-memory LRU cache with a time-to-live.
 * Values are immutable snapshots owned by the caller; the cache never mutates them.
 */
internal class TimedLruCache<K : Any, V : Any>(
    private val maxEntries: Int,
    private val ttlMillis: Long,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    init {
        require(maxEntries > 0) { "maxEntries must be positive" }
        require(ttlMillis > 0L) { "ttlMillis must be positive" }
    }

    private data class Entry<V : Any>(val value: V, val storedAtMillis: Long)

    private val entries = object : LinkedHashMap<K, Entry<V>>(maxEntries, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<K, Entry<V>>?): Boolean =
            size > maxEntries
    }

    @Synchronized
    fun get(key: K): V? {
        val entry = entries[key] ?: return null
        val age = clock() - entry.storedAtMillis
        if (age < 0L || age >= ttlMillis) {
            entries.remove(key)
            return null
        }
        return entry.value
    }

    @Synchronized
    fun put(key: K, value: V) {
        entries[key] = Entry(value, clock())
    }

    @Synchronized
    fun clear() {
        entries.clear()
    }

    @Synchronized
    fun size(): Int = entries.size
}
