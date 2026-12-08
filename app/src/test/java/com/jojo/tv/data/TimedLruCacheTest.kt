package com.jojo.tv.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TimedLruCacheTest {
    @Test
    fun expiresEntriesAtTheTtlBoundary() {
        var now = 1_000L
        val cache = TimedLruCache<String, String>(maxEntries = 2, ttlMillis = 100L) { now }

        cache.put("feed", "v1")
        now = 1_099L
        assertEquals("v1", cache.get("feed"))

        now = 1_100L
        assertNull(cache.get("feed"))
    }

    @Test
    fun evictsLeastRecentlyUsedEntryWhenFull() {
        val cache = TimedLruCache<Int, String>(maxEntries = 2, ttlMillis = 10_000L)

        cache.put(1, "one")
        cache.put(2, "two")
        assertEquals("one", cache.get(1))
        cache.put(3, "three")

        assertEquals("one", cache.get(1))
        assertNull(cache.get(2))
        assertEquals("three", cache.get(3))
    }

    @Test
    fun clearInvalidatesEveryEntry() {
        val cache = TimedLruCache<String, String>(maxEntries = 3, ttlMillis = 10_000L)
        cache.put("library", "events")
        cache.put("schedule", "today")

        cache.clear()

        assertEquals(0, cache.size())
        assertNull(cache.get("library"))
        assertNull(cache.get("schedule"))
    }
}
