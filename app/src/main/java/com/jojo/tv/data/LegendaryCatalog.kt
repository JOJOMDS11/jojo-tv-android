package com.jojo.tv.data

import java.text.Normalizer
import java.util.Locale

/**
 * Mesma curadoria pública da seção "Lutas lendárias" da JOJO Library:
 * WON >= 4.25 ou CAGEMATCH >= 8.0. Os seeds são snapshots públicos consultados
 * em 2026-11-29; as linhas vivas vêm do Oracle.
 */
private val curatedLegendarySeeds = listOf(
    LegendaryMatch("cage:8470", "roh", "2017-05-12", "ROH/NJPW War Of The Worlds 2017 - Tag 3", "Jay White vs. Will Ospreay", 4.5, 8.62, 139, "https://www.cagematch.net/?id=111&nr=8470", "https://www.cagematch.net/?id=111&nr=8470", externalOnly = true),
    LegendaryMatch("cage:8034", "njpw", "2017-01-04", "Wrestle Kingdom 11", "Kazuchika Okada vs. Kenny Omega", 6.0, 9.80, 1683, "https://www.cagematch.net/?id=111&nr=8034", "https://www.cagematch.net/?id=111&nr=8034", eventId = "njpw:2017-01-04:ppv:wrestlekingdom112017", externalOnly = true),
    LegendaryMatch("cage:9450", "njpw", "2018-06-09", "Dominion 2018 in Osaka-jo Hall", "Kazuchika Okada vs. Kenny Omega", 7.0, 9.78, 1247, "https://www.cagematch.net/?id=111&nr=9450", "https://www.cagematch.net/?id=111&nr=9450", eventId = "njpw:2018-06-09:ppv:content", externalOnly = true),
    LegendaryMatch("cage:8320", "njpw", "2017-04-09", "Sakura Genesis 2017", "Katsuyori Shibata vs. Kazuchika Okada", 5.0, 9.77, 1196, "https://www.cagematch.net/?id=111&nr=8320", "https://www.cagematch.net/?id=111&nr=8320", externalOnly = true),
    LegendaryMatch("cage:66018", "njpw", "2023-01-04", "Wrestle Kingdom 17 — Night 1", "Kenny Omega vs. Will Ospreay", 6.25, 9.73, 1567, "https://www.cagematch.net/?id=111&nr=66018", "https://www.cagematch.net/?id=111&nr=66018", eventId = "njpw:2023-01-04:ppv:wrestlekingdom17night12023", externalOnly = true),
    LegendaryMatch("cage:23171", "nxt", "2020-10-29", "NXT UK #116", "Ilja Dragunov vs. WALTER", 5.0, 9.69, 1104, "https://www.cagematch.net/?id=111&nr=23171", "https://www.cagematch.net/?id=111&nr=23171", externalOnly = true),
    LegendaryMatch("cage:1773", "tna", "2005-09-11", "Unbreakable 2005", "AJ Styles vs. Christopher Daniels vs. Samoa Joe", 5.0, 9.67, 1027, "https://www.cagematch.net/?id=111&nr=1773", "https://www.cagematch.net/?id=111&nr=1773", eventId = "tna:2005-09-11:ppv:unbreakable", externalOnly = true),
    LegendaryMatch("cage:91333", "aew", "2024-04-21", "Dynasty 2024", "Bryan Danielson vs. Will Ospreay", 6.5, 9.66, 1587, "https://www.cagematch.net/?id=111&nr=91333", "https://www.cagematch.net/?id=111&nr=91333", eventId = "aew:2024-04-21:ppv", externalOnly = true),
    LegendaryMatch("cage:3546", "wwe", "2009-04-05", "WrestleMania 25", "Shawn Michaels vs. The Undertaker", 4.75, 9.63, 1404, "https://www.cagematch.net/?id=111&nr=3546", "https://www.cagematch.net/?id=111&nr=3546", eventId = "wwe:2009-04-05:ppv", externalOnly = true),
    LegendaryMatch("cage:1506", "roh", "2005-10-01", "Joe Vs. Kobashi", "Kenta Kobashi vs. Samoa Joe", 5.0, 9.67, 916, "https://www.cagematch.net/?id=111&nr=1506", "https://www.cagematch.net/?id=111&nr=1506", eventId = "roh:2005-10-01:ppv:joevskobashi", externalOnly = true),
    LegendaryMatch("cage:114246", "stardom", "2025-04-27", "All-Star Grand Queendom 2025", "Saya Kamitani vs. Tam Nakano", 5.25, 9.54, 592, "https://www.cagematch.net/?id=111&nr=114246", "https://www.cagematch.net/?id=111&nr=114246", externalOnly = true),
    LegendaryMatch("cage:114254", "stardom", "2025-04-27", "All-Star Grand Queendom 2025", "Sayaka Kurara vs. Thekla", null, 5.45, 142, "https://www.cagematch.net/?id=111&nr=114254", "", externalOnly = true),
    LegendaryMatch("cage:7101", "stardom", "2015-12-23", "Year-End Climax 2015", "Io Shirai vs. Meiko Satomura", null, 9.55, 270, "https://www.cagematch.net/?id=111&nr=7101", "", externalOnly = true),
)

private fun legendaryNorm(value: String): String =
    Normalizer.normalize(value, Normalizer.Form.NFKD)
        .replace(Regex("\\p{M}+"), "")
        .lowercase(Locale.ROOT)
        .replace(Regex("[^a-z0-9]+"), " ")
        .trim()

private fun legendaryCompany(value: String): String {
    val key = legendaryNorm(value)
    return when (key) {
        "wwf", "world wrestling entertainment" -> "wwe"
        "new japan pro wrestling" -> "njpw"
        "world wonder ring stardom" -> "stardom"
        "all elite wrestling" -> "aew"
        "ring of honor" -> "roh"
        "impact wrestling" -> "tna"
        else -> key
    }
}

private fun legendaryParticipantKey(value: String): String =
    value.split(Regex("\\s+(?:vs\\.?|v\\.?|versus)\\s+", RegexOption.IGNORE_CASE))
        .map(::legendaryNorm)
        .filter(String::isNotBlank)
        .sorted()
        .joinToString("|")

private fun legendaryTitleKey(value: String): String =
    legendaryNorm(value)
        .replace(Regex("^(?:(?:wwe|wwf|njpw|aew|tna|roh|stardom|nxt|wcw|ecw) )+"), "")
        .replace(Regex("\\b(?:tag|day|night|dia|noite) 0*(\\d+)\\b"), "day $1")
        .replace(Regex("\\b(?:19|20)\\d{2}\\b"), "")
        .replace(Regex("\\s+"), " ")
        .trim()

private fun sameLegendaryCompany(a: String, b: String): Boolean {
    val left = legendaryCompany(a)
    val right = legendaryCompany(b)
    if (left == right) return true
    val leftParts = left.split('/').map(::legendaryCompany)
    val rightParts = right.split('/').map(::legendaryCompany)
    return leftParts.any { it in rightParts } ||
        (leftParts.contains("nxt") && rightParts.contains("wwe") && "nxt" in legendaryNorm(a))
}

fun mergeLegendaryRatings(
    existing: List<LegendaryMatch>,
    additions: List<LegendaryMatch>,
): List<LegendaryMatch> {
    val output = existing.map { it.copy() }.toMutableList()
    for (candidate in additions) {
        val participant = legendaryParticipantKey(candidate.label)
        if (participant.isBlank()) {
            if (output.none { it.id == candidate.id }) output += candidate
            continue
        }
        val hits = output.filter {
            it.date == candidate.date &&
                legendaryParticipantKey(it.label) == participant &&
                sameLegendaryCompany(it.company, candidate.company)
        }
        val title = legendaryTitleKey(candidate.title)
        val exact = hits.filter { legendaryTitleKey(it.title) == title }
        if (exact.size == 1) {
            val old = exact.single()
            val index = output.indexOfFirst { it.id == old.id }
            if (index >= 0) {
                output[index] = old.copy(
                    eventId = old.eventId.ifBlank { candidate.eventId },
                    stars = old.stars ?: candidate.stars,
                    cage = candidate.cage ?: old.cage,
                    cageVotes = if (candidate.cage != null) candidate.cageVotes else old.cageVotes,
                    cageSource = candidate.cageSource.ifBlank { old.cageSource },
                    wonSource = candidate.wonSource.ifBlank { old.wonSource },
                    photoUrl = old.photoUrl.ifBlank { candidate.photoUrl },
                    photoSource = old.photoSource.ifBlank { candidate.photoSource },
                    credit = old.credit.ifBlank { candidate.credit },
                    license = old.license.ifBlank { candidate.license },
                    videoMatch = old.videoMatch ?: candidate.videoMatch,
                    videoShow = old.videoShow ?: candidate.videoShow,
                    watched = old.watched || candidate.watched,
                    externalOnly = old.externalOnly && candidate.externalOnly,
                    addedAtMillis = maxOf(old.addedAtMillis, candidate.addedAtMillis),
                )
            }
        } else if (exact.isEmpty() && output.none { it.id == candidate.id }) {
            output += candidate
        }
        // Ambiguous identity: don't merge or attach to an arbitrary match.
    }
    return output
}

fun curatedLegendaryRows(): List<LegendaryMatch> = curatedLegendarySeeds.map { it.copy() }

fun filterLegendaryRows(
    rows: List<LegendaryMatch>,
    company: String = "TODAS",
    year: Int = 0,
    source: String = "TODAS",
): List<LegendaryMatch> = rows.filter { row ->
    val won = (row.stars ?: 0.0) >= 4.25
    val cage = (row.cage ?: 0.0) >= 8.0
    val passesRating = row.individual || won || cage
    val passesSource = when (source) {
        "WON" -> won
        "CAGEMATCH" -> cage
        "AMBAS" -> won && cage
        else -> true
    }
    val passesCompany = company == "TODAS" || legendaryCompany(row.company) == legendaryCompany(company) ||
        row.company.split('/').any { legendaryCompany(it) == legendaryCompany(company) }
    val passesYear = year == 0 || row.date.take(4).toIntOrNull() == year
    passesRating && passesSource && passesCompany && passesYear
}
