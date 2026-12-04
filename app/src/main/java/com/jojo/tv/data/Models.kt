package com.jojo.tv.data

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
)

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
