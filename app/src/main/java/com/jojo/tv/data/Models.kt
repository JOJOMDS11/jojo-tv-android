package com.jojo.tv.data

import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

data class LibraryEvent(
    val id: String,
    val company: String,
    val title: String,
    val date: String,
    val year: Int,
    val thumbnail: String,
    val description: String,
    val durationSeconds: Double,
    val publicPlaybackUrl: String = "",
    val publicPlaybackType: String = "",
    val hasExternalSources: Boolean = false,
    val show: String = "",
    val isPpv: Boolean = false,
    val brand: String = "",
    /** Card de lutas quando o catálogo da biblioteca o envia (mesmo formato do fight_card dos PPVs). */
    val fightCard: List<FightCardMatch> = emptyList(),
)

data class PpvProduct(
    val id: String,
    val eventId: String,
    val title: String,
    val company: String,
    val description: String,
    val posterUrl: String,
    val eventDate: String,
    val priceCents: Long,
    val watchEnabled: Boolean,
    val eventTime: String = "",
    val fightCard: List<FightCardMatch> = emptyList(),
    /** ISO-8601 timestamp supplied by JOJOVendas; date-only values are not enough to mark an event live. */
    val eventStartsAt: String = "",
    /** ISO-8601 event end timestamp supplied by JOJOVendas. */
    val eventEndsAt: String = "",
    /** Server-authoritative live flag; used when the backend already knows the PPV is on air. */
    val liveNow: Boolean = false,
)

data class FightCardMatch(
    val title: String,
    val participants: String = "",
    val stipulation: String = "",
)

/** True only when the server says this PPV is live or a complete start/end window contains now. */
fun PpvProduct.isLiveAt(nowMillis: Long): Boolean {
    if (liveNow) return true
    val startRaw = eventStartsAt.ifBlank {
        if (eventDate.contains('T')) eventDate
        else if (eventDate.matches(Regex("\\d{4}-\\d{2}-\\d{2}")) && eventTime.matches(Regex("\\d{2}:\\d{2}(:\\d{2})?"))) {
            "${eventDate}T${if (eventTime.length == 5) "$eventTime:00" else eventTime}"
        } else ""
    }
    val start = parsePpvTimestamp(startRaw) ?: return false
    val end = parsePpvTimestamp(eventEndsAt) ?: return false
    return nowMillis in start..end
}

private fun parsePpvTimestamp(raw: String): Long? {
    val source = raw.trim()
    if (source.isBlank() || source.matches(Regex("\\d{4}-\\d{2}-\\d{2}"))) return null

    // SimpleDateFormat's numeric timezone pattern works on the app's minSdk too.
    val normalized = source
        .replace(Regex("([+-]\\d{2}):(\\d{2})$"), "$1$2")
        .replace(Regex("Z$"), "+0000")
    val hasOffset = Regex("[+-]\\d{4}$").containsMatchIn(normalized)
    val patterns = listOf(
        "yyyy-MM-dd'T'HH:mm:ss.SSSZ",
        "yyyy-MM-dd'T'HH:mm:ssZ",
        "yyyy-MM-dd'T'HH:mmZ",
        "yyyy-MM-dd HH:mm:ssZ",
        "yyyy-MM-dd HH:mmZ",
        "yyyy-MM-dd'T'HH:mm:ss.SSS",
        "yyyy-MM-dd'T'HH:mm:ss",
        "yyyy-MM-dd HH:mm:ss",
    )
    for (pattern in patterns) {
        val parsed = runCatching {
            SimpleDateFormat(pattern, Locale.US).apply {
                isLenient = false
                timeZone = if (hasOffset) TimeZone.getTimeZone("UTC") else TimeZone.getTimeZone("America/Sao_Paulo")
            }.parse(normalized)?.time
        }.getOrNull()
        if (parsed != null) return parsed
    }
    return null
}

data class PairingStart(
    val pairId: String,
    val deviceSecret: String,
    val userCode: String,
    val connectUrl: String,
    val expiresInSeconds: Long,
)

data class PlaybackGrant(
    val title: String,
    val type: String,
    val url: String,
    val allowedHosts: Set<String> = emptySet(),
    val sessionToken: String = "",
)

data class ApiResult<T>(val value: T? = null, val error: String? = null) {
    val isSuccess: Boolean get() = value != null && error == null
}
