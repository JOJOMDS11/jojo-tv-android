package com.jojo.tv.ui

import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.graphics.Bitmap
import android.os.Build
import android.net.Uri
import android.graphics.Color as AndroidColor
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.viewinterop.AndroidView
import coil3.compose.AsyncImage
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import com.jojo.tv.data.AppUpdate
import com.jojo.tv.data.AppUpdater
import com.jojo.tv.data.FightCardMatch
import com.jojo.tv.data.Match
import com.jojo.tv.data.toFightCardMatch
import com.jojo.tv.data.LegendarySeenStore
import com.jojo.tv.data.MemberActivityRepository
import com.jojo.tv.data.InboxRepository
import com.jojo.tv.data.InboxMessage
import com.jojo.tv.data.eventDayKey
import com.jojo.tv.data.hasStartedAt
import com.jojo.tv.data.hasEndedAt
import com.jojo.tv.data.isOnAirOrToday
import com.jojo.tv.data.ApiException
import com.jojo.tv.data.LibraryEvent
import com.jojo.tv.data.LegendaryMatch
import com.jojo.tv.data.filterLegendaryRows
import com.jojo.tv.data.LibraryVideoSource
import com.jojo.tv.data.LibraryRepository
import com.jojo.tv.data.NetworkApi
import com.jojo.tv.data.PairingRepository
import com.jojo.tv.data.PairingStart
import com.jojo.tv.data.PlaybackGrant
import com.jojo.tv.data.PpvProduct
import com.jojo.tv.data.ScheduledLiveEvent
import com.jojo.tv.data.TokenVault
import com.jojo.tv.data.displayStartTime
import com.jojo.tv.data.isLiveAt
import com.jojo.tv.data.isTodayOrActive
import com.jojo.tv.data.startsAtMillis
import com.jojo.tv.data.parsePpvTimestamp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.withContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.io.File
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.TimeZone
import java.util.Locale
import org.json.JSONObject

private val Ink = Color(0xFF080812)
private val Panel = Color(0xFF151426)
private val Panel2 = Color(0xFF201A32)
private val Magenta = Color(0xFFE72ABF)
private val Cyan = Color(0xFF26D8E8)
private val Muted = Color(0xFFB8B2C8)
private val White = Color(0xFFF8F5FF)
private val Gold = Color(0xFFE9C349)

private val CatalogCompanies = listOf("WWE", "WCW", "ECW", "TNA", "ROH", "NJPW", "NXT", "AEW", "LUCHA", "STARDOM")

private enum class UpdatePhase { IDLE, DOWNLOADING, NEEDS_PERMISSION, INSTALLING, ERROR }

/** Converte falhas operacionais em Result sem engolir o cancelamento de uma tela/atividade. */
private suspend fun <T> safeJojoLoad(block: suspend () -> T): Result<T> = try {
    Result.success(block())
} catch (cancelled: CancellationException) {
    throw cancelled
} catch (error: Exception) {
    Result.failure(error)
}

/** Uma linha da aba AO VIVO: o PPV, se esta conta já comprou e se está realmente no ar. */
private data class LiveEntry(val product: PpvProduct, val owned: Boolean, val onAir: Boolean)

private data class PendingSourceSelection(
    val event: LibraryEvent,
    val title: String,
    val subtitle: String,
    val sources: List<LibraryVideoSource>,
    val startMillis: Long = 0L,
    val matchId: String = "",
    val matchTitle: String = "",
)

private data class PendingPlayerChoice(
    val event: LibraryEvent,
    val source: LibraryVideoSource,
    val title: String,
    val startMillis: Long = 0L,
    val matchId: String = "",
    val matchTitle: String = "",
)

private data class PendingPlayerHelp(
    val event: LibraryEvent,
    val source: LibraryVideoSource,
    val title: String,
    val startMillis: Long = 0L,
    val matchId: String = "",
    val matchTitle: String = "",
    val playerMode: String = "jojo",
)

private data class PlayerTestCase(
    val id: String,
    val provider: String,
    val title: String,
    val detail: String,
    val grant: PlaybackGrant,
)

private val PlayerTestCases = listOf(
    PlayerTestCase("native-mp4", "MEDIA3 · MP4", "Vídeo MP4 direto", "Big Buck Bunny · fluxo progressivo",
        PlaybackGrant("Teste MP4 · Sintel", "mp4", "https://media.w3.org/2010/05/sintel/trailer.mp4", eventId = "player-test-native-mp4")),
    PlayerTestCase("native-file", "MEDIA3 · FILE", "Arquivo genérico", "Mesmo fluxo de referência pelo caminho genérico do Media3",
        PlaybackGrant("Teste FILE · Big Buck Bunny", "file", "https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/720/Big_Buck_Bunny_720_10s_1MB.mp4", eventId = "player-test-native-file")),
    PlayerTestCase("native-hls", "MEDIA3 · HLS", "Playlist HLS", "Mux test stream · manifesto .m3u8",
        PlaybackGrant("Teste HLS · Mux", "hls", "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8", eventId = "player-test-native-hls")),
    PlayerTestCase("native-dash", "MEDIA3 · DASH", "Manifesto MPEG-DASH", "Shaka demo · manifesto .mpd",
        PlaybackGrant("Teste DASH · Shaka", "dash", "https://storage.googleapis.com/shaka-demo-assets/angel-one/dash.mpd", eventId = "player-test-native-dash")),
    PlayerTestCase("youtube", "YOUTUBE", "YouTube · player incorporado", "Vídeo de demonstração oficial do Google Developers",
        PlaybackGrant("Teste YouTube · IFrame", "iframe", "https://www.youtube-nocookie.com/embed/M7lc1UVf-VE?autoplay=1&mute=1&playsinline=1",
            setOf("youtube-nocookie.com", "www.youtube-nocookie.com", "youtube.com", "www.youtube.com", "m.youtube.com"), eventId = "player-test-youtube")),
    PlayerTestCase("okru", "OK.RU", "OK.ru · vídeo incorporado", "Link público de demonstração · controles e qualidade",
        PlaybackGrant("Teste OK.ru", "iframe", "https://ok.ru/videoembed/8744642677376?nochat=1",
            setOf("ok.ru", "www.ok.ru", "m.ok.ru"), eventId = "player-test-okru")),
    PlayerTestCase("bilibili-tv", "BILIBILI TV", "Bilibili TV · player web", "Vídeo público de demonstração da versão TV",
        PlaybackGrant("Teste Bilibili TV", "iframe", "https://www.bilibili.tv/en/video/4800674297027584?autoplay=1",
            setOf("bilibili.tv", "www.bilibili.tv", "m.bilibili.tv"), eventId = "player-test-bilibili-tv")),
    PlayerTestCase("dailymotion", "DAILYMOTION", "Dailymotion · embed", "Vídeo usado na documentação oficial de embed",
        PlaybackGrant("Teste Dailymotion", "iframe", "https://www.dailymotion.com/embed/video/x7tgad0?autoplay=1&mute=1",
            setOf("dailymotion.com", "www.dailymotion.com", "geo.dailymotion.com", "dai.ly"), eventId = "player-test-dailymotion")),
    PlayerTestCase("vk-video", "VK VIDEO", "VK Video · iframe", "Exemplo de embed publicado em documentação universitária",
        PlaybackGrant("Teste VK Video", "iframe", "https://vkvideo.ru/video_ext.php?oid=-17791956&id=456240206&hash=84933b06c88f922f&hd=3&autoplay=1&mute=1",
            setOf("vkvideo.ru", "www.vkvideo.ru", "vk.com", "www.vk.com", "vk.ru", "www.vk.ru"), eventId = "player-test-vk")),
    PlayerTestCase("youku", "YOUKU", "Youku · iframe", "Exemplo de URL player.youku.com/embed",
        PlaybackGrant("Teste Youku", "iframe", "https://player.youku.com/embed/XMzc0Mzg4NTE5Mg==?autoplay=1",
            setOf("v.youku.com", "player.youku.com"), eventId = "player-test-youku")),
    PlayerTestCase("archive", "INTERNET ARCHIVE", "Archive.org · player incorporado", "Big Buck Bunny · página embed do acervo",
        PlaybackGrant("Teste Internet Archive", "iframe", "https://archive.org/embed/BigBuckBunny_124",
            setOf("archive.org", "www.archive.org"), eventId = "player-test-archive")),
)

/** Aceita links HTTPS dos provedores suportados ou arquivos diretos MP4/HLS/DASH. */
private fun customPlayerTestCase(raw: String): PlayerTestCase? {
    val safe = raw.trim()
    val uri = runCatching { java.net.URI(safe) }.getOrNull() ?: return null
    if (!uri.scheme.equals("https", true) || uri.userInfo != null) return null
    val host = uri.host?.lowercase(Locale.ROOT).orEmpty()
    val path = uri.path.orEmpty()
    val lowerPath = path.lowercase(Locale.ROOT)
    val title = "Teste personalizado · $host"
    val grant = when {
        host == "youtube.com" || host.endsWith(".youtube.com") ||
            host == "youtube-nocookie.com" || host.endsWith(".youtube-nocookie.com") || host == "youtu.be" -> {
            val id = Regex("(?:youtu\\.be/|youtube(?:-nocookie)?\\.com/(?:embed/|shorts/|live/|watch\\?.*v=))([A-Za-z0-9_-]{11})")
                .find(safe)?.groupValues?.getOrNull(1) ?: return null
            PlaybackGrant(title, "iframe", "https://www.youtube-nocookie.com/embed/$id?autoplay=1&mute=1&playsinline=1",
                setOf("youtube-nocookie.com", "www.youtube-nocookie.com", "youtube.com", "www.youtube.com", "m.youtube.com"), eventId = "player-test-custom")
        }
        host == "ok.ru" || host.endsWith(".ok.ru") -> {
            val id = Regex("/video(?:embed)?/(\\d{8,20})").find(path)?.groupValues?.getOrNull(1) ?: return null
            PlaybackGrant(title, "iframe", "https://ok.ru/videoembed/$id?nochat=1&autoplay=1",
                setOf("ok.ru", "www.ok.ru", "m.ok.ru"), eventId = "player-test-custom")
        }
        host == "bilibili.tv" || host.endsWith(".bilibili.tv") -> {
            if (!path.contains("/video/")) return null
            PlaybackGrant(title, "iframe", if (safe.contains("?")) "$safe&autoplay=1" else "$safe?autoplay=1", setOf("bilibili.tv", "www.bilibili.tv", "m.bilibili.tv"), eventId = "player-test-custom")
        }
        host == "dailymotion.com" || host.endsWith(".dailymotion.com") || host == "dai.ly" -> {
            val id = Regex("(?:video/|dai\\.ly/)([A-Za-z0-9]{5,40})").find(safe)?.groupValues?.getOrNull(1) ?: return null
            PlaybackGrant(title, "iframe", "https://www.dailymotion.com/embed/video/$id?autoplay=1&mute=1",
                setOf("dailymotion.com", "www.dailymotion.com", "geo.dailymotion.com", "dai.ly"), eventId = "player-test-custom")
        }
        host == "vk.com" || host.endsWith(".vk.com") || host == "vkvideo.ru" || host.endsWith(".vkvideo.ru") ||
            host == "vk.ru" || host.endsWith(".vk.ru") -> {
            if (!lowerPath.contains("video_ext.php")) return null
            PlaybackGrant(title, "iframe", if (safe.contains("?")) "$safe&autoplay=1&mute=1" else "$safe?autoplay=1&mute=1",
                setOf("vkvideo.ru", "www.vkvideo.ru", "vk.com", "www.vk.com", "vk.ru", "www.vk.ru"), eventId = "player-test-custom")
        }
        host == "v.youku.com" || host == "player.youku.com" -> {
            val id = Regex("(?:/embed/|/v_show/id_)([A-Za-z0-9=]+)").find(safe)?.groupValues?.getOrNull(1) ?: return null
            PlaybackGrant(title, "iframe", "https://player.youku.com/embed/$id?autoplay=1",
                setOf("v.youku.com", "player.youku.com"), eventId = "player-test-custom")
        }
        host == "archive.org" || host.endsWith(".archive.org") -> {
            val mediaType = when {
                lowerPath.endsWith(".m3u8") -> "hls"
                lowerPath.endsWith(".mpd") -> "dash"
                lowerPath.endsWith(".mp4") || lowerPath.endsWith(".m4v") -> "mp4"
                lowerPath.endsWith(".mkv") -> "file"
                lowerPath.startsWith("/embed/") || lowerPath.startsWith("/details/") -> "iframe"
                else -> return null
            }
            PlaybackGrant(title, mediaType, if (mediaType == "iframe") { if (safe.contains("?")) "$safe&autoplay=1" else "$safe?autoplay=1" } else safe, setOf("archive.org", "www.archive.org"), eventId = "player-test-custom")
        }
        lowerPath.endsWith(".m3u8") -> PlaybackGrant(title, "hls", safe, eventId = "player-test-custom")
        lowerPath.endsWith(".mpd") -> PlaybackGrant(title, "dash", safe, eventId = "player-test-custom")
        lowerPath.endsWith(".mp4") || lowerPath.endsWith(".m4v") -> PlaybackGrant(title, "mp4", safe, eventId = "player-test-custom")
        lowerPath.endsWith(".mkv") -> PlaybackGrant(title, "file", safe, eventId = "player-test-custom")
        else -> return null
    }
    return PlayerTestCase(
        id = "custom-" + safe.hashCode(),
        provider = host.uppercase(Locale.ROOT),
        title = "Link que você colou",
        detail = "Teste local do player; não é salvo no Acervo.",
        grant = grant,
    )
}

/** Catálogos antigos ainda podem trazer o arquivo principal ou o Bilibili em campos separados. */
private fun LibraryEvent.availableVideoSources(): List<LibraryVideoSource> = buildList {
    addAll(sources)
    if (publicPlaybackUrl.isNotBlank() && none { it.url == publicPlaybackUrl }) add(
        LibraryVideoSource("archive-legacy", "archive", "Internet Archive", publicPlaybackUrl, publicPlaybackType)
    )
    if (bilibiliUrl.isNotBlank() && none { it.url == bilibiliUrl }) add(
        LibraryVideoSource(
            "bilibili-legacy", "bilibili", "Bilibili", bilibiliUrl, "iframe",
            setOf("bilibili.tv", "www.bilibili.tv", "m.bilibili.tv"),
        )
    )
}

/** True only when the row can really open an isolated fight, not just the complete show. */
private fun LegendaryMatch.hasIndividualVideoPlayback(): Boolean =
    videoMatch != null || (
        startSec > 0 && videoShow?.let { source ->
            source.playbackType in setOf("mp4", "file", "hls", "dash") ||
                source.provider.equals("okru", ignoreCase = true)
        } == true
    )

private fun LegendaryMatch.toFightCardMatch(): FightCardMatch =
    FightCardMatch(
        title = label.ifBlank { title },
        participants = label,
        sources = listOfNotNull(videoMatch),
        id = id,
        startSec = if (videoMatch == null && hasIndividualVideoPlayback()) startSec else 0,
        stars = stars,
        cage = cage,
        cageVotes = cageVotes,
    )

private fun findLinkedPpvEvent(product: PpvProduct, events: List<LibraryEvent>): LibraryEvent? {
    if (product.eventId.isNotBlank()) {
        events.firstOrNull { it.id.equals(product.eventId, ignoreCase = true) }?.let { return it }
    }
    val companyEvents = events.filter { it.company.equals(product.company, ignoreCase = true) }
    val date = product.eventDate.take(10)
    val dated = if (date.matches(Regex("\\d{4}-\\d{2}-\\d{2}"))) {
        companyEvents.filter { it.date.take(10) == date }
    } else companyEvents
    val target = normalizeArtworkTitle(product.title)
    val exact = dated.filter { normalizeArtworkTitle(it.title) == target }
    if (exact.isNotEmpty()) return exact.maxByOrNull {
        (if (it.availableVideoSources().isNotEmpty()) 100 else 0) +
            it.fightCard.size * 2 + it.fightCard.count { match -> match.sources.isNotEmpty() }
    }
    val related = dated.filter {
        val title = normalizeArtworkTitle(it.title)
        title.length >= 6 && target.length >= 6 && (title.contains(target) || target.contains(title))
    }
    return related.singleOrNull()
}

private fun mergeLinkedFightCard(
    primary: List<FightCardMatch>,
    linked: List<FightCardMatch>,
): List<FightCardMatch> {
    if (primary.isEmpty()) return linked
    if (linked.isEmpty()) return primary
    return primary.map { match ->
        val other = linked.firstOrNull {
            match.id.isNotBlank() && !match.id.startsWith("fight-") &&
                it.id.equals(match.id, ignoreCase = true)
        } ?: linked.firstOrNull {
            normalizeArtworkTitle(it.title) == normalizeArtworkTitle(match.title) ||
                (match.participants.isNotBlank() &&
                    normalizeArtworkTitle(it.participants) == normalizeArtworkTitle(match.participants))
        }
        if (match.sources.isNotEmpty() || other?.sources.isNullOrEmpty()) match
        else match.copy(sources = other!!.sources)
    }
}

private const val AEW_WORLDS_END_ARTWORK =
    "https://s.yimg.com/lo/mysterio/api/e3f5a4126d4f4cc9cb066616d0f6999684f6444f8d85c76cfd4da4177711bb1f/lightyear_networkapi/resizefill_w1024_h576%3Bquality_80%3Bformat_webp/https%3A/media.zenfs.com/en/wrestle_zone_910/ce0067dfbf8b93443ce98f2b9c79d376.jpg"

private const val NXT_TLC_2026_ARTWORK =
    "https://www.wwe.com/f/styles/wwe_16_9_xl/public/2026/12/20261212_NXTTLC26_FC.jpg"

private fun readLegacyPersonalRatings(prefs: android.content.SharedPreferences): Map<String, Int> = runCatching {
    val json = JSONObject(prefs.getString("jojo_tv_personal_ratings_v1", "{}").orEmpty())
    val result = mutableMapOf<String, Int>()
    val keys = json.keys()
    while (keys.hasNext()) {
        val key = keys.next()
        val parts = key.split(':', limit = 2)
        val score = json.optInt(key, 0)
        if (parts.size == 2 && parts[0] in setOf("show", "match") &&
            parts[1].isNotBlank() && score in 1..5
        ) result[key] = score
    }
    result.toMap()
}.getOrDefault(emptyMap())

private fun writeLegacyPersonalRatings(
    prefs: android.content.SharedPreferences,
    ratings: Map<String, Int>,
) {
    val json = JSONObject()
    ratings.forEach { (key, score) -> if (score in 1..5) json.put(key, score) }
    prefs.edit().putString("jojo_tv_personal_ratings_v1", json.toString()).commit()
}

private enum class Destination { HOME, NEWS, LIBRARY, STORE, LIVE, EXPLORE, WATCH, MESSAGES, ACCOUNT, PREFERENCES, PLAYER_TESTS, PAIR, POST_PLAYBACK }

@Composable
fun JojoTvApp() {
    val context = LocalContext.current
    val repository = remember { LibraryRepository() }
    val pairingRepository = remember { PairingRepository() }
    val vault = remember { TokenVault(context) }
    val updater = remember { AppUpdater(context) }
    val tvPreferences = remember(context) { context.getSharedPreferences("jojo_tv_preferences", Context.MODE_PRIVATE) }
    val activityRepository = remember(context) { MemberActivityRepository(context) }
    val inboxRepository = remember { InboxRepository() }
    val scope = rememberCoroutineScope()
    val screenStateHolder = rememberSaveableStateHolder()

    var deviceToken by remember { mutableStateOf(vault.read()) }
    val memberNamespace = if (deviceToken.isNullOrBlank()) "legacy" else activityRepository.namespaceFor(deviceToken!!)
    val legacyLegendarySeen = remember(context) { LegendarySeenStore(context) }
    val legendarySeen = remember(memberNamespace) {
        if (memberNamespace == "legacy") legacyLegendarySeen else LegendarySeenStore(context, memberNamespace)
    }
    var destination by remember { mutableStateOf(if (deviceToken.isNullOrBlank()) Destination.PAIR else Destination.HOME) }
    var playbackReturnDestination by remember { mutableStateOf(Destination.HOME) }
    var messagesReturnDestination by remember { mutableStateOf(Destination.HOME) }
    var inboxMessages by remember { mutableStateOf<List<InboxMessage>>(emptyList()) }
    var inboxUnreadCount by remember { mutableStateOf(0) }
    var inboxLoading by remember { mutableStateOf(false) }
    var inboxError by remember { mutableStateOf("") }
    val libraryEvents = remember { mutableStateListOf<LibraryEvent>() }
    val liveScheduleEvents = remember { mutableStateListOf<ScheduledLiveEvent>() }
    val ppvProducts = remember { mutableStateListOf<PpvProduct>() }
    val ownedProducts = remember { mutableStateListOf<PpvProduct>() }
    var publicRefreshing by remember { mutableStateOf(false) }
    var libraryLoading by remember { mutableStateOf(true) }
    var ppvLoading by remember { mutableStateOf(true) }
    var scheduleLoading by remember { mutableStateOf(true) }
    var pairing by remember { mutableStateOf<PairingStart?>(null) }
    var pairingError by remember { mutableStateOf("") }
    var pairingLoading by remember { mutableStateOf(false) }
    var contentError by remember { mutableStateOf("") }
    var selectedCompany by remember { mutableStateOf("TODAS") }
    var selectedYear by remember { mutableStateOf(0) }
    var onlyPpv by remember { mutableStateOf(false) }
    var companyEvents by remember { mutableStateOf<List<LibraryEvent>>(emptyList()) }
    var companyLoading by remember { mutableStateOf(false) }
    var legendaryMatches by remember { mutableStateOf<List<LegendaryMatch>>(emptyList()) }
    var legendaryEvents by remember { mutableStateOf<Map<String, LibraryEvent>>(emptyMap()) }
    var legendaryLoading by remember { mutableStateOf(false) }
    var individualMatchesLoading by remember { mutableStateOf(false) }
    var legendaryProgress by remember { mutableStateOf("") }
    var legendaryError by remember { mutableStateOf("") }
    var legendaryRefreshKey by remember { mutableStateOf(0) }
    var legendaryLoadedToken by remember { mutableStateOf("") }
    var legendaryLoadedRefreshKey by remember { mutableStateOf(-1) }
    var showStoreQr by remember { mutableStateOf(false) }
    var selectedEvent by remember { mutableStateOf<LibraryEvent?>(null) }
    var selectedSourceSelection by remember { mutableStateOf<PendingSourceSelection?>(null) }
    var pendingPlayerHelp by remember { mutableStateOf<PendingPlayerHelp?>(null) }
    var pendingPlayerChoice by remember { mutableStateOf<PendingPlayerChoice?>(null) }
    var selectedScheduleEvent by remember { mutableStateOf<ScheduledLiveEvent?>(null) }
    var scheduleLookupEvents by remember { mutableStateOf<List<LibraryEvent>>(emptyList()) }
    var scheduleLookupLoading by remember { mutableStateOf(false) }
    var selectedProduct by remember { mutableStateOf<PpvProduct?>(null) }
    var checkoutUrl by remember { mutableStateOf("") }
    var busyMessage by remember { mutableStateOf("") }
    var playbackGrant by remember { mutableStateOf<PlaybackGrant?>(null) }
    var activePlayerTestId by remember { mutableStateOf<String?>(null) }
    var playerTestStatuses by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var jojoPlayerEnabled by remember {
        mutableStateOf(tvPreferences.getBoolean("jojo_player_experimental_enabled", false))
    }
    var postPlaybackGrant by remember { mutableStateOf<PlaybackGrant?>(null) }
    var postPlaybackEvent by remember { mutableStateOf<LibraryEvent?>(null) }
    var postPlaybackMessage by remember { mutableStateOf("") }
    var personalRatings by remember(memberNamespace) {
        mutableStateOf(
            if (deviceToken.isNullOrBlank()) readLegacyPersonalRatings(tvPreferences)
            else activityRepository.cachedRatings(deviceToken!!)
        )
    }
    var availableUpdate by remember { mutableStateOf<AppUpdate?>(null) }
    var updateBusy by remember { mutableStateOf(false) }
    var updateError by remember { mutableStateOf("") }
    var updatePhase by remember { mutableStateOf(UpdatePhase.IDLE) }
    var updateProgress by remember { mutableStateOf(0f) }
    var updateBytesLabel by remember { mutableStateOf("") }
    var downloadedApk by remember { mutableStateOf<File?>(null) }
    var updateCheckMessage by remember { mutableStateOf("") }
    var selectedBrand by remember { mutableStateOf("TODAS") }
    var selectedCardProduct by remember { mutableStateOf<PpvProduct?>(null) }
    var selectedCardProductEvent by remember { mutableStateOf<LibraryEvent?>(null) }
    var selectedCardProductLoading by remember { mutableStateOf(false) }
    var accountMessage by remember { mutableStateOf("") }
    var activitySyncMessage by remember { mutableStateOf("") }
    var activitySyncRevision by remember { mutableStateOf(0) }
    var disconnectConfirm by remember { mutableStateOf(false) }
    var exitConfirm by remember { mutableStateOf(false) }
    var selectedCardEvent by remember { mutableStateOf<LibraryEvent?>(null) }
    var individualMatches by remember { mutableStateOf<List<Match>>(emptyList()) }
    var individualMatchesError by remember { mutableStateOf("") }
    var newStoreCount by remember { mutableStateOf(0) }
    var watchedLegendaryIds by remember(memberNamespace) { mutableStateOf(legendarySeen.watchedIds()) }
    var playbackBusy by remember { mutableStateOf(false) }
    var searchQuery by remember { mutableStateOf("") }
    var fullCatalog by remember { mutableStateOf<List<LibraryEvent>>(emptyList()) }
    var fullCatalogLoading by remember { mutableStateOf(false) }
    var fullCatalogDone by remember { mutableStateOf(false) }
    var favoriteShows by remember { mutableStateOf<Set<String>>(emptySet()) }
    var favoriteCompanies by remember {
        mutableStateOf(
            tvPreferences.getString("favorite_companies", "WWE,AEW,NJPW,STARDOM")
                .orEmpty().split(',').map(String::trim).filter(String::isNotBlank).toSet()
        )
    }
    var nowMillis by remember { mutableStateOf(System.currentTimeMillis()) }
    var catalogRevision by remember { mutableStateOf(0) }
    var continueWatchingEvent by remember { mutableStateOf<LibraryEvent?>(null) }
    var continueWatchingPosition by remember { mutableStateOf(0L) }

    fun enrichPurchasedProducts(access: List<PpvProduct>): List<PpvProduct> = access.map { item ->
        val catalogueItem = ppvProducts.firstOrNull { candidate ->
            (item.eventId.isNotBlank() && candidate.eventId.equals(item.eventId, true)) ||
                candidate.id.equals(item.id, true)
        }
        if (catalogueItem == null) item else item.copy(
            posterUrl = item.posterUrl.ifBlank { catalogueItem.posterUrl },
            eventDate = item.eventDate.ifBlank { catalogueItem.eventDate },
            eventTime = item.eventTime.ifBlank { catalogueItem.eventTime },
            eventStartsAt = item.eventStartsAt.ifBlank { catalogueItem.eventStartsAt },
            eventEndsAt = item.eventEndsAt.ifBlank { catalogueItem.eventEndsAt },
            liveNow = item.liveNow || catalogueItem.liveNow,
            fightCard = item.fightCard.ifEmpty { catalogueItem.fightCard },
        )
    }

    fun toggleFavoriteCompany(company: String) {
        val next = if (company in favoriteCompanies) favoriteCompanies - company else favoriteCompanies + company
        favoriteCompanies = next
        tvPreferences.edit().putString("favorite_companies", next.sorted().joinToString(",")).apply()
        val token = deviceToken?.takeIf(String::isNotBlank) ?: return
        scope.launch {
            runCatching { inboxRepository.savePreferences(token, next, favoriteShows) }
                .onFailure { inboxError = "Não foi possível sincronizar os favoritos da conta: ${it.message.orEmpty()}" }
        }
    }

    suspend fun refreshInboxFor(token: String) {
        val snapshot = inboxRepository.load(token)
        if (deviceToken == token) {
            inboxMessages = snapshot.messages
            inboxUnreadCount = snapshot.unreadCount
            inboxError = ""
            inboxLoading = false
        }
    }

    fun refreshInbox() {
        val token = deviceToken?.takeIf(String::isNotBlank) ?: return
        scope.launch {
            inboxLoading = true
            try { refreshInboxFor(token) }
            catch (error: Exception) {
                inboxLoading = false
                inboxError = error.message ?: "Não foi possível carregar as mensagens."
            }
        }
    }

    fun markInboxMessageRead(messageId: String) {
        val token = deviceToken?.takeIf(String::isNotBlank) ?: return
        scope.launch {
            try {
                inboxRepository.markRead(token, listOf(messageId))
                refreshInboxFor(token)
            } catch (error: Exception) {
                inboxError = error.message ?: "Não foi possível marcar a mensagem como lida."
            }
        }
    }

    fun markAllInboxRead() {
        val token = deviceToken?.takeIf(String::isNotBlank) ?: return
        scope.launch {
            try {
                inboxRepository.markRead(token, all = true)
                refreshInboxFor(token)
            } catch (error: Exception) {
                inboxError = error.message ?: "Não foi possível atualizar as mensagens."
            }
        }
    }

    fun toggleJojoPlayer() {
        jojoPlayerEnabled = !jojoPlayerEnabled
        tvPreferences.edit().putBoolean("jojo_player_experimental_enabled", jojoPlayerEnabled).apply()
    }

    fun clearLocalAppCache(): String = runCatching {
        val cacheFiles = context.cacheDir.listFiles()?.toList().orEmpty()
        val externalFiles = context.externalCacheDir?.listFiles()?.toList().orEmpty()
        val failed = (cacheFiles + externalFiles).distinctBy { file -> file.absolutePath }
            .filterNot { file -> file.deleteRecursively() }
        context.cacheDir.mkdirs()
        context.externalCacheDir?.mkdirs()
        if (failed.isEmpty()) {
            "Cache temporário limpo. Login, pareamento, avaliações e progresso foram preservados."
        } else {
            "Cache limpo parcialmente; ${failed.size} arquivo(s) temporário(s) estavam em uso. Login e progresso foram preservados."
        }
    }.getOrElse { "Não foi possível limpar o cache: ${it.message ?: "erro local"}" }

    suspend fun syncMemberActivity(token: String) {
        val snapshot = activityRepository.synchronize(
            deviceToken = token,
            legacyRatings = readLegacyPersonalRatings(tvPreferences),
            legacyWatchedShowIds = legacyLegendarySeen.watchedIds(),
        )
        if (deviceToken == token) {
            personalRatings = snapshot.ratings
            legendarySeen.replaceWatchedIds(snapshot.watchedShowIds)
            watchedLegendaryIds = snapshot.watchedShowIds
            activitySyncMessage = if (snapshot.pendingCount == 0) {
                "Já vi e avaliações sincronizados com a conta JOJO Library."
            } else {
                "${snapshot.pendingCount} alteração(ões) salva(s) nesta TV aguardando envio à conta JOJO Library."
            }
        }
    }

    fun savePersonalRating(key: String, score: Int) {
        if (key.isBlank() || score !in 1..5) return
        val next = personalRatings + (key to score)
        personalRatings = next
        val token = deviceToken
        if (token.isNullOrBlank()) {
            writeLegacyPersonalRatings(tvPreferences, next)
        } else {
            activityRepository.recordRating(token, key, score)
            activitySyncMessage = "Nota salva nesta TV. Sincronizando com a conta…"
            activitySyncRevision += 1
        }
    }

    fun setLegendaryWatched(id: String, watched: Boolean) {
        if (id.isBlank()) return
        legendarySeen.setWatched(id, watched)
        watchedLegendaryIds = legendarySeen.watchedIds()
        val token = deviceToken
        if (token.isNullOrBlank()) {
            legacyLegendarySeen.setWatched(id, watched)
        } else {
            activityRepository.recordWatched(token, id, watched)
            activitySyncMessage = "Status Já vi salvo nesta TV. Sincronizando com a conta…"
            activitySyncRevision += 1
        }
    }

    fun refreshStoreBadge(products: List<PpvProduct>) {
        val currentIds = products.map { it.id }.filter(String::isNotBlank).toSet()
        val previouslySeen = tvPreferences.getStringSet("store_seen_product_ids", emptySet()).orEmpty()
        newStoreCount = currentIds.count { it !in previouslySeen }
    }

    fun markStoreSeen() {
        val seen = tvPreferences.getStringSet("store_seen_product_ids", emptySet()).orEmpty().toMutableSet()
        seen += ppvProducts.map { it.id }.filter(String::isNotBlank)
        tvPreferences.edit().putStringSet("store_seen_product_ids", seen).apply()
        newStoreCount = 0
    }

    fun openStore() {
        markStoreSeen()
        destination = Destination.STORE
    }

    fun requestEventSources(event: LibraryEvent) {
        val sources = event.availableVideoSources()
        if (sources.isEmpty()) {
            busyMessage = "Este evento ainda não tem uma fonte de vídeo cadastrada."
            return
        }
        selectedEvent = null
        selectedScheduleEvent = null
        selectedCardEvent = null
        selectedSourceSelection = PendingSourceSelection(
            event = event,
            title = event.title,
            subtitle = "${event.company} · ${event.date}",
            sources = sources,
        )
    }

    fun requestFightSources(event: LibraryEvent, match: FightCardMatch) {
        val solo = match.sources.isNotEmpty()
        val sources = if (solo) match.sources else event.availableVideoSources()
        if (sources.isEmpty()) {
            busyMessage = "Esta luta não tem uma fonte própria nem um vídeo do show vinculado."
            return
        }
        val startMillis = if (solo) 0L else match.startSec.coerceAtLeast(0) * 1000L
        val playbackTitle = when {
            solo -> match.title
            match.startSec > 0 -> "${match.title} · trecho do show"
            else -> "${match.title} · show completo"
        }
        selectedEvent = null
        selectedCardEvent = null
        selectedCardProduct = null
        selectedCardProductEvent = null
        selectedCardProductLoading = false
        selectedScheduleEvent = null
        selectedSourceSelection = PendingSourceSelection(
            event = event,
            title = playbackTitle,
            subtitle = "${event.company} · ${event.title} · ${event.date}",
            sources = sources,
            startMillis = startMillis,
            matchId = match.id,
            matchTitle = match.title,
        )
    }

    // A large part of the PPV feed has poster_url empty. Reuse the matching
    // public-library event thumbnail so those offers still have real artwork.
    val ppvCardCandidates = remember(
        ownedProducts.toList(),
        ppvProducts.toList(),
        catalogRevision,
    ) {
        (ownedProducts.toList() + ppvProducts.toList()).groupBy { it.company.lowercase(Locale.ROOT) }
    }

    // Indexa lutas por ID do evento uma única vez. Sem este índice, cada card de show
    // varria novamente todas as lutas e notas do catálogo durante a montagem da Home.
    val individualMatchesByEventId = remember(individualMatches) {
        individualMatches.groupBy { match ->
            val rawId = match.eventId.trim()
            rawId.substringAfter('|', rawId).lowercase(Locale.ROOT)
        }.filterKeys(String::isNotBlank)
    }
    val legendaryMatchesByEventId = remember(legendaryMatches, legendaryEvents) {
        val grouped = linkedMapOf<String, MutableList<LegendaryMatch>>()
        legendaryMatches.forEach { match ->
            val rawId = match.eventId.trim()
            val rawKey = rawId.substringAfter('|', rawId).lowercase(Locale.ROOT)
            if (rawKey.isNotBlank()) grouped.getOrPut(rawKey) { mutableListOf() }.add(match)
            val resolvedKey = legendaryEvents[match.id]?.id?.trim()?.lowercase(Locale.ROOT).orEmpty()
            if (resolvedKey.isNotBlank() && resolvedKey != rawKey) {
                grouped.getOrPut(resolvedKey) { mutableListOf() }.add(match)
            }
        }
        grouped.mapValues { (_, matches) ->
            matches.distinctBy { it.id.ifBlank { it.eventId + "|" + it.label + "|" + it.date } }
        }
    }

    fun basePpvCard(event: LibraryEvent): LibraryEvent {
        val matchingProduct = ppvCardCandidates[event.company.lowercase(Locale.ROOT)].orEmpty().firstOrNull { product ->
            if (!product.company.equals(event.company, true)) return@firstOrNull false
            if (product.eventId.isNotBlank() && product.eventId.equals(event.id, true)) return@firstOrNull true
            val eventTitle = normalizeArtworkTitle(event.title + " " + event.description)
            val productTitle = normalizeArtworkTitle(product.title)
            val titleMatches = eventTitle == productTitle ||
                (eventTitle.length >= 6 && productTitle.length >= 6 &&
                    (eventTitle.contains(productTitle) || productTitle.contains(eventTitle)))
            val productDate = product.eventDate.take(10)
            titleMatches && (productDate.isBlank() || productDate == event.date.take(10))
        }
        val card = matchingProduct?.fightCard.orEmpty()
        val titleKey = normalizeArtworkTitle(event.title + " " + event.description)
        val isNxtTlc = titleKey.contains("nxttlc") &&
            (titleKey.contains("2026") || event.date.take(10) == "2026-12-12")
        val fallbackCover = matchingProduct?.posterUrl.orEmpty()
            .ifBlank { if (isNxtTlc) NXT_TLC_2026_ARTWORK else "" }
        return event.copy(
            thumbnail = event.thumbnail.ifBlank { fallbackCover },
            fightCard = event.fightCard.ifEmpty { card },
        )
    }

    // Lutas individuais vinculadas ao evento (eventId) também aparecem dentro dos detalhes dele.
    fun eventWithPpvCard(event: LibraryEvent): LibraryEvent {
        val base = basePpvCard(event)
        val linkedIds = individualMatchesByEventId[event.id.lowercase(Locale.ROOT)].orEmpty().filter { match ->
            val rawEventId = match.eventId.trim()
            val shortEventId = rawEventId.substringAfter('|', rawEventId)
            rawEventId.equals(event.id, true) ||
                shortEventId.equals(event.id, true) ||
                "${event.company.lowercase(Locale.ROOT)}|${event.id}".equals(rawEventId, true)
        }
        val linkedRated = legendaryMatchesByEventId[event.id.lowercase(Locale.ROOT)].orEmpty().filter { match ->
            if (!match.hasIndividualVideoPlayback()) return@filter false
            val resolved = legendaryEvents[match.id]
            val rawEventId = match.eventId.trim()
            val shortEventId = rawEventId.substringAfter('|', rawEventId)
            (resolved != null && resolved.id.equals(event.id, true) &&
                resolved.company.equals(event.company, true)) ||
                rawEventId.equals(event.id, true) ||
                shortEventId.equals(event.id, true) ||
                "${event.company.lowercase(Locale.ROOT)}|${event.id}".equals(rawEventId, true)
        }
        val ratedCard = linkedRated.map { it.toFightCardMatch() }
        val individualCard = linkedIds.sortedBy { it.matchOrder }.map { it.toFightCardMatch() }
        fun sameFight(a: FightCardMatch, b: FightCardMatch): Boolean =
            (a.id.isNotBlank() && b.id.isNotBlank() && a.id.equals(b.id, true)) ||
                normalizeArtworkTitle(a.title) == normalizeArtworkTitle(b.title) ||
                (a.participants.isNotBlank() && b.participants.isNotBlank() &&
                    normalizeArtworkTitle(a.participants) == normalizeArtworkTitle(b.participants))
        val allLinked = buildList {
            (ratedCard + individualCard).forEach { candidate ->
                if (none { sameFight(it, candidate) }) add(candidate)
            }
        }

        val enrichedBaseCard = base.fightCard.map { existing ->
            val rated = ratedCard.firstOrNull { sameFight(existing, it) }
            if (rated == null) existing else existing.copy(
                sources = existing.sources.ifEmpty { rated.sources },
                startSec = existing.startSec.takeIf { it > 0 } ?: rated.startSec,
                stars = rated.stars ?: existing.stars,
                cage = rated.cage ?: existing.cage,
                cageVotes = maxOf(existing.cageVotes, rated.cageVotes),
            )
        }
        val extra = allLinked.filter { candidate -> enrichedBaseCard.none { sameFight(it, candidate) } }
        val linkedShowSources = linkedRated.mapNotNull { it.videoShow }.distinctBy { it.url }
        val sources = (base.availableVideoSources() + linkedShowSources).distinctBy { it.url }
        return base.copy(
            sources = sources,
            fightCard = enrichedBaseCard + extra,
        )
    }

    fun eventWithLegendaryCard(event: LibraryEvent): LibraryEvent {
        val enriched = eventWithPpvCard(event)
        val linkedRated = legendaryMatches.filter { match ->
            (match.stars ?: 0.0) >= 4.25 && run {
                val resolved = legendaryEvents[match.id]
                val rawEventId = match.eventId.trim()
                val shortEventId = rawEventId.substringAfter('|', rawEventId)
                (resolved != null && resolved.id.equals(event.id, true) &&
                    resolved.company.equals(event.company, true)) ||
                    rawEventId.equals(event.id, true) ||
                    shortEventId.equals(event.id, true) ||
                    "${event.company.lowercase(Locale.ROOT)}|${event.id}".equals(rawEventId, true)
            }
        }
        val ratedCards = linkedRated.map { it.toFightCardMatch() }
        fun sameFight(a: FightCardMatch, b: FightCardMatch): Boolean =
            (a.id.isNotBlank() && b.id.isNotBlank() && a.id.equals(b.id, true)) ||
                normalizeArtworkTitle(a.participants.ifBlank { a.title }) ==
                    normalizeArtworkTitle(b.participants.ifBlank { b.title })
        val existing = enriched.fightCard.mapNotNull { card ->
            val rated = ratedCards.firstOrNull { sameFight(card, it) } ?: return@mapNotNull null
            card.copy(
                sources = card.sources.ifEmpty { rated.sources },
                startSec = card.startSec.takeIf { it > 0 } ?: rated.startSec,
                stars = rated.stars ?: card.stars,
                cage = rated.cage ?: card.cage,
                cageVotes = maxOf(card.cageVotes, rated.cageVotes),
            )
        }
        val extra = ratedCards.filter { candidate -> existing.none { sameFight(it, candidate) } }
        val ratedShowSources = linkedRated.mapNotNull { it.videoShow }.distinctBy { it.url }
        return enriched.copy(
            sources = (enriched.availableVideoSources() + ratedShowSources).distinctBy { it.url },
            fightCard = existing + extra,
        )
    }

    // Índices de eventos evitam reconstruir a lista inteira e procurar cada PPV nela
    // toda vez que a tela recompõe.
    val productCoverEvents = remember(
        libraryEvents.size,
        catalogRevision,
        companyEvents,
        fullCatalog,
        scheduleLookupEvents,
    ) {
        libraryEvents.toList() + companyEvents + fullCatalog + scheduleLookupEvents
    }
    val productCoverEventsById = remember(productCoverEvents) {
        productCoverEvents.groupBy { it.id.lowercase(Locale.ROOT) }
    }
    val productCoverEventsByCompany = remember(productCoverEvents) {
        productCoverEvents.groupBy { it.company.lowercase(Locale.ROOT) }
    }
    val scheduleCoverEventsByCompany = remember(liveScheduleEvents.size, catalogRevision) {
        liveScheduleEvents.groupBy { it.company.lowercase(Locale.ROOT) }
    }

    fun productWithCover(product: PpvProduct): PpvProduct {
        val productTitle = normalizeArtworkTitle(product.title)
        val productDate = product.eventDate.take(10)
        val nxtTlc2026 = productTitle.contains("nxttlc") &&
            (productTitle.contains("2026") || productDate == "2026-12-12" ||
                product.eventId.contains("nxt-tlc-2026", true))
        // O produto da loja pode carregar uma URL antiga/não funcional. Para este
        // evento, a arte oficial do WWE.com tem prioridade mesmo quando já existe poster_url.
        if (nxtTlc2026) return product.copy(posterUrl = NXT_TLC_2026_ARTWORK)
        val worldsEndCover = if (product.company.equals("AEW", true) &&
            productTitle.contains("worldsend")) AEW_WORLDS_END_ARTWORK else ""
        if (worldsEndCover.isNotBlank()) return product.copy(posterUrl = worldsEndCover)
        if (product.posterUrl.isNotBlank()) return product
        val companyKnownEvents = productCoverEventsByCompany[product.company.lowercase(Locale.ROOT)].orEmpty()
        val matchingEvent = productCoverEventsById[product.eventId.lowercase(Locale.ROOT)]?.firstOrNull()
            ?: companyKnownEvents.firstOrNull {
                val eventTitle = normalizeArtworkTitle(it.title)
                val productTitle = normalizeArtworkTitle(product.title)
                val titleMatches = eventTitle == productTitle ||
                    (eventTitle.length >= 6 && productTitle.length >= 6 &&
                        (eventTitle.contains(productTitle) || productTitle.contains(eventTitle)))
                val eventDate = it.date.take(10)
                val productDate = product.eventDate.take(10)
                titleMatches && (productDate.isBlank() || eventDate == productDate)
            }
        val matchingSchedule = scheduleCoverEventsByCompany[product.company.lowercase(Locale.ROOT)]
            .orEmpty().firstOrNull { scheduleMatchesProduct(it, product) }
        val scheduleCover = matchingSchedule?.posterUrl.orEmpty()
        val specialCover = if (product.company.equals("AEW", true) &&
            normalizeArtworkTitle(product.title).contains("worldsend")) AEW_WORLDS_END_ARTWORK else ""
        val cover = specialCover
            .ifBlank { scheduleCover }
            .ifBlank { matchingEvent?.thumbnail.orEmpty() }
            .ifBlank { companyKnownEvents.firstOrNull { it.thumbnail.isNotBlank() }?.thumbnail.orEmpty() }
            .ifBlank { companyFallbackArtwork(product.company) }
        return if (cover.isBlank()) product else product.copy(posterUrl = cover)
    }


    val coveredPpvProducts = remember(
        ppvProducts.toList(),
        productCoverEventsById,
        productCoverEventsByCompany,
        scheduleCoverEventsByCompany,
    ) {
        ppvProducts.map(::productWithCover)
    }
    val coveredOwnedProducts = remember(
        ownedProducts.toList(),
        productCoverEventsById,
        productCoverEventsByCompany,
        scheduleCoverEventsByCompany,
    ) {
        ownedProducts.map(::productWithCover)
    }

    // Ofertas e compras continuam separadas da agenda pública; um show não precisa estar à venda para aparecer.
    val liveEntries: List<LiveEntry> = (
        coveredOwnedProducts.map { it to true } + coveredPpvProducts.map { it to false }
        )
        .groupBy { (product, _) -> product.eventId.ifBlank { product.id } }
        .map { (_, group) -> group.firstOrNull { it.second } ?: group.first() }
        .filter { (product, owned) ->
            product.isOnAirOrToday(nowMillis) ||
                (owned && product.watchEnabled && product.eventDayKey().isBlank() && !product.hasEndedAt(nowMillis))
        }
        .map { (product, owned) -> LiveEntry(product, owned, product.watchEnabled && ppvCanWatchNow(product, nowMillis)) }
        .sortedWith(compareByDescending<LiveEntry> { it.owned && it.onAir }.thenByDescending { it.onAir }.thenByDescending { it.owned })
    val todaySchedule = liveScheduleEvents.filter { it.isTodayOrActive(nowMillis) }
    // O número sinaliza shows programados para hoje, mesmo antes do horário da transmissão.
    // Só pisca/colore quando há transmissão realmente no ar (janela de horário ou flag do servidor).
    val liveNowCount = liveEntries.count { it.product.isLiveAt(nowMillis) } +
        todaySchedule.count { scheduled ->
            scheduled.isLiveAt(nowMillis) &&
                liveEntries.none { it.product.isLiveAt(nowMillis) && it.product.company.equals(scheduled.company, true) }
        }
    val livePpvCount = (
        liveEntries.map { "${it.product.company}|${it.product.eventDayKey()}|${normalizeArtworkTitle(it.product.title)}" } +
            todaySchedule.map { "${it.company}|${it.date.take(10)}|${normalizeArtworkTitle(it.title)}" }
        ).filter { key ->
            val fields = key.split('|')
            fields.size == 3 && fields[1].isNotBlank() && fields[2].isNotBlank()
        }.distinct().size

    fun refreshMyAccess() {
        val token = deviceToken ?: return
        scope.launch {
            accountMessage = "Atualizando os acessos…"
            try {
                val mine = enrichPurchasedProducts(repository.loadMyAccess(token))
                ownedProducts.clear()
                ownedProducts.addAll(mine)
                accountMessage = "Acessos atualizados. ${mine.size} PPV(s) confirmado(s)."
            } catch (error: Exception) {
                accountMessage = error.message ?: "Não foi possível atualizar os acessos."
            }
        }
    }

    fun refreshPublicContent(forceRefresh: Boolean = true) {
        if (publicRefreshing) return
        scope.launch {
            publicRefreshing = true
            val problems = mutableListOf<String>()
            try {
                if (forceRefresh) repository.invalidateCaches()
                libraryLoading = true
                ppvLoading = true
                scheduleLoading = true
                val token = deviceToken?.takeIf(String::isNotBlank)

                // Inicia as quatro leituras juntas. Cada uma mantém o último snapshot em caso de falha.
                val libraryJob = async { safeJojoLoad { repository.loadLibrary() } }
                val scheduleJob = async { safeJojoLoad { repository.loadLiveSchedule() } }
                val productsJob = async { safeJojoLoad { repository.loadPpvCatalog() } }
                val accessJob = token?.let { savedToken ->
                    async { safeJojoLoad { repository.loadMyAccess(savedToken) } }
                }

                libraryJob.await().fold(
                    onSuccess = { fresh -> libraryEvents.clear(); libraryEvents.addAll(fresh); libraryLoading = false },
                    onFailure = { problems += "novidades: ${it.message ?: "falha ao carregar"}"; libraryLoading = false },
                )
                scheduleJob.await().fold(
                    onSuccess = { fresh -> liveScheduleEvents.clear(); liveScheduleEvents.addAll(fresh); scheduleLoading = false },
                    onFailure = { problems += "agenda: ${it.message ?: "falha ao carregar"}"; scheduleLoading = false },
                )
                productsJob.await().fold(
                    onSuccess = { fresh ->
                        ppvProducts.clear()
                        ppvProducts.addAll(fresh)
                        ppvLoading = false
                        refreshStoreBadge(fresh)
                    },
                    onFailure = { problems += "loja: ${it.message ?: "falha ao carregar"}"; ppvLoading = false },
                )
                accessJob?.await()?.fold(
                    onSuccess = { fresh ->
                        val mine = enrichPurchasedProducts(fresh)
                        ownedProducts.clear()
                        ownedProducts.addAll(mine)
                    },
                    onFailure = { error ->
                        // Compras/Oracle não são parte do catálogo público. Uma recusa
                        // temporária aqui não transforma uma atualização do Acervo em parcial
                        // e nunca apaga os acessos que a TV já tinha carregado.
                        accountMessage = when {
                            error is ApiException && error.status == 401 && error.code == "TV_DEVICE_INVALID" ->
                                "A conta precisa validar novamente o vínculo desta TV. Os acessos já carregados foram preservados."
                            else ->
                                "Não foi possível sincronizar as compras agora. Os acessos já carregados foram preservados."
                        }
                    },
                )

                companyEvents = emptyList()
                fullCatalog = emptyList()
                fullCatalogDone = false
                catalogRevision += 1
                contentError = if (problems.isEmpty()) {
                    "Acervo e programação atualizados. ${libraryEvents.size} novidades com vídeo · ${liveScheduleEvents.size} eventos na agenda."
                } else {
                    "Atualização parcial: ${problems.joinToString("; ")}"
                }
            } finally {
                publicRefreshing = false
            }
        }
    }

    fun closeCurrentPlayback() {
        val active = playbackGrant
        playbackGrant = null
        activePlayerTestId = null
        if (active != null) vault.clearWatchSession(active.eventId)
        val device = deviceToken
        if (active != null && active.sessionToken.matches(Regex("^[A-Za-z0-9_-]{43}$")) && !device.isNullOrBlank()) {
            scope.launch { runCatching { repository.closePlayback(active.sessionToken, device) } }
        }
    }

    fun finishCurrentPlayback() {
        val active = playbackGrant ?: return
        if (active.eventId.startsWith("player-test-")) {
            closeCurrentPlayback()
            destination = Destination.ACCOUNT
            return
        }
        postPlaybackGrant = active
        val known = listOfNotNull(continueWatchingEvent) + libraryEvents + companyEvents + fullCatalog + scheduleLookupEvents
        postPlaybackEvent = known.firstOrNull { it.id.equals(active.eventId, ignoreCase = true) }
            ?: continueWatchingEvent?.takeIf {
                active.company.isNotBlank() && active.eventDate.isNotBlank() &&
                    it.company.equals(active.company, ignoreCase = true) &&
                    it.date.take(10) == active.eventDate.take(10)
            }
        postPlaybackMessage = ""
        closeCurrentPlayback()
        destination = Destination.POST_PLAYBACK
    }

    fun playEvent(
        event: LibraryEvent,
        source: LibraryVideoSource? = null,
        playbackTitle: String = event.title,
        startMillis: Long = 0L,
        skipProviderHelp: Boolean = false,
        playedMatchId: String = "",
        playedMatchTitle: String = "",
        playerMode: String = "ask",
    ) {
        val sources = event.availableVideoSources()
        if (source == null && sources.size > 1) {
            selectedEvent = null
            selectedScheduleEvent = null
            selectedCardEvent = null
            selectedSourceSelection = PendingSourceSelection(
                event = event,
                title = playbackTitle,
                subtitle = "${event.company} · ${event.date}",
                sources = sources,
                matchId = playedMatchId,
                matchTitle = playedMatchTitle,
            )
            return
        }
        val chosen = source ?: sources.firstOrNull()
        if (chosen == null) {
            busyMessage = "Este show ainda não tem uma fonte de vídeo cadastrada."
            return
        }
        if (chosen.playbackType == "iframe" && playerMode == "ask") {
            pendingPlayerChoice = PendingPlayerChoice(event, chosen, playbackTitle, startMillis, playedMatchId, playedMatchTitle)
            selectedSourceSelection = null
            selectedEvent = null
            selectedScheduleEvent = null
            selectedCardEvent = null
            return
        }
        val provider = chosen.provider.trim().lowercase(Locale.ROOT)
        if (!skipProviderHelp && provider in setOf("okru", "ok.ru", "bilibili", "bili")) {
            pendingPlayerHelp = PendingPlayerHelp(
                event = event,
                source = chosen,
                title = playbackTitle,
                startMillis = startMillis,
                matchId = playedMatchId,
                matchTitle = playedMatchTitle,
                playerMode = playerMode,
            )
            selectedEvent = null
            selectedSourceSelection = null
            selectedScheduleEvent = null
            selectedCardEvent = null
            return
        }
        val savedPosition = tvPreferences.getLong("resume_${event.id}", 0L).coerceAtLeast(0L)
        tvPreferences.edit().putString("resume_company", event.company.lowercase()).apply()
        continueWatchingEvent = event
        continueWatchingPosition = savedPosition
        playbackReturnDestination = if (destination == Destination.POST_PLAYBACK) playbackReturnDestination else destination
        playbackGrant = PlaybackGrant(
            title = playbackTitle,
            type = chosen.playbackType,
            url = chosen.url,
            allowedHosts = chosen.allowedHosts,
            eventId = event.id,
            // Luta dentro de um show: começa no ponto da luta (startSec), não onde o show foi parado.
            startPositionMillis = if (startMillis > 0L) startMillis else savedPosition,
            company = event.company,
            eventDate = event.date,
            matchId = playedMatchId,
            matchTitle = playedMatchTitle,
            playerMode = if (playerMode == "ask") "jojo" else playerMode,
        )
        selectedEvent = null
        selectedSourceSelection = null
        selectedScheduleEvent = null
        selectedCardEvent = null
        busyMessage = ""
    }

    fun playLegendary(match: LegendaryMatch, event: LibraryEvent?) {
        val playableEvent = event ?: LibraryEvent(
            id = match.eventId.ifBlank { match.id },
            company = match.company.uppercase(),
            title = match.title,
            date = match.date,
            year = match.date.take(4).toIntOrNull() ?: 0,
            thumbnail = match.photoUrl,
            description = match.label,
            durationSeconds = 0.0,
        )
        when {
            match.videoMatch != null -> playEvent(
                playableEvent, match.videoMatch, match.label,
                playedMatchId = match.id, playedMatchTitle = match.label,
            )
            match.videoShow != null -> playEvent(
                playableEvent, match.videoShow,
                if (match.startSec > 0) match.label else "${match.label} · show completo",
                startMillis = match.startSec * 1000L,
                playedMatchId = match.id, playedMatchTitle = match.label,
            )
            event != null && event.availableVideoSources().isNotEmpty() ->
                requestFightSources(
                    event,
                    FightCardMatch(
                        title = match.label,
                        participants = match.label,
                        id = match.id,
                        startSec = match.startSec,
                    ),
                )
            event != null -> selectedEvent = event
            else -> busyMessage = "Esta luta lendária não tem uma fonte de vídeo ou show vinculado no acervo."
        }
    }

    fun openOfficialPage(url: String) {
        val safe = runCatching { java.net.URI(url) }.getOrNull()
        if (safe?.scheme != "https" || safe?.host.isNullOrBlank() || safe?.userInfo != null) {
            busyMessage = "O evento não possui um endereço oficial válido."
            return
        }
        try {
            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        } catch (error: Exception) {
            busyMessage = error.message ?: "Não foi possível abrir a página oficial."
        }
    }

    fun surprise(pool: List<LibraryEvent>) {
        val options = pool.filter { it.availableVideoSources().isNotEmpty() }
        if (options.isEmpty()) {
            contentError = "Nenhum show com fonte de vídeo disponível para sortear agora."
            return
        }
        val event = options.random()
        playEvent(event, event.availableVideoSources().first())
    }

    fun knownPlayableEvents(): List<LibraryEvent> =
        (listOfNotNull(postPlaybackEvent) + libraryEvents + companyEvents + fullCatalog + scheduleLookupEvents)
            .filter { it.availableVideoSources().isNotEmpty() }
            .distinctBy { it.id }

    fun playNextChronological() {
        val current = postPlaybackEvent
        if (current == null) {
            postPlaybackMessage = "Não consegui identificar o show atual para continuar a cronologia."
            return
        }
        scope.launch {
            var pool = knownPlayableEvents()
            var next = pool.filter {
                it.company.equals(current.company, ignoreCase = true) &&
                    it.date.take(10) > current.date.take(10) &&
                    it.id != current.id
            }.minWithOrNull(compareBy<LibraryEvent> { it.date.take(10) }.thenBy { it.title })
            if (next == null) {
                val companyCode = current.company.lowercase(Locale.ROOT)
                val fresh = runCatching { repository.loadCompany(companyCode) }.getOrDefault(emptyList())
                if (fresh.isNotEmpty()) {
                    companyEvents = fresh
                    pool = (pool + fresh).distinctBy { it.id }
                    next = pool.filter {
                        it.company.equals(current.company, ignoreCase = true) &&
                            it.date.take(10) > current.date.take(10) &&
                            it.id != current.id && it.availableVideoSources().isNotEmpty()
                    }.minWithOrNull(compareBy<LibraryEvent> { it.date.take(10) }.thenBy { it.title })
                }
            }
            if (next == null) {
                postPlaybackMessage = "Não encontrei outro show com vídeo dessa empresa depois de " +
                    current.date.take(10) + "."
            } else {
                postPlaybackEvent = null
                postPlaybackGrant = null
                destination = Destination.HOME
                playEvent(next)
            }
        }
    }

    fun playRandomShowFromEnd() {
        val currentId = postPlaybackEvent?.id.orEmpty()
        val next = knownPlayableEvents().filter { it.id != currentId }.randomOrNull()
        if (next == null) {
            postPlaybackMessage = "Não há outro show com vídeo entre os eventos carregados nesta TV."
            return
        }
        postPlaybackEvent = null
        postPlaybackGrant = null
        destination = Destination.HOME
        playEvent(next)
    }

    fun playRecommendedFightFromEnd() {
        val pool = legendaryMatches
            .filter {
                (it.stars ?: 0.0) >= 4.25 &&
                    (it.videoMatch != null || it.hasIndividualVideoPlayback())
            }
            .sortedByDescending { it.stars ?: 0.0 }
            .take(20)
        val next = pool.randomOrNull()
        if (next == null) {
            postPlaybackMessage = "Não encontrei uma luta bem avaliada com vídeo disponível agora."
            return
        }
        val event = legendaryEvents[next.id] ?: knownPlayableEvents().firstOrNull {
            it.id.equals(next.eventId, ignoreCase = true) ||
                (it.company.equals(next.company, ignoreCase = true) && it.date.take(10) == next.date.take(10))
        }
        postPlaybackEvent = null
        postPlaybackGrant = null
        destination = Destination.HOME
        playLegendary(next, event)
    }

    fun startPairing() {
        scope.launch {
            pairingLoading = true
            pairingError = "Gerando um pareamento seguro…"
            pairing = null
            try {
                pairing = pairingRepository.start()
                pairingError = "Escaneie o QR Code com o celular e siga as instruções."
            } catch (error: Exception) {
                pairingError = when ((error as? ApiException)?.status) {
                    404, 405 -> "O pareamento de TVs ainda precisa ser ativado na API JOJOVendas. O APK já está preparado para essa integração."
                    else -> error.message ?: "Não foi possível iniciar o pareamento. Confira a conexão da TV."
                }
            } finally { pairingLoading = false }
        }
    }

    // Sair desta TV nunca pode depender do servidor: token expirado (401), rota ausente (404/405)
    // ou falta de internet antes deixavam a TV presa na conta. Limpa local primeiro e revoga em segundo plano.
    fun disconnectThisTv() {
        val token = deviceToken
        closeCurrentPlayback()
        vault.clear()
        deviceToken = null
        ownedProducts.clear()
        selectedProduct = null
        selectedCardProduct = null
        selectedEvent = null
        selectedCardEvent = null
        checkoutUrl = ""
        busyMessage = ""
        disconnectConfirm = false
        pairing = null
        destination = Destination.PAIR
        accountMessage = "Esta TV foi desvinculada."
        if (!token.isNullOrBlank()) {
            scope.launch { runCatching { repository.revokeDevice(token) } }
        }
        startPairing()
    }

    // Abre o instalador do Android; se a TV ainda não liberou "apps desconhecidos", abre os ajustes e espera.
    fun proceedInstall(apk: File) {
        scope.launch {
            try {
                if (!updater.canInstall()) {
                    updatePhase = UpdatePhase.NEEDS_PERMISSION
                    updater.openInstallPermissionSettings()
                    return@launch
                }
                updatePhase = UpdatePhase.INSTALLING
                updater.launchInstaller(apk)
            } catch (error: Exception) {
                updateError = error.message ?: "Falha ao abrir o instalador."
                updatePhase = UpdatePhase.ERROR
            }
        }
    }

    fun startUpdate() {
        val selected = availableUpdate ?: return
        if (updateBusy) return
        scope.launch {
            updateBusy = true
            updateError = ""
            try {
                var apk: File? = downloadedApk?.takeIf { it.exists() } ?: updater.cachedApk(selected)
                if (apk == null) {
                    updatePhase = UpdatePhase.DOWNLOADING
                    updateProgress = 0f
                    updateBytesLabel = "Conectando ao GitHub…"
                    apk = updater.download(selected) { read, total ->
                        updateProgress = if (total > 0) (read.toFloat() / total).coerceIn(0f, 1f) else -1f
                        updateBytesLabel = formatDownloadSize(read, total)
                    }
                }
                downloadedApk = apk
                updateBusy = false
                proceedInstall(apk)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                updateError = error.message ?: "Falha ao baixar a atualização."
                updatePhase = UpdatePhase.ERROR
            } finally {
                updateBusy = false
            }
        }
    }

    fun checkUpdateNow() {
        scope.launch {
            updateCheckMessage = "Procurando atualização…"
            try {
                val found = updater.check()
                if (found == null) {
                    updateCheckMessage = "Você já está na versão mais recente (${com.jojo.tv.BuildConfig.VERSION_NAME})."
                } else {
                    if (availableUpdate?.versionCode != found.versionCode) downloadedApk = null
                    availableUpdate = found
                    updatePhase = UpdatePhase.IDLE
                    updateError = ""
                    updateCheckMessage = "Versão ${found.versionName} disponível."
                }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                updateCheckMessage = error.message ?: "Não foi possível verificar as atualizações."
            }
        }
    }

    // Depois que a pessoa libera "apps desconhecidos" nos ajustes e volta, a instalação continua sozinha.
    LaunchedEffect(updatePhase) {
        if (updatePhase != UpdatePhase.NEEDS_PERMISSION) return@LaunchedEffect
        while (!updater.canInstall()) delay(1000)
        downloadedApk?.let { proceedInstall(it) }
    }

    // Abre um PPV comprado no player (usado pelas abas AO VIVO e WATCH). O backend continua validando tudo.
    fun playOwnedProduct(selected: PpvProduct) {
        val product = productWithCover(selected)
        val token = deviceToken
        if (token.isNullOrBlank()) {
            destination = Destination.PAIR
            if (pairing == null) startPairing()
        } else if (!playbackBusy) {
            playbackBusy = true
            scope.launch {
                busyMessage = "Validando seu acesso no JOJO WATCH…"
                try {
                    val eventId = product.eventId.ifBlank { throw IllegalStateException("Este produto não possui um evento vinculado para reprodução.") }
                    val resumeToken = vault.readWatchSession(eventId).orEmpty()
                    val knownEvents = libraryEvents.toList() + companyEvents + fullCatalog + scheduleLookupEvents
                    continueWatchingEvent = findLinkedPpvEvent(product, knownEvents) ?: LibraryEvent(
                        id = eventId,
                        company = product.company,
                        title = product.title,
                        date = product.eventDate,
                        year = product.eventDate.take(4).toIntOrNull() ?: 0,
                        thumbnail = product.posterUrl,
                        description = product.description,
                        durationSeconds = 0.0,
                        isPpv = true,
                        brand = "PPV",
                        fightCard = product.fightCard,
                    )
                    val grant = repository.requestPlayback(eventId, token, resumeToken).copy(
                        company = product.company,
                        eventDate = product.eventDate,
                    )
                    try {
                        // Commit before opening the player so an app crash/restart can resume
                        // this exact TV/event session instead of consuming another viewer slot.
                        vault.saveWatchSession(eventId, grant.sessionToken)
                    } catch (storageError: Exception) {
                        runCatching { repository.closePlayback(grant.sessionToken, token) }
                        throw storageError
                    }
                    playbackReturnDestination = if (destination == Destination.POST_PLAYBACK) playbackReturnDestination else destination
                    playbackGrant = grant
                    busyMessage = ""
                } catch (error: Exception) {
                    busyMessage = error.message ?: "O JOJO WATCH não conseguiu liberar este conteúdo."
                } finally {
                    playbackBusy = false
                }
            }
        }
    }

    val wantsGlobalSearch = destination == Destination.LIBRARY && selectedCompany == "TODAS" && searchQuery.trim().length >= 2
    LaunchedEffect(wantsGlobalSearch, fullCatalogDone) {
        if (!wantsGlobalSearch || fullCatalogDone) return@LaunchedEffect
        fullCatalogLoading = true
        try {
            val collected = fullCatalog.toMutableList()
            // Três catálogos em paralelo dão resposta mais rápida sem abrir dez downloads grandes de uma vez.
            for (batch in CatalogCompanies.chunked(3)) {
                val results = batch.map { code ->
                    async { code to safeJojoLoad { repository.loadCompany(code) } }
                }.awaitAll()
                results.forEach { (code, result) ->
                    result.onSuccess { collected += it }
                }
                fullCatalog = collected.distinctBy { "${it.company}|${it.id}" }
            }
            fullCatalogDone = true
        } finally {
            fullCatalogLoading = false
        }
    }

    LaunchedEffect(Unit) {
        while (true) {
            delay(15_000)
            nowMillis = System.currentTimeMillis()
        }
    }

    LaunchedEffect(Unit) {
        // Cada feed publica seu resultado assim que chega, sem fazer a home esperar pelo mais lento.
        launch {
            safeJojoLoad { updater.check() }.onSuccess { availableUpdate = it }
        }
        launch {
            libraryLoading = true
            safeJojoLoad { repository.loadLibrary() }.fold(
                onSuccess = { freshLibrary ->
                    libraryLoading = false
                    libraryEvents.clear()
                    libraryEvents.addAll(freshLibrary)
                    val savedEventId = tvPreferences.getString("resume_event_id", "").orEmpty()
                    var savedEvent = libraryEvents.firstOrNull { it.id == savedEventId && it.availableVideoSources().isNotEmpty() }
                    if (savedEvent == null && savedEventId.isNotBlank()) {
                        val savedCompany = tvPreferences.getString("resume_company", "").orEmpty()
                        if (savedCompany.isNotBlank()) {
                            val companyRows = safeJojoLoad { repository.loadCompany(savedCompany) }.getOrDefault(emptyList())
                            savedEvent = companyRows.firstOrNull { it.id == savedEventId && it.availableVideoSources().isNotEmpty() }
                            if (companyRows.isNotEmpty()) companyEvents = companyRows
                        }
                    }
                    continueWatchingEvent = savedEvent
                    continueWatchingPosition = if (savedEvent != null) tvPreferences.getLong("resume_$savedEventId", 0L) else 0L
                },
                onFailure = { libraryLoading = false; contentError = "Não foi possível carregar o acervo agora. ${it.message.orEmpty()}" },
            )
        }
        launch {
            ppvLoading = true
            safeJojoLoad { repository.loadPpvCatalog() }.fold(
                onSuccess = {
                    ppvProducts.clear()
                    ppvProducts.addAll(it)
                    ppvLoading = false
                    refreshStoreBadge(it)
                },
                onFailure = { ppvLoading = false; if (contentError.isBlank()) contentError = "A loja PPV não respondeu: ${it.message.orEmpty()}" },
            )
        }
        launch {
            scheduleLoading = true
            safeJojoLoad { repository.loadLiveSchedule() }.fold(
                onSuccess = { liveScheduleEvents.clear(); liveScheduleEvents.addAll(it); scheduleLoading = false },
                onFailure = { scheduleLoading = false; if (contentError.isBlank()) contentError = "A agenda de eventos não respondeu: ${it.message.orEmpty()}" },
            )
        }
        if (deviceToken.isNullOrBlank()) startPairing()
    }

    LaunchedEffect(Unit) {
        while (true) {
            delay(5 * 60 * 1000L)
            refreshPublicContent(forceRefresh = true)
        }
    }

    LaunchedEffect(pairing, deviceToken) {
        val active = pairing ?: return@LaunchedEffect
        if (!deviceToken.isNullOrBlank()) return@LaunchedEffect
        val endAt = System.currentTimeMillis() + active.expiresInSeconds * 1000
        while (System.currentTimeMillis() < endAt && deviceToken.isNullOrBlank()) {
            delay(4500)
            try {
                val approved = pairingRepository.poll(active)
                if (!approved.isNullOrBlank()) {
                    vault.save(approved)
                    deviceToken = approved
                    destination = Destination.HOME
                    pairing = null
                    pairingError = "TV conectada à sua conta JOJO Library."
                    break
                }
            } catch (error: ApiException) {
                if (error.status == 404 || error.status == 405) {
                    pairingError = "A rota de aprovação ainda não está instalada no backend."
                    break
                }
                pairingError = error.message ?: "Falha ao verificar o pareamento."
            } catch (error: Exception) {
                pairingError = error.message ?: "Falha ao verificar o pareamento."
            }
        }
    }

    LaunchedEffect(deviceToken, ppvProducts.size) {
        val token = deviceToken
        if (token.isNullOrBlank()) {
            ownedProducts.clear()
            return@LaunchedEffect
        }
        // Refresh entitlements in the foreground so a PPV bought moments ago appears
        // without restarting the app. The API remains the authority for purchased access.
        while (true) {
            try {
                val mine = enrichPurchasedProducts(repository.loadMyAccess(token))
                ownedProducts.clear()
                ownedProducts.addAll(mine)
                if (accountMessage.startsWith("Não foi possível") || accountMessage.contains("API de dispositivos")) {
                    accountMessage = "Acessos sincronizados. ${mine.size} PPV(s) confirmado(s)."
                }
            } catch (error: ApiException) {
                if (error.status == 401 && error.code == "TV_DEVICE_INVALID") {
                    accountMessage = "O backend confirmou que o vínculo desta TV foi revogado ou expirou. Conecte-a novamente."
                    ownedProducts.clear()
                    if (!deviceToken.isNullOrBlank()) disconnectThisTv()
                    break
                } else if (error.status == 404 || error.status == 405) {
                    accountMessage = "O JOJO WATCH ainda aguarda a ativação da API de TV na JOJOVendas."
                } else if (error.status == 401 || error.status == 503) {
                    // A falha de uma consulta Oracle/PPV não é prova de que o device token
                    // foi revogado. Preserve o token local e tente novamente no próximo ciclo.
                    accountMessage = error.message.orEmpty().ifBlank {
                        "Não foi possível validar a conta agora. O vínculo desta TV foi preservado."
                    }
                }
            } catch (error: Exception) {
                if (ownedProducts.isEmpty()) accountMessage = error.message ?: "Não foi possível consultar os PPVs comprados."
            }
            delay(30_000)
        }
    }

    LaunchedEffect(deviceToken) {
        val token = deviceToken?.takeIf(String::isNotBlank)
        if (token == null) {
            inboxMessages = emptyList()
            inboxUnreadCount = 0
            inboxError = ""
            favoriteShows = emptySet()
            return@LaunchedEffect
        }
        try {
            val preferences = inboxRepository.loadPreferences(token)
            if (preferences.saved) {
                favoriteCompanies = preferences.companies.map { it.uppercase(Locale.ROOT) }.toSet()
                favoriteShows = preferences.shows
                tvPreferences.edit().putString("favorite_companies", favoriteCompanies.sorted().joinToString(",")).apply()
            } else {
                inboxRepository.savePreferences(token, favoriteCompanies, favoriteShows)
            }
        } catch (error: Exception) {
            inboxError = "Preferências da conta aguardam sincronização: ${error.message.orEmpty()}"
        }
        while (deviceToken == token) {
            try { refreshInboxFor(token) }
            catch (cancelled: CancellationException) { throw cancelled }
            catch (error: Exception) {
                inboxLoading = false
                inboxError = error.message ?: "Caixa de mensagens temporariamente indisponível."
            }
            delay(30_000L)
        }
    }

    LaunchedEffect(deviceToken, memberNamespace, activitySyncRevision) {
        val token = deviceToken?.takeIf(String::isNotBlank) ?: return@LaunchedEffect
        if (activitySyncMessage.isBlank()) activitySyncMessage = "Sincronizando Já vi e avaliações…"
        while (true) {
            try {
                syncMemberActivity(token)
            } catch (cancelled: CancellationException) {
                // A saída da composição/troca de conta cancela o efeito normalmente.
                // Não apresente esse cancelamento do Compose como falha do endpoint.
                throw cancelled
            } catch (error: Exception) {
                val detail = error.message.orEmpty().ifBlank { "serviço temporariamente indisponível" }
                activitySyncMessage = if (detail.contains("Endpoint não encontrado", true) ||
                    (error is ApiException && error.status in setOf(404, 405))) {
                    "Sincronização pendente: falta instalar /api/tv/me/activity no backend JOJOVendas. Os dados locais foram preservados."
                } else {
                    "Sincronização pendente; seus dados locais foram preservados. $detail"
                }
            }
            delay(2 * 60 * 1000L)
        }
    }

    LaunchedEffect(selectedScheduleEvent?.id) {
        val scheduled = selectedScheduleEvent ?: run {
            scheduleLookupEvents = emptyList()
            scheduleLookupLoading = false
            return@LaunchedEffect
        }
        scheduleLookupEvents = emptyList()
        scheduleLookupLoading = true
        try {
            scheduleLookupEvents = repository.loadCompany(scheduled.company.lowercase())
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            // O detalhe ainda permite abrir a referência oficial mesmo sem catálogo de vídeo.
        } finally {
            scheduleLookupLoading = false
        }
    }

    LaunchedEffect(destination, deviceToken, legendaryRefreshKey) {
        val onExplore = destination == Destination.EXPLORE
        if (!onExplore && destination != Destination.LIBRARY && destination != Destination.NEWS &&
            destination != Destination.WATCH) return@LaunchedEffect
        if (!onExplore) {
            // Acervo, Novidades e PPVs usam as notas e fontes aprovadas para enriquecer os cards.
            val lightToken = deviceToken
            if (lightToken.isNullOrBlank() ||
                (legendaryMatches.isNotEmpty() && individualMatchesError.isBlank())) return@LaunchedEffect
            individualMatchesLoading = true
            try {
                val loadedLight = repository.loadLegendaryWithIndividual(lightToken)
                individualMatches = loadedLight.second
                individualMatchesError = when {
                    repository.individualMatchesEndpointMissing ->
                        "A rota autenticada /api/tv/matches ainda não está instalada no backend."
                    repository.individualMatchesFeedError.isNotBlank() ->
                        repository.individualMatchesFeedError
                    else -> ""
                }
                legendaryMatches = loadedLight.first.sortedWith(
                    compareByDescending<LegendaryMatch> { it.stars ?: it.cage ?: 0.0 }
                        .thenByDescending { it.date }
                        .thenBy { it.label }
                ).let(legendarySeen::stamp)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) { /* sem lutas nesta tela; o Explorar mostra o erro */ }
            finally { individualMatchesLoading = false }
            return@LaunchedEffect
        }
        val token = deviceToken
        if (token.isNullOrBlank()) {
            legendaryMatches = emptyList()
            legendaryEvents = emptyMap()
            legendaryError = "Conecte esta TV à sua conta JOJO Library para abrir as lutas em destaque."
            legendaryLoading = false
            return@LaunchedEffect
        }
        if (legendaryLoadedToken == token && legendaryLoadedRefreshKey == legendaryRefreshKey) {
            return@LaunchedEffect
        }

        legendaryLoading = true
        legendaryError = ""
        legendaryProgress = "Consultando as notas WON e CAGEMATCH no Oracle…"
        try {
            val loadedAll = repository.loadLegendaryWithIndividual(token)
            individualMatches = loadedAll.second
            individualMatchesError = when {
                repository.individualMatchesEndpointMissing ->
                    "A rota autenticada /api/tv/matches ainda não está instalada no backend."
                repository.individualMatchesFeedError.isNotBlank() ->
                    repository.individualMatchesFeedError
                else -> ""
            }
            val rows = loadedAll.first
                .sortedWith(
                    compareByDescending<LegendaryMatch> { it.stars ?: it.cage ?: 0.0 }
                        .thenByDescending { it.date }
                        .thenBy { it.label }
                ).let(legendarySeen::stamp)
            legendaryMatches = rows
            legendaryEvents = emptyMap()
            legendaryError = repository.legendaryFeedError
            if (individualMatchesError.isNotBlank()) legendaryError = individualMatchesError

            val resolved = linkedMapOf<String, LibraryEvent>()
            val failures = mutableListOf<String>()
            // Resolva o show para TODAS as lutas, inclusive as que já têm vídeo individual.
            // Assim cada luta pode aparecer dentro do show correspondente.
            val byCompany = rows
                .mapNotNull { match -> legendaryCatalogCompany(match)?.let { it to match } }
                .groupBy({ it.first }, { it.second })

            for ((company, matches) in byCompany) {
                legendaryProgress = "Localizando shows e cards vinculados · ${company.uppercase()}…"
                try {
                    val catalogue = repository.loadCompany(company)
                    for (match in matches) {
                        resolveLegendaryEvent(match, catalogue)?.let { resolved[match.id] = it }
                    }
                    legendaryEvents = resolved.toMap()
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (_: Exception) {
                    failures += company.uppercase()
                }
            }

            legendaryLoadedToken = token
            legendaryLoadedRefreshKey = legendaryRefreshKey
            legendaryProgress = if (failures.isEmpty()) {
                "${rows.size} registros da curadoria · fontes dos shows verificadas"
            } else {
                "Catálogos indisponíveis: ${failures.joinToString(", ")}"
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: ApiException) {
            legendaryError = when {
                error.code == "TV_DEVICE_INVALID" ->
                    "O backend informou que o vínculo desta TV foi revogado ou expirou. Confira a conexão da TV."
                error.status == 401 || error.status == 503 ->
                    error.message.orEmpty().ifBlank { "A Oracle não conseguiu validar esta consulta. O vínculo da TV foi preservado." }
                error.status == 404 || error.status == 405 ->
                    "O backend ainda precisa instalar a rota /api/tv/legendary."
                else -> error.message.orEmpty().ifBlank { "Não foi possível consultar as lutas em destaque." }
            }
        } catch (error: Exception) {
            legendaryError = error.message ?: "Não foi possível carregar as lutas em destaque."
        } finally {
            legendaryLoading = false
        }
    }

    LaunchedEffect(destination, selectedCompany, libraryEvents.size) {
        if (destination != Destination.LIBRARY || selectedCompany == "TODAS" || selectedCompany == "OUTRAS") {
            companyEvents = emptyList()
            companyLoading = false
            return@LaunchedEffect
        }
        // Show the available preview immediately, then replace it with the full company file.
        companyEvents = libraryEvents.filter { it.company.equals(selectedCompany, true) }
        companyLoading = true
        try {
            val fullCatalog = repository.loadCompany(selectedCompany)
            if (fullCatalog.isNotEmpty()) companyEvents = fullCatalog
        } catch (error: Exception) {
            contentError = "Catálogo completo de $selectedCompany indisponível. Exibindo os eventos do índice inicial. ${error.message.orEmpty()}"
        } finally {
            companyLoading = false
        }
    }

    BackHandler(enabled = destination == Destination.PLAYER_TESTS && playbackGrant == null) {
        destination = Destination.ACCOUNT
    }

    BackHandler(enabled = destination == Destination.POST_PLAYBACK) {
        postPlaybackEvent = null
        postPlaybackGrant = null
        postPlaybackMessage = ""
        destination = playbackReturnDestination
    }

    BackHandler(enabled = selectedEvent != null || selectedSourceSelection != null || selectedScheduleEvent != null || selectedProduct != null || selectedCardProduct != null || selectedCardEvent != null || disconnectConfirm || checkoutUrl.isNotBlank() || showStoreQr) {
        when {
            selectedSourceSelection != null -> selectedSourceSelection = null
            selectedCardEvent != null -> selectedCardEvent = null
            selectedCardProduct != null -> {
                selectedCardProduct = null
                selectedCardProductEvent = null
                selectedCardProductLoading = false
            }
            selectedScheduleEvent != null -> selectedScheduleEvent = null
            disconnectConfirm -> disconnectConfirm = false
            else -> {
                showStoreQr = false
                selectedEvent = null
                selectedProduct = null
                checkoutUrl = ""
                playbackGrant = null
            }
        }
    }

    val hasOverlayForNavigation = selectedEvent != null || selectedSourceSelection != null ||
        selectedScheduleEvent != null || selectedProduct != null || selectedCardProduct != null ||
        selectedCardEvent != null || disconnectConfirm || checkoutUrl.isNotBlank() || showStoreQr || exitConfirm
    BackHandler(enabled = !hasOverlayForNavigation && destination == Destination.HOME && playbackGrant == null) {
        exitConfirm = true
    }
    BackHandler(enabled = !hasOverlayForNavigation && destination != Destination.HOME &&
        destination != Destination.POST_PLAYBACK && destination != Destination.PLAYER_TESTS && playbackGrant == null) {
        destination = Destination.HOME
    }

    val endEvent = postPlaybackEvent
    val postPlaybackMatches = remember(endEvent, postPlaybackGrant, legendaryMatches, legendaryEvents) {
        if (endEvent == null) emptyList() else {
            val linked = legendaryMatches.filter { match ->
                match.eventId.equals(endEvent.id, ignoreCase = true) ||
                    legendaryEvents[match.id]?.id.equals(endEvent.id, ignoreCase = true) ||
                    (match.company.equals(endEvent.company, ignoreCase = true) &&
                        match.date.take(10) == endEvent.date.take(10))
            }.map { it.toFightCardMatch() }
            val syntheticCurrent = postPlaybackGrant?.takeIf { it.matchId.isNotBlank() }?.let {
                FightCardMatch(title = it.matchTitle.ifBlank { it.title }, participants = it.matchTitle, id = it.matchId)
            }
            (endEvent.fightCard + linked + listOfNotNull(syntheticCurrent))
                .distinctBy { it.id.ifBlank { normalizeArtworkTitle(it.title) } }
        }
    }

    Box(Modifier.fillMaxSize().background(Ink)) {
        if (playbackGrant != null) {
            val activeGrant = playbackGrant!!
            PlayerScreen(
                grant = activeGrant,
                onExit = ::closeCurrentPlayback,
                onHeartbeat = {
                    val token = deviceToken
                    if (token.isNullOrBlank()) throw ApiException(401, "Esta TV foi desvinculada.")
                    repository.heartbeatPlayback(activeGrant.sessionToken, token)
                },
                onDeviceRevoked = ::disconnectThisTv,
                onSessionExpired = {
                    closeCurrentPlayback()
                    busyMessage = "A sessão deste PPV expirou por inatividade. Abra o evento novamente."
                },
                jojoPlayerEnabled = jojoPlayerEnabled,
                onFinished = ::finishCurrentPlayback,
                onProgress = { position, duration ->
                    // Player tests are isolated: never persist a sample URL as "Continuar assistindo".
                    if (activePlayerTestId == null) {
                        val eventId = activeGrant.eventId
                        if (eventId.isNotBlank()) {
                            if (duration > 0L && position >= duration - 45_000L) {
                                tvPreferences.edit().remove("resume_$eventId").remove("resume_event_id").remove("resume_company").apply()
                                if (continueWatchingEvent?.id == eventId) { continueWatchingEvent = null; continueWatchingPosition = 0L }
                            } else if (position >= 10_000L) {
                                tvPreferences.edit().putLong("resume_$eventId", position).putString("resume_event_id", eventId).apply()
                                val knownEvents = libraryEvents.toList() + companyEvents + fullCatalog + scheduleLookupEvents
                                continueWatchingEvent = knownEvents.firstOrNull { it.id == eventId }
                                    ?: continueWatchingEvent?.takeIf { it.id == eventId }
                                continueWatchingPosition = position
                            }
                        }
                    }
                },
                onDiagnosticStatus = { status ->
                    val testId = activePlayerTestId
                    if (testId != null) playerTestStatuses = playerTestStatuses + (testId to status)
                },
            )
        } else Column(Modifier.fillMaxSize()) {
            TopBar(
                destination = destination,
                connected = !deviceToken.isNullOrBlank(),
                livePpvCount = livePpvCount,
                liveNowCount = liveNowCount,
                newStoreCount = newStoreCount,
                unreadMessageCount = inboxUnreadCount,
                onNavigate = { target ->
                    if (target == Destination.STORE) markStoreSeen()
                    if (target == Destination.MESSAGES) {
                        messagesReturnDestination = destination.takeIf { it != Destination.MESSAGES } ?: Destination.HOME
                        refreshInbox()
                    }
                    destination = target
                },
                onConnect = {
                    if (!deviceToken.isNullOrBlank()) destination = Destination.ACCOUNT
                    else { destination = Destination.PAIR; if (pairing == null) startPairing() }
                },
            )
            screenStateHolder.SaveableStateProvider(destination.name) {
            when (destination) {
                Destination.PAIR -> PairingScreen(
                    pairing = pairing,
                    message = pairingError,
                    loading = pairingLoading,
                    connected = !deviceToken.isNullOrBlank(),
                    onRetry = ::startPairing,
                    onBrowse = { destination = Destination.HOME },
                    onContinue = { destination = Destination.HOME },
                )
                Destination.HOME -> {
                    val homeEventCards = remember(
                        libraryEvents.size,
                        catalogRevision,
                        individualMatchesByEventId,
                        legendaryMatchesByEventId,
                        ppvCardCandidates,
                    ) {
                        libraryEvents.map(::eventWithPpvCard)
                    }
                    HomeScreen(
                    events = homeEventCards,
                    continueWatchingEvent = continueWatchingEvent,
                    continueWatchingPosition = continueWatchingPosition,
                    onContinueWatching = { event -> playEvent(event) },
                    products = coveredPpvProducts,
                    favoriteCompanies = favoriteCompanies,
                    ownedProducts = coveredOwnedProducts,
                    error = contentError,
                    onOpenEvent = { selectedEvent = it },
                    onPlay = { requestEventSources(it) },
                    onOpenProduct = { selectedProduct = productWithCover(it) },
                    libraryLoading = libraryLoading,
                    ppvLoading = ppvLoading,
                    scheduleLoading = scheduleLoading,
                    onShowNews = { destination = Destination.NEWS },
                    onShowLibrary = { destination = Destination.LIBRARY },
                    onShowStore = ::openStore,
                    onOpenCompany = { company ->
                        selectedCompany = company
                        selectedYear = 0
                        selectedBrand = "TODAS"
                        destination = Destination.LIBRARY
                    },
                    )
                }
                Destination.NEWS -> NewsScreen(
                    events = libraryEvents.toList(),
                    scheduleEvents = liveScheduleEvents,
                    nowMillis = nowMillis,
                    refreshing = publicRefreshing,
                    refreshMessage = contentError,
                    catalogRevision = catalogRevision,
                    withCard = ::eventWithPpvCard,
                    onRefresh = { refreshPublicContent() },
                    onOpen = { selectedEvent = it },
                    onOpenSchedule = { selectedScheduleEvent = it },
                    onPlayFight = ::requestFightSources,
                    legendaryMatches = legendaryMatches,
                    legendaryEvents = legendaryEvents,
                    individualMatchesError = individualMatchesError,
                    individualMatchesLoading = individualMatchesLoading,
                    onPlayLegendary = { match -> playLegendary(match, legendaryEvents[match.id]) },
                    onOpenLegendaryEvent = { event -> selectedEvent = eventWithPpvCard(event) },
                )
                Destination.LIBRARY -> LibraryScreen(
                    allEvents = libraryEvents.toList(),
                    companyEvents = companyEvents,
                    loading = companyLoading,
                    selectedCompany = selectedCompany,
                    selectedYear = selectedYear,
                    selectedBrand = selectedBrand,
                    onlyPpv = onlyPpv,
                    onCompany = { selectedCompany = it; selectedYear = 0; selectedBrand = "TODAS" },
                    onYear = { selectedYear = it },
                    onBrand = { selectedBrand = it },
                    onTogglePpv = { onlyPpv = !onlyPpv },
                    searchQuery = searchQuery,
                    onSearch = { searchQuery = it },
                    searchPool = fullCatalog,
                    searchLoading = fullCatalogLoading,
                    continueWatchingEvent = continueWatchingEvent,
                    continueWatchingPosition = continueWatchingPosition,
                    onContinueWatching = { playEvent(it) },
                    legendaryMatches = legendaryMatches,
                    legendaryEvents = legendaryEvents,
                    onPlayLegendary = { match -> playLegendary(match, legendaryEvents[match.id]) },
                    onOpenLegendaryEvent = { event -> selectedEvent = eventWithPpvCard(event) },
                    onOpen = { selectedEvent = it },
                    onSurprise = { pool -> surprise(pool) },
                )
                Destination.STORE -> StoreScreen(
                    products = coveredPpvProducts,
                    ownedProducts = coveredOwnedProducts,
                    connected = !deviceToken.isNullOrBlank(),
                    onOpen = { selectedProduct = productWithCover(it) },
                    onOpenStoreQr = { showStoreQr = true },
                )
                Destination.LIVE -> LiveScreen(
                    entries = liveEntries,
                    scheduleEvents = liveScheduleEvents.toList(),
                    nowMillis = nowMillis,
                    refreshing = publicRefreshing,
                    connected = !deviceToken.isNullOrBlank(),
                    busyMessage = busyMessage,
                    onPlay = ::playOwnedProduct,
                    onBuy = { selectedProduct = productWithCover(it) },
                    onPair = { destination = Destination.PAIR; if (pairing == null) startPairing() },
                    onRefresh = { refreshPublicContent() },
                    onOpenWatch = { destination = Destination.WATCH },
                    onOpenSchedule = { selectedScheduleEvent = it },
                )
                Destination.EXPLORE -> LegendaryScreen(
                    matches = legendaryMatches,
                    eventsByMatch = legendaryEvents,
                    connected = !deviceToken.isNullOrBlank(),
                    loading = legendaryLoading,
                    progress = legendaryProgress,
                    error = legendaryError,
                    allCompanies = (CatalogCompanies + favoriteCompanies + libraryEvents.map { it.company } + companyEvents.map { it.company } + fullCatalog.map { it.company } + legendaryMatches.map { it.company }).filter(String::isNotBlank).distinct(),
                    watchedIds = watchedLegendaryIds,
                    ratings = personalRatings,
                    onMarkSeen = { id, seen -> setLegendaryWatched(id, seen) },
                    onRate = ::savePersonalRating,
                    onRefresh = {
                        legendaryRefreshKey += 1
                        legendaryLoadedToken = ""
                        legendaryLoadedRefreshKey = -1
                    },
                    onPlay = { match -> playLegendary(match, legendaryEvents[match.id]) },
                    onOpenEvent = { event -> selectedCardEvent = eventWithLegendaryCard(event) },
                    onPlayShow = { event -> requestEventSources(event) },
                )
                Destination.WATCH -> {
                    val watchEventCards = remember(
                        libraryEvents.size,
                        catalogRevision,
                        fullCatalog,
                        companyEvents,
                        legendaryEvents,
                        individualMatchesByEventId,
                        legendaryMatchesByEventId,
                        ppvCardCandidates,
                    ) {
                        (libraryEvents.toList() + fullCatalog + companyEvents + legendaryEvents.values)
                            .distinctBy { "${it.company}|${it.id}" }
                            .map(::eventWithPpvCard)
                    }
                    WatchScreen(
                    products = coveredOwnedProducts,
                    events = watchEventCards,
                    legendaryMatches = legendaryMatches,
                    legendaryEvents = legendaryEvents,
                    individualMatches = individualMatches,
                    connected = !deviceToken.isNullOrBlank(),
                    nowMillis = nowMillis,
                    busyMessage = busyMessage,
                    matchError = individualMatchesError,
                    loading = individualMatchesLoading || (ownedProducts.isEmpty() && ppvLoading),
                    onRefresh = {
                        refreshMyAccess()
                        legendaryRefreshKey += 1
                        legendaryLoadedToken = ""
                        legendaryLoadedRefreshKey = -1
                    },
                    onOpen = ::playOwnedProduct,
                    onPair = { destination = Destination.PAIR; if (pairing == null) startPairing() },
                    )
                }
                Destination.MESSAGES -> MessagesScreen(
                    messages = inboxMessages,
                    unreadCount = inboxUnreadCount,
                    loading = inboxLoading,
                    error = inboxError,
                    onRefresh = ::refreshInbox,
                    onMarkRead = ::markInboxMessageRead,
                    onMarkAllRead = ::markAllInboxRead,
                    onBack = { destination = messagesReturnDestination },
                )
                Destination.ACCOUNT -> AccountScreen(
                    connected = !deviceToken.isNullOrBlank(),
                    purchased = ownedProducts.map(::productWithCover),
                    jojoPlayerEnabled = jojoPlayerEnabled,
                    onToggleJojoPlayer = ::toggleJojoPlayer,
                    deviceName = Build.MODEL ?: "Android TV",
                    appVersion = com.jojo.tv.BuildConfig.VERSION_NAME,
                    message = listOf(accountMessage, activitySyncMessage).filter(String::isNotBlank).joinToString("\n"),
                    onClearCache = ::clearLocalAppCache,
                    onPreferences = { destination = Destination.PREFERENCES },
                    updateMessage = updateCheckMessage,
                    onCheckUpdate = ::checkUpdateNow,
                    onRefresh = ::refreshMyAccess,
                    onWatch = { destination = Destination.WATCH },
                    onDisconnect = { disconnectConfirm = true },
                    onPair = { destination = Destination.PAIR; if (pairing == null) startPairing() },
                    onOpenProduct = { selectedProduct = productWithCover(it) },
                    onTestPlayers = { destination = Destination.PLAYER_TESTS },
                )
                Destination.PLAYER_TESTS -> TestPlayersScreen(
                    statuses = playerTestStatuses,
                    onBack = { destination = Destination.ACCOUNT },
                    onTest = { test ->
                        activePlayerTestId = test.id
                        playerTestStatuses = playerTestStatuses + (test.id to "LOADING")
                        playbackGrant = test.grant
                    },
                    onMark = { id, result -> playerTestStatuses = playerTestStatuses + (id to result) },
                    onTestCustom = { raw ->
                        val custom = customPlayerTestCase(raw)
                        if (custom == null) false
                        else {
                            activePlayerTestId = custom.id
                            playerTestStatuses = playerTestStatuses + (custom.id to "LOADING")
                            playbackGrant = custom.grant
                            true
                        }
                    },
                )
                Destination.POST_PLAYBACK -> PostPlaybackScreen(
                    event = postPlaybackEvent,
                    completedTitle = postPlaybackGrant?.title.orEmpty(),
                    matches = postPlaybackMatches,
                    ratings = personalRatings,
                    message = postPlaybackMessage,
                    onRate = ::savePersonalRating,
                    watched = postPlaybackEvent?.id?.let { it in watchedLegendaryIds } == true,
                    onMarkSeen = { event -> setLegendaryWatched(event.id, true) },
                    onNextChronological = ::playNextChronological,
                    onRandomShow = ::playRandomShowFromEnd,
                    onRecommendedFight = ::playRecommendedFightFromEnd,
                    onReplay = {
                        val event = postPlaybackEvent
                        if (event != null && event.availableVideoSources().isNotEmpty()) {
                            postPlaybackEvent = null
                            postPlaybackGrant = null
                            destination = playbackReturnDestination
                            playEvent(event)
                        }
                    },
                    onBack = {
                        postPlaybackEvent = null
                        postPlaybackGrant = null
                        postPlaybackMessage = ""
                        destination = playbackReturnDestination
                    },
                )
                Destination.PREFERENCES -> TvPreferencesScreen(
                    favoriteCompanies = favoriteCompanies,
                    onToggleFavorite = ::toggleFavoriteCompany,
                    onClearCache = ::clearLocalAppCache,
                    onBack = { destination = Destination.ACCOUNT },
                )
            }
            }
        }

        selectedEvent?.let { event ->
            val hasPpvOffer = event.isPpv || (ppvProducts + ownedProducts).any { candidate ->
                (candidate.eventId.isNotBlank() && candidate.eventId.equals(event.id, true)) ||
                    (candidate.company.equals(event.company, true) &&
                        normalizeArtworkTitle(candidate.title) == normalizeArtworkTitle(event.title))
            }
            EventDetail(
                event = eventWithPpvCard(event),
                hasPpvOffer = hasPpvOffer,
                busyMessage = busyMessage,
                onDismiss = { selectedEvent = null },
                onViewCard = { selectedCardEvent = eventWithPpvCard(event) },
                onOpenPpv = {
                    val eventTitle = normalizeArtworkTitle(event.title + " " + event.description)
                    val match = (ppvProducts + ownedProducts).firstOrNull { candidate ->
                        (candidate.eventId.isNotBlank() && candidate.eventId.equals(event.id, true)) ||
                            (candidate.company.equals(event.company, true) &&
                                (normalizeArtworkTitle(candidate.title) == normalizeArtworkTitle(event.title) ||
                                    eventTitle.contains(normalizeArtworkTitle(candidate.title).take(10)) ||
                                    normalizeArtworkTitle(candidate.title).contains(normalizeArtworkTitle(event.title).take(10))))
                    }
                    if (match != null) {
                        selectedEvent = null
                        selectedProduct = productWithCover(match)
                    } else if (event.isPpv) {
                        selectedEvent = null
                        destination = Destination.STORE
                        busyMessage = "A oferta não está no catálogo rápido. Abra a Loja JOJO PPV para consultar a compra."
                    }
                },
                onChooseSource = { requestEventSources(event) },
            )
        }
        selectedScheduleEvent?.let { scheduled ->
            val allLibraryEvents = (libraryEvents.toList() + companyEvents + fullCatalog + scheduleLookupEvents)
                .distinctBy { "${it.company}|${it.id}" }
            val playableEvent = allLibraryEvents.asSequence()
                .filter { scheduleMatchesEvent(scheduled, it) }
                .map(::eventWithPpvCard)
                .firstOrNull { event ->
                    event.availableVideoSources().isNotEmpty() || event.fightCard.isNotEmpty()
                }
            val ownedForSchedule = ownedProducts.firstOrNull { scheduleMatchesProduct(scheduled, it) && it.watchEnabled }
            val offerForSchedule = ppvProducts.firstOrNull { scheduleMatchesProduct(scheduled, it) }
            ScheduleEventDetail(
                event = scheduled,
                nowMillis = nowMillis,
                playableEvent = playableEvent,
                ownedProduct = ownedForSchedule,
                ppvOffer = offerForSchedule,
                resolvingSources = scheduleLookupLoading,
                onChooseSource = { event -> selectedScheduleEvent = null; requestEventSources(event) },
                onViewFights = { event -> selectedScheduleEvent = null; selectedCardEvent = event },
                onPlayPpv = { playOwnedProduct(it); selectedScheduleEvent = null },
                onOpenPpv = { selectedScheduleEvent = null; destination = Destination.STORE; selectedProduct = productWithCover(it) },
                onOpenOfficial = { openOfficialPage(it) },
                onDismiss = { selectedScheduleEvent = null },
            )
        }
        pendingPlayerHelp?.let { help ->
            ProviderHelpDialog(
                provider = help.source.provider,
                title = help.title,
                onOpen = {
                    pendingPlayerHelp = null
                    playEvent(
                        help.event,
                        help.source,
                        help.title,
                        startMillis = help.startMillis,
                        skipProviderHelp = true,
                        playedMatchId = help.matchId,
                        playedMatchTitle = help.matchTitle,
                        playerMode = help.playerMode,
                    )
                },
                onDismiss = { pendingPlayerHelp = null },
            )
        }
        pendingPlayerChoice?.let { pending ->
            PlayerChoiceDialog(
                title = pending.title,
                provider = pending.source.provider,
                onChooseJojo = {
                    pendingPlayerChoice = null
                    playEvent(pending.event, pending.source, pending.title, startMillis = pending.startMillis,
                        playedMatchId = pending.matchId, playedMatchTitle = pending.matchTitle, playerMode = "jojo")
                },
                onChooseProvider = {
                    pendingPlayerChoice = null
                    playEvent(pending.event, pending.source, pending.title, startMillis = pending.startMillis,
                        playedMatchId = pending.matchId, playedMatchTitle = pending.matchTitle, playerMode = "provider")
                },
                onDismiss = { pendingPlayerChoice = null },
            )
        }
        selectedSourceSelection?.let { pending ->
            SourceChooserDialog(
                title = pending.title,
                subtitle = pending.subtitle,
                sources = pending.sources,
                onChoose = { source ->
                    playEvent(
                        pending.event,
                        source,
                        pending.title,
                        startMillis = pending.startMillis,
                        playedMatchId = pending.matchId,
                        playedMatchTitle = pending.matchTitle,
                    )
                },
                onDismiss = { selectedSourceSelection = null },
            )
        }
        selectedProduct?.let { product ->
            ProductDetail(
                product = product,
                connected = !deviceToken.isNullOrBlank(),
                checkoutUrl = checkoutUrl,
                busyMessage = busyMessage,
                owned = ownedProducts.any { owned ->
                    (product.eventId.isNotBlank() && owned.eventId == product.eventId) || owned.id == product.id
                },
                onViewCard = {
                    selectedCardProduct = product
                    val knownEvents = libraryEvents.toList() + companyEvents + fullCatalog + scheduleLookupEvents
                    selectedCardProductEvent = findLinkedPpvEvent(product, knownEvents)
                    selectedCardProductLoading = selectedCardProductEvent == null
                    if (selectedCardProductEvent == null && product.company.isNotBlank()) {
                        scope.launch {
                            val catalogue = runCatching {
                                repository.loadCompany(product.company.lowercase(Locale.ROOT))
                            }.getOrDefault(emptyList())
                            val found = findLinkedPpvEvent(product, catalogue)
                            if (selectedCardProduct?.id == product.id) {
                                selectedCardProductEvent = found
                                selectedCardProductLoading = false
                            }
                        }
                    }
                },
                onRefreshAccess = {
                    val token = deviceToken
                    if (token.isNullOrBlank()) {
                        busyMessage = "Conecte esta TV à conta usada na compra."
                    } else {
                        scope.launch {
                            busyMessage = "Consultando o pagamento confirmado…"
                            try {
                                val mine = enrichPurchasedProducts(repository.loadMyAccess(token))
                                ownedProducts.clear()
                                ownedProducts.addAll(mine)
                                val confirmed = mine.any { owned ->
                                    (product.eventId.isNotBlank() && owned.eventId == product.eventId) || owned.id == product.id
                                }
                                busyMessage = if (confirmed) {
                                    checkoutUrl = ""
                                    if (product.priceCents <= 0L) "✅ Resgate confirmado! O acesso gratuito foi liberado nesta TV."
                                    else "✅ Compra confirmada! O acesso foi liberado nesta TV."
                                } else {
                                    if (product.priceCents <= 0L) "Ainda não encontramos o resgate gratuito. Confirme na JOJO Library e tente novamente."
                                    else "Ainda não recebemos a confirmação do pagamento. Aguarde alguns instantes e verifique novamente."
                                }
                            } catch (error: Exception) {
                                busyMessage = error.message ?: "Não foi possível consultar seus acessos."
                            }
                        }
                    }
                },
                onPlayOwned = {
                    val token = deviceToken
                    if (token.isNullOrBlank()) {
                        busyMessage = "Conecte esta TV à conta que realizou a compra."
                    } else if (!playbackBusy) {
                        playbackBusy = true
                        scope.launch {
                            busyMessage = "Validando seu acesso no JOJO WATCH…"
                            try {
                                val eventId = product.eventId.ifBlank { throw IllegalStateException("Este PPV ainda não está vinculado a um evento para reprodução.") }
                                playbackGrant = repository.requestPlayback(eventId, token)
                                selectedProduct = null
                                checkoutUrl = ""
                                busyMessage = ""
                            } catch (error: Exception) {
                                busyMessage = error.message ?: "O JOJO WATCH não conseguiu liberar este conteúdo."
                            } finally {
                                playbackBusy = false
                            }
                        }
                    }
                },
                onRescueFree = {
                    val token = deviceToken
                    if (token.isNullOrBlank()) {
                        selectedProduct = null
                        destination = Destination.PAIR
                        if (pairing == null) startPairing()
                    } else {
                        scope.launch {
                            busyMessage = "Resgatando sua oferta grátis na conta JOJO desta TV…"
                            try {
                                repository.rescueFreeOffer(product.id, token)
                                val mine = enrichPurchasedProducts(repository.loadMyAccess(token))
                                ownedProducts.clear()
                                ownedProducts.addAll(mine)
                                val confirmed = mine.any { owned ->
                                    (product.eventId.isNotBlank() && owned.eventId == product.eventId) || owned.id == product.id
                                }
                                if (!confirmed) {
                                    throw IllegalStateException("O resgate foi enviado, mas o acesso ainda não apareceu. Atualize os acessos e tente novamente.")
                                }
                                checkoutUrl = ""
                                val now = System.currentTimeMillis()
                                if (product.watchEnabled && ppvCanWatchNow(product, now)) {
                                    selectedProduct = null
                                    destination = Destination.LIVE
                                    busyMessage = ""
                                } else {
                                    busyMessage = "✅ RESGATE CONFIRMADO! O acesso grátis já está na sua conta JOJO."
                                }
                            } catch (error: Exception) {
                                busyMessage = error.message ?: "Não foi possível resgatar esta oferta grátis."
                            }
                        }
                    }
                },
                onDismiss = { selectedProduct = null; checkoutUrl = ""; busyMessage = "" },
                onBuy = {
                    val token = deviceToken
                    if (token.isNullOrBlank()) {
                        selectedProduct = null
                        destination = Destination.PAIR
                        if (pairing == null) startPairing()
                    } else {
                        scope.launch {
                            busyMessage = "Criando checkout seguro…"
                            try {
                                checkoutUrl = repository.startCheckout(product.id, token)
                                busyMessage = "Escaneie o QR Code e conclua o pagamento no celular."
                            } catch (error: Exception) {
                                busyMessage = error.message ?: "Checkout para TV ainda não está habilitado no backend."
                            }
                        }
                    }
                },
            )
        }
        selectedCardProduct?.let { product ->
            val schedule = formatEventSchedule(product.eventDate, product.eventTime, System.currentTimeMillis())
            val knownEvents = libraryEvents.toList() + companyEvents + fullCatalog + scheduleLookupEvents
            val linkedEvent = selectedCardProductEvent ?: findLinkedPpvEvent(product, knownEvents)
            val linkedCard = mergeLinkedFightCard(product.fightCard, linkedEvent?.fightCard.orEmpty())
            val playbackEvent = linkedEvent ?: LibraryEvent(
                id = product.eventId.ifBlank { product.id },
                company = product.company,
                title = product.title,
                date = product.eventDate.take(10),
                year = product.eventDate.take(4).toIntOrNull() ?: 0,
                thumbnail = product.posterUrl,
                description = product.description,
                durationSeconds = 0.0,
                isPpv = true,
                brand = "PPV",
                fightCard = linkedCard,
            )
            FightCardDialog(
                title = product.title,
                subtitle = "${product.company} · ${schedule.dateLabel}${schedule.timeLabel.takeIf(String::isNotBlank)?.let { " · $it" }.orEmpty()}",
                fightCard = linkedCard,
                emptyMessage = if (selectedCardProductLoading) {
                    "Localizando as lutas vinculadas deste PPV no Acervo…"
                } else {
                    "Este PPV ainda não possui lutas vinculadas no catálogo."
                },
                showSourcesAvailable = linkedEvent?.availableVideoSources()?.isNotEmpty() == true,
                onChooseSources = { match ->
                    selectedCardProduct = null
                    selectedCardProductEvent = null
                    selectedCardProductLoading = false
                    requestFightSources(playbackEvent, match)
                },
                onDismiss = {
                    selectedCardProduct = null
                    selectedCardProductEvent = null
                    selectedCardProductLoading = false
                },
            )
        }
        selectedCardEvent?.let { event ->
            // Prefere o card do próprio catálogo; se não houver, usa o do PPV correspondente na loja.
            val matches = event.fightCard.ifEmpty {
                ppvProducts.firstOrNull { candidate ->
                    candidate.fightCard.isNotEmpty() && (
                        (candidate.eventId.isNotBlank() && candidate.eventId.equals(event.id, true)) ||
                            (candidate.company.equals(event.company, true) &&
                                normalizeArtworkTitle(candidate.title) == normalizeArtworkTitle(event.title))
                        )
                }?.fightCard.orEmpty()
            }
            FightCardDialog(
                title = event.title,
                subtitle = listOf(event.company, event.date).filter(String::isNotBlank).joinToString(" · "),
                fightCard = matches,
                emptyMessage = "O catálogo da JOJO Library ainda não trouxe o card deste show.",
                showSourcesAvailable = event.availableVideoSources().isNotEmpty(),
                onChooseSources = { match -> requestFightSources(event, match) },
                onDismiss = { selectedCardEvent = null },
            )
        }
        if (disconnectConfirm) {
            ModalScrim(onDismiss = { disconnectConfirm = false }) {
                Column(
                    Modifier.fillMaxWidth(0.58f).clip(RoundedCornerShape(20.dp)).background(Panel).padding(28.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    androidx.tv.material3.Text("Desvincular esta TV?", color = White, fontSize = 25.sp, fontWeight = FontWeight.Bold)
                    androidx.tv.material3.Text("Apenas esta televisão será desconectada. Suas compras e sua conta JOJO continuam intactas.", color = Muted, fontSize = 15.sp)
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        FocusAction("CANCELAR", onClick = { disconnectConfirm = false })
                        FocusAction("DESVINCULAR TV", accent = true, initialFocus = true, onClick = { disconnectThisTv() })
                    }
                }
            }
        }
        if (exitConfirm) {
            ModalScrim(onDismiss = { exitConfirm = false }) {
                Column(
                    Modifier.fillMaxWidth(0.58f).clip(RoundedCornerShape(20.dp)).background(Panel).padding(28.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    androidx.tv.material3.Text("SAIR DO JOJO TV?", color = White, fontSize = 25.sp, fontWeight = FontWeight.Black)
                    androidx.tv.material3.Text(
                        "Você está na tela inicial. Deseja fechar o aplicativo ou continuar assistindo?",
                        color = Muted, fontSize = 15.sp,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        FocusAction("CONTINUAR NO APP", primary = true, initialFocus = true, onClick = { exitConfirm = false })
                        FocusAction("SAIR DO APP", accent = true, onClick = {
                            exitConfirm = false
                            context.findActivity()?.finish()
                        })
                    }
                }
            }
        }
        if (showStoreQr) {
            StoreQrDialog(url = NetworkApi.PPV_API, onDismiss = { showStoreQr = false })
        }
        availableUpdate?.let { update ->
            UpdateDialog(
                update = update,
                phase = updatePhase,
                progress = updateProgress,
                bytesLabel = updateBytesLabel,
                error = updateError,
                onStart = ::startUpdate,
                onOpenSettings = { updater.openInstallPermissionSettings() },
                onDismiss = {
                    if (!updateBusy) {
                        availableUpdate = null
                        updatePhase = UpdatePhase.IDLE
                    }
                },
            )
        }
    }
}

@Composable
private fun TopBar(
    destination: Destination,
    connected: Boolean,
    livePpvCount: Int,
    liveNowCount: Int,
    newStoreCount: Int,
    unreadMessageCount: Int,
    onNavigate: (Destination) -> Unit,
    onConnect: () -> Unit,
) {
    Row(
        Modifier.fillMaxWidth().background(Color(0xFF0E0D1A)).padding(horizontal = 32.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(
            Modifier.weight(1f).horizontalScroll(rememberScrollState()),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Column(Modifier.width(96.dp)) {
                androidx.tv.material3.Text("JOJO", color = White, fontSize = 25.sp, fontWeight = FontWeight.Black, letterSpacing = 2.sp)
                androidx.tv.material3.Text("TV", color = Magenta, fontSize = 13.sp, fontWeight = FontWeight.Bold, letterSpacing = 5.sp)
            }
            FocusAction("INÍCIO", selected = destination == Destination.HOME, compact = true) { onNavigate(Destination.HOME) }
            // Aba própria: fica colorida e com o número de transmissões quando há algo ao vivo.
            FocusAction(
                "AO VIVO",
                selected = destination == Destination.LIVE,
                compact = true,
                live = liveNowCount > 0,
                // Com transmissão no ar: vermelho e piscando. Só aviso de "hoje": número fixo, sem piscar.
                badgeText = when {
                    liveNowCount > 0 -> "($liveNowCount)"
                    livePpvCount > 0 -> "($livePpvCount)"
                    else -> null
                },
            ) { onNavigate(Destination.LIVE) }
            listOf(
                Destination.NEWS to "NOVIDADES",
                Destination.LIBRARY to "ACERVO",
                Destination.EXPLORE to "★ LUTAS EM DESTAQUE",
                Destination.WATCH to "PPVs EM DESTAQUE",
            ).forEach { (item, label) ->
                if (item == Destination.EXPLORE) {
                    // Aba de destaque: sempre com cor própria para chamar atenção.
                    FocusAction(label, selected = destination == item, compact = true, accent = true) { onNavigate(item) }
                } else {
                    FocusAction(label, selected = destination == item, compact = true) { onNavigate(item) }
                }
            }
        }
        if (connected) {
            FocusAction(
                "MENSAGENS",
                selected = destination == Destination.MESSAGES,
                compact = true,
                accent = true,
                badgeText = unreadMessageCount.takeIf { it > 0 }?.let { "(${it.coerceAtMost(99)})" },
            ) { onNavigate(Destination.MESSAGES) }
        }
        FocusAction(
            "✦ LOJA",
            selected = destination == Destination.STORE,
            compact = true,
            accent = true,
            live = liveNowCount > 0,
            badgeText = when {
                newStoreCount > 0 -> "($newStoreCount)"
                liveNowCount > 0 -> "(AO VIVO)"
                else -> null
            },
        ) { onNavigate(Destination.STORE) }
        FocusAction(if (connected) "CONTA" else "CONECTAR TV", selected = destination in setOf(Destination.PAIR, Destination.ACCOUNT, Destination.PREFERENCES, Destination.PLAYER_TESTS), compact = true, accent = true, onClick = onConnect)
    }
}

@Composable
private fun HomeScreen(
    events: List<LibraryEvent>,
    continueWatchingEvent: LibraryEvent?,
    continueWatchingPosition: Long,
    onContinueWatching: (LibraryEvent) -> Unit,
    products: List<PpvProduct>,
    favoriteCompanies: Set<String>,
    ownedProducts: List<PpvProduct>,
    error: String,
    onOpenEvent: (LibraryEvent) -> Unit,
    onPlay: (LibraryEvent) -> Unit,
    onOpenProduct: (PpvProduct) -> Unit,
    libraryLoading: Boolean,
    ppvLoading: Boolean,
    scheduleLoading: Boolean,
    onShowNews: () -> Unit,
    onShowLibrary: () -> Unit,
    onShowStore: () -> Unit,
    onOpenCompany: (String) -> Unit,
) {
    val recentEvents = remember(events) {
        // O repositório já limita os eventos recentes. Não descartar um show só porque
        // o feed ainda não publicou um pôster; RemoteCover mantém o card identificável.
        events
    }
    val featured = remember(recentEvents) {
        recentEvents.filter { it.availableVideoSources().isNotEmpty() }.maxByOrNull { it.date }
    }
    val latestPpv = remember(recentEvents) {
        recentEvents.filter { it.isPpv }.sortedByDescending { it.date }.take(15)
    }
    val latestNews = remember(recentEvents) {
        recentEvents.sortedWith(
            compareByDescending<LibraryEvent> { it.date.take(10) }.thenBy { it.title }
        ).take(15)
    }
    LazyColumn(contentPadding = PaddingValues(start = 42.dp, end = 42.dp, top = 22.dp, bottom = 40.dp), verticalArrangement = Arrangement.spacedBy(26.dp)) {
        item { HeroBanner(featured, onPlay, onOpenEvent, loading = libraryLoading) }
        if (error.isNotBlank()) item { StatusLine(error) }
        if (continueWatchingEvent != null && continueWatchingPosition > 0L) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    SectionHeader("CONTINUAR ASSISTINDO", "Retome de onde você parou", onShowLibrary)
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        EventCard(continueWatchingEvent, Modifier.width(270.dp)) { onContinueWatching(it) }
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            androidx.tv.material3.Text(continueWatchingEvent.title, color = White, fontSize = 18.sp, fontWeight = FontWeight.Bold, maxLines = 2)
                            androidx.tv.material3.Text("Parou em ${formatDuration(continueWatchingPosition / 1000.0)}", color = Muted, fontSize = 13.sp)
                            FocusAction("CONTINUAR", primary = true, onClick = { onContinueWatching(continueWatchingEvent) })
                        }
                    }
                }
            }
        }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                SectionHeader("NOVIDADES", "Últimos shows e eventos adicionados", onShowNews)
                EventRail(latestNews, onOpenEvent)
            }
        }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                SectionHeader("PPVs E EVENTOS RECENTES", "${latestPpv.size} em destaque", onShowLibrary)
                if (latestPpv.isEmpty()) LoadingRail("PPVs e eventos em destaque", libraryLoading) else EventRail(latestPpv, onOpenEvent)
            }
        }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                SectionHeader("LOJA JOJO PPV", "Compre pelo celular", onShowStore)
                if (products.isEmpty()) LoadingRail("Ofertas PPV", ppvLoading)
                else PpvRail(products.take(12), ownedProducts, onOpenProduct)
            }
        }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                SectionHeader("COMPANHIAS", "Escolha uma e navegue por ano", onShowLibrary)
                val allCompanies = listOf("WWE", "WCW", "ECW", "TNA", "ROH", "NJPW", "NXT", "AEW", "LUCHA", "STARDOM")
                val orderedCompanies = allCompanies.sortedWith(compareByDescending<String> { it in favoriteCompanies }.thenBy { allCompanies.indexOf(it) })
                LazyRow(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                    items(orderedCompanies, key = { it }) { company ->
                        val cover = events.firstOrNull { it.company.equals(company, true) && it.thumbnail.isNotBlank() }?.thumbnail
                            ?: companyFallbackArtwork(company)
                        CompanyImageCard(company, cover, company in favoriteCompanies, Modifier.width(190.dp)) { onOpenCompany(company) }
                    }
                }
            }
        }
    }
}

@Composable
private fun HeroBanner(
    event: LibraryEvent?,
    onPlay: (LibraryEvent) -> Unit,
    onDetails: (LibraryEvent) -> Unit,
    loading: Boolean = false,
) {
    Box(Modifier.fillMaxWidth().height(290.dp).clip(RoundedCornerShape(24.dp)).background(Panel)) {
        if (event != null) {
            RemoteCover(event.thumbnail, "Capa de ${event.title}", Modifier.fillMaxSize(), event.company)
        }
        Box(
            Modifier.fillMaxSize().background(
                Brush.horizontalGradient(listOf(Color(0xFA080812), Color(0xD9080812), Color(0x40080812)))
            )
        )
        Column(
            Modifier.align(Alignment.CenterStart).fillMaxWidth(0.76f).padding(start = 34.dp, top = 24.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (event == null) {
                androidx.tv.material3.Text("JOJO TV", color = White, fontSize = 40.sp, fontWeight = FontWeight.Black)
                LoadingRail("Acervo com vídeo", loading)
            } else {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Tag("DESTAQUE DO ARQUIVO", Gold)
                    Tag(event.company, White)
                }
                androidx.tv.material3.Text(event.title, color = White, fontSize = 36.sp, fontWeight = FontWeight.Black, maxLines = 2, overflow = TextOverflow.Ellipsis)
                androidx.tv.material3.Text(
                    listOf(if (event.isPpv) "PPV" else event.show, formatDuration(event.durationSeconds), event.date)
                        .filter(String::isNotBlank).joinToString("  •  "),
                    color = Muted, fontSize = 15.sp,
                )
                if (event.description.isNotBlank()) {
                    androidx.tv.material3.Text(event.description, color = Muted, fontSize = 14.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
            }
            Spacer(Modifier.height(4.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                if (event != null) {
                    FocusAction("ASSISTIR AGORA", primary = true) { onPlay(event) }
                    FocusAction("VER DETALHES") { onDetails(event) }
                }
            }
        }
    }
}

@Composable
private fun Tag(text: String, color: Color) {
    androidx.tv.material3.Text(
        text,
        color = color,
        fontSize = 11.sp,
        fontWeight = FontWeight.Bold,
        letterSpacing = 1.sp,
        modifier = Modifier.clip(RoundedCornerShape(5.dp)).background(Color(0x33FFFFFF)).padding(horizontal = 8.dp, vertical = 4.dp),
    )
}

@Composable
private fun NewsScreen(
    events: List<LibraryEvent>,
    scheduleEvents: List<ScheduledLiveEvent>,
    nowMillis: Long,
    refreshing: Boolean,
    refreshMessage: String,
    catalogRevision: Int,
    withCard: (LibraryEvent) -> LibraryEvent,
    onRefresh: () -> Unit,
    onOpen: (LibraryEvent) -> Unit,
    onOpenSchedule: (ScheduledLiveEvent) -> Unit,
    onPlayFight: (LibraryEvent, FightCardMatch) -> Unit,
    legendaryMatches: List<LegendaryMatch>,
    legendaryEvents: Map<String, LibraryEvent>,
    individualMatchesError: String,
    individualMatchesLoading: Boolean,
    onPlayLegendary: (LegendaryMatch) -> Unit,
    onOpenLegendaryEvent: (LibraryEvent) -> Unit,
) {
    // Lutas individuais aprovadas: inclui vídeo próprio e trecho vinculado a um show.
    val individualByAdded = remember(legendaryMatches) {
        legendaryMatches
            .filter { it.hasIndividualVideoPlayback() }
            .sortedWith(compareByDescending<LegendaryMatch> { it.addedAtMillis }.thenByDescending { it.date })
    }
    val recentCutoffDate = remember(nowMillis) {
        SimpleDateFormat("yyyy-MM-dd", Locale.ROOT)
            .format(Date(nowMillis - 60L * 24L * 60L * 60L * 1000L))
    }
    var contentType by rememberSaveable { mutableStateOf(0) }
    val recentEvents = remember(events, catalogRevision, recentCutoffDate) {
        events.asSequence()
            .filter(::isDisplayableEventTitle)
            .filter { it.thumbnail.isNotBlank() }
            .filter { it.date.take(10) >= recentCutoffDate }
            .sortedWith(compareByDescending<LibraryEvent> { it.date.take(10) }.thenBy { it.title })
            .toList()
    }
    val fightIndex by produceState(ExploreIndex(), recentEvents.size, catalogRevision) {
        value = withContext(Dispatchers.Default) { buildExploreIndex(recentEvents, emptyList(), withCard) }
    }
    val latest = recentEvents.take(24)
    val latestFights = remember(fightIndex) {
        fightIndex.fights
            .filter {
                it.event.thumbnail.isNotBlank() &&
                    (it.match.sources.isNotEmpty() || it.event.availableVideoSources().isNotEmpty())
            }
            .sortedWith(compareByDescending<FightRef> { it.event.date.take(10) }.thenBy { it.event.title })
            .take(40)
    }
    val recentWindow = nowMillis - 7L * 24L * 60L * 60L * 1000L
    val futureWindow = nowMillis + 30L * 24L * 60L * 60L * 1000L
    val upcoming = scheduleEvents
        .filter { event ->
            val start = event.startsAtMillis()
            val hasPlayableCard = events.any { video ->
                video.company.equals(event.company, true) &&
                    video.date.take(10) == event.date.take(10) &&
                    video.thumbnail.isNotBlank() && video.availableVideoSources().isNotEmpty() &&
                    (normalizeArtworkTitle(video.title).contains(normalizeArtworkTitle(event.title)) ||
                        normalizeArtworkTitle(event.title).contains(normalizeArtworkTitle(video.title)))
            }
            hasPlayableCard && (event.isTodayOrActive(nowMillis) || (start != null && start in recentWindow..futureWindow))
        }
        .distinctBy { "${it.company}|${it.date.take(10)}|${normalizeArtworkTitle(it.title)}" }
        .sortedBy { it.startsAt.ifBlank { it.date } }
        .take(20)
    Column(Modifier.fillMaxSize().padding(horizontal = 42.dp, vertical = 24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                androidx.tv.material3.Text("NOVIDADES", color = White, fontSize = 31.sp, fontWeight = FontWeight.Bold)
                androidx.tv.material3.Text("Shows em ordem cronológica pela data do programa — e agenda oficial sem depender da loja.", color = Muted, fontSize = 15.sp)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                FocusAction("SHOWS COMPLETOS", selected = contentType == 0, compact = true) { contentType = 0 }
                FocusAction("LUTAS INDIVIDUAIS", selected = contentType == 1, compact = true) { contentType = 1 }
                FocusAction(if (refreshing) "ATUALIZANDO…" else "ATUALIZAR ACERVO", compact = true, onClick = onRefresh)
            }
        }
        if (refreshMessage.isNotBlank()) StatusLine(refreshMessage)
        if (contentType == 1 && individualMatchesError.isNotBlank()) StatusLine(individualMatchesError)
        if (contentType == 1 && individualMatchesLoading && latestFights.isEmpty() && individualByAdded.isEmpty()) {
            LoadingRail("lutas individuais e fontes aprovadas", true)
        }
        LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(16.dp), contentPadding = PaddingValues(bottom = 36.dp)) {
            if (contentType == 0) {
                if (latest.isEmpty()) {
                    item { EmptyRail(if (refreshing) "Carregando os shows completos…" else "Nenhum show com imagem e vídeo encontrado.") }
                } else {
                    items(latest.chunked(4)) { row ->
                        Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                            row.forEach { event -> EventCard(event, Modifier.weight(1f), onOpen) }
                            repeat(4 - row.size) { Spacer(Modifier.weight(1f)) }
                        }
                    }
                }
            } else {
                if (latestFights.isNotEmpty()) {
                    item { androidx.tv.material3.Text("${latestFights.size} lutas individuais vinculadas a shows recentes", color = Muted, fontSize = 13.sp) }
                    items(latestFights, key = { "news-fight-${it.event.company}-${it.event.id}-${it.match.id}-${it.match.title}" }) { ref ->
                        NewsFightRow(ref) { onPlayFight(ref.event, ref.match) }
                    }
                }
                if (individualByAdded.isNotEmpty()) {
                    item {
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            androidx.tv.material3.Text("LUTAS INDIVIDUAIS · MAIS RECENTES ADICIONADAS", color = White, fontSize = 19.sp, fontWeight = FontWeight.Bold)
                            androidx.tv.material3.Text(
                                "Ordem de postagem no acervo, não a data da luta: o que acabou de ser adicionado vem primeiro.",
                                color = Muted, fontSize = 12.sp,
                            )
                        }
                    }
                    items(individualByAdded.take(30), key = { "news-added-${it.id}" }) { match ->
                        LegendaryFightRow(
                            match = match,
                            event = legendaryEvents[match.id],
                            onPlay = { onPlayLegendary(match) },
                            onOpenEvent = { event -> onOpenLegendaryEvent(event) },
                        )
                    }
                } else if (latestFights.isEmpty()) {
                    item {
                        EmptyRail(
                            if (refreshing) "Carregando as lutas individuais…"
                            else if (individualMatchesError.isNotBlank()) "A lista de lutas individuais aguarda a integração autenticada com a Oracle."
                            else "Nenhuma luta individual aprovada com vídeo foi encontrada. Conecte a TV à conta e atualize o acervo."
                        )
                    }
                }
            }
            if (upcoming.isNotEmpty()) {
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        androidx.tv.material3.Text("EVENTOS RECENTES E PRÓXIMOS", color = White, fontSize = 22.sp, fontWeight = FontWeight.Bold)
                        androidx.tv.material3.Text("Cards clicáveis com agenda oficial; Assistir só aparece quando existe fonte de vídeo compatível.", color = Muted, fontSize = 13.sp)
                    }
                }
                items(upcoming, key = { "news-schedule-${it.id}" }) { event ->
                    ScheduleEventCard(event, nowMillis, onOpenSchedule)
                }
            }
        }
    }
}

/** Uma luta do Explorar: o evento, a luta, os lutadores e se ela tem fonte própria (luta solo). */
private fun legendaryCatalogCompany(match: LegendaryMatch): String? {
    val fromEventId = match.eventId.substringBefore('|').trim().lowercase()
    val raw = if (CatalogCompanies.any { it.equals(fromEventId, true) }) {
        fromEventId
    } else {
        match.company.substringBefore('/').trim().lowercase()
    }
    return when (raw) {
        "wwf", "world wrestling entertainment" -> "wwe"
        "new japan pro wrestling" -> "njpw"
        "ring of honor" -> "roh"
        "impact wrestling" -> "tna"
        "world wonder ring stardom" -> "stardom"
        "all elite wrestling" -> "aew"
        else -> raw.takeIf { code -> CatalogCompanies.any { it.equals(code, true) } }
    }
}

private fun normalizeLegendaryEventTitle(value: String): String =
    normalizeArtworkTitle(
        value.replace(Regex("\\b(?:19|20)\\d{2}\\b"), " ")
            .replace(Regex("^(?:WWE|WWF|NJPW|AEW|TNA|ROH|NXT|WCW|ECW|STARDOM)[:\\s-]+", RegexOption.IGNORE_CASE), "")
    )

private fun resolveLegendaryEvent(match: LegendaryMatch, catalogue: List<LibraryEvent>): LibraryEvent? {
    val rawId = match.eventId.trim()
    if (rawId.isNotBlank()) {
        val idPart = rawId.substringAfter('|', rawId)
        val exactId = catalogue.filter { event ->
            event.id.equals(rawId, true) ||
                event.id.equals(idPart, true) ||
                "${event.company.lowercase()}|${event.id}".equals(rawId, true)
        }
        if (exactId.size == 1) return exactId.single()
    }

    val sameDate = catalogue.filter { it.date.take(10) == match.date }
    val target = normalizeLegendaryEventTitle(match.title)
    if (target.isBlank()) return null
    val exact = sameDate.filter { normalizeLegendaryEventTitle(it.title) == target }
    if (exact.size == 1) return exact.single()
    val related = sameDate.filter {
        val title = normalizeLegendaryEventTitle(it.title)
        title.length >= 5 && target.length >= 5 && (title.contains(target) || target.contains(title))
    }
    return related.singleOrNull()
}

private data class FightRef(
    val event: LibraryEvent,
    val match: FightCardMatch,
    val names: List<String>,
    val nameKeys: Set<String>,
    val solo: Boolean,
)

private data class ExploreIndex(
    val fights: List<FightRef> = emptyList(),
    /** (nome normalizado, nome de exibição, quantidade de lutas), em ordem alfabética. */
    val wrestlers: List<Triple<String, String, Int>> = emptyList(),
)

@Composable
private fun NewsFightRow(ref: FightRef, onPlay: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickFocus(onClick = onPlay)
            .clip(RoundedCornerShape(16.dp)).background(Panel).padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(15.dp),
    ) {
        RemoteCover(ref.event.thumbnail, "Capa de ${ref.event.title}", Modifier.width(150.dp).height(86.dp), ref.event.company)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            androidx.tv.material3.Text(ref.match.title, color = White, fontSize = 18.sp, fontWeight = FontWeight.Bold, maxLines = 2)
            androidx.tv.material3.Text("${ref.event.company} · ${ref.event.title} · ${ref.event.date.take(10)}", color = Cyan, fontSize = 12.sp, maxLines = 1)
            androidx.tv.material3.Text(
                if (ref.solo) "Vídeo individual próprio" else "Reprodução pelo show completo",
                color = if (ref.solo) Gold else Muted,
                fontSize = 11.sp,
            )
        }
        FocusAction(if (ref.solo) "ASSISTIR LUTA" else "VER NO SHOW", primary = ref.solo, compact = true, onClick = onPlay)
    }
}

private val WrestlerSplit = Regex("\\s+(?:vs\\.?|v\\.?|versus|def\\.?|defeated)\\s+|\\s+&\\s+|\\s*,\\s*|\\s+and\\s+|\\s*/\\s*", RegexOption.IGNORE_CASE)
private val ParenText = Regex("\\(.*?\\)")

private fun wrestlerNames(text: String): List<String> =
    text.split(WrestlerSplit)
        .map { it.replace(ParenText, "").replace(Regex("\\s+"), " ").trim(' ', '.', '-', ':', '"') }
        .filter { it.length in 3..40 && it.any(Char::isLetter) }
        .distinct()

/** Monta o índice fora da thread principal. Só entra luta cujo show tem vídeo OU que tem fonte própria vinculada. */
private fun buildExploreIndex(
    events: List<LibraryEvent>,
    products: List<PpvProduct>,
    withCard: (LibraryEvent) -> LibraryEvent,
): ExploreIndex {
    val known = events.map { "${it.company.lowercase()}|${normalizeArtworkTitle(it.title)}" }.toHashSet()
    // PPVs da loja com card que não existem no acervo viram eventos só para o Explorar.
    val shells = products.filter { it.fightCard.isNotEmpty() }
        .filter { "${it.company.lowercase()}|${normalizeArtworkTitle(it.title)}" !in known }
        .distinctBy { it.eventId.ifBlank { it.id } }
        .map { product ->
            LibraryEvent(
                id = product.eventId.ifBlank { product.id }, company = product.company.uppercase(), title = product.title,
                date = product.eventDate.take(10), year = product.eventDate.take(4).toIntOrNull() ?: 0,
                thumbnail = product.posterUrl, description = product.description, durationSeconds = 0.0,
                show = "PPV", isPpv = true, fightCard = product.fightCard,
            )
        }
    val fights = ArrayList<FightRef>()
    val seen = HashSet<String>()
    val display = HashMap<String, String>()
    val counts = HashMap<String, Int>()
    for (raw in events + shells) {
        val event = withCard(raw)
        if (event.fightCard.isEmpty() || !isDisplayableEventTitle(event)) continue
        for (match in event.fightCard) {
            val solo = match.sources.isNotEmpty()
            if (!seen.add("${event.company}|${event.id}|${match.id}|${match.title}")) continue
            val names = wrestlerNames(match.participants.ifBlank { match.title })
            val keys = names.map(::normalizeSearch).filter { it.isNotBlank() }.toSet()
            fights += FightRef(event, match, names, keys, solo)
            names.forEach { name ->
                val key = normalizeSearch(name)
                if (key.isNotBlank()) {
                    display.putIfAbsent(key, name)
                    counts[key] = (counts[key] ?: 0) + 1
                }
            }
        }
    }
    fights.sortByDescending { it.event.date }
    return ExploreIndex(
        fights = fights,
        wrestlers = display.entries.map { Triple(it.key, it.value, counts[it.key] ?: 0) }.sortedBy { it.second },
    )
}

@Composable
private fun LegendaryScreen(
    matches: List<LegendaryMatch>,
    eventsByMatch: Map<String, LibraryEvent>,
    connected: Boolean,
    loading: Boolean,
    progress: String,
    error: String,
    allCompanies: List<String>,
    watchedIds: Set<String>,
    ratings: Map<String, Int>,
    onMarkSeen: (String, Boolean) -> Unit,
    onRate: (String, Int) -> Unit,
    onRefresh: () -> Unit,
    onPlay: (LegendaryMatch) -> Unit,
    onOpenEvent: (LibraryEvent) -> Unit,
    onPlayShow: (LibraryEvent) -> Unit,
) {
    var selectedCompany by rememberSaveable { mutableStateOf("TODAS") }
    var selectedBrand by rememberSaveable { mutableStateOf("TODAS") }
    var selectedYear by rememberSaveable { mutableStateOf(0) }
    var selectedVideoType by rememberSaveable { mutableStateOf("TODAS") }
    var onlyIndividualMatches by rememberSaveable { mutableStateOf(true) }
    var searchDraft by rememberSaveable { mutableStateOf("") }
    var appliedSearch by rememberSaveable { mutableStateOf("") }
    var pageIndex by rememberSaveable { mutableStateOf(0) }
    var picker by rememberSaveable { mutableStateOf("") }
    var shuffleKey by rememberSaveable { mutableStateOf(0) }
    var lastShowSelection by rememberSaveable { mutableStateOf("") }
    var lastFightSelection by rememberSaveable { mutableStateOf("") }

    fun brandFor(match: LegendaryMatch): String {
        val event = eventsByMatch[match.id]
        return if (match.hasIndividualVideoPlayback()) {
            "LUTA INDIVIDUAL"
        } else if (event != null) {
            event.brand.ifBlank { event.show }.ifBlank { if (event.isPpv) "PPV" else "OUTROS" }
        } else {
            "PPV"
        }
    }

    // Uma luta individual só é reproduzível como luta se tiver vídeo próprio ou ponto de início no show.
    val playableMatches = remember(matches, eventsByMatch) {
        matches.filter { match ->
            val hasVideo = match.hasIndividualVideoPlayback() ||
                (!match.individual && (match.videoShow != null ||
                    eventsByMatch[match.id]?.availableVideoSources()?.isNotEmpty() == true))
            val wellRated = (match.stars ?: 0.0) >= 4.25 || (match.cage ?: 0.0) >= 8.0
            // Approved individual-video rows remain useful even while Oracle ratings are unavailable.
            hasVideo && (wellRated || (match.individual && match.hasIndividualVideoPlayback()))
        }
    }
    // Exibe todas as companhias recebidas, mesmo que ainda não tenham luta com vídeo próprio.
    val companyOptions = remember(matches, allCompanies) {
        (listOf("TODAS") + (allCompanies + matches.map { it.company })
            .map { it.trim().uppercase(Locale.ROOT) }.filter(String::isNotBlank).distinct().sorted()).distinct()
    }
    val brandOptions = remember(playableMatches, eventsByMatch) {
        (listOf("TODAS") + playableMatches.map(::brandFor).distinct().sorted()).distinct()
    }
    val yearOptions = remember(playableMatches) {
        playableMatches.mapNotNull { it.date.take(4).toIntOrNull() }.distinct().sortedDescending()
    }
    val ratedMatches = remember(playableMatches, selectedCompany, selectedYear) {
        filterLegendaryRows(playableMatches, selectedCompany, selectedYear, "TODAS")
    }
    val searchTokens = remember(appliedSearch) {
        normalizeSearch(appliedSearch).split(' ').filter(String::isNotBlank)
    }
    val filteredMatches = remember(ratedMatches, selectedBrand, selectedVideoType, eventsByMatch, searchTokens, onlyIndividualMatches, shuffleKey) {
        ratedMatches.filter { match ->
            (!onlyIndividualMatches || match.hasIndividualVideoPlayback()) &&
                (selectedVideoType == "TODAS" ||
                (selectedVideoType == "LUTAS INDIVIDUAIS" && match.hasIndividualVideoPlayback()) ||
                (selectedVideoType == "SHOW COMPLETO" && (
                    match.videoShow != null ||
                        eventsByMatch[match.id]?.availableVideoSources()?.isNotEmpty() == true
                    ))) &&
                (selectedBrand == "TODAS" || brandFor(match).equals(selectedBrand, ignoreCase = true)) &&
                (searchTokens.isEmpty() || run {
                    val event = eventsByMatch[match.id]
                    val searchable = normalizeSearch(
                        listOf(
                            match.label, match.title, match.company, match.date,
                            event?.title.orEmpty(), event?.brand.orEmpty(), event?.show.orEmpty(),
                        ).joinToString(" ")
                    )
                    searchTokens.all { token -> searchable.contains(token) }
                })
        }.shuffled()
    }
    fun eventForMatch(match: LegendaryMatch): LibraryEvent? {
        val resolved = eventsByMatch[match.id]
        if (resolved != null) {
            val mergedSources = (resolved.availableVideoSources() + listOfNotNull(match.videoShow))
                .distinctBy { it.url }
            return resolved.copy(sources = mergedSources)
        }
        val source = match.videoShow ?: return null
        return LibraryEvent(
            id = match.eventId.substringAfter('|', match.eventId).ifBlank { match.id },
            company = match.company,
            title = match.title,
            date = match.date,
            year = match.date.take(4).toIntOrNull() ?: 0,
            thumbnail = match.photoUrl,
            description = match.label,
            durationSeconds = 0.0,
            sources = listOf(source),
        )
    }
    val showRows = remember(filteredMatches, eventsByMatch, onlyIndividualMatches, shuffleKey) {
        if (onlyIndividualMatches) emptyList()
        else {
            val candidates = filteredMatches.mapNotNull { match -> eventForMatch(match)?.let { it to match } }
                .groupBy { "${it.first.company.lowercase(Locale.ROOT)}|${it.first.id}" }
                .values.map { group ->
                    val event = group.first().first
                    val linked = group.map { it.second }.distinctBy { it.id }
                    val highlight = linked.maxByOrNull { it.stars ?: it.cage ?: 0.0 }
                    Triple(event, linked, highlight)
                }
            val previous = lastShowSelection.split("|").filter(String::isNotBlank).toSet()
            val fresh = candidates.filterNot { it.first.id in previous }
            (if (shuffleKey > 0 && fresh.size >= minOf(5, candidates.size)) fresh else candidates)
                .shuffled().take(5)
        }
    }
    val pageItemCount = if (onlyIndividualMatches) filteredMatches.size else showRows.size
    val pageCount = 1
    val safePage = 0
    val visibleMatches = remember(filteredMatches, shuffleKey) {
        val previous = lastFightSelection.split("|").filter(String::isNotBlank).toSet()
        val fresh = filteredMatches.filterNot { it.id in previous }
        (if (shuffleKey > 0 && fresh.size >= minOf(5, filteredMatches.size)) fresh else filteredMatches)
            .shuffled().take(5)
    }
    val visibleShowRows = remember(showRows) { showRows }

    LaunchedEffect(showRows) {
        lastShowSelection = showRows.joinToString("|") { it.first.id }
    }
    LaunchedEffect(visibleMatches) {
        lastFightSelection = visibleMatches.joinToString("|") { it.id }
    }

    LaunchedEffect(selectedCompany, selectedBrand, selectedYear, selectedVideoType, onlyIndividualMatches, appliedSearch, shuffleKey) {
        pageIndex = 0
    }
    // Pesquisa ao vivo: aplica sozinha logo depois de parar de digitar.
    LaunchedEffect(searchDraft) {
        delay(350)
        appliedSearch = searchDraft.trim()
    }
    // Completar nome: só lutadores que têm luta com vídeo.
    val wrestlerPool = remember(playableMatches) {
        val map = LinkedHashMap<String, String>()
        playableMatches.forEach { match -> wrestlerNames(match.label).forEach { name -> map.putIfAbsent(normalizeSearch(name), name) } }
        map.entries.map { it.key to it.value }
    }
    val nameSuggestions = remember(searchDraft, wrestlerPool) {
        val key = normalizeSearch(searchDraft)
        if (key.length < 2) emptyList()
        else {
            val tokens = key.split(' ').filter(String::isNotBlank)
            wrestlerPool.filter { (candidate, _) -> candidate != key && tokens.all { candidate.contains(it) } }
                .sortedBy { (candidate, _) -> if (candidate.startsWith(tokens.first())) 0 else 1 }
                .take(6).map { it.second }
        }
    }
    val anyFilter = selectedCompany != "TODAS" || selectedBrand != "TODAS" || selectedVideoType != "TODAS" || selectedYear != 0 || onlyIndividualMatches

    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 42.dp, vertical = 22.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    androidx.tv.material3.Text("★ LUTAS EM DESTAQUE", color = Gold, fontSize = 31.sp, fontWeight = FontWeight.Black)
                    androidx.tv.material3.Text(
                        "Cinco seleções aleatórias com boa avaliação e vídeo disponível · atualize para trocar",
                        color = Muted, fontSize = 13.sp,
                    )
                }
                FocusAction("ATUALIZAR · OUTRAS 5", primary = true, compact = true, onClick = {
                    shuffleKey += 1
                    pageIndex = 0
                    onRefresh()
                })
                when (picker) {
                    "company" -> FilterPickerDialog("COMPANHIA", companyOptions, selectedCompany, { selectedCompany = it; picker = "" }, { picker = "" })
                    "brand" -> FilterPickerDialog("BRAND / PPV", brandOptions, selectedBrand, { selectedBrand = it; picker = "" }, { picker = "" })
                    "video" -> FilterPickerDialog(
                        "TIPO DE VÍDEO",
                        listOf("TODAS", "LUTAS INDIVIDUAIS", "SHOW COMPLETO"),
                        selectedVideoType,
                        { selectedVideoType = it; picker = "" },
                        { picker = "" },
                    )
                    "year" -> FilterPickerDialog(
                        "ANO", listOf("TODOS") + yearOptions.map { it.toString() },
                        if (selectedYear == 0) "TODOS" else selectedYear.toString(),
                        { selectedYear = it.toIntOrNull() ?: 0; picker = "" }, { picker = "" },
                    )
                }
            }
        }

        if (!connected) {
            item { EmptyRail("Conecte esta TV à sua conta JOJO Library para consultar as lutas em destaque.") }
        } else {
            if (loading && matches.isEmpty()) item { LoadingRail(progress.ifBlank { "lutas em destaque" }, true) }
            item {
                androidx.tv.material3.Text("PESQUISAR LUTADOR OU LUTA", color = Cyan, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    SearchField(
                        value = searchDraft,
                        onValueChange = { searchDraft = it },
                        placeholder = "Digite o nome do lutador, combate ou evento",
                        modifier = Modifier.weight(1f),
                    )
                    FocusAction("PESQUISAR", primary = true, compact = true, onClick = { appliedSearch = searchDraft.trim() })
                    if (searchDraft.isNotBlank() || appliedSearch.isNotBlank()) {
                        FocusAction("LIMPAR", compact = true, onClick = {
                            searchDraft = ""
                            appliedSearch = ""
                        })
                    }
                }
            }
            if (nameSuggestions.isNotEmpty()) {
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        androidx.tv.material3.Text("COMPLETAR NOME · só lutadores com vídeo", color = Cyan, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            itemsIndexed(nameSuggestions, key = { _, name -> "suggest-$name" }) { index, name ->
                                FocusAction(name, primary = index == 0, compact = true) {
                                    searchDraft = name
                                    appliedSearch = name
                                }
                            }
                        }
                    }
                }
            }
            item {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    androidx.tv.material3.Text("FILTROS", color = Cyan, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                        FocusAction("COMPANHIA · $selectedCompany", selected = selectedCompany != "TODAS", compact = true) { picker = "company" }
                        FocusAction("BRAND · $selectedBrand", selected = selectedBrand != "TODAS", compact = true) { picker = "brand" }
                        FocusAction("VÍDEO · $selectedVideoType", selected = selectedVideoType != "TODAS", compact = true) { picker = "video" }
                        FocusAction(
                            "SÓ LUTAS INDIVIDUAIS · ${if (onlyIndividualMatches) "SIM" else "NÃO"}",
                            selected = onlyIndividualMatches,
                            compact = true,
                            onClick = {
                                val next = !onlyIndividualMatches
                                onlyIndividualMatches = next
                                if (next) selectedVideoType = "TODAS"
                            },
                        )
                        FocusAction("ANO · ${if (selectedYear == 0) "TODOS" else selectedYear.toString()}", selected = selectedYear != 0, compact = true) { picker = "year" }
                        if (anyFilter) {
                            FocusAction("LIMPAR FILTROS", compact = true) {
                                selectedCompany = "TODAS"; selectedBrand = "TODAS"; selectedVideoType = "TODAS"; selectedYear = 0; onlyIndividualMatches = false
                            }
                        }
                    }
                }
            }
            if (error.isNotBlank()) item { StatusLine(error) }
            item {
                androidx.tv.material3.Text(
                    if (onlyIndividualMatches) {
                        "${filteredMatches.size} lutas individuais qualificadas · página ${safePage + 1}/$pageCount"
                    } else {
                        "${showRows.size} shows sorteados · até 5 por seleção"
                    },
                    color = Muted, fontSize = 12.sp,
                )
            }
            if (loading && matches.isEmpty()) {
                item { EmptyRail(progress.ifBlank { "Carregando lutas bem avaliadas e vídeos disponíveis…" }) }
            } else if (filteredMatches.isEmpty()) {
                item {
                    EmptyRail("Nenhuma luta bem avaliada com vídeo disponível foi encontrada para essa pesquisa.")
                }
            } else if (onlyIndividualMatches) {
                item {
                    androidx.tv.material3.Text("LUTAS INDIVIDUAIS · BOAS AVALIAÇÕES", color = Cyan, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                }
                items(visibleMatches, key = { "legendary-${it.id}" }) { match ->
                    LegendaryFightRow(
                        match = match,
                        event = eventsByMatch[match.id],
                        onPlay = { onPlay(match) },
                        onOpenEvent = { event -> onOpenEvent(event) },
                    )
                }
            } else if (showRows.isEmpty()) {
                item { EmptyRail("As lutas qualificadas não têm um show vinculado no catálogo. Tente pesquisar outro lutador.") }
            } else {
                item {
                    androidx.tv.material3.Text(
                        "LUTAS EM DESTAQUE · VÍDEOS DISPONÍVEIS",
                        color = Gold,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                    )
                }
                items(visibleShowRows, key = { "legendary-show-${it.first.company}-${it.first.id}" }) { (event, linkedFights, highlight) ->
                    LegendaryShowRow(
                        event = event,
                        linkedFightCount = linkedFights.size,
                        highlightMatch = highlight,
                        watched = event.id in watchedIds,
                        rating = ratings["show:${event.id}"],
                        onMarkSeen = { onMarkSeen(event.id, event.id !in watchedIds) },
                        onRate = { score -> onRate("show:${event.id}", score) },
                        onOpen = { onOpenEvent(event) },
                        onPlayShow = { onPlayShow(event) },
                    )
                }
            }
            if (loading && progress.isNotBlank()) item {
                androidx.tv.material3.Text(progress, color = Muted, fontSize = 11.sp)
            }
        }
    }
}


/** Só lutas com vídeo da luta, vídeo do show ou show com fonte cadastrada. */
private fun playableLegendary(matches: List<LegendaryMatch>, events: Map<String, LibraryEvent>): List<LegendaryMatch> =
    matches.filter { match ->
        match.videoMatch != null || match.videoShow != null || events[match.id]?.availableVideoSources()?.isNotEmpty() == true
    }

@Composable
private fun FilterPickerDialog(
    title: String,
    options: List<String>,
    selected: String,
    onSelect: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    ModalScrim(onDismiss) {
        Column(
            Modifier.fillMaxWidth(0.8f).heightIn(max = 520.dp).clip(RoundedCornerShape(22.dp)).background(Panel).padding(26.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            androidx.tv.material3.Text(title, color = White, fontSize = 24.sp, fontWeight = FontWeight.Black)
            LazyColumn(Modifier.weight(1f, fill = false), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(options.chunked(4)) { row ->
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        row.forEach { option ->
                            FocusAction(
                                option,
                                selected = option.equals(selected, true),
                                compact = true,
                                initialFocus = option.equals(selected, true),
                            ) { onSelect(option) }
                        }
                    }
                }
            }
            FocusAction("FECHAR", compact = true, onClick = onDismiss)
        }
    }
}

@Composable
private fun LegendaryShowRow(
    event: LibraryEvent,
    linkedFightCount: Int,
    highlightMatch: LegendaryMatch?,
    watched: Boolean,
    rating: Int?,
    onMarkSeen: () -> Unit,
    onRate: (Int) -> Unit,
    onOpen: () -> Unit,
    onPlayShow: () -> Unit,
) {
    val sources = event.availableVideoSources()
    val dateLabel = event.date.take(10).let { raw ->
        if (raw.matches(Regex("\\d{4}-\\d{2}-\\d{2}"))) "${raw.substring(8, 10)}/${raw.substring(5, 7)}/${raw.substring(0, 4)}" else raw
    }
    val highlightScore = highlightMatch?.let { match ->
        listOfNotNull(
            match.stars?.let { "WON ${formatLegendaryScore(it)}★" },
            match.cage?.let { "CAGEMATCH ${formatLegendaryScore(it)}/10" },
        ).joinToString(" · ")
    }.orEmpty()
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Panel).padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(15.dp),
    ) {
        RemoteCover(event.thumbnail, "Capa de ${event.title}", Modifier.width(176.dp).height(100.dp), event.company)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
            androidx.tv.material3.Text(event.title, color = White, fontSize = 18.sp, fontWeight = FontWeight.Bold, maxLines = 2)
            androidx.tv.material3.Text(
                "${event.company.uppercase(Locale.ROOT)} · $dateLabel",
                color = Cyan,
                fontSize = 12.sp,
            )
            androidx.tv.material3.Text(
                "${sources.size} fonte(s) do show · $linkedFightCount luta(s) relacionada(s)",
                color = if (sources.isNotEmpty()) Gold else Muted,
                fontSize = 12.sp,
            )
            if (highlightMatch != null && highlightScore.isNotBlank()) {
                androidx.tv.material3.Text(
                    "LUTA EM DESTAQUE · ${highlightMatch.label} · $highlightScore",
                    color = Gold,
                    fontSize = 12.sp,
                    maxLines = 2,
                )
            }
            androidx.tv.material3.Text(
                "Assista ao show completo ou abra o card para escolher uma luta individual vinculada.",
                color = Muted,
                fontSize = 12.sp,
                maxLines = 2,
            )
        }
        Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
            if (sources.isNotEmpty()) {
                FocusAction("ASSISTIR SHOW", primary = true, compact = true, onClick = onPlayShow)
            }
            FocusAction("VER LUTAS", compact = true, onClick = onOpen)
            FocusAction(if (watched) "JÁ VI ✓" else "JÁ VI", selected = watched, compact = true, onClick = onMarkSeen)
            Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                (1..5).forEach { score -> FocusAction("$score★", selected = rating == score, compact = true, onClick = { onRate(score) }) }
            }
        }
    }
}

@Composable
private fun LegendaryFightRow(
    match: LegendaryMatch,
    event: LibraryEvent?,
    onPlay: () -> Unit,
    onOpenEvent: ((LibraryEvent) -> Unit)? = null,
    showEventButton: Boolean = true,
) {
    val cover = match.photoUrl.ifBlank { event?.thumbnail.orEmpty() }
    val hasIndividualVideo = match.hasIndividualVideoPlayback()
    val hasShowVideo = match.videoShow != null || event?.availableVideoSources()?.isNotEmpty() == true
    val dateLabel = runCatching {
        val parts = match.date.split('-')
        if (parts.size == 3) "${parts[2]}/${parts[1]}/${parts[0]}" else match.date
    }.getOrDefault(match.date)

    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Panel).padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(15.dp),
    ) {
        RemoteCover(cover, "Imagem de ${match.title}", Modifier.width(176.dp).height(100.dp), match.company)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
            androidx.tv.material3.Text(match.label, color = White, fontSize = 18.sp, fontWeight = FontWeight.Bold, maxLines = 2)
            androidx.tv.material3.Text(
                "${match.company.uppercase(Locale.ROOT)} · $dateLabel",
                color = Cyan, fontSize = 12.sp,
            )
            androidx.tv.material3.Text(match.title, color = Muted, fontSize = 12.sp, maxLines = 2)
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                androidx.tv.material3.Text(
                    match.stars?.let { "WON ${formatLegendaryScore(it)}★" } ?: "WON · sem nota",
                    color = Gold, fontSize = 12.sp, fontWeight = FontWeight.Bold,
                )
                androidx.tv.material3.Text(
                    match.cage?.let { "CAGEMATCH ${formatLegendaryScore(it)}/10" } ?: "CAGEMATCH · sem nota",
                    color = Cyan, fontSize = 12.sp, fontWeight = FontWeight.Bold,
                )
                if (match.cageVotes > 0) androidx.tv.material3.Text("${match.cageVotes} votos", color = Muted, fontSize = 10.sp)
            }
            androidx.tv.material3.Text(
                when {
                    hasIndividualVideo && match.videoMatch != null -> "Vídeo individual próprio"
                    hasIndividualVideo -> "Trecho individual no show"
                    hasShowVideo -> "Show completo disponível"
                    else -> "Sem vídeo vinculado"
                },
                color = if (hasIndividualVideo) Gold else Muted,
                fontSize = 11.sp,
            )
        }
        Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
            if (hasIndividualVideo || hasShowVideo) {
                FocusAction(
                    if (hasIndividualVideo) "ASSISTIR LUTA" else "VER NO SHOW",
                    primary = true,
                    compact = true,
                    onClick = onPlay,
                )
            }
            if (showEventButton && event != null && onOpenEvent != null) {
                FocusAction("VER SHOW / CARD", compact = true, onClick = { onOpenEvent(event) })
            }
        }
    }
}

private fun formatLegendaryScore(value: Double): String =
    String.format(Locale.ROOT, "%.2f", value).trimEnd('0').trimEnd('.')

@Composable
private fun CommunityScreen(
    events: List<LibraryEvent>,
    products: List<PpvProduct>,
    withCard: (LibraryEvent) -> LibraryEvent,
    loading: Boolean,
    catalogRevision: Int,
    selectedCompany: String,
    onSelectCompany: (String) -> Unit,
    searchQuery: String,
    onSearch: (String) -> Unit,
    onPlayFight: (LibraryEvent, FightCardMatch) -> Unit,
    onOpenEvent: (LibraryEvent) -> Unit,
    refreshing: Boolean,
    onRefresh: () -> Unit,
) {
    var selectedShow by remember(selectedCompany) { mutableStateOf("TODAS") }
    var selectedYear by remember(selectedCompany) { mutableStateOf(0) }
    var onlyVideo by remember { mutableStateOf(true) }
    var oldestFirst by remember { mutableStateOf(false) }
    var pageIndex by remember { mutableStateOf(0) }

    // Indexa os cards, mas carrega apenas o catálogo da companhia escolhida.
    val indexKey = "${selectedCompany}|${events.size}|${products.size}|${catalogRevision}"
    val index by produceState(ExploreIndex(), indexKey) {
        value = withContext(Dispatchers.Default) { buildExploreIndex(events, products, withCard) }
    }
    val queryKey = remember(searchQuery) { normalizeSearch(searchQuery) }
    val companyOptions = remember(index) {
        (listOf("TODAS") + CatalogCompanies + index.fights.map { it.event.company.uppercase() }).distinct()
    }
    val companyFights = remember(index, selectedCompany) {
        if (selectedCompany == "TODAS") index.fights
        else index.fights.filter { it.event.company.equals(selectedCompany, true) }
    }
    val showOptions = remember(companyFights) {
        (listOf("TODAS") + companyFights.map {
            it.event.brand.ifBlank { it.event.show }.ifBlank { "Outros / Especiais" }
        }).distinct().sortedWith(compareBy<String> { if (it == "TODAS") 0 else 1 }.thenBy { it })
    }
    val yearOptions = remember(companyFights) {
        companyFights.mapNotNull {
            it.event.year.takeIf { year -> year > 0 } ?: it.event.date.take(4).toIntOrNull()
        }.distinct().sortedDescending()
    }
    val suggestions = remember(index, queryKey) {
        if (queryKey.length < 2) emptyList()
        else {
            val tokens = queryKey.split(' ').filter(String::isNotBlank)
            index.wrestlers
                .filter { (key, _, _) -> tokens.all { key.contains(it) } }
                .sortedBy { (key, _, _) -> if (key.startsWith(tokens.first())) 0 else 1 }
                .take(6)
        }
    }
    val filteredFights = remember(index, selectedCompany, selectedShow, selectedYear, onlyVideo, oldestFirst, queryKey) {
        val tokens = queryKey.split(' ').filter(String::isNotBlank)
        index.fights.asSequence()
            .filter { ref -> selectedCompany == "TODAS" || ref.event.company.equals(selectedCompany, true) }
            .filter { ref ->
                val show = ref.event.brand.ifBlank { ref.event.show }.ifBlank { "Outros / Especiais" }
                selectedShow == "TODAS" || show.equals(selectedShow, true)
            }
            .filter { ref ->
                val year = ref.event.year.takeIf { it > 0 } ?: ref.event.date.take(4).toIntOrNull()
                selectedYear == 0 || year == selectedYear
            }
            .filter { ref ->
                !onlyVideo || ref.match.sources.isNotEmpty() || ref.event.availableVideoSources().isNotEmpty()
            }
            .filter { ref ->
                tokens.isEmpty() || run {
                    val searchable = normalizeSearch(
                        listOf(
                            ref.match.title, ref.match.participants, ref.match.stipulation,
                            ref.event.title, ref.event.company, ref.event.show, ref.event.brand, ref.event.date,
                        ).joinToString(" ")
                    )
                    tokens.all { searchable.contains(it) }
                }
            }
            .let { sequence ->
                if (oldestFirst) sequence.sortedBy { it.event.date }
                else sequence.sortedByDescending { it.event.date }
            }
            .distinctBy { "${it.event.company}|${it.event.id}|${it.match.id}|${it.match.title}" }
            .toList()
    }
    val pageCount = maxOf(1, (filteredFights.size + 5) / 6)
    val safePage = pageIndex.coerceIn(0, pageCount - 1)
    val visibleFights = remember(filteredFights, safePage) { filteredFights.drop(safePage * 6).take(6) }

    LaunchedEffect(selectedCompany, selectedShow, selectedYear, onlyVideo, oldestFirst, queryKey) {
        pageIndex = 0
    }
    val listState = rememberLazyListState()

    @Composable
    fun FightRow(ref: FightRef) {
        val hasOwnVideo = ref.match.sources.isNotEmpty()
        val hasShowVideo = ref.event.availableVideoSources().isNotEmpty()
        val hasPlayableVideo = hasOwnVideo || hasShowVideo
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Panel).padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(15.dp),
        ) {
            RemoteCover(ref.event.thumbnail, "Capa de ${ref.event.title}", Modifier.width(150.dp).height(86.dp), ref.event.company)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                androidx.tv.material3.Text(ref.match.title, color = White, fontSize = 18.sp, fontWeight = FontWeight.Bold, maxLines = 2)
                androidx.tv.material3.Text(
                    "${ref.event.company} · ${ref.event.brand.ifBlank { ref.event.show }} · ${ref.event.title} · ${ref.event.date.take(10)}",
                    color = Cyan, fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis,
                )
                if (ref.match.stipulation.isNotBlank()) {
                    androidx.tv.material3.Text(ref.match.stipulation, color = Muted, fontSize = 11.sp, maxLines = 1)
                }
                Tag(
                    when {
                        hasOwnVideo -> "VÍDEO INDIVIDUAL"
                        hasShowVideo -> "NO SHOW COMPLETO"
                        else -> "SEM VÍDEO CADASTRADO"
                    },
                    when {
                        hasOwnVideo -> Gold
                        hasShowVideo -> Cyan
                        else -> Muted
                    },
                )
            }
            Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                FocusAction(
                    when {
                        hasOwnVideo -> "ASSISTIR LUTA"
                        hasShowVideo -> "VER NO SHOW"
                        else -> "VER CARD"
                    },
                    primary = hasPlayableVideo,
                    compact = true,
                    onClick = {
                        if (hasPlayableVideo) onPlayFight(ref.event, ref.match)
                        else onOpenEvent(ref.event)
                    },
                )
                FocusAction("VER CARD", compact = true, onClick = { onOpenEvent(ref.event) })
            }
        }
    }

    LazyColumn(
        Modifier.fillMaxSize(),
        state = listState,
        contentPadding = PaddingValues(horizontal = 42.dp, vertical = 22.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    androidx.tv.material3.Text("EXPLORAR", color = White, fontSize = 31.sp, fontWeight = FontWeight.Black)
                    androidx.tv.material3.Text(
                        "Lutas dos cards da Biblioteca · filtros por companhia, programa, ano e vídeo",
                        color = Muted, fontSize = 13.sp,
                    )
                }
                FocusAction(
                    if (refreshing) "ATUALIZANDO…" else "⟳ ATUALIZAR",
                    compact = true,
                    onClick = { pageIndex = 0; onRefresh() },
                )
            }
        }
        item {
            androidx.tv.material3.Text("COMPANHIA", color = Cyan, fontSize = 11.sp, fontWeight = FontWeight.Bold)
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(companyOptions, key = { "explore-company-$it" }) { company ->
                    FocusAction(
                        company,
                        selected = selectedCompany == company,
                        compact = true,
                        onClick = {
                            if (selectedCompany != company) {
                                onSelectCompany(company)
                                selectedShow = "TODAS"
                                selectedYear = 0
                            }
                        },
                    )
                }
            }
        }
        item {
            SearchField(
                value = searchQuery,
                onValueChange = onSearch,
                placeholder = "Buscar lutador ou luta · ex.: Will Ospreay",
                modifier = Modifier.fillMaxWidth(),
            )
        }
        if (suggestions.isNotEmpty() && queryKey.length >= 2) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    androidx.tv.material3.Text("LUTADORES ENCONTRADOS", color = Cyan, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(suggestions, key = { "explore-wrestler-${it.first}" }) { wrestler ->
                            FocusAction(
                                "${wrestler.second} · ${wrestler.third} lutas",
                                compact = true,
                                onClick = { onSearch(wrestler.second) },
                            )
                        }
                    }
                }
            }
        }
        if (showOptions.size > 1) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    androidx.tv.material3.Text("SHOW / BRAND", color = Cyan, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(showOptions, key = { "explore-show-$it" }) { show ->
                            FocusAction(show, selected = selectedShow == show, compact = true, onClick = { selectedShow = show })
                        }
                    }
                }
            }
        }
        if (yearOptions.isNotEmpty()) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    androidx.tv.material3.Text("ANO", color = Cyan, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        item { FocusAction("TODOS", selected = selectedYear == 0, compact = true, onClick = { selectedYear = 0 }) }
                        items(yearOptions, key = { "explore-year-$it" }) { year ->
                            FocusAction(year.toString(), selected = selectedYear == year, compact = true, onClick = { selectedYear = year })
                        }
                    }
                }
            }
        }
        item {
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(9.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                FocusAction(
                    if (onlyVideo) "SOMENTE COM VÍDEO: SIM" else "SOMENTE COM VÍDEO: NÃO",
                    selected = onlyVideo,
                    compact = true,
                    onClick = { onlyVideo = !onlyVideo },
                )
                FocusAction("RECENTES", selected = !oldestFirst, compact = true, onClick = { oldestFirst = false })
                FocusAction("ANTIGAS", selected = oldestFirst, compact = true, onClick = { oldestFirst = true })
            }
        }
        item {
            androidx.tv.material3.Text(
                "${filteredFights.size} lutas encontradas · mostrando ${visibleFights.size} · página ${safePage + 1}/$pageCount",
                color = Muted, fontSize = 12.sp,
            )
        }
        if (loading && index.fights.isEmpty()) {
            item { EmptyRail("Carregando os cards de luta…") }
        } else if (visibleFights.isEmpty()) {
            item {
                EmptyRail(
                    if (onlyVideo) "Nenhuma luta com vídeo corresponde aos filtros. Desative SOMENTE COM VÍDEO para ver todos os cards."
                    else "Nenhuma luta corresponde aos filtros selecionados."
                )
            }
        } else {
            items(visibleFights, key = { "explore-${it.event.company}-${it.event.id}-${it.match.id}-${it.match.title}" }) { FightRow(it) }
        }
        if (filteredFights.size > 6) {
            item {
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterHorizontally),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    FocusAction("ANTERIORES 6", compact = true, onClick = { pageIndex = (safePage - 1).coerceAtLeast(0) })
                    FocusAction("PRÓXIMAS 6", primary = true, compact = true, onClick = { pageIndex = (safePage + 1).coerceAtMost(pageCount - 1) })
                }
            }
        }
        if (refreshing || loading || (selectedCompany != "TODAS" && index.fights.isEmpty())) {
            item { androidx.tv.material3.Text("Sincronizando catálogo…", color = Muted, fontSize = 11.sp) }
        }
    }
}

@Composable
private fun ExploreEventRow(event: LibraryEvent, revealRatings: Boolean, onOpen: (LibraryEvent) -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickFocus { onOpen(event) }
            .clip(RoundedCornerShape(16.dp)).background(Panel).padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(15.dp),
    ) {
        RemoteCover(event.thumbnail, "Capa de ${event.title}", Modifier.width(176.dp).height(100.dp), event.company)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
            androidx.tv.material3.Text(event.title, color = White, fontSize = 19.sp, fontWeight = FontWeight.Bold, maxLines = 2)
            androidx.tv.material3.Text("${event.company} · ${event.show} · ${event.date}", color = Cyan, fontSize = 13.sp)
            if (revealRatings) androidx.tv.material3.Text("Avaliações externas quando disponíveis no catálogo.", color = Gold, fontSize = 12.sp)
            androidx.tv.material3.Text("${event.availableVideoSources().size} fonte(s) de vídeo disponível(is)", color = Muted, fontSize = 12.sp)
        }
        FocusAction("VER SHOW", compact = true, onClick = { onOpen(event) })
    }
}

@Composable
private fun ScheduleEventDetail(
    event: ScheduledLiveEvent,
    nowMillis: Long,
    playableEvent: LibraryEvent?,
    ownedProduct: PpvProduct?,
    ppvOffer: PpvProduct?,
    resolvingSources: Boolean,
    onChooseSource: (LibraryEvent) -> Unit,
    onViewFights: (LibraryEvent) -> Unit,
    onPlayPpv: (PpvProduct) -> Unit,
    onOpenPpv: (PpvProduct) -> Unit,
    onOpenOfficial: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    val onAir = event.isLiveAt(nowMillis)
    val poster = event.posterUrl.ifBlank { schedulePosterFallback(event) }
    val isCollision = event.company.equals("AEW", true) && event.title.contains("Collision", true)
    ModalScrim(onDismiss) {
        Row(
            Modifier.fillMaxWidth(0.84f).height(470.dp).clip(RoundedCornerShape(24.dp)).background(Panel).padding(26.dp),
            horizontalArrangement = Arrangement.spacedBy(22.dp),
        ) {
            if (poster.isNotBlank()) RemoteCover(poster, "Pôster de ${event.title}", Modifier.width(210.dp).fillMaxHeight(), event.company)
            Column(Modifier.weight(1f).fillMaxHeight(), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Tag(if (onAir) "● AO VIVO" else "AGENDA OFICIAL", if (onAir) Color(0xFFFF365D) else Gold)
                    androidx.tv.material3.Text("${event.company} · ${event.show}", color = Cyan, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
                androidx.tv.material3.Text(event.title, color = White, fontSize = 27.sp, fontWeight = FontWeight.Black, maxLines = 2, overflow = TextOverflow.Ellipsis)
                androidx.tv.material3.Text("${event.date} · ${event.displayStartTime()} · ${event.timezone}", color = Muted, fontSize = 14.sp)
                if (event.venue.isNotBlank()) androidx.tv.material3.Text(event.venue, color = White, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                if (event.location.isNotBlank()) androidx.tv.material3.Text(event.location, color = Muted, fontSize = 12.sp)
                androidx.tv.material3.Text(event.description.ifBlank { scheduleBlurb(event) }, color = Muted, fontSize = 13.sp, maxLines = 5, overflow = TextOverflow.Ellipsis)
                if (resolvingSources && playableEvent == null) {
                    StatusLine("Consultando o catálogo para encontrar as fontes cadastradas deste show…")
                } else if (playableEvent == null && ownedProduct == null) {
                    StatusLine("Este evento está na programação, mas ainda não tem uma fonte de vídeo pública vinculada.")
                }
                if (playableEvent != null) {
                    if (playableEvent.availableVideoSources().isNotEmpty()) {
                        FocusAction("ESCOLHER FONTE", primary = true, onClick = { onChooseSource(playableEvent) })
                    }
                    if (playableEvent.fightCard.isNotEmpty()) {
                        FocusAction("VER LUTAS INDIVIDUAIS VINCULADAS", accent = true, onClick = { onViewFights(playableEvent) })
                    }
                }
                if (ownedProduct != null) {
                    FocusAction("ASSISTIR · JOJO WATCH", primary = true, onClick = { onPlayPpv(ownedProduct) })
                } else if (ppvOffer != null) {
                    // Está no catálogo da loja: leva direto para a LOJA, onde a compra é concluída.
                    FocusAction("COMPRAR NA LOJA", primary = true, onClick = { onOpenPpv(ppvOffer) })
                }
                Spacer(Modifier.weight(1f))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    FocusAction("FECHAR", compact = true, onClick = onDismiss)
                }
            }
        }
    }
}

@Composable
private fun ProviderHelpDialog(
    provider: String,
    title: String,
    onOpen: () -> Unit,
    onDismiss: () -> Unit,
) {
    val okRu = provider.equals("okru", true) || provider.equals("ok.ru", true)
    ModalScrim(onDismiss) {
        Column(
            Modifier.fillMaxWidth(0.78f).heightIn(max = 560.dp)
                .clip(RoundedCornerShape(22.dp)).background(Panel).padding(28.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            androidx.tv.material3.Text(
                if (okRu) "ANTES DE ABRIR · OK.RU" else "ANTES DE ABRIR · BILIBILI",
                color = Cyan, fontSize = 13.sp, fontWeight = FontWeight.Black, letterSpacing = 1.4.sp,
            )
            androidx.tv.material3.Text(title, color = White, fontSize = 23.sp, fontWeight = FontWeight.Bold, maxLines = 2)
            if (okRu) {
                androidx.tv.material3.Text("CONTROLE DO PLAYER", color = Gold, fontSize = 14.sp, fontWeight = FontWeight.Black)
                androidx.tv.material3.Text("• AZUL liga ou desliga o MOUSE grande", color = White, fontSize = 17.sp)
                androidx.tv.material3.Text("• Use as SETAS para levar o ponteiro até a engrenagem ⚙ do OK.ru; aperte OK para abrir", color = White, fontSize = 17.sp)
                androidx.tv.material3.Text("• Dentro das configurações, use as SETAS e OK para escolher a qualidade", color = White, fontSize = 17.sp)
                androidx.tv.material3.Text("• VOLTAR fecha a tela cheia ou sai do mouse; AZUL também desliga o mouse", color = Muted, fontSize = 15.sp)
            } else {
                androidx.tv.material3.Text("FECHAR O POP-OUT DO VÍDEO", color = Gold, fontSize = 14.sp, fontWeight = FontWeight.Black)
                androidx.tv.material3.Text("• AZUL liga ou desliga o MOUSE grande", color = White, fontSize = 17.sp)
                androidx.tv.material3.Text("• Se o vídeo abrir em pop-out/tela cheia, use as SETAS até o X e aperte OK para fechar", color = White, fontSize = 17.sp)
                androidx.tv.material3.Text("• Para qualidade, leve o ponteiro até ⚙ / Qualidade no player, caso o controle esteja visível", color = White, fontSize = 17.sp)
                androidx.tv.material3.Text("• VOLTAR fecha a tela cheia; AZUL desliga o mouse", color = Muted, fontSize = 15.sp)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                FocusAction("CANCELAR", compact = true, onClick = onDismiss)
                FocusAction("ENTENDI · ABRIR PLAYER", primary = true, onClick = onOpen)
            }
        }
    }
}

@Composable
private fun PlayerChoiceDialog(
    title: String,
    provider: String,
    onChooseJojo: () -> Unit,
    onChooseProvider: () -> Unit,
    onDismiss: () -> Unit,
) {
    ModalScrim(onDismiss) {
        Column(
            Modifier.fillMaxWidth(0.58f).clip(RoundedCornerShape(22.dp)).background(Panel).padding(28.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            androidx.tv.material3.Text("ESCOLHER PLAYER", color = Cyan, fontSize = 13.sp, fontWeight = FontWeight.Black)
            androidx.tv.material3.Text(title, color = White, fontSize = 24.sp, fontWeight = FontWeight.Bold, maxLines = 2)
            androidx.tv.material3.Text("Fonte: ${provider.uppercase()} · escolha como controlar esta reprodução.", color = Muted, fontSize = 13.sp)
            FocusAction("PLAYER JOJO · CONTROLES UNIFICADOS", primary = true, onClick = onChooseJojo)
            FocusAction("PLAYER ORIGINAL · CONTROLES DO PROVEDOR", onClick = onChooseProvider)
            FocusAction("CANCELAR", compact = true, onClick = onDismiss)
        }
    }
}

@Composable
private fun SourceChooserDialog(
    title: String,
    subtitle: String,
    sources: List<LibraryVideoSource>,
    onChoose: (LibraryVideoSource) -> Unit,
    onDismiss: () -> Unit,
) {
    ModalScrim(onDismiss) {
        Column(
            Modifier.fillMaxWidth(0.62f).heightIn(min = 240.dp, max = 560.dp)
                .clip(RoundedCornerShape(22.dp)).background(Panel).padding(28.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            androidx.tv.material3.Text("ESCOLHER FONTE", color = Cyan, fontSize = 13.sp, fontWeight = FontWeight.Black, letterSpacing = 1.4.sp)
            androidx.tv.material3.Text(title, color = White, fontSize = 25.sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
            androidx.tv.material3.Text(subtitle, color = Muted, fontSize = 13.sp)
            androidx.tv.material3.Text("Depois de escolher a fonte, você poderá selecionar o player JOJO ou o player original do provedor.", color = Muted, fontSize = 12.sp)
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), contentPadding = PaddingValues(bottom = 10.dp)) {
                items(sources, key = { "${it.id}-${it.url}" }) { source ->
                    FocusAction(
                        "${source.label} · ${source.provider.uppercase()}",
                        primary = true,
                        onClick = { onChoose(source) },
                    )
                }
            }
            FocusAction("CANCELAR", compact = true, onClick = onDismiss)
        }
    }
}

@Composable
private fun LibraryScreen(
    allEvents: List<LibraryEvent>,
    companyEvents: List<LibraryEvent>,
    loading: Boolean,
    selectedCompany: String,
    selectedYear: Int,
    selectedBrand: String,
    onlyPpv: Boolean,
    onCompany: (String) -> Unit,
    onYear: (Int) -> Unit,
    onBrand: (String) -> Unit,
    onTogglePpv: () -> Unit,
    searchQuery: String,
    onSearch: (String) -> Unit,
    searchPool: List<LibraryEvent>,
    searchLoading: Boolean,
    continueWatchingEvent: LibraryEvent?,
    continueWatchingPosition: Long,
    onContinueWatching: (LibraryEvent) -> Unit,
    legendaryMatches: List<LegendaryMatch>,
    legendaryEvents: Map<String, LibraryEvent>,
    onPlayLegendary: (LegendaryMatch) -> Unit,
    onOpenLegendaryEvent: (LibraryEvent) -> Unit,
    onOpen: (LibraryEvent) -> Unit,
    onSurprise: (List<LibraryEvent>) -> Unit,
) {
    // Mesma barra do site; "OUTRAS" reúne as companhias com poucos eventos vinculados.
    val companies = listOf("TODAS", "WWE", "WCW", "ECW", "TNA", "ROH", "NJPW", "NXT", "AEW", "LUCHA", "STARDOM", "OUTRAS")
    var showFights by rememberSaveable { mutableStateOf(false) }
    val query = searchQuery.trim()
    val searching = query.isNotEmpty()
    val globalSearch = selectedCompany == "TODAS" && query.length >= 2
    // A lista inteira é dependência: um refresh pode trocar eventos mantendo exatamente o mesmo tamanho.
    val base = remember(selectedCompany, companyEvents, allEvents, globalSearch, searchPool) {
        val rows = when {
            selectedCompany == "OUTRAS" -> (allEvents + searchPool + companyEvents)
                .distinctBy { "${it.company}|${it.id}" }
                .filter { event -> CatalogCompanies.none { it.equals(event.company, true) } }
            selectedCompany != "TODAS" -> companyEvents
            globalSearch && searchPool.isNotEmpty() -> (allEvents + searchPool).distinctBy { "${it.company}|${it.id}" }
            else -> allEvents.toList()
        }
        rows.filter(::isDisplayableEventTitle)
            .sortedWith(compareByDescending<LibraryEvent> { it.date.take(10) }.thenBy { it.title })
    }
    // O índice de busca só é montado quando há texto e é reaproveitado a cada letra digitada.
    val searchKeys = remember(base, searching) { if (searching) base.map(::searchKey) else emptyList() }
    val searched = remember(base, searchKeys, query) {
        if (!searching) base else {
            val tokens = normalizeSearch(query).split(' ').filter(String::isNotBlank)
            base.filterIndexed { index, _ -> tokens.all { token -> searchKeys[index].contains(token) } }
        }
    }
    val years = remember(searched) { searched.map { it.year }.filter { it > 0 }.distinct().sortedDescending() }
    val brands = remember(searched) { searched.map { it.brand.ifBlank { it.show } }.filter(String::isNotBlank).distinct().sorted() }
    val filtered = remember(searched, onlyPpv, selectedYear, selectedBrand) {
        searched.filter {
            (!onlyPpv || it.isPpv) && (selectedYear == 0 || it.year == selectedYear) &&
                (selectedBrand == "TODAS" || it.brand.ifBlank { it.show } == selectedBrand)
        }
    }
    val rows = remember(filtered) { filtered.chunked(4) }
    // A tela inteira é UMA lista rolável (cabeçalho + filtros + shows). Antes os shows ficavam numa
    // lista aninhada espremida no fim da tela e o D-pad não conseguia descer até eles.
    val listState = rememberLazyListState()
    val hasBrandBlock = selectedCompany != "TODAS" && (brands.isNotEmpty() || !loading)
    // Índice real do bloco de anos: cabeçalho + continuar (quando existe) + busca + empresas + brands.
    val hasContinueBlock = continueWatchingEvent != null && continueWatchingPosition > 0L
    val yearsIndex = if (years.isNotEmpty()) {
        3 + (if (hasContinueBlock) 1 else 0) + (if (hasBrandBlock) 1 else 0)
    } else 0
    var firstFilterRun by remember { mutableStateOf(true) }
    LaunchedEffect(selectedYear, selectedBrand, onlyPpv) {
        if (firstFilterRun) { firstFilterRun = false; return@LaunchedEffect }
        // Ao escolher ano/brand, sobe a faixa de anos para o topo e mostra os shows logo abaixo.
        listState.animateScrollToItem(yearsIndex)
    }
    LazyColumn(
        Modifier.fillMaxSize(),
        state = listState,
        contentPadding = PaddingValues(start = 42.dp, end = 42.dp, top = 20.dp, bottom = 40.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    androidx.tv.material3.Text("ACERVO", color = White, fontSize = 30.sp, fontWeight = FontWeight.Bold)
                    androidx.tv.material3.Text(
                        when {
                            loading -> "Carregando $selectedCompany…"
                            searching -> "${filtered.size} resultado(s) para \"$query\"" + if (searchLoading) " · buscando em todas as companhias…" else ""
                            selectedCompany == "TODAS" -> "${filtered.size} eventos com vídeo compatível"
                            else -> "${filtered.size} eventos no catálogo de $selectedCompany"
                        },
                        color = Muted, fontSize = 14.sp,
                    )
                }
                FocusAction(if (showFights) "VER SHOWS" else "LUTAS INDIVIDUAIS", selected = showFights, compact = true) { showFights = !showFights }
                FocusAction(if (onlyPpv) "SOMENTE PPVs: LIGADO" else "SOMENTE PPVs: DESLIGADO", selected = onlyPpv, compact = true, onClick = onTogglePpv)
                FocusAction("SURPREENDA-ME", primary = true, compact = true) { onSurprise(filtered) }
            }
        }
        if (continueWatchingEvent != null && continueWatchingPosition > 0L) {
            item {
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Panel).padding(13.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    RemoteCover(continueWatchingEvent.thumbnail, "Capa de ${continueWatchingEvent.title}", Modifier.width(116.dp).height(66.dp), continueWatchingEvent.company)
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        androidx.tv.material3.Text("CONTINUAR ASSISTINDO", color = Gold, fontSize = 12.sp, fontWeight = FontWeight.Black)
                        androidx.tv.material3.Text(continueWatchingEvent.title, color = White, fontSize = 16.sp, fontWeight = FontWeight.Bold, maxLines = 1)
                        androidx.tv.material3.Text("Retomar em ${formatDuration(continueWatchingPosition / 1000.0)}", color = Muted, fontSize = 12.sp)
                    }
                    FocusAction("CONTINUAR", primary = true, compact = true) { onContinueWatching(continueWatchingEvent) }
                }
            }
        }
        item {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                SearchField(
                    value = searchQuery,
                    onValueChange = onSearch,
                    placeholder = "Buscar show ou PPV · ex.: Royal Rumble",
                    modifier = Modifier.weight(1f),
                )
                if (searching) FocusAction("LIMPAR", compact = true) { onSearch("") }
            }
        }
        item {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                items(companies, key = { it }) { company ->
                    val label = when (company) { "LUCHA" -> "LUCHA UNDERGROUND"; "OUTRAS" -> "OUTRAS COMPANHIAS"; else -> company }
                    FocusAction(label, selected = selectedCompany == company, compact = true) { onCompany(company) }
                }
            }
        }
        if (selectedCompany != "TODAS" && brands.isNotEmpty()) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    androidx.tv.material3.Text("BRANDS / PROGRAMAS", color = Cyan, fontSize = 11.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        item {
                            FocusAction("TODAS", selected = selectedBrand == "TODAS", compact = true) { onBrand("TODAS") }
                        }
                        items(brands, key = { it }) { brand ->
                            val brandEvent = base.firstOrNull { (it.brand.ifBlank { it.show }) == brand && it.thumbnail.isNotBlank() }
                            val cover = brandEvent?.thumbnail ?: companyFallbackArtwork(selectedCompany)
                            BrandImageCard(brand, cover, selectedBrand == brand) { onBrand(brand) }
                        }
                    }
                }
            }
        } else if (selectedCompany != "TODAS" && !loading) {
            item {
                StatusLine("O catálogo de $selectedCompany não informa a brand/show nos registros disponíveis. Os eventos continuam listados sem filtro de brand.")
            }
        }
        if (years.isNotEmpty()) {
            item {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(listOf(0) + years, key = { it.toString() }) { year ->
                        FocusAction(if (year == 0) "TODOS OS ANOS" else year.toString(), selected = selectedYear == year, compact = true) { onYear(year) }
                    }
                }
            }
        }
        if (showFights) {
            val company = if (selectedCompany == "OUTRAS") "TODAS" else selectedCompany
            val tokens = normalizeSearch(query).split(' ').filter(String::isNotBlank)
            val fightMatches = filterLegendaryRows(playableLegendary(legendaryMatches, legendaryEvents), company, selectedYear, "TODAS")
                .filter { match ->
                    tokens.isEmpty() || run {
                        val text = normalizeSearch(listOf(match.label, match.title, match.company, match.date, legendaryEvents[match.id]?.title.orEmpty()).joinToString(" "))
                        tokens.all { text.contains(it) }
                    }
                }
                .sortedByDescending { it.date }
            item {
                androidx.tv.material3.Text(
                    "${fightMatches.size} lutas individuais com vídeo e boas avaliações (WON/CAGEMATCH)" + if (fightMatches.size > 40) " · mostrando 40" else "",
                    color = Cyan, fontSize = 13.sp, fontWeight = FontWeight.Bold,
                )
            }
            if (fightMatches.isEmpty()) {
                item { EmptyRail("Nenhuma luta individual com vídeo para esse filtro. Escolha TODAS, outro ano, ou conecte a TV à conta.") }
            }
            items(fightMatches.take(40), key = { "lib-fight-${it.id}" }) { match ->
                LegendaryFightRow(
                    match = match,
                    event = legendaryEvents[match.id],
                    onPlay = { onPlayLegendary(match) },
                    onOpenEvent = { event -> onOpenLegendaryEvent(event) },
                )
            }
        } else when {
            loading -> item { EmptyRail("Carregando o acervo completo de $selectedCompany… pode levar alguns segundos.") }
            filtered.isEmpty() && searching -> item {
                EmptyRail(
                    if (searchLoading) "Buscando \"$query\" em todas as companhias…" else "Nenhum resultado para \"$query\". Tente outro nome ou escolha uma companhia."
                )
            }
            filtered.isEmpty() -> item { EmptyRail("Nenhum evento para esse filtro. Tente outra brand, outro ano ou TODAS.") }
            else -> items(rows, key = { row -> row.joinToString("|") { "${it.company}:${it.id}" } }) { row ->
                Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    row.forEach { event -> EventCard(event, Modifier.weight(1f), onOpen) }
                    repeat(4 - row.size) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
    }
}

private fun PpvProduct.storeCategory(): String {
    if (billingType.equals("subscription", ignoreCase = true)) return "subscription"
    val explicit = eventType.ifBlank { eventKind }.trim().lowercase(Locale.ROOT)
    val text = "$title $description".lowercase(Locale.ROOT)
    val isPpv = explicit in setOf("ppv", "ple", "premium_live_event", "premium live event") ||
        Regex("""\b(ppv|pay per view|premium live event|ple)\b""", RegexOption.IGNORE_CASE).containsMatchIn(text)
    return if (isPpv) "ppv" else "weekly"
}

private fun PpvProduct.isArchivedOffer(nowMillis: Long): Boolean {
    if (eventId.isBlank()) return false
    fun hasValue(value: String) = value.isNotBlank() && !value.equals("null", ignoreCase = true)
    if (hasValue(archivedAt) || hasValue(watchEndedAt)) return true
    val close = parsePpvTimestamp(accessCloseAt) ?: return false
    return close <= nowMillis
}

private fun PpvProduct.storeOrderTimestamp(): Long {
    parsePpvTimestamp(eventStartsAt.ifBlank { eventDate })?.let { return it }
    val day = eventDayKey()
    return if (day.isBlank()) Long.MAX_VALUE
    else runCatching { SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).parse(day)?.time ?: Long.MAX_VALUE }
        .getOrDefault(Long.MAX_VALUE)
}

private fun PpvProduct.storeStableKey(): String =
    id.ifBlank { eventId }.ifBlank { "$company|$title|$eventDate" }

@Composable
private fun StoreMetric(label: String, value: Int, valueColor: Color = White) {
    Column(
        Modifier.clip(RoundedCornerShape(12.dp))
            .background(Color(0x55302A49))
            .border(1.dp, Color(0x665D5278), RoundedCornerShape(12.dp))
            .padding(horizontal = 14.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(1.dp),
    ) {
        androidx.tv.material3.Text(value.toString(), color = valueColor, fontSize = 22.sp, fontWeight = FontWeight.Black)
        androidx.tv.material3.Text(label, color = Muted, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
    }
}

@Composable
private fun StoreScreen(
    products: List<PpvProduct>,
    ownedProducts: List<PpvProduct>,
    connected: Boolean,
    onOpen: (PpvProduct) -> Unit,
    onOpenStoreQr: () -> Unit,
) {
    var categoryFilter by rememberSaveable { mutableStateOf("all") }
    val now = System.currentTimeMillis()
    val todayKey = remember { SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).format(Date()) }
    val listState = rememberLazyListState()
    fun isOwned(product: PpvProduct) =
        ownedProducts.any { it.id == product.id || (product.eventId.isNotBlank() && it.eventId == product.eventId) }

    val activeProducts = remember(products, now) { products.filterNot { it.isArchivedOffer(now) } }
    val visibleProducts = remember(activeProducts, categoryFilter) {
        activeProducts.filter { product ->
            when (categoryFilter) {
                "ppv" -> product.storeCategory() == "ppv"
                "weekly" -> product.storeCategory() == "weekly"
                "free" -> product.priceCents <= 0L
                "subscription" -> product.storeCategory() == "subscription"
                else -> true
            }
        }
    }
    val orderedProducts = remember(visibleProducts, now, todayKey) {
        val upcoming = visibleProducts.filter {
            it.eventDayKey().isNotBlank() && it.eventDayKey() >= todayKey
        }.sortedWith(compareBy<PpvProduct> { it.storeOrderTimestamp() }
            .thenByDescending { it.featured }
            .thenBy { it.title.lowercase(Locale.ROOT) })
        val past = visibleProducts.filter {
            it.eventDayKey().isNotBlank() && it.eventDayKey() < todayKey
        }.sortedWith(compareByDescending<PpvProduct> { it.storeOrderTimestamp() }
            .thenByDescending { it.featured }
            .thenBy { it.title.lowercase(Locale.ROOT) })
        val undated = visibleProducts.filter { it.eventDayKey().isBlank() }
            .sortedWith(compareByDescending<PpvProduct> { it.featured }.thenBy { it.title.lowercase(Locale.ROOT) })
        upcoming + past + undated
    }
    val nearest = orderedProducts.firstOrNull()
    val featured = orderedProducts.firstOrNull {
        it.featured && it.storeStableKey() != nearest?.storeStableKey()
    }
    val reservedKeys = setOfNotNull(nearest?.storeStableKey(), featured?.storeStableKey())
    val remaining = orderedProducts.filterNot { it.storeStableKey() in reservedKeys }
    val freeCount = activeProducts.count { it.priceCents <= 0L }
    val liveCount = activeProducts.count { it.isLiveAt(now) }
    val categories = listOf(
        Triple("all", "Todas", activeProducts.size),
        Triple("ppv", "PPVs", activeProducts.count { it.storeCategory() == "ppv" }),
        Triple("weekly", "Semanais", activeProducts.count { it.storeCategory() == "weekly" }),
        Triple("free", "Grátis", freeCount),
        Triple("subscription", "Assinaturas", activeProducts.count { it.storeCategory() == "subscription" }),
    )

    Column(
        Modifier.fillMaxSize().padding(horizontal = 42.dp, vertical = 18.dp),
        verticalArrangement = Arrangement.spacedBy(13.dp),
    ) {
        Box(
            Modifier.fillMaxWidth()
                .clip(RoundedCornerShape(22.dp))
                .background(Brush.horizontalGradient(listOf(Color(0xFF55164F), Color(0xFF30204F), Color(0xFF15162E))))
                .border(1.5.dp, Color(0xFF9A5B91), RoundedCornerShape(22.dp))
                .padding(horizontal = 22.dp, vertical = 16.dp),
        ) {
            Row(
                Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(18.dp),
            ) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Tag("JOJO PPV STORE", Gold)
                        if (liveCount > 0) Tag("● AO VIVO", Color(0xFFFF365D))
                        if (freeCount > 0) Tag("RESGATES GRÁTIS", Color(0xFF35D399))
                    }
                    androidx.tv.material3.Text(
                        "SUA PRÓXIMA NOITE DE LUTA COMEÇA AQUI",
                        color = White,
                        fontSize = 25.sp,
                        fontWeight = FontWeight.Black,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    androidx.tv.material3.Text(
                        "PPVs, semanais, eventos gratuitos e assinaturas em um só lugar.",
                        color = Color(0xFFE4D7EE),
                        fontSize = 13.sp,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                        StoreMetric("OFERTAS", activeProducts.size)
                        StoreMetric("GRÁTIS", freeCount, Color(0xFF62E6A8))
                        StoreMetric("NO AR", liveCount, Color(0xFFFF708A))
                    }
                }
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    androidx.tv.material3.Text("COMPRE OU RESGATE PELO CELULAR", color = Gold, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    FocusAction("ABRIR LOJA NO CELULAR", primary = true, onClick = onOpenStoreQr)
                }
            }
        }

        Row(verticalAlignment = Alignment.CenterVertically) {
            androidx.tv.material3.Text(
                if (categoryFilter == "all") "${activeProducts.size} oferta(s) disponível(is)"
                else "${visibleProducts.size} de ${activeProducts.size} oferta(s)",
                color = Cyan,
                fontSize = 14.sp,
                fontWeight = FontWeight.Bold,
            )
            Spacer(Modifier.weight(1f))
            androidx.tv.material3.Text("ESCOLHA UMA CATEGORIA", color = Muted, fontSize = 11.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
        }
        LazyRow(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
            items(categories, key = { it.first }) { (key, label, count) ->
                FocusAction(
                    if (key == "free") "✦ $label ($count)" else "$label ($count)",
                    selected = categoryFilter == key,
                    compact = true,
                    accent = key == "free" || key == "subscription",
                    onClick = { categoryFilter = key },
                )
            }
        }
        if (activeProducts.isEmpty()) {
            EmptyRail("Nenhuma oferta foi retornada pela JOJOVendas.")
        } else if (visibleProducts.isEmpty()) {
            EmptyRail(
                when (categoryFilter) {
                    "free" -> "Nenhuma oferta gratuita disponível no momento."
                    "subscription" -> "Nenhum plano de assinatura publicado no momento."
                    "ppv" -> "Nenhum PPV disponível no momento."
                    "weekly" -> "Nenhum show semanal disponível no momento."
                    else -> "Ainda não há eventos ou assinaturas publicados."
                }
            )
        } else {
            LazyColumn(
                Modifier.weight(1f),
                state = listState,
                verticalArrangement = Arrangement.spacedBy(15.dp),
                contentPadding = PaddingValues(bottom = 36.dp),
            ) {
                if (nearest != null) {
                    item(key = "store-nearest-${nearest.storeStableKey()}") {
                        FeaturedPpv(
                            nearest,
                            isOwned(nearest),
                            onOpen,
                            when {
                                nearest.eventDayKey().isBlank() -> "OFERTA DISPONÍVEL"
                                nearest.featured && featured == null -> "★ EM DESTAQUE · PRÓXIMO EVENTO"
                                else -> "PRÓXIMO EVENTO"
                            },
                        )
                    }
                }
                if (featured != null) {
                    item(key = "store-featured-${featured.storeStableKey()}") {
                        FeaturedPpv(featured, isOwned(featured), onOpen, "★ EM DESTAQUE")
                    }
                }
                if (remaining.isNotEmpty()) {
                    item {
                        androidx.tv.material3.Text("TODAS AS OFERTAS", color = White, fontSize = 19.sp, fontWeight = FontWeight.Bold)
                    }
                    items(remaining.chunked(3), key = { row -> row.joinToString("|") { it.storeStableKey() } }) { row ->
                        Row(horizontalArrangement = Arrangement.spacedBy(18.dp)) {
                            row.forEach { product ->
                                ProductCard(product, Modifier.weight(1f), owned = isOwned(product), onClick = onOpen)
                            }
                            repeat(3 - row.size) { Spacer(Modifier.weight(1f)) }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun FeaturedPpv(product: PpvProduct, owned: Boolean, onOpen: (PpvProduct) -> Unit, highlightLabel: String) {
    val schedule = remember(product.eventDate, product.eventTime) { formatEventSchedule(product.eventDate, product.eventTime, System.currentTimeMillis()) }
    val freeOffer = product.priceCents <= 0L && !owned
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp))
            .background(Brush.horizontalGradient(listOf(Color(0xFF4A1650), Color(0xFF2A1B52), Color(0xFF16122C))))
            .border(2.dp, if (freeOffer) Color(0xFF48D99A) else Gold, RoundedCornerShape(20.dp)).padding(18.dp),
        horizontalArrangement = Arrangement.spacedBy(20.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        RemoteCover(product.posterUrl, "Pôster de ${product.title}", Modifier.width(300.dp).aspectRatio(16f / 9f).clip(RoundedCornerShape(12.dp)), product.company)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Tag(if (freeOffer) "✦ RESGATE GRÁTIS" else highlightLabel, if (freeOffer) Color(0xFF35D399) else if (highlightLabel.contains("DESTAQUE")) Gold else Cyan)
            androidx.tv.material3.Text(product.title, color = White, fontSize = 28.sp, fontWeight = FontWeight.Black, maxLines = 2, overflow = TextOverflow.Ellipsis)
            androidx.tv.material3.Text(
                "${product.company} · ${schedule.dateLabel}${schedule.timeLabel.takeIf(String::isNotBlank)?.let { " · $it" }.orEmpty()} · ${schedule.countdown}",
                color = Cyan, fontSize = 14.sp, fontWeight = FontWeight.Bold,
            )
            androidx.tv.material3.Text(
                when {
                    owned -> "✓ ACESSO LIBERADO NA SUA CONTA"
                    freeOffer -> "GRÁTIS PARA MEMBROS JOJO · SEM PIX"
                    else -> formatMoney(product.priceCents)
                },
                color = if (owned || freeOffer) Color(0xFF62E6A8) else Magenta,
                fontSize = 16.sp,
                fontWeight = FontWeight.Bold,
            )
        }
        FocusAction(
            when {
                owned -> "VER DETALHES"
                freeOffer -> "RESGATAR"
                else -> "VER OFERTA"
            },
            primary = true,
        ) { onOpen(product) }
    }
}
@Composable
private fun StoreQrDialog(url: String, onDismiss: () -> Unit) {
    ModalScrim(onDismiss) {
        Row(
            Modifier.fillMaxWidth(0.7f).clip(RoundedCornerShape(24.dp)).background(Panel).padding(30.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(30.dp),
        ) {
            val qr = remember(url) { createQr(url) }
            Box(Modifier.size(230.dp).clip(RoundedCornerShape(18.dp)).background(Color.White).padding(12.dp), contentAlignment = Alignment.Center) {
                if (qr != null) Image(qr.asImageBitmap(), contentDescription = "QR Code da loja JOJOVendas", modifier = Modifier.fillMaxSize())
                else androidx.tv.material3.Text("QR indisponível", color = Ink)
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                androidx.tv.material3.Text("LOJA JOJOVENDAS", color = Cyan, fontSize = 13.sp, fontWeight = FontWeight.Bold, letterSpacing = 2.sp)
                androidx.tv.material3.Text("Compre pelo celular", color = White, fontSize = 28.sp, fontWeight = FontWeight.Bold)
                androidx.tv.material3.Text("Abra a câmera do celular e leia o QR Code. A compra é feita na loja, com pagamento seguro. Depois do pagamento, o PPV aparece na aba WATCH desta TV.", color = Muted, fontSize = 15.sp)
                androidx.tv.material3.Text(url.removePrefix("https://"), color = Gold, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                FocusAction("FECHAR", primary = true, onClick = onDismiss)
            }
        }
    }
}

@Composable
private fun WatchScreen(
    products: List<PpvProduct>,
    events: List<LibraryEvent>,
    legendaryMatches: List<LegendaryMatch>,
    legendaryEvents: Map<String, LibraryEvent>,
    individualMatches: List<Match>,
    connected: Boolean,
    nowMillis: Long,
    busyMessage: String,
    matchError: String,
    loading: Boolean,
    onRefresh: () -> Unit,
    onOpen: (PpvProduct) -> Unit,
    onPair: () -> Unit,
) {
    var query by rememberSaveable { mutableStateOf("") }
    var shuffleKey by rememberSaveable { mutableStateOf(0) }
    var lastFeaturedSelection by rememberSaveable { mutableStateOf("") }
    val featured = remember(
        products, events, query, shuffleKey, legendaryMatches, legendaryEvents, individualMatches,
    ) {
        val tokens = normalizeSearch(query).split(' ').filter(String::isNotBlank)
        products.mapNotNull { product ->
            val event = findLinkedPpvEvent(product, events)
            val card = product.fightCard + event?.fightCard.orEmpty()
            val productDay = product.eventDate.take(10).ifBlank { product.eventStartsAt.take(10) }
            val targetEventIds = listOf(product.eventId, event?.id.orEmpty()).filter(String::isNotBlank)

            fun belongsToProductEvent(
                matchEventId: String,
                company: String,
                date: String,
                eventTitle: String,
                allowCompanyDateFallback: Boolean = false,
            ): Boolean {
                val rawId = matchEventId.trim()
                val shortId = rawId.substringAfter('|', rawId)
                if (targetEventIds.any { it.equals(rawId, true) || it.equals(shortId, true) }) return true
                if (!company.equals(product.company, true)) return false
                if (productDay.isBlank() || date.take(10) != productDay) return false
                if (allowCompanyDateFallback) return true
                val wantedTitle = normalizeArtworkTitle(product.title)
                val actualTitle = normalizeArtworkTitle(eventTitle)
                return wantedTitle.isNotBlank() && actualTitle.isNotBlank() &&
                    (wantedTitle == actualTitle || wantedTitle.contains(actualTitle) || actualTitle.contains(wantedTitle))
            }

            // A curadoria Oracle e a rota /api/tv/matches são feeds separados.
            // Liga ambos ao PPV; antes, a tela só olhava o fightCard embutido no evento.
            val linkedRatedMatches = legendaryMatches.filter { match ->
                belongsToProductEvent(match.eventId, match.company, match.date, match.title) ||
                    (event != null && legendaryEvents[match.id]?.id?.equals(event.id, true) == true)
            }
            val linkedIndividualMatches = individualMatches.filter { match ->
                belongsToProductEvent(
                    match.eventId, match.company, match.date, match.title,
                    allowCompanyDateFallback = match.eventId.isBlank(),
                )
            }
            val bestWon = (
                card.mapNotNull { it.stars } + linkedRatedMatches.mapNotNull { it.stars }
            ).maxOrNull()
            val bestCage = (
                card.mapNotNull { it.cage } + linkedRatedMatches.mapNotNull { it.cage }
            ).maxOrNull()
            val ratedWell = (bestWon ?: 0.0) >= 4.25 || (bestCage ?: 0.0) >= 8.0
            val hasVideo = event?.availableVideoSources()?.isNotEmpty() == true ||
                card.any { it.sources.isNotEmpty() } ||
                linkedRatedMatches.any { it.hasIndividualVideoPlayback() } ||
                linkedIndividualMatches.any { it.sources.isNotEmpty() }
            val searchable = normalizeSearch(
                listOf(
                    product.title, product.company, product.eventDate, event?.title.orEmpty(),
                    card.joinToString(" ") { it.title },
                    linkedRatedMatches.joinToString(" ") { it.label },
                    linkedIndividualMatches.joinToString(" ") { it.label },
                ).joinToString(" ")
            )
            if (ratedWell && hasVideo && tokens.all { searchable.contains(it) }) {
                Triple(product, bestWon, bestCage)
            } else null
        }.distinctBy { it.first.eventId.ifBlank { it.first.id } }.let { candidates ->
            val previous = lastFeaturedSelection.split("|").filter(String::isNotBlank).toSet()
            val fresh = candidates.filterNot { it.first.eventId.ifBlank { it.first.id } in previous }
            (if (shuffleKey > 0 && fresh.size >= minOf(5, candidates.size)) fresh else candidates)
                .shuffled().take(5)
        }
    }
    LaunchedEffect(featured) {
        lastFeaturedSelection = featured.joinToString("|") { it.first.eventId.ifBlank { it.first.id } }
    }
    val visibleFeatured = remember(featured, products) {
        if (featured.isNotEmpty()) featured
        else products.take(12).map { Triple(it, null, null) }
    }

    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 42.dp, vertical = 24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    androidx.tv.material3.Text("PPVs EM DESTAQUE", color = White, fontSize = 31.sp, fontWeight = FontWeight.Bold)
                    androidx.tv.material3.Text(
                        "PPVs dos seus acessos com lutas bem avaliadas e vídeo cadastrado. A transmissão abre no horário autorizado.",
                        color = Muted, fontSize = 15.sp,
                    )
                }
                if (connected) FocusAction("ATUALIZAR · OUTROS 5", primary = true, compact = true, onClick = {
                    shuffleKey += 1
                    onRefresh()
                })
            }
        }
        if (!connected) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    StatusLine("Conecte a TV à conta que possui os acessos aos PPVs.")
                    FocusAction("CONECTAR PELO CELULAR", accent = true, onClick = onPair)
                }
            }
        } else {
            if (busyMessage.isNotBlank()) item { StatusLine(busyMessage) }
            if (matchError.isNotBlank()) item { StatusLine(matchError) }
            item {
                SearchField(
                    value = query,
                    onValueChange = { query = it },
                    placeholder = "Buscar PPV, empresa ou luta",
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            if (visibleFeatured.isEmpty()) {
                item {
                    if (loading && query.isBlank()) LoadingRail("PPVs em destaque e lutas vinculadas", true)
                    else EmptyRail(
                        when {
                            query.isNotBlank() -> "Nenhum PPV com vídeo e boa avaliação corresponde a essa busca."
                            products.isEmpty() -> "Nenhum PPV com acesso foi retornado para esta TV. Atualize suas compras ou reconecte a conta."
                            else -> "Seus ${products.size} acesso(s) foram carregados, mas ainda não há PPV com luta bem avaliada e vídeo aprovado compatível."
                        }
                    )
                }
            } else {
                item {
                    androidx.tv.material3.Text(
                        if (featured.isNotEmpty()) "${featured.size} PPV(s) com boa avaliação e vídeo" else "Seus PPVs adquiridos · aguardando vínculo de lutas/avaliações",
                        color = Cyan, fontSize = 13.sp, fontWeight = FontWeight.Bold,
                    )
                }
                items(visibleFeatured, key = { "featured-ppv-${it.first.id}-${it.first.eventId}" }) { (product, won, cage) ->
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        ProductCard(
                            product, Modifier.width(270.dp), owned = true, live = false,
                            onClick = { selected -> if (product.watchEnabled && ppvCanWatchNow(product, nowMillis)) onOpen(selected) },
                        )
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            androidx.tv.material3.Text(product.title, color = White, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                            androidx.tv.material3.Text(product.company.uppercase(Locale.ROOT), color = Cyan, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            androidx.tv.material3.Text(
                                listOfNotNull(
                                    won?.let { "WON ${formatLegendaryScore(it)}★" },
                                    cage?.let { "CAGEMATCH ${formatLegendaryScore(it)}/10" },
                                ).joinToString(" · ").ifBlank { "Lutas/avaliações ainda não vinculadas" },
                                color = if (won != null || cage != null) Gold else Muted, fontSize = 12.sp,
                            )
                            if (product.watchEnabled && ppvCanWatchNow(product, nowMillis)) {
                                FocusAction("ASSISTIR PPV", primary = true, compact = true, onClick = { onOpen(product) })
                            } else {
                                val schedule = formatEventSchedule(product.eventDate, product.eventTime, nowMillis)
                                androidx.tv.material3.Text(
                                    "ACESSO CONFIRMADO · ${schedule.dateLabel} ${schedule.timeLabel} · ${schedule.countdown}",
                                    color = Muted, fontSize = 12.sp, maxLines = 2,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun LiveScreen(
    entries: List<LiveEntry>,
    scheduleEvents: List<ScheduledLiveEvent>,
    nowMillis: Long,
    refreshing: Boolean,
    connected: Boolean,
    busyMessage: String,
    onPlay: (PpvProduct) -> Unit,
    onBuy: (PpvProduct) -> Unit,
    onPair: () -> Unit,
    onRefresh: () -> Unit,
    onOpenWatch: () -> Unit,
    onOpenSchedule: (ScheduledLiveEvent) -> Unit,
) {
    val todaysEvents = remember(scheduleEvents, entries, nowMillis) {
        scheduleEvents
        .filter { it.isTodayOrActive(nowMillis) }
        .distinctBy { event ->
            val title = normalizeArtworkTitle(event.title).removePrefix("aew").removePrefix("roh")
            val canonical = when {
                title.contains("collision") -> "collision"
                title.contains("dynamite") -> "dynamite"
                else -> title
            }
            "${event.company}|${event.date.take(10)}|$canonical"
        }
        .filterNot { scheduled ->
            entries.any { entry ->
                val product = entry.product
                val sameDay = product.eventDayKey() == scheduled.date.take(10)
                val sameCompany = product.company.equals(scheduled.company, true)
                val pTitle = normalizeArtworkTitle(product.title).removePrefix("aew").removePrefix("roh")
                val sTitle = normalizeArtworkTitle(scheduled.title).removePrefix("aew").removePrefix("roh")
                sameDay && sameCompany && (pTitle == sTitle || (pTitle.contains("collision") && sTitle.contains("collision")))
            }
        }
    }
    val onAirCount = remember(entries, todaysEvents, nowMillis) { entries.count { it.onAir } + todaysEvents.count { it.isLiveAt(nowMillis) } }
    val todayCount = remember(entries, todaysEvents) {
        (
        entries.map { "${it.product.company}|${it.product.eventDayKey()}|${normalizeArtworkTitle(it.product.title)}" } +
            todaysEvents.map { "${it.company}|${it.date.take(10)}|${normalizeArtworkTitle(it.title)}" }
        ).filter { key ->
            val fields = key.split('|')
            fields.size == 3 && fields[1].isNotBlank() && fields[2].isNotBlank()
        }.distinct().size
    }
    val todayKey = remember(nowMillis) { SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).format(Date(nowMillis)) }
    // Calendário curto: só hoje e os próximos 3 dias.
    val limitKey = remember(todayKey) { SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).format(Date(nowMillis + 3L * 24L * 60L * 60L * 1000L)) }
    val programmingEvents = remember(scheduleEvents, todayKey, limitKey) {
        scheduleEvents
        .filter { event ->
            val date = event.date.take(10)
            date.matches(Regex("\\d{4}-\\d{2}-\\d{2}")) && date >= todayKey && date <= limitKey
        }
        .distinctBy { it.company + "|" + it.date.take(10) + "|" + normalizeArtworkTitle(it.title) }
        .sortedWith(
            compareBy<ScheduledLiveEvent> { it.date.take(10) }
                .thenBy { it.startsAt.ifBlank { it.localStart } }
                .thenBy { it.title }
        )
    }
    val scheduleCompanies = remember(programmingEvents) { programmingEvents.map { it.company.uppercase(Locale.ROOT) }.distinct().sorted() }
    var selectedScheduleCompany by rememberSaveable { mutableStateOf("TODAS") }
    val visibleProgrammingEvents = remember(programmingEvents, selectedScheduleCompany) {
        if (selectedScheduleCompany == "TODAS") programmingEvents
        else programmingEvents.filter { it.company.equals(selectedScheduleCompany, true) }
    }
    val hasAnything = entries.isNotEmpty() || todaysEvents.isNotEmpty()
    val entitledLiveEntries = remember(entries) { entries.filter { it.owned && it.onAir } }
    val otherLiveEntries = remember(entries) { entries.filterNot { it.owned && it.onAir } }
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 42.dp, vertical = 24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    androidx.tv.material3.Text("AO VIVO / HOJE", color = White, fontSize = 31.sp, fontWeight = FontWeight.Bold)
                    androidx.tv.material3.Text(
                        when {
                            onAirCount > 0 -> "$onAirCount transmissão(ões) no ar agora · $todayCount show(s) hoje"
                            todayCount > 0 -> "$todayCount show(s) programado(s) para hoje."
                            hasAnything -> "Eventos de hoje aparecem aqui mesmo sem oferta na JOJOVendas."
                            else -> "Nenhum evento programado para hoje."
                        },
                        color = if (onAirCount > 0) Color(0xFFFF7A93) else Muted, fontSize = 15.sp,
                    )
                }
                FocusAction(if (refreshing) "ATUALIZANDO…" else "ATUALIZAR", compact = true, onClick = onRefresh)
            }
        }
        if (busyMessage.isNotBlank()) item { StatusLine(busyMessage) }
        if (entitledLiveEntries.isNotEmpty()) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    androidx.tv.material3.Text("● AO VIVO · ACESSO LIBERADO PARA VOCÊ", color = Color(0xFFFF718F), fontSize = 21.sp, fontWeight = FontWeight.Black)
                    androidx.tv.material3.Text("Seu resgate ou compra já está confirmado. Entre direto na transmissão pela TV.", color = Muted, fontSize = 13.sp)
                }
            }
            itemsIndexed(entitledLiveEntries, key = { _, entry -> "owned-live-${entry.product.id}-${entry.product.eventId}" }) { index, entry ->
                LiveBanner(entry, index + 1, entitledLiveEntries.size, nowMillis, onPlay, onBuy)
            }
        }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    androidx.tv.material3.Text("PROGRAMAÇÃO", color = White, fontSize = 22.sp, fontWeight = FontWeight.Bold)
                    androidx.tv.material3.Text(
                        "Hoje e os próximos 3 dias, organizados por companhia. A data é a data local do evento.",
                        color = Muted, fontSize = 13.sp,
                    )
                }
                LazyRow(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                    item {
                        FocusAction(
                            "TODAS",
                            selected = selectedScheduleCompany == "TODAS",
                            compact = true,
                            onClick = { selectedScheduleCompany = "TODAS" },
                        )
                    }
                    items(scheduleCompanies, key = { "schedule-company-" + it }) { company ->
                        FocusAction(
                            company,
                            selected = selectedScheduleCompany == company,
                            compact = true,
                            onClick = { selectedScheduleCompany = company },
                        )
                    }
                }
            }
        }
        if (visibleProgrammingEvents.isEmpty()) {
            item {
                EmptyRail(
                    if (programmingEvents.isEmpty()) {
                        "Nenhum evento nos próximos 3 dias na programação oficial."
                    } else {
                        "Nenhum evento de " + selectedScheduleCompany + " nos próximos 3 dias."
                    }
                )
            }
        } else {
            items(visibleProgrammingEvents, key = { "program-" + it.id }) { event ->
                ScheduleEventCard(event, nowMillis, onOpenSchedule)
            }
        }
        if (otherLiveEntries.isNotEmpty()) {
            item {
                androidx.tv.material3.Text("PPVS DA LOJA", color = White, fontSize = 21.sp, fontWeight = FontWeight.Bold)
            }
            itemsIndexed(otherLiveEntries, key = { _, entry -> "live-${entry.product.id}-${entry.product.eventId}" }) { index, entry ->
                LiveBanner(entry, index + 1, otherLiveEntries.size, nowMillis, onPlay, onBuy)
            }
            if (!connected) {
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        StatusLine("Já comprou? Conecte esta TV à conta que fez a compra para assistir.")
                        FocusAction("CONECTAR PELO CELULAR", accent = true, onClick = onPair)
                    }
                }
            }
        }
        if (!hasAnything) {
            item {
                Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Panel).padding(20.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        androidx.tv.material3.Text("◉", color = Cyan, fontSize = 30.sp, fontWeight = FontWeight.Black)
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            androidx.tv.material3.Text("NENHUM EVENTO NA AGENDA DE HOJE", color = White, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                            androidx.tv.material3.Text("A programação oficial aparece aqui sem depender de PPV à venda.", color = Muted, fontSize = 13.sp)
                        }
                        FocusAction("MINHAS COMPRAS", compact = true, onClick = onOpenWatch)
                    }
                }
            }
        }
    }
}

@Composable
private fun ScheduleEventCard(
    event: ScheduledLiveEvent,
    nowMillis: Long,
    onClick: (ScheduledLiveEvent) -> Unit,
) {
    val onAir = event.isLiveAt(nowMillis)
    val accent = if (onAir) Color(0xFFFF365D) else Gold
    Row(
        Modifier.fillMaxWidth().clickFocus { onClick(event) }
            .clip(RoundedCornerShape(18.dp))
            .background(Brush.horizontalGradient(listOf(Color(0xFF32203A), Color(0xFF1B1730), Panel)))
            .border(2.dp, accent, RoundedCornerShape(18.dp))
            .padding(horizontal = 22.dp, vertical = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(18.dp),
    ) {
        val poster = event.posterUrl.ifBlank { schedulePosterFallback(event) }
        if (poster.isNotBlank()) RemoteCover(poster, "Pôster de ${event.title}", Modifier.width(116.dp).height(82.dp), event.company)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(Modifier.clip(RoundedCornerShape(6.dp)).background(accent).padding(horizontal = 10.dp, vertical = 5.dp)) {
                    androidx.tv.material3.Text(
                        run {
                            val start = event.startsAtMillis()
                            val eventDate = event.date.take(10)
                            val today = SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).format(Date(nowMillis))
                            when {
                                onAir -> "● AO VIVO"
                                start != null && start > nowMillis ->
                                    if (eventDate == today) "HOJE · " + event.displayStartTime() else "PROGRAMADO"
                                start != null -> "ENCERRADO"
                                eventDate > today -> "PROGRAMADO"
                                eventDate == today ->
                                    "HOJE" + event.displayStartTime().takeIf { it.isNotBlank() }?.let { " · " + it }.orEmpty()
                                else -> "ENCERRADO"
                            }
                        },
                        color = if (onAir) White else Ink, fontSize = 12.sp, fontWeight = FontWeight.Black,
                    )
                }
                androidx.tv.material3.Text(
                    "${event.company} · ${event.show}".trim(' ', '·'),
                    color = Color(0xFFFFD9A0), fontSize = 12.sp, fontWeight = FontWeight.Bold,
                )
            }
            androidx.tv.material3.Text(event.title, color = White, fontSize = 23.sp, fontWeight = FontWeight.Black, maxLines = 2, overflow = TextOverflow.Ellipsis)
            val details = listOf(event.venue, event.status.replace('_', ' ')).filter { it.isNotBlank() }.joinToString(" · ")
            if (details.isNotBlank()) androidx.tv.material3.Text(details, color = Muted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val start = event.startsAtMillis()
            // Usa a data civil publicada no catálogo, sem converter o dia japonês para o fuso da TV.
            val rawDate = event.date.take(10)
            val dateLabel = if (rawDate.matches(Regex("\\d{4}-\\d{2}-\\d{2}"))) {
                rawDate.substring(8, 10) + "/" + rawDate.substring(5, 7) + "/" + rawDate.substring(0, 4)
            } else rawDate
            val timeLabel = event.displayStartTime().ifBlank { "Horário a confirmar" }
            val countdown = when {
                onAir -> "TRANSMISSÃO EM ANDAMENTO"
                start == null -> ""
                start > nowMillis -> scheduleCountdown(start - nowMillis)
                else -> "Evento encerrado"
            }
            val scheduleLine = listOf(dateLabel, timeLabel, countdown).filter { it.isNotBlank() }.joinToString(" · ")
            androidx.tv.material3.Text(scheduleLine, color = Gold, fontSize = 13.sp, fontWeight = FontWeight.Bold)
            androidx.tv.material3.Text(
                "Abra para ver os detalhes e as opções que realmente estão disponíveis.",
                color = Color(0xFFE8DFF2), fontSize = 12.sp, maxLines = 2,
            )
        }
        androidx.tv.material3.Text("›", color = Cyan, fontSize = 28.sp, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun LiveBanner(entry: LiveEntry, position: Int, total: Int, nowMillis: Long, onPlay: (PpvProduct) -> Unit, onBuy: (PpvProduct) -> Unit) {
    val product = entry.product
    val compact = total > 1
    val highlightedAccess = entry.owned && entry.onAir
    val glowAlpha = if (highlightedAccess) {
        val glowTransition = rememberInfiniteTransition(label = "jojo-live-access-glow")
        val alpha by glowTransition.animateFloat(
            initialValue = 0.35f,
            targetValue = 1f,
            animationSpec = infiniteRepeatable(animation = tween(850), repeatMode = RepeatMode.Reverse),
            label = "jojo-live-access-glow-alpha",
        )
        alpha
    } else {
        0.85f
    }
    val accent = if (entry.onAir) Color(0xFFFF365D) else Gold
    val schedule = formatEventSchedule(product.eventStartsAt.ifBlank { product.eventDate }, product.eventTime, nowMillis)
    val canWatchNow = entry.owned && product.watchEnabled && ppvCanWatchNow(product, nowMillis)
    val cardBorder = if (highlightedAccess) accent.copy(alpha = 0.25f + glowAlpha * 0.65f) else accent
    Box(
        Modifier.fillMaxWidth().height(if (compact) 120.dp else 158.dp).clip(RoundedCornerShape(20.dp))
            .background(Brush.horizontalGradient(listOf(if (highlightedAccess) Color(0xFF67142F) else if (entry.onAir) Color(0xFF5B102A) else Color(0xFF3A2C12), Color(0xFF35113C), Color(0xFF1B1530))))
            .border(if (highlightedAccess) 4.dp else 2.dp, cardBorder, RoundedCornerShape(20.dp))
            .then(if (highlightedAccess) Modifier.border(1.5.dp, White.copy(alpha = 0.25f + glowAlpha * 0.6f), RoundedCornerShape(20.dp)) else Modifier)
            .padding(horizontal = 24.dp, vertical = if (compact) 12.dp else 18.dp),
    ) {
        Row(Modifier.fillMaxSize(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(if (compact) 4.dp else 7.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Box(Modifier.clip(RoundedCornerShape(6.dp)).background(if (entry.onAir) Color(0xFFE51D48) else Gold).padding(horizontal = 10.dp, vertical = 5.dp)) {
                        androidx.tv.material3.Text(
                            if (entry.onAir) "● AO VIVO" else "HOJE" + product.eventTime.take(5).takeIf { it.isNotBlank() }?.let { " · $it" }.orEmpty(),
                            color = if (entry.onAir) White else Ink, fontSize = 13.sp, fontWeight = FontWeight.Black, letterSpacing = 1.sp,
                        )
                    }
                    androidx.tv.material3.Text(
                        (if (compact) "TRANSMISSÃO $position DE $total · " else "") + when {
                            entry.owned && entry.onAir -> "✓ ACESSO LIBERADO"
                            entry.owned -> "ACESSO CONFIRMADO"
                            product.priceCents <= 0L -> "OFERTA GRÁTIS"
                            else -> "PPV À VENDA"
                        },
                        color = if (entry.owned && entry.onAir) Color(0xFF8CFFC5) else Color(0xFFFFB7C7),
                        fontSize = 12.sp, fontWeight = FontWeight.Black,
                    )
                }
                androidx.tv.material3.Text(
                    product.title,
                    color = White, fontSize = if (compact) 20.sp else 25.sp, fontWeight = FontWeight.Black,
                    maxLines = if (compact) 1 else 2, overflow = TextOverflow.Ellipsis,
                )
                androidx.tv.material3.Text(
                    "${schedule.dateLabel}${schedule.timeLabel.takeIf(String::isNotBlank)?.let { " · $it" }.orEmpty()} · ${schedule.countdown}",
                    color = Gold, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
                if (!compact) {
                    androidx.tv.material3.Text(
                        when {
                            canWatchNow -> "Seu acesso está liberado. ASSISTA DIRETO PELA TV."
                            entry.owned -> "Seu acesso está confirmado. A opção de assistir será liberada no horário do evento."
                            product.priceCents <= 0L -> "Resgate grátis na TV para liberar a transmissão na sua conta JOJO."
                            else -> "Compre pelo QR Code para ter acesso quando a transmissão começar."
                        },
                        color = Color(0xFFFFE6EB), fontSize = 13.sp, maxLines = 2,
                    )
                }
            }
            if (entry.owned && canWatchNow) {
                FocusAction("ASSISTA AQUI", primary = true, live = entry.onAir, onClick = { onPlay(product) })
            } else if (entry.owned) {
                Tag("LIBERA NO HORÁRIO", Gold)
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    FocusAction(if (product.priceCents <= 0L) "RESGATAR GRÁTIS" else "COMPRAR", primary = true, compact = true, onClick = { onBuy(product) })
                }
            }
        }
    }
}

@Composable
private fun MessagesScreen(
    messages: List<InboxMessage>,
    unreadCount: Int,
    loading: Boolean,
    error: String,
    onRefresh: () -> Unit,
    onMarkRead: (String) -> Unit,
    onMarkAllRead: () -> Unit,
    onBack: () -> Unit,
) {
    fun formattedTime(seconds: Long): String {
        if (seconds <= 0L) return "Data indisponível"
        return runCatching {
            SimpleDateFormat("dd/MM/yyyy · HH:mm", Locale("pt", "BR"))
                .apply { timeZone = TimeZone.getTimeZone("America/Sao_Paulo") }
                .format(Date(seconds * 1000L))
        }.getOrDefault("Data indisponível")
    }
    Column(
        Modifier.fillMaxSize().padding(horizontal = 42.dp, vertical = 24.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                androidx.tv.material3.Text("MENSAGENS", color = White, fontSize = 30.sp, fontWeight = FontWeight.Bold)
                androidx.tv.material3.Text(
                    "$unreadCount não lida(s) · Caixa sincronizada com o site JOJO Library",
                    color = Muted, fontSize = 14.sp,
                )
            }
            if (unreadCount > 0) FocusAction("MARCAR TODAS COMO LIDAS", accent = true, compact = true, onClick = onMarkAllRead)
            FocusAction("ATUALIZAR", compact = true, onClick = onRefresh)
            FocusAction("VOLTAR", compact = true, onClick = onBack)
        }
        if (error.isNotBlank()) StatusLine(error)
        if (loading && messages.isEmpty()) StatusLine("Carregando sua caixa de mensagens…")
        if (messages.isEmpty() && !loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    androidx.tv.material3.Text("✉", color = Magenta, fontSize = 44.sp)
                    androidx.tv.material3.Text("Sua caixa está vazia", color = White, fontSize = 24.sp, fontWeight = FontWeight.Bold)
                    androidx.tv.material3.Text("Quando a JOJO liberar um acesso, publicar uma oferta ou enviar um aviso, ele aparecerá aqui.", color = Muted, fontSize = 15.sp)
                }
            }
        } else {
            LazyColumn(
                Modifier.fillMaxSize(),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                contentPadding = PaddingValues(bottom = 28.dp),
            ) {
                items(messages, key = { it.id }) { message ->
                    Row(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp))
                            .background(if (message.readAt == null) Color(0xFF282039) else Panel)
                            .border(if (message.readAt == null) 2.dp else 1.dp, if (message.readAt == null) Magenta else Color(0xFF393149), RoundedCornerShape(14.dp))
                            .padding(16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(18.dp),
                    ) {
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                androidx.tv.material3.Text(message.title, color = White, fontSize = 18.sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                if (message.readAt == null) androidx.tv.material3.Text("NOVA", color = Magenta, fontSize = 11.sp, fontWeight = FontWeight.Black)
                            }
                            androidx.tv.material3.Text(formattedTime(message.createdAt), color = Muted, fontSize = 12.sp)
                            androidx.tv.material3.Text(message.body, color = White, fontSize = 15.sp, lineHeight = 21.sp)
                        }
                        if (message.readAt == null) {
                            FocusAction("MARCAR LIDA", compact = true, primary = true, onClick = { onMarkRead(message.id) })
                        } else {
                            androidx.tv.material3.Text("LIDA", color = Muted, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AccountScreen(
    connected: Boolean,
    purchased: List<PpvProduct>,
    jojoPlayerEnabled: Boolean,
    onToggleJojoPlayer: () -> Unit,
    deviceName: String,
    appVersion: String,
    message: String,
    onClearCache: () -> String,
    onPreferences: () -> Unit,
    updateMessage: String,
    onCheckUpdate: () -> Unit,
    onRefresh: () -> Unit,
    onWatch: () -> Unit,
    onDisconnect: () -> Unit,
    onPair: () -> Unit,
    onOpenProduct: (PpvProduct) -> Unit,
    onTestPlayers: () -> Unit,
) {
    var cacheStatus by remember { mutableStateOf("") }
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 42.dp, vertical = 26.dp),
        verticalArrangement = Arrangement.spacedBy(18.dp),
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                androidx.tv.material3.Text("MINHA CONTA", color = White, fontSize = 31.sp, fontWeight = FontWeight.Bold)
                androidx.tv.material3.Text(
                    if (connected) "Esta TV está vinculada à sua conta JOJO." else "Esta TV ainda não está vinculada a uma conta JOJO.",
                    color = if (connected) Color(0xFF39D98A) else Muted, fontSize = 16.sp,
                )
                androidx.tv.material3.Text("A identificação é protegida por um token exclusivo deste aparelho. O perfil (nome/e-mail) não é exposto pela API de TV atual.", color = Muted, fontSize = 13.sp, maxLines = 2)
            }
        }
        item {
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(14.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    androidx.tv.material3.Text("PLAYER JOJO EXPERIMENTAL", color = Cyan, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                    androidx.tv.material3.Text(
                        if (jojoPlayerEnabled) "Ativado: controles JOJO e tela de avaliação ao terminar vídeos nativos. Em vídeos incorporados, use ENCERRAR E AVALIAR."
                        else "Desativado: mantém os controles anteriores. Ative para testar a experiência JOJO.",
                        color = Muted, fontSize = 12.sp,
                    )
                }
                FocusAction(
                    if (jojoPlayerEnabled) "DESATIVAR PLAYER JOJO" else "ATIVAR PLAYER JOJO",
                    selected = jojoPlayerEnabled,
                    primary = jojoPlayerEnabled,
                    accent = !jojoPlayerEnabled,
                    onClick = onToggleJojoPlayer,
                )
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                FocusAction("PREFERÊNCIAS DESTA TV", accent = true, onClick = onPreferences)
                FocusAction("TESTAR PLAYERS", primary = true, onClick = onTestPlayers)
                if (connected) {
                    FocusAction("ATUALIZAR COMPRAS", onClick = onRefresh)
                    FocusAction("ABRIR JOJO WATCH", primary = true, onClick = onWatch)
                } else FocusAction("CONECTAR PELO CELULAR", primary = true, onClick = onPair)
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                FocusAction("LIMPAR CACHE DO APP", accent = true, onClick = { cacheStatus = onClearCache() })
                androidx.tv.material3.Text(
                    "Apaga somente arquivos temporários. Login, pareamento, avaliações e progresso ficam preservados.",
                    color = Muted, fontSize = 12.sp, maxLines = 2, modifier = Modifier.weight(1f),
                )
            }
            if (cacheStatus.isNotBlank()) StatusLine(cacheStatus)
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                FocusAction("BUSCAR ATUALIZAÇÃO", compact = true, onClick = onCheckUpdate)
                if (updateMessage.isNotBlank()) androidx.tv.material3.Text(updateMessage, color = Muted, fontSize = 13.sp, maxLines = 2, modifier = Modifier.weight(1f))
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                AccountInfoTile("APARELHO", deviceName)
                AccountInfoTile("VERSÃO DO APP", appVersion)
                AccountInfoTile("PPVS COM ACESSO", purchased.size.toString())
            }
        }
        if (message.isNotBlank()) item { StatusLine(message) }
        if (connected) {
            item {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        androidx.tv.material3.Text("MINHAS COMPRAS", color = White, fontSize = 22.sp, fontWeight = FontWeight.Bold)
                        androidx.tv.material3.Text("Somente autorizações confirmadas pelo servidor.", color = Muted, fontSize = 13.sp)
                    }
                    FocusAction("DESVINCULAR ESTA TV", compact = true, accent = true, onClick = onDisconnect)
                }
            }
            if (purchased.isEmpty()) item {
                EmptyRail("Nenhuma compra ativa foi encontrada para esta conta. Depois da confirmação do pagamento, atualize os acessos.")
            } else {
                items(purchased, key = { "account-${it.id}-${it.eventId}" }) { product ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                        ProductCard(product, Modifier.width(270.dp), owned = true, onClick = onOpenProduct)
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            androidx.tv.material3.Text("✅ COMPRA CONFIRMADA", color = Color(0xFF39D98A), fontSize = 15.sp, fontWeight = FontWeight.Bold)
                            androidx.tv.material3.Text(product.title, color = White, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                            val schedule = formatEventSchedule(product.eventDate, product.eventTime, System.currentTimeMillis())
                            androidx.tv.material3.Text("${schedule.dateLabel}${schedule.timeLabel.takeIf(String::isNotBlank)?.let { " · $it" }.orEmpty()} · ${schedule.countdown}", color = Muted, fontSize = 13.sp)
                            FocusAction("ABRIR DETALHES / CARD", onClick = { onOpenProduct(product) })
                        }
                    }
                }
            }
        }
    }
}


@Composable
private fun TestPlayersScreen(
    statuses: Map<String, String>,
    onBack: () -> Unit,
    onTest: (PlayerTestCase) -> Unit,
    onMark: (String, String) -> Unit,
    onTestCustom: (String) -> Boolean,
) {
    var customUrl by remember { mutableStateOf("") }
    var customMessage by remember { mutableStateOf("") }
    var lastCustomTestId by remember { mutableStateOf<String?>(null) }

    fun statusLabel(raw: String?): String = when {
        raw.isNullOrBlank() -> "AINDA NÃO TESTADO"
        raw == "LOADING" -> "ABRINDO PLAYER…"
        raw == "BUFFERING" -> "CARREGANDO VÍDEO…"
        raw == "PAGE_LOADED" -> "PÁGINA ABERTA · CONFIRA IMAGEM E ÁUDIO"
        raw == "PLAYER_READY" -> "PLAYER PRONTO"
        raw == "PLAYING" -> "REPRODUZINDO"
        raw == "OK MANUAL" -> "FUNCIONOU · CONFIRMADO POR VOCÊ"
        raw == "FALHA MANUAL" -> "NÃO FUNCIONOU · CONFIRMADO POR VOCÊ"
        raw.startsWith("ERROR:") -> raw
        else -> raw
    }

    fun statusColor(raw: String?): Color = when {
        raw == "PLAYING" || raw == "PLAYER_READY" || raw == "OK MANUAL" -> Color(0xFF39D98A)
        raw == "FALHA MANUAL" || raw?.startsWith("ERROR:") == true || raw?.startsWith("HTTP ") == true -> Color(0xFFFF7777)
        else -> Muted
    }

    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 42.dp, vertical = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    androidx.tv.material3.Text("TESTAR PLAYERS", color = Gold, fontSize = 30.sp, fontWeight = FontWeight.Black)
                    androidx.tv.material3.Text(
                        "Abra um vídeo de referência em cada mecanismo e confira se aparece imagem e áudio nesta TV.",
                        color = Muted,
                        fontSize = 14.sp,
                    )
                }
                FocusAction("VOLTAR À CONTA", compact = true, onClick = onBack)
            }
        }
        item {
            androidx.tv.material3.Text(
                "MOTORES NATIVOS · MP4 / HLS / DASH",
                color = Cyan, fontSize = 13.sp, fontWeight = FontWeight.Bold,
            )
            androidx.tv.material3.Text(
                "Usam o Media3 do Android TV. Se estes três falharem, o problema pode ser do formato, da conexão ou do decoder do aparelho.",
                color = Muted, fontSize = 12.sp,
            )
        }
        items(PlayerTestCases, key = { it.id }) { test ->
            val rawStatus = statuses[test.id]
            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Panel).padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        androidx.tv.material3.Text(test.provider, color = Cyan, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                        androidx.tv.material3.Text(test.title, color = White, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                        androidx.tv.material3.Text(test.detail, color = Muted, fontSize = 12.sp)
                        androidx.tv.material3.Text(statusLabel(rawStatus), color = statusColor(rawStatus), fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    }
                    Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(7.dp)) {
                        FocusAction("TESTAR", primary = true, compact = true, onClick = { onTest(test) })
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            FocusAction("FUNCIONOU", compact = true, onClick = { onMark(test.id, "OK MANUAL") })
                            FocusAction("FALHOU", compact = true, accent = true, onClick = { onMark(test.id, "FALHA MANUAL") })
                        }
                    }
                }
            }
        }
        item {
            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Panel2).padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                androidx.tv.material3.Text("TESTAR UM LINK DO SEU ACERVO", color = Gold, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                androidx.tv.material3.Text(
                    "Cole aqui a URL que não está aparecendo. O teste abre a fonte nesta TV sem gravá-la no Acervo.",
                    color = Muted, fontSize = 12.sp,
                )
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    SearchField(
                        value = customUrl,
                        onValueChange = { customUrl = it; customMessage = "" },
                        placeholder = "https://…",
                        modifier = Modifier.weight(1f),
                    )
                    FocusAction("TESTAR LINK", primary = true, onClick = {
                        customMessage = if (customUrl.isBlank()) {
                            "Cole uma URL HTTPS primeiro."
                        } else if (onTestCustom(customUrl)) {
                            lastCustomTestId = "custom-" + customUrl.trim().hashCode()
                            customUrl = ""
                            "Player aberto. Confira a imagem e o áudio; ao voltar, marque o resultado."
                        } else {
                            "Link não reconhecido. Use HTTPS de um provedor listado ou um arquivo MP4, M3U8 ou MPD."
                        }
                    })
                }
                if (customMessage.isNotBlank()) androidx.tv.material3.Text(customMessage, color = Muted, fontSize = 12.sp)
                lastCustomTestId?.let { id ->
                    val rawStatus = statuses[id]
                    androidx.tv.material3.Text(
                        "ÚLTIMO LINK · ${statusLabel(rawStatus)}",
                        color = statusColor(rawStatus),
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FocusAction("FUNCIONOU", compact = true, onClick = { onMark(id, "OK MANUAL") })
                        FocusAction("FALHOU", compact = true, accent = true, onClick = { onMark(id, "FALHA MANUAL") })
                    }
                }
            }
        }
        item {
            androidx.tv.material3.Text(
                "IMPORTANTE: uma amostra pode estar bloqueada por região, removida, privada ou exigir login. Isso não prova sozinha que o provedor inteiro falha. 'PÁGINA ABERTA' significa que o site abriu; confirme visualmente se o vídeo realmente toca e marque FUNCIONOU ou FALHOU.",
                color = Muted, fontSize = 11.sp,
            )
        }
    }
}

@Composable
private fun AccountInfoTile(label: String, value: String) {
    Column(
        Modifier.width(190.dp).clip(RoundedCornerShape(12.dp)).background(Panel).padding(15.dp),
        verticalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        androidx.tv.material3.Text(label, color = Muted, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
        androidx.tv.material3.Text(value, color = White, fontSize = 16.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun UpdateDialog(
    update: AppUpdate,
    phase: UpdatePhase,
    progress: Float,
    bytesLabel: String,
    error: String,
    onStart: () -> Unit,
    onOpenSettings: () -> Unit,
    onDismiss: () -> Unit,
) {
    // Relógio da animação (sem depender de bibliotecas de animação).
    var tick by remember { mutableStateOf(0f) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(40)
            tick = (tick + 0.025f) % 1f
        }
    }
    val dots = ".".repeat(1 + (tick * 3).toInt())
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Column(
            Modifier.fillMaxWidth(0.72f).clip(RoundedCornerShape(20.dp)).background(Panel).padding(28.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            androidx.tv.material3.Text("Atualização do JOJO TV", color = White, fontSize = 25.sp, fontWeight = FontWeight.Bold)
            androidx.tv.material3.Text("Versão ${update.versionName} disponível", color = Cyan, fontSize = 18.sp)
            when (phase) {
                UpdatePhase.IDLE -> {
                    androidx.tv.material3.Text(update.notes, color = Muted, fontSize = 15.sp)
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        FocusAction("AGORA NÃO", onClick = onDismiss)
                        FocusAction("ATUALIZAR AGORA", primary = true, initialFocus = true, onClick = onStart)
                    }
                }
                UpdatePhase.DOWNLOADING -> {
                    androidx.tv.material3.Text("Baixando a nova versão$dots", color = White, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                    UpdateBar(progress, tick)
                    androidx.tv.material3.Text(bytesLabel, color = Muted, fontSize = 14.sp)
                    androidx.tv.material3.Text("Não desligue a TV. Quando terminar, o Android pedirá para você confirmar a instalação.", color = Muted, fontSize = 13.sp)
                }
                UpdatePhase.NEEDS_PERMISSION -> {
                    androidx.tv.material3.Text("Download concluído e verificado ✔", color = Color(0xFF39D98A), fontSize = 16.sp, fontWeight = FontWeight.Bold)
                    androidx.tv.material3.Text(
                        "Falta um passo: libere \"Instalar apps desconhecidos\" para o JOJO TV nos ajustes que acabaram de abrir. Ao voltar, a instalação continua sozinha.",
                        color = White, fontSize = 15.sp,
                    )
                    UpdateBar(-1f, tick)
                    androidx.tv.material3.Text("Se os ajustes não abriram: Configurações > Apps > Segurança e restrições > Fontes desconhecidas.", color = Muted, fontSize = 13.sp)
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        FocusAction("ABRIR AJUSTES", primary = true, initialFocus = true, onClick = onOpenSettings)
                        FocusAction("CANCELAR", onClick = onDismiss)
                    }
                }
                UpdatePhase.INSTALLING -> {
                    androidx.tv.material3.Text("Quase lá$dots", color = White, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                    androidx.tv.material3.Text("O Android abriu a tela de instalação. Escolha INSTALAR; o JOJO TV reinicia sozinho na versão nova.", color = Muted, fontSize = 15.sp)
                    UpdateBar(-1f, tick)
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        FocusAction("ABRIR INSTALADOR DE NOVO", primary = true, initialFocus = true, onClick = onStart)
                        FocusAction("FECHAR", onClick = onDismiss)
                    }
                }
                UpdatePhase.ERROR -> {
                    androidx.tv.material3.Text(error, color = Color(0xFFFF7777), fontSize = 15.sp)
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        FocusAction("TENTAR NOVAMENTE", primary = true, initialFocus = true, onClick = onStart)
                        FocusAction("FECHAR", onClick = onDismiss)
                    }
                }
            }
        }
    }
}

/** Barra de progresso com brilho em movimento. progress < 0 = tamanho desconhecido (só o brilho). */
@Composable
private fun UpdateBar(progress: Float, tick: Float) {
    Box(Modifier.fillMaxWidth().height(14.dp).clip(RoundedCornerShape(7.dp)).background(Panel2)) {
        if (progress >= 0f) {
            Box(
                Modifier.fillMaxWidth(progress.coerceIn(0.03f, 1f)).fillMaxHeight()
                    .background(Brush.horizontalGradient(listOf(Magenta, Cyan)))
            )
        } else {
            Box(Modifier.fillMaxSize().background(Color(0x66E72ABF)))
        }
        Row(Modifier.fillMaxSize()) {
            Spacer(Modifier.weight(0.001f + tick * 0.78f))
            Box(Modifier.weight(0.22f).fillMaxHeight().background(Color(0x66FFFFFF)))
            Spacer(Modifier.weight(0.001f + (1f - tick) * 0.78f))
        }
    }
}

private fun formatDownloadSize(read: Long, total: Long): String {
    fun mb(value: Long) = String.format(Locale("pt", "BR"), "%.1f", value / 1_048_576.0)
    return if (total > 0) "${mb(read)} de ${mb(total)} MB · ${read * 100 / total}%" else "${mb(read)} MB baixados"
}

@Composable
private fun PostPlaybackScreen(
    event: LibraryEvent?,
    completedTitle: String,
    matches: List<FightCardMatch>,
    ratings: Map<String, Int>,
    message: String,
    watched: Boolean,
    onMarkSeen: (LibraryEvent) -> Unit,
    onRate: (String, Int) -> Unit,
    onNextChronological: () -> Unit,
    onRandomShow: () -> Unit,
    onRecommendedFight: () -> Unit,
    onReplay: () -> Unit,
    onBack: () -> Unit,
) {
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 42.dp, vertical = 26.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                androidx.tv.material3.Text("FIM DA REPRODUÇÃO", color = Gold, fontSize = 30.sp, fontWeight = FontWeight.Black)
                androidx.tv.material3.Text(
                    completedTitle.ifBlank { event?.title.orEmpty() }.ifBlank { "Vídeo concluído" },
                    color = White, fontSize = 22.sp, fontWeight = FontWeight.Bold,
                )
                androidx.tv.material3.Text(
                    "Escolha o próximo conteúdo. Nada começa automaticamente.",
                    color = Muted, fontSize = 14.sp,
                )
            }
        }
        if (event != null) {
            item {
                Column(
                    Modifier.fillMaxWidth().background(Panel, RoundedCornerShape(16.dp)).padding(18.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    androidx.tv.material3.Text("AVALIAR O SHOW", color = Cyan, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                    androidx.tv.material3.Text(
                        event.company.uppercase(Locale.ROOT) + " · " + event.date.take(10) + " · " + event.title,
                        color = White, fontSize = 17.sp, fontWeight = FontWeight.SemiBold,
                    )
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        (1..5).forEach { score ->
                            FocusAction(
                                score.toString() + " ★",
                                selected = ratings["show:" + event.id] == score,
                                compact = true,
                                onClick = { onRate("show:" + event.id, score) },
                            )
                        }
                    }
                    FocusAction(if (watched) "JÁ VI ✓" else "MARCAR COMO JÁ VI", selected = watched, compact = true, onClick = { onMarkSeen(event) })
                    androidx.tv.material3.Text(
                        "Suas avaliações pessoais são vinculadas à sua conta JOJO Library e sincronizadas entre dispositivos.",
                        color = Muted, fontSize = 12.sp,
                    )
                }
            }
        } else {
            item { EmptyRail("Não consegui vincular este vídeo a um show do acervo; a avaliação do show não está disponível para este item.") }
        }
        item {
            androidx.tv.material3.Text("AVALIAR LUTAS DESTE SHOW", color = Cyan, fontSize = 14.sp, fontWeight = FontWeight.Bold)
        }
        if (matches.isEmpty()) {
            item { EmptyRail("Este show ainda não tem lutas vinculadas no card da JOJO Library. A nota do show continua disponível.") }
        } else {
            items(matches, key = { "post-playback-match-" + it.id.ifBlank { normalizeArtworkTitle(it.title) } }) { match ->
                val key = "match:" + match.id.ifBlank { normalizeArtworkTitle(match.title) }
                Row(
                    Modifier.fillMaxWidth().background(Panel, RoundedCornerShape(12.dp)).padding(14.dp),
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        androidx.tv.material3.Text(match.title, color = White, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                        if (match.participants.isNotBlank() && match.participants != match.title) {
                            androidx.tv.material3.Text(match.participants, color = Muted, fontSize = 12.sp)
                        }
                        val external = listOfNotNull(
                            match.stars?.let { "WON " + formatLegendaryScore(it) + "★" },
                            match.cage?.let { "CAGEMATCH " + formatLegendaryScore(it) + "/10" },
                        ).joinToString(" · ")
                        if (external.isNotBlank()) androidx.tv.material3.Text(external, color = Gold, fontSize = 11.sp)
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                        (1..5).forEach { score ->
                            FocusAction(
                                score.toString() + "★",
                                selected = ratings[key] == score,
                                compact = true,
                                onClick = { onRate(key, score) },
                            )
                        }
                    }
                }
            }
        }
        if (message.isNotBlank()) item { StatusLine(message) }
        item {
            Column(
                Modifier.fillMaxWidth().background(Panel2, RoundedCornerShape(16.dp)).padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                androidx.tv.material3.Text("CONTINUAR ASSISTINDO", color = Gold, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    FocusAction("PRÓXIMO SHOW · CRONOLOGIA", primary = true, onClick = onNextChronological)
                    FocusAction("SHOW ALEATÓRIO", onClick = onRandomShow)
                }
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    FocusAction("UMA LUTA BOA", onClick = onRecommendedFight)
                    if (event != null && event.availableVideoSources().isNotEmpty()) {
                        FocusAction("REPETIR SHOW", onClick = onReplay)
                    }
                    FocusAction("VOLTAR À BIBLIOTECA", accent = true, onClick = onBack)
                }
            }
        }
    }
}

@Composable
private fun TvPreferencesScreen(
    favoriteCompanies: Set<String>,
    onToggleFavorite: (String) -> Unit,
    onClearCache: () -> String,
    onBack: () -> Unit,
) {
    var cacheStatus by remember { mutableStateOf("") }
    val companies = listOf("WWE", "WCW", "ECW", "TNA", "ROH", "NJPW", "NXT", "AEW", "LUCHA", "STARDOM")
    Column(
        Modifier.fillMaxSize().padding(horizontal = 42.dp, vertical = 26.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                androidx.tv.material3.Text("PREFERÊNCIAS DA TV", color = White, fontSize = 30.sp, fontWeight = FontWeight.Bold)
                androidx.tv.material3.Text("Estas escolhas são sincronizadas com sua conta JOJO e usadas para personalizar a experiência no site e na TV.", color = Muted, fontSize = 14.sp)
            }
            FocusAction("VOLTAR À CONTA", compact = true, onClick = onBack)
        }
        androidx.tv.material3.Text("COMPANHIAS FAVORITAS", color = Cyan, fontSize = 13.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
        androidx.tv.material3.Text("As favoritas aparecem primeiro na faixa de companhias da tela inicial.", color = Muted, fontSize = 13.sp)
        LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(10.dp), contentPadding = PaddingValues(bottom = 24.dp)) {
            items(companies.chunked(5)) { group ->
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    group.forEach { company ->
                        val selected = company in favoriteCompanies
                        FocusAction(
                            (if (selected) "★  " else "☆  ") + company,
                            selected = selected,
                            onClick = { onToggleFavorite(company) },
                        )
                    }
                    repeat(5 - group.size) { Spacer(Modifier.width(8.dp)) }
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            FocusAction("LIMPAR CACHE DO APP", accent = true, onClick = { cacheStatus = onClearCache() })
            androidx.tv.material3.Text("Apaga apenas arquivos temporários e imagens em cache. Não remove login, pareamento ou progresso.", color = Muted, fontSize = 12.sp)
        }
        if (cacheStatus.isNotBlank()) StatusLine(cacheStatus)
        StatusLine("Configuração local: ${favoriteCompanies.size} companhia(s) favorita(s) nesta TV.")
    }
}

@Composable
private fun FightCardDialog(
    title: String,
    subtitle: String,
    fightCard: List<FightCardMatch>,
    emptyMessage: String,
    showSourcesAvailable: Boolean = false,
    onChooseSources: (FightCardMatch) -> Unit = {},
    onDismiss: () -> Unit,
) {
    ModalScrim(onDismiss) {
        Column(
            Modifier.fillMaxWidth(0.72f).heightIn(min = 260.dp, max = 560.dp).clip(RoundedCornerShape(22.dp)).background(Panel).padding(26.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    androidx.tv.material3.Text(
                        "LUTAS INDIVIDUAIS VINCULADAS",
                        color = Cyan, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp,
                    )
                    androidx.tv.material3.Text(title, color = White, fontSize = 25.sp, fontWeight = FontWeight.Bold, maxLines = 2)
                    if (subtitle.isNotBlank()) androidx.tv.material3.Text(subtitle, color = Muted, fontSize = 13.sp)
                }
                FocusAction("FECHAR", compact = true, initialFocus = true, onClick = onDismiss)
            }
            if (fightCard.isEmpty()) {
                StatusLine(emptyMessage)
            } else {
                // Cada luta recebe foco para o D-pad conseguir rolar cards longos.
                LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), contentPadding = PaddingValues(bottom = 14.dp)) {
                    items(fightCard) { match ->
                        Column(
                            Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Panel2).clickFocus { }.padding(13.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            androidx.tv.material3.Text(match.title, color = White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                            if (match.participants.isNotBlank() && match.participants != match.title) androidx.tv.material3.Text(match.participants, color = Muted, fontSize = 13.sp)
                            if (match.stipulation.isNotBlank()) androidx.tv.material3.Text(match.stipulation, color = Gold, fontSize = 12.sp)
                            val ratingLine = listOfNotNull(
                                match.stars?.let { "WON ${formatLegendaryScore(it)}★" },
                                match.cage?.let { "CAGEMATCH ${formatLegendaryScore(it)}/10" },
                            ).joinToString(" · ")
                            if (ratingLine.isNotBlank()) {
                                androidx.tv.material3.Text(ratingLine, color = Gold, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            }
                            if (match.sources.isNotEmpty() || showSourcesAvailable) {
                                FocusAction(
                                    when {
                                        match.sources.isNotEmpty() -> "ASSISTIR LUTA · ESCOLHER FONTE"
                                        match.startSec > 0 -> "ASSISTIR TRECHO DA LUTA"
                                        else -> "VER NO SHOW COMPLETO"
                                    },
                                    compact = true,
                                    primary = match.sources.isNotEmpty(),
                                    onClick = { onChooseSources(match) },
                                )
                            } else {
                                androidx.tv.material3.Text("Sem vídeo individual nem vídeo do show vinculado.", color = Muted, fontSize = 11.sp)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PairingScreen(
    pairing: PairingStart?,
    message: String,
    loading: Boolean,
    connected: Boolean,
    onRetry: () -> Unit,
    onBrowse: () -> Unit,
    onContinue: () -> Unit,
) {
    Row(Modifier.fillMaxSize().padding(horizontal = 70.dp, vertical = 38.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(60.dp)) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(18.dp)) {
            androidx.tv.material3.Text("BEM-VINDO À JOJO TV", color = Cyan, fontSize = 15.sp, fontWeight = FontWeight.Bold, letterSpacing = 2.sp)
            androidx.tv.material3.Text(if (connected) "Sua TV está conectada." else "Conecte sua conta pelo celular.", color = White, fontSize = 34.sp, fontWeight = FontWeight.Bold)
            androidx.tv.material3.Text("Abra a câmera do celular, leia o QR Code e confirme a conexão com sua conta JOJO Library. Você não precisa digitar sua senha usando o controle remoto.", color = Muted, fontSize = 18.sp)
            if (pairing != null) {
                androidx.tv.material3.Text("CÓDIGO DE CONEXÃO", color = Muted, fontSize = 13.sp, fontWeight = FontWeight.Bold, letterSpacing = 2.sp)
                androidx.tv.material3.Text(pairing.userCode, color = Magenta, fontSize = 31.sp, fontWeight = FontWeight.Black, letterSpacing = 5.sp)
                androidx.tv.material3.Text("Expira em aproximadamente ${pairing.expiresInSeconds / 60} min.", color = Muted, fontSize = 14.sp)
            }
            if (message.isNotBlank()) StatusLine(message)
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                if (connected) FocusAction("CONTINUAR", accent = true, onClick = onContinue)
                else FocusAction(if (loading) "CONECTANDO…" else "TENTAR NOVAMENTE", accent = true, onClick = onRetry)
                FocusAction("EXPLORAR SEM CONECTAR", onClick = onBrowse)
            }
        }
        Box(Modifier.width(300.dp).height(300.dp).clip(RoundedCornerShape(26.dp)).background(Color.White).padding(18.dp), contentAlignment = Alignment.Center) {
            if (pairing != null) {
                val qr = remember(pairing.connectUrl) { createQr(pairing.connectUrl) }
                if (qr != null) Image(qr.asImageBitmap(), contentDescription = "QR Code para conectar a JOJO TV", modifier = Modifier.fillMaxSize())
                else androidx.tv.material3.Text("QR indisponível", color = Ink)
            } else {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    androidx.tv.material3.Text("QR", color = Magenta, fontSize = 65.sp, fontWeight = FontWeight.Black)
                    androidx.tv.material3.Text("JOJO TV", color = Ink, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                    androidx.tv.material3.Text("Aguardando ativação do pareamento seguro", color = Color(0xFF555066), fontSize = 13.sp)
                }
            }
        }
    }
}

@Composable
private fun EventDetail(
    event: LibraryEvent,
    hasPpvOffer: Boolean,
    busyMessage: String,
    onDismiss: () -> Unit,
    onViewCard: () -> Unit,
    onOpenPpv: () -> Unit,
    onChooseSource: () -> Unit,
) {
    val sources = event.availableVideoSources()
    ModalScrim(onDismiss) {
        Row(
            Modifier.fillMaxWidth(0.84f).height(460.dp).clip(RoundedCornerShape(24.dp)).background(Panel).padding(28.dp),
            horizontalArrangement = Arrangement.spacedBy(24.dp),
        ) {
            RemoteCover(event.thumbnail, "Capa de ${event.title}", Modifier.width(220.dp).fillMaxHeight(), event.company)
            Column(Modifier.weight(1f).fillMaxHeight(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                androidx.tv.material3.Text(event.company, color = Cyan, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                androidx.tv.material3.Text(event.title, color = White, fontSize = 29.sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                androidx.tv.material3.Text(listOf(event.date, event.year.takeIf { it > 0 }?.toString().orEmpty()).filter(String::isNotBlank).joinToString(" · "), color = Muted, fontSize = 15.sp)
                if (event.venue.isNotBlank()) androidx.tv.material3.Text(event.venue, color = White, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                if (event.location.isNotBlank()) androidx.tv.material3.Text(event.location, color = Muted, fontSize = 12.sp)
                androidx.tv.material3.Text(
                    event.description.ifBlank { libraryEventBlurb(event) },
                    color = Muted, fontSize = 14.sp, maxLines = 5, overflow = TextOverflow.Ellipsis,
                )
                androidx.tv.material3.Text(
                    if (sources.isNotEmpty()) "${sources.size} fonte(s) cadastrada(s) para este show"
                    else "O show está no catálogo, mas ainda não há fonte de vídeo vinculada.",
                    color = if (sources.isNotEmpty()) Cyan else Muted, fontSize = 12.sp,
                )
                val linkedFights = event.fightCard.count {
                    it.sources.isNotEmpty() || (it.startSec > 0 && sources.isNotEmpty())
                }
                if (linkedFights > 0) {
                    androidx.tv.material3.Text(
                        "● $linkedFights luta(s) individual(is) disponível(is) neste show · clique em VER LUTAS para escolher",
                        color = Gold, fontSize = 13.sp, fontWeight = FontWeight.Bold,
                    )
                }
                Spacer(Modifier.weight(1f))
                if (busyMessage.isNotBlank()) StatusLine(busyMessage)
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (event.fightCard.isNotEmpty()) {
                        FocusAction(
                            if (linkedFights > 0) "VER LUTAS INDIVIDUAIS ($linkedFights)" else "VER CARD",
                            compact = true,
                            primary = linkedFights > 0,
                            onClick = onViewCard,
                        )
                    }
                    if (hasPpvOffer) FocusAction("PPV / OFERTA", compact = true, accent = true, onClick = onOpenPpv)
                    if (sources.isNotEmpty()) FocusAction("ESCOLHER FONTE (${sources.size})", compact = true, accent = true, onClick = onChooseSource)
                    FocusAction("FECHAR", compact = true, onClick = onDismiss)
                }
            }
        }
    }
}

@Composable
private fun ProductDetail(
    product: PpvProduct,
    connected: Boolean,
    checkoutUrl: String,
    busyMessage: String,
    owned: Boolean,
    onViewCard: () -> Unit,
    onRefreshAccess: () -> Unit,
    onPlayOwned: () -> Unit,
    onRescueFree: () -> Unit,
    onDismiss: () -> Unit,
    onBuy: () -> Unit,
) {
    var nowMillis by remember { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(product.id) {
        while (true) { delay(60_000); nowMillis = System.currentTimeMillis() }
    }
    val schedule = remember(product.eventDate, product.eventTime, nowMillis) {
        formatEventSchedule(product.eventDate, product.eventTime, nowMillis)
    }
    val freeOffer = product.priceCents <= 0L
    val canWatchNow = owned && product.watchEnabled && ppvCanWatchNow(product, nowMillis)
    ModalScrim(onDismiss) {
        Row(Modifier.fillMaxWidth(0.86f).height(440.dp).clip(RoundedCornerShape(24.dp))
            .background(Brush.horizontalGradient(listOf(Color(0xFF20152D), Panel, Color(0xFF151426))))
            .border(1.5.dp, if (freeOffer && !owned) Color(0xFF48D99A) else Color(0xFF55466A), RoundedCornerShape(24.dp))
            .padding(26.dp), horizontalArrangement = Arrangement.spacedBy(22.dp)) {
            RemoteCover(product.posterUrl, "Pôster de ${product.title}", Modifier.width(245.dp).fillMaxHeight(), product.company)
            Column(Modifier.weight(1f).fillMaxHeight(), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    androidx.tv.material3.Text("JOJO PPV · ${product.company}", color = Cyan, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                    if (owned) Tag("✓ ACESSO RESGATADO", Color(0xFF39D98A))
                    else if (freeOffer) Tag("✦ GRÁTIS PARA MEMBROS", Color(0xFF35D399))
                }
                androidx.tv.material3.Text(product.title, color = White, fontSize = 28.sp, fontWeight = FontWeight.Black, maxLines = 2, overflow = TextOverflow.Ellipsis)
                androidx.tv.material3.Text("Data do show: ${schedule.dateLabel}" + schedule.timeLabel.takeIf(String::isNotBlank)?.let { " · $it" }.orEmpty(), color = Muted, fontSize = 15.sp)
                androidx.tv.material3.Text(schedule.countdown, color = if (owned) Color(0xFF39D98A) else Gold, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                androidx.tv.material3.Text(
                    product.description.ifBlank { "Evento especial disponível na Loja JOJO." },
                    color = Muted, fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis,
                )
                androidx.tv.material3.Text(
                    if (freeOffer) "GRÁTIS · SEM PIX OU COBRANÇA" else formatMoney(product.priceCents),
                    color = if (freeOffer) Color(0xFF62E6A8) else Magenta,
                    fontSize = 23.sp,
                    fontWeight = FontWeight.Black,
                )
                if (checkoutUrl.isNotBlank()) {
                    val qr = remember(checkoutUrl) { createQr(checkoutUrl) }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        if (qr != null) Image(qr.asImageBitmap(), null, Modifier.size(108.dp))
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            androidx.tv.material3.Text(
                                "PAGAMENTO PELO CELULAR",
                                color = Gold,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                            )
                            androidx.tv.material3.Text(
                                "Escaneie para pagar com segurança no celular. O acesso aparece após a confirmação do pagamento.",
                                color = White,
                                fontSize = 12.sp,
                                maxLines = 4,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
                if (busyMessage.isNotBlank()) StatusLine(busyMessage)
                Spacer(Modifier.weight(1f))
                Row(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                    FocusAction("VER LUTAS VINCULADAS", accent = true, onClick = onViewCard)
                    when {
                        canWatchNow -> FocusAction("ASSISTA AQUI", primary = true, live = true, onClick = onPlayOwned)
                        owned -> androidx.tv.material3.Text("Acesso liberado. A transmissão ainda não começou. ${schedule.countdown}", color = Gold, fontSize = 13.sp)
                        freeOffer && connected ->
                            FocusAction("RESGATAR GRÁTIS", primary = true, onClick = onRescueFree)
                        !freeOffer ->
                            FocusAction(if (connected) "COMPRAR PELO CELULAR" else "CONECTAR TV PARA COMPRAR", primary = true, onClick = onBuy)
                        else ->
                            FocusAction("CONECTAR TV PARA RESGATAR", primary = true, onClick = onBuy)
                    }
                    FocusAction("FECHAR", onClick = onDismiss)
                }
                if (!owned && connected && checkoutUrl.isNotBlank() && !freeOffer) {
                    FocusAction(
                        "JÁ PAGUEI · VERIFICAR COMPRA",
                        accent = true,
                        onClick = onRefreshAccess,
                    )
                }
            }
        }
    }
}
@Composable
private fun LoadingRail(label: String, loading: Boolean) {
    if (loading) {
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Panel).padding(18.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            androidx.compose.material3.CircularProgressIndicator(modifier = Modifier.size(22.dp), color = Cyan, strokeWidth = 2.5.dp)
            androidx.tv.material3.Text("Buscando $label…", color = Muted, fontSize = 14.sp)
        }
    } else EmptyRail("Nenhum item disponível agora.")
}

@Composable
private fun EventRail(events: List<LibraryEvent>, onOpen: (LibraryEvent) -> Unit) {
    if (events.isEmpty()) EmptyRail("Carregando o acervo…") else LazyRow(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        items(events, key = { "${it.company.lowercase(Locale.ROOT)}:${it.id}" }) { EventCard(it, Modifier.width(250.dp), onOpen) }
    }
}

@Composable
private fun PpvRail(products: List<PpvProduct>, ownedProducts: List<PpvProduct>, onOpen: (PpvProduct) -> Unit) {
    LazyRow(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        items(products, key = { it.id }) { product ->
            val owned = ownedProducts.any { it.id == product.id || (product.eventId.isNotBlank() && it.eventId == product.eventId) }
            ProductCard(product, Modifier.width(250.dp), owned = owned, onClick = onOpen)
        }
    }
}

@Composable
private fun RemoteCover(url: String, contentDescription: String, modifier: Modifier = Modifier, fallback: String = "JOJO PPV") {
    val candidates = remember(url, fallback) { artworkCandidates(url, fallback) }
    var candidateIndex by remember(candidates) { mutableStateOf(0) }
    Box(modifier.clip(RoundedCornerShape(12.dp)).background(Brush.linearGradient(listOf(Panel2, Color(0xFF401447)))), contentAlignment = Alignment.Center) {
        androidx.tv.material3.Text(fallback, color = White, fontSize = 22.sp, fontWeight = FontWeight.Black, maxLines = 1)
        if (candidateIndex < candidates.size) {
            AsyncImage(
                model = candidates[candidateIndex],
                contentDescription = contentDescription,
                modifier = Modifier.fillMaxSize(),
                contentScale = ContentScale.Crop,
                onError = {
                    if (candidateIndex < candidates.lastIndex) candidateIndex += 1
                },
            )
        }
    }
}

@Composable
private fun CompanyImageCard(
    company: String,
    coverUrl: String,
    favorite: Boolean,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    Box(modifier.height(112.dp).clip(RoundedCornerShape(14.dp)).background(Panel).clickFocus(onClick)) {
        RemoteCover(coverUrl, "Imagem de $company", Modifier.fillMaxSize(), company)
        Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xEE080812)))))
        Column(Modifier.align(Alignment.BottomStart).padding(12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            androidx.tv.material3.Text(company, color = White, fontSize = 21.sp, fontWeight = FontWeight.Black)
            if (favorite) androidx.tv.material3.Text("★ FAVORITA", color = Gold, fontSize = 10.sp, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
private fun BrandImageCard(brand: String, coverUrl: String, selected: Boolean, onClick: () -> Unit) {
    Box(
        Modifier.width(178.dp).height(88.dp).clip(RoundedCornerShape(12.dp)).background(Panel)
            .clickFocus(onClick)
            .border(if (selected) 3.dp else 1.dp, if (selected) Magenta else Color(0xFF393149), RoundedCornerShape(12.dp)),
    ) {
        RemoteCover(coverUrl, "Imagem de $brand", Modifier.fillMaxSize(), brand)
        Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xEE080812)))))
        androidx.tv.material3.Text(
            brand.uppercase(Locale("pt", "BR")), color = White, fontSize = 16.sp, fontWeight = FontWeight.Black,
            modifier = Modifier.align(Alignment.BottomStart).padding(10.dp), maxLines = 1, overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun EventCard(event: LibraryEvent, modifier: Modifier = Modifier, onClick: (LibraryEvent) -> Unit) {
    Column(modifier.clip(RoundedCornerShape(13.dp)).background(Panel).clickFocus { onClick(event) }) {
        RemoteCover(event.thumbnail, "Capa de ${event.title}", Modifier.fillMaxWidth().aspectRatio(16f / 9f), event.company)
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            androidx.tv.material3.Text(event.title, color = White, fontSize = 16.sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
            androidx.tv.material3.Text("${event.company} · ${event.date}", color = Muted, fontSize = 12.sp, maxLines = 1)
            if (event.brand.isNotBlank()) androidx.tv.material3.Text(event.brand, color = Cyan, fontSize = 11.sp, maxLines = 1)
        }
    }
}

@Composable
private fun ProductCard(product: PpvProduct, modifier: Modifier = Modifier, owned: Boolean = false, live: Boolean = false, onClick: (PpvProduct) -> Unit) {
    val freeOffer = product.priceCents <= 0L && !owned
    Column(
        modifier.clip(RoundedCornerShape(13.dp))
            .background(Panel)
            .border(if (freeOffer) 1.5.dp else 1.dp, if (freeOffer) Color(0xFF358E70) else Color(0xFF393149), RoundedCornerShape(13.dp))
            .clickFocus { onClick(product) },
    ) {
        Box {
            RemoteCover(product.posterUrl, "Pôster de ${product.title}", Modifier.fillMaxWidth().aspectRatio(16f / 9f), product.company)
            Column(Modifier.align(Alignment.TopStart).padding(8.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                if (owned) Tag("✓ ACESSO LIBERADO", Color(0xFF39D98A))
                else if (freeOffer) Tag("✦ RESGATAR GRÁTIS", Color(0xFF35D399))
                if (live) Tag("● AO VIVO", Color(0xFFFF365D))
            }
        }
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            androidx.tv.material3.Text(product.title, color = White, fontSize = 16.sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
            androidx.tv.material3.Text(
                when {
                    owned -> "${product.company} · ACESSO LIBERADO"
                    freeOffer -> "${product.company} · GRÁTIS"
                    else -> "${product.company} · ${formatMoney(product.priceCents)}"
                },
                color = if (owned || freeOffer) Color(0xFF62E6A8) else Magenta,
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
            )
            var nowMillis by remember(product.id) { mutableStateOf(System.currentTimeMillis()) }
            LaunchedEffect(product.id) { while (true) { delay(60_000); nowMillis = System.currentTimeMillis() } }
            val schedule = remember(product.eventDate, product.eventTime, nowMillis) { formatEventSchedule(product.eventDate, product.eventTime, nowMillis) }
            androidx.tv.material3.Text(
                "${schedule.dateLabel}${schedule.timeLabel.takeIf(String::isNotBlank)?.let { " · $it" }.orEmpty()} · ${schedule.countdown}",
                color = if (owned) Color(0xFF39D98A) else Muted, fontSize = 11.sp, maxLines = 1,
            )
        }
    }
}
@Composable
private fun SectionHeader(title: String, subtitle: String, onAction: () -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            androidx.tv.material3.Text(title, color = White, fontSize = 22.sp, fontWeight = FontWeight.Bold)
            androidx.tv.material3.Text(subtitle, color = Muted, fontSize = 13.sp)
        }
        FocusAction("VER TUDO  →", compact = true, onClick = onAction)
    }
}

@Composable
private fun FocusAction(
    label: String,
    selected: Boolean = false,
    compact: Boolean = false,
    accent: Boolean = false,
    primary: Boolean = false,
    live: Boolean = false,
    badgeText: String? = null,
    initialFocus: Boolean = false,
    onClick: () -> Unit,
) {
    var focused by remember { mutableStateOf(false) }
    var blink by remember { mutableStateOf(true) }
    val requester = remember { FocusRequester() }
    LaunchedEffect(live) {
        blink = true
        while (live) { delay(700); blink = !blink }
    }
    LaunchedEffect(initialFocus) {
        if (initialFocus) {
            delay(150)
            runCatching { requester.requestFocus() }
        }
    }
    val bg = when {
        live -> if (focused || selected) Color(0xFFFF365D) else Color(0xFFB3123A)
        primary -> if (focused) Color(0xFFFFE089) else Gold
        focused || selected -> Magenta
        accent -> Color(0xFF6D1A69)
        else -> Panel2
    }
    val borderColor = when {
        focused -> Cyan
        live -> Color(0xFFFF7A93)
        else -> Color(0xFF393149)
    }
    Box(
        Modifier
            .focusRequester(requester)
            .onFocusChanged { focused = it.isFocused }
            .clickable(onClick = onClick)
            .clip(RoundedCornerShape(10.dp))
            .background(bg)
            .border(if (focused || live) 2.dp else 1.dp, borderColor, RoundedCornerShape(10.dp))
            .padding(horizontal = if (compact) 15.dp else 21.dp, vertical = if (compact) 10.dp else 14.dp),
        contentAlignment = Alignment.Center,
    ) {
        if (badgeText.isNullOrBlank()) {
            androidx.tv.material3.Text(label, color = if (primary && !live) Ink else White, fontSize = if (compact) 12.sp else 14.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.4.sp, maxLines = 1)
        } else {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                androidx.tv.material3.Text(if (live) "● $label" else label, color = White, fontSize = if (compact) 12.sp else 14.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.4.sp, maxLines = 1)
                Box(Modifier.clip(RoundedCornerShape(5.dp)).background(if (!live) Gold else if (blink) Color(0xFFE51D48) else Color(0xFFFF8FA3)).padding(horizontal = 7.dp, vertical = 4.dp)) {
                    androidx.tv.material3.Text(badgeText, color = if (live) White else Ink, fontSize = 12.sp, fontWeight = FontWeight.Black, maxLines = 1)
                }
            }
        }
    }
}

@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun SearchField(value: String, onValueChange: (String) -> Unit, placeholder: String, modifier: Modifier = Modifier) {
    val keyboard = LocalSoftwareKeyboardController.current
    val focusManager = LocalFocusManager.current
    var focused by remember { mutableStateOf(false) }
    var keyboardRequested by remember { mutableStateOf(false) }
    Row(
        modifier
            .clip(RoundedCornerShape(12.dp))
            .background(Panel2)
            .border(if (focused) 3.dp else 1.dp, if (focused) Cyan else Color(0xFF393149), RoundedCornerShape(12.dp))
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        androidx.tv.material3.Text("BUSCAR", color = Cyan, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
        Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
            if (value.isEmpty()) androidx.tv.material3.Text(placeholder, color = Muted, fontSize = 16.sp, maxLines = 1)
            BasicTextField(
                value = value,
                onValueChange = onValueChange,
                singleLine = true,
                readOnly = !keyboardRequested,
                textStyle = TextStyle(color = White, fontSize = 18.sp, fontWeight = FontWeight.Medium),
                cursorBrush = SolidColor(Cyan),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = {
                    keyboard?.hide()
                    focusManager.moveFocus(FocusDirection.Down)
                }),
                modifier = Modifier
                    .fillMaxWidth()
                    .onFocusChanged {
                        focused = it.isFocused
                        if (!it.isFocused) { keyboardRequested = false; keyboard?.hide() }
                        else keyboard?.hide()
                    }
                    .onPreviewKeyEvent { event ->
                        when {
                            // No controle remoto, OK abre o teclado na tela.
                            event.type == KeyEventType.KeyDown &&
                                (event.key == Key.DirectionCenter || event.key == Key.Enter || event.key == Key.NumPadEnter) -> {
                                keyboardRequested = true
                                keyboard?.show()
                                true
                            }
                            // Setas laterais saem do campo (senão o foco fica preso no cursor).
                            event.type == KeyEventType.KeyDown && event.key == Key.DirectionRight -> focusManager.moveFocus(FocusDirection.Right)
                            event.type == KeyEventType.KeyDown && event.key == Key.DirectionLeft -> focusManager.moveFocus(FocusDirection.Left)
                            else -> false
                        }
                    },
            )
        }
    }
}

@Composable
private fun Modifier.clickFocus(onClick: () -> Unit): Modifier {
    var focused by remember { mutableStateOf(false) }
    return this
        .onFocusChanged { focused = it.isFocused }
        .clickable(onClick = onClick)
        .border(
            if (focused) 3.dp else 1.dp,
            if (focused) Cyan else Color(0xFF332B45),
            RoundedCornerShape(13.dp),
        )
}

@Composable
private fun StatusLine(text: String) {
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Color(0xFF261A31)).padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
        androidx.tv.material3.Text("!", color = Magenta, fontWeight = FontWeight.Black, fontSize = 18.sp)
        Spacer(Modifier.width(10.dp))
        androidx.tv.material3.Text(text, color = White, fontSize = 13.sp, maxLines = 3, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun EmptyRail(text: String) {
    Box(Modifier.fillMaxWidth().height(90.dp).clip(RoundedCornerShape(12.dp)).background(Panel).padding(18.dp), contentAlignment = Alignment.CenterStart) {
        androidx.tv.material3.Text(text, color = Muted, fontSize = 15.sp)
    }
}

@Composable
private fun ModalScrim(onDismiss: () -> Unit, content: @Composable () -> Unit) {
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Box(Modifier.fillMaxSize().background(Color(0xCC020208)), contentAlignment = Alignment.Center) {
            content()
        }
    }
}

private tailrec fun Context.findActivity(): android.app.Activity? = when (this) {
    is android.app.Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

private fun createQr(value: String): Bitmap? = runCatching {
    val matrix = QRCodeWriter().encode(value, BarcodeFormat.QR_CODE, 420, 420)
    val pixels = IntArray(matrix.width * matrix.height) { index ->
        val x = index % matrix.width
        val y = index / matrix.width
        if (matrix[x, y]) AndroidColor.BLACK else AndroidColor.WHITE
    }
    Bitmap.createBitmap(matrix.width, matrix.height, Bitmap.Config.ARGB_8888).apply {
        setPixels(pixels, 0, matrix.width, 0, 0, matrix.width, matrix.height)
    }
}.getOrNull()

private fun libraryEventBlurb(event: LibraryEvent): String {
    val head = listOf(event.company, event.show).filter { it.isNotBlank() && !it.equals(event.title, true) }.joinToString(" ")
    val place = listOf(event.venue, event.location).filter(String::isNotBlank).joinToString(", ")
    val linked = event.fightCard.count { it.sources.isNotEmpty() }
    return buildString {
        append(event.title)
        if (head.isNotBlank()) append(" · $head")
        append(".")
        if (event.date.isNotBlank()) append(" Realizado em ${event.date.take(10)}")
        if (place.isNotBlank()) append(" · $place")
        if (event.date.isNotBlank() || place.isNotBlank()) append(".")
        if (event.fightCard.isNotEmpty()) append(" Card com ${event.fightCard.size} luta(s)" + if (linked > 0) ", $linked com vídeo individual." else ".")
        val sources = event.availableVideoSources().size
        append(if (sources > 0) " $sources fonte(s) de vídeo cadastrada(s)." else " Ainda sem fonte de vídeo vinculada.")
    }
}

private fun scheduleBlurb(event: ScheduledLiveEvent): String {
    val place = listOf(event.venue, event.location).filter(String::isNotBlank).joinToString(", ")
    val time = event.displayStartTime().takeIf { it.isNotBlank() }
    return buildString {
        append("${event.company} · ${event.title}.")
        append(" Programado para ${event.date.take(10)}")
        if (time != null) append(" às $time (horário local do seu aparelho)")
        if (place.isNotBlank()) append(" · $place")
        append(". A transmissão abre no horário oficial; depois do show, o vídeo entra no acervo quando houver fonte.")
    }
}

private val AccentMarks = Regex("\\p{Mn}+")
private val NonSearchChars = Regex("[^a-z0-9]+")

/** Minúsculas, sem acento e sem pontuação: "Royal Rumble" casa com "royal-rumble 2020". */
private fun normalizeSearch(value: String): String =
    java.text.Normalizer.normalize(value, java.text.Normalizer.Form.NFD)
        .replace(AccentMarks, "")
        .lowercase(Locale.ROOT)
        .replace(NonSearchChars, " ")
        .trim()

private fun searchKey(event: LibraryEvent): String =
    normalizeSearch("${event.title} ${event.show} ${event.brand} ${event.company} ${event.date} ${event.year}")

private fun normalizeArtworkTitle(value: String): String =
    value.lowercase(Locale.ROOT).replace(Regex("[^a-z0-9]"), "")

private fun schedulePosterFallback(event: ScheduledLiveEvent): String = when {
    event.id.contains("finalbattle", true) || (event.title.contains("Final Battle", true) && (event.date.startsWith("2026") || event.id.contains("2026", true))) ->
        "https://www.allelitewrestling.com/imgproxy/kAlrmXe-irlrKI01hLoQ1KR9DNkW2anlOhr42ndfUwM/rs%3Afit%3A3000%3A0%3A0/g%3Ace/q%3A90/aHR0cHM6Ly9zdG9yYWdlLmdvb2dsZWFwaXMuY29tL2FsbGVsaXRld3Jlc3RsaW5nLWNvbS1wcm9kLzIwMjYvMTAvMTkvODFiZGU5ODUtMzRhYi00NTJjLWIxOGMtNGFmNDNkYWJlNWNiLmpwZw.jpg"
    event.id.contains("worlds-end-2026", true) || event.title.contains("Worlds End 2026", true) ->
        AEW_WORLDS_END_ARTWORK
    else -> ""
}

private fun scheduleMatchesEvent(schedule: ScheduledLiveEvent, event: LibraryEvent): Boolean {
    if (!schedule.company.equals(event.company, true)) return false
    if (schedule.date.take(10) != event.date.take(10)) return false
    val showKey = normalizeArtworkTitle(schedule.show)
    val scheduleTitle = normalizeArtworkTitle(schedule.title)
    val eventTitle = normalizeArtworkTitle(event.title)
    return eventTitle == showKey || eventTitle == scheduleTitle ||
        (showKey.isNotBlank() && (scheduleTitle.contains(eventTitle) || eventTitle.contains(showKey)))
}

private fun scheduleMatchesProduct(schedule: ScheduledLiveEvent, product: PpvProduct): Boolean {
    if (!schedule.company.equals(product.company, true)) return false
    if (product.eventId.equals(schedule.id, true)) return true
    val wanted = normalizeArtworkTitle(schedule.title)
    val show = normalizeArtworkTitle(schedule.show)
    val actual = normalizeArtworkTitle(product.title)
    val productDate = product.eventDate.take(10)
    val titleMatches = actual == wanted || actual == show ||
        (actual.length >= 6 && wanted.length >= 6 && (wanted.contains(actual) || actual.contains(wanted))) ||
        (actual.isNotBlank() && show.isNotBlank() && (actual.contains(show) || show.contains(actual)))
    if (!titleMatches) return false
    return productDate.isBlank() || productDate == schedule.date.take(10) ||
        (schedule.startsAt.isNotBlank() && product.eventStartsAt.take(10) == schedule.startsAt.take(10))
}

private fun companyFallbackArtwork(company: String): String = when (company.uppercase(Locale.ROOT)) {
    // These two feeds currently have no thumbnail URLs; use a recognizable series/promotion artwork.
    "LUCHA" -> "https://m.media-amazon.com/images/S/pv-target-images/33ab83563b74fa41efde51c027782444942a618634241cc540cac1722da66801.jpg"
    "STARDOM" -> "https://commons.wikimedia.org/wiki/Special:FilePath/World_Wonder_Ring_Stardom.png"
    else -> ""
}

private fun scheduleCountdown(remainingMillis: Long): String {
    val totalSeconds = (remainingMillis.coerceAtLeast(0L) / 1000L)
    val days = totalSeconds / 86_400L
    val hours = (totalSeconds % 86_400L) / 3_600L
    val minutes = (totalSeconds % 3_600L) / 60L
    val seconds = totalSeconds % 60L
    return when {
        days > 0 -> "Faltam ${days}d ${hours}h ${minutes}min"
        hours > 0 -> "Faltam ${hours}h ${minutes}min"
        else -> "Faltam ${minutes}min ${seconds}s"
    }
}

private fun ppvCanWatchNow(product: PpvProduct, nowMillis: Long): Boolean {
    if (product.liveNow) return true
    val startRaw = product.eventStartsAt.ifBlank {
        val day = product.eventDate.take(10)
        val clock = product.eventTime.trim().take(5)
        if (day.matches(Regex("\\d{4}-\\d{2}-\\d{2}")) && clock.matches(Regex("\\d{2}:\\d{2}"))) {
            day + "T" + clock + ":00"
        } else if (product.eventDate.contains('T')) product.eventDate else ""
    }
    val start = parsePpvTimestamp(startRaw) ?: return false
    val end = parsePpvTimestamp(product.eventEndsAt) ?: (start + 4L * 60L * 60L * 1000L)
    return nowMillis in start..end
}

private fun isDisplayableEventTitle(event: LibraryEvent): Boolean {
    val title = event.title.trim()
    if (title.isBlank()) return false
    val normalized = normalizeArtworkTitle(title)
    return normalized !in setOf("untitled", "sem titulo", "no title", "undefined", "null", "unknown", "evento sem titulo")
}

private fun artworkCandidates(rawUrl: String, fallback: String): List<String> {
    val candidates = linkedSetOf<String>()
    val url = rawUrl.trim()
    if (url.startsWith("https://", ignoreCase = true)) candidates += url
    val archiveIdentifier = runCatching {
        val uri = java.net.URI(url)
        val parts = uri.path.orEmpty().split('/').filter(String::isNotBlank)
        if (uri.host.equals("archive.org", true) && parts.size >= 2 && parts[0] == "download") parts[1] else null
    }.getOrNull()
    if (!archiveIdentifier.isNullOrBlank()) candidates += "https://archive.org/services/img/$archiveIdentifier"
    val companyArt = companyFallbackArtwork(fallback)
    if (companyArt.isNotBlank()) candidates += companyArt
    return candidates.toList()
}

private data class EventScheduleInfo(
    val dateLabel: String,
    val timeLabel: String,
    val countdown: String,
)

private fun formatEventSchedule(rawDate: String, rawTime: String, nowMillis: Long): EventScheduleInfo {
    val source = rawDate.trim()
    val datePart = source.take(10)
    if (!datePart.matches(Regex("\\d{4}-\\d{2}-\\d{2}"))) {
        return EventScheduleInfo(source.ifBlank { "Data não divulgada" }, "", "Data do evento ainda não divulgada")
    }
    val dateParser = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { isLenient = false }
    val date = runCatching { dateParser.parse(datePart) }.getOrNull()
        ?: return EventScheduleInfo(source, "", "Data do evento não reconhecida")
    val dateLabel = SimpleDateFormat("dd/MM/yyyy", Locale("pt", "BR")).format(date)
    val embeddedTime = Regex("T(\\d{2}:\\d{2})(?::\\d{2})?").find(source)?.groupValues?.getOrNull(1).orEmpty()
    val clock = rawTime.trim().takeIf { it.matches(Regex("\\d{2}:\\d{2}(:\\d{2})?")) }
        ?: embeddedTime.takeIf(String::isNotBlank)
    if (clock.isNullOrBlank()) {
        val startDay = Calendar.getInstance().apply { time = date; set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0) }
        val today = Calendar.getInstance().apply { timeInMillis = nowMillis; set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0) }
        val days = ((startDay.timeInMillis - today.timeInMillis) / 86_400_000L).toInt()
        val countdown = when {
            days > 1 -> "Faltam $days dias"
            days == 1 -> "Falta 1 dia"
            days == 0 -> "É hoje"
            else -> "Evento já aconteceu"
        }
        return EventScheduleInfo(dateLabel, "", countdown)
    }
    val normalizedClock = if (clock.length == 5) "$clock:00" else clock
    val localParser = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).apply { isLenient = false }
    val wallTime = runCatching { localParser.parse("$datePart $normalizedClock") }.getOrNull()
        ?: return EventScheduleInfo(dateLabel, clock.take(5), "Horário divulgado")
    var targetMillis = wallTime.time
    val offset = Regex("(Z|[+-]\\d{2}:?\\d{2})$").find(source)?.groupValues?.getOrNull(1)
    if (!offset.isNullOrBlank()) {
        val declaredOffsetMillis = if (offset == "Z") 0L else {
            val sign = if (offset.startsWith("-")) -1 else 1
            val digits = offset.removePrefix("+").removePrefix("-").replace(":", "")
            val hours = digits.take(2).toIntOrNull() ?: 0
            val minutes = digits.drop(2).take(2).toIntOrNull() ?: 0
            sign * (hours * 60L + minutes) * 60_000L
        }
        targetMillis += TimeZone.getDefault().getOffset(wallTime.time) - declaredOffsetMillis
    }
    val remaining = targetMillis - nowMillis
    val countdown = when {
        remaining <= 0 -> "Evento já começou"
        remaining >= 86_400_000L -> "Faltam ${(remaining + 86_399_999L) / 86_400_000L} dias"
        remaining >= 3_600_000L -> "Começa em ${remaining / 3_600_000L}h ${(remaining % 3_600_000L) / 60_000L}min"
        else -> "Começa em ${maxOf(1L, remaining / 60_000L)} min"
    }
    val localStart = Date(targetMillis)
    val localDateLabel = SimpleDateFormat("dd/MM/yyyy", Locale("pt", "BR")).format(localStart)
    val localTimeLabel = SimpleDateFormat("HH:mm", Locale("pt", "BR")).format(localStart)
    return EventScheduleInfo(localDateLabel, localTimeLabel, countdown)
}

private fun formatDuration(seconds: Double): String {
    if (seconds <= 0.0) return ""
    val total = seconds.toLong()
    val hours = total / 3600
    val minutes = (total % 3600) / 60
    return if (hours > 0) "${hours}h ${minutes.toString().padStart(2, '0')}m" else "${minutes}m"
}

private fun formatMoney(cents: Long): String = NumberFormat.getCurrencyInstance(Locale("pt", "BR")).format(cents / 100.0)
