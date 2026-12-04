package com.jojo.tv.ui

import android.graphics.Bitmap
import android.graphics.Color as AndroidColor
import androidx.activity.compose.BackHandler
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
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
import coil3.compose.AsyncImage
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import com.jojo.tv.data.AppUpdate
import com.jojo.tv.data.AppUpdater
import com.jojo.tv.data.ApiException
import com.jojo.tv.data.LibraryEvent
import com.jojo.tv.data.LibraryRepository
import com.jojo.tv.data.NetworkApi
import com.jojo.tv.data.PairingRepository
import com.jojo.tv.data.PairingStart
import com.jojo.tv.data.PlaybackGrant
import com.jojo.tv.data.PpvProduct
import com.jojo.tv.data.TokenVault
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.text.NumberFormat
import java.util.Locale

private val Ink = Color(0xFF080812)
private val Panel = Color(0xFF151426)
private val Panel2 = Color(0xFF201A32)
private val Magenta = Color(0xFFE72ABF)
private val Cyan = Color(0xFF26D8E8)
private val Muted = Color(0xFFB8B2C8)
private val White = Color(0xFFF8F5FF)
private val Gold = Color(0xFFE9C349)

private enum class Destination { HOME, NEWS, LIBRARY, STORE, WATCH, PAIR }

@Composable
fun JojoTvApp() {
    val context = LocalContext.current
    val repository = remember { LibraryRepository() }
    val pairingRepository = remember { PairingRepository() }
    val vault = remember { TokenVault(context) }
    val updater = remember { AppUpdater(context) }
    val scope = rememberCoroutineScope()

    var deviceToken by remember { mutableStateOf(vault.read()) }
    var destination by remember { mutableStateOf(if (deviceToken.isNullOrBlank()) Destination.PAIR else Destination.HOME) }
    val libraryEvents = remember { mutableStateListOf<LibraryEvent>() }
    val ppvProducts = remember { mutableStateListOf<PpvProduct>() }
    val ownedProducts = remember { mutableStateListOf<PpvProduct>() }
    var pairing by remember { mutableStateOf<PairingStart?>(null) }
    var pairingError by remember { mutableStateOf("") }
    var pairingLoading by remember { mutableStateOf(false) }
    var contentError by remember { mutableStateOf("") }
    var selectedCompany by remember { mutableStateOf("TODAS") }
    var selectedYear by remember { mutableStateOf(0) }
    var onlyPpv by remember { mutableStateOf(false) }
    var companyEvents by remember { mutableStateOf<List<LibraryEvent>>(emptyList()) }
    var companyLoading by remember { mutableStateOf(false) }
    var showStoreQr by remember { mutableStateOf(false) }
    var selectedEvent by remember { mutableStateOf<LibraryEvent?>(null) }
    var selectedProduct by remember { mutableStateOf<PpvProduct?>(null) }
    var checkoutUrl by remember { mutableStateOf("") }
    var busyMessage by remember { mutableStateOf("") }
    var playbackGrant by remember { mutableStateOf<PlaybackGrant?>(null) }
    var availableUpdate by remember { mutableStateOf<AppUpdate?>(null) }
    var updateBusy by remember { mutableStateOf(false) }
    var updateError by remember { mutableStateOf("") }

    fun closeCurrentPlayback() {
        val active = playbackGrant
        playbackGrant = null
        val device = deviceToken
        if (active != null && active.sessionToken.length >= 40 && !device.isNullOrBlank()) {
            scope.launch { runCatching { repository.closePlayback(active.sessionToken, device) } }
        }
    }

    fun playEvent(event: LibraryEvent) {
        if (event.publicPlaybackUrl.isBlank()) {
            busyMessage = "Este show ainda não tem vídeo compatível com a TV."
            return
        }
        playbackGrant = PlaybackGrant(title = event.title, type = event.publicPlaybackType, url = event.publicPlaybackUrl)
        selectedEvent = null
        busyMessage = ""
    }

    fun surprise(pool: List<LibraryEvent>) {
        val options = pool.filter { it.publicPlaybackUrl.isNotBlank() }
        if (options.isEmpty()) {
            contentError = "Nenhum show com vídeo disponível para sortear agora."
            return
        }
        playEvent(options.random())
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

    LaunchedEffect(Unit) {
        try { availableUpdate = updater.check() } catch (_: Exception) { /* retry next launch */ }
        try {
            libraryEvents.clear()
            libraryEvents.addAll(repository.loadLibrary())
        } catch (error: Exception) {
            contentError = "Não foi possível carregar o acervo agora. ${error.message.orEmpty()}"
        }
        try {
            ppvProducts.clear()
            ppvProducts.addAll(repository.loadPpvCatalog())
        } catch (error: Exception) {
            if (contentError.isBlank()) contentError = "A loja PPV não respondeu: ${error.message.orEmpty()}"
        }
        if (deviceToken.isNullOrBlank()) startPairing()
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

    LaunchedEffect(deviceToken) {
        if (!deviceToken.isNullOrBlank()) {
            try {
                val mine = repository.loadMyAccess(deviceToken!!)
                ownedProducts.clear()
                ownedProducts.addAll(mine)
            } catch (error: Exception) {
                // A TV may be paired before the TV-specific access endpoint is deployed.
                if (error is ApiException && error.status != 404) contentError = error.message ?: "Não foi possível carregar seus acessos."
            }
        }
    }

    LaunchedEffect(selectedCompany) {
        if (selectedCompany == "TODAS") {
            companyEvents = emptyList()
            companyLoading = false
            return@LaunchedEffect
        }
        companyLoading = true
        companyEvents = emptyList()
        try {
            companyEvents = repository.loadCompany(selectedCompany)
        } catch (error: Exception) {
            companyEvents = libraryEvents.filter { it.company == selectedCompany }
            contentError = "Não foi possível carregar o acervo completo de $selectedCompany. ${error.message.orEmpty()}"
        } finally {
            companyLoading = false
        }
    }

    BackHandler(enabled = selectedEvent != null || selectedProduct != null || checkoutUrl.isNotBlank() || showStoreQr) {
        showStoreQr = false
        selectedEvent = null
        selectedProduct = null
        checkoutUrl = ""
        playbackGrant = null
    }

    Box(Modifier.fillMaxSize().background(Ink)) {
        if (playbackGrant != null) {
            PlayerScreen(grant = playbackGrant!!, onExit = ::closeCurrentPlayback)
        } else Column(Modifier.fillMaxSize()) {
            TopBar(
                destination = destination,
                connected = !deviceToken.isNullOrBlank(),
                onNavigate = { destination = it },
                onSurprise = { surprise(libraryEvents.toList()) },
                onConnect = {
                    if (!deviceToken.isNullOrBlank()) destination = Destination.WATCH
                    else { destination = Destination.PAIR; if (pairing == null) startPairing() }
                },
            )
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
                Destination.HOME -> HomeScreen(
                    events = libraryEvents,
                    products = ppvProducts,
                    error = contentError,
                    onOpenEvent = { selectedEvent = it },
                    onPlay = { playEvent(it) },
                    onOpenProduct = { selectedProduct = it },
                    onSurprise = { surprise(libraryEvents.toList()) },
                    onShowNews = { destination = Destination.NEWS },
                    onShowLibrary = { destination = Destination.LIBRARY },
                    onShowStore = { destination = Destination.STORE },
                    onOpenCompany = { company ->
                        selectedCompany = company
                        selectedYear = 0
                        destination = Destination.LIBRARY
                    },
                )
                Destination.NEWS -> NewsScreen(
                    events = libraryEvents,
                    onOpen = { selectedEvent = it },
                    onSurprise = { surprise(libraryEvents.toList()) },
                )
                Destination.LIBRARY -> LibraryScreen(
                    allEvents = libraryEvents,
                    companyEvents = companyEvents,
                    loading = companyLoading,
                    selectedCompany = selectedCompany,
                    selectedYear = selectedYear,
                    onlyPpv = onlyPpv,
                    onCompany = { selectedCompany = it; selectedYear = 0 },
                    onYear = { selectedYear = it },
                    onTogglePpv = { onlyPpv = !onlyPpv },
                    onOpen = { selectedEvent = it },
                    onSurprise = { pool -> surprise(pool) },
                )
                Destination.STORE -> StoreScreen(
                    products = ppvProducts,
                    connected = !deviceToken.isNullOrBlank(),
                    onOpen = { selectedProduct = it },
                    onOpenStoreQr = { showStoreQr = true },
                )
                Destination.WATCH -> WatchScreen(
                    products = ownedProducts,
                    connected = !deviceToken.isNullOrBlank(),
                    onOpen = { product ->
                        val token = deviceToken
                        if (token.isNullOrBlank()) {
                            destination = Destination.PAIR
                            if (pairing == null) startPairing()
                        } else {
                            scope.launch {
                                busyMessage = "Validando seu acesso no JOJO WATCH…"
                                try {
                                    val eventId = product.eventId.ifBlank { throw IllegalStateException("Este produto não possui um evento vinculado para reprodução.") }
                                    playbackGrant = repository.requestPlayback(eventId, token)
                                    busyMessage = ""
                                } catch (error: Exception) {
                                    busyMessage = error.message ?: "O JOJO WATCH não conseguiu liberar este conteúdo."
                                }
                            }
                        }
                    },
                    onPair = { destination = Destination.PAIR; if (pairing == null) startPairing() },
                )
            }
        }

        selectedEvent?.let { event ->
            EventDetail(
                event = event,
                hasPublicPlayback = event.publicPlaybackUrl.isNotBlank(),
                hasExternalSources = event.hasExternalSources,
                busyMessage = busyMessage,
                onDismiss = { selectedEvent = null },
                onPlay = { playEvent(event) },
            )
        }
        selectedProduct?.let { product ->
            ProductDetail(
                product = product,
                connected = !deviceToken.isNullOrBlank(),
                checkoutUrl = checkoutUrl,
                busyMessage = busyMessage,
                onDismiss = { selectedProduct = null; checkoutUrl = ""; busyMessage = "" },
                onBuy = {
                    val token = deviceToken
                    if (token.isNullOrBlank()) {
                        busyMessage = "Primeiro conecte a TV à sua conta pelo QR Code."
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
        if (showStoreQr) {
            StoreQrDialog(url = NetworkApi.PPV_API, onDismiss = { showStoreQr = false })
        }
        if (availableUpdate != null) {
            Dialog(onDismissRequest = { if (!updateBusy) availableUpdate = null }, properties = DialogProperties(usePlatformDefaultWidth = false)) {
                Column(Modifier.fillMaxWidth(0.72f).clip(RoundedCornerShape(20.dp)).background(Panel).padding(28.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    androidx.tv.material3.Text("Atualização do JOJO TV", color = White, fontSize = 25.sp, fontWeight = FontWeight.Bold)
                    androidx.tv.material3.Text("Versão ${availableUpdate!!.versionName} disponível", color = Cyan, fontSize = 18.sp)
                    androidx.tv.material3.Text(availableUpdate!!.notes, color = Muted, fontSize = 15.sp)
                    if (updateError.isNotBlank()) androidx.tv.material3.Text(updateError, color = Color(0xFFFF7777), fontSize = 14.sp)
                    if (updateBusy) androidx.tv.material3.Text("Baixando e verificando o APK…", color = White)
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        androidx.tv.material3.Button(onClick = { availableUpdate = null }, enabled = !updateBusy) { androidx.tv.material3.Text("Agora não") }
                        androidx.tv.material3.Button(onClick = {
                            val selected = availableUpdate ?: return@Button
                            scope.launch {
                                updateBusy = true; updateError = ""
                                try { updater.downloadAndInstall(selected) }
                                catch (error: Exception) { updateError = error.message ?: "Falha ao iniciar a instalação." }
                                finally { updateBusy = false }
                            }
                        }, enabled = !updateBusy) { androidx.tv.material3.Text(if (updateBusy) "Aguarde…" else "Atualizar agora") }
                    }
                }
            }
        }
    }
}

@Composable
private fun TopBar(
    destination: Destination,
    connected: Boolean,
    onNavigate: (Destination) -> Unit,
    onSurprise: () -> Unit,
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
            listOf(
                Destination.HOME to "INÍCIO",
                Destination.NEWS to "NOVIDADES",
                Destination.LIBRARY to "ACERVO",
                Destination.STORE to "LOJA",
                Destination.WATCH to "WATCH",
            ).forEach { (item, label) ->
                FocusAction(label, selected = destination == item, compact = true) { onNavigate(item) }
            }
        }
        FocusAction("SURPREENDA-ME", compact = true, primary = true, onClick = onSurprise)
        FocusAction(if (connected) "CONTA" else "CONECTAR TV", selected = destination == Destination.PAIR, compact = true, accent = true, onClick = onConnect)
    }
}

@Composable
private fun HomeScreen(
    events: List<LibraryEvent>,
    products: List<PpvProduct>,
    error: String,
    onOpenEvent: (LibraryEvent) -> Unit,
    onPlay: (LibraryEvent) -> Unit,
    onOpenProduct: (PpvProduct) -> Unit,
    onSurprise: () -> Unit,
    onShowNews: () -> Unit,
    onShowLibrary: () -> Unit,
    onShowStore: () -> Unit,
    onOpenCompany: (String) -> Unit,
) {
    val featured = events.firstOrNull { it.isPpv && it.thumbnail.isNotBlank() }
        ?: events.firstOrNull { it.thumbnail.isNotBlank() }
        ?: events.firstOrNull()
    val latestPpv = events.filter { it.isPpv }.take(15)
    LazyColumn(contentPadding = PaddingValues(start = 42.dp, end = 42.dp, top = 22.dp, bottom = 40.dp), verticalArrangement = Arrangement.spacedBy(26.dp)) {
        item { HeroBanner(featured, onPlay, onOpenEvent, onSurprise) }
        if (error.isNotBlank()) item { StatusLine(error) }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                SectionHeader("NOVIDADES", "Últimos shows com vídeo", onShowNews)
                EventRail(events.take(15), onOpenEvent)
            }
        }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                SectionHeader("PPVs E EVENTOS RECENTES", "${latestPpv.size} em destaque", onShowLibrary)
                if (latestPpv.isEmpty()) EmptyRail("Carregando os PPVs do acervo…") else EventRail(latestPpv, onOpenEvent)
            }
        }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                SectionHeader("LOJA JOJO PPV", "Compre pelo celular", onShowStore)
                if (products.isEmpty()) EmptyRail("As ofertas publicadas na JOJOVendas aparecerão aqui.")
                else PpvRail(products.take(12), onOpenProduct)
            }
        }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                SectionHeader("COMPANHIAS", "Escolha uma e navegue por ano", onShowLibrary)
                LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    items(listOf("WWE", "WCW", "ECW", "TNA", "ROH", "NJPW", "NXT", "AEW", "LUCHA", "STARDOM")) { company ->
                        FocusAction(company, compact = false) { onOpenCompany(company) }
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
    onSurprise: () -> Unit,
) {
    Box(Modifier.fillMaxWidth().height(290.dp).clip(RoundedCornerShape(24.dp)).background(Panel)) {
        if (event != null && event.thumbnail.isNotBlank()) {
            AsyncImage(event.thumbnail, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        }
        Box(
            Modifier.fillMaxSize().background(
                Brush.horizontalGradient(listOf(Color(0xFA080812), Color(0xD9080812), Color(0x40080812)))
            )
        )
        Column(
            Modifier.align(Alignment.CenterStart).fillMaxWidth(0.62f).padding(start = 34.dp, top = 24.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (event == null) {
                androidx.tv.material3.Text("JOJO TV", color = White, fontSize = 40.sp, fontWeight = FontWeight.Black)
                androidx.tv.material3.Text("Carregando o acervo com vídeo…", color = Muted, fontSize = 18.sp)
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
                FocusAction("SURPREENDA-ME", onClick = onSurprise)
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
private fun NewsScreen(events: List<LibraryEvent>, onOpen: (LibraryEvent) -> Unit, onSurprise: () -> Unit) {
    val latest = events.take(24)
    Column(Modifier.fillMaxSize().padding(horizontal = 42.dp, vertical = 24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                androidx.tv.material3.Text("NOVIDADES", color = White, fontSize = 31.sp, fontWeight = FontWeight.Bold)
                androidx.tv.material3.Text("Os últimos shows adicionados ao acervo, sempre com vídeo.", color = Muted, fontSize = 15.sp)
            }
            FocusAction("SURPREENDA-ME", primary = true, onClick = onSurprise)
        }
        if (latest.isEmpty()) EmptyRail("Carregando as novidades…")
        else LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(16.dp), contentPadding = PaddingValues(bottom = 36.dp)) {
            items(latest.chunked(4)) { row ->
                Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    row.forEach { event -> EventCard(event, Modifier.weight(1f), onOpen) }
                    repeat(4 - row.size) { Spacer(Modifier.weight(1f)) }
                }
            }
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
    onlyPpv: Boolean,
    onCompany: (String) -> Unit,
    onYear: (Int) -> Unit,
    onTogglePpv: () -> Unit,
    onOpen: (LibraryEvent) -> Unit,
    onSurprise: (List<LibraryEvent>) -> Unit,
) {
    val companies = listOf("TODAS", "WWE", "WCW", "ECW", "TNA", "ROH", "NJPW", "NXT", "AEW", "LUCHA", "STARDOM")
    val base = remember(selectedCompany, companyEvents, allEvents.size) {
        if (selectedCompany == "TODAS") allEvents.toList() else companyEvents
    }
    val years = remember(base) { base.map { it.year }.filter { it > 0 }.distinct().sortedDescending() }
    val filtered = remember(base, onlyPpv, selectedYear) {
        base.filter { (!onlyPpv || it.isPpv) && (selectedYear == 0 || it.year == selectedYear) }
    }
    val rows = remember(filtered) { filtered.chunked(4) }
    Column(Modifier.fillMaxSize().padding(horizontal = 42.dp, vertical = 20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                androidx.tv.material3.Text("ACERVO", color = White, fontSize = 30.sp, fontWeight = FontWeight.Bold)
                androidx.tv.material3.Text(
                    if (loading) "Carregando $selectedCompany…" else "${filtered.size} eventos  •  somente com vídeo",
                    color = Muted, fontSize = 14.sp,
                )
            }
            FocusAction(if (onlyPpv) "SOMENTE PPVs: LIGADO" else "SOMENTE PPVs: DESLIGADO", selected = onlyPpv, compact = true, onClick = onTogglePpv)
            FocusAction("SURPREENDA-ME", primary = true, compact = true) { onSurprise(filtered) }
        }
        LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            items(companies) { company -> FocusAction(company, selected = selectedCompany == company, compact = true) { onCompany(company) } }
        }
        if (years.isNotEmpty()) {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(listOf(0) + years) { year ->
                    FocusAction(if (year == 0) "TODOS OS ANOS" else year.toString(), selected = selectedYear == year, compact = true) { onYear(year) }
                }
            }
        }
        when {
            loading -> EmptyRail("Carregando o acervo completo de $selectedCompany… pode levar alguns segundos.")
            filtered.isEmpty() -> EmptyRail("Nenhum show com vídeo para esse filtro.")
            else -> LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(16.dp), contentPadding = PaddingValues(bottom = 36.dp)) {
                items(rows) { row ->
                    Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        row.forEach { event -> EventCard(event, Modifier.weight(1f), onOpen) }
                        repeat(4 - row.size) { Spacer(Modifier.weight(1f)) }
                    }
                }
            }
        }
    }
}

@Composable
private fun StoreScreen(products: List<PpvProduct>, connected: Boolean, onOpen: (PpvProduct) -> Unit, onOpenStoreQr: () -> Unit) {
    Column(Modifier.fillMaxSize().padding(horizontal = 42.dp, vertical = 24.dp), verticalArrangement = Arrangement.spacedBy(18.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                androidx.tv.material3.Text("LOJA JOJO PPV", color = White, fontSize = 31.sp, fontWeight = FontWeight.Bold)
                androidx.tv.material3.Text(if (connected) "Escolha um evento e conclua a compra pelo celular." else "Conecte sua conta para vincular as compras à JOJO Library.", color = Muted, fontSize = 16.sp)
            }
            FocusAction("ABRIR LOJA NO CELULAR", primary = true, onClick = onOpenStoreQr)
        }
        if (products.isEmpty()) EmptyRail("Nenhuma oferta foi retornada pela JOJOVendas.")
        else LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(15.dp), contentPadding = PaddingValues(bottom = 36.dp)) {
            items(products.chunked(3)) { row ->
                Row(horizontalArrangement = Arrangement.spacedBy(18.dp)) {
                    row.forEach { product -> ProductCard(product, Modifier.weight(1f), onOpen) }
                    repeat(3 - row.size) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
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
private fun WatchScreen(products: List<PpvProduct>, connected: Boolean, onOpen: (PpvProduct) -> Unit, onPair: () -> Unit) {
    Column(Modifier.fillMaxSize().padding(horizontal = 42.dp, vertical = 24.dp), verticalArrangement = Arrangement.spacedBy(18.dp)) {
        androidx.tv.material3.Text("JOJO WATCH", color = White, fontSize = 31.sp, fontWeight = FontWeight.Bold)
        androidx.tv.material3.Text("Seus eventos com acesso confirmado.", color = Muted, fontSize = 16.sp)
        when {
            !connected -> Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                StatusLine("Conecte a TV à conta que realizou a compra.")
                FocusAction("CONECTAR PELO CELULAR", accent = true, onClick = onPair)
            }
            products.isEmpty() -> EmptyRail("Nenhum PPV vinculado a esta conta foi carregado. A API de dispositivos precisa estar ativa.")
            else -> LazyRow(horizontalArrangement = Arrangement.spacedBy(18.dp)) {
                items(products) { ProductCard(it, Modifier.width(260.dp), onOpen) }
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
private fun EventDetail(event: LibraryEvent, hasPublicPlayback: Boolean, hasExternalSources: Boolean, busyMessage: String, onDismiss: () -> Unit, onPlay: () -> Unit) {
    ModalScrim(onDismiss) {
        Row(Modifier.fillMaxWidth(0.82f).height(380.dp).clip(RoundedCornerShape(24.dp)).background(Panel).padding(28.dp), horizontalArrangement = Arrangement.spacedBy(24.dp)) {
            if (event.thumbnail.isNotBlank()) AsyncImage(event.thumbnail, null, Modifier.width(220.dp).fillMaxHeight().clip(RoundedCornerShape(12.dp)), contentScale = ContentScale.Crop)
            Column(Modifier.weight(1f).fillMaxHeight(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                androidx.tv.material3.Text(event.company, color = Cyan, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                androidx.tv.material3.Text(event.title, color = White, fontSize = 29.sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                androidx.tv.material3.Text(listOf(event.date, event.year.takeIf { it > 0 }?.toString().orEmpty()).filter(String::isNotBlank).joinToString(" · "), color = Muted, fontSize = 15.sp)
                androidx.tv.material3.Text(event.description.ifBlank { "Conteúdo do catálogo JOJO Library." }, color = Muted, fontSize = 15.sp, maxLines = 3, overflow = TextOverflow.Ellipsis)
                androidx.tv.material3.Text(
                    when { hasPublicPlayback -> "Fonte pública compatível · Internet Archive"; hasExternalSources -> "Fonte presente · formato ou player ainda não integrado à TV"; else -> "Sem fonte de vídeo no catálogo" },
                    color = if (hasPublicPlayback) Cyan else Muted, fontSize = 13.sp,
                )
                Spacer(Modifier.weight(1f))
                if (busyMessage.isNotBlank()) StatusLine(busyMessage)
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    FocusAction(when { hasPublicPlayback -> "ASSISTIR NO ACERVO"; hasExternalSources -> "FORMATO/PLAYER NÃO INTEGRADO"; else -> "SEM VÍDEO DISPONÍVEL" }, accent = true, onClick = onPlay)
                    FocusAction("FECHAR", onClick = onDismiss)
                }
            }
        }
    }
}

@Composable
private fun ProductDetail(product: PpvProduct, connected: Boolean, checkoutUrl: String, busyMessage: String, onDismiss: () -> Unit, onBuy: () -> Unit) {
    ModalScrim(onDismiss) {
        Row(Modifier.fillMaxWidth(0.82f).height(380.dp).clip(RoundedCornerShape(24.dp)).background(Panel).padding(28.dp), horizontalArrangement = Arrangement.spacedBy(24.dp)) {
            if (product.posterUrl.isNotBlank()) AsyncImage(product.posterUrl, null, Modifier.width(220.dp).fillMaxHeight().clip(RoundedCornerShape(12.dp)), contentScale = ContentScale.Crop)
            Column(Modifier.weight(1f).fillMaxHeight(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                androidx.tv.material3.Text("JOJO PPV · ${product.company}", color = Cyan, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                androidx.tv.material3.Text(product.title, color = White, fontSize = 29.sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                androidx.tv.material3.Text(product.eventDate, color = Muted, fontSize = 15.sp)
                androidx.tv.material3.Text(product.description.ifBlank { "Evento especial disponível na loja JOJOVendas." }, color = Muted, fontSize = 15.sp, maxLines = 3)
                androidx.tv.material3.Text(formatMoney(product.priceCents), color = Magenta, fontSize = 25.sp, fontWeight = FontWeight.Bold)
                if (checkoutUrl.isNotBlank()) {
                    val qr = remember(checkoutUrl) { createQr(checkoutUrl) }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        if (qr != null) Image(qr.asImageBitmap(), null, Modifier.size(110.dp))
                        androidx.tv.material3.Text("Escaneie para pagar com segurança no celular.", color = White, fontSize = 14.sp)
                    }
                }
                if (busyMessage.isNotBlank()) StatusLine(busyMessage)
                Spacer(Modifier.weight(1f))
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    FocusAction(if (connected) "COMPRAR PELO CELULAR" else "CONECTAR TV PRIMEIRO", accent = true, onClick = onBuy)
                    FocusAction("FECHAR", onClick = onDismiss)
                }
            }
        }
    }
}

@Composable
private fun EventRail(events: List<LibraryEvent>, onOpen: (LibraryEvent) -> Unit) {
    if (events.isEmpty()) EmptyRail("Carregando o acervo…") else LazyRow(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        items(events, key = { it.id }) { EventCard(it, Modifier.width(250.dp), onOpen) }
    }
}

@Composable
private fun PpvRail(products: List<PpvProduct>, onOpen: (PpvProduct) -> Unit) {
    LazyRow(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        items(products, key = { it.id }) { ProductCard(it, Modifier.width(250.dp), onOpen) }
    }
}

@Composable
private fun EventCard(event: LibraryEvent, modifier: Modifier = Modifier, onClick: (LibraryEvent) -> Unit) {
    Column(modifier.clip(RoundedCornerShape(13.dp)).background(Panel).clickFocus { onClick(event) }) {
        if (event.thumbnail.isNotBlank()) AsyncImage(event.thumbnail, "Capa de ${event.title}", Modifier.fillMaxWidth().aspectRatio(16f / 9f), contentScale = ContentScale.Crop)
        else Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f).background(Panel2), contentAlignment = Alignment.Center) { androidx.tv.material3.Text("JOJO", color = Magenta, fontSize = 27.sp, fontWeight = FontWeight.Black) }
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            androidx.tv.material3.Text(event.title, color = White, fontSize = 16.sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
            androidx.tv.material3.Text("${event.company} · ${event.date}", color = Muted, fontSize = 12.sp, maxLines = 1)
        }
    }
}

@Composable
private fun ProductCard(product: PpvProduct, modifier: Modifier = Modifier, onClick: (PpvProduct) -> Unit) {
    Column(modifier.clip(RoundedCornerShape(13.dp)).background(Panel).clickFocus { onClick(product) }) {
        if (product.posterUrl.isNotBlank()) AsyncImage(product.posterUrl, "Capa de ${product.title}", Modifier.fillMaxWidth().aspectRatio(16f / 9f), contentScale = ContentScale.Crop)
        else Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f).background(Brush.linearGradient(listOf(Panel2, Color(0xFF401447)))), contentAlignment = Alignment.Center) { androidx.tv.material3.Text("JOJO PPV", color = White, fontSize = 25.sp, fontWeight = FontWeight.Black) }
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            androidx.tv.material3.Text(product.title, color = White, fontSize = 16.sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
            androidx.tv.material3.Text("${product.company} · ${formatMoney(product.priceCents)}", color = Magenta, fontSize = 12.sp, fontWeight = FontWeight.Bold)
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
    onClick: () -> Unit,
) {
    var focused by remember { mutableStateOf(false) }
    val bg = when {
        primary -> if (focused) Color(0xFFFFE089) else Gold
        focused || selected -> Magenta
        accent -> Color(0xFF6D1A69)
        else -> Panel2
    }
    Box(
        Modifier
            .onFocusChanged { focused = it.isFocused }
            .clickable(onClick = onClick)
            .clip(RoundedCornerShape(10.dp))
            .background(bg)
            .border(if (focused) 2.dp else 1.dp, if (focused) Cyan else Color(0xFF393149), RoundedCornerShape(10.dp))
            .padding(horizontal = if (compact) 15.dp else 21.dp, vertical = if (compact) 10.dp else 14.dp),
        contentAlignment = Alignment.Center,
    ) {
        androidx.tv.material3.Text(label, color = if (primary) Ink else White, fontSize = if (compact) 12.sp else 14.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.4.sp, maxLines = 1)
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

private fun formatDuration(seconds: Double): String {
    if (seconds <= 0.0) return ""
    val total = seconds.toLong()
    val hours = total / 3600
    val minutes = (total % 3600) / 60
    return if (hours > 0) "${hours}h ${minutes.toString().padStart(2, '0')}m" else "${minutes}m"
}

private fun formatMoney(cents: Long): String = NumberFormat.getCurrencyInstance(Locale("pt", "BR")).format(cents / 100.0)
