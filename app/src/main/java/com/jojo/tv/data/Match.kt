package com.jojo.tv.data

/**
 * Luta individual como entidade PRÓPRIA da JOJO TV: não depende de LibraryEvent.
 * Cenário A: a luta tem vídeo próprio (sources.first() é a luta).
 * Cenário B: a luta usa o vídeo de um evento; [eventSource] = true e [startSec] marca onde ela começa.
 * [id] é estável (id do backend ou hash de empresa|data|evento|ordem|participantes), nunca só o título.
 */
data class Match(
    val id: String,
    val eventId: String = "",
    val title: String,
    val company: String,
    val date: String = "",
    val year: Int = 0,
    val thumbnail: String = "",
    val description: String = "",
    val matchOrder: Int = 0,
    val stipulation: String = "",
    val status: String = "",
    val winner: String = "",
    val participants: List<String> = emptyList(),
    val sources: List<LibraryVideoSource> = emptyList(),
    val startSec: Int = 0,
    val eventSource: Boolean = false,
    val addedAtMillis: Long = 0L,
) {
    val label: String get() = participants.joinToString(" vs ").ifBlank { title }
}

/** Ponte para as telas que já listam lutas (Lendárias, Acervo, Novidades), sem exigir nota WON/CAGEMATCH. */
fun Match.toLegendaryMatch(): LegendaryMatch {
    val source = sources.firstOrNull()
    val fromEvent = eventSource || startSec > 0
    return LegendaryMatch(
        id = id,
        company = company,
        date = date,
        title = title.ifBlank { label },
        label = label,
        photoUrl = thumbnail,
        eventId = eventId,
        videoMatch = if (fromEvent) null else source,
        videoShow = if (fromEvent) source else null,
        addedAtMillis = addedAtMillis,
        individual = true,
        startSec = startSec,
    )
}

/** Luta como item do card de um evento (aparece nos detalhes do show vinculado). */
fun Match.toFightCardMatch(): FightCardMatch =
    FightCardMatch(
        title = title.ifBlank { label },
        participants = label,
        stipulation = stipulation,
        sources = if (eventSource || startSec > 0) emptyList() else sources,
        id = id,
        startSec = startSec,
    )
