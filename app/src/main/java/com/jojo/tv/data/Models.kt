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
    /** Página do vídeo no Bilibili (bilibili.tv), quando o catálogo tem uma fonte desse tipo. */
    val bilibiliUrl: String = "",
    /** Momento em que a entrada foi aprovada/adicionada ao acervo, independente da data do show. */
    val addedAtMillis: Long = 0L,
    /** Fontes reais cadastradas para este evento; o tipo do player é decidido internamente pelo app. */
    val sources: List<LibraryVideoSource> = emptyList(),
    val venue: String = "",
    val location: String = "",
    val officialUrl: String = "",
)

data class ScheduledLiveEvent(
    val id: String,
    val company: String,
    val title: String,
    val show: String,
    val date: String,
    val startsAt: String,
    val endsAt: String = "",
    val timezone: String = "",
    val localStart: String = "",
    val brtStart: String = "",
    val venue: String = "",
    val location: String = "",
    val officialUrl: String = "",
    val status: String = "",
    val posterUrl: String = "",
    val description: String = "",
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
    val billingType: String = "",
    val eventType: String = "",
    val eventKind: String = "",
    val featured: Boolean = false,
    val archivedAt: String = "",
    val watchEndedAt: String = "",
    val accessCloseAt: String = "",
)

data class FightCardMatch(
    val title: String,
    val participants: String = "",
    val stipulation: String = "",
    /** Só preenchido quando a luta tem uma fonte própria vinculada (não o vídeo do show inteiro). */
    val sources: List<LibraryVideoSource> = emptyList(),
    val id: String = "",
    /** Segundo de início quando a luta usa um trecho do vídeo do show. */
    val startSec: Int = 0,
    /** Notas da curadoria WON/CAGEMATCH, quando a luta também tem avaliação pública. */
    val stars: Double? = null,
    val cage: Double? = null,
    val cageVotes: Int = 0,
)

data class LibraryVideoSource(
    val id: String,
    val provider: String,
    val label: String,
    val url: String,
    /** mp4/file/hls/dash usam Media3; iframe abre no WebView controlado da JOJO TV. */
    val playbackType: String,
    val allowedHosts: Set<String> = emptySet(),
    /** Miniatura fornecida pela própria fonte, usada quando o catálogo não tem pôster do evento. */
    val thumbnail: String = "",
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

private fun localDayKey(millis: Long): String =
    java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.ROOT).format(java.util.Date(millis))

/** Dia do evento (yyyy-MM-dd) no fuso do aparelho, ou vazio se a API não informou data. */
fun PpvProduct.eventDayKey(): String {
    val start = parsePpvTimestamp(eventStartsAt.ifBlank { if (eventDate.contains('T')) eventDate else "" })
    if (start != null) return localDayKey(start)
    return eventDate.trim().take(10).takeIf { it.matches(Regex("\\d{4}-\\d{2}-\\d{2}")) }.orEmpty()
}

/** True se o evento já começou (ou terminou). Data sem horário só conta como "já foi" depois que o dia acabou. */
fun PpvProduct.hasStartedAt(nowMillis: Long): Boolean {
    if (isLiveAt(nowMillis) || hasEndedAt(nowMillis)) return true
    val start = parsePpvTimestamp(eventStartsAt)
    if (start != null) return nowMillis >= start
    val day = eventDayKey()
    if (day.isBlank()) return true
    return day < localDayKey(nowMillis)
}

fun PpvProduct.hasEndedAt(nowMillis: Long): Boolean = parsePpvTimestamp(eventEndsAt)?.let { nowMillis > it } ?: false

/** Aba AO VIVO: no ar agora, ou marcado para hoje (ou virando a madrugada com Watch ligado) e ainda não encerrado. */
fun PpvProduct.isOnAirOrToday(nowMillis: Long): Boolean {
    if (isLiveAt(nowMillis)) return true
    if (hasEndedAt(nowMillis)) return false
    val day = eventDayKey()
    if (day.isBlank()) return false
    return day == localDayKey(nowMillis) || (watchEnabled && day == localDayKey(nowMillis - 24L * 3600L * 1000L))
}

internal fun parsePpvTimestamp(raw: String): Long? {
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

/**
 * Horário de início. Se o feed só traz o horário local (ex.: Collision "local_start": "18:00" em America/Chicago
 * e "brt_start": "21:00"), calcula a partir deles em vez de tratar o show como sem horário.
 */
fun ScheduledLiveEvent.startsAtMillis(): Long? {
    parsePpvTimestamp(startsAt)?.let { return it }
    val day = date.take(10)
    if (!day.matches(Regex("\\d{4}-\\d{2}-\\d{2}"))) return null
    fun at(time: String, zoneId: String): Long? {
        val clock = time.trim().take(5)
        if (!clock.matches(Regex("\\d{1,2}:\\d{2}"))) return null
        return try {
            val format = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.ROOT)
            format.timeZone = TimeZone.getTimeZone(zoneId)
            format.isLenient = false
            format.parse(day + " " + clock.padStart(5, '0'))?.time
        } catch (_: Exception) { null }
    }
    return at(brtStart, "America/Sao_Paulo") ?: at(localStart, timezone.ifBlank { "America/Sao_Paulo" })
}

fun ScheduledLiveEvent.isLiveAt(nowMillis: Long): Boolean {
    val start = startsAtMillis() ?: return false
    val end = parsePpvTimestamp(endsAt) ?: (start + 4L * 60L * 60L * 1000L)
    return nowMillis in start..end
}

/** Mantém no AO VIVO os eventos de hoje, mesmo que não exista produto/checkout na loja. */
fun ScheduledLiveEvent.isTodayOrActive(nowMillis: Long): Boolean {
    val start = startsAtMillis()
    if (start != null) {
        val end = parsePpvTimestamp(endsAt) ?: (start + 4L * 60L * 60L * 1000L)
        return localDayKey(start) == localDayKey(nowMillis) && nowMillis <= end
    }
    return date.take(10) == localDayKey(nowMillis)
}

fun ScheduledLiveEvent.displayStartTime(): String {
    val start = startsAtMillis() ?: return brtStart.ifBlank { localStart }
    return SimpleDateFormat("HH:mm", Locale.getDefault()).format(java.util.Date(start))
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
    val eventId: String = "",
    val startPositionMillis: Long = 0L,
    val company: String = "",
    val eventDate: String = "",
    val matchId: String = "",
    val matchTitle: String = "",
    /** "jojo" usa a camada de controle unificada; "provider" deixa o controle original do site. */
    val playerMode: String = "jojo",
)

data class ApiResult<T>(val value: T? = null, val error: String? = null) {
    val isSuccess: Boolean get() = value != null && error == null
}


/** Uma linha da lista "Lutas lendárias" exibida no site JOJO Library. */
data class LegendaryMatch(
    val id: String,
    val company: String,
    val date: String,
    val title: String,
    val label: String,
    val stars: Double? = null,
    val cage: Double? = null,
    val cageVotes: Int = 0,
    val cageSource: String = "",
    val wonSource: String = "",
    val photoUrl: String = "",
    val photoSource: String = "",
    val credit: String = "",
    val license: String = "",
    val eventId: String = "",
    val videoMatch: LibraryVideoSource? = null,
    val videoShow: LibraryVideoSource? = null,
    val watched: Boolean = false,
    val externalOnly: Boolean = false,
    /** Quando a luta/vídeo foi adicionada ao acervo (backend ou, na falta dele, a 1ª vez que a TV a viu). */
    val addedAtMillis: Long = 0L,
    /** Luta individual vinda de /api/tv/matches: vale mesmo sem nota WON/CAGEMATCH. */
    val individual: Boolean = false,
    /** Segundo em que a luta começa quando usa o vídeo de um evento inteiro. */
    val startSec: Int = 0,
)
